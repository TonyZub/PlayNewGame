/**
 * Точка входа флагманского картриджа Aether Spire (изометрический 3D Action-Roguelike):
 * 3 биома × 4 комнаты = 12 арен, 3-ударное комбо + Эфирный залп + Рывок i-frames,
 * 6 врагов + элиты + 3 многофазных босса, 16 реликвий с синергиями и выбором 1 из 3.
 */

import type {
  CartridgeGame,
  CartridgeMeta,
  CartridgeStatusOverlay,
  InputSnapshot,
} from '@playnewgame/cartridge-core';
import { createAetherAudio, type AetherAudio } from './audio';
import { DEFAULT_SPIRE_SEED, getBiomeConfig } from './biomes';
import { createInitialAetherState, reviveInCurrentRoom, stepAether } from './combat';
import { generateAetherMeshes } from './meshes';
import { createAetherRenderer } from './render';
import { buildAetherDebugOverlayGeometry, buildAetherRenderFrame } from './scene';
import { deserializeAetherState, serializeAetherState } from './serialize';
import { createAetherTouchLayer, type AetherTouchLayer } from './touch';
import {
  AETHER_STATE_VERSION,
  MAX_AETHER_REVIVES,
  RELIC_COUNT,
  RESOLUTION_HEIGHT,
  RESOLUTION_WIDTH,
  type AetherRenderer,
  type AetherState,
} from './types';

export interface CreateAetherGameOptions {
  /** Подключаемый WebGL2 3D-рендер (по умолчанию — флагманский рендер из games/aether-spire/src/render/). */
  renderer?: AetherRenderer;
}

export function createGame(options?: CreateAetherGameOptions): CartridgeGame {
  const meta: CartridgeMeta = {
    id: 'aether-spire',
    title: 'Aether Spire',
    version: AETHER_STATE_VERSION,
    resolution: [RESOLUTION_WIDTH, RESOLUTION_HEIGHT],
    controlsHint:
      'WASD: Move | LMB/J: 3-Hit Combo | RMB/K/E: Aether Cast | Space/Shift: Dash (i-frames) | 1-3/Click: Relic | R: Restart | F9: Snap',
    tutorial: [
      'Goal: Conquer 3 biomes (12 arenas, 3 multi-phase bosses) to reach the summit of the Aether Spire. You get 3 Aether Revives per run to retry the current room with all relics.',
      'Combat: WASD/Arrows move; LMB or J unleashes a 3-hit combo (recharges Aether); RMB or K/E fires Aether Cast; Space/Shift dashes with i-frames through attacks and lava.',
      'Relics & Portals: Approach awakened Relic Altars to pick 1 of 3 synergies (press 1/2/3 or click/tap a card), then enter one of the 2 portals (each room transition restores HP).',
      'Touch & Save: Mobile uses a virtual stick + ATK/CAST/DASH buttons with auto-aim. Press Enter on defeat to revive, R for a New Run, or F9 (Snap) to save into a playable .png.',
    ].join('\n'),
    touchControls: 'custom',
  };

  let state: AetherState = createInitialAetherState(DEFAULT_SPIRE_SEED);
  const renderer: AetherRenderer = options?.renderer ?? createAetherRenderer();
  let rendererInitialized = false;
  let viewportWidth = RESOLUTION_WIDTH;
  let viewportHeight = RESOLUTION_HEIGHT;
  let audioBridge: AetherAudio = createAetherAudio(null);
  let touchLayer: AetherTouchLayer | null = null;

  const reset = (): void => {
    state = createInitialAetherState(DEFAULT_SPIRE_SEED);
  };

  const game: CartridgeGame = {
    meta,

    init(canvas: HTMLCanvasElement, audio: AudioContext | null): void {
      audioBridge.dispose();
      audioBridge = createAetherAudio(audio);
      touchLayer?.dispose();
      touchLayer = createAetherTouchLayer();
      // ПКМ на десктопе используется для Эфирного залпа (Cast)
      canvas.addEventListener?.('contextmenu', (e) => e.preventDefault());
      viewportWidth = canvas.width || RESOLUTION_WIDTH;
      viewportHeight = canvas.height || RESOLUTION_HEIGHT;
      const meshes = generateAetherMeshes();
      renderer.init(canvas, meshes);
      rendererInitialized = true;
    },

    resize(width: number, height: number): void {
      const w = Math.max(1, Math.round(width));
      const h = Math.max(1, Math.round(height));
      viewportWidth = w;
      viewportHeight = h;
      if (rendererInitialized) {
        renderer.resize?.(w, h);
      }
    },

    loadDefaultState: reset,

    step(dt: number, input: InputSnapshot): void {
      const effectiveInput = touchLayer ? touchLayer.sync(state, input) : input;
      if (effectiveInput.keysDown.size > 0 || effectiveInput.pointerButtons !== 0) {
        audioBridge.unlock();
      }
      const events = stepAether(state, dt, effectiveInput, viewportWidth / viewportHeight);
      audioBridge.processEvents(events, state);
    },

    render(alpha: number): void {
      if (!rendererInitialized) return;
      const frame = buildAetherRenderFrame(state, alpha);
      renderer.render(frame);
    },

    serializeState(): Uint8Array {
      return serializeAetherState(state);
    },

    deserializeState(bytes: Uint8Array): void {
      state = deserializeAetherState(bytes);
    },

    getDebugOverlayGeometry(): Float32Array {
      return buildAetherDebugOverlayGeometry(state);
    },

    getStatusOverlay(): CartridgeStatusOverlay | null {
      if (state.status === 'gameover') {
        const biomeName = getBiomeConfig(state.biome).name;
        const revives = state.revivesLeft;
        return {
          title: 'Fallen in the Spire',
          subtitle:
            revives > 0
              ? `${biomeName} ${state.biome + 1}-${state.room + 1} • Revives: ${revives}/${MAX_AETHER_REVIVES} • Slain: ${state.kills} • Score: ${state.score}`
              : `${biomeName} ${state.biome + 1}-${state.room + 1} • No Revives Left • Slain: ${state.kills} • Score: ${state.score}`,
          actionLabel: revives > 0 ? `Retry Room (Enter) — ${revives} left` : 'New Run (Enter)',
        };
      }
      if (state.status === 'victory') {
        let relicsOwned = 0;
        for (let i = 0; i < RELIC_COUNT; i++) {
          if ((state.relicLevels[i] ?? 0) > 0) relicsOwned++;
        }
        return {
          title: 'Spire Conquered!',
          subtitle: `All 3 Bosses Defeated • Relics: ${relicsOwned} • Slain: ${state.kills} • Score: ${state.score}`,
          actionLabel: 'Ascend Again (Enter)',
        };
      }
      return null;
    },

    onStatusAction(): void {
      if (state.status === 'gameover' && state.revivesLeft > 0) {
        reviveInCurrentRoom(state);
        return;
      }
      reset();
    },
    onRestart: reset,
  };

  return game;
}

export type {
  AetherArenaRender,
  AetherBossHud,
  AetherCameraState,
  AetherHudState,
  AetherLightningArc,
  AetherMaterialId,
  AetherMeshId,
  AetherMeshInstance,
  AetherOwnedRelicView,
  AetherParticle,
  AetherPointLight,
  AetherPortalHint,
  AetherRelicCardView,
  AetherRenderFrame,
  AetherRenderer,
  AetherSlashArc,
  AetherSoundEvent,
  AetherState,
  AetherTelegraph,
  AetherWorldBar,
  BiomeId,
  EnemyArchetype,
  FloorSegment,
  MeshData,
  PortalReward,
  RelicId,
} from './types';
