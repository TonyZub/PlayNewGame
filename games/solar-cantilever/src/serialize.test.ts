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

  if (tick === 2) keys.add('Digit5');
  if (tick >= 10 && tick < 25) keys.add('KeyD');
  if (tick === 20) keys.add('Digit1');
  if (tick === 35) keys.add('Digit6');
  if (tick === 90) keys.add('Digit2');
  if (tick === 115) keys.add('Digit3');
  if (tick === 140) wheelDelta = -60;
  if (tick >= 160 && tick < 175) {
    pointerX = 0.45 + (tick - 160) * 0.008;
    pointerY = 0.42;
    pointerButtons = 2;
  }
  if (tick === 210) keys.add('Digit1');

  return { keysDown: keys, pointerX, pointerY, pointerButtons, wheelDelta };
}

describe('Solar Cantilever deterministic serialization, 5-level progression, and CartridgeGame actions', () => {
  it('round-trips serialize -> deserialize -> serialize byte-for-byte for all 5 levels within <= 4 KB', () => {
    expect(LEVELS.length).toBe(5);
    for (const level of LEVELS) {
      const state = createInitialState(level.id);
      const bytes1 = serializeSolarState(state);
      expect(bytes1.length).toBeGreaterThan(200);
      expect(bytes1.length).toBeLessThanOrEqual(4096);

      const restored = deserializeSolarState(bytes1);
      expect(restored.levelIndex).toBe(level.id);
      const bytes2 = serializeSolarState(restored);
      expect(bytes2).toEqual(bytes1);
    }
  });

  it('produces byte-for-byte identical state over 300 ticks after mid-flight quicksave restore', () => {
    const gameA = createGame();
    gameA.loadDefaultState();

    for (let i = 0; i < 18; i++) {
      gameA.step(FIXED_DT, scriptedInputForTick(i));
    }

    const snapBytes = gameA.serializeState();
    expect(snapBytes.length).toBeLessThanOrEqual(4096);

    const gameB = createGame();
    gameB.deserializeState(snapBytes);
    expect(gameB.serializeState()).toEqual(snapBytes);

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

  it('progresses through Next Level on win, loops from level 5 back to level 1, and retries current level on loss/onRestart', () => {
    let meshUpdateCalls = 0;
    const mockRenderer: SolarRenderer = {
      init() {},
      updateMeshes() {
        meshUpdateCalls++;
      },
      render() {},
    };

    const game = createGame({ renderer: mockRenderer });
    const fakeCanvas = { width: RESOLUTION_WIDTH, height: RESOLUTION_HEIGHT } as HTMLCanvasElement;
    game.init(fakeCanvas, null);
    game.loadDefaultState();

    // Проверяем английский туториал с упоминанием 5 уровней и перезапуска текущего уровня (R)
    expect(game.meta.tutorial).toBeDefined();
    const lines = (game.meta.tutorial ?? '').split('\n').filter((l) => l.trim().length > 0);
    expect(lines.length).toBe(3);
    expect(game.meta.tutorial).toMatch(/5/);
    expect(game.meta.tutorial).toMatch(/R/);
    expect(game.meta.tutorial).toMatch(/F9/);
    expect(game.getStatusOverlay?.()).toBeNull();

    // 1. Победа на уровне 1/5 -> баннер "Level 1/5 Complete!" и onStatusAction() переводит на уровень 2/5
    game.step(FIXED_DT, makeInput({ keysDown: new Set(['Digit5']) }));
    for (let i = 0; i < 8; i++) game.step(FIXED_DT, makeInput());
    game.step(FIXED_DT, makeInput({ keysDown: new Set(['Digit6']) }));
    for (let i = 0; i < 480 && !game.getStatusOverlay?.(); i++) {
      game.step(FIXED_DT, makeInput());
    }
    const win1 = game.getStatusOverlay?.();
    expect(win1?.title).toBe('Level 1/5 Complete!');
    expect(win1?.actionLabel).toBe('Next Level (Enter)');
    expect(win1?.subtitle).toContain('Gap Vault');

    const updatesBeforeNext = meshUpdateCalls;
    game.onStatusAction?.();
    expect(meshUpdateCalls).toBe(updatesBeforeNext + 1);
    expect(game.getStatusOverlay?.()).toBeNull();
    expect(deserializeSolarState(game.serializeState()).levelIndex).toBe(1);

    // 2. Проигрыш на уровне 3/5 (индекс 2): onRestart() и onStatusAction() остаются на уровне 3/5 (НЕ сбрасывают на 1-й!)
    game.deserializeState(serializeSolarState(createInitialState(2)));
    expect(deserializeSolarState(game.serializeState()).levelIndex).toBe(2);

    game.step(FIXED_DT, makeInput({ keysDown: new Set(['Digit1', 'Digit4']) }));
    game.step(FIXED_DT, makeInput());
    game.step(FIXED_DT, makeInput({ keysDown: new Set(['Digit3']) }));
    for (let i = 0; i < 360 && !game.getStatusOverlay?.(); i++) {
      game.step(FIXED_DT, makeInput());
    }
    const lost3 = game.getStatusOverlay?.();
    expect(lost3?.title).toBe('Ball Lost at Sea (Level 3/5)');
    expect(lost3?.actionLabel).toBe('Retry Level (R)');

    game.onRestart?.();
    expect(game.getStatusOverlay?.()).toBeNull();
    expect(deserializeSolarState(game.serializeState()).levelIndex).toBe(2);

    // Повторно проигрываем на уровне 3/5 и жмём onStatusAction() — тоже остаёмся на уровне 3/5
    game.step(FIXED_DT, makeInput({ keysDown: new Set(['Digit1', 'Digit4']) }));
    game.step(FIXED_DT, makeInput());
    game.step(FIXED_DT, makeInput({ keysDown: new Set(['Digit3']) }));
    for (let i = 0; i < 360 && !game.getStatusOverlay?.(); i++) {
      game.step(FIXED_DT, makeInput());
    }
    expect(game.getStatusOverlay?.()?.title).toBe('Ball Lost at Sea (Level 3/5)');
    game.onStatusAction?.();
    expect(game.getStatusOverlay?.()).toBeNull();
    expect(deserializeSolarState(game.serializeState()).levelIndex).toBe(2);

    // 3. Победа на последнем уровне 5/5 (индекс 4) -> "All 5 Towers Balanced!" и onStatusAction() возвращает на уровень 1/5
    game.deserializeState(serializeSolarState(createInitialState(4)));
    expect(deserializeSolarState(game.serializeState()).levelIndex).toBe(4);
    game.step(FIXED_DT, makeInput({ keysDown: new Set(['Digit6']) }));
    for (let i = 0; i < 6; i++) game.step(FIXED_DT, makeInput());
    game.step(FIXED_DT, makeInput({ keysDown: new Set(['Digit6']) }));
    for (let i = 0; i < 8; i++) game.step(FIXED_DT, makeInput());
    game.step(FIXED_DT, makeInput({ keysDown: new Set(['Digit5']) }));
    for (let i = 0; i < 540 && !game.getStatusOverlay?.(); i++) {
      game.step(FIXED_DT, makeInput());
    }
    expect(game.getStatusOverlay?.()).toEqual({
      title: 'All 5 Towers Balanced!',
      subtitle: 'Every cantilever solved.',
      actionLabel: 'Play Again (Enter)',
    });

    const updatesBeforeLoop = meshUpdateCalls;
    game.onStatusAction?.();
    expect(meshUpdateCalls).toBe(updatesBeforeLoop + 1);
    expect(game.getStatusOverlay?.()).toBeNull();
    expect(deserializeSolarState(game.serializeState()).levelIndex).toBe(0);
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
    expect(game.meta.touchControls).toBe('orbit');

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

    expect(game.getDebugOverlayGeometry).toBeDefined();
    const overlay = game.getDebugOverlayGeometry?.() ?? new Float32Array();
    expect(overlay.length).toBeGreaterThanOrEqual(40);
    expect(overlay.length % 4).toBe(0);
    for (let i = 0; i < overlay.length; i++) {
      expect(Number.isFinite(overlay[i])).toBe(true);
    }
  });
});
