/**
 * Детерминированная 3D-физика Solar Cantilever (fixed-timestep dt = 1/60):
 * - шарнирная балансирующая консоль (pitch/roll, крутящий момент от шара и противовесов,
 *   возвратный момент, демпфирование, гидравлические стопоры),
 * - качение и падение латунного шара по желобу (sphere-vs-AABB в локальной СК консоли),
 * - противовесы (перетаскивание, сброс, падение со шлейфом, посадка на чаши с передачей импульса),
 * - орбитальная камера и 3D-пикинг мышью.
 */

import { mulberry32, type InputSnapshot } from '@playnewgame/cartridge-core';
import {
  quat,
  quatConjugate,
  quatFromEuler,
  quatMultiply,
  quatNormalize,
  quatRotateVec3,
  vec3,
  type Quat,
  type ReadonlyQuat,
  type ReadonlyVec3,
} from '@playnewgame/proc-kit/math3d';
import {
  buildCameraMatrices,
  CAMERA_MAX_DISTANCE,
  CAMERA_MAX_ELEVATION,
  CAMERA_MIN_DISTANCE,
  CAMERA_MIN_ELEVATION,
  rayPlaneYIntersect,
  raySphereIntersect,
  screenToRay,
  type CameraMatrices,
  type WorldRay,
} from './camera';
import {
  BALL_MASS,
  BALL_RADIUS,
  f32,
  getBlockHalfExtent,
  getBlockMass,
  getLevelConfig,
  GRAVITY,
  LEVELS,
  MAX_SPLASHES,
  MAX_TRAIL_SAMPLES,
  PAN_BOWL_FLOOR_OFFSET,
} from './levels';
import type {
  CounterweightBlock,
  LevelConfig,
  QuatTuple,
  SolarState,
  SoundEvent,
  Vec3Tuple,
} from './types';

const DEFAULT_SEED = 0x534f4c41; // 'SOLA'
const SUBSTEPS = 2;
const KEY_BIT_STOPPER_L = 1 << 0;
const KEY_BIT_STOPPER_R = 1 << 1;
const KEY_BIT_RESET = 1 << 2;
const KEY_BIT_NEXT = 1 << 3;
const KEY_BIT_SPACE = 1 << 4;
const KEY_BIT_PAN0 = 1 << 5;
const KEY_BIT_PAN1 = 1 << 6;
const KEY_BIT_PAN2 = 1 << 7;
const KEY_BIT_PAN3 = 1 << 8;
const KEY_BIT_RESET_CAM = 1 << 9;

const tmpVecA = vec3();
const tmpVecB = vec3();
const tmpQuatA = quat();
const tmpQuatB = quat();
const tmpQuatC = quat();

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function wrapAngle(a: number): number {
  const twoPi = Math.PI * 2;
  let r = (a + Math.PI) % twoPi;
  if (r < 0) r += twoPi;
  return r - Math.PI;
}

function setVec3F32(out: Vec3Tuple, x: number, y: number, z: number): void {
  out[0] = f32(x);
  out[1] = f32(y);
  out[2] = f32(z);
}

function copyVec3F32(out: Vec3Tuple, src: ReadonlyVec3): void {
  out[0] = f32(src[0]);
  out[1] = f32(src[1]);
  out[2] = f32(src[2]);
}

function copyQuatF32(out: QuatTuple, src: ReadonlyQuat): void {
  out[0] = f32(src[0]);
  out[1] = f32(src[1]);
  out[2] = f32(src[2]);
  out[3] = f32(src[3]);
}

function setQuatF32(out: QuatTuple, x: number, y: number, z: number, w: number): void {
  const len = Math.hypot(x, y, z, w);
  if (len > 1e-8) {
    const inv = 1 / len;
    out[0] = f32(x * inv);
    out[1] = f32(y * inv);
    out[2] = f32(z * inv);
    out[3] = f32(w * inv);
  } else {
    out[0] = 0;
    out[1] = 0;
    out[2] = 0;
    out[3] = 1;
  }
}

/** Вычисляет кватернион ориентации консоли `Rz(roll) * Rx(pitch)`. */
export function getCantileverQuat(out: Quat, roll: number, pitch: number): Quat {
  return quatFromEuler(out, pitch, 0, roll);
}

/** Преобразует точку из локальных координат консоли в мировые. */
export function cantileverLocalToWorld(
  out: Vec3Tuple,
  localPos: ReadonlyVec3,
  roll: number,
  pitch: number,
  pivotY: number,
): Vec3Tuple {
  getCantileverQuat(tmpQuatA, roll, pitch);
  quatRotateVec3(tmpVecA, tmpQuatA, localPos);
  out[0] = tmpVecA[0];
  out[1] = tmpVecA[1] + pivotY;
  out[2] = tmpVecA[2];
  return out;
}

/** Преобразует мировую точку в локальные координаты консоли. */
export function cantileverWorldToLocal(
  out: Vec3Tuple,
  worldPos: ReadonlyVec3,
  roll: number,
  pitch: number,
  pivotY: number,
): Vec3Tuple {
  getCantileverQuat(tmpQuatA, roll, pitch);
  quatConjugate(tmpQuatB, tmpQuatA);
  tmpVecA[0] = worldPos[0];
  tmpVecA[1] = worldPos[1] - pivotY;
  tmpVecA[2] = worldPos[2];
  quatRotateVec3(tmpVecB, tmpQuatB, tmpVecA);
  out[0] = tmpVecB[0];
  out[1] = tmpVecB[1];
  out[2] = tmpVecB[2];
  return out;
}

/** Преобразует направление/скорость из локальных координат консоли в мировые. */
export function cantileverLocalDirToWorld(
  out: Vec3Tuple,
  localDir: ReadonlyVec3,
  roll: number,
  pitch: number,
): Vec3Tuple {
  getCantileverQuat(tmpQuatA, roll, pitch);
  quatRotateVec3(tmpVecA, tmpQuatA, localDir);
  out[0] = tmpVecA[0];
  out[1] = tmpVecA[1];
  out[2] = tmpVecA[2];
  return out;
}

/** Преобразует направление/скорость из мировых координат в локальные координаты консоли. */
export function cantileverWorldDirToLocal(
  out: Vec3Tuple,
  worldDir: ReadonlyVec3,
  roll: number,
  pitch: number,
): Vec3Tuple {
  getCantileverQuat(tmpQuatA, roll, pitch);
  quatConjugate(tmpQuatB, tmpQuatA);
  quatRotateVec3(tmpVecA, tmpQuatB, worldDir);
  out[0] = tmpVecA[0];
  out[1] = tmpVecA[1];
  out[2] = tmpVecA[2];
  return out;
}

/** Локальная позиция блока, уложенного в чашу `panIndex` на уровень стопки `stackSlot`. */
export function getPanBlockLocalPos(
  level: LevelConfig,
  panIndex: number,
  blocks: readonly CounterweightBlock[],
  blockIndex: number,
): Vec3Tuple {
  const pan = level.pans[panIndex];
  const block = blocks[blockIndex];
  let heightOffset = -0.14 + PAN_BOWL_FLOOR_OFFSET;
  for (let i = 0; i < blocks.length; i++) {
    const other = blocks[i];
    if (
      other.mode === 'seated' &&
      other.panIndex === panIndex &&
      other.stackSlot < block.stackSlot
    ) {
      heightOffset += getBlockHalfExtent(other.massClass) * 2;
    }
  }
  heightOffset += getBlockHalfExtent(block.massClass);
  return [pan.localPos[0], pan.localPos[1] + heightOffset, pan.localPos[2]];
}

