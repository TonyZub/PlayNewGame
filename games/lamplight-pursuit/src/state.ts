/**
 * Полное детерминированное состояние мира Lamplight Pursuit.
 * Всё, что влияет на симуляцию, хранится здесь и сериализуется в pnGm.
 */

import { mulberry32, type Prng } from '@playnewgame/cartridge-core';
import {
  DEFAULT_LAYOUT_SEED,
  DEFAULT_RNG_SEED,
  LIMB_NODES,
  MAX_PATH_LEN,
  STALKER_COUNT,
  TAIL_NODES,
} from './constants';
import { buildMineLevel, type LevelData } from './level';
import { OUTCOME_PLAYING, STALKER_CHASE } from './render-types';

export interface VerletChainState {
  /** Текущие координаты [x0, y0, x1, y1, ...] (длина = nodeCount * 2) */
  pos: Float32Array;
  /** Предыдущие координаты [px0, py0, ...] для интеграции Верле */
  prev: Float32Array;
}

export interface HeroState {
  x: number;
  y: number;
  prevX: number;
  prevY: number;
  vx: number;
  vy: number;
  facing: number; // -1 | 1
  onGround: boolean;
  wallSlide: number; // -1 | 0 | 1
  jumpHeldPrev: boolean;
  coyoteTimer: number;
  jumpBufferTimer: number;
  wallJumpLockTimer: number;
  runPhase: number;
  stepSoundAcc: number;
  lanternAngle: number;
  lanternFocused: boolean;
  oil: number;
  flicker: number;
  pointerAimActive: boolean;
  lastPointerX: number;
  lastPointerY: number;
}

export interface StalkerState {
  id: number;
  x: number;
  y: number;
  prevX: number;
  prevY: number;
  vx: number;
  vy: number;
  facing: number; // -1 | 1
  mode: number; // 0 = chase, 1 = jump, 2 = blinded
  blindness: number;
  hissCooldown: number;
  repathTimer: number;
  currentNode: number;
  targetNode: number;
  activeEdge: number; // -1 если нет активного ребра
  path: Int16Array; // последовательность ID узлов (фиксированный буфер MAX_PATH_LEN)
  pathLen: number;
  pathIdx: number;
  stuckTicks: number;
  avoidEdge: number; // -1 если нет временно исключённого ребра
  avoidTimer: number;
  jumpT: number;
  jumpDuration: number;
  jumpStartX: number;
  jumpStartY: number;
  jumpEndX: number;
  jumpEndY: number;
  jumpApexY: number;
  tail: VerletChainState;
  limbs: VerletChainState;
}

export interface CameraState {
  x: number;
  y: number;
  prevX: number;
  prevY: number;
}

export interface WorldState {
  layoutSeed: number;
  level: LevelData;
  tick: number;
  rng: Prng;
  outcome: number;
  beaconLit: number;
  flaskMask: number; // битовая маска собранных колб (бит i = 1 -> собрана)
  barricadeIntact: Float32Array;
  hero: HeroState;
  stalkers: StalkerState[];
  camera: CameraState;
}

export function createVerletChain(
  nodeCount: number,
  x: number,
  y: number,
  dx: number,
  dy: number,
): VerletChainState {
  const pos = new Float32Array(nodeCount * 2);
  const prev = new Float32Array(nodeCount * 2);
  for (let i = 0; i < nodeCount; i++) {
    const px = Math.fround(x + dx * i);
    const py = Math.fround(y + dy * i);
    pos[i * 2] = px;
    pos[i * 2 + 1] = py;
    prev[i * 2] = px;
    prev[i * 2 + 1] = py;
  }
  return { pos, prev };
}

export function createEmptyStalker(id: number): StalkerState {
  return {
    id,
    x: 0,
    y: 0,
    prevX: 0,
    prevY: 0,
    vx: 0,
    vy: 0,
    facing: 1,
    mode: STALKER_CHASE,
    blindness: 0,
    hissCooldown: 0,
    repathTimer: 0,
    currentNode: 0,
    targetNode: 0,
    activeEdge: -1,
    path: new Int16Array(MAX_PATH_LEN),
    pathLen: 0,
    pathIdx: 0,
    stuckTicks: 0,
    avoidEdge: -1,
    avoidTimer: 0,
    jumpT: 0,
    jumpDuration: 0,
    jumpStartX: 0,
    jumpStartY: 0,
    jumpEndX: 0,
    jumpEndY: 0,
    jumpApexY: 0,
    tail: createVerletChain(TAIL_NODES, 0, 0, -10, 0),
    limbs: createVerletChain(LIMB_NODES, 0, 0, 0, 8),
  };
}

export function createWorldState(layoutSeed = DEFAULT_LAYOUT_SEED): WorldState {
  const level = buildMineLevel(layoutSeed);
  const barricadeIntact = new Float32Array(level.barricadeCount);
  barricadeIntact.fill(1);

  const stalkers: StalkerState[] = [];
  for (let i = 0; i < STALKER_COUNT; i++) {
    stalkers.push(createEmptyStalker(i));
  }

  return {
    layoutSeed: layoutSeed >>> 0,
    level,
    tick: 0,
    rng: mulberry32(DEFAULT_RNG_SEED),
    outcome: OUTCOME_PLAYING,
    beaconLit: 0,
    flaskMask: 0,
    barricadeIntact,
    hero: {
      x: 735,
      y: 1005,
      prevX: 735,
      prevY: 1005,
      vx: 245,
      vy: -95,
      facing: 1,
      onGround: false,
      wallSlide: 0,
      jumpHeldPrev: false,
      coyoteTimer: 0,
      jumpBufferTimer: 0,
      wallJumpLockTimer: 0,
      runPhase: 0,
      stepSoundAcc: 0,
      lanternAngle: 2.52,
      lanternFocused: false,
      oil: 0.84,
      flicker: 0.94,
      pointerAimActive: false,
      lastPointerX: 0.5,
      lastPointerY: 0.5,
    },
    stalkers,
    camera: {
      x: 240,
      y: 820,
      prevX: 240,
      prevY: 820,
    },
  };
}
