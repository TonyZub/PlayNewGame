/**
 * Константы геймплея, физики цепочки и сериализации для Jade Serpent.
 */

export const VIEW_WIDTH = 960;
export const VIEW_HEIGHT = 540;

export const STATE_VERSION = 1;
export const DEFAULT_RNG_SEED = 0x4a414445; // "JADE"
export const LEVEL_COUNT = 12;

export const ORB_RADIUS = 16;
export const ORB_DIAMETER = ORB_RADIUS * 2; // 32 px
export const SHOT_SPEED = 760; // px/s
export const SHOT_COOLDOWN = 0.16; // s
export const RECOIL_DECAY = 5.5;

export const MAX_CHAIN_ORBS = 180;
export const MAX_SHOTS = 8;
export const MAX_BURSTS = 16;

export const PULLBACK_SPEED = 460; // px/s — магнитный откат краёв разрыва одного цвета
export const REVERSE_SPEED = 165; // px/s — откат всей цепочки при спецшаре Reverse
export const SLOW_DURATION = 5.5; // s
export const SLOW_FACTOR = 0.35;
export const REVERSE_DURATION = 2.6; // s
export const BOMB_RADIUS = 108; // px
export const COMBO_DISPLAY_DURATION = 1.6; // s
export const BURST_DURATION = 0.45; // s

export const MATCH_MIN_COUNT = 3;
export const SHOOTER_RADIUS = 30;
export const SWAP_ZONE_RADIUS = 34;

/**
 * Детерминированное квантование вещественного числа на сетку BitWriter.writeFixed.
 */
export function snapFixed(value: number, min: number, max: number, bits: number): number {
  const clamped = value >= max ? max : value > min ? value : min;
  if (bits === 0 || max === min) return min;
  const mask = bits === 32 ? 0xffffffff : (1 << bits) - 1;
  const q = Math.round(((clamped - min) / (max - min)) * mask);
  return min + (q / mask) * (max - min);
}
