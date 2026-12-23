/**
 * Полная детерминированная побитовая сериализация состояния Solar Cantilever
 * через BitWriter / BitReader из @playnewgame/cartridge-core (~1 КБ, бюджет ≤ 4 КБ).
 *
 * Гарантия: deserializeState(serializeState()) восстанавливает состояние побайтово
 * идентично, включая все физические скорости, кватернионы, фазы волн, стопоры,
 * шлейфы падения и зерно mulberry32.
 */

import { BitReader, BitWriter } from '@playnewgame/cartridge-core';
import { MAX_BLOCKS, MAX_SPLASHES, MAX_TRAIL_SAMPLES } from './levels';
import { canonicalizeState } from './physics';
import type {
  BlockMassClass,
  BlockMode,
  CounterweightBlock,
  GameStatus,
  QuatTuple,
  SolarState,
  SplashRing,
  TrailSample,
  Vec3Tuple,
} from './types';

export const SOLAR_STATE_VERSION = 1;

const STATUS_TO_CODE: Record<GameStatus, number> = {
  playing: 0,
  won: 1,
  lost: 2,
};
const CODE_TO_STATUS: readonly GameStatus[] = ['playing', 'won', 'lost'];

const BLOCK_MODE_TO_CODE: Record<BlockMode, number> = {
  reserve: 0,
  dragging: 1,
  falling: 2,
  seated: 3,
  sunk: 4,
};
const CODE_TO_BLOCK_MODE: readonly BlockMode[] = [
  'reserve',
  'dragging',
  'falling',
  'seated',
  'sunk',
];

function writeVec3(w: BitWriter, v: readonly [number, number, number]): void {
  w.writeFloat32(v[0]);
  w.writeFloat32(v[1]);
  w.writeFloat32(v[2]);
}

function readVec3(r: BitReader): Vec3Tuple {
  return [r.readFloat32(), r.readFloat32(), r.readFloat32()];
}

function writeQuat(w: BitWriter, q: readonly [number, number, number, number]): void {
  w.writeFloat32(q[0]);
  w.writeFloat32(q[1]);
  w.writeFloat32(q[2]);
  w.writeFloat32(q[3]);
}

function readQuat(r: BitReader): QuatTuple {
  return [r.readFloat32(), r.readFloat32(), r.readFloat32(), r.readFloat32()];
}

