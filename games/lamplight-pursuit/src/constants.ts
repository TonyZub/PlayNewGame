/**
 * Константы мира, физики платформера, фонаря и ИИ для Lamplight Pursuit.
 */

export const VIEW_WIDTH = 960;
export const VIEW_HEIGHT = 540;

export const WORLD_WIDTH = 1440;
export const WORLD_HEIGHT = 1800;

export const STATE_VERSION = 1;
export const DEFAULT_LAYOUT_SEED = 0x4c414d50; // "LAMP"
export const DEFAULT_RNG_SEED = 0x504e474c; // "PNGL"

// Герой
export const HERO_HALF_W = 11;
export const HERO_HALF_H = 21;
export const GRAVITY = 1380;
export const MAX_FALL_SPEED = 680;
export const WALL_SLIDE_SPEED = 135;

export const RUN_ACCEL_GROUND = 2600;
export const RUN_ACCEL_AIR = 1700;
export const RUN_FRICTION_GROUND = 2400;
export const RUN_DRAG_AIR = 280;
export const RUN_MAX_SPEED = 290;

export const JUMP_SPEED = 565;
export const JUMP_CUT_MULTIPLIER = 0.55;
export const WALL_JUMP_VX = 315;
export const WALL_JUMP_VY = 540;
export const WALL_JUMP_LOCK = 0.12;

export const COYOTE_TIME = 0.1;
export const JUMP_BUFFER_TIME = 0.12;

// Фонарь
export const LANTERN_RANGE_NORMAL = 360;
export const LANTERN_RANGE_FOCUSED = 460;
export const LANTERN_CONE_NORMAL = 0.38; // полуугол (рад)
export const LANTERN_CONE_FOCUSED = 0.22;
export const OIL_DRAIN_NORMAL = 0.015;
export const OIL_DRAIN_FOCUSED = 0.044;
export const OIL_REFILL_FLASK = 0.4;
export const BARRICADE_BURN_RATE = 0.85;
export const BARRICADE_BURN_FOCUSED = 1.65;

// Колбы и маяк
export const FLASK_RADIUS = 20;
export const BEACON_RADIUS = 38;
export const BEACON_IGNITE_RATE = 1.4;

// Преследователи
export const STALKER_COUNT = 4;
export const STALKER_RADIUS = 16;
export const STALKER_SPEED = 218;
export const STALKER_JUMP_SPEED = 570;
export const STALKER_GRAVITY = 1380;
export const STALKER_BLIND_GAIN = 1.65;
export const STALKER_BLIND_GAIN_FOCUSED = 2.8;
export const STALKER_BLIND_DECAY = 0.65;
export const STALKER_BLIND_THRESHOLD = 0.35;
export const STALKER_RETREAT_SPEED = 155;
export const STALKER_KILL_DIST = 22;

// Verlet
export const TAIL_NODES = 6;
export const TAIL_SEG_LEN = 11;
export const LIMB_NODES = 4;
export const LIMB_REACH = 28;
export const MAX_PATH_LEN = 24;

// Камера
export const CAMERA_SMOOTH = 7.5;
export const CAMERA_LOOKAHEAD_X = 72;
export const CAMERA_LOOKAHEAD_Y = 24;

/**
 * Детерминированное квантование вещественного числа на ту же сетку, что и BitWriter.writeFixed.
 * Обеспечивает побайтовое совпадение симуляции до и после serialize/deserialize.
 */
export function snapFixed(value: number, min: number, max: number, bits: number): number {
  const clamped = value >= max ? max : value > min ? value : min;
  if (bits === 0 || max === min) return min;
  const mask = bits === 32 ? 0xffffffff : (1 << bits) - 1;
  const q = Math.round(((clamped - min) / (max - min)) * mask);
  return min + (q / mask) * (max - min);
}
