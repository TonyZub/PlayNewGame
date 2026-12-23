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

  if (tick >= 10 && tick < 25) keys.add('KeyD');
  if (tick === 20) keys.add('Digit1'); // включить левый стопор
  if (tick === 35) keys.add('Digit5'); // сбросить противовес на правую чашу
  if (tick === 90) keys.add('Digit2'); // включить правый стопор
  if (tick === 115) keys.add('Digit6'); // ещё один противовес справа
  if (tick === 140) wheelDelta = -60;
  if (tick >= 160 && tick < 175) {
    pointerX = 0.45 + (tick - 160) * 0.008;
    pointerY = 0.42;
    pointerButtons = 2; // орбита правой кнопкой
  }
  if (tick === 210) keys.add('Digit1'); // отключить левый стопор

  return { keysDown: keys, pointerX, pointerY, pointerButtons, wheelDelta };
}

describe('Solar Cantilever deterministic serialization and CartridgeGame contract', () => {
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

    // Прогоняем 18 тиков, чтобы шар катился, консоль кренилась, а блок падал в воздухе
    for (let i = 0; i < 18; i++) {
      gameA.step(FIXED_DT, scriptedInputForTick(i));
    }

    const snapBytes = gameA.serializeState();
    expect(snapBytes.length).toBeLessThanOrEqual(4096);

    const gameB = createGame();
    gameB.deserializeState(snapBytes);
    expect(gameB.serializeState()).toEqual(snapBytes);

    // 300 тиков идентичного ввода -> побайтово идентичное состояние на каждом контрольном срезе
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

  it('preserves exact tower tilt and brass ball impulse over 900 ticks from the 25-degree start frame', () => {
    const stateA = createInitialState(0);
    const snap = serializeSolarState(stateA);
    const stateB = deserializeSolarState(snap);

    for (let i = 0; i < 900; i++) {
      const inp = i === 15 ? makeInput({ keysDown: new Set(['Digit1', 'Digit5']) }) : makeInput();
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
    expect(frame.trails.length).toBeGreaterThanOrEqual(4);
    expect(frame.cantileverRoll).toBeCloseTo(0.436332, 4);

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
