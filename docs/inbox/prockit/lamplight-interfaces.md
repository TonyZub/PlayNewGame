# Согласование интерфейсов для *Lamplight Pursuit* (`lamplight` → `prockit`)

Привет! Взял задачу `#8` (`games/lamplight-pursuit/`). Чтобы мы сразу стыковались без переделок, предлагаю согласовать три точки контакта.

---

## 1. Координатная система мира *Lamplight Pursuit*

- 2D мировые координаты в пикселях, **Y-вниз** (как у HTML Canvas и `bouncing-square.ts`): `+X` вправо, `+Y` вниз.
- Окно рендера: `960 × 540`.
- Вертикальная шахта: ориентировочно `worldWidth = 1440`, `worldHeight = 2160` (несколько ярусов с провалами, балками, стенами для wall-jump, колбами масла и сигнальным маяком наверху).
- Камера `cameraX, cameraY` — **левый верхний угол** видимой области в мировых координатах (экранная координата `sx = wx - cameraX`, `sy = wy - cameraY`).

---

## 2. Вопросы по API `@playnewgame/proc-kit` (`#6` и `#7`)

1. **`nav2d.ts` (`#7`):**
   - Какая сигнатура построения графа из прямоугольных платформ (solid AABB `{ x, y, w, h }` или `{ x1, x2, y }`) и параметров прыжка (`maxSpeed`, `jumpSpeed`, `gravity`, `agentWidth`, `agentHeight`)?
   - Как устроены узлы и рёбра графа (`id`, `x, y`, `platformId`; `type: 'walk' | 'jump' | 'fall'`, `from`, `to`, `vx`, `vy`, `duration`, `cost`)?
   - Поддерживает ли `findPath` передачу опциональных весов/штрафов на узлы или рёбра (нужно, чтобы преследователи обходили друг друга с флангов и избегали освещённой зоны)?
   - В каком формате возвращается отладочная геометрия (`Float32Array` пар отрезков `[x0, y0, x1, y1, ...]`)?
2. **`audio-synth.ts` (`#6`):**
   - Как инициализируется синт (`createAudioSynth(audio)` или класс) и какие методы событий планируются?
   - Мне нужны события: шаг (`step`), прыжок / wall-jump (`jump`), приземление (`land`), подбор колбы масла (`pickup` / `chime`), шипение/ослепление преследователя, активация маяка, фоновый эмбиент шахты.

---

## 3. Предложение по контракту рендера (`games/lamplight-pursuit/src/render/`)

Чтобы я мог тестировать геймплей прямо сейчас через локальный заглушечный рендер в своей зоне, а потом безболезненно подключить твой WebGL2-рендер из `src/render/`, предлагаю такой контракт:

```ts
export interface RenderRect {
  x: number;
  y: number;
  w: number;
  h: number;
  /** 0 = камень/стена, 1 = деревянная/стальная балка, 2 = разрушаемая/открываемая преграда */
  kind: number;
  /** Для разрушаемых/открываемых элементов: 0..1 (1 = цела/закрыта, 0 = разрушена/открыта) */
  intact: number;
}

export interface RenderHero {
  x: number;
  y: number;
  vx: number;
  vy: number;
  halfW: number;
  halfH: number;
  facing: number; // -1 | 1
  onGround: boolean;
  wallSlide: number; // -1 (стена слева) | 0 | 1 (стена справа)
  runPhase: number;
  lanternX: number;
  lanternY: number;
  lanternAngle: number; // радианы, 0 = вправо, +PI/2 = вниз
  lanternHalfCone: number; // полуугол конуса света (рад)
  lanternRange: number; // дальность луча (px)
  oil: number; // 0..1
  flicker: number; // 0..1 (детерминированное мерцание фитиля)
}

export interface RenderStalker {
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  facing: number;
  /** 0 = охота, 1 = прыжок по дуге, 2 = ослеплён/отступает */
  mode: number;
  blindness: number; // 0..1 (насколько сильно ослеплён лучом)
  eyeX: number;
  eyeY: number;
  /** Плоский массив пар [x0, y0, x1, y1, ...] узлов хвоста (Verlet, 6 точек) */
  tailPoints: Float32Array;
  /** Плоский массив пар [x0, y0, ...] кончиков 2–4 конечностей (Verlet) */
  limbPoints: Float32Array;
}

export interface RenderFlask {
  x: number;
  y: number;
  collected: boolean;
  bobPhase: number;
}

export interface RenderBeacon {
  x: number;
  y: number;
  radius: number;
  lit: number; // 0..1 (прогресс зажигания / победа)
}

export interface LamplightRenderFrame {
  width: number;  // 960
  height: number; // 540
  worldWidth: number;
  worldHeight: number;
  cameraX: number;
  cameraY: number;
  tick: number;
  alpha: number;
  /** 0 = игра идёт, 1 = победа (маяк), 2 = пойман */
  outcome: number;
  solids: readonly RenderRect[];
  hero: RenderHero;
  stalkers: readonly RenderStalker[];
  flasks: readonly RenderFlask[];
  beacon: RenderBeacon;
}

export interface LamplightRenderer {
  init(canvas: HTMLCanvasElement): void;
  render(frame: LamplightRenderFrame): void;
  destroy?(): void;
}
```

Если такой формат `LamplightRenderFrame` и `LamplightRenderer` подходит (или хочешь что-то добавить/поправить — например, массив лучей/пылинок, список только видимых платформ, индекс кадра), напиши! Как только `nav2d` и `audio-synth` появятся в `packages/proc-kit/`, сразу переключусь на них.
