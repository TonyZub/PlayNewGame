/**
 * Точка входа картриджа **Jade Serpent** (`games/jade-serpent/`).
 * Реализует контракт CartridgeGame (@playnewgame/cartridge-core).
 */

import type {
  CartridgeGame,
  CartridgeMeta,
  CartridgeStatusOverlay,
  InputSnapshot,
} from '@playnewgame/cartridge-core';
import { createJadeAudio, createNoopJadeAudio, type JadeAudio } from './audio-adapter';
import {
  COMBO_DISPLAY_DURATION,
  LEVEL_COUNT,
  ORB_RADIUS,
  REVERSE_DURATION,
  SLOW_DURATION,
  STATE_VERSION,
  SWAP_ZONE_RADIUS,
  VIEW_HEIGHT,
  VIEW_WIDTH,
} from './constants';
import { sampleTrack, type TrackSample } from './levels';
import { createJadeRenderer } from './render';
import {
  JADE_ALL_WON,
  JADE_LEVEL_WON,
  JADE_LOST,
  type JadeRenderFrame,
  type JadeRenderer,
  type RenderJadeBurst,
  type RenderJadeOrb,
  type RenderJadeShot,
} from './render-types';
import { deserializeJadeWorld, serializeJadeWorld } from './serialize';
import { computeAimEndpoint, loadJadeLevel, stepJadeWorld } from './simulation';
import { createJadeWorldState, type JadeWorldState } from './state';

export type {
  JadeRenderFrame,
  JadeRenderer,
  RenderJadeBurst,
  RenderJadeOrb,
  RenderJadeShot,
  RenderJadeShooter,
} from './render-types';

export interface JadeGameOptions {
  renderer?: JadeRenderer;
  audio?: JadeAudio;
}

