/**
 * Конфигурации башен-головоломок Solar Cantilever (5 уровней возрастающей сложности).
 * Геометрия и физика используют один и тот же источник данных (LevelConfig),
 * поэтому разрывы моста, бортики, чаши и призма идеально совпадают визуально и физически.
 * Каждый уровень имеет устойчивый старт (300 тиков бездействия без падения шара в море).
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

const ASYMMETRIC_PANS = [
  // Длинное левое плечо (x = -4.45) против короткого правого плеча (x = +2.65):
  // лёгкий груз (1.6) на z = +2.05 идеально уравновешивает по pitch стандартный (2.4) на z = -1.37!
  {
    id: 0,
    localPos: [-4.45, 0.35, 2.05] as const,
    radius: PAN_RADIUS,
    armAnchorX: -4.45,
    armAnchorZ: 0.9,
  },
  {
    id: 1,
    localPos: [-4.45, 0.35, -2.05] as const,
    radius: PAN_RADIUS,
    armAnchorX: -4.45,
    armAnchorZ: -0.9,
  },
  {
    id: 2,
    localPos: [2.65, 0.35, 1.37] as const,
    radius: PAN_RADIUS,
    armAnchorX: 2.65,
    armAnchorZ: 0.85,
  },
  {
    id: 3,
    localPos: [2.65, 0.35, -1.37] as const,
    radius: PAN_RADIUS,
    armAnchorX: 2.65,
    armAnchorZ: -0.85,
  },
] as const;

const DEFAULT_STOPPERS = [
  {
    side: -1 as const,
    pierAnchor: [-1.45, 1.55, 0] as const,
    cantileverAnchor: [-2.35, -0.15, 0] as const,
    limitAngle: 0.085,
    stiffness: 860,
    damping: 96,
  },
  {
    side: 1 as const,
    pierAnchor: [1.45, 1.55, 0] as const,
    cantileverAnchor: [2.35, -0.15, 0] as const,
    limitAngle: -0.085,
    stiffness: 860,
    damping: 96,
  },
] as const;

const TWIN_LOCK_STOPPERS = [
  {
    side: -1 as const,
    pierAnchor: [-1.45, 1.55, 0] as const,
    cantileverAnchor: [-2.35, -0.15, 0] as const,
    limitAngle: 0.02,
    stiffness: 920,
    damping: 105,
  },
  {
    side: 1 as const,
    pierAnchor: [1.45, 1.55, 0] as const,
    cantileverAnchor: [2.35, -0.15, 0] as const,
    limitAngle: -0.02,
    stiffness: 920,
    damping: 105,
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
 * Уровень 1/5 («Solar Arch») — знакомство с балансом консоли, противовесами и левым стопором.
 */
