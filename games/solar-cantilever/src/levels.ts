/**
 * Конфигурации башен-головоломок Solar Cantilever (3 уровня).
 * Геометрия и физика используют один и тот же источник данных (LevelConfig),
 * поэтому разрывы моста, бортики, чаши и призма идеально совпадают визуально и физически.
 */

import type { BlockMassClass, LevelConfig } from './types';

export const RESOLUTION_WIDTH = 960;
export const RESOLUTION_HEIGHT = 540;

export const PIVOT_Y = 3.5;
export const GRAVITY = 10.5;
export const BALL_RADIUS = 0.42;
export const BALL_MASS = 1.65;
export const BLOCK_HALF_SIZE = 0.42;
export const PAN_RADIUS = 0.92;
export const PAN_BOWL_FLOOR_OFFSET = 0.08;
export const MAX_BLOCKS = 6;
export const MAX_TRAIL_SAMPLES = 6;
export const MAX_SPLASHES = 6;

export const MASS_BY_CLASS: readonly [number, number, number] = [2.4, 3.6, 1.6];
export const SCALE_BY_CLASS: readonly [number, number, number] = [1.0, 1.14, 0.86];

export function getBlockMass(massClass: BlockMassClass): number {
  return MASS_BY_CLASS[massClass];
}

export function getBlockScale(massClass: BlockMassClass): number {
  return SCALE_BY_CLASS[massClass];
}

export function getBlockHalfExtent(massClass: BlockMassClass): number {
  return BLOCK_HALF_SIZE * SCALE_BY_CLASS[massClass];
}

/** Приводит число к IEEE-754 float32 и устраняет -0 для побайтового детерминизма. */
export function f32(v: number): number {
  const r = Math.fround(v);
  return r === 0 ? 0 : r;
}

const DEFAULT_PANS = [
  {
    id: 0,
    localPos: [-3.85, 0.35, 2.05] as const,
    radius: PAN_RADIUS,
    armAnchorX: -3.85,
    armAnchorZ: 0.9,
  },
  {
    id: 1,
    localPos: [-3.85, 0.35, -2.05] as const,
    radius: PAN_RADIUS,
    armAnchorX: -3.85,
    armAnchorZ: -0.9,
  },
  {
    id: 2,
    localPos: [3.25, 0.35, 2.05] as const,
    radius: PAN_RADIUS,
    armAnchorX: 3.25,
    armAnchorZ: 0.9,
  },
  {
    id: 3,
    localPos: [3.25, 0.35, -2.05] as const,
    radius: PAN_RADIUS,
    armAnchorX: 3.25,
    armAnchorZ: -0.9,
  },
] as const;

const DEFAULT_STOPPERS = [
  {
    side: -1 as const,
    pierAnchor: [-1.45, 1.55, 0] as const,
    cantileverAnchor: [-2.35, -0.15, 0] as const,
    limitAngle: 0.04,
    stiffness: 860,
    damping: 96,
  },
  {
    side: 1 as const,
    pierAnchor: [1.45, 1.55, 0] as const,
    cantileverAnchor: [2.35, -0.15, 0] as const,
    limitAngle: -0.04,
    stiffness: 860,
    damping: 96,
  },
] as const;

const DEFAULT_SUPPLY_SLOTS = [
  [-1.7, 0.48 + BLOCK_HALF_SIZE, 3.65] as const,
  [0.0, 0.48 + BLOCK_HALF_SIZE, 3.85] as const,
  [1.7, 0.48 + BLOCK_HALF_SIZE, 3.65] as const,
  [-0.85, 0.48 + BLOCK_HALF_SIZE, 4.55] as const,
  [0.85, 0.48 + BLOCK_HALF_SIZE, 4.55] as const,
] as const;

