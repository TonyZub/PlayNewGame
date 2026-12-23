import { describe, expect, it } from 'vitest';
import { FIXED_DT, type InputSnapshot } from '@playnewgame/cartridge-core';
import { createGame } from './index';
import { LEVELS, RESOLUTION_HEIGHT, RESOLUTION_WIDTH } from './levels';
import { createInitialState, stepSolarPhysics } from './physics';
import { deserializeSolarState, serializeSolarState } from './serialize';
import type { MeshData, MeshId, SolarRenderFrame, SolarRenderer } from './types';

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

function scriptedInputForTick(tick: number): InputSnapshot {
  const keys = new Set<string>();
  let pointerX = 0.5;
  let pointerY = 0.5;
  let pointerButtons = 0;
  let wheelDelta = 0;

  if (tick === 2) keys.add('Digit5'); // сбросить противовес на правую чашу, чтобы к тику 18 блок падал в воздухе
  if (tick >= 10 && tick < 25) keys.add('KeyD');
  if (tick === 20) keys.add('Digit1'); // отключить левый стопор
  if (tick === 35) keys.add('Digit6'); // сбросить ещё противовес справа
  if (tick === 90) keys.add('Digit2'); // включить правый стопор
  if (tick === 115) keys.add('Digit3'); // противовес слева
  if (tick === 140) wheelDelta = -60;
  if (tick >= 160 && tick < 175) {
    pointerX = 0.45 + (tick - 160) * 0.008;
    pointerY = 0.42;
    pointerButtons = 2; // орбита правой кнопкой
  }
  if (tick === 210) keys.add('Digit1'); // снова включить левый стопор

  return { keysDown: keys, pointerX, pointerY, pointerButtons, wheelDelta };
}

