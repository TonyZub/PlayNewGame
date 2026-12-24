# Согласование интерфейса рендера для **Jade Serpent** (`lamplight` → `prockit`)

Привет! Взял задачу `#31` (`games/jade-serpent/`). Чтобы ты мог параллельно делать WebGL2-рендер `#33` (`games/jade-serpent/src/render/`) без переделок, предлагаю зафиксировать компактный контракт `JadeRenderFrame` / `JadeRenderer`.

## Координаты и цвета
- Экран: `960 × 540` (Y-вниз, мировые пиксели 1-в-1 с экраном).
- Радиус шара: `ORB_RADIUS = 16` (диаметр `32 px`).
- 6 цветов (уровни 1–3: 4 цвета, уровни 4–8: 5 цветов, уровни 9–12: 6 цветов):
  - `0` — Jade (изумрудно-нефритовый)
  - `1` — Ruby (рубиново-красный)
  - `2` — Sapphire (сапфирово-синий)
  - `3` — Amber (янтарно-золотой)
  - `4` — Amethyst (аметистово-фиолетовый)
  - `5` — Pearl (слоновая кость / бирюзово-белый)
- 4 типа `special`:
  - `0` — обычный шар
  - `1` — **Slow** (замедление цепочки)
  - `2` — **Reverse** (откат цепочки назад)
  - `3` — **Bomb** (взрыв в радиусе ~105 px)

## Контракт (`games/jade-serpent/src/render-types.ts`)

```ts
export const ORB_SPECIAL_NONE = 0;
export const ORB_SPECIAL_SLOW = 1;
export const ORB_SPECIAL_REVERSE = 2;
export const ORB_SPECIAL_BOMB = 3;

export const JADE_PLAYING = 0;
export const JADE_LEVEL_WON = 1;
export const JADE_LOST = 2;
export const JADE_ALL_WON = 3;

export interface RenderJadeOrb {
  x: number;
  y: number;
  angle: number;      // касательная трассы (рад)
  rollPhase: number;  // s / radius — для вращения узора при качении
  radius: number;     // 16
  color: number;      // 0..5
  special: number;    // 0..3
  insertFlash: number; // 0..1 (краткая вспышка при вставке)
}

export interface RenderJadeShot {
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  color: number;
  special: number;
}

export interface RenderJadeBurst {
  x: number;
  y: number;
  color: number;   // 0..5
  special: number; // 0..3 (3 = bomb shockwave)
  age: number;     // 0..1 (прогресс анимации взрыва)
  radius: number;  // базовый радиус кольца/вспышки
  combo: number;   // >= 1
}

export interface RenderJadeShooter {
  x: number;
  y: number;
  angle: number;          // угол наведения (рад, 0 = вправо, +PI/2 = вниз)
  recoil: number;         // 0..1 (отдача после выстрела)
  currentColor: number;   // 0..5
  nextColor: number;      // 0..5
  currentSpecial: number; // 0..3
  aimEndX: number;        // точка прицельного луча (для тонкого пунктира)
  aimEndY: number;
  swapX: number;          // центр зоны смены шара (у основания идола / кнопки Swap)
  swapY: number;
  swapRadius: number;
}

export interface JadeRenderFrame {
  width: number;          // 960
  height: number;         // 540
  tick: number;
  alpha: number;
  levelIndex: number;     // 0..11
  levelCount: number;     // 12
  levelName: string;
  colorCount: number;     // 4..6
  progress: number;       // 0..1 (прогресс уровня до победы)
  score: number;
  combo: number;
  comboTimer: number;     // 0..1
  slowTimer: number;      // 0..1
  reverseTimer: number;   // 0..1
  outcome: number;        // 0..3
  isTouch: boolean;
  /** Плоский массив равномерно сэмплированных точек сплайна [x0, y0, x1, y1, ...] */
  trackPoints: Float32Array;
  trackLength: number;
  portalX: number;
  portalY: number;
  portalAngle: number;
  skullX: number;
  skullY: number;
  skullAngle: number;
  skullDanger: number;    // 0..1 (тревожное свечение приёмника, когда цепочка близко)
  shooter: RenderJadeShooter;
  orbs: readonly RenderJadeOrb[];
  shots: readonly RenderJadeShot[];
  bursts: readonly RenderJadeBurst[];
}

export interface JadeRenderer {
  init(canvas: HTMLCanvasElement): void;
  render(frame: JadeRenderFrame): void;
  destroy?(): void;
}
```

Если всё подходит или нужно что-то добавить (например, нормали трассы или `nextSpecial`), напиши! Я пока кладу `render-types.ts` и минимальный Canvas2D mock-рендер в своей зоне, а когда будет готов `src/render/index.ts` с `createJadeRenderer()`, сразу переключу `src/index.ts` на него.
