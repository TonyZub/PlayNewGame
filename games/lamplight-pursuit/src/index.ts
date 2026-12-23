/**
 * Точка входа картриджа №1 — Lamplight Pursuit.
 * Реализует контракт CartridgeGame (@playnewgame/cartridge-core).
 */

import type { CartridgeGame, CartridgeMeta, InputSnapshot } from '@playnewgame/cartridge-core';
import { replanStalker, setupShowcaseStalkers, stepStalkers } from './ai';
import { createLamplightAudio, createNoopAudio, type GameAudio } from './audio-adapter';
import {
  DEFAULT_LAYOUT_SEED,
  DEFAULT_RNG_SEED,
  HERO_HALF_H,
  HERO_HALF_W,
  STALKER_RADIUS,
  STATE_VERSION,
  VIEW_HEIGHT,
  VIEW_WIDTH,
  snapFixed,
} from './constants';
import { buildMineNavGraph, buildNavDebugOverlay, type NavGraph } from './nav-adapter';
import { createLamplightRenderer } from './render';
import { getLanternOrigin, getLanternParams, stepCamera, stepHero } from './physics';
import {
  OUTCOME_PLAYING,
  type LamplightRenderFrame,
  type LamplightRenderer,
  type RenderFlask,
  type RenderRect,
  type RenderStalker,
} from './render-types';
import { deserializeWorld, serializeWorld } from './serialize';
import { createWorldState, type WorldState } from './state';

export type {
  LamplightRenderFrame,
  LamplightRenderer,
  RenderBeacon,
  RenderFlask,
  RenderHero,
  RenderRect,
  RenderStalker,
} from './render-types';

export interface LamplightGameOptions {
  renderer?: LamplightRenderer;
  audio?: GameAudio;
}

