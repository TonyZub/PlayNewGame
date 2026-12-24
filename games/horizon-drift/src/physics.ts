/**
 * Детерминированная аркадная 3D-физика багги Horizon Drift (fixed-timestep dt = 1/60):
 * - 4-точечная подвеска по высоте террейна (реалистичный крен pitch/roll на дюнах и в поворотах);
 * - контролируемый дрифт на песке и нитро-ускорение (Space / Shift);
 * - отрыв на трамплинах с подсчётом `airTime` и бонусом очков/нитро за чистое приземление;
 * - кольцевой буфер следов/пыли позади колёс;
 * - плавная камера преследования с динамическим FOV и поиск бесконечных маяков на энергию.
 */

import { mulberry32, type InputSnapshot } from '@playnewgame/cartridge-core';
import { DEFAULT_TERRAIN_SEED, getVisibleLandmarks, sampleHeight } from './terrain';
import {
  BEACON_CAPTURE_RADIUS,
  BEACON_TIME_BONUS,
  f32,
  MAX_TIME_SECONDS,
  MAX_TRAIL_POINTS,
  START_TIME_SECONDS,
  type HorizonSoundEvent,
  type HorizonState,
  type Vec3Tuple,
} from './types';

const GRAVITY = 22.0;
const BASE_ACCEL = 29.0;
const NITRO_ACCEL = 48.0;
const BRAKE_DECEL = 36.0;
const REVERSE_ACCEL = 16.0;
const MAX_SPEED = 29.0;
const NITRO_MAX_SPEED = 45.0;
const MAX_REVERSE_SPEED = 11.5;

const FIRST_BEACON_X = 12;
const FIRST_BEACON_Z = -92;

export const WHEEL_LOCAL_OFFSETS: readonly [
  readonly [number, number, number],
  readonly [number, number, number],
  readonly [number, number, number],
  readonly [number, number, number],
] = [
  [-0.96, 0.44, -1.32], // FL
  [0.96, 0.44, -1.32], // FR
  [-0.98, 0.46, 1.28], // RL
  [0.98, 0.46, 1.28], // RR
];

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

export function wrapAngle(a: number): number {
  const twoPi = Math.PI * 2;
  let r = (a + Math.PI) % twoPi;
  if (r < 0) r += twoPi;
  return r - Math.PI;
}

function copyVec3F32(out: Vec3Tuple, src: readonly [number, number, number]): void {
  out[0] = f32(src[0]);
  out[1] = f32(src[1]);
  out[2] = f32(src[2]);
}

/** Приводит все float-поля к IEEE-754 float32 для строгого побайтового детерминизма. */
export function canonicalizeHorizonState(state: HorizonState): void {
  state.elapsedTime = f32(state.elapsedTime);
  state.timeLeft = f32(state.timeLeft);
  state.airTime = f32(state.airTime);
  state.bestAirTime = f32(state.bestAirTime);
  state.bonusFlash = f32(state.bonusFlash);
  state.beaconX = f32(state.beaconX);
  state.beaconZ = f32(state.beaconZ);

  const b = state.buggy;
  copyVec3F32(b.pos, b.pos);
  copyVec3F32(b.prevPos, b.prevPos);
  copyVec3F32(b.vel, b.vel);
  b.yaw = f32(b.yaw);
  b.prevYaw = f32(b.prevYaw);
  b.yawVel = f32(b.yawVel);
  b.pitch = f32(b.pitch);
  b.prevPitch = f32(b.prevPitch);
  b.roll = f32(b.roll);
  b.prevRoll = f32(b.prevRoll);
  b.steerAngle = f32(b.steerAngle);
  b.wheelSpin = f32(b.wheelSpin);
  b.prevWheelSpin = f32(b.prevWheelSpin);
  for (let i = 0; i < 4; i++) {
    b.wheelCompress[i] = f32(b.wheelCompress[i]);
  }
  b.nitro = f32(b.nitro);
  b.driftIntensity = f32(b.driftIntensity);

  const c = state.camera;
  copyVec3F32(c.eye, c.eye);
  copyVec3F32(c.prevEye, c.prevEye);
  copyVec3F32(c.target, c.target);
  copyVec3F32(c.prevTarget, c.prevTarget);
  c.fovY = f32(c.fovY);
  c.prevFovY = f32(c.prevFovY);

  for (let i = 0; i < state.trail.length; i++) {
    const t = state.trail[i];
    t.x = f32(t.x);
    t.y = f32(t.y);
    t.z = f32(t.z);
    t.yaw = f32(t.yaw);
    t.drift = f32(t.drift);
  }
}

