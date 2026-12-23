/**
 * Полная детерминированная побитовая сериализация состояния Lamplight Pursuit
 * через BitWriter / BitReader (@playnewgame/cartridge-core).
 * Размер сырого снапшота: ~1.0–1.3 КБ (при бюджете <= 4 КБ / 8 КБ).
 */

import { BitReader, BitWriter } from '@playnewgame/cartridge-core';
import {
  COYOTE_TIME,
  JUMP_BUFFER_TIME,
  LIMB_NODES,
  MAX_PATH_LEN,
  STATE_VERSION,
  TAIL_NODES,
  WALL_JUMP_LOCK,
} from './constants';
import { buildMineLevel } from './level';
import { STALKER_JUMP } from './render-types';
import { createEmptyStalker, type VerletChainState, type WorldState } from './state';

function writeVerlet(w: BitWriter, chain: VerletChainState): void {
  const len = chain.pos.length;
  for (let i = 0; i < len; i++) {
    w.writeFloat32(chain.pos[i]);
    w.writeFloat32(chain.prev[i]);
  }
}

function readVerlet(r: BitReader, chain: VerletChainState): void {
  const len = chain.pos.length;
  for (let i = 0; i < len; i++) {
    chain.pos[i] = r.readFloat32();
    chain.prev[i] = r.readFloat32();
  }
}

/**
 * Сериализует полное состояние симуляции в компактный Uint8Array.
 */
export function serializeWorld(state: WorldState): Uint8Array {
  const w = new BitWriter(1280);

  // Заголовок и глобальные счётчики
  w.writeBits(STATE_VERSION, 8);
  w.writeBits(state.layoutSeed >>> 0, 32);
  w.writeBits(state.tick >>> 0, 32);
  w.writeBits(state.rng.state >>> 0, 32);
  w.writeBits(state.outcome & 3, 2);
  w.writeFixed(state.beaconLit, 0, 1, 8);
  w.writeBits(state.flaskMask & 0xffff, 16);

  // Разрушаемые баррикады
  const bCount = state.barricadeIntact.length;
  w.writeBits(bCount, 4);
  for (let i = 0; i < bCount; i++) {
    w.writeFixed(state.barricadeIntact[i], 0, 1, 8);
  }

  // Камера
  w.writeFloat32(state.camera.x);
  w.writeFloat32(state.camera.y);
  w.writeFloat32(state.camera.prevX);
  w.writeFloat32(state.camera.prevY);

  // Герой
  const h = state.hero;
  w.writeFloat32(h.x);
  w.writeFloat32(h.y);
  w.writeFloat32(h.prevX);
  w.writeFloat32(h.prevY);
  w.writeFloat32(h.vx);
  w.writeFloat32(h.vy);
  w.writeFloat32(h.stepSoundAcc);

  w.writeBool(h.facing >= 0);
  w.writeBool(h.onGround);
  w.writeBits((h.wallSlide + 1) & 3, 2);
  w.writeBool(h.jumpHeldPrev);
  w.writeBool(h.lanternFocused);
  w.writeBool(h.pointerAimActive);

  w.writeFixed(h.coyoteTimer, 0, COYOTE_TIME, 8);
  w.writeFixed(h.jumpBufferTimer, 0, JUMP_BUFFER_TIME, 8);
  w.writeFixed(h.wallJumpLockTimer, 0, WALL_JUMP_LOCK, 8);
  w.writeFixed(h.runPhase, 0, 1, 10);
  w.writeFixed(h.lanternAngle, -Math.PI, Math.PI, 11);
  w.writeFixed(h.oil, 0, 1, 12);
  w.writeFixed(h.flicker, 0, 1, 8);
  w.writeFixed(h.lastPointerX, 0, 1, 12);
  w.writeFixed(h.lastPointerY, 0, 1, 12);

  // Преследователи
  const sCount = state.stalkers.length;
  w.writeBits(sCount, 4);
  for (let i = 0; i < sCount; i++) {
    const s = state.stalkers[i];
    w.writeFloat32(s.x);
    w.writeFloat32(s.y);
    w.writeFloat32(s.prevX);
    w.writeFloat32(s.prevY);
    w.writeFloat32(s.vx);
    w.writeFloat32(s.vy);

    w.writeBool(s.facing >= 0);
    w.writeBits(s.mode & 3, 2);
    w.writeFixed(s.blindness, 0, 1, 8);
    w.writeFixed(s.hissCooldown, 0, 2, 8);
    w.writeFixed(s.repathTimer, 0, 1, 8);

    w.writeBits(s.currentNode & 0x3ff, 10);
    w.writeBits(s.targetNode & 0x3ff, 10);
    w.writeBits((s.activeEdge + 1) & 0xfff, 12);
    w.writeBits(Math.min(255, Math.max(0, s.stuckTicks | 0)), 8);
    w.writeBits((s.avoidEdge + 1) & 0xfff, 12);
    w.writeFixed(s.avoidTimer, 0, 3, 8);

    const pathLen = Math.min(s.pathLen, MAX_PATH_LEN);
    w.writeBits(pathLen, 5);
    w.writeBits(Math.min(s.pathIdx, pathLen), 5);
    for (let k = 0; k < pathLen; k++) {
      w.writeBits(s.path[k] & 0x3ff, 10);
    }

    const inJump = s.mode === STALKER_JUMP;
    w.writeBool(inJump);
    if (inJump) {
      w.writeFloat32(s.jumpT);
      w.writeFloat32(s.jumpDuration);
      w.writeFloat32(s.jumpStartX);
      w.writeFloat32(s.jumpStartY);
      w.writeFloat32(s.jumpEndX);
      w.writeFloat32(s.jumpEndY);
      w.writeFloat32(s.jumpApexY);
    }

    writeVerlet(w, s.tail);
    writeVerlet(w, s.limbs);
  }

  return w.toUint8Array();
}

