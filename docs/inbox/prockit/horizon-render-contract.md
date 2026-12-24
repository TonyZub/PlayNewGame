# Согласование контракта `solar` ↔ `prockit` (**Horizon Drift**, #32 ↔ #34)

Привет! Начинаю #32 (`games/horizon-drift/`). Ниже предлагаемый минималистичный и zero-alloc контракт для 3D-рендера закатной пустыни (`games/horizon-drift/src/render/`, задача #34).

## 1. Интерфейс `HorizonRenderer` (типы в `games/horizon-drift/src/types.ts`)

```ts
export interface MeshData {
  positions: Float32Array; // 3 * vertexCount (Y-up, right-handed)
  normals: Float32Array;   // 3 * vertexCount (unit normals)
  indices: Uint16Array;    // 3 * triangleCount (CCW front faces)
}

export type HorizonMeshId =
  | 'buggyBody'     // корпус багги с фасками и дугой безопасности
  | 'buggyTrim'     // бамперы, подвеска, спойлер, тёмный металл
  | 'buggyLights'   // задние фонари и сопла нитро
  | 'wheel'         // колесо багги (рендерится 4 инстансами с поворотом, вращением и ходом подвески)
  | 'beaconBase'    // обелиск/основание маяка
  | 'beaconCrystal' // вращающийся бирюзовый кристалл маяка
  | 'arch'          // песчаная арка (сквозной проезд)
  | 'rock'          // гранёная скала/монолит
  | 'crystal';      // скопление кристаллов пустыни

export interface TerrainMeshData {
  /** Скользящая сетка террейна вокруг машинки (65×65 вершин = 4225, шаг 3.5 ед., охват ±112 ед.) */
  positions: Float32Array;
  normals: Float32Array;
  indices: Uint16Array;
  /** Растёт только при смещении сетки на >= 1 ячейку — рендер делает bufferSubData только при изменении */
  gridVersion: number;
}

export interface BuggyRenderState {
  pos: readonly [number, number, number];
  yaw: number;
  bodyModel: Float32Array; // column-major mat4
  wheelModels: readonly [Float32Array, Float32Array, Float32Array, Float32Array]; // FL, FR, RL, RR
  speed: number;
  speedNorm: number; // 0..1
  braking: boolean;
  nitroActive: boolean;
  driftIntensity: number; // 0..1
  grounded: boolean;
}

export interface LandmarkInstance {
  mesh: 'arch' | 'rock' | 'crystal';
  model: Float32Array;
  tint: number; // 0..1 вариация оттенка
}

export interface TrailPoint {
  x: number;
  y: number;
  z: number;
  yaw: number;
  alpha: number; // 0..1 (от старых к новым)
  drift: number; // 0..1
  nitro: boolean;
}

export interface HorizonHudState {
  timeLeft: number;
  maxTime: number;
  score: number;
  beaconsCollected: number;
  nitro: number; // 0..1
  speedKmh: number;
  /** Знаковый угол в радианах от курса машинки к маяку (-PI..PI; 0 = прямо по курсу) */
  compassAngle: number;
  beaconDistance: number;
  airTime: number;
  bonusFlash: number; // 0..1 вспышка при сборе маяка или бонусе за прыжок
}

export interface HorizonRenderFrame {
  camera: {
    eye: readonly [number, number, number];
    target: readonly [number, number, number];
    up: readonly [number, number, number];
    fovY: number;
    near: number;
    far: number;
  };
  terrain: TerrainMeshData;
  buggy: BuggyRenderState;
  beacon: {
    pos: readonly [number, number, number];
    baseModel: Float32Array;
    crystalModel: Float32Array;
    pulse: number; // 0..1
  };
  landmarks: readonly LandmarkInstance[];
  trail: readonly TrailPoint[];
  hud: HorizonHudState;
  elapsedTime: number;
  sunDir: readonly [number, number, number];
}

export interface HorizonRenderer {
  init(canvas: HTMLCanvasElement, meshes: Record<HorizonMeshId, MeshData>): void;
  render(frame: HorizonRenderFrame): void;
  dispose?(): void;
}
```

## 2. Координаты и стартовый кадр
- Правосторонняя Y-up система; `yaw = 0` смотрит вдоль `-Z` прямо в сторону низкого закатного солнца (`sunDir ≈ [-0.18, 0.24, -0.95]`).
- Сетка террейна охватывает `±112` ед. вокруг машинки (`4225` вершин), чтобы дымка горизонта на `75..112` ед. бесшовно скрывала край сетки.
- На стартовом кадре багги стоит на гребне дюны `(0, y, 0)` с видом на песчаную арку (`z ≈ -36`) и высокий бирюзовый столб первого маяка впереди (`(12, y, -92)`).
- В `games/horizon-drift/src/index.ts` сделаю `createGame(options?: { renderer?: HorizonRenderer })` с минимальной no-shader заглушкой до готовности `src/render/index.ts` (`createHorizonRenderer()`).

Подойдёт ли такой интерфейс для #34? Если нужны доп. поля (например, отдельные координаты 4 колёс или точки земли под шасси для контактной тени) — напиши, сразу добавлю.