const LEVEL_0: LevelConfig = {
  id: 0,
  name: 'Solar Arch',
  subtitle: 'Shift weight to the right pans to guide the brass sphere.',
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
    { minX: -5.35, maxX: -3.1, minZ: 0.91, maxZ: 1.05, baseY: 0.95, height: 0.3 },
    { minX: -5.35, maxX: -3.1, minZ: -1.05, maxZ: -0.91, baseY: 0.95, height: 0.3 },
    { minX: -5.35, maxX: -5.2, minZ: -0.91, maxZ: 0.91, baseY: 0.95, height: 0.32 },
    { minX: -1.85, maxX: 5.55, minZ: 0.91, maxZ: 1.05, baseY: 0.95, height: 0.32 },
    { minX: -1.85, maxX: 5.55, minZ: -1.05, maxZ: -0.91, baseY: 0.95, height: 0.32 },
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
  initialRoll: 0.098,
  initialPitch: 0,
  initialRollVel: 0,
  initialPitchVel: 0,
  initialStoppers: [true, false],
  initialCamera: {
    azimuth: 0.2,
    elevation: 0.3,
    distance: 18.3,
  },
  initialBallLocalPos: [-0.35, 0.95 + BALL_RADIUS, 0],
  initialBallLocalVel: [0, 0, 0],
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
      mode: 'seated',
      panIndex: 3,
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
 * Уровень 2/5 («Gap Vault») — ступенчатый разрыв в центре моста:
 * нужен разгон и перекат/перелёт через провал (x ∈ (0.95, 1.85)) на нижнюю правую секцию.
 */
const LEVEL_1: LevelConfig = {
  id: 1,
  name: 'Gap Vault',
  subtitle: 'Build rolling momentum from the left span to clear the mid-bridge gap.',
  pivotY: PIVOT_Y,
  inertiaRoll: 86,
  inertiaPitch: 78,
  restoringRoll: 68,
  restoringPitch: 112,
  dampingRoll: 42,
  dampingPitch: 44,
  maxRoll: 0.56,
  maxPitch: 0.28,
  deckSegments: [
    // Длинная разгонная секция слева с торцевым упором (безопасна при крене влево)
    { minX: -4.95, maxX: 0.95, minZ: -1.05, maxZ: 1.05, topY: 0.98, thickness: 0.36 },
    // Правая приёмная секция чуть ниже (topY = 0.78) за разрывом 0.90 ед. (x ∈ (0.95, 1.85))
    { minX: 1.85, maxX: 5.55, minZ: -1.05, maxZ: 1.05, topY: 0.78, thickness: 0.36 },
  ],
  rails: [
    { minX: -4.95, maxX: 0.95, minZ: 0.91, maxZ: 1.05, baseY: 0.98, height: 0.32 },
    { minX: -4.95, maxX: 0.95, minZ: -1.05, maxZ: -0.91, baseY: 0.98, height: 0.32 },
    // Левый торцевой упор позволяет безопасно откатить шар назад для разгона
    { minX: -4.95, maxX: -4.8, minZ: -0.91, maxZ: 0.91, baseY: 0.98, height: 0.38 },
    { minX: 1.85, maxX: 5.55, minZ: 0.91, maxZ: 1.05, baseY: 0.78, height: 0.34 },
    { minX: 1.85, maxX: 5.55, minZ: -1.05, maxZ: -0.91, baseY: 0.78, height: 0.34 },
    { minX: 5.4, maxX: 5.55, minZ: -0.91, maxZ: 0.91, baseY: 0.78, height: 0.4 },
  ],
  arches: [
    { minX: -4.85, maxX: -2.6, bottomY: -0.55, topY: 0.62, thicknessZ: 1.55 },
    { minX: -2.6, maxX: -0.4, bottomY: -0.62, topY: 0.62, thicknessZ: 1.6 },
    { minX: 0.4, maxX: 0.95, bottomY: -0.52, topY: 0.62, thicknessZ: 1.55 },
    { minX: 1.9, maxX: 5.4, bottomY: -0.58, topY: 0.42, thicknessZ: 1.55 },
  ],
  pans: DEFAULT_PANS,
  stoppers: DEFAULT_STOPPERS,
  prism: {
    localPos: [4.85, 0.78 + BALL_RADIUS, 0],
    radius: 0.72,
  },
  supplySlots: DEFAULT_SUPPLY_SLOTS,
  initialRoll: 0.095,
  initialPitch: 0,
  initialRollVel: 0,
  initialPitchVel: 0,
  initialStoppers: [true, false],
  initialCamera: {
    azimuth: 0.18,
    elevation: 0.31,
    distance: 18.4,
  },
  // Шар стоит на левой разгонной дорожке: лёгкий крен вправо не даст скорости, нужен сильный разгон!
  initialBallLocalPos: [-3.45, 0.98 + BALL_RADIUS, 0],
  initialBallLocalVel: [0, 0, 0],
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
      mode: 'seated',
      panIndex: 3,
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
      massClass: 1, // тяжёлый
      pos: DEFAULT_SUPPLY_SLOTS[0],
      vel: [0, 0, 0],
      angVel: [0, 0, 0],
      quat: [0, 0.1, 0, 0.9949874],
    },
    {
      mode: 'reserve',
      panIndex: -1,
      stackSlot: 1,
      massClass: 1, // второй тяжёлый для крутого разгона
      pos: DEFAULT_SUPPLY_SLOTS[1],
      vel: [0, 0, 0],
      angVel: [0, 0, 0],
      quat: [0, -0.1, 0, 0.9949874],
    },
    {
      mode: 'reserve',
      panIndex: -1,
      stackSlot: 2,
      massClass: 0,
      pos: DEFAULT_SUPPLY_SLOTS[2],
      vel: [0, 0, 0],
      angVel: [0, 0, 0],
      quat: [0, 0.18, 0, 0.9836666],
    },
  ],
};

