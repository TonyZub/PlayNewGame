/**
 * Точка входа картриджа №2 — Solar Cantilever (docs/SPEC.md §5).
 * Реализует контракт CartridgeGame (@playnewgame/cartridge-core):
 * процедурные 3D-меши, детерминированная физика консоли/шара/противовесов,
 * орбитальная камера, аудио-синтез и побитовая сериализация состояния.
 */

import type {
  CartridgeGame,
  CartridgeMeta,
  CartridgeStatusOverlay,
  InputSnapshot,
} from '@playnewgame/cartridge-core';
import { createSolarAudio, type SolarAudio } from './audio';
import { getLevelConfig, RESOLUTION_HEIGHT, RESOLUTION_WIDTH } from './levels';
import { generateLevelMeshes, generateLevelSpecificMeshes } from './meshes';
import { createInitialState, stepSolarPhysics } from './physics';
import { createSolarRenderer } from './render';
import { buildDebugOverlayGeometry, buildRenderFrame } from './scene';
import { deserializeSolarState, serializeSolarState, SOLAR_STATE_VERSION } from './serialize';
import type { MeshData, MeshId, SolarRenderer, SolarState } from './types';

export interface CreateSolarGameOptions {
  /** Подключаемый 3D-рендер (по умолчанию — WebGL2-рендер из games/solar-cantilever/src/render/). */
  renderer?: SolarRenderer;
}

export function createGame(options?: CreateSolarGameOptions): CartridgeGame {
  const meta: CartridgeMeta = {
    id: 'solar-cantilever',
    title: 'Solar Cantilever',
    version: SOLAR_STATE_VERSION,
    resolution: [RESOLUTION_WIDTH, RESOLUTION_HEIGHT],
    controlsHint:
      'Click pans / drag blocks: balance • 1/2 (Q/E): stoppers • Drag sky / WASD: orbit • R: Restart • F9: Save .png',
    tutorial: [
      'Goal: Balance the concrete cantilever to guide the brass sphere into the glowing cyan prism.',
      'Controls: Click side pans or drag terracotta counterweights to shift weight; press 1/2 (Q/E) for hydraulic stoppers; drag sky or use WASD/scroll to orbit.',
      'Save & Restart: Press R anytime to restart the tower, or F9 (Snap) to save this exact moment into a new .png cartridge.',
    ].join('\n'),
  };

  let state: SolarState = createInitialState(0);
  let loadedMeshLevel = state.levelIndex;
  let meshes: Record<MeshId, MeshData> = generateLevelMeshes(getLevelConfig(loadedMeshLevel));
  const renderer: SolarRenderer = options?.renderer ?? createSolarRenderer();
  let rendererInitialized = false;
  let audioBridge: SolarAudio = createSolarAudio(null);

  const syncMeshesForCurrentLevel = (): void => {
    if (state.levelIndex === loadedMeshLevel) return;
    loadedMeshLevel = state.levelIndex;
    const level = getLevelConfig(loadedMeshLevel);
    const updated = generateLevelSpecificMeshes(level);
    meshes = { ...meshes, ...updated };
    if (rendererInitialized && renderer.updateMeshes) {
      renderer.updateMeshes(updated);
    }
  };

  return {
    meta,

    init(canvas: HTMLCanvasElement, audio: AudioContext | null): void {
      audioBridge.dispose();
      audioBridge = createSolarAudio(audio);
      meshes = generateLevelMeshes(getLevelConfig(state.levelIndex));
      loadedMeshLevel = state.levelIndex;
      renderer.init(canvas, meshes);
      rendererInitialized = true;
    },

    loadDefaultState(): void {
      state = createInitialState(0);
      syncMeshesForCurrentLevel();
    },

    step(dt: number, input: InputSnapshot): void {
      if (input.pointerButtons !== 0 || input.keysDown.size > 0) {
        audioBridge.unlock();
      }
      const events = stepSolarPhysics(state, dt, input);
      syncMeshesForCurrentLevel();
      audioBridge.processEvents(events, state);
    },

    render(alpha: number): void {
      if (!rendererInitialized) return;
      const frame = buildRenderFrame(state, alpha);
      renderer.render(frame);
    },

    serializeState(): Uint8Array {
      return serializeSolarState(state);
    },

    deserializeState(bytes: Uint8Array): void {
      state = deserializeSolarState(bytes);
      syncMeshesForCurrentLevel();
    },

    getDebugOverlayGeometry(): Float32Array {
      return buildDebugOverlayGeometry(state);
    },

    getStatusOverlay(): CartridgeStatusOverlay | null {
      if (state.status === 'lost') {
        return {
          title: 'Ball Lost at Sea',
          subtitle: 'Balance the counterweights to guide the brass sphere to the prism.',
          actionLabel: 'Restart (R)',
        };
      }
      if (state.status === 'won') {
        return {
          title: 'Prism Reached!',
          subtitle: 'Cantilever balanced.',
          actionLabel: 'Play Again (R)',
        };
      }
      return null;
    },
  };
}

export type {
  BlockMassClass,
  BlockMode,
  CounterweightBlock,
  LevelConfig,
  MaterialKind,
  MeshData,
  MeshId,
  RenderCamera,
  RenderInstance,
  SolarRenderFrame,
  SolarRenderer,
  SolarState,
  SoundEvent,
  SplashRing,
  TrailSegment,
} from './types';
