/**
 * Точка входа картриджа Horizon Drift:
 * аркадный 3D-багги по бесконечной закатной пустыне (поиск маяков, подвеска, дрифт, трамплины и нитро).
 */

import type {
  CartridgeGame,
  CartridgeMeta,
  CartridgeStatusOverlay,
  InputSnapshot,
} from '@playnewgame/cartridge-core';
import { createHorizonAudio, type HorizonAudio } from './audio';
import { generateHorizonMeshes } from './meshes';
import { createInitialHorizonState, stepHorizonPhysics } from './physics';
import { buildHorizonDebugOverlayGeometry, buildHorizonRenderFrame } from './scene';
import { deserializeHorizonState, HORIZON_STATE_VERSION, serializeHorizonState } from './serialize';
import { createTerrainGridCache, DEFAULT_TERRAIN_SEED } from './terrain';
import {
  RESOLUTION_HEIGHT,
  RESOLUTION_WIDTH,
  type HorizonMeshId,
  type HorizonRenderFrame,
  type HorizonRenderer,
  type HorizonState,
  type MeshData,
} from './types';

export interface CreateHorizonGameOptions {
  /** Подключаемый 3D-рендер (games/horizon-drift/src/render/ от prockit в #34). */
  renderer?: HorizonRenderer;
}

/**
 * Минимальный безопасный no-shader fallback до подключения WebGL2-рендера из src/render/.
 */
function createFallbackRenderer(): HorizonRenderer {
  let gl: WebGL2RenderingContext | null = null;
  let width = RESOLUTION_WIDTH;
  let height = RESOLUTION_HEIGHT;

  return {
    init(canvas: HTMLCanvasElement, _meshes: Record<HorizonMeshId, MeshData>): void {
      width = canvas.width;
      height = canvas.height;
      gl = canvas.getContext('webgl2', { alpha: false, antialias: false });
    },
    render(frame: HorizonRenderFrame): void {
      if (!gl) return;
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, width, height);
      const flash = frame.hud.bonusFlash * 0.12;
      // Тёплый закатный градиент-заглушка до подключения src/render/ (#34)
      gl.clearColor(0.86 + flash, 0.48 + flash * 0.5, 0.24, 1.0);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    },
  };
}

export function createGame(options?: CreateHorizonGameOptions): CartridgeGame {
  const meta: CartridgeMeta = {
    id: 'horizon-drift',
    title: 'Horizon Drift',
    version: HORIZON_STATE_VERSION,
    resolution: [RESOLUTION_WIDTH, RESOLUTION_HEIGHT],
    controlsHint:
      'W/S or Up/Down: Drive | A/D or Left/Right: Steer | Space/Shift: Nitro & Drift | R: Restart | F9: Snap',
    tutorial: [
      'Goal: Race across endless sunset dunes to reach glowing cyan beacons before your solar battery runs out.',
      'Controls: Drive with WASD / Arrow keys (or mobile D-Pad); hold Space / Shift (Action) for Nitro Boost and sand drifts; launch off dune crests for Air Bonuses.',
      'Reset & Save: Every beacon adds +22s and Nitro. Press R to restart anytime, or F9 (Snap) to save this live moment into a new .png cartridge.',
    ].join('\n'),
    touchControls: 'dpad',
  };

  let state: HorizonState = createInitialHorizonState(DEFAULT_TERRAIN_SEED);
  const terrainCache = createTerrainGridCache();
  const renderer: HorizonRenderer = options?.renderer ?? createFallbackRenderer();
  let rendererInitialized = false;
  let audioBridge: HorizonAudio = createHorizonAudio(null);

  const reset = (): void => {
    state = createInitialHorizonState(DEFAULT_TERRAIN_SEED);
  };

  return {
    meta,

    init(canvas: HTMLCanvasElement, audio: AudioContext | null): void {
      audioBridge.dispose();
      audioBridge = createHorizonAudio(audio);
      const meshes = generateHorizonMeshes();
      renderer.init(canvas, meshes);
      rendererInitialized = true;
    },

    loadDefaultState: reset,

    step(dt: number, input: InputSnapshot): void {
      if (input.keysDown.size > 0 || input.pointerButtons !== 0) {
        audioBridge.unlock();
      }
      const events = stepHorizonPhysics(state, dt, input);
      audioBridge.processEvents(events, state);
    },

    render(alpha: number): void {
      if (!rendererInitialized) return;
      const frame = buildHorizonRenderFrame(state, alpha, terrainCache);
      renderer.render(frame);
    },

    serializeState(): Uint8Array {
      return serializeHorizonState(state);
    },

    deserializeState(bytes: Uint8Array): void {
      state = deserializeHorizonState(bytes);
    },

    getDebugOverlayGeometry(): Float32Array {
      return buildHorizonDebugOverlayGeometry(state);
    },

    getStatusOverlay(): CartridgeStatusOverlay | null {
      if (state.status === 'gameover') {
        return {
          title: 'Solar Battery Depleted',
          subtitle: `Beacons: ${state.beaconsCollected} • Score: ${state.score} • Best Air: ${state.bestAirTime.toFixed(1)}s`,
          actionLabel: 'Play Again (R)',
        };
      }
      return null;
    },

    onStatusAction: reset,
    onRestart: reset,
  };
}

export type {
  BuggyRenderState,
  BuggyState,
  HorizonCameraState,
  HorizonGameStatus,
  HorizonHudState,
  HorizonMeshId,
  HorizonRenderFrame,
  HorizonRenderer,
  HorizonSoundEvent,
  HorizonState,
  LandmarkInstance,
  LandmarkKind,
  LandmarkSpec,
  MeshData,
  TerrainMeshData,
  TrailPoint,
  TrailSample,
} from './types';
