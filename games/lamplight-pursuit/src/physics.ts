/**
 * Физика платформера героя (fixed-timestep 1/60), управление лучом фонаря,
 * коллизии с тайлами без туннелирования, сбор колб масла, сжигание баррикад и маяк.
 */

import type { InputSnapshot } from '@playnewgame/cartridge-core';
import type { GameAudio } from './audio-adapter';
import {
  BARRICADE_BURN_FOCUSED,
  BARRICADE_BURN_RATE,
  BEACON_IGNITE_RATE,
  BEACON_RADIUS,
  CAMERA_LOOKAHEAD_X,
  CAMERA_LOOKAHEAD_Y,
  CAMERA_SMOOTH,
  COYOTE_TIME,
  FLASK_RADIUS,
  GRAVITY,
  HERO_HALF_H,
  HERO_HALF_W,
  JUMP_BUFFER_TIME,
  JUMP_CUT_MULTIPLIER,
  JUMP_SPEED,
  LANTERN_CONE_FOCUSED,
  LANTERN_CONE_NORMAL,
  LANTERN_RANGE_FOCUSED,
  LANTERN_RANGE_NORMAL,
  MAX_FALL_SPEED,
  OIL_DRAIN_FOCUSED,
  OIL_DRAIN_NORMAL,
  OIL_REFILL_FLASK,
  RUN_ACCEL_AIR,
  RUN_ACCEL_GROUND,
  RUN_DRAG_AIR,
  RUN_FRICTION_GROUND,
  RUN_MAX_SPEED,
  VIEW_HEIGHT,
  VIEW_WIDTH,
  WALL_JUMP_LOCK,
  WALL_JUMP_VX,
  WALL_JUMP_VY,
  WALL_SLIDE_SPEED,
  snapFixed,
} from './constants';
import { isSolidActive, type SolidBlock } from './level';
import { findLitBarricade } from './raycast';
import { OUTCOME_PLAYING, OUTCOME_WON } from './render-types';
import type { HeroState, WorldState } from './state';

export function getLanternOrigin(hero: HeroState): { x: number; y: number } {
  return {
    x: Math.fround(hero.x + Math.cos(hero.lanternAngle) * 12),
    y: Math.fround(hero.y - 4 + Math.sin(hero.lanternAngle) * 6),
  };
}

export function getLanternParams(hero: HeroState): { range: number; halfCone: number } {
  const baseRange = hero.lanternFocused ? LANTERN_RANGE_FOCUSED : LANTERN_RANGE_NORMAL;
  const baseCone = hero.lanternFocused ? LANTERN_CONE_FOCUSED : LANTERN_CONE_NORMAL;
  const oilScale = hero.oil <= 0.01 ? 0 : hero.oil < 0.18 ? 0.45 + (hero.oil / 0.18) * 0.55 : 1;
  return {
    range: Math.fround(baseRange * oilScale * (0.9 + hero.flicker * 0.1)),
    halfCone: baseCone,
  };
}

function overlapsBlock(x: number, y: number, hw: number, hh: number, b: SolidBlock): boolean {
  return x + hw > b.x && x - hw < b.x + b.w && y + hh > b.y && y - hh < b.y + b.h;
}

function checkWallTouch(
  x: number,
  y: number,
  dir: number,
  solids: readonly SolidBlock[],
  barricadeIntact: Float32Array,
): boolean {
  const probeX = x + dir * 2;
  for (let i = 0; i < solids.length; i++) {
    const b = solids[i];
    if (!isSolidActive(b, barricadeIntact)) continue;
    if (overlapsBlock(probeX, y, HERO_HALF_W, HERO_HALF_H - 3, b)) {
      return true;
    }
  }
  return false;
}

/**
 * Выполняет шаг физики героя с подшагами для исключения туннелирования.
 */