function getNextPanStackSlot(blocks: readonly CounterweightBlock[], panIndex: number): number {
  let maxSlot = -1;
  for (let i = 0; i < blocks.length; i++) {
    const b = blocks[i];
    if (b.mode === 'seated' && b.panIndex === panIndex && b.stackSlot > maxSlot) {
      maxSlot = b.stackSlot;
    }
  }
  return maxSlot + 1;
}

function repackPanStack(blocks: readonly CounterweightBlock[], panIndex: number): void {
  const seated: CounterweightBlock[] = [];
  for (let i = 0; i < blocks.length; i++) {
    const b = blocks[i];
    if (b.mode === 'seated' && b.panIndex === panIndex) {
      seated.push(b);
    }
  }
  seated.sort((a, b) => a.stackSlot - b.stackSlot);
  for (let i = 0; i < seated.length; i++) {
    seated[i].stackSlot = i;
  }
}

function getFreeSupplySlot(level: LevelConfig, blocks: readonly CounterweightBlock[]): number {
  for (let slot = 0; slot < level.supplySlots.length; slot++) {
    let used = false;
    for (let i = 0; i < blocks.length; i++) {
      if (blocks[i].mode === 'reserve' && blocks[i].stackSlot === slot) {
        used = true;
        break;
      }
    }
    if (!used) return slot;
  }
  return 0;
}

function integrateQuat(out: QuatTuple, q: ReadonlyQuat, angVel: ReadonlyVec3, dt: number): void {
  const wx = angVel[0];
  const wy = angVel[1];
  const wz = angVel[2];
  const speed = Math.hypot(wx, wy, wz);
  if (speed < 1e-6) {
    setQuatF32(out, q[0], q[1], q[2], q[3]);
    return;
  }
  const half = speed * dt * 0.5;
  const s = Math.sin(half) / speed;
  tmpQuatB[0] = wx * s;
  tmpQuatB[1] = wy * s;
  tmpQuatB[2] = wz * s;
  tmpQuatB[3] = Math.cos(half);
  quatMultiply(tmpQuatC, tmpQuatB, q);
  quatNormalize(tmpQuatC, tmpQuatC);
  setQuatF32(out, tmpQuatC[0], tmpQuatC[1], tmpQuatC[2], tmpQuatC[3]);
}

function syncSeatedBlocks(state: SolarState, level: LevelConfig, syncPrev: boolean): void {
  getCantileverQuat(tmpQuatA, state.roll, state.pitch);
  const worldPos: Vec3Tuple = [0, 0, 0];
  for (let i = 0; i < state.blocks.length; i++) {
    const block = state.blocks[i];
    if (block.mode !== 'seated' || block.panIndex < 0 || block.panIndex >= level.pans.length) {
      continue;
    }
    const localPos = getPanBlockLocalPos(level, block.panIndex, state.blocks, i);
    cantileverLocalToWorld(worldPos, localPos, state.roll, state.pitch, level.pivotY);
    setVec3F32(block.pos, worldPos[0], worldPos[1], worldPos[2]);
    setQuatF32(block.quat, tmpQuatA[0], tmpQuatA[1], tmpQuatA[2], tmpQuatA[3]);
    setVec3F32(block.vel, 0, 0, 0);
    setVec3F32(block.angVel, 0, 0, 0);
    if (syncPrev) {
      copyVec3F32(block.prevPos, block.pos);
      setQuatF32(block.prevQuat, block.quat[0], block.quat[1], block.quat[2], block.quat[3]);
    }
  }
}

/** Приводит все float-поля состояния к float32 для гарантированного побайтового совпадения после сериализации. */
export function canonicalizeState(state: SolarState): void {
  state.statusTimer = f32(state.statusTimer);
  state.wavePhase = f32(state.wavePhase);
  state.elapsedTime = f32(state.elapsedTime);
  state.winGlow = f32(state.winGlow);
  state.roll = f32(state.roll);
  state.pitch = f32(state.pitch);
  state.rollVel = f32(state.rollVel);
  state.pitchVel = f32(state.pitchVel);
  state.prevRoll = f32(state.prevRoll);
  state.prevPitch = f32(state.prevPitch);
  state.torqueRoll = f32(state.torqueRoll);
  state.torquePitch = f32(state.torquePitch);

  state.camera.azimuth = f32(state.camera.azimuth);
  state.camera.elevation = f32(state.camera.elevation);
  state.camera.distance = f32(state.camera.distance);
  state.camera.prevAzimuth = f32(state.camera.prevAzimuth);
  state.camera.prevElevation = f32(state.camera.prevElevation);
  state.camera.prevDistance = f32(state.camera.prevDistance);

  for (let i = 0; i < 2; i++) {
    state.stoppers[i].extension = f32(state.stoppers[i].extension);
    state.stoppers[i].prevExtension = f32(state.stoppers[i].prevExtension);
  }

  copyVec3F32(state.ball.pos, state.ball.pos);
  copyVec3F32(state.ball.prevPos, state.ball.prevPos);
  copyVec3F32(state.ball.vel, state.ball.vel);
  copyVec3F32(state.ball.angVel, state.ball.angVel);
  copyQuatF32(state.ball.quat, state.ball.quat);
  copyQuatF32(state.ball.prevQuat, state.ball.prevQuat);

  for (let i = 0; i < state.blocks.length; i++) {
    const b = state.blocks[i];
    copyVec3F32(b.pos, b.pos);
    copyVec3F32(b.prevPos, b.prevPos);
    copyVec3F32(b.vel, b.vel);
    copyVec3F32(b.angVel, b.angVel);
    copyQuatF32(b.quat, b.quat);
    copyQuatF32(b.prevQuat, b.prevQuat);
    for (let j = 0; j < b.trail.length; j++) {
      b.trail[j].x = f32(b.trail[j].x);
      b.trail[j].y = f32(b.trail[j].y);
      b.trail[j].z = f32(b.trail[j].z);
      b.trail[j].vy = f32(b.trail[j].vy);
    }
  }

  for (let i = 0; i < state.splashes.length; i++) {
    state.splashes[i].x = f32(state.splashes[i].x);
    state.splashes[i].z = f32(state.splashes[i].z);
    state.splashes[i].radius = f32(state.splashes[i].radius);
    state.splashes[i].alpha = f32(state.splashes[i].alpha);
  }

  state.interaction.prevPointerX = f32(state.interaction.prevPointerX);
  state.interaction.prevPointerY = f32(state.interaction.prevPointerY);
  state.interaction.dragPlaneY = f32(state.interaction.dragPlaneY);
}