export function createGame(options?: LamplightGameOptions): CartridgeGame {
  const meta: CartridgeMeta = {
    id: 'lamplight-pursuit',
    title: 'Lamplight Pursuit',
    version: STATE_VERSION,
    resolution: [VIEW_WIDTH, VIEW_HEIGHT],
    controlsHint:
      'A/D: Run • Space/W: Jump & Wall-Jump • Mouse: Aim Lantern • LMB/Shift: Focus • R: Reset • F9: Snap',
  };

  const state: WorldState = createWorldState(DEFAULT_LAYOUT_SEED);
  let navGraph: NavGraph = buildMineNavGraph(state.level);
  const renderer: LamplightRenderer = options?.renderer ?? createLamplightRenderer();
  let audio: GameAudio = options?.audio ?? createNoopAudio();
  let initialized = false;

  // Переиспользуемые буферы рендер-кадра (zero-alloc на 60 FPS)
  const renderSolids: RenderRect[] = [];
  const renderFlasks: RenderFlask[] = [];
  const renderStalkers: RenderStalker[] = [];

  const syncRenderBuffers = (): void => {
    renderSolids.length = 0;
    for (let i = 0; i < state.level.solids.length; i++) {
      const b = state.level.solids[i];
      renderSolids.push({
        x: b.x,
        y: b.y,
        w: b.w,
        h: b.h,
        kind: b.kind,
        intact: b.barricadeIndex >= 0 ? state.barricadeIntact[b.barricadeIndex] : 1,
      });
    }

    renderFlasks.length = 0;
    for (let i = 0; i < state.level.flasks.length; i++) {
      const f = state.level.flasks[i];
      renderFlasks.push({
        x: f.x,
        y: f.y,
        collected: false,
        bobPhase: i * 1.1,
      });
    }

    renderStalkers.length = 0;
    for (let i = 0; i < state.stalkers.length; i++) {
      const s = state.stalkers[i];
      renderStalkers.push({
        x: s.x,
        y: s.y,
        vx: s.vx,
        vy: s.vy,
        radius: STALKER_RADIUS,
        facing: s.facing,
        mode: s.mode,
        blindness: s.blindness,
        eyeX: s.x,
        eyeY: s.y,
        tailPoints: s.tail.pos,
        limbPoints: s.limbs.pos,
      });
    }
  };

  const loadShowcaseDefault = (): void => {
    state.tick = 180;
    state.rng.state = DEFAULT_RNG_SEED;
    state.outcome = OUTCOME_PLAYING;
    state.beaconLit = 0;
    state.flaskMask = 0;
    state.barricadeIntact.fill(1);

    // Витринный стоп-кадр: герой в середине длинного прыжка над провалом яруса 3,
    // луч фонаря направлен назад-вниз на прыгающего преследователя #0
    const h = state.hero;
    h.x = Math.fround(735);
    h.y = Math.fround(1005);
    h.prevX = h.x;
    h.prevY = h.y;
    h.vx = Math.fround(245);
    h.vy = Math.fround(-95);
    h.facing = 1;
    h.onGround = false;
    h.wallSlide = 0;
    h.jumpHeldPrev = false;
    h.coyoteTimer = 0;
    h.jumpBufferTimer = 0;
    h.wallJumpLockTimer = 0;
    h.runPhase = snapFixed(0.35, 0, 1, 10);
    h.stepSoundAcc = 0;
    h.lanternAngle = snapFixed(2.61, -Math.PI, Math.PI, 11); // ~150 deg: назад-вниз прямо на прыгающего преследователя #0
    h.lanternFocused = true;
    h.oil = snapFixed(0.84, 0, 1, 12);
    h.flicker = snapFixed(0.95, 0, 1, 8);
    h.pointerAimActive = false;
    h.lastPointerX = snapFixed(0.5, 0, 1, 12);
    h.lastPointerY = snapFixed(0.5, 0, 1, 12);

    // Камера выстроена так, чтобы провал, герой, луч, преследователи и колба на правом уступе были в кадре 960x540
    state.camera.x = Math.fround(240);
    state.camera.y = Math.fround(820);
    state.camera.prevX = state.camera.x;
    state.camera.prevY = state.camera.y;

    setupShowcaseStalkers(state, navGraph);
    syncRenderBuffers();
  };

  loadShowcaseDefault();

  const buildRenderFrame = (alpha: number): LamplightRenderFrame => {
    const a = alpha <= 0 ? 0 : alpha >= 1 ? 1 : alpha;
    const h = state.hero;
    const hx = h.prevX + (h.x - h.prevX) * a;
    const hy = h.prevY + (h.y - h.prevY) * a;
    const camX = state.camera.prevX + (state.camera.x - state.camera.prevX) * a;
    const camY = state.camera.prevY + (state.camera.y - state.camera.prevY) * a;

    for (let i = 0; i < state.level.solids.length; i++) {
      const b = state.level.solids[i];
      if (b.barricadeIndex >= 0) {
        renderSolids[i].intact = state.barricadeIntact[b.barricadeIndex];
      }
    }

    for (let i = 0; i < state.level.flasks.length; i++) {
      renderFlasks[i].collected = (state.flaskMask & (1 << i)) !== 0;
      renderFlasks[i].bobPhase = state.tick * 0.08 + i * 1.1;
    }

    for (let i = 0; i < state.stalkers.length; i++) {
      const s = state.stalkers[i];
      const rs = renderStalkers[i];
      const sx = s.prevX + (s.x - s.prevX) * a;
      const sy = s.prevY + (s.y - s.prevY) * a;
      rs.x = sx;
      rs.y = sy;
      rs.vx = s.vx;
      rs.vy = s.vy;
      rs.facing = s.facing;
      rs.mode = s.mode;
      rs.blindness = s.blindness;
      rs.eyeX = sx + s.facing * 7;
      rs.eyeY = sy - 4;
      rs.tailPoints = s.tail.pos;
      rs.limbPoints = s.limbs.pos;
    }

    const lantern = getLanternParams(h);
    const origin = getLanternOrigin(h);
    const lx = origin.x + (hx - h.x);
    const ly = origin.y + (hy - h.y);

    return {
      width: VIEW_WIDTH,
      height: VIEW_HEIGHT,
      worldWidth: state.level.width,
      worldHeight: state.level.height,
      cameraX: camX,
      cameraY: camY,
      tick: state.tick,
      alpha: a,
      outcome: state.outcome,
      solids: renderSolids,
      hero: {
        x: hx,
        y: hy,
        vx: h.vx,
        vy: h.vy,
        halfW: HERO_HALF_W,
        halfH: HERO_HALF_H,
        facing: h.facing,
        onGround: h.onGround,
        wallSlide: h.wallSlide,
        runPhase: h.runPhase,
        lanternX: lx,
        lanternY: ly,
        lanternAngle: h.lanternAngle,
        lanternHalfCone: lantern.halfCone,
        lanternRange: lantern.range,
        oil: h.oil,
        flicker: h.flicker,
      },
      stalkers: renderStalkers,
      flasks: renderFlasks,
      beacon: {
        x: state.level.beacon.x,
        y: state.level.beacon.y,
        radius: state.level.beacon.radius,
        lit: state.beaconLit,
      },
    };
  };

  return {
    meta,

    init(canvas: HTMLCanvasElement, audioCtx: AudioContext | null): void {
      renderer.init(canvas);
      if (!options?.audio) {
        audio = createLamplightAudio(audioCtx);
      }
      initialized = true;
    },

    loadDefaultState(): void {
      loadShowcaseDefault();
    },

    step(dt: number, input: InputSnapshot): void {
      if (input.keysDown.size > 0 || input.pointerButtons !== 0) {
        audio.unlock();
      }

      if (input.keysDown.has('KeyR') && state.outcome !== OUTCOME_PLAYING) {
        loadShowcaseDefault();
        return;
      }

      if (state.outcome !== OUTCOME_PLAYING) {
        state.tick = (state.tick + 1) >>> 0;
        return;
      }

      stepHero(state, dt, input, audio);
      const danger = stepStalkers(state, navGraph, dt, audio);
      stepCamera(state, dt);
      audio.updateAmbient(state.hero.oil, danger);

      state.tick = (state.tick + 1) >>> 0;
    },

    render(alpha: number): void {
      if (!initialized) return;
      renderer.render(buildRenderFrame(alpha));
    },

    serializeState(): Uint8Array {
      return serializeWorld(state);
    },

    deserializeState(bytes: Uint8Array): void {
      const layoutChanged = deserializeWorld(state, bytes);
      if (layoutChanged) {
        navGraph = buildMineNavGraph(state.level);
      }
      syncRenderBuffers();
    },

    getDebugOverlayGeometry(): Float32Array {
      return buildNavDebugOverlay(
        navGraph,
        state.camera.x,
        state.camera.y,
        VIEW_WIDTH,
        VIEW_HEIGHT,
        state.stalkers,
      );
    },
  };
}

export { replanStalker };