/**
 * Восстанавливает состояние мира из бинарного снапшота.
 * Возвращает true, если изменился layoutSeed (требуется перестроить граф навигации).
 */
export function deserializeWorld(state: WorldState, bytes: Uint8Array): boolean {
  const r = new BitReader(bytes);

  const version = r.readBits(8);
  if (version !== STATE_VERSION) {
    throw new Error(`Unsupported Lamplight Pursuit state version: ${version}`);
  }

  const seed = r.readBits(32) >>> 0;
  const layoutChanged = seed !== state.layoutSeed;
  if (layoutChanged) {
    state.layoutSeed = seed;
    state.level = buildMineLevel(seed);
  }

  state.tick = r.readBits(32) >>> 0;
  state.rng.state = r.readBits(32) >>> 0;
  state.outcome = r.readBits(2);
  state.beaconLit = r.readFixed(0, 1, 8);
  state.flaskMask = r.readBits(16);

  const bCount = r.readBits(4);
  if (state.barricadeIntact.length !== bCount) {
    state.barricadeIntact = new Float32Array(bCount);
  }
  for (let i = 0; i < bCount; i++) {
    state.barricadeIntact[i] = r.readFixed(0, 1, 8);
  }

  state.camera.x = r.readFloat32();
  state.camera.y = r.readFloat32();
  state.camera.prevX = r.readFloat32();
  state.camera.prevY = r.readFloat32();

  const h = state.hero;
  h.x = r.readFloat32();
  h.y = r.readFloat32();
  h.prevX = r.readFloat32();
  h.prevY = r.readFloat32();
  h.vx = r.readFloat32();
  h.vy = r.readFloat32();
  h.stepSoundAcc = r.readFloat32();

  h.facing = r.readBool() ? 1 : -1;
  h.onGround = r.readBool();
  h.wallSlide = r.readBits(2) - 1;
  h.jumpHeldPrev = r.readBool();
  h.lanternFocused = r.readBool();
  h.pointerAimActive = r.readBool();

  h.coyoteTimer = r.readFixed(0, COYOTE_TIME, 8);
  h.jumpBufferTimer = r.readFixed(0, JUMP_BUFFER_TIME, 8);
  h.wallJumpLockTimer = r.readFixed(0, WALL_JUMP_LOCK, 8);
  h.runPhase = r.readFixed(0, 1, 10);
  h.lanternAngle = r.readFixed(-Math.PI, Math.PI, 11);
  h.oil = r.readFixed(0, 1, 12);
  h.flicker = r.readFixed(0, 1, 8);
  h.lastPointerX = r.readFixed(0, 1, 12);
  h.lastPointerY = r.readFixed(0, 1, 12);

  const sCount = r.readBits(4);
  while (state.stalkers.length < sCount) {
    state.stalkers.push(createEmptyStalker(state.stalkers.length));
  }
  state.stalkers.length = sCount;

  for (let i = 0; i < sCount; i++) {
    const s = state.stalkers[i];
    s.id = i;
    s.x = r.readFloat32();
    s.y = r.readFloat32();
    s.prevX = r.readFloat32();
    s.prevY = r.readFloat32();
    s.vx = r.readFloat32();
    s.vy = r.readFloat32();

    s.facing = r.readBool() ? 1 : -1;
    s.mode = r.readBits(2);
    s.blindness = r.readFixed(0, 1, 8);
    s.hissCooldown = r.readFixed(0, 2, 8);
    s.repathTimer = r.readFixed(0, 1, 8);

    s.currentNode = r.readBits(10);
    s.targetNode = r.readBits(10);
    s.activeEdge = r.readBits(12) - 1;
    s.stuckTicks = r.readBits(8);
    s.avoidEdge = r.readBits(12) - 1;
    s.avoidTimer = r.readFixed(0, 3, 8);

    s.pathLen = r.readBits(5);
    s.pathIdx = r.readBits(5);
    s.path.fill(0);
    for (let k = 0; k < s.pathLen; k++) {
      s.path[k] = r.readBits(10);
    }

    const inJump = r.readBool();
    if (inJump) {
      s.jumpT = r.readFloat32();
      s.jumpDuration = r.readFloat32();
      s.jumpStartX = r.readFloat32();
      s.jumpStartY = r.readFloat32();
      s.jumpEndX = r.readFloat32();
      s.jumpEndY = r.readFloat32();
      s.jumpApexY = r.readFloat32();
    } else {
      s.jumpT = 0;
      s.jumpDuration = 0;
      s.jumpStartX = 0;
      s.jumpStartY = 0;
      s.jumpEndX = 0;
      s.jumpEndY = 0;
      s.jumpApexY = 0;
    }

    if (s.tail.pos.length !== TAIL_NODES * 2) {
      s.tail.pos = new Float32Array(TAIL_NODES * 2);
      s.tail.prev = new Float32Array(TAIL_NODES * 2);
    }
    if (s.limbs.pos.length !== LIMB_NODES * 2) {
      s.limbs.pos = new Float32Array(LIMB_NODES * 2);
      s.limbs.prev = new Float32Array(LIMB_NODES * 2);
    }
    readVerlet(r, s.tail);
    readVerlet(r, s.limbs);
  }

  return layoutChanged;
}
