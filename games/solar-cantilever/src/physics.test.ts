import { describe, expect, it } from 'vitest';
import { FIXED_DT, type InputSnapshot } from '@playnewgame/cartridge-core';
import {
  buildCameraMatrices,
  CAMERA_MAX_DISTANCE,
  CAMERA_MIN_DISTANCE,
  projectWorldToScreen,
} from './camera';
import { getLevelConfig, LEVELS } from './levels';
import { cantileverLocalToWorld, createInitialState, stepSolarPhysics } from './physics';
import type { SoundEvent, Vec3Tuple } from './types';

function makeInput(overrides?: Partial<InputSnapshot>): InputSnapshot {
  return {
    keysDown: new Set<string>(),
    pointerX: 0.5,
    pointerY: 0.5,
    pointerButtons: 0,
    wheelDelta: 0,
    ...overrides,
  };
}

describe('Solar Cantilever 3D physics and controls', () => {
  it('starts in a calm, balanced architectural pose with left hydraulic stopper engaged and brass ball at rest', () => {
    const state = createInitialState(0);
    const rollDeg = (state.roll * 180) / Math.PI;
    expect(rollDeg).toBeGreaterThan(3);
    expect(rollDeg).toBeLessThan(8);
    expect(state.stoppers[0].engaged).toBe(true);
    expect(state.stoppers[0].extension).toBe(1);
    expect(state.blocks[0].mode).toBe('seated');
    expect(state.blocks[0].panIndex).toBe(0);
    expect(state.blocks[1].mode).toBe('seated');
    expect(state.blocks[1].panIndex).toBe(3);
    expect(state.blocks.filter((b) => b.mode === 'reserve').length).toBe(3);
    expect(state.ball.onDeck).toBe(true);
    expect(Math.hypot(state.ball.vel[0], state.ball.vel[1], state.ball.vel[2])).toBe(0);

    // 5 секунд бездействия (300 тиков): шар спокойно остаётся на дорожке, не падая в море
    const idle = makeInput();
    for (let i = 0; i < 300; i++) {
      stepSolarPhysics(state, FIXED_DT, idle);
    }
    expect(state.status).toBe('playing');
    expect(state.ball.onDeck).toBe(true);
    expect(state.ball.inWater).toBe(false);
  });

  it('drops a counterweight onto right pan #2 with a trail and imparts a rightward impact impulse', () => {
    const state = createInitialState(0);
    const collected: SoundEvent[] = [];

    // Сбрасываем резервный противовес на правую ближнюю чашу (Digit5 -> pan 2)
    collected.push(
      ...stepSolarPhysics(state, FIXED_DT, makeInput({ keysDown: new Set(['Digit5']) })),
    );
    const fallingBlock = state.blocks.find((b) => b.mode === 'falling');
    expect(fallingBlock).toBeDefined();

    let landedTick = -1;
    for (let i = 1; i < 70; i++) {
      const evs = stepSolarPhysics(state, FIXED_DT, makeInput());
      collected.push(...evs);
      if (landedTick < 0 && fallingBlock && fallingBlock.mode === 'seated') {
        landedTick = i;
      }
    }

    expect(landedTick).toBeGreaterThan(5);
    expect(landedTick).toBeLessThan(55);
    expect(fallingBlock?.panIndex).toBe(2);
    expect(collected.some((e) => e.type === 'impact')).toBe(true);
  });

  it('lets the brass ball drop through the bridge gap into the sea when left stopper is released and left side is weighted', () => {
    const state = createInitialState(0);
    // Отключаем левый стопор (Digit1) и сбрасываем груз на левую чашу (Digit4)
    stepSolarPhysics(state, FIXED_DT, makeInput({ keysDown: new Set(['Digit1', 'Digit4']) }));
    stepSolarPhysics(state, FIXED_DT, makeInput());
    stepSolarPhysics(state, FIXED_DT, makeInput({ keysDown: new Set(['Digit3']) }));

    const idle = makeInput();
    let splashed = false;
    for (let i = 0; i < 300; i++) {
      const evs = stepSolarPhysics(state, FIXED_DT, idle);
      if (evs.some((e) => e.type === 'splash')) splashed = true;
      if (state.status === 'lost') break;
    }

    expect(state.status).toBe('lost');
    expect(state.ball.inWater).toBe(true);
    expect(splashed).toBe(true);
    expect(state.splashes.length).toBeGreaterThan(0);

    // Статус 'lost' не сбрасывается сам по себе — ждёт явного Restart (R)
    for (let i = 0; i < 180; i++) {
      stepSolarPhysics(state, FIXED_DT, idle);
    }
    expect(state.status).toBe('lost');
  });

  it('allows balancing right with counterweights to guide the brass ball cleanly into the prism', () => {
    const state = createInitialState(0);
    const allEvents: SoundEvent[] = [];

    // Сбрасываем противовесы на правые чаши (Digit5 -> pan 2, Digit6 -> pan 3)
    allEvents.push(
      ...stepSolarPhysics(state, FIXED_DT, makeInput({ keysDown: new Set(['Digit5']) })),
    );
    for (let i = 1; i < 8; i++) {
      allEvents.push(...stepSolarPhysics(state, FIXED_DT, makeInput()));
    }
    allEvents.push(
      ...stepSolarPhysics(state, FIXED_DT, makeInput({ keysDown: new Set(['Digit6']) })),
    );

    // Ждём до 8 секунд, пока консоль наклонится вправо и шар докатится до призмы
    for (let i = 0; i < 480; i++) {
      allEvents.push(...stepSolarPhysics(state, FIXED_DT, makeInput()));
      if (state.status === 'won') break;
    }

    expect(state.roll).toBeLessThan(0);
    expect(state.status).toBe('won');
    expect(state.ball.inPrism).toBe(true);
    expect(allEvents.some((e) => e.type === 'prism')).toBe(true);
  });

  it('supports orbital camera drag/zoom and 3D mouse picking on counterweight pans', () => {
    const state = createInitialState(0);
    const az0 = state.camera.azimuth;
    const dist0 = state.camera.distance;

    // Вращение орбитальной камеры правой кнопкой + зум колесом
    stepSolarPhysics(
      state,
      FIXED_DT,
      makeInput({ pointerX: 0.4, pointerY: 0.5, pointerButtons: 2, wheelDelta: -120 }),
    );
    stepSolarPhysics(
      state,
      FIXED_DT,
      makeInput({ pointerX: 0.55, pointerY: 0.45, pointerButtons: 2, wheelDelta: 0 }),
    );
    expect(state.camera.azimuth).not.toBeCloseTo(az0, 3);
    expect(state.camera.distance).toBeLessThan(dist0);
    expect(state.camera.distance).toBeGreaterThanOrEqual(CAMERA_MIN_DISTANCE);
    expect(state.camera.distance).toBeLessThanOrEqual(CAMERA_MAX_DISTANCE);

    // Проецируем пустую правую ближнюю чашу (pan 2) на экран и кликаем ЛКМ прямо по ней
    const level = getLevelConfig(0);
    const pan2World: Vec3Tuple = [0, 0, 0];
    cantileverLocalToWorld(
      pan2World,
      level.pans[2].localPos,
      state.roll,
      state.pitch,
      level.pivotY,
    );
    const cam = buildCameraMatrices(
      state.camera.azimuth,
      state.camera.elevation,
      state.camera.distance,
    );
    const screenPt = projectWorldToScreen(pan2World, cam.viewProj);
    expect(screenPt).not.toBeNull();
    if (!screenPt) return;

    const px = screenPt[0] / 960;
    const py = screenPt[1] / 540;
    const fallingBefore = state.blocks.filter((b) => b.mode === 'falling').length;

    // Отпускаем кнопки на кадре наведения, затем нажимаем ЛКМ по чаше
    stepSolarPhysics(state, FIXED_DT, makeInput({ pointerX: px, pointerY: py, pointerButtons: 0 }));
    stepSolarPhysics(state, FIXED_DT, makeInput({ pointerX: px, pointerY: py, pointerButtons: 1 }));
    const fallingAfter = state.blocks.filter((b) => b.mode === 'falling').length;
    expect(fallingAfter).toBe(fallingBefore + 1);
  });

  it('stays numerically stable and never loses the ball during 300 idle ticks across all 3 levels', () => {
    for (const level of LEVELS) {
      const state = createInitialState(level.id);
      const idle = makeInput();
      for (let i = 0; i < 300; i++) {
        stepSolarPhysics(state, FIXED_DT, idle);
      }
      expect(state.status).toBe('playing');
      expect(state.ball.inWater).toBe(false);
      expect(Number.isFinite(state.roll)).toBe(true);
      expect(Number.isFinite(state.pitch)).toBe(true);
      expect(Number.isFinite(state.ball.pos[0])).toBe(true);
      expect(Number.isFinite(state.ball.pos[1])).toBe(true);
      expect(Number.isFinite(state.ball.pos[2])).toBe(true);
      expect(Math.abs(state.roll)).toBeLessThanOrEqual(level.maxRoll + 1e-4);
      expect(Math.abs(state.pitch)).toBeLessThanOrEqual(level.maxPitch + 1e-4);
    }
  });
});
