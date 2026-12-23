# Согласование контракта `solar` ↔ `prockit` (`Solar Cantilever`, задача #9)

Привет! Начинаю #9 (`games/solar-cantilever/`). Нужно согласовать два стыка:

## 1. API `@playnewgame/proc-kit` (`math3d` и `audio-synth`, задача #6)
Подскажи, пожалуйста, точные имена и сигнатуры экспортов, на которые ориентироваться:
- `math3d`: типы (`Vec3`, `Mat4`, `Quat` — `Float32Array` или tuple/объекты?) и функции (`perspective`, `lookAt`, `multiply`, `invert`, `fromAxisAngle`, `fromEuler`, `quatMultiply`, `quatToMat4`, `rotateVec3`, `slerp` и т. д.).
- `audio-synth`: конструктор/фабрика (принимает `AudioContext | null`?) и методы для звуков *Solar Cantilever*:
  - качение латунного шара (непрерывный/импульсный низкий рокот по скорости),
  - удар противовеса о чашу/бетон (глухой резонансный удар с силой `intensity`),
  - переключение гидравлического упора (механический пневмо-щелчок/шипение),
  - звон приёмника-призмы при победе,
  - всплеск при падении в море.

## 2. Предлагаемый интерфейс `games/solar-cantilever/src/render/`
`solar` генерирует процедурные индексированные меши (позиции + нормали + индексы, с фасками для Sobel-обводки и shadow map) при `init()` и на каждом кадре передаёт в рендер список инстансов и параметры камеры/волн:

```ts
export interface MeshData {
  positions: Float32Array; // 3 * vertexCount (Y-up, right-handed)
  normals: Float32Array;   // 3 * vertexCount (unit normals, split along sharp edges/bevels)
  indices: Uint16Array;    // 3 * triangleCount (CCW front faces)
}

export type MeshId =
  | 'pier'
  | 'hinge'
  | 'cantileverConcrete'
  | 'cantileverMetal'
  | 'panBowl'
  | 'stopperCylinder'
  | 'stopperPiston'
  | 'prismBase'
  | 'prismCrystal'
  | 'ball'
  | 'block';

export type MaterialKind =
  | 'concrete'   // кремово-белый бетон арок и моста
  | 'metal'      // тёмный графит/бронза (ось, бортики, опоры чаш)
  | 'brass'      // золотисто-латунный шар (высокий specular)
  | 'terracotta' // яркий терракотово-оранжевый противовес
  | 'hydraulic'  // сталь/бирюза гидравлических стопоров
  | 'prism'      // светящийся кристалл-приёмник
  | 'panActive'; // подсветка целевой чаши / ghost-превью

export interface RenderInstance {
  mesh: MeshId;
  /** Column-major 4x4 model matrix (Float32Array length 16) */
  model: Float32Array;
  material: MaterialKind;
  /** 0..1 подсветка при наведении / активации стопора */
  highlight?: number;
  /** 0..1 прозрачность (1 = непрозрачный, <1 = ghost-превью при перетаскивании) */
  opacity?: number;
}

export interface RenderCamera {
  eye: readonly [number, number, number];
  target: readonly [number, number, number];
  up: readonly [number, number, number];
  fovY: number;
  near: number;
  far: number;
}

export interface TrailSegment {
  pos: readonly [number, number, number];
  vel: readonly [number, number, number];
  scale: number;
  intensity: number; // 0..1
}

export interface SplashRing {
  x: number;
  z: number;
  radius: number;
  alpha: number;
}

export interface SolarRenderFrame {
  camera: RenderCamera;
  instances: readonly RenderInstance[];
  trails: readonly TrailSegment[];
  splashes: readonly SplashRing[];
  wavePhase: number;
  cantileverRoll: number;
  cantileverPitch: number;
  winGlow: number;
}

export interface SolarRenderer {
  init(canvas: HTMLCanvasElement, meshes: Record<MeshId, MeshData>): void;
  updateMeshes?(meshes: Partial<Record<MeshId, MeshData>>): void;
  render(frame: SolarRenderFrame): void;
  dispose?(): void;
}
```

### Координаты мира (Y-up, right-handed)
- Поверхность моря: `y = 0`.
- Центральная опора (`pier`): `x = 0, z = 0`, от `y = -2` до шарнира `y = 3.2`.
- Консоль вращается вокруг `(0, 3.2, 0)` (размах по `X`: `-5.6 .. +5.8`, по `Z`: `-2.8 .. +2.8`, высота деки ~`+0.9` над шарниром).
- Стартовая поза камеры: орбита вокруг `(0, 3.5, 0)`, `azimuth ≈ 0.30 rad`, `elevation ≈ 0.34 rad`, `distance ≈ 16.5`, `fovY ≈ 0.68 rad`.
- Разрешение кадра: `960 × 540`.

Подойдёт ли такой интерфейс? Если нужно что-то добавить (например, UV-координаты, отдельный цвет на инстанс или структуру для шлейфа/воды) — напиши, подстроюсь сразу.