/**
 * Уровень 0 («Солнечная арка») — витринный стартовый кадр из docs/SPEC.md §5:
 * - башня накренена на ~25° влево (roll = +0.4363 rad),
 * - слева на чаше лежит терракотовый блок, задающий крен,
 * - справа в воздухе падает оранжевый куб-противовес со шлейфом,
 * - латунный шар катится влево по наклонному желобу к разрыву моста.
 */
const LEVEL_0: LevelConfig = {
  id: 0,
  name: 'Solar Arch',
  pivotY: PIVOT_Y,
  inertiaRoll: 88,
  inertiaPitch: 76,
  restoringRoll: 72,
  restoringPitch: 110,
  dampingRoll: 46,
  dampingPitch: 44,
  maxRoll: 0.56,
  maxPitch: 0.28,
  deckSegments: [
    // Левый оторванный пролёт за разрывом моста (x ∈ [-5.35, -3.10])
    { minX: -5.35, maxX: -3.1, minZ: -1.05, maxZ: 1.05, topY: 0.95, thickness: 0.36 },
    // Основной пролёт с желобом и приёмником-призмой (явный открытый разрыв на x ∈ (-3.10, -1.85))
    { minX: -1.85, maxX: 5.55, minZ: -1.05, maxZ: 1.05, topY: 0.95, thickness: 0.36 },
  ],
  rails: [
    // Бортики на левом оторванном участке
    { minX: -5.35, maxX: -3.1, minZ: 0.91, maxZ: 1.05, baseY: 0.95, height: 0.3 },
    { minX: -5.35, maxX: -3.1, minZ: -1.05, maxZ: -0.91, baseY: 0.95, height: 0.3 },
    { minX: -5.35, maxX: -5.2, minZ: -0.91, maxZ: 0.91, baseY: 0.95, height: 0.32 },
    // Бортики основного желоба (оставляют разрыв моста слева полностью открытым!)
    { minX: -1.85, maxX: 5.55, minZ: 0.91, maxZ: 1.05, baseY: 0.95, height: 0.32 },
    { minX: -1.85, maxX: 5.55, minZ: -1.05, maxZ: -0.91, baseY: 0.95, height: 0.32 },
    // Правый торцевой упор за приёмником-призмой
    { minX: 5.4, maxX: 5.55, minZ: -0.91, maxZ: 0.91, baseY: 0.95, height: 0.38 },
  ],
  arches: [
    { minX: -5.25, maxX: -3.15, bottomY: -0.55, topY: 0.59, thicknessZ: 1.55 },
    { minX: -1.8, maxX: -0.4, bottomY: -0.62, topY: 0.59, thicknessZ: 1.6 },
    { minX: 0.4, maxX: 2.85, bottomY: -0.62, topY: 0.59, thicknessZ: 1.6 },
    { minX: 2.85, maxX: 5.4, bottomY: -0.55, topY: 0.59, thicknessZ: 1.55 },
  ],
  pans: DEFAULT_PANS,
  stoppers: DEFAULT_STOPPERS,
  prism: {
    localPos: [4.88, 0.95 + BALL_RADIUS, 0],
    radius: 0.72,
  },
  supplySlots: DEFAULT_SUPPLY_SLOTS,
  initialRoll: 0.436332, // ровно +25.0° влево
  initialPitch: 0.042,
  initialRollVel: 0.055,
  initialPitchVel: 0,
  initialCamera: {
    azimuth: 0.16,
    elevation: 0.3,
    distance: 18.2,
  },
  // Латунный шар катится влево по желобу прямо к разрыву моста (-1.85), оставляя ~1.1 с на перехват баланса
  initialBallLocalPos: [0.55, 0.95 + BALL_RADIUS, 0.02],
  initialBallLocalVel: [-1.25, 0, 0.02],
  initialBlocks: [
    // Блок 0: лежит на левой ближней чаше (создаёт крен 25°)
    {
      mode: 'seated',
      panIndex: 0,
      stackSlot: 0,
      massClass: 1, // тяжёлый
      pos: [0, 0, 0], // пересчитывается точно по чаше при loadLevel
      vel: [0, 0, 0],
      angVel: [0, 0, 0],
      quat: [0, 0, 0, 1],
    },
    // Блок 1: падает в воздухе справа над правой ближней чашей (витринный постер, чисто отделён от призмы!)
    {
      mode: 'falling',
      panIndex: -1,
      stackSlot: 0,
      massClass: 0,
      pos: [2.78, 7.35, 2.02],
      vel: [0.05, -4.1, -0.02],
      angVel: [0.65, 0.4, -0.85],
      quat: [0.14, 0.21, -0.18, 0.9502631],
      trail: [
        { x: 2.75, y: 8.85, z: 2.03, vy: -1.6 },
        { x: 2.758, y: 8.52, z: 2.03, vy: -2.2 },
        { x: 2.765, y: 8.2, z: 2.025, vy: -2.8 },
        { x: 2.771, y: 7.88, z: 2.025, vy: -3.4 },
        { x: 2.776, y: 7.58, z: 2.02, vy: -3.8 },
      ],
    },
    // Блоки 2..4: резервные противовесы на причальной площадке у пирса
    {
      mode: 'reserve',
      panIndex: -1,
      stackSlot: 0,
      massClass: 0,
      pos: DEFAULT_SUPPLY_SLOTS[0],
      vel: [0, 0, 0],
      angVel: [0, 0, 0],
      quat: [0, 0.12, 0, 0.9927739],
    },
    {
      mode: 'reserve',
      panIndex: -1,
      stackSlot: 1,
      massClass: 1,
      pos: DEFAULT_SUPPLY_SLOTS[1],
      vel: [0, 0, 0],
      angVel: [0, 0, 0],
      quat: [0, -0.08, 0, 0.9967949],
    },
    {
      mode: 'reserve',
      panIndex: -1,
      stackSlot: 2,
      massClass: 2,
      pos: DEFAULT_SUPPLY_SLOTS[2],
      vel: [0, 0, 0],
      angVel: [0, 0, 0],
      quat: [0, 0.2, 0, 0.9797959],
    },
  ],
};