/** Вычисляет 4 мировых высоты террейна под колёсами, среднюю высоту и уклоны pitch/roll. */
function sampleBuggyFootprint(
  x: number,
  z: number,
  yaw: number,
  seed: number,
): {
  groundY: number;
  slopePitch: number;
  slopeRoll: number;
  wheelGroundY: [number, number, number, number];
} {
  const sinY = Math.sin(yaw);
  const cosY = Math.cos(yaw);
  // right = (cosY, -sinY), back(+Z) = (sinY, cosY) -> x' = lx*cosY + lz*sinY, z' = -lx*sinY + lz*cosY
  const wheelGroundY: [number, number, number, number] = [0, 0, 0, 0];
  for (let i = 0; i < 4; i++) {
    const [lx, , lz] = WHEEL_LOCAL_OFFSETS[i];
    const wx = x + lx * cosY + lz * sinY;
    const wz = z - lx * sinY + lz * cosY;
    wheelGroundY[i] = sampleHeight(wx, wz, seed);
  }

  const frontAvg = (wheelGroundY[0] + wheelGroundY[1]) * 0.5;
  const rearAvg = (wheelGroundY[2] + wheelGroundY[3]) * 0.5;
  const leftAvg = (wheelGroundY[0] + wheelGroundY[2]) * 0.5;
  const rightAvg = (wheelGroundY[1] + wheelGroundY[3]) * 0.5;

  const groundY = (frontAvg + rearAvg) * 0.5;
  const slopePitch = Math.atan2(frontAvg - rearAvg, 2.6);
  const slopeRoll = Math.atan2(rightAvg - leftAvg, 1.94);

  return { groundY, slopePitch, slopeRoll, wheelGroundY };
}

/** Создаёт безопасное и эффектное стартовое состояние на гребне дюны перед аркой и первым маяком. */
export function createInitialHorizonState(seed = DEFAULT_TERRAIN_SEED): HorizonState {
  const s = seed >>> 0;
  const startX = 0;
  const startZ = 0;
  const startYaw = 0;
  const foot = sampleBuggyFootprint(startX, startZ, startYaw, s);

  const eye: Vec3Tuple = [startX + 0.65, foot.groundY + 3.45, startZ + 8.6];
  const target: Vec3Tuple = [startX + 1.4, foot.groundY + 1.55, startZ - 14.0];

  const state: HorizonState = {
    seed: s,
    status: 'playing',
    tick: 0,
    rngState: (s ^ 0x9e3779b9) >>> 0,
    elapsedTime: 0,
    timeLeft: START_TIME_SECONDS,
    score: 0,
    beaconsCollected: 0,
    airTime: 0,
    bestAirTime: 0,
    bonusFlash: 0,
    beaconX: FIRST_BEACON_X,
    beaconZ: FIRST_BEACON_Z,
    buggy: {
      pos: [startX, foot.groundY, startZ],
      prevPos: [startX, foot.groundY, startZ],
      vel: [0, 0, 0],
      yaw: startYaw,
      prevYaw: startYaw,
      yawVel: 0,
      pitch: foot.slopePitch,
      prevPitch: foot.slopePitch,
      roll: foot.slopeRoll,
      prevRoll: foot.slopeRoll,
      steerAngle: 0,
      wheelSpin: 0,
      prevWheelSpin: 0,
      wheelCompress: [0, 0, 0, 0],
      nitro: 0.7,
      driftIntensity: 0,
      grounded: true,
      braking: false,
      nitroActive: false,
    },
    camera: {
      eye: [eye[0], eye[1], eye[2]],
      prevEye: [eye[0], eye[1], eye[2]],
      target: [target[0], target[1], target[2]],
      prevTarget: [target[0], target[1], target[2]],
      fovY: 0.74,
      prevFovY: 0.74,
    },
    trail: [],
  };

  canonicalizeHorizonState(state);
  return state;
}