/** Сериализует состояние Solar Cantilever в компактный детерминированный бинарный буфер. */
export function serializeSolarState(state: SolarState): Uint8Array {
  const w = new BitWriter(1024);

  // Заголовок и общие таймеры
  w.writeBits(SOLAR_STATE_VERSION, 8);
  w.writeBits(state.levelIndex, 4);
  w.writeBits(STATUS_TO_CODE[state.status], 2);
  w.writeFloat32(state.statusTimer);
  w.writeBits(state.tick, 32);
  w.writeBits(state.rngState, 32);
  w.writeFloat32(state.wavePhase);
  w.writeFloat32(state.elapsedTime);
  w.writeFloat32(state.winGlow);

  // Орбитальная камера
  w.writeFloat32(state.camera.azimuth);
  w.writeFloat32(state.camera.elevation);
  w.writeFloat32(state.camera.distance);
  w.writeFloat32(state.camera.prevAzimuth);
  w.writeFloat32(state.camera.prevElevation);
  w.writeFloat32(state.camera.prevDistance);

  // Балансирующая консоль
  w.writeFloat32(state.roll);
  w.writeFloat32(state.pitch);
  w.writeFloat32(state.rollVel);
  w.writeFloat32(state.pitchVel);
  w.writeFloat32(state.prevRoll);
  w.writeFloat32(state.prevPitch);
  w.writeFloat32(state.torqueRoll);
  w.writeFloat32(state.torquePitch);

  // Гидравлические стопоры (2 шт.)
  for (let i = 0; i < 2; i++) {
    const st = state.stoppers[i];
    w.writeBool(st.engaged);
    w.writeFloat32(st.extension);
    w.writeFloat32(st.prevExtension);
  }

  // Латунный шар
  writeVec3(w, state.ball.pos);
  writeVec3(w, state.ball.prevPos);
  writeVec3(w, state.ball.vel);
  writeVec3(w, state.ball.angVel);
  writeQuat(w, state.ball.quat);
  writeQuat(w, state.ball.prevQuat);
  w.writeBool(state.ball.onDeck);
  w.writeBool(state.ball.inWater);
  w.writeBool(state.ball.inPrism);

  // Блоки-противовесы
  const blockCount = Math.min(state.blocks.length, MAX_BLOCKS);
  w.writeBits(blockCount, 4);
  for (let i = 0; i < blockCount; i++) {
    const b = state.blocks[i];
    w.writeBits(BLOCK_MODE_TO_CODE[b.mode], 3);
    w.writeSigned(b.panIndex, 5);
    w.writeBits(b.stackSlot, 4);
    w.writeBits(b.massClass, 2);
    writeVec3(w, b.pos);
    writeVec3(w, b.prevPos);
    writeVec3(w, b.vel);
    writeVec3(w, b.angVel);
    writeQuat(w, b.quat);
    writeQuat(w, b.prevQuat);

    const trailCount = Math.min(b.trail.length, MAX_TRAIL_SAMPLES);
    w.writeBits(trailCount, 4);
    for (let j = 0; j < trailCount; j++) {
      const tr = b.trail[j];
      w.writeFloat32(tr.x);
      w.writeFloat32(tr.y);
      w.writeFloat32(tr.z);
      w.writeFloat32(tr.vy);
    }
  }

  // Кольца всплесков на воде
  const splashCount = Math.min(state.splashes.length, MAX_SPLASHES);
  w.writeBits(splashCount, 4);
  for (let i = 0; i < splashCount; i++) {
    const sp = state.splashes[i];
    w.writeFloat32(sp.x);
    w.writeFloat32(sp.z);
    w.writeFloat32(sp.radius);
    w.writeFloat32(sp.alpha);
  }

  // Состояние ввода и перетаскивания (для строгого детерминизма при квиксейве в любой момент)
  w.writeSigned(state.interaction.dragBlockIdx, 5);
  w.writeSigned(state.interaction.hoveredPanIdx, 5);
  w.writeSigned(state.interaction.hoveredBlockIdx, 5);
  w.writeSigned(state.interaction.hoveredStopperIdx, 5);
  w.writeBool(state.interaction.orbitDragging);
  w.writeBits(state.interaction.prevPointerButtons, 8);
  w.writeBits(state.interaction.prevKeysMask, 16);
  w.writeFloat32(state.interaction.prevPointerX);
  w.writeFloat32(state.interaction.prevPointerY);
  w.writeFloat32(state.interaction.dragPlaneY);

  return w.toUint8Array();
}

