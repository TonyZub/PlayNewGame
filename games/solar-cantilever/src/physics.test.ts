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

describe('Solar Cantilever 3D physics and controls (5 levels)', () => {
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

    // Статус 'lost' не сбрасывается сам по себе — ждёт явного Retry (R)
    for (let i = 0; i < 180; i++) {
      stepSolarPhysics(state, FIXED_DT, idle);
    }
    expect(state.status).toBe('lost');
  });

  it('solves Level 1 (Solar Arch), Level 2 (Gap Vault), Level 3 (Asymmetric Crane), Level 4 (Twin Lock), and Level 5 (High Spire)', () => {
    const solveLevel = (
      levelIdx: number,
      schedule: ReadonlyArray<{ tick: number; keys: string[] }>,
      maxTicks = 540,
    ): ReturnType<typeof createInitialState> => {
      const state = createInitialState(levelIdx);
      const map = new Map<number, string[]>();
      for (const s of schedule) map.set(s.tick, s.keys);
      for (let t = 0; t < maxTicks; t++) {
        const keys = map.get(t);
        stepSolarPhysics(
          state,
          FIXED_DT,
          keys ? makeInput({ keysDown: new Set(keys) }) : makeInput(),
        );
        if (state.status === 'won') break;
      }
      return state;
    };

    // Level 1 (Solar Arch): сбрасываем грузы на правые чаши -> шар катится в призму
    const l0 = solveLevel(0, [
      { tick: 0, keys: ['Digit5'] },
      { tick: 8, keys: ['Digit6'] },
    ]);
    expect(l0.status, 'Level 1 (Solar Arch) should be solvable').toBe('won');

    // Level 2 (Gap Vault): сбрасываем тяжёлые грузы справа для сильного разгона и перелёта через разрыв
    const l1 = solveLevel(1, [
      { tick: 0, keys: ['Digit5'] },
      { tick: 4, keys: ['Digit6'] },
      { tick: 8, keys: ['Digit5'] },
    ]);
    expect(l1.status, 'Level 2 (Gap Vault) should be solvable').toBe('won');

    // Level 3 (Asymmetric Crane): перевешиваем короткое правое плечо двумя тяжёлыми и лёгким блоками
    const l2 = solveLevel(2, [
      { tick: 0, keys: ['Digit5'] },
      { tick: 4, keys: ['Digit6'] },
      { tick: 10, keys: ['Digit5'] },
    ]);
    expect(l2.status, 'Level 3 (Asymmetric Crane) should be solvable').toBe('won');

    // Level 4 (Twin Lock): снимаем правый стопор (Digit2) и перевешиваем правую дальнюю чашу (Digit6), чтобы обойти передний вырез
    const l3 = solveLevel(3, [
      { tick: 0, keys: ['Digit2', 'Digit6'] },
      { tick: 6, keys: ['Digit6'] },
      { tick: 14, keys: ['Digit5'] },
    ]);
    expect(l3.status, 'Level 4 (Twin Lock) should be solvable').toBe('won');

    // Level 5 (High Spire): 2D-баланс pitch + roll — уводим шар по дальней дорожке мимо бокового выреза в призму
    const l4 = solveLevel(4, [
      { tick: 0, keys: ['Digit6'] },
      { tick: 6, keys: ['Digit6'] },
      { tick: 14, keys: ['Digit5'] },
    ]);
    expect(l4.status, 'Level 5 (High Spire) should be solvable').toBe('won');
  });

  it('supports orbital camera drag/zoom and 3D mouse picking on counterweight pans', () => {
    const state = createInitialState(0);
    const az0 = state.camera.azimuth;
    const dist0 = state.camera.distance;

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

    stepSolarPhysics(state, FIXED_DT, makeInput({ pointerX: px, pointerY: py, pointerButtons: 0 }));
    stepSolarPhysics(state, FIXED_DT, makeInput({ pointerX: px, pointerY: py, pointerButtons: 1 }));
    const fallingAfter = state.blocks.filter((b) => b.mode === 'falling').length;
    expect(fallingAfter).toBe(fallingBefore + 1);
  });

  it('handles touch orbit profile keys (KeyQ/KeyE/Space/KeyC) and touch drag/tap without first-frame jump', () => {
    const state = createInitialState(0);
    const level = getLevelConfig(0);
    const az0 = state.camera.azimuth;
    const el0 = state.camera.elevation;

    // 1. Первое касание пустого неба (без предшествующего hover) не должно скачком поворачивать камеру
    stepSolarPhysics(
      state,
      FIXED_DT,
      makeInput({ pointerX: 0.12, pointerY: 0.14, pointerButtons: 1, isTouch: true }),
    );
    expect(state.camera.azimuth).toBeCloseTo(az0, 5);
    expect(state.camera.elevation).toBeCloseTo(el0, 5);

    // 2. Перетаскивание пальцем по небу плавно вращает орбитальную камеру
    stepSolarPhysics(
      state,
      FIXED_DT,
      makeInput({ pointerX: 0.28, pointerY: 0.22, pointerButtons: 1, isTouch: true }),
    );
    expect(state.camera.azimuth).not.toBeCloseTo(az0, 3);
    expect(state.camera.elevation).not.toBeCloseTo(el0, 3);
    // Отпускаем палец
    stepSolarPhysics(
      state,
      FIXED_DT,
      makeInput({ pointerX: 0.28, pointerY: 0.22, pointerButtons: 0, isTouch: true }),
    );

    // 3. Кнопка Reset Cam (KeyC) возвращает камеру в стартовое положение уровня
    stepSolarPhysics(state, FIXED_DT, makeInput({ keysDown: new Set(['KeyC']), isTouch: true }));
    expect(state.camera.azimuth).toBeCloseTo(level.initialCamera.azimuth, 5);
    expect(state.camera.elevation).toBeCloseTo(level.initialCamera.elevation, 5);
    expect(state.camera.distance).toBeCloseTo(level.initialCamera.distance, 5);

    // 4. Кнопки L Stop (KeyQ) и R Stop (KeyE) переключают оба гидравлических стопора
    const leftBefore = state.stoppers[0].engaged;
    const rightBefore = state.stoppers[1].engaged;
    stepSolarPhysics(
      state,
      FIXED_DT,
      makeInput({ keysDown: new Set(['KeyQ', 'KeyE']), isTouch: true }),
    );
    expect(state.stoppers[0].engaged).toBe(!leftBefore);
    expect(state.stoppers[1].engaged).toBe(!rightBefore);

    // 5. Кнопка Drop (Space) сбрасывает противовес
    const fallingBeforeDrop = state.blocks.filter((b) => b.mode === 'falling').length;
    stepSolarPhysics(state, FIXED_DT, makeInput({ keysDown: new Set(['Space']), isTouch: true }));
    expect(state.blocks.filter((b) => b.mode === 'falling').length).toBe(fallingBeforeDrop + 1);

    // 6. Прямой тап пальцем по блоку на причале (без hover) берёт его в drag, а отпускание сбрасывает
    const reserveBlock = state.blocks.find((b) => b.mode === 'reserve');
    expect(reserveBlock).toBeDefined();
    if (!reserveBlock) return;
    const cam = buildCameraMatrices(
      state.camera.azimuth,
      state.camera.elevation,
      state.camera.distance,
    );
    const pt = projectWorldToScreen(reserveBlock.pos, cam.viewProj);
    expect(pt).not.toBeNull();
    if (!pt) return;

    stepSolarPhysics(
      state,
      FIXED_DT,
      makeInput({ pointerX: pt[0] / 960, pointerY: pt[1] / 540, pointerButtons: 1, isTouch: true }),
    );
    expect(state.interaction.dragBlockIdx).toBeGreaterThanOrEqual(0);
    // Плавно перетаскиваем пальцем к правой чаше 2 (10 тиков ~ 167 мс) и отпускаем -> falling
    const pan2W: Vec3Tuple = [0, 0, 0];
    cantileverLocalToWorld(pan2W, level.pans[2].localPos, state.roll, state.pitch, level.pivotY);
    const pan2Pt = projectWorldToScreen([pan2W[0], pan2W[1] + 2.4, pan2W[2]], cam.viewProj);
    expect(pan2Pt).not.toBeNull();
    if (!pan2Pt) return;
    const tx = pan2Pt[0] / 960;
    const ty = pan2Pt[1] / 540;
    for (let i = 0; i < 10; i++) {
      stepSolarPhysics(
        state,
        FIXED_DT,
        makeInput({ pointerX: tx, pointerY: ty, pointerButtons: 1, isTouch: true }),
      );
    }
    stepSolarPhysics(
      state,
      FIXED_DT,
      makeInput({ pointerX: tx, pointerY: ty, pointerButtons: 0, isTouch: true }),
    );
    expect(state.interaction.dragBlockIdx).toBe(-1);
    expect(reserveBlock.mode).toBe('falling');
  });

  it('stays numerically stable and never loses the ball during 300 idle ticks across all 5 levels', () => {
    expect(LEVELS.length).toBe(5);
    for (const level of LEVELS) {
      const state = createInitialState(level.id);
      const idle = makeInput();
      for (let i = 0; i < 300; i++) {
        stepSolarPhysics(state, FIXED_DT, idle);
      }
      expect(state.status, `${level.name} must stay playing for 300 idle ticks`).toBe('playing');
      expect(state.ball.inWater, `${level.name} ball must stay out of water`).toBe(false);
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
