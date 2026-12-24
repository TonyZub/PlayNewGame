/**
 * Сборка 3D-кадра `HorizonRenderFrame` с интерполяцией `alpha ∈ [0, 1]`
 * и генерация 2D-векторного отладочного оверлея (`getDebugOverlayGeometry`)
 * для эффекта «оживающей фотографии» в веб-плеере.
 */

import {
  mat4,
  mat4FromTRS,
  mat4LookAt,
  mat4Multiply,
  mat4Perspective,
  quat,
  quatFromAxisAngle,
  quatFromEuler,
  quatMultiply,
  vec3,
  vec3Lerp,
  type Mat4,
  type ReadonlyVec3,
} from '@playnewgame/proc-kit/math3d';
import { WHEEL_LOCAL_OFFSETS, wrapAngle } from './physics';
import { getVisibleLandmarks, sampleHeight, type TerrainGridCache } from './terrain';
import {
  MAX_TIME_SECONDS,
  RESOLUTION_HEIGHT,
  RESOLUTION_WIDTH,
  type HorizonRenderFrame,
  type HorizonState,
  type LandmarkInstance,
  type TrailPoint,
} from './types';

const CAMERA_UP: readonly [number, number, number] = [0, 1, 0];
const CAMERA_NEAR = 0.4;
const CAMERA_FAR = 260;
const UNIT_SCALE: readonly [number, number, number] = [1, 1, 1];
// Низкое золотое закатное солнце на горизонте (-Z) с лёгким смещением влево для длинных теней
const SUN_DIR: readonly [number, number, number] = [-0.21, 0.24, -0.948];

function lerpAngle(a: number, b: number, t: number): number {
  return wrapAngle(a + wrapAngle(b - a) * t);
}

function projectToScreen(
  p: ReadonlyVec3,
  viewProj: Mat4,
  width = RESOLUTION_WIDTH,
  height = RESOLUTION_HEIGHT,
): [number, number] | null {
  const x = p[0],
    y = p[1],
    z = p[2];
  const w = viewProj[3] * x + viewProj[7] * y + viewProj[11] * z + viewProj[15];
  if (w <= 0.1) return null;
  const ndcX = (viewProj[0] * x + viewProj[4] * y + viewProj[8] * z + viewProj[12]) / w;
  const ndcY = (viewProj[1] * x + viewProj[5] * y + viewProj[9] * z + viewProj[13]) / w;
  const ndcZ = (viewProj[2] * x + viewProj[6] * y + viewProj[10] * z + viewProj[14]) / w;
  if (ndcZ < -1.2 || ndcZ > 1.2) return null;
  return [(ndcX * 0.5 + 0.5) * width, (0.5 - ndcY * 0.5) * height];
}

