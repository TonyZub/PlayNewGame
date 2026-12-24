/**
 * Полная детерминированная побитовая сериализация состояния Horizon Drift
 * через BitWriter / BitReader (@playnewgame/cartridge-core), сырой сейв ~0.3–0.8 КБ (бюджет ≤ 4 КБ).
 */

import { BitReader, BitWriter } from '@playnewgame/cartridge-core';
import { canonicalizeHorizonState } from './physics';
import {
  MAX_TRAIL_POINTS,
  type HorizonGameStatus,
  type HorizonState,
  type TrailSample,
  type Vec3Tuple,
} from './types';

export const HORIZON_STATE_VERSION = 1;

function writeVec3(w: BitWriter, v: readonly [number, number, number]): void {
  w.writeFloat32(v[0]);
  w.writeFloat32(v[1]);
  w.writeFloat32(v[2]);
}

function readVec3(r: BitReader): Vec3Tuple {
  return [r.readFloat32(), r.readFloat32(), r.readFloat32()];
}

/** Сериализует полное состояние Horizon Drift в компактный детерминированный буфер. */
export function serializeHorizonState(state: HorizonState): Uint8Array {
  const w = new BitWriter(512);

  w.writeBits(HORIZON_STATE_VERSION, 8);
  w.writeBits(state.seed, 32);
  w.writeBool(state.status === 'gameover');
  w.writeBits(state.tick, 32);
  w.writeBits(state.rngState, 32);
  w.writeFloat32(state.elapsedTime);
  w.writeFloat32(state.timeLeft);
  w.writeBits(state.score >>> 0, 32);
  w.writeBits(state.beaconsCollected & 0xffff, 16);
  w.writeFloat32(state.airTime);
  w.writeFloat32(state.bestAirTime);
  w.writeFloat32(state.bonusFlash);
  w.writeFloat32(state.beaconX);
  w.writeFloat32(state.beaconZ);

  // Состояние багги и 4 стоек подвески
  const b = state.buggy;
  writeVec3(w, b.pos);
  writeVec3(w, b.prevPos);
  writeVec3(w, b.vel);
  w.writeFloat32(b.yaw);
  w.writeFloat32(b.prevYaw);
  w.writeFloat32(b.yawVel);
  w.writeFloat32(b.pitch);
  w.writeFloat32(b.prevPitch);
  w.writeFloat32(b.roll);
  w.writeFloat32(b.prevRoll);
  w.writeFloat32(b.steerAngle);
  w.writeFloat32(b.wheelSpin);
  w.writeFloat32(b.prevWheelSpin);
  for (let i = 0; i < 4; i++) w.writeFloat32(b.wheelCompress[i]);
  w.writeFloat32(b.nitro);
  w.writeFloat32(b.driftIntensity);
  w.writeBool(b.grounded);
  w.writeBool(b.braking);
  w.writeBool(b.nitroActive);

  // Камера преследования
  const c = state.camera;
  writeVec3(w, c.eye);
  writeVec3(w, c.prevEye);
  writeVec3(w, c.target);
  writeVec3(w, c.prevTarget);
  w.writeFloat32(c.fovY);
  w.writeFloat32(c.prevFovY);

  // Кольцевой буфер следов/пыли позади багги
  const trailLen = Math.min(state.trail.length, MAX_TRAIL_POINTS);
  w.writeBits(trailLen, 6);
  for (let i = 0; i < trailLen; i++) {
    const tr = state.trail[i];
    w.writeFloat32(tr.x);
    w.writeFloat32(tr.y);
    w.writeFloat32(tr.z);
    w.writeFloat32(tr.yaw);
    w.writeFloat32(tr.drift);
    w.writeBool(tr.nitro);
  }

  return w.toUint8Array();
}

/** Восстанавливает состояние Horizon Drift из бинарного слепка. */
export function deserializeHorizonState(bytes: Uint8Array): HorizonState {
  const r = new BitReader(bytes);
  const version = r.readBits(8);
  if (version !== HORIZON_STATE_VERSION) {
    throw new Error(`Unsupported Horizon Drift state version: ${version}`);
  }

  const seed = r.readBits(32);
  const status: HorizonGameStatus = r.readBool() ? 'gameover' : 'playing';
  const tick = r.readBits(32);
  const rngState = r.readBits(32);
  const elapsedTime = r.readFloat32();
  const timeLeft = r.readFloat32();
  const score = r.readBits(32);
  const beaconsCollected = r.readBits(16);
  const airTime = r.readFloat32();
  const bestAirTime = r.readFloat32();
  const bonusFlash = r.readFloat32();
  const beaconX = r.readFloat32();
  const beaconZ = r.readFloat32();

  const pos = readVec3(r);
  const prevPos = readVec3(r);
  const vel = readVec3(r);
  const yaw = r.readFloat32();
  const prevYaw = r.readFloat32();
  const yawVel = r.readFloat32();
  const pitch = r.readFloat32();
  const prevPitch = r.readFloat32();
  const roll = r.readFloat32();
  const prevRoll = r.readFloat32();
  const steerAngle = r.readFloat32();
  const wheelSpin = r.readFloat32();
  const prevWheelSpin = r.readFloat32();
  const wheelCompress: [number, number, number, number] = [
    r.readFloat32(),
    r.readFloat32(),
    r.readFloat32(),
    r.readFloat32(),
  ];
  const nitro = r.readFloat32();
  const driftIntensity = r.readFloat32();
  const grounded = r.readBool();
  const braking = r.readBool();
  const nitroActive = r.readBool();

  const eye = readVec3(r);
  const prevEye = readVec3(r);
  const target = readVec3(r);
  const prevTarget = readVec3(r);
  const fovY = r.readFloat32();
  const prevFovY = r.readFloat32();

  const trailLen = r.readBits(6);
  if (trailLen > MAX_TRAIL_POINTS) {
    throw new RangeError(`Invalid Horizon Drift trail length: ${trailLen}`);
  }
  const trail: TrailSample[] = [];
  for (let i = 0; i < trailLen; i++) {
    trail.push({
      x: r.readFloat32(),
      y: r.readFloat32(),
      z: r.readFloat32(),
      yaw: r.readFloat32(),
      drift: r.readFloat32(),
      nitro: r.readBool(),
    });
  }

  const state: HorizonState = {
    seed,
    status,
    tick,
    rngState,
    elapsedTime,
    timeLeft,
    score,
    beaconsCollected,
    airTime,
    bestAirTime,
    bonusFlash,
    beaconX,
    beaconZ,
    buggy: {
      pos,
      prevPos,
      vel,
      yaw,
      prevYaw,
      yawVel,
      pitch,
      prevPitch,
      roll,
      prevRoll,
      steerAngle,
      wheelSpin,
      prevWheelSpin,
      wheelCompress,
      nitro,
      driftIntensity,
      grounded,
      braking,
      nitroActive,
    },
    camera: {
      eye,
      prevEye,
      target,
      prevTarget,
      fovY,
      prevFovY,
    },
    trail,
  };

  canonicalizeHorizonState(state);
  return state;
}