/** Создаёт стартовое состояние указанной башни (уровень 0 = витринный стоп-кадр). */
export function createInitialState(levelIndex = 0, seed = DEFAULT_SEED): SolarState {
  const level = getLevelConfig(levelIndex);
  const ballWorldPos: Vec3Tuple = [0, 0, 0];
  const ballWorldVel: Vec3Tuple = [0, 0, 0];
  cantileverLocalToWorld(
    ballWorldPos,
    level.initialBallLocalPos,
    level.initialRoll,
    level.initialPitch,
    level.pivotY,
  );
  cantileverLocalDirToWorld(
    ballWorldVel,
    level.initialBallLocalVel,
    level.initialRoll,
    level.initialPitch,
  );

  // Стартовая угловая скорость качения шара согласована с его линейной скоростью
  const upWorld: Vec3Tuple = [0, 0, 0];
  cantileverLocalDirToWorld(upWorld, [0, 1, 0], level.initialRoll, level.initialPitch);
  const ballAngVel: Vec3Tuple = [
    (upWorld[1] * ballWorldVel[2] - upWorld[2] * ballWorldVel[1]) / BALL_RADIUS,
    (upWorld[2] * ballWorldVel[0] - upWorld[0] * ballWorldVel[2]) / BALL_RADIUS,
    (upWorld[0] * ballWorldVel[1] - upWorld[1] * ballWorldVel[0]) / BALL_RADIUS,
  ];

  const blocks: CounterweightBlock[] = level.initialBlocks.map((spec) => {
    const pos: Vec3Tuple = [spec.pos[0], spec.pos[1], spec.pos[2]];
    const q: QuatTuple = [spec.quat[0], spec.quat[1], spec.quat[2], spec.quat[3]];
    return {
      mode: spec.mode,
      panIndex: spec.panIndex,
      stackSlot: spec.stackSlot,
      massClass: spec.massClass,
      pos,
      prevPos: [pos[0], pos[1], pos[2]],
      vel: [spec.vel[0], spec.vel[1], spec.vel[2]],
      angVel: [spec.angVel[0], spec.angVel[1], spec.angVel[2]],
      quat: q,
      prevQuat: [q[0], q[1], q[2], q[3]],
      trail: spec.trail
        ? spec.trail.slice(0, MAX_TRAIL_SAMPLES).map((t) => ({
            x: f32(t.x),
            y: f32(t.y),
            z: f32(t.z),
            vy: f32(t.vy),
          }))
        : [],
    };
  });

  const state: SolarState = {
    levelIndex: level.id,
    status: 'playing',
    statusTimer: 0,
    tick: 0,
    rngState: (seed ^ (level.id * 0x9e3779b9)) >>> 0,
    wavePhase: 0.72,
    elapsedTime: 0,
    winGlow: 0,
    camera: {
      azimuth: level.initialCamera.azimuth,
      elevation: level.initialCamera.elevation,
      distance: level.initialCamera.distance,
      prevAzimuth: level.initialCamera.azimuth,
      prevElevation: level.initialCamera.elevation,
      prevDistance: level.initialCamera.distance,
    },
    roll: level.initialRoll,
    pitch: level.initialPitch,
    rollVel: level.initialRollVel,
    pitchVel: level.initialPitchVel,
    prevRoll: level.initialRoll,
    prevPitch: level.initialPitch,
    stoppers: [
      {
        engaged: level.initialStoppers[0],
        extension: level.initialStoppers[0] ? 1 : 0,
        prevExtension: level.initialStoppers[0] ? 1 : 0,
      },
      {
        engaged: level.initialStoppers[1],
        extension: level.initialStoppers[1] ? 1 : 0,
        prevExtension: level.initialStoppers[1] ? 1 : 0,
      },
    ],
    ball: {
      pos: ballWorldPos,
      prevPos: [ballWorldPos[0], ballWorldPos[1], ballWorldPos[2]],
      vel: ballWorldVel,
      angVel: ballAngVel,
      quat: [0.18, 0.06, 0.34, 0.9210863],
      prevQuat: [0.18, 0.06, 0.34, 0.9210863],
      onDeck: true,
      inWater: false,
      inPrism: false,
    },
    blocks,
    splashes: [],
    interaction: {
      dragBlockIdx: -1,
      hoveredPanIdx: -1,
      hoveredBlockIdx: -1,
      hoveredStopperIdx: -1,
      orbitDragging: false,
      prevPointerButtons: 0,
      prevKeysMask: 0,
      prevPointerX: 0.5,
      prevPointerY: 0.5,
      dragPlaneY: level.pivotY + 3.4,
    },
    torqueRoll: 0,
    torquePitch: 0,
  };

  syncSeatedBlocks(state, level, true);
  canonicalizeState(state);
  return state;
}

/** Сбрасывает текущее состояние к указанному уровню на месте (без аллокации нового корня). */
export function resetStateToLevel(state: SolarState, levelIndex: number): void {
  const fresh = createInitialState(levelIndex);
  Object.assign(state, fresh);
}

function addSplash(state: SolarState, x: number, z: number): void {
  if (state.splashes.length >= MAX_SPLASHES) {
    state.splashes.shift();
  }
  state.splashes.push({ x: f32(x), z: f32(z), radius: f32(0.35), alpha: f32(1.0) });
}

function readKeysMask(keys: Set<string>): number {
  let m = 0;
  if (keys.has('Digit1') || keys.has('KeyQ')) m |= KEY_BIT_STOPPER_L;
  if (keys.has('Digit2') || keys.has('KeyE')) m |= KEY_BIT_STOPPER_R;
  if (keys.has('KeyR')) m |= KEY_BIT_RESET;
  if (keys.has('KeyN')) m |= KEY_BIT_NEXT;
  if (keys.has('Space')) m |= KEY_BIT_SPACE;
  if (keys.has('Digit3')) m |= KEY_BIT_PAN0;
  if (keys.has('Digit4')) m |= KEY_BIT_PAN1;
  if (keys.has('Digit5')) m |= KEY_BIT_PAN2;
  if (keys.has('Digit6')) m |= KEY_BIT_PAN3;
  if (keys.has('KeyC')) m |= KEY_BIT_RESET_CAM;
  return m;
}

function toggleStopper(state: SolarState, idx: 0 | 1, sounds: SoundEvent[]): void {
  state.stoppers[idx].engaged = !state.stoppers[idx].engaged;
  sounds.push({
    type: 'hydraulic',
    intensity: state.stoppers[idx].engaged ? 0.9 : 0.65,
    pitch: state.stoppers[idx].engaged ? 1.15 : 0.82,
  });
}

/**
 * Сбрасывает свободный (или наименее нужный) блок-противовес сверху точно на выбранную чашу.
 */
function dropBlockOntoPan(
  state: SolarState,
  level: LevelConfig,
  panIndex: number,
  rng: ReturnType<typeof mulberry32>,
  sounds: SoundEvent[],
): boolean {
  if (panIndex < 0 || panIndex >= level.pans.length) return false;

  // 1. Ищем резервный блок
  let pickIdx = -1;
  for (let i = 0; i < state.blocks.length; i++) {
    if (state.blocks[i].mode === 'reserve') {
      pickIdx = i;
      break;
    }
  }
  // 2. Если резервных нет, берём верхний блок с другой чаши
  if (pickIdx < 0) {
    let bestSlot = -1;
    for (let i = 0; i < state.blocks.length; i++) {
      const b = state.blocks[i];
      if (b.mode === 'seated' && b.panIndex !== panIndex && b.stackSlot > bestSlot) {
        bestSlot = b.stackSlot;
        pickIdx = i;
      }
    }
  }
  if (pickIdx < 0) return false;

  const block = state.blocks[pickIdx];
  const prevPan = block.panIndex;
  block.mode = 'falling';
  block.panIndex = -1;
  block.stackSlot = 0;
  if (prevPan >= 0) repackPanStack(state.blocks, prevPan);

  const predictedRoll = clamp(state.roll + state.rollVel * 0.25, -level.maxRoll, level.maxRoll);
  const predictedPitch = clamp(
    state.pitch + state.pitchVel * 0.25,
    -level.maxPitch,
    level.maxPitch,
  );
  const panWorld: Vec3Tuple = [0, 0, 0];
  cantileverLocalToWorld(
    panWorld,
    level.pans[panIndex].localPos,
    predictedRoll,
    predictedPitch,
    level.pivotY,
  );

  const dropHeight = 2.65;
  setVec3F32(block.pos, panWorld[0], panWorld[1] + dropHeight, panWorld[2]);
  copyVec3F32(block.prevPos, block.pos);
  setVec3F32(block.vel, 0, -2.2, 0);
  setVec3F32(block.angVel, rng.range(-1.4, 1.4), rng.range(-0.9, 0.9), rng.range(-1.4, 1.4));
  block.trail.length = 0;
  block.trail.push({ x: block.pos[0], y: block.pos[1], z: block.pos[2], vy: block.vel[1] });
  sounds.push({ type: 'pickup', intensity: 0.7 });
  return true;
}

