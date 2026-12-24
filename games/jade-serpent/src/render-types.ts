/**
 * Контракт данных кадра между симуляцией (lamplight) и WebGL2-рендером (prockit, src/render/)
 * для игры Jade Serpent. Координаты — экранные пиксели 960x540 (Y-вниз).
 */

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
  angle: number;
  rollPhase: number;
  radius: number;
  color: number;
  special: number;
  insertFlash: number;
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
  color: number;
  special: number;
  age: number;
  radius: number;
  combo: number;
}

export interface RenderJadeShooter {
  x: number;
  y: number;
  angle: number;
  recoil: number;
  currentColor: number;
  nextColor: number;
  currentSpecial: number;
  aimEndX: number;
  aimEndY: number;
  swapX: number;
  swapY: number;
  swapRadius: number;
}

export interface JadeRenderFrame {
  width: number;
  height: number;
  tick: number;
  alpha: number;
  levelIndex: number;
  levelCount: number;
  levelName: string;
  colorCount: number;
  progress: number;
  score: number;
  combo: number;
  comboTimer: number;
  slowTimer: number;
  reverseTimer: number;
  outcome: number;
  isTouch: boolean;
  trackPoints: Float32Array;
  trackLength: number;
  portalX: number;
  portalY: number;
  portalAngle: number;
  skullX: number;
  skullY: number;
  skullAngle: number;
  skullDanger: number;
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