/** Собирает полный детерминированный кадр `HorizonRenderFrame` для WebGL2-рендера. */
export function buildHorizonRenderFrame(
  state: HorizonState,
  alpha: number,
  terrainCache: TerrainGridCache,
): HorizonRenderFrame {
  const t = alpha < 0 ? 0 : alpha > 1 ? 1 : alpha;
  const b = state.buggy;
  const c = state.camera;

  const pos = vec3Lerp(vec3(), b.prevPos, b.pos, t);
  const yaw = lerpAngle(b.prevYaw, b.yaw, t);
  const pitch = b.prevPitch + (b.pitch - b.prevPitch) * t;
  const roll = b.prevRoll + (b.roll - b.prevRoll) * t;
  const wheelSpin = lerpAngle(b.prevWheelSpin, b.wheelSpin, t);

  const eye = vec3Lerp(vec3(), c.prevEye, c.eye, t);
  const target = vec3Lerp(vec3(), c.prevTarget, c.target, t);
  const fovY = c.prevFovY + (c.fovY - c.prevFovY) * t;

  // 1. Скользящая сетка бесконечного террейна вокруг багги
  const terrain = terrainCache.update(pos[0], pos[2], state.seed);
  const groundY = sampleHeight(pos[0], pos[2], state.seed);

  // 2. Матрицы кузова багги и 4 независимых колёс (подвеска + поворот руля + вращение)
  const bodyQuat = quatFromEuler(quat(), pitch, yaw, roll);
  const bodyModel = mat4FromTRS(mat4(), pos, bodyQuat, UNIT_SCALE);

  const wheelModels: [Float32Array, Float32Array, Float32Array, Float32Array] = [
    mat4(),
    mat4(),
    mat4(),
    mat4(),
  ];
  const localWheelM = mat4();
  const wheelSteerQ = quat();
  const wheelSpinQ = quat();
  const wheelQ = quat();

  for (let i = 0; i < 4; i++) {
    const [wx, wy, wz] = WHEEL_LOCAL_OFFSETS[i];
    const isFront = i < 2;
    const steer = isFront ? b.steerAngle : 0;
    quatFromAxisAngle(wheelSteerQ, [0, 1, 0], steer);
    quatFromAxisAngle(wheelSpinQ, [1, 0, 0], wheelSpin);
    quatMultiply(wheelQ, wheelSteerQ, wheelSpinQ);
    mat4FromTRS(localWheelM, [wx, wy + b.wheelCompress[i], wz], wheelQ, UNIT_SCALE);
    mat4Multiply(wheelModels[i], bodyModel, localWheelM);
  }

  // 3. Целевой энергетический маяк
  const beaconY = sampleHeight(state.beaconX, state.beaconZ, state.seed);
  const beaconPos: readonly [number, number, number] = [state.beaconX, beaconY, state.beaconZ];
  const baseModel = mat4FromTRS(mat4(), beaconPos, [0, 0, 0, 1], UNIT_SCALE);
  const crystalSpin = quatFromAxisAngle(quat(), [0, 1, 0], state.elapsedTime * 1.45);
  const crystalBob = Math.sin(state.elapsedTime * 2.5) * 0.32;
  const crystalModel = mat4FromTRS(
    mat4(),
    [state.beaconX, beaconY + 3.85 + crystalBob, state.beaconZ],
    crystalSpin,
    UNIT_SCALE,
  );
  const pulse = 0.5 + 0.5 * Math.sin(state.elapsedTime * 4.2);

  // 4. Видимые процедурные ориентиры (арки, скалы, кристаллы)
  const visible = getVisibleLandmarks(
    pos[0],
    pos[2],
    125,
    state.seed,
    state.beaconX,
    state.beaconZ,
  );
  const landmarks: LandmarkInstance[] = [];
  const lmQ = quat();
  for (let i = 0; i < visible.length; i++) {
    const lm = visible[i];
    quatFromAxisAngle(lmQ, [0, 1, 0], lm.yaw);
    landmarks.push({
      mesh: lm.kind,
      model: mat4FromTRS(mat4(), [lm.x, lm.y, lm.z], lmQ, [lm.scale, lm.scale, lm.scale]),
      tint: lm.tint,
    });
  }

  // 5. Лента следов / пыли позади багги
  const trail: TrailPoint[] = [];
  const tn = state.trail.length;
  for (let i = 0; i < tn; i++) {
    const tr = state.trail[i];
    trail.push({
      x: tr.x,
      y: tr.y,
      z: tr.z,
      yaw: tr.yaw,
      alpha: (i + 1) / (tn + 1),
      drift: tr.drift,
      nitro: tr.nitro,
    });
  }

  // 6. Компас к активному маяку и данные HUD
  const dx = state.beaconX - pos[0];
  const dz = state.beaconZ - pos[2];
  const beaconDistance = Math.hypot(dx, dz);
  // Курс к маяку в нашей СК (forward = (-sin(yaw), -cos(yaw)))
  const targetYaw = Math.atan2(-dx, -dz);
  const compassAngle = wrapAngle(targetYaw - yaw);

  const horizSpeed = Math.hypot(b.vel[0], b.vel[2]);
  const speedNorm = Math.min(1, horizSpeed / 44);

  return {
    camera: {
      eye: [eye[0], eye[1], eye[2]],
      target: [target[0], target[1], target[2]],
      up: CAMERA_UP,
      fovY,
      near: CAMERA_NEAR,
      far: CAMERA_FAR,
    },
    terrain,
    buggy: {
      pos: [pos[0], pos[1], pos[2]],
      groundY,
      yaw,
      bodyModel,
      wheelModels,
      speed: horizSpeed,
      speedNorm,
      braking: b.braking,
      nitroActive: b.nitroActive,
      driftIntensity: b.driftIntensity,
      grounded: b.grounded,
    },
    beacon: {
      pos: beaconPos,
      baseModel,
      crystalModel,
      pulse,
    },
    landmarks,
    trail,
    hud: {
      timeLeft: state.timeLeft,
      maxTime: MAX_TIME_SECONDS,
      score: state.score,
      beaconsCollected: state.beaconsCollected,
      nitro: b.nitro,
      speedKmh: Math.round(horizSpeed * 3.6),
      compassAngle,
      beaconDistance,
      airTime: state.airTime,
      bonusFlash: state.bonusFlash,
    },
    elapsedTime: state.elapsedTime,
    sunDir: SUN_DIR,
  };
}

