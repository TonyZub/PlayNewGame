import { describe, expect, it } from 'vitest';
import { FIXED_DT, type InputSnapshot } from '@playnewgame/cartridge-core';
import { createGame } from './index';
import { generateHorizonMeshes } from './meshes';
import { createInitialHorizonState, stepHorizonPhysics } from './physics';
import { deserializeHorizonState, serializeHorizonState } from './serialize';
import {
  createTerrainGridCache,
  DEFAULT_TERRAIN_SEED,
  getVisibleLandmarks,
  sampleHeight,
  sampleNormal,
} from './terrain';
import {
  MAX_TRAIL_POINTS,
  RESOLUTION_HEIGHT,
  RESOLUTION_WIDTH,
  START_TIME_SECONDS,
  type HorizonMeshId,
  type HorizonRenderFrame,
  type HorizonRenderer,
  type HorizonSoundEvent,
  type MeshData,
  type Vec3Tuple,
} from './types';

function makeInput(keys: string[] = []): InputSnapshot {
  return {
    keysDown: new Set(keys),
    pointerX: 0.5,
    pointerY: 0.5,
    pointerButtons: 0,
    wheelDelta: 0,
  };
}

function signedVolume(mesh: MeshData): number {
  const { positions: p, indices: idx } = mesh;
  let vol6 = 0;
  for (let i = 0; i < idx.length; i += 3) {
    const a = idx[i] * 3;
    const b = idx[i + 1] * 3;
    const c = idx[i + 2] * 3;
    vol6 +=
      p[a] * (p[b + 1] * p[c + 2] - p[b + 2] * p[c + 1]) +
      p[a + 1] * (p[b + 2] * p[c] - p[b] * p[c + 2]) +
      p[a + 2] * (p[b] * p[c + 1] - p[b + 1] * p[c]);
  }
  return vol6 / 6;
}