/**
 * Уровень 1 («Двойной канал») — головоломка с шиканой и поперечным креном (pitch + roll).
 */
const LEVEL_1: LevelConfig = {
  id: 1,
  name: 'Twin Channel',
  pivotY: PIVOT_Y,
  inertiaRoll: 150,
  inertiaPitch: 95,
  restoringRoll: 120,
  restoringPitch: 130,
  dampingRoll: 44,
  dampingPitch: 38,
  maxRoll: 0.56,
  maxPitch: 0.32,
  deckSegments: [
    // Левый оторванный участок
    { minX: -5.35, maxX: -4.2, minZ: -1.45, maxZ: 1.45, topY: 0.95, thickness: 0.36 },
    // Левый приёмный мост до шиканы
    { minX: -2.9, maxX: 0.35, minZ: -1.45, maxZ: 1.45, topY: 0.95, thickness: 0.36 },
    // Дальний безопасный обходной канал (z ∈ [-1.45, 0.15]) мимо выреза на ближней стороне
    { minX: 0.35, maxX: 2.25, minZ: -1.45, maxZ: 0.15, topY: 0.95, thickness: 0.36 },
    // Правая площадка с призмой
    { minX: 2.25, maxX: 5.45, minZ: -1.45, maxZ: 1.45, topY: 0.95, thickness: 0.36 },
  ],
  rails: [
    { minX: -2.9, maxX: 5.45, minZ: -1.45, maxZ: -1.31, baseY: 0.95, height: 0.28 },
    { minX: -2.9, maxX: 0.35, minZ: 1.31, maxZ: 1.45, baseY: 0.95, height: 0.28 },
    { minX: 2.25, maxX: 5.45, minZ: 1.31, maxZ: 1.45, baseY: 0.95, height: 0.28 },
    // Центральный бетонный разделитель
    { minX: -0.5, maxX: 1.9, minZ: -0.1, maxZ: 0.15, baseY: 0.95, height: 0.32 },
    { minX: 5.3, maxX: 5.45, minZ: -1.31, maxZ: 1.31, baseY: 0.95, height: 0.34 },
  ],
  arches: [
    { minX: -5.25, maxX: -4.22, bottomY: -0.55, topY: 0.59, thicknessZ: 2.1 },
    { minX: -2.85, maxX: -0.35, bottomY: -0.65, topY: 0.59, thicknessZ: 2.1 },
    { minX: 0.35, maxX: 2.75, bottomY: -0.65, topY: 0.59, thicknessZ: 2.1 },
    { minX: 2.75, maxX: 5.25, bottomY: -0.55, topY: 0.59, thicknessZ: 2.1 },
  ],
  pans: DEFAULT_PANS,
  stoppers: DEFAULT_STOPPERS,
  prism: {
    localPos: [4.55, 0.95 + BALL_RADIUS, -0.75],
    radius: 0.72,
  },
  supplySlots: DEFAULT_SUPPLY_SLOTS,
  initialRoll: 0.26,
  initialPitch: 0.14,
  initialRollVel: 0.02,
  initialPitchVel: 0,
  initialCamera: {
    azimuth: 0.38,
    elevation: 0.42,
    distance: 17.2,
  },
  initialBallLocalPos: [-1.5, 0.95 + BALL_RADIUS, 0.72],
  initialBallLocalVel: [-0.8, 0, 0],
  initialBlocks: [
    {
      mode: 'seated',
      panIndex: 0,
      stackSlot: 0,
      massClass: 0,
      pos: [0, 0, 0],
      vel: [0, 0, 0],
      angVel: [0, 0, 0],
      quat: [0, 0, 0, 1],
    },
    {
      mode: 'reserve',
      panIndex: -1,
      stackSlot: 0,
      massClass: 0,
      pos: DEFAULT_SUPPLY_SLOTS[0],
      vel: [0, 0, 0],
      angVel: [0, 0, 0],
      quat: [0, 0, 0, 1],
    },
    {
      mode: 'reserve',
      panIndex: -1,
      stackSlot: 1,
      massClass: 1,
      pos: DEFAULT_SUPPLY_SLOTS[1],
      vel: [0, 0, 0],
      angVel: [0, 0, 0],
      quat: [0, 0, 0, 1],
    },
    {
      mode: 'reserve',
      panIndex: -1,
      stackSlot: 2,
      massClass: 0,
      pos: DEFAULT_SUPPLY_SLOTS[2],
      vel: [0, 0, 0],
      angVel: [0, 0, 0],
      quat: [0, 0, 0, 1],
    },
    {
      mode: 'reserve',
      panIndex: -1,
      stackSlot: 3,
      massClass: 2,
      pos: DEFAULT_SUPPLY_SLOTS[3],
      vel: [0, 0, 0],
      angVel: [0, 0, 0],
      quat: [0, 0, 0, 1],
    },
  ],
};

