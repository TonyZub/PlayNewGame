/**
 * Полная детерминированная побитовая сериализация состояния Jade Serpent
 * через BitWriter / BitReader (@playnewgame/cartridge-core).
 * Размер сырого снапшота: ~0.25–0.9 КБ (при бюджете <= 4 КБ / 8 КБ).
 */

import { BitReader, BitWriter } from '@playnewgame/cartridge-core';
import {
  COMBO_DISPLAY_DURATION,
  MAX_BURSTS,
  MAX_CHAIN_ORBS,
  MAX_SHOTS,
  REVERSE_DURATION,
  SHOT_COOLDOWN,
  SLOW_DURATION,
  STATE_VERSION,
} from './constants';
import { getCompiledTrack } from './levels';
import type { JadeWorldState } from './state';

/**
 * Сериализует полное состояние мира в компактный Uint8Array.
 */
export function serializeJadeWorld(state: JadeWorldState): Uint8Array {
  const w = new BitWriter(512);

  // Заголовок и глобальное состояние
  w.writeBits(STATE_VERSION, 8);
  w.writeBits(state.levelIndex & 0x0f, 4);
  w.writeBits(state.tick >>> 0, 32);
  w.writeBits(state.rng.state >>> 0, 32);
  w.writeBits(state.outcome & 3, 2);
  w.writeBits(state.score & 0xffffff, 24);
  w.writeBits(state.combo & 0x0f, 4);
  w.writeFixed(state.comboTimer, 0, COMBO_DISPLAY_DURATION, 8);
  w.writeBits(state.remainingToSpawn & 0x1ff, 9);
  w.writeBits(state.spawnedCount & 0x1ff, 9);
  w.writeFixed(state.slowTimer, 0, SLOW_DURATION, 8);
  w.writeFixed(state.reverseTimer, 0, REVERSE_DURATION, 8);

  // Пушка-идол
  const sh = state.shooter;
  w.writeFixed(sh.angle, -Math.PI, Math.PI, 11);
  w.writeFixed(sh.recoil, 0, 1, 8);
  w.writeFixed(sh.cooldown, 0, SHOT_COOLDOWN, 8);
  w.writeBits(sh.currentColor & 7, 3);
  w.writeBits(sh.nextColor & 7, 3);
  w.writeBits(sh.currentSpecial & 3, 2);
  w.writeBool(sh.fireHeldPrev);
  w.writeBool(sh.swapHeldPrev);
  w.writeBool(sh.touchAiming);
  w.writeBool(sh.pointerAimActive);
  w.writeBool(sh.isTouch);
  w.writeFixed(sh.touchStartX, 0, 1, 12);
  w.writeFixed(sh.touchStartY, 0, 1, 12);
  w.writeFixed(sh.lastPointerX, 0, 1, 12);
  w.writeFixed(sh.lastPointerY, 0, 1, 12);

  // Цепочка шаров
  const orbCount = Math.min(state.orbs.length, MAX_CHAIN_ORBS);
  w.writeBits(orbCount, 8);
  for (let i = 0; i < orbCount; i++) {
    const o = state.orbs[i];
    w.writeFloat32(o.s);
    w.writeFloat32(o.prevS);
    w.writeBits(o.color & 7, 3);
    w.writeBits(o.special & 3, 2);
    w.writeFixed(o.insertFlash, 0, 1, 8);
  }

  // Летящие снаряды
  const shotCount = Math.min(state.shots.length, MAX_SHOTS);
  w.writeBits(shotCount, 4);
  for (let i = 0; i < shotCount; i++) {
    const s = state.shots[i];
    w.writeFloat32(s.x);
    w.writeFloat32(s.y);
    w.writeFloat32(s.prevX);
    w.writeFloat32(s.prevY);
    w.writeFloat32(s.vx);
    w.writeFloat32(s.vy);
    w.writeBits(s.color & 7, 3);
    w.writeBits(s.special & 3, 2);
  }

  // Активные эффекты взрывов/комбо
  const burstCount = Math.min(state.bursts.length, MAX_BURSTS);
  w.writeBits(burstCount, 5);
  for (let i = 0; i < burstCount; i++) {
    const b = state.bursts[i];
    w.writeFloat32(b.x);
    w.writeFloat32(b.y);
    w.writeFloat32(b.radius);
    w.writeBits(b.color & 7, 3);
    w.writeBits(b.special & 3, 2);
    w.writeFixed(b.age, 0, 1, 8);
    w.writeBits(b.combo & 0x0f, 4);
  }

  return w.toUint8Array();
}

