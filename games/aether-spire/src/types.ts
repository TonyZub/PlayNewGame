/**
 * Общие типы данных Aether Spire (изометрический 3D Action-Roguelike):
 * состояние забега (3 биома x 4 комнаты, 16 реликвий, 6 врагов + элиты + 3 босса)
 * и согласованный контракт флагманского WebGL2-рендера (src/render/ от prockit в #44).
 */

import type { ReadonlyVec3 } from '@playnewgame/proc-kit/math3d';

export type Vec3Tuple = [number, number, number];
export type RgbTuple = readonly [number, number, number];

export const RESOLUTION_WIDTH = 960;
export const RESOLUTION_HEIGHT = 540;
export const AETHER_STATE_VERSION = 2;
export const MAX_AETHER_REVIVES = 3;

export const BIOME_COUNT = 3;
export const ROOMS_PER_BIOME = 4;
export const RELIC_COUNT = 16;
export const MAX_POINT_LIGHTS = 12;
export const MAX_FLOOR_SEGMENTS = 8;

/** Приводит число к IEEE-754 float32 и устраняет -0 для побайтового детерминизма. */
export function f32(v: number): number {
  const r = Math.fround(v);
  return r === 0 ? 0 : r;
}

/**
 * Общие нормализованные прямоугольники (0..1 от 960x540) трёх карточек выбора реликвий.
 * Используются одновременно рендером (src/render/) и клик/тап хит-тестом (src/combat.ts).
 */