describe('Horizon Drift — procedural terrain and 3D meshes', () => {
  it('samples continuous, deterministic desert height and unit upward normals across wide coordinates', () => {
    const n: Vec3Tuple = [0, 1, 0];
    const coords = [
      [0, 0],
      [12, -92],
      [-450, 720],
      [1380, -960],
      [-1820, -1440],
    ] as const;

    for (const [x, z] of coords) {
      const h1 = sampleHeight(x, z, DEFAULT_TERRAIN_SEED);
      const h2 = sampleHeight(x, z, DEFAULT_TERRAIN_SEED);
      expect(h1).toBe(h2);
      expect(Number.isFinite(h1)).toBe(true);

      // Непрерывность (без отвесных скачков)
      const hDx = sampleHeight(x + 0.05, z, DEFAULT_TERRAIN_SEED);
      const hDz = sampleHeight(x, z + 0.05, DEFAULT_TERRAIN_SEED);
      expect(Math.abs(hDx - h1)).toBeLessThan(0.15);
      expect(Math.abs(hDz - h1)).toBeLessThan(0.15);

      sampleNormal(n, x, z, DEFAULT_TERRAIN_SEED);
      expect(Math.hypot(n[0], n[1], n[2])).toBeCloseTo(1, 3);
      expect(n[1]).toBeGreaterThan(0.45);
    }

    // Разные seed дают различный рельеф
    expect(sampleHeight(120, -240, 1)).not.toBeCloseTo(sampleHeight(120, -240, 2), 2);
  });

  it('generates deterministic sector landmarks and zero-alloc sliding terrain grid mesh', () => {
    const lm1 = getVisibleLandmarks(0, 0, 110, DEFAULT_TERRAIN_SEED, 12, -92);
    const lm2 = getVisibleLandmarks(0, 0, 110, DEFAULT_TERRAIN_SEED, 12, -92);
    expect(lm1).toEqual(lm2);
    expect(lm1.some((l) => l.kind === 'arch' && Math.abs(l.z + 34) < 1)).toBe(true);
    expect(lm1.some((l) => l.kind === 'crystal')).toBe(true);

    const cache = createTerrainGridCache();
    const t1 = cache.update(0, 0, DEFAULT_TERRAIN_SEED);
    expect(t1.gridVersion).toBe(1);
    expect(t1.positions.length).toBe(65 * 65 * 3);
    expect(t1.indices.length).toBe(64 * 64 * 6);

    // В пределах той же ячейки сетка не пересчитывается
    const tSame = cache.update(0.8, -0.9, DEFAULT_TERRAIN_SEED);
    expect(tSame.gridVersion).toBe(1);

    // При переходе в соседнюю ячейку gridVersion увеличивается
    const tMoved = cache.update(10, -14, DEFAULT_TERRAIN_SEED);
    expect(tMoved.gridVersion).toBe(2);

    const vertCount = tMoved.positions.length / 3;
    for (let i = 0; i < tMoved.indices.length; i++) {
      expect(tMoved.indices[i]).toBeLessThan(vertCount);
    }
    for (let i = 0; i < tMoved.positions.length; i += 21) {
      expect(Number.isFinite(tMoved.positions[i])).toBe(true);
      expect(Number.isFinite(tMoved.normals[i])).toBe(true);
    }
  });

  it('builds valid indexed 3D meshes with unit normals and CCW outward winding', () => {
    const meshes = generateHorizonMeshes();
    const ids: readonly HorizonMeshId[] = [
      'buggyBody',
      'buggyTrim',
      'buggyLights',
      'wheel',
      'beaconBase',
      'beaconCrystal',
      'arch',
      'rock',
      'crystal',
    ];

    for (const id of ids) {
      const m = meshes[id];
      expect(m.positions.length).toBeGreaterThan(0);
      expect(m.positions.length % 3).toBe(0);
      expect(m.normals.length).toBe(m.positions.length);
      expect(m.indices.length % 3).toBe(0);

      const vCount = m.positions.length / 3;
      for (let i = 0; i < m.indices.length; i++) {
        expect(m.indices[i]).toBeLessThan(vCount);
      }
      for (let v = 0; v < vCount; v++) {
        const len = Math.hypot(m.normals[v * 3], m.normals[v * 3 + 1], m.normals[v * 3 + 2]);
        expect(len).toBeCloseTo(1, 2);
      }
    }

    for (const closedId of ['buggyBody', 'wheel', 'beaconCrystal', 'rock', 'crystal'] as const) {
      expect(signedVolume(meshes[closedId]), `${closedId} should be CCW outward`).toBeGreaterThan(
        0.01,
      );
    }
  });
});