/**
 * Восстанавливает состояние мира из бинарного снапшота.
 */
export function deserializeJadeWorld(state: JadeWorldState, bytes: Uint8Array): void {
  const r = new BitReader(bytes);

  const version = r.readBits(8);
  if (version !== STATE_VERSION) {
    throw new Error(`Unsupported Jade Serpent state version: ${version}`);
  }

  const levelIndex = r.readBits(4);
  state.levelIndex = levelIndex;
  state.track = getCompiledTrack(levelIndex);

  state.tick = r.readBits(32) >>> 0;
  state.rng.state = r.readBits(32) >>> 0;
  state.outcome = r.readBits(2);
  state.score = r.readBits(24) >>> 0;
  state.combo = r.readBits(4);
  state.comboTimer = r.readFixed(0, COMBO_DISPLAY_DURATION, 8);
  state.remainingToSpawn = r.readBits(9);
  state.spawnedCount = r.readBits(9);
  state.slowTimer = r.readFixed(0, SLOW_DURATION, 8);
  state.reverseTimer = r.readFixed(0, REVERSE_DURATION, 8);

  const sh = state.shooter;
  sh.angle = r.readFixed(-Math.PI, Math.PI, 11);
  sh.recoil = r.readFixed(0, 1, 8);
  sh.cooldown = r.readFixed(0, SHOT_COOLDOWN, 8);
  sh.currentColor = r.readBits(3);
  sh.nextColor = r.readBits(3);
  sh.currentSpecial = r.readBits(2);
  sh.fireHeldPrev = r.readBool();
  sh.swapHeldPrev = r.readBool();
  sh.touchAiming = r.readBool();
  sh.pointerAimActive = r.readBool();
  sh.isTouch = r.readBool();
  sh.touchStartX = r.readFixed(0, 1, 12);
  sh.touchStartY = r.readFixed(0, 1, 12);
  sh.lastPointerX = r.readFixed(0, 1, 12);
  sh.lastPointerY = r.readFixed(0, 1, 12);

  const orbCount = r.readBits(8);
  state.orbs.length = 0;
  for (let i = 0; i < orbCount; i++) {
    state.orbs.push({
      s: r.readFloat32(),
      prevS: r.readFloat32(),
      color: r.readBits(3),
      special: r.readBits(2),
      insertFlash: r.readFixed(0, 1, 8),
    });
  }

  const shotCount = r.readBits(4);
  state.shots.length = 0;
  for (let i = 0; i < shotCount; i++) {
    state.shots.push({
      x: r.readFloat32(),
      y: r.readFloat32(),
      prevX: r.readFloat32(),
      prevY: r.readFloat32(),
      vx: r.readFloat32(),
      vy: r.readFloat32(),
      color: r.readBits(3),
      special: r.readBits(2),
    });
  }

  const burstCount = r.readBits(5);
  state.bursts.length = 0;
  for (let i = 0; i < burstCount; i++) {
    state.bursts.push({
      x: r.readFloat32(),
      y: r.readFloat32(),
      radius: r.readFloat32(),
      color: r.readBits(3),
      special: r.readBits(2),
      age: r.readFixed(0, 1, 8),
      combo: r.readBits(4),
    });
  }
}
