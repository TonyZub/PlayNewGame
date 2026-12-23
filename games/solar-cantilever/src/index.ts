/**
 * Точка входа картриджа №2 — Solar Cantilever (docs/SPEC.md §5).
 * Реализует контракт CartridgeGame (@playnewgame/cartridge-core):
 * процедурные 3D-меши, детерминированная физика консоли/шара/противовесов,
 * орбитальная камера, аудио-синтез и побитовая сериализация состояния.
 */

import type { CartridgeGame, CartridgeMeta, InputSnapshot } from '@playnewgame/cartridge-core';
import { createSolarAudio, type SolarAudio } from './audio';
import { getLevelConfig, RESOLUTION_HEIGHT, RESOLUTION_WIDTH } from './levels';
import { generateLevelMeshes, generateLevelSpecificMeshes } from './meshes';
import { createInitialState, stepSolarPhysics } from './physics';
import { buildDebugOverlayGeometry, buildRenderFrame } from './scene';
import { deserializeSolarState, serializeSolarState, SOLAR_STATE_VERSION } from './serialize';
import type { MeshData, MeshId, SolarRenderFrame, SolarRenderer, SolarState } from './types';

export interface CreateSolarGameOptions {
  /** Подключаемый 3D-рендер (games/solar-cantilever/src/render/ от prockit). */
  renderer?: SolarRenderer;
}

/**
 * Минимальный безопасный fallback-рендер (без шейдеров) до подключения
 * полноценного 3D-рендера из games/solar-cantilever/src/render/.
 */
function createFallbackRenderer(): SolarRenderer {
  let gl: WebGL2RenderingContext | null = null;
  let width = RESOLUTION_WIDTH;
  let height = RESOLUTION_HEIGHT;

  return {
    init(canvas: HTMLCanvasElement, _meshes: Record<MeshId, MeshData>): void {
      width = canvas.width;
      height = canvas.height;
      gl = canvas.getContext('webgl2', { alpha: false, antialias: false });
    },
    render(frame: SolarRenderFrame): void {
      if (!gl) return;
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, width, height);
      const glow = frame.winGlow * 0.12;
      // Чистое дневное небо Solar Cantilever (заглушка до подключения src/render/)
      gl.clearColor(0.56 + glow, 0.78 + glow * 0.5, 0.94, 1.0);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    },
  };
}

export function createGame(options?: CreateSolarGameOptions): CartridgeGame {
  const meta: CartridgeMeta = {
    id: 'solar-cantilever',
    title: 'Solar Cantilever',
    version: SOLAR_STATE_VERSION,
    resolution: [RESOLUTION_WIDTH, RESOLUTION_HEIGHT],
    controlsHint:
      'Drag/Click blocks & pans: balance • Drag sky/WASD: orbit • 1/2 (Q/E): stoppers • R: reset • N: next • F9: Snap',
  };

  let state: SolarState = createInitialState(0);
  let loadedMeshLevel = state.levelIndex;
  let meshes: Record<MeshId, MeshData> = generateLevelMeshes(getLevelConfig(loadedMeshLevel));
  const renderer: SolarRenderer = options?.renderer ?? createFallbackRenderer();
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