describe('Solar Cantilever deterministic serialization, tutorial, and status overlay', () => {
  it('round-trips serialize -> deserialize -> serialize byte-for-byte for all 3 levels within <= 4 KB', () => {
    for (const level of LEVELS) {
      const state = createInitialState(level.id);
      const bytes1 = serializeSolarState(state);
      expect(bytes1.length).toBeGreaterThan(200);
      expect(bytes1.length).toBeLessThanOrEqual(4096);

      const restored = deserializeSolarState(bytes1);
      const bytes2 = serializeSolarState(restored);
      expect(bytes2).toEqual(bytes1);
    }
  });

  it('produces byte-for-byte identical state over 300 ticks after mid-flight quicksave restore', () => {
    const gameA = createGame();
    gameA.loadDefaultState();

    // Прогоняем 18 тиков, чтобы блок падал в воздухе, а консоль начинала движение
    for (let i = 0; i < 18; i++) {
      gameA.step(FIXED_DT, scriptedInputForTick(i));
    }

    const snapBytes = gameA.serializeState();
    expect(snapBytes.length).toBeLessThanOrEqual(4096);

    const gameB = createGame();
    gameB.deserializeState(snapBytes);
    expect(gameB.serializeState()).toEqual(snapBytes);

    // 300 тиков идентичного ввода -> побайтово идентичное состояние
    for (let i = 0; i < 300; i++) {
      const inp = scriptedInputForTick(18 + i);
      gameA.step(FIXED_DT, inp);
      gameB.step(FIXED_DT, {
        ...inp,
        keysDown: new Set(inp.keysDown),
      });
    }

    const finalA = gameA.serializeState();
    const finalB = gameB.serializeState();
    expect(finalA.length).toBeLessThanOrEqual(4096);
    expect(finalB).toEqual(finalA);
  });

  it('preserves exact tower tilt and brass ball impulse over 900 ticks after quicksave restore', () => {
    const stateA = createInitialState(0);
    const snap = serializeSolarState(stateA);
    const stateB = deserializeSolarState(snap);

    for (let i = 0; i < 900; i++) {
      const inp = i === 15 ? makeInput({ keysDown: new Set(['Digit5', 'Digit6']) }) : makeInput();
      stepSolarPhysics(stateA, FIXED_DT, inp);
      stepSolarPhysics(stateB, FIXED_DT, { ...inp, keysDown: new Set(inp.keysDown) });
    }

    expect(serializeSolarState(stateB)).toEqual(serializeSolarState(stateA));
  });

  it('rejects unsupported state versions cleanly', () => {
    const bad = serializeSolarState(createInitialState(0));
    bad[0] = 99;
    expect(() => deserializeSolarState(bad)).toThrow(/Unsupported Solar Cantilever state version/);
  });

  it('provides concise English tutorial, controlsHint, and accurate getStatusOverlay() on play, loss, win, and restart', () => {
    const game = createGame();
    game.loadDefaultState();

    // Проверка английского туториала (3 коротких пункта) и controlsHint
    expect(game.meta.tutorial).toBeDefined();
    const lines = (game.meta.tutorial ?? '').split('\n').filter((l) => l.trim().length > 0);
    expect(lines.length).toBe(3);
    expect(game.meta.tutorial).toMatch(/prism/i);
    expect(game.meta.tutorial).toMatch(/F9/);
    expect(game.meta.controlsHint).toMatch(/R: Restart/);
    expect(game.meta.controlsHint).toMatch(/F9/);

    // Во время активной игры оверлей статуса равен null
    expect(game.getStatusOverlay?.()).toBeNull();

    // Проигрыш: снимаем левый стопор и перегружаем левую сторону -> шар падает в море
    game.step(FIXED_DT, makeInput({ keysDown: new Set(['Digit1', 'Digit4']) }));
    game.step(FIXED_DT, makeInput());
    game.step(FIXED_DT, makeInput({ keysDown: new Set(['Digit3']) }));
    for (let i = 0; i < 300 && !game.getStatusOverlay?.(); i++) {
      game.step(FIXED_DT, makeInput());
    }
    expect(game.getStatusOverlay?.()).toEqual({
      title: 'Ball Lost at Sea',
      subtitle: 'Balance the counterweights to guide the brass sphere to the prism.',
      actionLabel: 'Restart (R)',
    });

    // Рестарт (loadDefaultState) очищает баннер
    game.loadDefaultState();
    expect(game.getStatusOverlay?.()).toBeNull();

    // Победа: сбрасываем грузы на правые чаши -> шар закатывается в призму
    game.step(FIXED_DT, makeInput({ keysDown: new Set(['Digit5']) }));
    for (let i = 0; i < 8; i++) game.step(FIXED_DT, makeInput());
    game.step(FIXED_DT, makeInput({ keysDown: new Set(['Digit6']) }));
    for (let i = 0; i < 480 && !game.getStatusOverlay?.(); i++) {
      game.step(FIXED_DT, makeInput());
    }
    expect(game.getStatusOverlay?.()).toEqual({
      title: 'Prism Reached!',
      subtitle: 'Cantilever balanced.',
      actionLabel: 'Play Again (R)',
    });

    // Рестарт после победы снова сбрасывает оверлей в null
    game.loadDefaultState();
    expect(game.getStatusOverlay?.()).toBeNull();
  });

  it('fulfills CartridgeGame contract, renders via injected SolarRenderer, and emits valid debug overlay segments', () => {
    let initMeshes: Record<MeshId, MeshData> | null = null;
    let lastFrame: SolarRenderFrame | null = null;

    const mockRenderer: SolarRenderer = {
      init(_canvas, meshes) {
        initMeshes = meshes;
      },
      render(frame) {
        lastFrame = frame;
      },
    };

    const game = createGame({ renderer: mockRenderer });
    expect(game.meta.id).toBe('solar-cantilever');
    expect(game.meta.resolution).toEqual([RESOLUTION_WIDTH, RESOLUTION_HEIGHT]);

    const fakeCanvas = { width: RESOLUTION_WIDTH, height: RESOLUTION_HEIGHT } as HTMLCanvasElement;
    game.init(fakeCanvas, null);
    game.loadDefaultState();
    game.render(0);

    expect(initMeshes).not.toBeNull();
    expect(lastFrame).not.toBeNull();
    if (!lastFrame) return;

    const frame = lastFrame as SolarRenderFrame;
    expect(frame.instances.length).toBeGreaterThanOrEqual(14);
    expect(frame.cantileverRoll).toBeCloseTo(0.098, 3);

    // Проверяем getDebugOverlayGeometry() для эффекта «оживающей фотографии»
    expect(game.getDebugOverlayGeometry).toBeDefined();
    const overlay = game.getDebugOverlayGeometry?.() ?? new Float32Array();
    expect(overlay.length).toBeGreaterThanOrEqual(40);
    expect(overlay.length % 4).toBe(0);
    for (let i = 0; i < overlay.length; i++) {
      expect(Number.isFinite(overlay[i])).toBe(true);
    }
  });
});
