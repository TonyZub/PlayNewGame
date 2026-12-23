/**
 * Общие типы данных Solar Cantilever: процедурные меши, конфигурация башни,
 * физическое состояние и контракт обмена с 3D-рендером (games/solar-cantilever/src/render/).
 */

import type { ReadonlyVec3 } from '@playnewgame/proc-kit/math3d';

export type Vec3Tuple = [number, number, number];
export type QuatTuple = [number, number, number, number];

/** Индексированный треугольный меш (Y-up, right-handed, CCW лицевые грани). */
export interface MeshData {
  /** Позиции вершин [x, y, z, ...], длина = vertexCount * 3. */
  positions: Float32Array;
  /** Единичные нормали вершин [nx, ny, nz, ...], длина = vertexCount * 3. */
  normals: Float32Array;
  /** Индексы треугольников, длина = triangleCount * 3. */
  indices: Uint16Array;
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
  'concrete' | 'metal' | 'brass' | 'terracotta' | 'hydraulic' | 'prism' | 'panActive';

export interface RenderInstance {
  mesh: MeshId;
  /** Column-major 4x4 матрица модели (Float32Array длины 16). */
  model: Float32Array;
  material: MaterialKind;
  /** Подсветка при наведении / активации (0..1). */
  highlight?: number;
  /** Прозрачность (1 — непрозрачный, <1 — ghost-превью при перетаскивании). */
  opacity?: number;
  /** Отбрасывает ли объект тень в shadow map (по умолчанию true для непрозрачных). */
  castShadow?: boolean;
}

export interface RenderCamera {
  eye: ReadonlyVec3;
  target: ReadonlyVec3;
  up: ReadonlyVec3;
  fovY: number;
  near: number;
  far: number;
}

export interface TrailSegment {
  pos: readonly [number, number, number];
  vel: readonly [number, number, number];
  scale: number;
  intensity: number;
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
  /** Опциональное направление солнца (единичный вектор к источнику). */
  sunDir?: readonly [number, number, number];
}

export interface SolarRenderer {
  init(canvas: HTMLCanvasElement, meshes: Record<MeshId, MeshData>): void;
  updateMeshes?(meshes: Partial<Record<MeshId, MeshData>>): void;
  render(frame: SolarRenderFrame): void;
  dispose?(): void;
}

/** Прямоугольная плита верхней дорожки консоли в локальных координатах консоли. */
export interface DeckSegment {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  topY: number;
  thickness: number;
}

/** Бортик или разделитель на дорожке в локальных координатах консоли. */
export interface RailSegment {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  baseY: number;
  height: number;
}

/** Бетонная арка под дорожкой в локальных координатах консоли. */
export interface ArchSpan {
  minX: number;
  maxX: number;
  bottomY: number;
  topY: number;
  thicknessZ: number;
}

/** Боковая чаша-противовес, жёстко закреплённая на консоли. */
export interface PanConfig {
  id: number;
  /** Центр днища чаши в локальных координатах консоли. */
  localPos: readonly [number, number, number];
  radius: number;
  /** Точка крепления несущей балки на основном теле консоли. */
  armAnchorX: number;
  armAnchorZ: number;
}

/** Гидравлический стопор, ограничивающий наклон консоли на своей стороне. */
export interface StopperConfig {
  /** -1 для левого (-X), +1 для правого (+X). */
  side: -1 | 1;
  /** Крепление цилиндра на неподвижной опоре в мировых координатах. */
  pierAnchor: readonly [number, number, number];
  /** Крепление штока на нижней части консоли в локальных координатах. */
  cantileverAnchor: readonly [number, number, number];
  /** Предельный угол roll (в радианах), который удерживает активный стопор. */
  limitAngle: number;
  stiffness: number;
  damping: number;
}

/** Приёмник-призма в локальных координатах консоли. */
export interface PrismConfig {
  localPos: readonly [number, number, number];
  radius: number;
}

/** Стартовая раскладка одного блока-противовеса. */
export interface InitialBlockSpec {
  mode: BlockMode;
  panIndex: number;
  stackSlot: number;
  massClass: BlockMassClass;
  pos: readonly [number, number, number];
  vel: readonly [number, number, number];
  angVel: readonly [number, number, number];
  quat: readonly [number, number, number, number];
  /** Предзаполненный шлейф падения для стартового стоп-кадра-постера. */
  trail?: readonly TrailSample[];
}

export interface LevelConfig {
  id: number;
  name: string;
  /** Краткое описание механики уровня на английском (показывается в баннере Next Level). */
  subtitle: string;
  pivotY: number;
  inertiaRoll: number;
  inertiaPitch: number;
  restoringRoll: number;
  restoringPitch: number;
  dampingRoll: number;
  dampingPitch: number;
  maxRoll: number;
  maxPitch: number;
  deckSegments: readonly DeckSegment[];
  rails: readonly RailSegment[];
  arches: readonly ArchSpan[];
  pans: readonly PanConfig[];
  stoppers: readonly [StopperConfig, StopperConfig];
  prism: PrismConfig;
  supplySlots: readonly (readonly [number, number, number])[];
  initialRoll: number;
  initialPitch: number;
  initialRollVel: number;
  initialPitchVel: number;
  /** Стартовое состояние гидравлических стопоров [левый, правый]. */
  initialStoppers: readonly [boolean, boolean];
  initialCamera: {
    azimuth: number;
    elevation: number;
    distance: number;
  };
  initialBallLocalPos: readonly [number, number, number];
  initialBallLocalVel: readonly [number, number, number];
  initialBlocks: readonly InitialBlockSpec[];
}

export type GameStatus = 'playing' | 'won' | 'lost';

export type BlockMode = 'reserve' | 'dragging' | 'falling' | 'seated' | 'sunk';

/** 0 = стандартный (1.0), 1 = тяжёлый (1.5), 2 = лёгкий (0.7). */
export type BlockMassClass = 0 | 1 | 2;

export interface TrailSample {
  x: number;
  y: number;
  z: number;
  vy: number;
}

export interface CounterweightBlock {
  mode: BlockMode;
  /** Индекс чаши (0..3) или -1, если блок не привязан к чаше. */
  panIndex: number;
  /** Номер в стопке на чаше (0..3) или индекс слота на пирсе в режиме reserve. */
  stackSlot: number;
  massClass: BlockMassClass;
  pos: Vec3Tuple;
  prevPos: Vec3Tuple;
  vel: Vec3Tuple;
  angVel: Vec3Tuple;
  quat: QuatTuple;
  prevQuat: QuatTuple;
  trail: TrailSample[];
}

export interface HydraulicStopperState {
  engaged: boolean;
  extension: number;
  prevExtension: number;
}

export interface BrassBallState {
  pos: Vec3Tuple;
  prevPos: Vec3Tuple;
  vel: Vec3Tuple;
  angVel: Vec3Tuple;
  quat: QuatTuple;
  prevQuat: QuatTuple;
  onDeck: boolean;
  inWater: boolean;
  inPrism: boolean;
}

export interface CameraState {
  azimuth: number;
  elevation: number;
  distance: number;
  prevAzimuth: number;
  prevElevation: number;
  prevDistance: number;
}

export interface InputEdgeState {
  dragBlockIdx: number;
  hoveredPanIdx: number;
  hoveredBlockIdx: number;
  hoveredStopperIdx: number;
  orbitDragging: boolean;
  prevPointerButtons: number;
  prevKeysMask: number;
  prevPointerX: number;
  prevPointerY: number;
  dragPlaneY: number;
}

export interface SolarState {
  levelIndex: number;
  status: GameStatus;
  statusTimer: number;
  tick: number;
  rngState: number;
  wavePhase: number;
  elapsedTime: number;
  winGlow: number;
  camera: CameraState;
  roll: number;
  pitch: number;
  rollVel: number;
  pitchVel: number;
  prevRoll: number;
  prevPitch: number;
  stoppers: [HydraulicStopperState, HydraulicStopperState];
  ball: BrassBallState;
  blocks: CounterweightBlock[];
  splashes: SplashRing[];
  interaction: InputEdgeState;
  /** Последние расчётные крутящие моменты (только для дебаг-оверлея, пересчитываются в step). */
  torqueRoll: number;
  torquePitch: number;
}

export type SoundEventType = 'roll' | 'impact' | 'hydraulic' | 'prism' | 'splash' | 'pickup';

export interface SoundEvent {
  type: SoundEventType;
  intensity: number;
  pitch?: number;
}