/** Восстанавливает состояние Solar Cantilever из бинарного буфера. */
export function deserializeSolarState(bytes: Uint8Array): SolarState {
  const r = new BitReader(bytes);
  const version = r.readBits(8);
  if (version !== SOLAR_STATE_VERSION) {
    throw new Error(`Unsupported Solar Cantilever state version: ${version}`);
  }

  const levelIndex = r.readBits(4);
  const statusCode = r.readBits(2);
  const status: GameStatus = CODE_TO_STATUS[statusCode] ?? 'playing';
  const statusTimer = r.readFloat32();
  const tick = r.readBits(32);
  const rngState = r.readBits(32);
  const wavePhase = r.readFloat32();
  const elapsedTime = r.readFloat32();
  const winGlow = r.readFloat32();

  const camera = {
    azimuth: r.readFloat32(),
    elevation: r.readFloat32(),
    distance: r.readFloat32(),
    prevAzimuth: r.readFloat32(),
    prevElevation: r.readFloat32(),
    prevDistance: r.readFloat32(),
  };

  const roll = r.readFloat32();
  const pitch = r.readFloat32();
  const rollVel = r.readFloat32();
  const pitchVel = r.readFloat32();
  const prevRoll = r.readFloat32();
  const prevPitch = r.readFloat32();
  const torqueRoll = r.readFloat32();
  const torquePitch = r.readFloat32();

  const stoppers: SolarState['stoppers'] = [
    {
      engaged: r.readBool(),
      extension: r.readFloat32(),
      prevExtension: r.readFloat32(),
    },
    {
      engaged: r.readBool(),
      extension: r.readFloat32(),
      prevExtension: r.readFloat32(),
    },
  ];

  const ball = {
    pos: readVec3(r),
    prevPos: readVec3(r),
    vel: readVec3(r),
    angVel: readVec3(r),
    quat: readQuat(r),
    prevQuat: readQuat(r),
    onDeck: r.readBool(),
    inWater: r.readBool(),
    inPrism: r.readBool(),
  };

  const blockCount = r.readBits(4);
  if (blockCount > MAX_BLOCKS) {
    throw new RangeError(`Invalid counterweight block count: ${blockCount}`);
  }
  const blocks: CounterweightBlock[] = [];
  for (let i = 0; i < blockCount; i++) {
    const modeCode = r.readBits(3);
    const mode: BlockMode = CODE_TO_BLOCK_MODE[modeCode] ?? 'reserve';
    const panIndex = r.readSigned(5);
    const stackSlot = r.readBits(4);
    const massRaw = r.readBits(2);
    const massClass: BlockMassClass = massRaw === 1 ? 1 : massRaw === 2 ? 2 : 0;
    const pos = readVec3(r);
    const prevPos = readVec3(r);
    const vel = readVec3(r);
    const angVel = readVec3(r);
    const quat = readQuat(r);
    const prevQuat = readQuat(r);

    const trailCount = r.readBits(4);
    if (trailCount > MAX_TRAIL_SAMPLES) {
      throw new RangeError(`Invalid trail count: ${trailCount}`);
    }
    const trail: TrailSample[] = [];
    for (let j = 0; j < trailCount; j++) {
      trail.push({
        x: r.readFloat32(),
        y: r.readFloat32(),
        z: r.readFloat32(),
        vy: r.readFloat32(),
      });
    }

    blocks.push({
      mode,
      panIndex,
      stackSlot,
      massClass,
      pos,
      prevPos,
      vel,
      angVel,
      quat,
      prevQuat,
      trail,
    });
  }

  const splashCount = r.readBits(4);
  if (splashCount > MAX_SPLASHES) {
    throw new RangeError(`Invalid splash count: ${splashCount}`);
  }
  const splashes: SplashRing[] = [];
  for (let i = 0; i < splashCount; i++) {
    splashes.push({
      x: r.readFloat32(),
      z: r.readFloat32(),
      radius: r.readFloat32(),
      alpha: r.readFloat32(),
    });
  }

  const interaction = {
    dragBlockIdx: r.readSigned(5),
    hoveredPanIdx: r.readSigned(5),
    hoveredBlockIdx: r.readSigned(5),
    hoveredStopperIdx: r.readSigned(5),
    orbitDragging: r.readBool(),
    prevPointerButtons: r.readBits(8),
    prevKeysMask: r.readBits(16),
    prevPointerX: r.readFloat32(),
    prevPointerY: r.readFloat32(),
    dragPlaneY: r.readFloat32(),
  };

  const state: SolarState = {
    levelIndex,
    status,
    statusTimer,
    tick,
    rngState,
    wavePhase,
    elapsedTime,
    winGlow,
    camera,
    roll,
    pitch,
    rollVel,
    pitchVel,
    prevRoll,
    prevPitch,
    stoppers,
    ball,
    blocks,
    splashes,
    interaction,
    torqueRoll,
    torquePitch,
  };

  canonicalizeState(state);
  return state;
}