function updateHoverTargets(
  state: SolarState,
  level: LevelConfig,
  ray: WorldRay,
  isTouch: boolean,
): { blockIdx: number; panIdx: number; stopperIdx: number } {
  const touchScale = isTouch ? 1.25 : 1.0;
  let blockIdx = -1;
  let bestBlockT = Infinity;
  for (let i = 0; i < state.blocks.length; i++) {
    const b = state.blocks[i];
    if (b.mode === 'sunk') continue;
    const hitR = getBlockHalfExtent(b.massClass) * 1.45 * touchScale;
    const t = raySphereIntersect(ray, b.pos, hitR);
    if (t >= 0 && t < bestBlockT) {
      bestBlockT = t;
      blockIdx = i;
    }
  }

  let panIdx = -1;
  let bestPanT = Infinity;
  const panWorld: Vec3Tuple = [0, 0, 0];
  for (let i = 0; i < level.pans.length; i++) {
    cantileverLocalToWorld(panWorld, level.pans[i].localPos, state.roll, state.pitch, level.pivotY);
    const t = raySphereIntersect(ray, panWorld, level.pans[i].radius * 1.18 * touchScale);
    if (t >= 0 && t < bestPanT) {
      bestPanT = t;
      panIdx = i;
    }
  }

  let stopperIdx = -1;
  let bestStopperT = Infinity;
  const cantAnchor: Vec3Tuple = [0, 0, 0];
  for (let i = 0; i < 2; i++) {
    const st = level.stoppers[i];
    cantileverLocalToWorld(cantAnchor, st.cantileverAnchor, state.roll, state.pitch, level.pivotY);
    const mid: Vec3Tuple = [
      (st.pierAnchor[0] + cantAnchor[0]) * 0.5,
      (st.pierAnchor[1] + cantAnchor[1]) * 0.5,
      (st.pierAnchor[2] + cantAnchor[2]) * 0.5,
    ];
    const t = raySphereIntersect(ray, mid, 0.72 * touchScale);
    if (t >= 0 && t < bestStopperT) {
      bestStopperT = t;
      stopperIdx = i;
    }
  }

  state.interaction.hoveredBlockIdx = blockIdx;
  state.interaction.hoveredPanIdx = panIdx;
  state.interaction.hoveredStopperIdx = stopperIdx;
  return { blockIdx, panIdx, stopperIdx };
}

function handleControls(
  state: SolarState,
  level: LevelConfig,
  dt: number,
  input: InputSnapshot,
  rng: ReturnType<typeof mulberry32>,
  sounds: SoundEvent[],
): boolean {
  const keysMask = readKeysMask(input.keysDown);
  const justPressedKeys = keysMask & ~state.interaction.prevKeysMask;
  state.interaction.prevKeysMask = keysMask;

  // Горячие клавиши перезапуска и переключения уровней
  if ((justPressedKeys & KEY_BIT_RESET) !== 0) {
    resetStateToLevel(state, state.levelIndex);
    state.interaction.prevKeysMask = keysMask;
    state.interaction.prevPointerButtons = input.pointerButtons;
    return true;
  }
  if ((justPressedKeys & KEY_BIT_NEXT) !== 0) {
    resetStateToLevel(state, (state.levelIndex + 1) % LEVELS.length);
    state.interaction.prevKeysMask = keysMask;
    state.interaction.prevPointerButtons = input.pointerButtons;
    return true;
  }
  if (state.status === 'won' && (justPressedKeys & KEY_BIT_SPACE) !== 0) {
    resetStateToLevel(state, (state.levelIndex + 1) % LEVELS.length);
    state.interaction.prevKeysMask = keysMask;
    state.interaction.prevPointerButtons = input.pointerButtons;
    return true;
  }

  // Клавиатурное вращение орбитальной камеры
  const orbitYawInput =
    (input.keysDown.has('ArrowRight') || input.keysDown.has('KeyD') ? 1 : 0) -
    (input.keysDown.has('ArrowLeft') || input.keysDown.has('KeyA') ? 1 : 0);
  const orbitPitchInput =
    (input.keysDown.has('ArrowUp') || input.keysDown.has('KeyW') ? 1 : 0) -
    (input.keysDown.has('ArrowDown') || input.keysDown.has('KeyS') ? 1 : 0);

  if (orbitYawInput !== 0) {
    state.camera.azimuth = f32(wrapAngle(state.camera.azimuth + orbitYawInput * 1.55 * dt));
  }
  if (orbitPitchInput !== 0) {
    state.camera.elevation = f32(
      clamp(
        state.camera.elevation + orbitPitchInput * 1.05 * dt,
        CAMERA_MIN_ELEVATION,
        CAMERA_MAX_ELEVATION,
      ),
    );
  }

  // Зум колесом мыши
  if (input.wheelDelta !== 0) {
    const zoomStep = clamp(input.wheelDelta, -300, 300) * 0.008;
    state.camera.distance = f32(
      clamp(state.camera.distance + zoomStep, CAMERA_MIN_DISTANCE, CAMERA_MAX_DISTANCE),
    );
  }

  // Сброс орбитальной камеры (клавиша C и кнопка Reset Cam в сенсорном профиле 'orbit')
  if ((justPressedKeys & KEY_BIT_RESET_CAM) !== 0) {
    state.camera.azimuth = f32(level.initialCamera.azimuth);
    state.camera.elevation = f32(level.initialCamera.elevation);
    state.camera.distance = f32(level.initialCamera.distance);
  }

  // Переключение гидравлических стопоров с клавиатуры и touch-кнопок (KeyQ / KeyE)
  if ((justPressedKeys & KEY_BIT_STOPPER_L) !== 0) toggleStopper(state, 0, sounds);
  if ((justPressedKeys & KEY_BIT_STOPPER_R) !== 0) toggleStopper(state, 1, sounds);

  // Быстрый сброс противовесов на чаши 0..3 с клавиатуры
  if ((justPressedKeys & KEY_BIT_PAN0) !== 0) dropBlockOntoPan(state, level, 0, rng, sounds);
  if ((justPressedKeys & KEY_BIT_PAN1) !== 0) dropBlockOntoPan(state, level, 1, rng, sounds);
  if ((justPressedKeys & KEY_BIT_PAN2) !== 0) dropBlockOntoPan(state, level, 2, rng, sounds);
  if ((justPressedKeys & KEY_BIT_PAN3) !== 0) dropBlockOntoPan(state, level, 3, rng, sounds);

  const cam: CameraMatrices = buildCameraMatrices(
    state.camera.azimuth,
    state.camera.elevation,
    state.camera.distance,
  );
  const ray = screenToRay(input.pointerX, input.pointerY, cam);
  const hover = updateHoverTargets(state, level, ray, input.isTouch === true);

  if ((justPressedKeys & KEY_BIT_SPACE) !== 0 && state.status === 'playing') {
    const targetPan = hover.panIdx >= 0 ? hover.panIdx : state.roll >= 0 ? 2 : 0;
    dropBlockOntoPan(state, level, targetPan, rng, sounds);
  }

  // Мышь: кнопки, орбита, перетаскивание противовесов, клик по чаше/стопору
  const buttons = input.pointerButtons;
  const prevButtons = state.interaction.prevPointerButtons;
  const leftDown = (buttons & 1) !== 0;
  const leftPrev = (prevButtons & 1) !== 0;
  const rightOrMidDown = (buttons & 6) !== 0;
  const dx = input.pointerX - state.interaction.prevPointerX;
  const dy = input.pointerY - state.interaction.prevPointerY;

  if (rightOrMidDown) {
    state.camera.azimuth = f32(wrapAngle(state.camera.azimuth - dx * 3.8));
    state.camera.elevation = f32(
      clamp(state.camera.elevation + dy * 2.4, CAMERA_MIN_ELEVATION, CAMERA_MAX_ELEVATION),
    );
  }

  if (leftDown && !leftPrev) {
    // Начало нажатия ЛКМ: приоритет 1 — блок, 2 — чаша, 3 — гидравлический стопор, 4 — орбита
    if (hover.blockIdx >= 0) {
      const b = state.blocks[hover.blockIdx];
      const prevPan = b.panIndex;
      b.mode = 'dragging';
      b.panIndex = -1;
      b.stackSlot = 0;
      b.trail.length = 0;
      setVec3F32(b.vel, 0, 0, 0);
      setVec3F32(b.angVel, 0, 0, 0);
      if (prevPan >= 0) repackPanStack(state.blocks, prevPan);
      state.interaction.dragBlockIdx = hover.blockIdx;
      state.interaction.dragPlaneY = f32(Math.max(level.pivotY + 3.1, b.pos[1] + 1.2));
      state.interaction.orbitDragging = false;
      sounds.push({ type: 'pickup', intensity: 0.75 });
    } else if (hover.panIdx >= 0) {
      dropBlockOntoPan(state, level, hover.panIdx, rng, sounds);
      state.interaction.orbitDragging = false;
    } else if (hover.stopperIdx === 0 || hover.stopperIdx === 1) {
      toggleStopper(state, hover.stopperIdx, sounds);
      state.interaction.orbitDragging = false;
    } else {
      state.interaction.orbitDragging = true;
    }
  } else if (leftDown && leftPrev) {
    if (state.interaction.dragBlockIdx >= 0) {
      const b = state.blocks[state.interaction.dragBlockIdx];
      const hit = rayPlaneYIntersect(ray, state.interaction.dragPlaneY);
      if (hit) {
        let tx = clamp(hit[0], -6.4, 6.4);
        let ty = state.interaction.dragPlaneY;
        let tz = clamp(hit[2], -4.5, 5.2);

        // Мягкое магнитное прицеливание над ближайшей чашей
        const panWorld: Vec3Tuple = [0, 0, 0];
        let snapPan = -1;
        let bestDist = 1.45;
        for (let i = 0; i < level.pans.length; i++) {
          cantileverLocalToWorld(
            panWorld,
            level.pans[i].localPos,
            state.roll,
            state.pitch,
            level.pivotY,
          );
          const distXZ = Math.hypot(tx - panWorld[0], tz - panWorld[2]);
          if (distXZ < bestDist) {
            bestDist = distXZ;
            snapPan = i;
          }
        }
        if (snapPan >= 0) {
          cantileverLocalToWorld(
            panWorld,
            level.pans[snapPan].localPos,
            state.roll,
            state.pitch,
            level.pivotY,
          );
          tx = panWorld[0];
          ty = Math.max(ty, panWorld[1] + 2.4);
          tz = panWorld[2];
          state.interaction.hoveredPanIdx = snapPan;
        }

        const follow = 0.38;
        setVec3F32(
          b.pos,
          b.pos[0] + (tx - b.pos[0]) * follow,
          b.pos[1] + (ty - b.pos[1]) * follow,
          b.pos[2] + (tz - b.pos[2]) * follow,
        );
        setQuatF32(b.quat, 0, 0, 0, 1);
      }
    } else if (state.interaction.orbitDragging) {
      state.camera.azimuth = f32(wrapAngle(state.camera.azimuth - dx * 3.8));
      state.camera.elevation = f32(
        clamp(state.camera.elevation + dy * 2.4, CAMERA_MIN_ELEVATION, CAMERA_MAX_ELEVATION),
      );
    }
  } else if (!leftDown && leftPrev) {
    if (state.interaction.dragBlockIdx >= 0) {
      const b = state.blocks[state.interaction.dragBlockIdx];
      // Если блок отпущен над причалом резерва — возвращаем его на слот резерва
      if (b.pos[2] > 2.95 && Math.abs(b.pos[0]) < 2.8) {
        const slot = getFreeSupplySlot(level, state.blocks);
        const slotPos = level.supplySlots[slot];
        b.mode = 'reserve';
        b.panIndex = -1;
        b.stackSlot = slot;
        setVec3F32(b.pos, slotPos[0], slotPos[1], slotPos[2]);
        setVec3F32(b.vel, 0, 0, 0);
        setVec3F32(b.angVel, 0, 0, 0);
        setQuatF32(b.quat, 0, 0, 0, 1);
      } else {
        b.mode = 'falling';
        b.panIndex = -1;
        b.stackSlot = 0;
        setVec3F32(b.vel, 0, -0.8, 0);
        setVec3F32(b.angVel, rng.range(-1.1, 1.1), rng.range(-0.6, 0.6), rng.range(-1.1, 1.1));
        b.trail.length = 0;
        b.trail.push({ x: b.pos[0], y: b.pos[1], z: b.pos[2], vy: b.vel[1] });
      }
      state.interaction.dragBlockIdx = -1;
    }
    state.interaction.orbitDragging = false;
  }

  state.interaction.prevPointerButtons = buttons;
  state.interaction.prevPointerX = f32(input.pointerX);
  state.interaction.prevPointerY = f32(input.pointerY);
  return false;
}