describe('Horizon Drift — arcade 3D physics, jumps, beacons, and Game Over', () => {
  it('starts safely on the dune ridge and stays alive over 300 idle ticks', () => {
    const state = createInitialHorizonState();
    expect(state.status).toBe('playing');
    expect(state.timeLeft).toBe(START_TIME_SECONDS);
    expect(state.buggy.grounded).toBe(true);

    const idle = makeInput();
    for (let i = 0; i < 300; i++) {
      stepHorizonPhysics(state, FIXED_DT, idle);
    }
    expect(state.status).toBe('playing');
    expect(state.timeLeft).toBeCloseTo(START_TIME_SECONDS - 5, 1);
    expect(state.buggy.grounded).toBe(true);
    expect(Math.hypot(state.buggy.pos[0], state.buggy.pos[2])).toBeLessThan(0.5);
  });

  it('supports acceleration, steering, nitro boost, sand drift, trail ring buffer, and ramp airtime bonus', () => {
    const state = createInitialHorizonState();
    const events: HorizonSoundEvent[] = [];

    // 1. Разгон + нитро прямо на стартовый трамплин (z ≈ -56)
    let maxSpeed = 0;
    let maxAirTime = 0;
    let leftGround = false;

    for (let i = 0; i < 210; i++) {
      const keys = i < 150 ? ['ArrowUp', 'Space'] : ['ArrowUp', 'ArrowLeft', 'Space'];
      events.push(...stepHorizonPhysics(state, FIXED_DT, makeInput(keys)));
      const spd = Math.hypot(state.buggy.vel[0], state.buggy.vel[2]);
      if (spd > maxSpeed) maxSpeed = spd;
      if (!state.buggy.grounded) leftGround = true;
      if (state.airTime > maxAirTime) maxAirTime = state.airTime;
    }

    expect(maxSpeed).toBeGreaterThan(32); // нитро превышает обычный лимит 29
    expect(events.some((e) => e.type === 'nitro')).toBe(true);
    expect(leftGround).toBe(true);
    expect(maxAirTime).toBeGreaterThan(0.15);
    expect(state.buggy.yaw).not.toBe(0);
    expect(state.trail.length).toBeGreaterThan(8);
    expect(state.trail.length).toBeLessThanOrEqual(MAX_TRAIL_POINTS);

    // 2. Явный заезд в поворот с дрифтом и проверка driftIntensity > 0
    let peakDrift = 0;
    for (let i = 0; i < 60; i++) {
      stepHorizonPhysics(state, FIXED_DT, makeInput(['ArrowUp', 'ArrowRight', 'ShiftLeft']));
      if (state.buggy.driftIntensity > peakDrift) peakDrift = state.buggy.driftIntensity;
    }
    expect(peakDrift).toBeGreaterThan(0.1);
  });

  it('captures the target beacon, adds time/score/nitro, and spawns a fresh beacon', () => {
    const state = createInitialHorizonState();
    const oldX = state.beaconX;
    const oldZ = state.beaconZ;
    // Помещаем багги на подходе к первому маяку и разгоняем его прямо в цель
    state.buggy.pos[0] = oldX;
    state.buggy.pos[2] = oldZ + 11;
    state.buggy.pos[1] = sampleHeight(oldX, oldZ + 11, state.seed);
    state.timeLeft = 20;
    state.buggy.nitro = 0.2;

    const events: HorizonSoundEvent[] = [];
    for (let i = 0; i < 90 && state.beaconsCollected === 0; i++) {
      events.push(...stepHorizonPhysics(state, FIXED_DT, makeInput(['ArrowUp'])));
    }

    expect(state.beaconsCollected).toBe(1);
    expect(state.timeLeft).toBeGreaterThan(35); // +22s бонус
    expect(state.score).toBeGreaterThanOrEqual(500);
    expect(state.buggy.nitro).toBeGreaterThan(0.5);
    expect(events.some((e) => e.type === 'beacon')).toBe(true);
    expect(Math.hypot(state.beaconX - oldX, state.beaconZ - oldZ)).toBeGreaterThan(70);
  });

  it('triggers Game Over when energy timer runs out and resets cleanly via onRestart / onStatusAction', () => {
    const game = createGame();
    game.loadDefaultState();
    expect(game.meta.touchControls).toBe('dpad');
    expect(game.getStatusOverlay?.()).toBeNull();

    // Восстанавливаем состояние с 0.25 с до конца энергии
    const nearEnd = createInitialHorizonState();
    nearEnd.timeLeft = 0.25;
    nearEnd.beaconsCollected = 2;
    nearEnd.score = 1850;
    nearEnd.bestAirTime = 1.4;
    game.deserializeState(serializeHorizonState(nearEnd));

    for (let i = 0; i < 30; i++) {
      game.step(FIXED_DT, makeInput());
    }

    const overlay = game.getStatusOverlay?.();
    expect(overlay).not.toBeNull();
    expect(overlay?.title).toBe('Solar Battery Depleted');
    expect(overlay?.subtitle).toContain('Beacons: 2');
    expect(overlay?.subtitle).toContain('Score: 1850');
    expect(overlay?.actionLabel).toBe('Play Again (R)');

    // onRestart() сбрасывает игру в чистое стартовое состояние
    game.onRestart?.();
    expect(game.getStatusOverlay?.()).toBeNull();
    const afterRestart = deserializeHorizonState(game.serializeState());
    expect(afterRestart.status).toBe('playing');
    expect(afterRestart.timeLeft).toBe(START_TIME_SECONDS);
    expect(afterRestart.beaconsCollected).toBe(0);
  });
});