/** Детерминированно выбирает координаты следующего маяка в новом секторе пустыни. */
function spawnNextBeacon(state: HorizonState, rng: ReturnType<typeof mulberry32>): void {
  const dist = Math.min(220, 108 + state.beaconsCollected * 16 + rng.range(-10, 16));
  const turn = rng.range(-1.15, 1.15);
  const heading = state.buggy.yaw + turn;
  const nx = state.buggy.pos[0] - Math.sin(heading) * dist;
  const nz = state.buggy.pos[2] - Math.cos(heading) * dist;
  state.beaconX = f32(nx);
  state.beaconZ = f32(nz);
}

/**
 * Выполняет один фиксированный детерминированный шаг симуляции Horizon Drift (dt = 1/60).
 * Возвращает список звуковых событий для AudioSynth.
 */
export function stepHorizonPhysics(
  state: HorizonState,
  dt: number,
  input: InputSnapshot,
): HorizonSoundEvent[] {
  const sounds: HorizonSoundEvent[] = [];
  const b = state.buggy;
  const c = state.camera;
  const rng = mulberry32(state.rngState);

  // Сохраняем предыдущие позы для интерполяции render(alpha)
  copyVec3F32(b.prevPos, b.pos);
  b.prevYaw = b.yaw;
  b.prevPitch = b.pitch;
  b.prevRoll = b.roll;
  b.prevWheelSpin = b.wheelSpin;
  copyVec3F32(c.prevEye, c.eye);
  copyVec3F32(c.prevTarget, c.target);
  c.prevFovY = c.fovY;

  const isPlaying = state.status === 'playing';

  // Чтение управления (desktop WASD/Arrows/Space/Shift + mobile D-Pad + Action)
  const throttleIn =
    isPlaying && (input.keysDown.has('ArrowUp') || input.keysDown.has('KeyW')) ? 1 : 0;
  const brakeIn =
    isPlaying && (input.keysDown.has('ArrowDown') || input.keysDown.has('KeyS')) ? 1 : 0;
  const steerIn = isPlaying
    ? (input.keysDown.has('ArrowLeft') || input.keysDown.has('KeyA') ? 1 : 0) -
      (input.keysDown.has('ArrowRight') || input.keysDown.has('KeyD') ? 1 : 0)
    : 0;
  const nitroReq =
    isPlaying &&
    (input.keysDown.has('Space') ||
      input.keysDown.has('ShiftLeft') ||
      input.keysDown.has('ShiftRight'));

  // Локальные горизонтальные оси багги до поворота (для расчёта текущей скорости вперёд)
  const prevFwdX = -Math.sin(b.yaw);
  const prevFwdZ = -Math.cos(b.yaw);
  const prevSpeedFwd = b.vel[0] * prevFwdX + b.vel[2] * prevFwdZ;

  // Плавный угол поворота передних колёс
  const targetSteer = steerIn * 0.44;
  b.steerAngle += (targetSteer - b.steerAngle) * Math.min(1, dt * 11);

  // Активация нитро (расход топлива, звуковой импульс при включении)
  const wasNitro = b.nitroActive;
  const nitroOn = nitroReq && b.nitro > 0.02 && brakeIn === 0;
  b.nitroActive = nitroOn;
  if (nitroOn && !wasNitro) {
    sounds.push({ type: 'nitro', intensity: 0.85 });
  }
  if (nitroOn) {
    b.nitro = Math.max(0, b.nitro - 0.34 * dt);
  } else if (isPlaying) {
    // Медленная регенерация солнечной батареи нитро
    b.nitro = Math.min(1, b.nitro + 0.035 * dt);
  }

  // Вычисляем локальный след 4 колёс до интеграции (для уклона и контакта)
  const footBefore = sampleBuggyFootprint(b.pos[0], b.pos[2], b.yaw, state.seed);
  let accelInput = 0;

  // Обновляем курс багги до разложения скорости -> естественный физический угол заноса (slip angle)!
  if (b.grounded) {
    const speedMag = Math.abs(prevSpeedFwd);
    const steerFactor = clamp(speedMag / 6.5, 0, 1) * (1 - clamp((speedMag - 26) / 60, 0, 0.28));
    const dirSign = prevSpeedFwd >= -0.2 ? 1 : -1;
    const driftBoost = nitroOn && Math.abs(steerIn) > 0 ? 1.22 : 1.0;
    const targetYawVel = steerIn * 2.15 * steerFactor * dirSign * driftBoost;
    b.yawVel += (targetYawVel - b.yawVel) * Math.min(1, dt * 10);
    b.yaw = wrapAngle(b.yaw + b.yawVel * dt);
  } else {
    b.yawVel += (steerIn * 0.65 - b.yawVel) * Math.min(1, dt * 3);
    b.yaw = wrapAngle(b.yaw + b.yawVel * dt);
  }

  // Разложение мировой скорости по новому курсу -> реальная поперечная скорость скольжения vLat
  const nFwdX = -Math.sin(b.yaw);
  const nFwdZ = -Math.cos(b.yaw);
  const nRightX = Math.cos(b.yaw);
  const nRightZ = -Math.sin(b.yaw);
  let vFwd = b.vel[0] * nFwdX + b.vel[2] * nFwdZ;
  let vLat = b.vel[0] * nRightX + b.vel[2] * nRightZ;

  if (b.grounded) {
    const effectiveThrottle = nitroOn ? 1 : throttleIn;
    b.braking = brakeIn > 0 && vFwd > 0.8;

    if (effectiveThrottle > 0) {
      const topSpd = nitroOn ? NITRO_MAX_SPEED : MAX_SPEED;
      const accel = nitroOn ? NITRO_ACCEL : BASE_ACCEL;
      if (vFwd < topSpd) {
        vFwd = Math.min(topSpd, vFwd + accel * dt);
      }
      accelInput = nitroOn ? 1.4 : 1.0;
    } else if (brakeIn > 0) {
      if (vFwd > 0.6) {
        vFwd = Math.max(0, vFwd - BRAKE_DECEL * dt);
        accelInput = -1.2;
      } else {
        vFwd = Math.max(-MAX_REVERSE_SPEED, vFwd - REVERSE_ACCEL * dt);
        accelInput = -0.6;
      }
    } else {
      // Плавное сопротивление качения песка
      const coast = Math.exp(-1.25 * dt);
      vFwd *= coast;
      if (Math.abs(vFwd) < 0.05) vFwd = 0;
    }

    // Влияние уклона дюн на скорость (разгон на спусках, усилие на подъёмах)
    if (Math.abs(vFwd) > 0.25 || effectiveThrottle > 0 || brakeIn > 0) {
      vFwd -= GRAVITY * Math.sin(footBefore.slopePitch) * 0.42 * dt;
    }

    // Контролируемый дрифт на песке: при нитро или резком повороте снижаем боковое сцепление
    const speedMag = Math.abs(vFwd);
    const sharpTurn = Math.abs(steerIn) > 0 && speedMag > 11;
    const drifting = sharpTurn && (nitroOn || speedMag > 18 || Math.abs(vLat) > 2.5);
    const latGrip = drifting ? 4.4 : 11.5;
    vLat *= Math.exp(-latGrip * dt);

    const driftMeasure = clamp((Math.abs(vLat) - 1.4) / 7.5, 0, 1);
    b.driftIntensity += (driftMeasure - b.driftIntensity) * Math.min(1, dt * 10);

    // Бонус нитро и очков за красивый контролируемый дрифт
    if (b.driftIntensity > 0.22 && isPlaying) {
      b.nitro = Math.min(1, b.nitro + b.driftIntensity * 0.14 * dt);
      if (state.tick % 12 === 0) {
        state.score += Math.round(b.driftIntensity * 14);
        sounds.push({ type: 'driftTick', intensity: b.driftIntensity * 0.5 });
      }
    }
  } else {
    // В полёте — мягкая коррекция курса в воздухе и снижение бокового сопротивления
    b.braking = false;
    b.driftIntensity *= Math.exp(-5 * dt);
    if (nitroOn && vFwd < NITRO_MAX_SPEED) {
      vFwd += NITRO_ACCEL * 0.35 * dt;
    }
  }

  // Пересчитываем мировую горизонтальную скорость
  b.vel[0] = nFwdX * vFwd + nRightX * vLat;
  b.vel[2] = nFwdZ * vFwd + nRightZ * vLat;

  // Вертикальная физика, 4-точечная подвеска и трамплины
  b.vel[1] -= GRAVITY * dt;
  b.pos[0] += b.vel[0] * dt;
  b.pos[1] += b.vel[1] * dt;
  b.pos[2] += b.vel[2] * dt;

  // Мягкое скользящее столкновение с процедурными скалами-монолитами (никогда не застреваем)
  const nearbyLandmarks = getVisibleLandmarks(
    b.pos[0],
    b.pos[2],
    22,
    state.seed,
    state.beaconX,
    state.beaconZ,
  );
  for (let i = 0; i < nearbyLandmarks.length; i++) {
    const lm = nearbyLandmarks[i];
    if (lm.solidRadius <= 0) continue;
    const dx = b.pos[0] - lm.x;
    const dz = b.pos[2] - lm.z;
    const minDist = lm.solidRadius + 1.35;
    const distSq = dx * dx + dz * dz;
    if (distSq < minDist * minDist && distSq > 1e-6) {
      const dist = Math.sqrt(distSq);
      const nx = dx / dist;
      const nz = dz / dist;
      b.pos[0] = lm.x + nx * minDist;
      b.pos[2] = lm.z + nz * minDist;
      const vn = b.vel[0] * nx + b.vel[2] * nz;
      if (vn < 0) {
        const bounce = -1.35 * vn;
        b.vel[0] = (b.vel[0] + nx * bounce) * 0.78;
        b.vel[2] = (b.vel[2] + nz * bounce) * 0.78;
        if (Math.abs(vn) > 3.0) {
          sounds.push({ type: 'bump', intensity: clamp(Math.abs(vn) / 22, 0.2, 0.9) });
        }
      }
    }
  }

  const foot = sampleBuggyFootprint(b.pos[0], b.pos[2], b.yaw, state.seed);
  const expectedGroundVy = vFwd * Math.sin(foot.slopePitch);
  const wasGrounded = b.grounded;

  if (
    b.pos[1] <= foot.groundY + (wasGrounded ? 0.16 : 0.04) &&
    b.vel[1] <= expectedGroundVy + 2.4
  ) {
    // Контакт с рельефом
    if (!wasGrounded) {
      const impact = Math.max(0, expectedGroundVy - b.vel[1]);
      if (impact > 2.2) {
        sounds.push({ type: 'land', intensity: clamp(impact / 16, 0.22, 1.0) });
      }
      // Бонус за прыжок на трамплине при чистом приземлении (>= 0.35 с в воздухе)
      if (state.airTime >= 0.35 && isPlaying) {
        const airScore = Math.round(state.airTime * 160);
        const airNitro = Math.min(0.45, state.airTime * 0.28);
        state.score += airScore;
        b.nitro = Math.min(1, b.nitro + airNitro);
        state.bestAirTime = Math.max(state.bestAirTime, state.airTime);
        state.bonusFlash = 1.0;
        sounds.push({ type: 'airBonus', intensity: clamp(state.airTime / 1.5, 0.4, 1.0) });
      }
      // Просадка 4 стоек подвески при приземлении
      const squash = clamp(impact * 0.022, 0, 0.24);
      for (let i = 0; i < 4; i++) b.wheelCompress[i] = Math.min(0.28, b.wheelCompress[i] + squash);
    }

    b.grounded = true;
    state.airTime = 0;
    b.pos[1] = foot.groundY;
    // Сохраняем вертикальную скорость подъёма по склону -> естественный отрыв на гребне трамплина!
    b.vel[1] = Math.max(b.vel[1], expectedGroundVy);

    // Динамический крен кузова от рельефа + ускорения/торможения + центробежной силы в повороте
    const targetPitch = clamp(foot.slopePitch + accelInput * 0.065, -0.55, 0.55);
    const targetRoll = clamp(
      foot.slopeRoll - b.yawVel * clamp(vFwd / 28, -1, 1) * 0.09,
      -0.45,
      0.45,
    );
    b.pitch += (targetPitch - b.pitch) * Math.min(1, dt * 11);
    b.roll += (targetRoll - b.roll) * Math.min(1, dt * 11);

    // Независимый ход 4 колёс подвески относительно плоскости кузова
    for (let i = 0; i < 4; i++) {
      const rel = clamp((foot.wheelGroundY[i] - foot.groundY) * 0.55, -0.2, 0.24);
      b.wheelCompress[i] += (rel - b.wheelCompress[i]) * Math.min(1, dt * 16);
    }
  } else {
    // Полёт в воздухе!
    b.grounded = false;
    state.airTime += dt;
    const flightPitch = clamp(
      Math.atan2(b.vel[1], Math.max(8, Math.abs(vFwd))) * 0.65,
      -0.45,
      0.45,
    );
    b.pitch += (flightPitch - b.pitch) * Math.min(1, dt * 3.5);
    b.roll *= Math.exp(-3.0 * dt);
    for (let i = 0; i < 4; i++) {
      b.wheelCompress[i] += (-0.22 - b.wheelCompress[i]) * Math.min(1, dt * 10);
    }
  }

  // Вращение колёс пропорционально пройденному пути
  b.wheelSpin = wrapAngle(b.wheelSpin - (vFwd / 0.44) * dt);

  // Кольцевой буфер следов/пыли позади багги (пишем каждые 2 тика при движении)
  const horizSpeed = Math.hypot(b.vel[0], b.vel[2]);
  if ((state.tick & 1) === 0 && horizSpeed > 2.2 && (b.grounded || b.nitroActive)) {
    if (state.trail.length >= MAX_TRAIL_POINTS) {
      state.trail.shift();
    }
    state.trail.push({
      x: f32(b.pos[0] - nFwdX * 1.45),
      y: f32(b.pos[1] + 0.12),
      z: f32(b.pos[2] - nFwdZ * 1.45),
      yaw: f32(b.yaw),
      drift: f32(b.driftIntensity),
      nitro: b.nitroActive,
    });
  }

  // Проверка захвата целевого энергетического маяка
  if (isPlaying) {
    const bDist = Math.hypot(b.pos[0] - state.beaconX, b.pos[2] - state.beaconZ);
    if (bDist <= BEACON_CAPTURE_RADIUS) {
      state.beaconsCollected += 1;
      state.timeLeft = Math.min(MAX_TIME_SECONDS, state.timeLeft + BEACON_TIME_BONUS);
      b.nitro = Math.min(1, b.nitro + 0.45);
      state.score += 500 + Math.round(state.timeLeft * 10) + state.beaconsCollected * 100;
      state.bonusFlash = 1.0;
      sounds.push({ type: 'beacon', intensity: 1.0, pitch: 1 + state.beaconsCollected * 0.04 });
      spawnNextBeacon(state, rng);
    }

    // Расход энергии/времени
    state.timeLeft = Math.max(0, state.timeLeft - dt);
    if (state.timeLeft <= 0) {
      state.status = 'gameover';
      b.nitroActive = false;
      b.braking = true;
    }
  }

  // Плавная 3D-камера преследования (отстаёт по курсу в дрифте, отдаляется и расширяет FOV при нитро)
  const camBackDist = 8.4 + clamp(horizSpeed / 40, 0, 1) * 1.7 + (b.nitroActive ? 1.45 : 0);
  const camHeight = 3.25 + clamp(horizSpeed / 45, 0, 1) * 0.45;
  const desiredEyeX = b.pos[0] - nFwdX * camBackDist + nRightX * (b.yawVel * 0.45);
  const desiredEyeZ = b.pos[2] - nFwdZ * camBackDist + nRightZ * (b.yawVel * 0.45);
  const eyeGround = sampleHeight(desiredEyeX, desiredEyeZ, state.seed);
  const desiredEyeY = Math.max(b.pos[1] + camHeight, eyeGround + 1.85);

  const desiredTargetX = b.pos[0] + nFwdX * 11.5;
  const desiredTargetY = b.pos[1] + 1.65;
  const desiredTargetZ = b.pos[2] + nFwdZ * 11.5;

  const camFollow = Math.min(1, dt * 6.5);
  c.eye[0] += (desiredEyeX - c.eye[0]) * camFollow;
  c.eye[1] += (desiredEyeY - c.eye[1]) * Math.min(1, dt * 5.2);
  c.eye[2] += (desiredEyeZ - c.eye[2]) * camFollow;

  const tgtFollow = Math.min(1, dt * 9.0);
  c.target[0] += (desiredTargetX - c.target[0]) * tgtFollow;
  c.target[1] += (desiredTargetY - c.target[1]) * tgtFollow;
  c.target[2] += (desiredTargetZ - c.target[2]) * tgtFollow;

  const targetFov = 0.74 + clamp(horizSpeed / 45, 0, 1) * 0.08 + (b.nitroActive ? 0.11 : 0);
  c.fovY += (targetFov - c.fovY) * Math.min(1, dt * 5.0);

  // Общие таймеры и вспышка бонуса
  state.bonusFlash = Math.max(0, state.bonusFlash - dt * 1.8);
  state.elapsedTime += dt;
  state.tick = (state.tick + 1) >>> 0;
  state.rngState = rng.state;

  canonicalizeHorizonState(state);
  return sounds;
}