interface ContactHit {
  hit: boolean;
  nx: number;
  ny: number;
  nz: number;
  penetration: number;
  isTopFace: boolean;
}

/** Точное столкновение сферы с локальным AABB (плитой дорожки или бортиком). */
function sphereVsAabb(
  sx: number,
  sy: number,
  sz: number,
  radius: number,
  minX: number,
  maxX: number,
  minY: number,
  maxY: number,
  minZ: number,
  maxZ: number,
): ContactHit {
  const cx = clamp(sx, minX, maxX);
  const cy = clamp(sy, minY, maxY);
  const cz = clamp(sz, minZ, maxZ);

  const dx = sx - cx;
  const dy = sy - cy;
  const dz = sz - cz;
  const distSq = dx * dx + dy * dy + dz * dz;

  if (distSq >= radius * radius) {
    return { hit: false, nx: 0, ny: 1, nz: 0, penetration: 0, isTopFace: false };
  }

  if (distSq > 1e-10) {
    const dist = Math.sqrt(distSq);
    const nx = dx / dist;
    const ny = dy / dist;
    const nz = dz / dist;
    return {
      hit: true,
      nx,
      ny,
      nz,
      penetration: radius - dist,
      isTopFace: ny > 0.55,
    };
  }

  // Центр сферы попал внутрь AABB: выталкиваем по минимальному выходу (с приоритетом вверх)
  const penTop = maxY - sy + radius;
  const penBot = sy - minY + radius;
  const penLeft = sx - minX + radius;
  const penRight = maxX - sx + radius;
  const penBack = sz - minZ + radius;
  const penFront = maxZ - sz + radius;

  const minPen = Math.min(penTop, penBot, penLeft, penRight, penBack, penFront);
  if (minPen === penTop)
    return { hit: true, nx: 0, ny: 1, nz: 0, penetration: penTop, isTopFace: true };
  if (minPen === penBot)
    return { hit: true, nx: 0, ny: -1, nz: 0, penetration: penBot, isTopFace: false };
  if (minPen === penLeft)
    return { hit: true, nx: -1, ny: 0, nz: 0, penetration: penLeft, isTopFace: false };
  if (minPen === penRight)
    return { hit: true, nx: 1, ny: 0, nz: 0, penetration: penRight, isTopFace: false };
  if (minPen === penBack)
    return { hit: true, nx: 0, ny: 0, nz: -1, penetration: penBack, isTopFace: false };
  return { hit: true, nx: 0, ny: 0, nz: 1, penetration: penFront, isTopFace: false };
}