describe('Horizon Drift — deterministic serialization and CartridgeGame contract', () => {
  it('round-trips serialize -> deserialize -> serialize byte-for-byte within <= 4 KB and matches over 300 ticks', () => {
    const scripted = (t: number): InputSnapshot => {
      const keys: string[] = [];
      if (t < 240) keys.push('ArrowUp');
      if (t >= 20 && t < 80) keys.push('Space');
      if (t >= 60 && t < 120) keys.push('ArrowLeft');
      if (t >= 140 && t < 200) keys.push('ArrowRight');
      if (t >= 170 && t < 210) keys.push('ShiftLeft');
      if (t >= 240 && t < 280) keys.push('ArrowDown');
      return makeInput(keys);
    };

    const gA = createGame();
    gA.loadDefaultState();
    for (let i = 0; i < 75; i++) {
      gA.step(FIXED_DT, scripted(i));
    }

    const snap = gA.serializeState();
    expect(snap.length).toBeGreaterThan(150);
    expect(snap.length).toBeLessThanOrEqual(4096);

    const gB = createGame();
    gB.deserializeState(snap);
    expect(gB.serializeState()).toEqual(snap);

    for (let i = 0; i < 300; i++) {
      const inp = scripted(75 + i);
      gA.step(FIXED_DT, inp);
      gB.step(FIXED_DT, { ...inp, keysDown: new Set(inp.keysDown) });
    }

    const finalA = gA.serializeState();
    const finalB = gB.serializeState();
    expect(finalA.length).toBeLessThanOrEqual(4096);
    expect(finalB).toEqual(finalA);
  });

  it('rejects unsupported state versions cleanly', () => {
    const bad = serializeHorizonState(createInitialHorizonState());
    bad[0] = 77;
    expect(() => deserializeHorizonState(bad)).toThrow(/Unsupported Horizon Drift state version/);
  });

  it('renders via injected HorizonRenderer (with groundY, terrain, beacon, landmarks, hud) and emits valid debug overlay', () => {
    let initMeshes: Record<HorizonMeshId, MeshData> | null = null;
    let lastFrame: HorizonRenderFrame | null = null;

    const mockRenderer: HorizonRenderer = {
      init(_canvas, meshes) {
        initMeshes = meshes;
      },
      render(frame) {
        lastFrame = frame;
      },
    };

    const game = createGame({ renderer: mockRenderer });
    expect(game.meta.id).toBe('horizon-drift');
    expect(game.meta.resolution).toEqual([RESOLUTION_WIDTH, RESOLUTION_HEIGHT]);
    expect(game.meta.touchControls).toBe('dpad');
    expect((game.meta.tutorial ?? '').split('\n').length).toBe(3);

    const fakeCanvas = { width: RESOLUTION_WIDTH, height: RESOLUTION_HEIGHT } as HTMLCanvasElement;
    game.init(fakeCanvas, null);
    game.loadDefaultState();
    game.render(0);

    expect(initMeshes).not.toBeNull();
    expect(lastFrame).not.toBeNull();
    if (!lastFrame) return;

    const frame = lastFrame as HorizonRenderFrame;
    expect(frame.terrain.gridVersion).toBe(1);
    expect(frame.buggy.wheelModels.length).toBe(4);
    expect(Number.isFinite(frame.buggy.groundY)).toBe(true);
    expect(frame.landmarks.length).toBeGreaterThan(0);
    expect(frame.hud.timeLeft).toBe(START_TIME_SECONDS);
    expect(frame.hud.beaconDistance).toBeGreaterThan(50);

    const overlay = game.getDebugOverlayGeometry?.() ?? new Float32Array();
    expect(overlay.length).toBeGreaterThanOrEqual(24);
    expect(overlay.length % 4).toBe(0);
    for (let i = 0; i < overlay.length; i++) {
      expect(Number.isFinite(overlay[i])).toBe(true);
    }
  });
});