/**
 * Генерирует 2D-сегменты каркаса багги, стоек подвески, вектора скорости и луча к маяку
 * в пикселях 960×540 для эффекта «оживающей фотографии» (`CartridgeGame.getDebugOverlayGeometry`).
 */
export function buildHorizonDebugOverlayGeometry(state: HorizonState): Float32Array {
  const b = state.buggy;
  const c = state.camera;
  const view = mat4LookAt(mat4(), c.eye, c.target, CAMERA_UP);
  const proj = mat4Perspective(
    mat4(),
    c.fovY,
    RESOLUTION_WIDTH / RESOLUTION_HEIGHT,
    CAMERA_NEAR,
    CAMERA_FAR,
  );
  const viewProj = mat4Multiply(mat4(), proj, view);

  const segs: number[] = [];
  const push3D = (p0: ReadonlyVec3, p1: ReadonlyVec3): void => {
    const s0 = projectToScreen(p0, viewProj);
    const s1 = projectToScreen(p1, viewProj);
    if (!s0 || !s1) return;
    segs.push(s0[0], s0[1], s1[0], s1[1]);
  };

  const sinY = Math.sin(b.yaw);
  const cosY = Math.cos(b.yaw);
  const localToWorld = (lx: number, ly: number, lz: number): [number, number, number] => [
    b.pos[0] + lx * cosY + lz * sinY,
    b.pos[1] + ly,
    b.pos[2] - lx * sinY + lz * cosY,
  ];

  // Каркас корпуса багги
  const fl = localToWorld(-0.96, 0.85, -1.5);
  const fr = localToWorld(0.96, 0.85, -1.5);
  const rl = localToWorld(-0.98, 0.95, 1.5);
  const rr = localToWorld(0.98, 0.95, 1.5);
  push3D(fl, fr);
  push3D(fr, rr);
  push3D(rr, rl);
  push3D(rl, fl);

  // 4 вертикальных стойки подвески к земле
  for (let i = 0; i < 4; i++) {
    const [wx, wy, wz] = WHEEL_LOCAL_OFFSETS[i];
    const top = localToWorld(wx, wy + 0.5, wz);
    const bot = localToWorld(wx, b.wheelCompress[i], wz);
    push3D(top, bot);
  }

  // Вектор скорости багги
  const center: [number, number, number] = [b.pos[0], b.pos[1] + 1.0, b.pos[2]];
  push3D(center, [
    center[0] + b.vel[0] * 0.28,
    center[1] + b.vel[1] * 0.28,
    center[2] + b.vel[2] * 0.28,
  ]);

  // Направление к целевому маяку и вертикальный луч маяка
  const beaconY = sampleHeight(state.beaconX, state.beaconZ, state.seed);
  const beaconBase: [number, number, number] = [state.beaconX, beaconY, state.beaconZ];
  const beaconTop: [number, number, number] = [state.beaconX, beaconY + 28, state.beaconZ];
  push3D(center, [state.beaconX, beaconY + 2.5, state.beaconZ]);
  push3D(beaconBase, beaconTop);

  // Продольный профиль рельефа впереди багги (6 сегментов)
  const fwdX = -sinY;
  const fwdZ = -cosY;
  for (let i = 0; i < 6; i++) {
    const d0 = 4 + i * 7;
    const d1 = d0 + 7;
    const x0 = b.pos[0] + fwdX * d0;
    const z0 = b.pos[2] + fwdZ * d0;
    const x1 = b.pos[0] + fwdX * d1;
    const z1 = b.pos[2] + fwdZ * d1;
    push3D(
      [x0, sampleHeight(x0, z0, state.seed) + 0.2, z0],
      [x1, sampleHeight(x1, z1, state.seed) + 0.2, z1],
    );
  }

  return new Float32Array(segs);
}