export interface NormalizedRect {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

export const RELIC_CARD_RECTS: readonly [NormalizedRect, NormalizedRect, NormalizedRect] = [
  { x: 0.11, y: 0.25, w: 0.24, h: 0.5 },
  { x: 0.38, y: 0.25, w: 0.24, h: 0.5 },
  { x: 0.65, y: 0.25, w: 0.24, h: 0.5 },
];

/** Индексированный треугольный 3D-меш (Y-up, right-handed, CCW лицевые грани). */
export interface MeshData {
  positions: Float32Array;
  normals: Float32Array;
  indices: Uint16Array;
}

export type AetherMeshId =
  | 'heroBody'
  | 'heroBlade'
  | 'heroShield'
  | 'enemySkitter'
  | 'enemySentinel'
  | 'enemyArcanist'
  | 'enemyObelisk'
  | 'enemyReaper'
  | 'bossWarden'
  | 'bossColossus'
  | 'bossArchon'
  | 'pillar'
  | 'brazier'
  | 'anvil'
  | 'altar'
  | 'portalArch'
  | 'portalCore'
  | 'crystal'
  | 'orb';

/** Идентификаторы материалов для PBR/emissive-шейдера в src/render/. */
export const AetherMaterialId = {
  Stone: 0,
  Metal: 1,
  HeroCloak: 2,
  EnemyChitin: 3,
  BossArmor: 4,
  Emissive: 5,
} as const;
export type AetherMaterialId = (typeof AetherMaterialId)[keyof typeof AetherMaterialId];

export type BiomeId = 0 | 1 | 2;
export type EnemyArchetype =
  | 'skitter'
  | 'sentinel'
  | 'arcanist'
  | 'obelisk'
  | 'reaper'
  | 'bossWarden'
  | 'bossColossus'
  | 'bossArchon';

export type RelicId =
  | 0 // Chain Lightning
  | 1 // Dash Nova
  | 2 // Orbiting Blades
  | 3 // Ricochet Bolt
  | 4 // Vampiric Edge
  | 5 // Frost Wake
  | 6 // Twin Strike
  | 7 // Executioner
  | 8 // Aegis Shield
  | 9 // Solar Cleave
  | 10 // Aether Surge
  | 11 // Phantom Step
  | 12 // Cinder Trail
  | 13 // Prism Split
  | 14 // Iron Will
  | 15; // Soul Harvest

export type PortalReward = 'relic' | 'forge' | 'sanctuary' | 'boss' | 'nextBiome';
export type HazardKind = 'lava' | 'water' | 'void';
export type RunStatus = 'playing' | 'gameover' | 'victory';
export type RoomPhase = 'combat' | 'relic' | 'cleared';

export interface ArenaObstacle {
  x: number;
  z: number;
  radius: number;
  mesh: 'pillar' | 'brazier' | 'anvil';
  lit: boolean;
  scale: number;
  yaw: number;
}

export interface ArenaHazard {
  x: number;
  z: number;
  hw: number;
  hd: number;
  kind: HazardKind;
}

/** Прямоугольный сегмент проходимого пола (центр x, z и полуразмеры hw, hd). */
export interface FloorSegment {
  readonly x: number;
  readonly z: number;
  readonly hw: number;
  readonly hd: number;
}

export interface RoomLayout {
  biome: BiomeId;
  room: number; // 0..3
  halfW: number;
  halfD: number;
  /** От 1 (босс-арена) до 8 соединённых прямоугольных сегментов пола. */
  segments: readonly FloorSegment[];
  /** Точка старта героя в комнате (x, z). */
  heroStart: readonly [number, number];
  /** Центр главного зала для рунического круга на полу. */
  runeCenter: readonly [number, number];
  obstacles: readonly ArenaObstacle[];
  hazards: readonly ArenaHazard[];
  spawnPoints: readonly (readonly [number, number])[];
  altarPos: readonly [number, number];
  portalPositions: readonly [readonly [number, number], readonly [number, number]];
}

// =========================================================================
// Контракт кадра WebGL2-рендера (src/render/ от prockit)
// =========================================================================

export interface AetherCameraState {
  eye: ReadonlyVec3;
  target: ReadonlyVec3;
  up: ReadonlyVec3;
  fovY: number;
  near: number;
  far: number;
  /** Интенсивность screen-shake (0..1); смещение уже применено к eye/target. */
  shake: number;
}

export interface AetherArenaRender {
  biome: BiomeId;
  /** Номер комнаты в биоме (0..3 -> 1..4). */
  room: number;
  halfW: number;
  halfD: number;
  /** Соединённые прямоугольные сегменты пола (1..8; для боссов — 1 арена). */
  segments: readonly FloorSegment[];
  /** Центр главного зала (координаты рунического круга на полу). */
  runeCenter: readonly [number, number];
  hazards: readonly ArenaHazard[];
  roomCleared: boolean;
  /** Краткая вспышка перехода между комнатами (0..1). */
  transitionFlash: number;
}

export interface AetherMeshInstance {
  mesh: AetherMeshId;
  model: Float32Array;
  material: AetherMaterialId;
  color: RgbTuple;
  /** Сила свечения (0..3.5); значения > 1.0 подсвечиваются Bloom-проходом. */
  emissive: number;
  /** Белая вспышка попадания (0..1). */
  hitFlash: number;
  /** Синий оттенок замедления/заморозки (0..1). */
  chill: number;
  castShadow: boolean;
}

export interface AetherPointLight {
  x: number;
  y: number;
  z: number;
  r: number;
  g: number;
  b: number;
  radius: number;
  intensity: number;
}

export type TelegraphKind = 'circle' | 'line' | 'ring' | 'cone';

/**
 * Чёткий телеграф атаки на полу арены (`y ≈ 0.04`).
 * Направление в плоскости XZ: `dir = [cos(angle), 0, sin(angle)]`.
 */
export interface AetherTelegraph {
  kind: TelegraphKind;
  x: number;
  z: number;
  angle: number;
  /** Радиус круга/кольца/конуса или длина луча/рывка. */
  radius: number;
  /** Ширина линии, внутренний радиус кольца или полуугол конуса (рад). */
  width: number;
  /** Прогресс зарядки (0..1) — при 1.0 происходит удар. */
  progress: number;
  color: RgbTuple;
}

export interface AetherSlashArc {
  x: number;
  y: number;
  z: number;
  /** Центральный угол в плоскости XZ (`dir = [cos(angle), 0, sin(angle)]`). */
  angle: number;
  radius: number;
  /** Полный угол дуги в радианах. */
  arcSpan: number;
  /** Прогресс затухания (0..1). */
  progress: number;
  color: RgbTuple;
  /** 3-й удар комбо / Solar Cleave — толще и ярче. */
  heavy: boolean;
}

export interface AetherLightningArc {
  x0: number;
  y0: number;
  z0: number;
  x1: number;
  y1: number;
  z1: number;
  width: number;
  alpha: number;
  color: RgbTuple;
}

export interface AetherParticle {
  x: number;
  y: number;
  z: number;
  size: number;
  r: number;
  g: number;
  b: number;
  alpha: number;
  emissive: number;
}

export interface AetherWorldBar {
  x: number;
  y: number;
  z: number;
  ratio: number;
  isElite: boolean;
}

export interface AetherPortalHint {
  x: number;
  y: number;
  z: number;
  label: string;
  color: RgbTuple;
  active: boolean;
}

export interface AetherRelicCardView {
  id: RelicId;
  keyLabel: '1' | '2' | '3';
  name: string;
  tag: string;
  desc: string;
  color: RgbTuple;
  nextLevel: number;
  hovered: boolean;
}

export interface AetherBossHud {
  name: string;
  hp: number;
  maxHp: number;
  phase: number;
  maxPhase: number;
}

export interface AetherOwnedRelicView {
  id: RelicId;
  name: string;
  color: RgbTuple;
  level: number;
}

export interface AetherHudState {
  hp: number;
  maxHp: number;
  shieldReady: boolean;
  aether: number;
  maxAether: number;
  dashReady: number; // 0..1
  biome: BiomeId;
  biomeName: string;
  roomNumber: number; // 1..4
  score: number;
  kills: number;
  comboStep: number; // 0..3
  enemiesLeft: number;
  boss: AetherBossHud | null;
  ownedRelics: readonly AetherOwnedRelicView[];
  relicChoice: readonly [AetherRelicCardView, AetherRelicCardView, AetherRelicCardView] | null;
  bannerText: string;
  bannerAlpha: number;
  hitFlash: number;
  healFlash: number;
}

export interface AetherRenderFrame {
  camera: AetherCameraState;
  arena: AetherArenaRender;
  /** Направление главного directional-света (для shadow map). */
  sunDir: readonly [number, number, number];
  instances: readonly AetherMeshInstance[];
  /** До 12 динамических источников света (жаровни, лава, снаряды, ауры, удары, порталы). */
  lights: readonly AetherPointLight[];
  telegraphs: readonly AetherTelegraph[];
  slashes: readonly AetherSlashArc[];
  lightning: readonly AetherLightningArc[];
  particles: readonly AetherParticle[];
  worldBars: readonly AetherWorldBar[];
  portalHints: readonly AetherPortalHint[];
  hud: AetherHudState;
  elapsedTime: number;
}

export interface AetherRenderer {
  init(canvas: HTMLCanvasElement, meshes: Record<AetherMeshId, MeshData>): void;
  render(frame: AetherRenderFrame): void;
  resize?(width: number, height: number): void;
  dispose?(): void;
}

// =========================================================================
// Внутреннее детерминированное состояние симуляции
// =========================================================================

export interface HeroState {
  x: number;
  z: number;
  prevX: number;
  prevZ: number;
  vx: number;
  vz: number;
  facing: number; // угол в XZ: dir = [cos(facing), sin(facing)]
  hp: number;
  maxHp: number;
  aether: number;
  maxAether: number;
  aetherRegenTicks: number;
  aetherHitCounter: number;
  comboStep: number; // 0..3
  comboWindowTicks: number;
  attackCd: number;
  attackBufferTicks: number;
  castCd: number;
  dashTicks: number;
  dashCd: number;
  dashDirX: number;
  dashDirZ: number;
  invulnTicks: number;
  aegisCd: number; // 0 = щит активен (при наличии реликвии Aegis Shield)
  hurtFlash: number;
  healFlash: number;
  walkPhase: number;
  damageBonusPct: number; // бонус от Forge-порталов
  orbitAngle: number;
  echoSlashTicks: number;
  echoSlashAngle: number;
  echoSlashDamage: number;
  echoSlashHeavy: boolean;
}

export type EnemyAiPhase = 'idle' | 'chase' | 'windup' | 'recover';

export interface EnemyState {
  id: number;
  archetype: EnemyArchetype;
  isElite: boolean;
  isBoss: boolean;
  x: number;
  z: number;
  prevX: number;
  prevZ: number;
  vx: number;
  vz: number;
  facing: number;
  hp: number;
  maxHp: number;
  bossPhase: number; // 1..3
  aiState: EnemyAiPhase;
  aiTimer: number;
  attackKind: number; // 0..3 для паттернов босса и врагов
  telegraphX: number;
  telegraphZ: number;
  telegraphAngle: number;
  telegraphDuration: number;
  hitFlash: number;
  chillTicks: number;
  burnTicks: number;
  burnDamageAccum: number;
  orbitBeamAngle: number;
}

export interface ProjectileState {
  fromHero: boolean;
  x: number;
  z: number;
  vx: number;
  vz: number;
  radius: number;
  damage: number;
  lifeTicks: number;
  bouncesLeft: number;
  colorKind: number; // 0=aether cyan, 1=prism violet, 2=enemy crimson, 3=boss magma/astral
  lastHitEnemyId: number;
}

export interface GroundZoneState {
  kind: 'frost' | 'cinder' | 'decoy' | 'healOrb';
  x: number;
  z: number;
  radius: number;
  lifeTicks: number;
  maxLife: number;
  damage: number;
}

export interface PortalState {
  x: number;
  z: number;
  reward: PortalReward;
  active: boolean;
}

export interface VisualSlash {
  x: number;
  z: number;
  angle: number;
  radius: number;
  arcSpan: number;
  age: number;
  maxAge: number;
  color: RgbTuple;
  heavy: boolean;
}

export interface VisualLightning {
  x0: number;
  y0: number;
  z0: number;
  x1: number;
  y1: number;
  z1: number;
  width: number;
  age: number;
  maxAge: number;
  color: RgbTuple;
}

export interface VisualParticle {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  size: number;
  r: number;
  g: number;
  b: number;
  emissive: number;
  age: number;
  maxAge: number;
}

export interface AetherState {
  seed: number;
  status: RunStatus;
  phase: RoomPhase;
  biome: BiomeId;
  room: number; // 0..3
  waveIndex: number; // 0..1 (кол-во волн в обычной комнате)
  tick: number;
  rngState: number;
  elapsedTime: number;
  safeTicks: number;
  hitStopTicks: number;
  shakeMag: number;
  transitionFlash: number;
  score: number;
  kills: number;
  /** Оставшиеся попытки возрождения в текущей комнате с сохранением реликвий (0..3). */
  revivesLeft: number;
  nextEnemyId: number;
  hero: HeroState;
  /** Уровни 16 реликвий (0 = нет, 1..3 = уровень). */
  relicLevels: Uint8Array;
  altarActive: boolean;
  altarClaimed: boolean;
  relicChoices: [RelicId, RelicId, RelicId] | null;
  hoveredRelicIndex: number; // -1 | 0 | 1 | 2
  portals: [PortalState, PortalState];
  enemies: EnemyState[];
  projectiles: ProjectileState[];
  zones: GroundZoneState[];
  camX: number;
  camZ: number;
  prevCamX: number;
  prevCamZ: number;
  bannerText: string;
  bannerTicks: number;
  prevButtons: number;
  prevKeysMask: number;
  // Эфемерные визуальные эффекты (не влияют на физику, но обновляются детерминированно)
  slashes: VisualSlash[];
  lightning: VisualLightning[];
  particles: VisualParticle[];
}

export type AetherSoundType =
  | 'slash'
  | 'slashHeavy'
  | 'hit'
  | 'crit'
  | 'cast'
  | 'dash'
  | 'lightning'
  | 'nova'
  | 'hurt'
  | 'shieldBreak'
  | 'kill'
  | 'bossRoar'
  | 'relicPick'
  | 'portalOpen'
  | 'portalEnter'
  | 'heal';

export interface AetherSoundEvent {
  type: AetherSoundType;
  intensity: number;
  pitch?: number;
}
