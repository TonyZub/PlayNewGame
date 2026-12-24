/**
 * Точка входа картриджа №2 — Solar Cantilever (docs/SPEC.md §5).
 * Реализует контракт CartridgeGame (@playnewgame/cartridge-core):
 * 5 уровней-головоломок, процедурные 3D-меши, детерминированная физика консоли/шара/противовесов,
 * орбитальная камера, аудио-синтез, побитовая сериализация и переходы Next Level / Retry.
 */

import type {
  CartridgeGame,
  CartridgeMeta,
  CartridgeStatusOverlay,
  InputSnapshot,
} from '@playnewgame/cartridge-core';
import { createSolarAudio, type SolarAudio } from './audio';
import { getLevelConfig, LEVELS, RESOLUTION_HEIGHT, RESOLUTION_WIDTH } from './levels';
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
  const totalLevels = LEVELS.length;

  const meta: CartridgeMeta = {
    id: 'solar-cantilever',
    title: 'Solar Cantilever',
    version: SOLAR_STATE_VERSION,
    resolution: [RESOLUTION_WIDTH, RESOLUTION_HEIGHT],
    controlsHint:
      'Click/tap pans or drag blocks: balance • Q/E (1/2): stoppers • Drag sky / WASD: orbit • C: reset cam • R: Retry • F9: Save .png',
    tutorial: [
      `Goal: Solve all ${totalLevels} architectural balance towers by guiding the brass sphere into the glowing cyan prism.`,
      'Controls: Tap/click side pans or drag terracotta counterweights to shift roll & pitch; Q/E (1/2) toggle hydraulic stoppers; drag sky or WASD to orbit (C resets camera).',
      'Levels & Save: Press R to retry the current level, Enter/Space after a clear for the next tower, or F9 (Snap) to save this exact moment as a .png.',
    ].join('\n'),
    touchControls: 'orbit',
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

  const loadLevel = (levelIndex: number): void => {
    const normalized = ((levelIndex % totalLevels) + totalLevels) % totalLevels;
    state = createInitialState(normalized);
    syncMeshesForCurrentLevel();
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
      loadLevel(0);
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
      const levelNum = state.levelIndex + 1;
      if (state.status === 'lost') {
        const current = getLevelConfig(state.levelIndex);
        return {
          title: `Ball Lost at Sea (Level ${levelNum}/${totalLevels})`,
          subtitle: `${current.name}: ${current.subtitle}`,
          actionLabel: 'Retry Level (R)',
        };
      }
      if (state.status === 'won') {
        if (state.levelIndex < totalLevels - 1) {
          const next = getLevelConfig(state.levelIndex + 1);
          return {
            title: `Level ${levelNum}/${totalLevels} Complete!`,
            subtitle: `Next: ${next.name} — ${next.subtitle}`,
            actionLabel: 'Next Level (Enter)',
          };
        }
        return {
          title: `All ${totalLevels} Towers Balanced!`,
          subtitle: 'Every cantilever solved.',
          actionLabel: 'Play Again (Enter)',
        };
      }
      return null;
    },

    onStatusAction(): void {
      if (state.status === 'won') {
        const nextIndex = state.levelIndex < totalLevels - 1 ? state.levelIndex + 1 : 0;
        loadLevel(nextIndex);
        return;
      }
      loadLevel(state.levelIndex);
    },

    onRestart(): void {
      loadLevel(state.levelIndex);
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
