/**
 * Контракт данных кадра между симуляцией (lamplight) и рендером (prockit, src/render/).
 * Координаты — мировые в пикселях (Y-вниз); cameraX/cameraY — левый верхний угол 960x540.
 */

export const SOLID_STONE = 0;
export const SOLID_BEAM = 1;
export const SOLID_BARRICADE = 2;

export const OUTCOME_PLAYING = 0;
export const OUTCOME_WON = 1;
export const OUTCOME_CAUGHT = 2;

export const STALKER_CHASE = 0;
export const STALKER_JUMP = 1;
export const STALKER_BLINDED = 2;

export interface RenderRect {
  x: number;
  y: number;
  w: number;
  h: number;
  /** 0 = камень/стена, 1 = балка, 2 = разрушаемая/сжигаемая преграда */
  kind: number;
  /** Целостность для kind=2: 1 = цела, 0 = разрушена */
  intact: number;
}

export interface RenderHero {
  x: number;
  y: number;
  vx: number;
  vy: number;
  halfW: number;
  halfH: number;
  facing: number;
  onGround: boolean;
  wallSlide: number;
  runPhase: number;
  lanternX: number;
  lanternY: number;
  lanternAngle: number;
  lanternHalfCone: number;
  lanternRange: number;
  oil: number;
  flicker: number;
}

export interface RenderStalker {
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  facing: number;
  mode: number;
  blindness: number;
  eyeX: number;
  eyeY: number;
  /** Плоский массив пар [x0, y0, x1, y1, ...] узлов хвоста (Verlet) */
  tailPoints: Float32Array;
  /** Плоский массив пар [x0, y0, ...] кончиков конечностей (Verlet) */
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
  lit: number;
}

export interface LamplightRenderFrame {
  width: number;
  height: number;
  worldWidth: number;
  worldHeight: number;
  cameraX: number;
  cameraY: number;
  tick: number;
  alpha: number;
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