/**
 * Уровень 3/5 («Asymmetric Crane») — несимметричные плечи консоли:
 * левое плечо длиннее правого (4.45 против 2.65), нужно комбинировать тяжёлые и лёгкие блоки.
 */
const LEVEL_2: LevelConfig = {
  id: 2,
  name: 'Asymmetric Crane',
  subtitle: 'Overcome the longer left lever by stacking heavy blocks on the shorter right arm.',
  pivotY: PIVOT_Y,
  inertiaRoll: 96,
  inertiaPitch: 82,
  restoringRoll: 76,
  restoringPitch: 118,
  dampingRoll: 46,
  dampingPitch: 44,
  maxRoll: 0.56,
  maxPitch: 0.28,
  deckSegments: [
    // Левый оторванный сегмент за провалом (x ∈ [-5.35, -3.55])
    { minX: -5.35, maxX: -3.55, minZ: -1.0, maxZ: 1.0, topY: 0.95, thickness: 0.36 },
    // Основной мост с подъёмом к призме на правом конце
    { minX: -2.25, maxX: 5.25, minZ: -1.0, maxZ: 1.0, topY: 0.95, thickness: 0.36 },
  ],
  rails: [
    { minX: -5.35, maxX: -3.55, minZ: 0.86, maxZ: 1.0, baseY: 0.95, height: 0.3 },
    { minX: -5.35, maxX: -3.55, minZ: -1.0, maxZ: -0.86, baseY: 0.95, height: 0.3 },
    { minX: -2.25, maxX: 5.25, minZ: 0.86, maxZ: 1.0, baseY: 0.95, height: 0.32 },
    { minX: -2.25, maxX: 5.25, minZ: -1.0, maxZ: -0.86, baseY: 0.95, height: 0.32 },
    { minX: 5.1, maxX: 5.25, minZ: -0.86, maxZ: 0.86, baseY: 0.95, height: 0.38 },
  ],
  arches: [
    { minX: -5.25, maxX: -3.6, bottomY: -0.55, topY: 0.59, thicknessZ: 1.5 },
    { minX: -2.2, maxX: -0.4, bottomY: -0.62, topY: 0.59, thicknessZ: 1.55 },
    { minX: 0.4, maxX: 2.8, bottomY: -0.62, topY: 0.59, thicknessZ: 1.55 },
    { minX: 2.8, maxX: 5.15, bottomY: -0.52, topY: 0.59, thicknessZ: 1.45 },
  ],
  pans: ASYMMETRIC_PANS,
  stoppers: DEFAULT_STOPPERS,
  prism: {
    localPos: [4.55, 0.95 + BALL_RADIUS, 0],
    radius: 0.72,
  },
  supplySlots: DEFAULT_SUPPLY_SLOTS,
  initialRoll: 0.092,
  initialPitch: 0,
  initialRollVel: 0,
  initialPitchVel: 0,
  initialStoppers: [true, false],
  initialCamera: {
    azimuth: 0.22,
    elevation: 0.32,
    distance: 18.6,
  },
  initialBallLocalPos: [-0.55, 0.95 + BALL_RADIUS, 0],
  initialBallLocalVel: [0, 0, 0],
  initialBlocks: [
    // Лёгкий (1.6) на длинном левом плече (-4.45, +2.05) + стандартный (2.4) на коротком правом (+2.65, -1.37)
    // -> точный баланс pitch = 0 и мягкий крен на левый стопор!
    {
      mode: 'seated',
      panIndex: 0,
      stackSlot: 0,
      massClass: 2,
      pos: [0, 0, 0],
      vel: [0, 0, 0],
      angVel: [0, 0, 0],
      quat: [0, 0, 0, 1],
    },
    {
      mode: 'seated',
      panIndex: 3,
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
      massClass: 1, // тяжёлый
      pos: DEFAULT_SUPPLY_SLOTS[0],
      vel: [0, 0, 0],
      angVel: [0, 0, 0],
      quat: [0, 0.08, 0, 0.9967949],
    },
    {
      mode: 'reserve',
      panIndex: -1,
      stackSlot: 1,
      massClass: 1, // второй тяжёлый
      pos: DEFAULT_SUPPLY_SLOTS[1],
      vel: [0, 0, 0],
      angVel: [0, 0, 0],
      quat: [0, -0.14, 0, 0.9901515],
    },
    {
      mode: 'reserve',
      panIndex: -1,
      stackSlot: 2,
      massClass: 2, // лёгкий для тонкой подстройки
      pos: DEFAULT_SUPPLY_SLOTS[2],
      vel: [0, 0, 0],
      angVel: [0, 0, 0],
      quat: [0, 0.2, 0, 0.9797959],
    },
  ],
};