function stepPhysicsSubstep(
  state: SolarState,
  level: LevelConfig,
  dt: number,
  sounds: SoundEvent[],
): void {
  // 1. Расчёт суммарных моментов сил на консоль (вокруг мировой оси Z -> roll, X -> pitch)
  let torqueRoll = -level.restoringRoll * state.roll - level.dampingRoll * state.rollVel;
  let torquePitch = -level.restoringPitch * state.pitch - level.dampingPitch * state.pitchVel;

  // Вклад закреплённых на чашах противовесов: τ = r × (0, -m*G, 0) = (+r.z*m*G, 0, -r.x*m*G)
  for (let i = 0; i < state.blocks.length; i++) {
    const b = state.blocks[i];
    if (b.mode !== 'seated') continue;
    const m = getBlockMass(b.massClass);
    const rx = b.pos[0];
    const rz = b.pos[2];
    torqueRoll += -rx * m * GRAVITY;
    torquePitch += rz * m * GRAVITY;
  }

  // Вклад тяжёлого латунного шара, пока он опирается на консоль
  if (state.ball.onDeck && !state.ball.inWater) {
    const rx = state.ball.pos[0];
    const rz = state.ball.pos[2];
    torqueRoll += -rx * BALL_MASS * GRAVITY;
    torquePitch += rz * BALL_MASS * GRAVITY;
  }

  // Вклад гидравлических стопоров (левый ограничивает roll <= +limit, правый ограничивает roll >= -limit)
  for (let i = 0; i < 2; i++) {
    const stCfg = level.stoppers[i];
    const stState = state.stoppers[i];
    const targetExt = stState.engaged ? 1 : 0;
    stState.extension = f32(
      stState.extension + (targetExt - stState.extension) * Math.min(1, dt * 12),
    );

    if (stState.engaged) {
      if (stCfg.side === -1 && state.roll > stCfg.limitAngle) {
        const excess = state.roll - stCfg.limitAngle;
        const resist = -stCfg.stiffness * excess - stCfg.damping * Math.max(0, state.rollVel);
        torqueRoll += clamp(resist, -540, 0);
      } else if (stCfg.side === 1 && state.roll < stCfg.limitAngle) {
        const excess = stCfg.limitAngle - state.roll;
        const resist = stCfg.stiffness * excess - stCfg.damping * Math.min(0, state.rollVel);
        torqueRoll += clamp(resist, 0, 540);
      }
    }
  }

  state.torqueRoll = f32(torqueRoll);
  state.torquePitch = f32(torquePitch);

  // Полунеявный Эйлер для консоли (с мягким ограничением угловой скорости массивного бетона)
  state.rollVel = f32(clamp(state.rollVel + (torqueRoll / level.inertiaRoll) * dt, -1.15, 1.15));
  state.pitchVel = f32(
    clamp(state.pitchVel + (torquePitch / level.inertiaPitch) * dt, -0.85, 0.85),
  );
  state.roll = f32(state.roll + state.rollVel * dt);
  state.pitch = f32(state.pitch + state.pitchVel * dt);

  if (state.roll > level.maxRoll) {
    state.roll = f32(level.maxRoll);
    if (state.rollVel > 0) state.rollVel = 0;
  } else if (state.roll < -level.maxRoll) {
    state.roll = f32(-level.maxRoll);
    if (state.rollVel < 0) state.rollVel = 0;
  }

  if (state.pitch > level.maxPitch) {
    state.pitch = f32(level.maxPitch);
    if (state.pitchVel > 0) state.pitchVel = 0;
  } else if (state.pitch < -level.maxPitch) {
    state.pitch = f32(-level.maxPitch);
    if (state.pitchVel < 0) state.pitchVel = 0;
  }

  // Жёстко синхронизируем сидящие на чашах блоки с новым углом консоли
  syncSeatedBlocks(state, level, false);

  // 2. Физика падающих противовесов и их посадка на чаши
  const localBlockPos: Vec3Tuple = [0, 0, 0];
  for (let i = 0; i < state.blocks.length; i++) {
    const b = state.blocks[i];
    if (b.mode === 'falling') {
      b.vel[1] -= GRAVITY * dt;
      b.pos[0] += b.vel[0] * dt;
      b.pos[1] += b.vel[1] * dt;
      b.pos[2] += b.vel[2] * dt;
      integrateQuat(b.quat, b.quat, b.angVel, dt);

      // Проверяем захват любой из 4 чаш в локальных координатах консоли
      cantileverWorldToLocal(localBlockPos, b.pos, state.roll, state.pitch, level.pivotY);
      const halfExt = getBlockHalfExtent(b.massClass);
      let landedPan = -1;

      for (let p = 0; p < level.pans.length; p++) {
        const pan = level.pans[p];
        const dx = localBlockPos[0] - pan.localPos[0];
        const dz = localBlockPos[2] - pan.localPos[2];
        const radial = Math.hypot(dx, dz);

        // Вычисляем текущую высоту стопки на этой чаше
        let stackTop = pan.localPos[1] - 0.14 + PAN_BOWL_FLOOR_OFFSET;
        for (let k = 0; k < state.blocks.length; k++) {
          const other = state.blocks[k];
          if (other.mode === 'seated' && other.panIndex === p) {
            stackTop += getBlockHalfExtent(other.massClass) * 2;
          }
        }
        const targetY = stackTop + halfExt;

        if (
          radial <= pan.radius * 1.12 &&
          localBlockPos[1] <= targetY + 0.12 &&
          localBlockPos[1] >= pan.localPos[1] - 0.75 &&
          b.vel[1] <= 1.0
        ) {
          landedPan = p;
          break;
        }
      }

      if (landedPan >= 0) {
        const impactSpeed = Math.abs(b.vel[1]);
        const mass = getBlockMass(b.massClass);
        const panWorld: Vec3Tuple = [0, 0, 0];
        cantileverLocalToWorld(
          panWorld,
          level.pans[landedPan].localPos,
          state.roll,
          state.pitch,
          level.pivotY,
        );

        // Передаём консоли тактильный импульс от удара блока о чашу
        const impulseRoll = (-panWorld[0] * mass * impactSpeed * 0.18) / level.inertiaRoll;
        const impulsePitch = (panWorld[2] * mass * impactSpeed * 0.18) / level.inertiaPitch;
        state.rollVel = f32(clamp(state.rollVel + clamp(impulseRoll, -0.42, 0.42), -1.15, 1.15));
        state.pitchVel = f32(clamp(state.pitchVel + clamp(impulsePitch, -0.32, 0.32), -0.85, 0.85));

        b.mode = 'seated';
        b.panIndex = landedPan;
        b.stackSlot = getNextPanStackSlot(state.blocks, landedPan);
        b.trail.length = 0;
        syncSeatedBlocks(state, level, false);

        sounds.push({
          type: 'impact',
          intensity: clamp(impactSpeed / 9.5, 0.25, 1.0),
          pitch: 1.0 - b.massClass * 0.12,
        });
        continue;
      }

      // Проверяем отскок от плит верхней дорожки (если блок бросили мимо чаши)
      for (let s = 0; s < level.deckSegments.length; s++) {
        const seg = level.deckSegments[s];
        const hit = sphereVsAabb(
          localBlockPos[0],
          localBlockPos[1],
          localBlockPos[2],
          halfExt,
          seg.minX,
          seg.maxX,
          seg.topY - seg.thickness,
          seg.topY,
          seg.minZ,
          seg.maxZ,
        );
        if (hit.hit) {
          localBlockPos[0] += hit.nx * hit.penetration;
          localBlockPos[1] += hit.ny * hit.penetration;
          localBlockPos[2] += hit.nz * hit.penetration;
          cantileverLocalToWorld(b.pos, localBlockPos, state.roll, state.pitch, level.pivotY);
          const nWorld: Vec3Tuple = [0, 0, 0];
          cantileverLocalDirToWorld(nWorld, [hit.nx, hit.ny, hit.nz], state.roll, state.pitch);
          const vn = b.vel[0] * nWorld[0] + b.vel[1] * nWorld[1] + b.vel[2] * nWorld[2];
          if (vn < 0) {
            const j = -(1 + 0.28) * vn;
            b.vel[0] += nWorld[0] * j;
            b.vel[1] += nWorld[1] * j;
            b.vel[2] += nWorld[2] * j;
            b.vel[0] *= 0.85;
            b.vel[2] *= 0.85;
            if (Math.abs(vn) > 1.8) {
              sounds.push({ type: 'impact', intensity: clamp(Math.abs(vn) / 10, 0.15, 0.75) });
            }
          }
        }
      }

      // Падение блока в море -> всплеск и возврат на причал резерва
      if (b.pos[1] <= 0.05) {
        addSplash(state, b.pos[0], b.pos[2]);
        sounds.push({ type: 'splash', intensity: clamp(Math.abs(b.vel[1]) / 10, 0.3, 0.9) });
        b.mode = 'sunk';
        b.trail.length = 0;
        b.vel[0] *= 0.25;
        b.vel[1] = -1.6;
        b.vel[2] *= 0.25;
      }
    } else if (b.mode === 'sunk') {
      b.pos[1] += b.vel[1] * dt;
      if (b.pos[1] < -1.8) {
        // Возвращаем блок в резерв, чтобы игрок не заблокировал головоломку
        const slot = getFreeSupplySlot(level, state.blocks);
        const slotPos = level.supplySlots[slot];
        b.mode = 'reserve';
        b.panIndex = -1;
        b.stackSlot = slot;
        setVec3F32(b.pos, slotPos[0], slotPos[1], slotPos[2]);
        copyVec3F32(b.prevPos, b.pos);
        setVec3F32(b.vel, 0, 0, 0);
        setVec3F32(b.angVel, 0, 0, 0);
        setQuatF32(b.quat, 0, 0, 0, 1);
      }
    }
  }

  // 3. Физика латунного шара
  const ball = state.ball;
  if (ball.inPrism) {
    // Плавное удержание в центре светящейся призмы
    const prismWorld: Vec3Tuple = [0, 0, 0];
    cantileverLocalToWorld(prismWorld, level.prism.localPos, state.roll, state.pitch, level.pivotY);
    const pull = Math.min(1, dt * 10);
    ball.pos[0] += (prismWorld[0] - ball.pos[0]) * pull;
    ball.pos[1] += (prismWorld[1] - ball.pos[1]) * pull;
    ball.pos[2] += (prismWorld[2] - ball.pos[2]) * pull;
    ball.vel[0] *= 0.85;
    ball.vel[1] *= 0.85;
    ball.vel[2] *= 0.85;
    ball.angVel[1] = 2.6;
    integrateQuat(ball.quat, ball.quat, ball.angVel, dt);
    return;
  }

  if (ball.inWater) {
    // Погружение в воду с вязким торможением
    ball.vel[1] -= GRAVITY * 0.28 * dt;
    const waterDrag = Math.exp(-3.4 * dt);
    ball.vel[0] *= waterDrag;
    ball.vel[1] *= waterDrag;
    ball.vel[2] *= waterDrag;
    ball.pos[0] += ball.vel[0] * dt;
    ball.pos[1] += ball.vel[1] * dt;
    ball.pos[2] += ball.vel[2] * dt;
    integrateQuat(ball.quat, ball.quat, ball.angVel, dt);
    return;
  }

  // Свободное ускорение тяжести (для катящегося сплошного шара I = 2/5 mR^2 -> тангенциально 5/7 g)
  ball.vel[1] -= GRAVITY * dt;
  if (ball.onDeck) {
    // 2/7 гравитационной составляющей вдоль наклонной дорожки переходит во вращение шара
    const upW: Vec3Tuple = [0, 0, 0];
    cantileverLocalDirToWorld(upW, [0, 1, 0], state.roll, state.pitch);
    const gDotN = -GRAVITY * upW[1];
    const gTanX = -gDotN * upW[0];
    const gTanY = -GRAVITY - gDotN * upW[1];
    const gTanZ = -gDotN * upW[2];
    const rotShare = (2 / 7) * dt;
    ball.vel[0] -= gTanX * rotShare;
    ball.vel[1] -= gTanY * rotShare;
    ball.vel[2] -= gTanZ * rotShare;
  }
  ball.pos[0] += ball.vel[0] * dt;
  ball.pos[1] += ball.vel[1] * dt;
  ball.pos[2] += ball.vel[2] * dt;

  const ballLocal: Vec3Tuple = [0, 0, 0];
  cantileverWorldToLocal(ballLocal, ball.pos, state.roll, state.pitch, level.pivotY);

  let touchedDeck = false;
  const nWorld: Vec3Tuple = [0, 0, 0];

  const resolveBallAabb = (
    minX: number,
    maxX: number,
    minY: number,
    maxY: number,
    minZ: number,
    maxZ: number,
    restitution: number,
  ): void => {
    const hit = sphereVsAabb(
      ballLocal[0],
      ballLocal[1],
      ballLocal[2],
      BALL_RADIUS,
      minX,
      maxX,
      minY,
      maxY,
      minZ,
      maxZ,
    );
    if (!hit.hit) return;

    ballLocal[0] += hit.nx * hit.penetration;
    ballLocal[1] += hit.ny * hit.penetration;
    ballLocal[2] += hit.nz * hit.penetration;
    cantileverLocalToWorld(ball.pos, ballLocal, state.roll, state.pitch, level.pivotY);

    cantileverLocalDirToWorld(nWorld, [hit.nx, hit.ny, hit.nz], state.roll, state.pitch);

    // Скорость поверхности консоли в точке контакта: vDeck = ω_cant × r
    const rx = ball.pos[0];
    const ry = ball.pos[1] - level.pivotY;
    const rz = ball.pos[2];
    // ω_cant = (pitchVel, 0, rollVel)
    const vDeckX = -state.rollVel * ry;
    const vDeckY = state.rollVel * rx - state.pitchVel * rz;
    const vDeckZ = state.pitchVel * ry;

    const rvx = ball.vel[0] - vDeckX;
    const rvy = ball.vel[1] - vDeckY;
    const rvz = ball.vel[2] - vDeckZ;

    const vn = rvx * nWorld[0] + rvy * nWorld[1] + rvz * nWorld[2];
    if (vn < 0) {
      const allowBounce = !(hit.isTopFace && ball.onDeck);
      const e = allowBounce && Math.abs(vn) > 1.35 ? restitution : 0;
      const imp = -(1 + e) * vn;
      ball.vel[0] += nWorld[0] * imp;
      ball.vel[1] += nWorld[1] * imp;
      ball.vel[2] += nWorld[2] * imp;

      if (allowBounce && Math.abs(vn) > 2.2) {
        sounds.push({
          type: 'impact',
          intensity: clamp(Math.abs(vn) / 11, 0.12, 0.65),
          pitch: 1.45,
        });
      }
    }

    if (hit.isTopFace) {
      touchedDeck = true;
      // Тангенциальная составляющая относительной скорости и трение качения
      const newRvx = ball.vel[0] - vDeckX;
      const newRvy = ball.vel[1] - vDeckY;
      const newRvz = ball.vel[2] - vDeckZ;
      const vn2 = newRvx * nWorld[0] + newRvy * nWorld[1] + newRvz * nWorld[2];
      const tx = newRvx - nWorld[0] * vn2;
      const ty = newRvy - nWorld[1] * vn2;
      const tz = newRvz - nWorld[2] * vn2;

      // Статическое трение покоя на фактурном бетоне (~6.5°):
      // шар спокойно стоит при малом стартовом крене на стопоре, но сразу катится при перевесе грузов
      const tanSpeed = Math.hypot(tx, ty, tz);
      const slopeSin = Math.hypot(nWorld[0], nWorld[2]);
      const slopeAccel = (5 / 7) * GRAVITY * slopeSin;
      if (slopeAccel < 1.05 && tanSpeed < 0.18) {
        ball.vel[0] = vDeckX + nWorld[0] * vn2;
        ball.vel[1] = vDeckY + nWorld[1] * vn2;
        ball.vel[2] = vDeckZ + nWorld[2] * vn2;
        ball.angVel[0] *= 0.65;
        ball.angVel[1] *= 0.65;
        ball.angVel[2] *= 0.65;
      } else {
        // Сопротивление качению латунного шара по фактурному бетону
        const rollDamp = Math.exp(-1.1 * dt);
        ball.vel[0] = vDeckX + nWorld[0] * vn2 + tx * rollDamp;
        ball.vel[1] = vDeckY + nWorld[1] * vn2 + ty * rollDamp;
        ball.vel[2] = vDeckZ + nWorld[2] * vn2 + tz * rollDamp;

        // Связь вращения шара без проскальзывания: ω = (n × v_t) / R
        const targetWx = (nWorld[1] * tz - nWorld[2] * ty) / BALL_RADIUS;
        const targetWy = (nWorld[2] * tx - nWorld[0] * tz) / BALL_RADIUS;
        const targetWz = (nWorld[0] * ty - nWorld[1] * tx) / BALL_RADIUS;
        const blend = Math.min(1, dt * 18);
        ball.angVel[0] += (targetWx - ball.angVel[0]) * blend;
        ball.angVel[1] += (targetWy - ball.angVel[1]) * blend;
        ball.angVel[2] += (targetWz - ball.angVel[2]) * blend;
      }
    }
  };

  for (let i = 0; i < level.deckSegments.length; i++) {
    const seg = level.deckSegments[i];
    resolveBallAabb(
      seg.minX,
      seg.maxX,
      seg.topY - seg.thickness,
      seg.topY,
      seg.minZ,
      seg.maxZ,
      0.22,
    );
  }
  for (let i = 0; i < level.rails.length; i++) {
    const rail = level.rails[i];
    resolveBallAabb(
      rail.minX,
      rail.maxX,
      rail.baseY,
      rail.baseY + rail.height,
      rail.minZ,
      rail.maxZ,
      0.34,
    );
  }

  ball.onDeck = touchedDeck;
  integrateQuat(ball.quat, ball.quat, ball.angVel, dt);

  // Проверка попадания в приёмник-призму
  cantileverWorldToLocal(ballLocal, ball.pos, state.roll, state.pitch, level.pivotY);
  const pdx = ballLocal[0] - level.prism.localPos[0];
  const pdy = ballLocal[1] - level.prism.localPos[1];
  const pdz = ballLocal[2] - level.prism.localPos[2];
  const prismDist = Math.hypot(pdx, pdy, pdz);
  if (prismDist <= level.prism.radius + BALL_RADIUS * 0.55 && state.status === 'playing') {
    ball.inPrism = true;
    state.status = 'won';
    state.statusTimer = 0;
    sounds.push({ type: 'prism', intensity: 1.0 });
    return;
  }

  // Проверка падения шара в море
  if (ball.pos[1] - BALL_RADIUS * 0.5 <= 0 && !ball.inWater) {
    ball.inWater = true;
    addSplash(state, ball.pos[0], ball.pos[2]);
    sounds.push({ type: 'splash', intensity: 1.0 });
    if (state.status === 'playing') {
      state.status = 'lost';
      state.statusTimer = 0;
    }
  }
}

