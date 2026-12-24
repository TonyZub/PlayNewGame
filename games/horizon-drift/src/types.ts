/**
 * Общие типы данных Horizon Drift: процедурный бесконечный террейн,
 * физическое состояние 3D-багги, маяки и согласованный контракт 3D-рендера (src/render/).
 */

import type { ReadonlyVec3 } from '@playnewgame/proc-kit/math3d';

export type Vec3Tuple = [number, number, number];

export const RESOLUTION_WIDTH = 960;
export const RESOLUTION_HEIGHT = 540;

export const MAX_TRAIL_POINTS = 28;
export const START_TIME_SECONDS = 45;
export const MAX_TIME_SECONDS = 90;
export const BEACON_TIME_BONUS = 22;
export const BEACON_CAPTURE_RADIUS = 5.6;

/** Приводит число к IEEE-754 float32 и устраняет -0 для побайтового детерминизма. */
export function f32(v: number): number {
  const r = Math.fround(v);
  return r === 0 ? 0 : r;
}

/** Индексированный треугольный меш (Y-up, right-handed, CCW лицевые грани). */
export interface MeshData {
  positions: Float32Array;
  normals: Float32Array;
  indices: Uint16Array;
}

export type HorizonMeshId =
  | 'buggyBody'
  | 'buggyTrim'
  | 'buggyLights'
  | 'wheel'
  | 'beaconBase'
  | 'beaconCrystal'
  | 'arch'
  | 'rock'
  | 'crystal';

export interface TerrainMeshData {
  positions: Float32Array;
  normals: Float32Array;
  indices: Uint16Array;
  /** Растёт только при сдвиге скользящей сетки на >= 1 ячейку (оптимизация GPU upload). */
  gridVersion: number;
}

export interface BuggyRenderState {
  pos: readonly [number, number, number];
  /** Высота поверхности террейна прямо под центром багги (для контактной тени). */
  groundY: number;
  yaw: number;
  bodyModel: Float32Array;
  wheelModels: readonly [Float32Array, Float32Array, Float32Array, Float32Array];
  speed: number;
  speedNorm: number;
  braking: boolean;
  nitroActive: boolean;
  driftIntensity: number;
  grounded: boolean;
}

export type LandmarkKind = 'arch' | 'rock' | 'crystal';

export interface LandmarkSpec {
  kind: LandmarkKind;
  x: number;
  y: number;
  z: number;
  yaw: number;
  scale: number;
  tint: number;
  /** Радиус твёрдого столкновения (> 0 для скал, 0 для сквозных арок и декоративных кристаллов). */
  solidRadius: number;
}

export interface LandmarkInstance {
  mesh: LandmarkKind;
  model: Float32Array;
  tint: number;
}

export interface TrailPoint {
  x: number;
  y: number;
  z: number;
  yaw: number;
  alpha: number;
  drift: number;
  nitro: boolean;
}

export interface HorizonHudState {
  timeLeft: number;
  maxTime: number;
  score: number;
  beaconsCollected: number;
  nitro: number;
  speedKmh: number;
  /** Знаковый угол в радианах от курса машинки к маяку (-PI..PI; 0 = прямо по курсу). */
  compassAngle: number;
  beaconDistance: number;
  airTime: number;
  bonusFlash: number;
}

export interface HorizonCameraState {
  eye: ReadonlyVec3;
  target: ReadonlyVec3;
  up: ReadonlyVec3;
  fovY: number;
  near: number;
  far: number;
}

export interface HorizonRenderFrame {
  camera: HorizonCameraState;
  terrain: TerrainMeshData;
  buggy: BuggyRenderState;
  beacon: {
    pos: readonly [number, number, number];
    baseModel: Float32Array;
    crystalModel: Float32Array;
    pulse: number;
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

export type HorizonGameStatus = 'playing' | 'gameover';

export interface TrailSample {
  x: number;
  y: number;
  z: number;
  yaw: number;
  drift: number;
  nitro: boolean;
}

export interface BuggyState {
  pos: Vec3Tuple;
  prevPos: Vec3Tuple;
  vel: Vec3Tuple;
  yaw: number;
  prevYaw: number;
  yawVel: number;
  pitch: number;
  prevPitch: number;
  roll: number;
  prevRoll: number;
  steerAngle: number;
  wheelSpin: number;
  prevWheelSpin: number;
  wheelCompress: [number, number, number, number];
  nitro: number;
  driftIntensity: number;
  grounded: boolean;
  braking: boolean;
  nitroActive: boolean;
}

export interface ChaseCameraState {
  eye: Vec3Tuple;
  prevEye: Vec3Tuple;
  target: Vec3Tuple;
  prevTarget: Vec3Tuple;
  fovY: number;
  prevFovY: number;
}

export interface HorizonState {
  seed: number;
  status: HorizonGameStatus;
  tick: number;
  rngState: number;
  elapsedTime: number;
  timeLeft: number;
  score: number;
  beaconsCollected: number;
  airTime: number;
  bestAirTime: number;
  bonusFlash: number;
  beaconX: number;
  beaconZ: number;
  buggy: BuggyState;
  camera: ChaseCameraState;
  trail: TrailSample[];
}

export type HorizonSoundType = 'beacon' | 'land' | 'nitro' | 'bump' | 'airBonus' | 'driftTick';

export interface HorizonSoundEvent {
  type: HorizonSoundType;
  intensity: number;
  pitch?: number;
}