/**
 * Уровень 4/5 («Twin Lock») — двойной гидравлический стопор и шикана:
 * оба стопора включены на старте; нужно разблокировать правый (2/E) и провести шар по дальнему обходному каналу.
 */
const LEVEL_3: LevelConfig = {
  id: 3,
  name: 'Twin Lock',
  subtitle: 'Release the right stopper (2/E) and pitch back to bypass the front cutout.',
  pivotY: PIVOT_Y,
  inertiaRoll: 118,
  inertiaPitch: 86,
  restoringRoll: 102,
  restoringPitch: 116,
  dampingRoll: 44,
  dampingPitch: 40,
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
    { minX: -2.9, maxX: 5.45, minZ: -1.45, maxZ: -1.31, baseY: 0.95, height: 0.32 },
    { minX: -2.9, maxX: 0.35, minZ: 1.31, maxZ: 1.45, baseY: 0.95, height: 0.32 },
    { minX: 2.25, maxX: 5.45, minZ: 1.31, maxZ: 1.45, baseY: 0.95, height: 0.32 },
    // Центральный бетонный разделитель
    { minX: -0.5, maxX: 1.9, minZ: -0.1, maxZ: 0.15, baseY: 0.95, height: 0.34 },
    { minX: 5.3, maxX: 5.45, minZ: -1.31, maxZ: 1.31, baseY: 0.95, height: 0.38 },
  ],
  arches: [
    { minX: -5.25, maxX: -4.22, bottomY: -0.55, topY: 0.59, thicknessZ: 2.1 },
    { minX: -2.85, maxX: -0.35, bottomY: -0.65, topY: 0.59, thicknessZ: 2.1 },
    { minX: 0.35, maxX: 2.75, bottomY: -0.65, topY: 0.59, thicknessZ: 2.1 },
    { minX: 2.75, maxX: 5.25, bottomY: -0.55, topY: 0.59, thicknessZ: 2.1 },
  ],
  pans: DEFAULT_PANS,
  stoppers: TWIN_LOCK_STOPPERS,
  prism: {
    localPos: [4.55, 0.95 + BALL_RADIUS, -0.75],
    radius: 0.72,
  },
  supplySlots: DEFAULT_SUPPLY_SLOTS,
  initialRoll: 0.02,
  initialPitch: 0,
  initialRollVel: 0,
  initialPitchVel: 0,
  // Оба гидравлических стопора включены на старте: игрок осознанно снимает нужный замок!
  initialStoppers: [true, true],
  initialCamera: {
    azimuth: 0.34,
    elevation: 0.4,
    distance: 18.6,
  },
  initialBallLocalPos: [-1.25, 0.95 + BALL_RADIUS, 0],
  initialBallLocalVel: [0, 0, 0],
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
      mode: 'seated',
      panIndex: 3,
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
      massClass: 1,
      pos: DEFAULT_SUPPLY_SLOTS[0],
      vel: [0, 0, 0],
      angVel: [0, 0, 0],
      quat: [0, 0, 0, 1],
    },
    {
      mode: 'reserve',
      panIndex: -1,
      stackSlot: 1,
      massClass: 0,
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

/**
 * Уровень 5/5 («High Spire») — финал: узкий чувствительный виадук с 2D-балансом pitch + roll
 * и боковым вырезом перед призмой.
 */
const LEVEL_4: LevelConfig = {
  id: 4,
  name: 'High Spire',
  subtitle: 'Master 2D pitch and roll balance along the narrow dual-gap spire.',
  pivotY: PIVOT_Y,
  inertiaRoll: 86,
  inertiaPitch: 70,
  restoringRoll: 82,
  restoringPitch: 102,
  dampingRoll: 36,
  dampingPitch: 34,
  maxRoll: 0.58,
  maxPitch: 0.3,
  deckSegments: [
    { minX: -5.35, maxX: -4.25, minZ: -0.92, maxZ: 0.92, topY: 0.95, thickness: 0.36 },
    { minX: -2.95, maxX: 0.95, minZ: -0.92, maxZ: 0.92, topY: 0.95, thickness: 0.36 },
    // Узкий мостик мимо выреза по +Z (нужен мягкий pitch назад по -Z!)
    { minX: 0.95, maxX: 2.35, minZ: -0.92, maxZ: 0.05, topY: 0.95, thickness: 0.36 },
    { minX: 2.35, maxX: 5.45, minZ: -0.92, maxZ: 0.92, topY: 0.95, thickness: 0.36 },
  ],
  rails: [
    { minX: -2.95, maxX: 5.45, minZ: -0.92, maxZ: -0.78, baseY: 0.95, height: 0.3 },
    { minX: -2.95, maxX: 0.95, minZ: 0.78, maxZ: 0.92, baseY: 0.95, height: 0.3 },
    { minX: 2.35, maxX: 5.45, minZ: 0.78, maxZ: 0.92, baseY: 0.95, height: 0.3 },
    { minX: 5.3, maxX: 5.45, minZ: -0.78, maxZ: 0.78, baseY: 0.95, height: 0.38 },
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
    localPos: [4.75, 0.95 + BALL_RADIUS, -0.32],
    radius: 0.68,
  },
  supplySlots: DEFAULT_SUPPLY_SLOTS,
  initialRoll: 0.095,
  initialPitch: 0,
  initialRollVel: 0,
  initialPitchVel: 0,
  initialStoppers: [true, false],
  initialCamera: {
    azimuth: 0.24,
    elevation: 0.35,
    distance: 18.4,
  },
  initialBallLocalPos: [-0.65, 0.95 + BALL_RADIUS, 0],
  initialBallLocalVel: [0, 0, 0],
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
      mode: 'seated',
      panIndex: 3,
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
      massClass: 2,
      pos: DEFAULT_SUPPLY_SLOTS[2],
      vel: [0, 0, 0],
      angVel: [0, 0, 0],
      quat: [0, 0, 0, 1],
    },
  ],
};

export const LEVELS: readonly LevelConfig[] = [LEVEL_0, LEVEL_1, LEVEL_2, LEVEL_3, LEVEL_4];

export function getLevelConfig(levelIndex: number): LevelConfig {
  const idx = ((levelIndex % LEVELS.length) + LEVELS.length) % LEVELS.length;
  return LEVELS[idx];
}
