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
import { createHorizonRenderer } from './render';
import { buildHorizonDebugOverlayGeometry, buildHorizonRenderFrame } from './scene';
import { deserializeHorizonState, HORIZON_STATE_VERSION, serializeHorizonState } from './serialize';
import { createTerrainGridCache, DEFAULT_TERRAIN_SEED } from './terrain';
import {
  RESOLUTION_HEIGHT,
  RESOLUTION_WIDTH,
  type HorizonRenderer,
  type HorizonState,
} from './types';

export interface CreateHorizonGameOptions {
  /** Подключаемый 3D-рендер (по умолчанию — WebGL2-рендер из games/horizon-drift/src/render/). */
  renderer?: HorizonRenderer;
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
  const renderer: HorizonRenderer = options?.renderer ?? createHorizonRenderer();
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
