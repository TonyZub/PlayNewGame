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
  it('starts in the showcase poster pose (~25 deg left tilt, falling right block with trail, rolling brass ball)', () => {
    const state = createInitialState(0);
    const rollDeg = (state.roll * 180) / Math.PI;
    expect(rollDeg).toBeCloseTo(25, 0);
    expect(state.blocks[0].mode).toBe('seated');
    expect(state.blocks[0].panIndex).toBe(0);
    expect(state.blocks[1].mode).toBe('falling');
    expect(state.blocks[1].pos[0]).toBeGreaterThan(2.5);
    expect(state.blocks[1].pos[1]).toBeGreaterThan(7.0);
    expect(state.blocks[1].vel[1]).toBeLessThan(-2.0);
    expect(state.blocks[1].trail.length).toBeGreaterThanOrEqual(4);
    expect(state.ball.onDeck).toBe(true);
    expect(state.ball.vel[0]).toBeLessThan(-1.0);
  });

  it('lands the showcase falling counterweight onto right pan #2 and imparts a rightward impulse', () => {
    const state = createInitialState(0);
    const input = makeInput();
    const collected: SoundEvent[] = [];
    let landedTick = -1;

    for (let i = 0; i < 60; i++) {
      const evs = stepSolarPhysics(state, FIXED_DT, input);
      collected.push(...evs);
      if (landedTick < 0 && state.blocks[1].mode === 'seated') {
        landedTick = i;
      }
    }

    expect(landedTick).toBeGreaterThan(5);
    expect(landedTick).toBeLessThan(45);
    expect(state.blocks[1].panIndex).toBe(2);
    expect(collected.some((e) => e.type === 'impact')).toBe(true);
  });

  it('lets the brass ball drop through the bridge gap into the sea when left tilt is uncorrected', () => {
    const state = createInitialState(0);
    // Сбрасываем дополнительный груз на левую чашу 1, чтобы гарантированно перевесить влево
    const dropLeft = makeInput({ keysDown: new Set(['Digit4']) });
    stepSolarPhysics(state, FIXED_DT, dropLeft);

    const idle = makeInput();
    let splashed = false;
    for (let i = 0; i < 240; i++) {
      const evs = stepSolarPhysics(state, FIXED_DT, idle);
      if (evs.some((e) => e.type === 'splash')) splashed = true;
      if (state.status === 'lost') break;
    }

    expect(state.status).toBe('lost');
    expect(state.ball.inWater).toBe(true);
    expect(splashed).toBe(true);
    expect(state.splashes.length).toBeGreaterThan(0);
  });

  it('allows balancing right with hydraulic stopper and counterweights to guide the brass ball into the prism', () => {
    const state = createInitialState(0);
    const allEvents: SoundEvent[] = [];

    // Тик 0: включаем левый гидравлический стопор и сбрасываем противовес на правую ближнюю чашу (Digit5)
    allEvents.push(
      ...stepSolarPhysics(state, FIXED_DT, makeInput({ keysDown: new Set(['Digit1', 'Digit5']) })),
    );
    expect(state.stoppers[0].engaged).toBe(true);
    expect(allEvents.some((e) => e.type === 'hydraulic')).toBe(true);

    // Тик 5: добавляем противовес на правую дальнюю чашу (Digit6), чтобы выровнять pitch и наклонить башню вправо
    for (let i = 1; i < 5; i++) {
      allEvents.push(...stepSolarPhysics(state, FIXED_DT, makeInput()));
    }
    allEvents.push(
      ...stepSolarPhysics(state, FIXED_DT, makeInput({ keysDown: new Set(['Digit6']) })),
    );

    // Тик 12: добавляем ещё один груз на правую чашу 2 для уверенного крена к призме
    for (let i = 6; i < 12; i++) {
      allEvents.push(...stepSolarPhysics(state, FIXED_DT, makeInput()));
    }
    allEvents.push(
      ...stepSolarPhysics(state, FIXED_DT, makeInput({ keysDown: new Set(['Digit5']) })),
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

    // Проецируем правую дальнюю чашу (pan 3) на экран и кликаем ЛКМ прямо по ней
    const level = getLevelConfig(0);
    const pan3World: Vec3Tuple = [0, 0, 0];
    cantileverLocalToWorld(
      pan3World,
      level.pans[3].localPos,
      state.roll,
      state.pitch,
      level.pivotY,
    );
    const cam = buildCameraMatrices(
      state.camera.azimuth,
      state.camera.elevation,
      state.camera.distance,
    );
    const screenPt = projectWorldToScreen(pan3World, cam.viewProj);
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

  it('stays numerically stable (zero NaN/Infinity) over 300 ticks across all 3 levels', () => {
    for (const level of LEVELS) {
      const state = createInitialState(level.id);
      const idle = makeInput();
      for (let i = 0; i < 300; i++) {
        stepSolarPhysics(state, FIXED_DT, idle);
      }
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