/**
 * Уровень 2 («Высокий шпиль») — узкая чувствительная консоль с двойным разрывом.
 */
const LEVEL_2: LevelConfig = {
  id: 2,
  name: 'High Spire',
  pivotY: PIVOT_Y,
  inertiaRoll: 120,
  inertiaPitch: 85,
  restoringRoll: 96,
  restoringPitch: 120,
  dampingRoll: 34,
  dampingPitch: 32,
  maxRoll: 0.58,
  maxPitch: 0.3,
  deckSegments: [
    { minX: -5.35, maxX: -4.25, minZ: -0.92, maxZ: 0.92, topY: 0.95, thickness: 0.36 },
    { minX: -2.95, maxX: 1.05, minZ: -0.92, maxZ: 0.92, topY: 0.95, thickness: 0.36 },
    // Узкий мостик мимо выреза по +Z
    { minX: 1.05, maxX: 2.35, minZ: -0.92, maxZ: 0.08, topY: 0.95, thickness: 0.36 },
    { minX: 2.35, maxX: 5.45, minZ: -0.92, maxZ: 0.92, topY: 0.95, thickness: 0.36 },
  ],
  rails: [
    { minX: -2.95, maxX: 5.45, minZ: -0.92, maxZ: -0.78, baseY: 0.95, height: 0.26 },
    { minX: -2.95, maxX: 1.05, minZ: 0.78, maxZ: 0.92, baseY: 0.95, height: 0.26 },
    { minX: 2.35, maxX: 5.45, minZ: 0.78, maxZ: 0.92, baseY: 0.95, height: 0.26 },
    { minX: 5.3, maxX: 5.45, minZ: -0.78, maxZ: 0.78, baseY: 0.95, height: 0.34 },
  ],
  arches: [
    { minX: -5.25, maxX: -4.27, bottomY: -0.55, topY: 0.59, thicknessZ: 1.35 },
    { minX: -2.9, maxX: -0.35, bottomY: -0.65, topY: 0.59, thicknessZ: 1.4 },
    { minX: 0.35, maxX: 2.75, bottomY: -0.65, topY: 0.59, thicknessZ: 1.4 },
    { minX: 2.75, maxX: 5.25, bottomY: -0.55, topY: 0.59, thicknessZ: 1.35 },
  ],
  pans: DEFAULT_PANS,
  stoppers: DEFAULT_STOPPERS,
  prism: {
    localPos: [4.7, 0.95 + BALL_RADIUS, -0.3],
    radius: 0.68,
  },
  supplySlots: DEFAULT_SUPPLY_SLOTS,
  initialRoll: 0.34,
  initialPitch: 0.08,
  initialRollVel: 0.04,
  initialPitchVel: 0,
  initialCamera: {
    azimuth: 0.24,
    elevation: 0.36,
    distance: 16.8,
  },
  initialBallLocalPos: [-1.7, 0.95 + BALL_RADIUS, 0.22],
  initialBallLocalVel: [-1.6, 0, 0],
  initialBlocks: [
    {
      mode: 'seated',
      panIndex: 0,
      stackSlot: 0,
      massClass: 1,
      pos: [0, 0, 0],
      vel: [0, 0, 0],
      angVel: [0, 0, 0],
      quat: [0, 0, 0, 1],
    },
    {
      mode: 'seated',
      panIndex: 3,
      stackSlot: 0,
      massClass: 2,
      pos: [0, 0, 0],
      vel: [0, 0, 0],
      angVel: [0, 0, 0],
      quat: [0, 0, 0, 1],
    },
    {
      mode: 'reserve',
      panIndex: -1,
      stackSlot: 0,
      massClass: 0,
      pos: DEFAULT_SUPPLY_SLOTS[0],
      vel: [0, 0, 0],
      angVel: [0, 0, 0],
      quat: [0, 0, 0, 1],
    },
    {
      mode: 'reserve',
      panIndex: -1,
      stackSlot: 1,
      massClass: 1,
      pos: DEFAULT_SUPPLY_SLOTS[1],
      vel: [0, 0, 0],
      angVel: [0, 0, 0],
      quat: [0, 0, 0, 1],
    },
    {
      mode: 'reserve',
      panIndex: -1,
      stackSlot: 2,
      massClass: 2,
      pos: DEFAULT_SUPPLY_SLOTS[2],
      vel: [0, 0, 0],
      angVel: [0, 0, 0],
      quat: [0, 0, 0, 1],
    },
  ],
};

export const LEVELS: readonly LevelConfig[] = [LEVEL_0, LEVEL_1, LEVEL_2];

export function getLevelConfig(levelIndex: number): LevelConfig {
  const idx = ((levelIndex % LEVELS.length) + LEVELS.length) % LEVELS.length;
  return LEVELS[idx];
}