/**
 * Выполняет один фиксированный шаг симуляции Solar Cantilever (dt = 1/60).
 * Возвращает массив детерминированных звуковых событий для AudioSynth.
 */
export function stepSolarPhysics(
  state: SolarState,
  dt: number,
  input: InputSnapshot,
): SoundEvent[] {
  const sounds: SoundEvent[] = [];
  const level = getLevelConfig(state.levelIndex);
  const rng = mulberry32(state.rngState);

  // Сохраняем предыдущие позы для плавной интерполяции render(alpha)
  state.prevRoll = state.roll;
  state.prevPitch = state.pitch;
  state.camera.prevAzimuth = state.camera.azimuth;
  state.camera.prevElevation = state.camera.elevation;
  state.camera.prevDistance = state.camera.distance;
  state.stoppers[0].prevExtension = state.stoppers[0].extension;
  state.stoppers[1].prevExtension = state.stoppers[1].extension;
  copyVec3F32(state.ball.prevPos, state.ball.pos);
  copyQuatF32(state.ball.prevQuat, state.ball.quat);
  for (let i = 0; i < state.blocks.length; i++) {
    const b = state.blocks[i];
    copyVec3F32(b.prevPos, b.pos);
    copyQuatF32(b.prevQuat, b.quat);
  }

  // Обработка пользовательского ввода (может сбросить/сменить уровень)
  const didReset = handleControls(state, level, dt, input, rng, sounds);
  if (didReset) {
    return sounds;
  }

  // Физические подшаги
  const subDt = dt / SUBSTEPS;
  for (let s = 0; s < SUBSTEPS; s++) {
    stepPhysicsSubstep(state, level, subDt, sounds);
  }

  // Обновление шлейфа падающих противовесов (каждые 2 тика)
  if ((state.tick & 1) === 0) {
    for (let i = 0; i < state.blocks.length; i++) {
      const b = state.blocks[i];
      if (b.mode === 'falling') {
        if (b.trail.length >= MAX_TRAIL_SAMPLES) {
          b.trail.shift();
        }
        b.trail.push({ x: f32(b.pos[0]), y: f32(b.pos[1]), z: f32(b.pos[2]), vy: f32(b.vel[1]) });
      }
    }
  }

  // Обновление колец пены на воде
  for (let i = state.splashes.length - 1; i >= 0; i--) {
    const sp = state.splashes[i];
    sp.radius = f32(sp.radius + 3.4 * dt);
    sp.alpha = f32(sp.alpha - 0.85 * dt);
    if (sp.alpha <= 0.02) {
      state.splashes.splice(i, 1);
    }
  }

  // Импульс звука качения шара
  if (state.ball.onDeck && !state.ball.inPrism && state.tick % 8 === 0) {
    const speed = Math.hypot(state.ball.vel[0], state.ball.vel[2]);
    if (speed > 0.65) {
      sounds.push({
        type: 'roll',
        intensity: clamp(speed / 7.0, 0.08, 0.55),
        pitch: clamp(0.75 + speed * 0.08, 0.75, 1.45),
      });
    }
  }

  // Таймеры статуса, волны и свечение призмы
  state.wavePhase = f32((state.wavePhase + dt * 1.15) % (Math.PI * 2));
  state.elapsedTime = f32(state.elapsedTime + dt);
  state.tick = (state.tick + 1) >>> 0;

  if (state.status === 'won') {
    state.statusTimer = f32(state.statusTimer + dt);
    state.winGlow = f32(Math.min(1, state.winGlow + dt * 2.4));
  } else if (state.status === 'lost') {
    // Сохраняем статус 'lost', чтобы баннер Game Over (#png-status) оставался до явного Restart (R)
    state.statusTimer = f32(state.statusTimer + dt);
  }

  state.rngState = rng.state;
  canonicalizeState(state);
  return sounds;
}