export function stepHero(
  state: WorldState,
  dt: number,
  input: InputSnapshot,
  audio: GameAudio,
): void {
  const hero = state.hero;
  const solids = state.level.solids;
  const intact = state.barricadeIntact;

  hero.prevX = hero.x;
  hero.prevY = hero.y;

  const moveRight = input.keysDown.has('KeyD') || input.keysDown.has('ArrowRight');
  const moveLeft = input.keysDown.has('KeyA') || input.keysDown.has('ArrowLeft');
  const moveAxis = (moveRight ? 1 : 0) - (moveLeft ? 1 : 0);

  const jumpHeld =
    input.keysDown.has('Space') || input.keysDown.has('KeyW') || input.keysDown.has('ArrowUp');
  const jumpPressed = jumpHeld && !hero.jumpHeldPrev;
  const jumpReleased = !jumpHeld && hero.jumpHeldPrev;
  hero.jumpHeldPrev = jumpHeld;

  // На сенсорном экране тап/драг по канвасу наводит фонарь, а фокус включается кнопкой Focus (ShiftLeft)
  const focusHeld =
    (!input.isTouch && (input.pointerButtons & 1) !== 0) ||
    input.keysDown.has('ShiftLeft') ||
    input.keysDown.has('ShiftRight');
  hero.lanternFocused = focusHeld && hero.oil > 0.02;

  // Таймеры coyote-time, jump-buffer и блокировки после wall-jump
  if (hero.onGround) {
    hero.coyoteTimer = COYOTE_TIME;
  } else {
    hero.coyoteTimer = Math.max(0, Math.fround(hero.coyoteTimer - dt));
  }

  if (jumpPressed) {
    hero.jumpBufferTimer = JUMP_BUFFER_TIME;
  } else {
    hero.jumpBufferTimer = Math.max(0, Math.fround(hero.jumpBufferTimer - dt));
  }

  if (hero.wallJumpLockTimer > 0) {
    hero.wallJumpLockTimer = Math.max(0, Math.fround(hero.wallJumpLockTimer - dt));
  }

  // Горизонтальное ускорение и трение
  if (hero.wallJumpLockTimer <= 0) {
    if (moveAxis !== 0) {
      const accel = hero.onGround ? RUN_ACCEL_GROUND : RUN_ACCEL_AIR;
      hero.vx = Math.fround(hero.vx + moveAxis * accel * dt);
      if (hero.vx > RUN_MAX_SPEED) hero.vx = RUN_MAX_SPEED;
      if (hero.vx < -RUN_MAX_SPEED) hero.vx = -RUN_MAX_SPEED;
      hero.facing = moveAxis;
    } else {
      const decel = hero.onGround ? RUN_FRICTION_GROUND : RUN_DRAG_AIR;
      const stepV = Math.fround(decel * dt);
      if (Math.abs(hero.vx) <= stepV) {
        hero.vx = 0;
      } else {
        hero.vx = Math.fround(hero.vx - Math.sign(hero.vx) * stepV);
      }
    }
  }

  // Прыжок с земли / coyote-time или отскок от стены (wall-jump)
  if (hero.jumpBufferTimer > 0) {
    if (hero.coyoteTimer > 0) {
      hero.vy = Math.fround(-JUMP_SPEED);
      hero.onGround = false;
      hero.coyoteTimer = 0;
      hero.jumpBufferTimer = 0;
      audio.playJump(false);
    } else if (hero.wallSlide !== 0) {
      hero.vx = Math.fround(-hero.wallSlide * WALL_JUMP_VX);
      hero.vy = Math.fround(-WALL_JUMP_VY);
      hero.facing = -hero.wallSlide;
      hero.wallSlide = 0;
      hero.jumpBufferTimer = 0;
      hero.wallJumpLockTimer = WALL_JUMP_LOCK;
      audio.playJump(true);
    }
  }

  // Переменная высота прыжка при раннем отпускании клавиши
  if (jumpReleased && hero.vy < -150) {
    hero.vy = Math.fround(hero.vy * JUMP_CUT_MULTIPLIER);
  }

  // Гравитация и скольжение по стене
  hero.vy = Math.fround(hero.vy + GRAVITY * dt);
  const maxFall = hero.wallSlide !== 0 && hero.vy > 0 ? WALL_SLIDE_SPEED : MAX_FALL_SPEED;
  if (hero.vy > maxFall) {
    hero.vy = Math.fround(maxFall);
  }

  // Раздельное перемещение по X и Y с подшагами против туннелирования
  const wasOnGround = hero.onGround;
  const preLandVy = hero.vy;
  const maxDisp = Math.max(Math.abs(hero.vx * dt), Math.abs(hero.vy * dt));
  const substeps = Math.max(1, Math.ceil(maxDisp / (HERO_HALF_W * 0.8)));
  const subDt = dt / substeps;

  let landed = false;
  for (let s = 0; s < substeps; s++) {
    // Ось X
    hero.x = Math.fround(hero.x + hero.vx * subDt);
    for (let i = 0; i < solids.length; i++) {
      const b = solids[i];
      if (!isSolidActive(b, intact)) continue;
      if (overlapsBlock(hero.x, hero.y, HERO_HALF_W, HERO_HALF_H, b)) {
        if (hero.vx > 0) {
          hero.x = Math.fround(b.x - HERO_HALF_W);
          hero.vx = 0;
        } else if (hero.vx < 0) {
          hero.x = Math.fround(b.x + b.w + HERO_HALF_W);
          hero.vx = 0;
        }
      }
    }

    // Ось Y
    hero.y = Math.fround(hero.y + hero.vy * subDt);
    let stepOnGround = false;
    for (let i = 0; i < solids.length; i++) {
      const b = solids[i];
      if (!isSolidActive(b, intact)) continue;
      if (overlapsBlock(hero.x, hero.y, HERO_HALF_W, HERO_HALF_H, b)) {
        if (hero.vy >= 0) {
          hero.y = Math.fround(b.y - HERO_HALF_H);
          hero.vy = 0;
          stepOnGround = true;
        } else {
          hero.y = Math.fround(b.y + b.h + HERO_HALF_H);
          hero.vy = 0;
        }
      }
    }
    if (stepOnGround) landed = true;
  }

  hero.onGround = landed;
  if (landed && !wasOnGround && preLandVy > 110) {
    audio.playLand(preLandVy);
  }

  // Проверка касания стены для wall-slide / wall-jump
  if (!hero.onGround) {
    const touchRight = checkWallTouch(hero.x, hero.y, 1, solids, intact);
    const touchLeft = checkWallTouch(hero.x, hero.y, -1, solids, intact);
    if (touchRight && (moveAxis >= 0 || hero.vy > 0)) {
      hero.wallSlide = 1;
    } else if (touchLeft && (moveAxis <= 0 || hero.vy > 0)) {
      hero.wallSlide = -1;
    } else {
      hero.wallSlide = 0;
    }
  } else {
    hero.wallSlide = 0;
  }

  // Фаза бега и звук шагов
  if (hero.onGround && Math.abs(hero.vx) > 25) {
    const speedRatio = Math.abs(hero.vx) / RUN_MAX_SPEED;
    hero.runPhase = snapFixed((hero.runPhase + dt * (5.2 + speedRatio * 4.5)) % 1, 0, 1, 10);
    hero.stepSoundAcc = Math.fround(hero.stepSoundAcc + dt * (2.6 + speedRatio * 1.4));
    if (hero.stepSoundAcc >= 1) {
      hero.stepSoundAcc = Math.fround(hero.stepSoundAcc - 1);
      audio.playStep(0.6 + speedRatio * 0.4);
    }
  } else {
    hero.stepSoundAcc = 0;
  }

  // Наведение фонаря за курсором мыши (активируется при первом движении/клике указателя)
  const pxQuant = snapFixed(input.pointerX, 0, 1, 12);
  const pyQuant = snapFixed(input.pointerY, 0, 1, 12);
  if (
    pxQuant !== hero.lastPointerX ||
    pyQuant !== hero.lastPointerY ||
    (input.pointerButtons & 1) !== 0
  ) {
    hero.pointerAimActive = true;
    hero.lastPointerX = pxQuant;
    hero.lastPointerY = pyQuant;
  }

  if (hero.pointerAimActive) {
    const origin = getLanternOrigin(hero);
    const worldPx = state.camera.x + pxQuant * VIEW_WIDTH;
    const worldPy = state.camera.y + pyQuant * VIEW_HEIGHT;
    const rawAngle = Math.atan2(worldPy - origin.y, worldPx - origin.x);
    hero.lanternAngle = snapFixed(rawAngle, -Math.PI, Math.PI, 11);
  }

  // Расход масла и детерминированное мерцание фитиля
  const drain = hero.lanternFocused ? OIL_DRAIN_FOCUSED : OIL_DRAIN_NORMAL;
  hero.oil = snapFixed(Math.max(0, hero.oil - drain * dt), 0, 1, 12);

  const noise = state.rng.next();
  const baseFlicker = hero.oil < 0.16 ? 0.55 + (hero.oil / 0.16) * 0.35 : 0.92;
  const wave = Math.sin(state.tick * 0.27) * 0.04 + (noise - 0.5) * (hero.oil < 0.16 ? 0.34 : 0.08);
  hero.flicker = snapFixed(Math.max(0.15, Math.min(1, baseFlicker + wave)), 0, 1, 8);

  // Сжигание баррикад лучом фонаря
  const origin = getLanternOrigin(hero);
  const lantern = getLanternParams(hero);
  const litBarricade = findLitBarricade(
    solids,
    intact,
    origin.x,
    origin.y,
    hero.lanternAngle,
    lantern.halfCone,
    lantern.range,
    hero.oil,
  );
  if (litBarricade >= 0) {
    const prevIntact = intact[litBarricade];
    const burn = (hero.lanternFocused ? BARRICADE_BURN_FOCUSED : BARRICADE_BURN_RATE) * dt;
    const nextIntact = snapFixed(Math.max(0, prevIntact - burn), 0, 1, 8);
    intact[litBarricade] = nextIntact;
    if (prevIntact > 0.05 && nextIntact <= 0.05) {
      audio.playBarricadeBreak();
    }
  }

  // Сбор колб масла
  const flasks = state.level.flasks;
  for (let i = 0; i < flasks.length; i++) {
    if ((state.flaskMask & (1 << i)) !== 0) continue;
    const f = flasks[i];
    const dx = hero.x - f.x;
    const dy = hero.y - f.y;
    const pickR = FLASK_RADIUS + HERO_HALF_W;
    if (dx * dx + dy * dy <= pickR * pickR) {
      state.flaskMask |= 1 << i;
      hero.oil = snapFixed(Math.min(1, hero.oil + OIL_REFILL_FLASK), 0, 1, 12);
      audio.playPickup();
    }
  }

  // Зажигание сигнального маяка (цель игры)
  if (state.outcome === OUTCOME_PLAYING) {
    const beacon = state.level.beacon;
    const dx = hero.x - beacon.x;
    const dy = hero.y - beacon.y;
    const reach = BEACON_RADIUS + HERO_HALF_H;
    if (dx * dx + dy * dy <= reach * reach && hero.oil > 0.02) {
      state.beaconLit = snapFixed(Math.min(1, state.beaconLit + BEACON_IGNITE_RATE * dt), 0, 1, 8);
      if (state.beaconLit >= 0.99) {
        state.beaconLit = 1;
        state.outcome = OUTCOME_WON;
        audio.playBeaconLit();
      }
    }
  }

  // Квантуем таймеры для точного round-trip
  hero.coyoteTimer = snapFixed(hero.coyoteTimer, 0, COYOTE_TIME, 8);
  hero.jumpBufferTimer = snapFixed(hero.jumpBufferTimer, 0, JUMP_BUFFER_TIME, 8);
  hero.wallJumpLockTimer = snapFixed(hero.wallJumpLockTimer, 0, WALL_JUMP_LOCK, 8);
}

/**
 * Плавно ведёт камеру за героем с упреждением по направлению взгляда/луча.
 */
export function stepCamera(state: WorldState, dt: number): void {
  const cam = state.camera;
  cam.prevX = cam.x;
  cam.prevY = cam.y;

  const hero = state.hero;
  const lookX = Math.cos(hero.lanternAngle) * CAMERA_LOOKAHEAD_X;
  const lookY = Math.sin(hero.lanternAngle) * CAMERA_LOOKAHEAD_Y;

  const targetX = Math.max(
    0,
    Math.min(state.level.width - VIEW_WIDTH, hero.x + lookX - VIEW_WIDTH * 0.5),
  );
  const targetY = Math.max(
    0,
    Math.min(state.level.height - VIEW_HEIGHT, hero.y + lookY - VIEW_HEIGHT * 0.5),
  );

  const blend = Math.min(1, CAMERA_SMOOTH * dt);
  cam.x = Math.fround(cam.x + (targetX - cam.x) * blend);
  cam.y = Math.fround(cam.y + (targetY - cam.y) * blend);
}