export function createGame(options?: JadeGameOptions): CartridgeGame {
  const meta: CartridgeMeta = {
    id: 'jade-serpent',
    title: 'Jade Serpent',
    version: STATE_VERSION,
    resolution: [VIEW_WIDTH, VIEW_HEIGHT],
    controlsHint:
      'Mouse/Touch: Aim & Shoot · RMB/E/Tap Idol: Swap Orb · R: Restart Level · F9: Save .png',
    tutorial: [
      'Shoot colored temple orbs into the rolling serpent chain before it reaches the Golden Skull.',
      'Match 3+ identical orbs to clear them — matching gap edges snap together for chain combos and trigger Slow, Reverse, and Bomb orbs.',
      'Aim & shoot with Mouse / Tap-Drag, swap current & next orb with Right-Click / E / tapping the Idol. Clear all 12 temples!',
    ].join('\n'),
    touchControls: 'custom',
  };

  const state: JadeWorldState = createJadeWorldState(0);
  const renderer: JadeRenderer = options?.renderer ?? createJadeRenderer();
  let audio: JadeAudio = options?.audio ?? createNoopJadeAudio();
  let initialized = false;

  // Переиспользуемые буферы рендер-кадра (zero-alloc на 60 FPS)
  const renderOrbs: RenderJadeOrb[] = [];
  const renderShots: RenderJadeShot[] = [];
  const renderBursts: RenderJadeBurst[] = [];
  const tmpSample: TrackSample = { x: 0, y: 0, angle: 0 };

  loadJadeLevel(state, 0, false);

  const buildRenderFrame = (alpha: number): JadeRenderFrame => {
    const a = alpha <= 0 ? 0 : alpha >= 1 ? 1 : alpha;
    const track = state.track;
    const bp = track.blueprint;

    // 1. Шары цепочки
    while (renderOrbs.length < state.orbs.length) {
      renderOrbs.push({
        x: 0,
        y: 0,
        angle: 0,
        rollPhase: 0,
        radius: ORB_RADIUS,
        color: 0,
        special: 0,
        insertFlash: 0,
      });
    }
    renderOrbs.length = state.orbs.length;

    let headS = 0;
    for (let i = 0; i < state.orbs.length; i++) {
      const o = state.orbs[i];
      const interpS = o.prevS + (o.s - o.prevS) * a;
      if (interpS > headS) headS = interpS;
      sampleTrack(track, interpS, tmpSample);
      const ro = renderOrbs[i];
      ro.x = tmpSample.x;
      ro.y = tmpSample.y;
      ro.angle = tmpSample.angle;
      ro.rollPhase = interpS / ORB_RADIUS;
      ro.radius = ORB_RADIUS;
      ro.color = o.color;
      ro.special = o.special;
      ro.insertFlash = o.insertFlash;
    }

    // 2. Летящие снаряды
    while (renderShots.length < state.shots.length) {
      renderShots.push({ x: 0, y: 0, vx: 0, vy: 0, radius: ORB_RADIUS, color: 0, special: 0 });
    }
    renderShots.length = state.shots.length;
    for (let i = 0; i < state.shots.length; i++) {
      const s = state.shots[i];
      const rs = renderShots[i];
      rs.x = s.prevX + (s.x - s.prevX) * a;
      rs.y = s.prevY + (s.y - s.prevY) * a;
      rs.vx = s.vx;
      rs.vy = s.vy;
      rs.radius = ORB_RADIUS;
      rs.color = s.color;
      rs.special = s.special;
    }

    // 3. Взрывы и комбо-кольца
    while (renderBursts.length < state.bursts.length) {
      renderBursts.push({ x: 0, y: 0, color: 0, special: 0, age: 0, radius: 24, combo: 1 });
    }
    renderBursts.length = state.bursts.length;
    for (let i = 0; i < state.bursts.length; i++) {
      const b = state.bursts[i];
      const rb = renderBursts[i];
      rb.x = b.x;
      rb.y = b.y;
      rb.color = b.color;
      rb.special = b.special;
      rb.age = b.age;
      rb.radius = b.radius;
      rb.combo = b.combo;
    }

    const cleared = Math.max(0, bp.totalOrbs - (state.remainingToSpawn + state.orbs.length));
    const progress = bp.totalOrbs > 0 ? Math.max(0, Math.min(1, cleared / bp.totalOrbs)) : 1;
    const headRatio = track.totalLength > 0 ? headS / track.totalLength : 0;
    const skullDanger = Math.max(0, Math.min(1, (headRatio - 0.7) / 0.3));
    const aimEnd = computeAimEndpoint(state);

    return {
      width: VIEW_WIDTH,
      height: VIEW_HEIGHT,
      tick: state.tick,
      alpha: a,
      levelIndex: state.levelIndex,
      levelCount: LEVEL_COUNT,
      levelName: bp.name,
      colorCount: bp.colorCount,
      progress,
      score: state.score,
      combo: state.combo,
      comboTimer: state.comboTimer / COMBO_DISPLAY_DURATION,
      slowTimer: state.slowTimer / SLOW_DURATION,
      reverseTimer: state.reverseTimer / REVERSE_DURATION,
      outcome: state.outcome,
      isTouch: state.shooter.isTouch,
      trackPoints: track.trackPoints,
      trackLength: track.totalLength,
      portalX: track.portalX,
      portalY: track.portalY,
      portalAngle: track.portalAngle,
      skullX: track.skullX,
      skullY: track.skullY,
      skullAngle: track.skullAngle,
      skullDanger,
      shooter: {
        x: bp.shooterX,
        y: bp.shooterY,
        angle: state.shooter.angle,
        recoil: state.shooter.recoil,
        currentColor: state.shooter.currentColor,
        nextColor: state.shooter.nextColor,
        currentSpecial: state.shooter.currentSpecial,
        aimEndX: aimEnd.x,
        aimEndY: aimEnd.y,
        swapX: bp.shooterX,
        swapY: bp.shooterY,
        swapRadius: SWAP_ZONE_RADIUS,
      },
      orbs: renderOrbs,
      shots: renderShots,
      bursts: renderBursts,
    };
  };

  return {
    meta,

    init(canvas: HTMLCanvasElement, audioCtx: AudioContext | null): void {
      renderer.init(canvas);
      if (!options?.audio) {
        audio = createJadeAudio(audioCtx);
      }
      initialized = true;
    },

    loadDefaultState(): void {
      loadJadeLevel(state, 0, false);
    },

    step(dt: number, input: InputSnapshot): void {
      stepJadeWorld(state, dt, input, audio);
    },

    render(alpha: number): void {
      if (!initialized) return;
      renderer.render(buildRenderFrame(alpha));
    },

    serializeState(): Uint8Array {
      return serializeJadeWorld(state);
    },

    deserializeState(bytes: Uint8Array): void {
      deserializeJadeWorld(state, bytes);
    },

    getDebugOverlayGeometry(): Float32Array {
      // Отдаём сегменты сплайн-трассы + линию прицеливания для анимации оживления в веб-плеере
      const pts = state.track.trackPoints;
      const segCount = Math.max(0, (pts.length >>> 1) - 1);
      const aim = computeAimEndpoint(state);
      const bp = state.track.blueprint;
      const out = new Float32Array((segCount + 1) * 4);
      let o = 0;
      for (let i = 0; i < segCount; i++) {
        out[o++] = pts[i * 2];
        out[o++] = pts[i * 2 + 1];
        out[o++] = pts[(i + 1) * 2];
        out[o++] = pts[(i + 1) * 2 + 1];
      }
      out[o++] = bp.shooterX;
      out[o++] = bp.shooterY;
      out[o++] = aim.x;
      out[o++] = aim.y;
      return out;
    },

    getStatusOverlay(): CartridgeStatusOverlay | null {
      if (state.outcome === JADE_LEVEL_WON) {
        return {
          title: `Temple ${state.levelIndex + 1} Cleared!`,
          subtitle: `${state.track.blueprint.name} mastered · Score ${state.score}`,
          actionLabel: `Next Level (${state.levelIndex + 2}/${LEVEL_COUNT})`,
        };
      }
      if (state.outcome === JADE_ALL_WON) {
        return {
          title: 'All 12 Temples Cleared!',
          subtitle: `The Jade Serpent is vanquished · Final Score ${state.score}`,
          actionLabel: 'Play Again (Enter)',
        };
      }
      if (state.outcome === JADE_LOST) {
        return {
          title: 'The Skull Awakened',
          subtitle: `Orbs reached the Golden Skull on Temple ${state.levelIndex + 1}/${LEVEL_COUNT}.`,
          actionLabel: 'Retry Level (R)',
        };
      }
      return null;
    },

    onStatusAction(): void {
      if (state.outcome === JADE_LEVEL_WON) {
        loadJadeLevel(state, state.levelIndex + 1, true);
      } else if (state.outcome === JADE_ALL_WON) {
        loadJadeLevel(state, 0, false);
      } else {
        loadJadeLevel(state, state.levelIndex, false);
      }
    },

    onRestart(): void {
      loadJadeLevel(state, state.levelIndex, false);
    },
  };
}
