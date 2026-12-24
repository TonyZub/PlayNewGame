/**
 * Полное детерминированное состояние мира Jade Serpent.
 * Всё, что влияет на симуляцию, хранится здесь и сериализуется в pnGm.
 */

import { mulberry32, type Prng } from '@playnewgame/cartridge-core';
import { DEFAULT_RNG_SEED } from './constants';
import { getCompiledTrack, type CompiledTrack } from './levels';
import { JADE_PLAYING, ORB_SPECIAL_NONE } from './render-types';

export interface ChainOrb {
  /** Позиция вдоль сплайна по длине дуги (px) */
  s: number;
  /** Предыдущая позиция s для плавной интерполяции render(alpha) */
  prevS: number;
  /** Цвет шара 0..5 */
  color: number;
  /** Спецэффект 0..3 */
  special: number;
  /** Яркость вспышки вставки 0..1 */
  insertFlash: number;
}

export interface FlyingShot {
  x: number;
  y: number;
  prevX: number;
  prevY: number;
  vx: number;
  vy: number;
  color: number;
  special: number;
}

export interface BurstEffect {
  x: number;
  y: number;
  color: number;
  special: number;
  age: number; // 0..1
  radius: number;
  combo: number;
}

export interface ShooterState {
  angle: number;
  recoil: number;
  cooldown: number;
  currentColor: number;
  nextColor: number;
  currentSpecial: number;
  /** Защита от повторного выстрела/свапа на одном удержании */
  fireHeldPrev: boolean;
  swapHeldPrev: boolean;
  /** Для сенсорного прицеливания: помним, когда палец был опущен и поднят */
  touchAiming: boolean;
  touchStartX: number;
  touchStartY: number;
  pointerAimActive: boolean;
  lastPointerX: number;
  lastPointerY: number;
  isTouch: boolean;
}

export interface JadeWorldState {
  levelIndex: number;
  track: CompiledTrack;
  tick: number;
  rng: Prng;
  outcome: number; // 0 = playing, 1 = level_won, 2 = lost, 3 = all_won
  score: number;
  combo: number;
  comboTimer: number;
  /** Сколько шаров ещё осталось выкатить из портала на этом уровне */
  remainingToSpawn: number;
  /** Сколько всего шаров уже выпущено (для детерминированного спавна спецшаров) */
  spawnedCount: number;
  /** Активные эффекты спецшаров (в секундах) */
  slowTimer: number;
  reverseTimer: number;
  /** Цепочка шаров, отсортированная по возрастанию s (индекс 0 = хвост у портала, length-1 = голова у черепа) */
  orbs: ChainOrb[];
  /** Летящие снаряды */
  shots: FlyingShot[];
  /** Детерминированные эффекты взрывов/комбо */
  bursts: BurstEffect[];
  shooter: ShooterState;
}

export function createJadeWorldState(levelIndex = 0): JadeWorldState {
  const track = getCompiledTrack(levelIndex);
  return {
    levelIndex: track.index,
    track,
    tick: 0,
    rng: mulberry32(DEFAULT_RNG_SEED),
    outcome: JADE_PLAYING,
    score: 0,
    combo: 0,
    comboTimer: 0,
    remainingToSpawn: 0,
    spawnedCount: 0,
    slowTimer: 0,
    reverseTimer: 0,
    orbs: [],
    shots: [],
    bursts: [],
    shooter: {
      angle: 0,
      recoil: 0,
      cooldown: 0,
      currentColor: 0,
      nextColor: 1,
      currentSpecial: ORB_SPECIAL_NONE,
      fireHeldPrev: false,
      swapHeldPrev: false,
      touchAiming: false,
      touchStartX: 0.5,
      touchStartY: 0.5,
      pointerAimActive: false,
      lastPointerX: 0.5,
      lastPointerY: 0.5,
      isTouch: false,
    },
  };
}
