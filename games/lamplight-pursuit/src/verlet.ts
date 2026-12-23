/**
 * Детерминированная Verlet-цепочка для хвостов и конечностей теневых преследователей.
 * Все координаты квантованы в Math.fround для побайтового детерминизма после квиксейва.
 */

import { LIMB_NODES, LIMB_REACH, STALKER_RADIUS, TAIL_NODES, TAIL_SEG_LEN } from './constants';
import { STALKER_BLINDED, STALKER_JUMP } from './render-types';
import type { StalkerState } from './state';

/**
 * Инициализирует хвост и конечности преследователя в естественной динамичной позе.
 */
export function resetStalkerVerlet(
  stalker: StalkerState,
  tailDirX: number,
  tailDirY: number,
): void {
  const len = Math.hypot(tailDirX, tailDirY) || 1;
  const nx = tailDirX / len;
  const ny = tailDirY / len;

  for (let i = 0; i < TAIL_NODES; i++) {
    const px = Math.fround(stalker.x + nx * i * TAIL_SEG_LEN);
    const py = Math.fround(stalker.y + ny * i * TAIL_SEG_LEN + Math.sin(i * 0.7) * 3);
    stalker.tail.pos[i * 2] = px;
    stalker.tail.pos[i * 2 + 1] = py;
    stalker.tail.prev[i * 2] = Math.fround(px - stalker.vx * 0.014);
    stalker.tail.prev[i * 2 + 1] = Math.fround(py - stalker.vy * 0.014);
  }

  for (let i = 0; i < LIMB_NODES; i++) {
    const side = i % 2 === 0 ? -1 : 1;
    const rank = i < 2 ? 1 : -1;
    const lx = Math.fround(stalker.x + stalker.facing * rank * 14 + side * 8);
    const ly = Math.fround(stalker.y + STALKER_RADIUS * 0.9 + (i < 2 ? 4 : -4));
    stalker.limbs.pos[i * 2] = lx;
    stalker.limbs.pos[i * 2 + 1] = ly;
    stalker.limbs.prev[i * 2] = lx;
    stalker.limbs.prev[i * 2 + 1] = ly;
  }
}

/**
 * Один шаг детерминированной симуляции хвоста и конечностей (Verlet + ограничения длины).
 */
export function stepStalkerVerlet(
  stalker: StalkerState,
  tick: number,
  heroX: number,
  heroY: number,
  dt: number,
): void {
  const tailPos = stalker.tail.pos;
  const tailPrev = stalker.tail.prev;
  const damping = 0.86;
  const dtSq = dt * dt;

  // Корень хвоста закреплён сзади корпуса преследователя
  const anchorX = Math.fround(stalker.x - stalker.facing * 8);
  const anchorY = Math.fround(stalker.y + 2);
  tailPos[0] = anchorX;
  tailPos[1] = anchorY;
  tailPrev[0] = anchorX;
  tailPrev[1] = anchorY;

  const blindJitter = stalker.mode === STALKER_BLINDED ? 160 : 48;

  for (let i = 1; i < TAIL_NODES; i++) {
    const idx = i * 2;
    const cx = tailPos[idx];
    const cy = tailPos[idx + 1];
    const vx = (cx - tailPrev[idx]) * damping;
    const vy = (cy - tailPrev[idx + 1]) * damping;

    const wave = Math.sin(tick * 0.22 + stalker.id * 1.9 + i * 0.85);
    const ax = -stalker.facing * 120 + wave * blindJitter;
    const ay = (stalker.mode === STALKER_JUMP ? 90 : 180) + Math.cos(tick * 0.17 + i) * 40;

    tailPrev[idx] = cx;
    tailPrev[idx + 1] = cy;
    tailPos[idx] = Math.fround(cx + vx + ax * dtSq);
    tailPos[idx + 1] = Math.fround(cy + vy + ay * dtSq);
  }

  // 3 итерации жёсткого ограничения длины сегментов хвоста
  for (let iter = 0; iter < 3; iter++) {
    tailPos[0] = anchorX;
    tailPos[1] = anchorY;
    for (let i = 1; i < TAIL_NODES; i++) {
      const i0 = (i - 1) * 2;
      const i1 = i * 2;
      const dx = tailPos[i1] - tailPos[i0];
      const dy = tailPos[i1 + 1] - tailPos[i0 + 1];
      const dist = Math.hypot(dx, dy);
      if (dist > 1e-4) {
        const diff = (dist - TAIL_SEG_LEN) / dist;
        if (i === 1) {
          tailPos[i1] = Math.fround(tailPos[i1] - dx * diff);
          tailPos[i1 + 1] = Math.fround(tailPos[i1 + 1] - dy * diff);
        } else {
          const half = diff * 0.5;
          tailPos[i0] = Math.fround(tailPos[i0] + dx * half);
          tailPos[i0 + 1] = Math.fround(tailPos[i0 + 1] + dy * half);
          tailPos[i1] = Math.fround(tailPos[i1] - dx * half);
          tailPos[i1 + 1] = Math.fround(tailPos[i1 + 1] - dy * half);
        }
      }
    }
  }

  // 4 конечности (лапы/когти): передние тянутся по движению/к герою, задние отталкиваются
  const limbPos = stalker.limbs.pos;
  const limbPrev = stalker.limbs.prev;
  const toHeroX = heroX - stalker.x;
  const toHeroY = heroY - stalker.y;
  const toHeroDist = Math.hypot(toHeroX, toHeroY) || 1;
  const hDirX = toHeroX / toHeroDist;
  const hDirY = toHeroY / toHeroDist;

  for (let i = 0; i < LIMB_NODES; i++) {
    const idx = i * 2;
    const phase = tick * 0.28 + stalker.id * 1.3 + i * 1.57;
    const stride = stalker.mode === STALKER_JUMP ? 0.35 : 1;
    let tx: number;
    let ty: number;

    if (stalker.mode === STALKER_BLINDED) {
      // При ослеплении конечности закрывают морду / сжимаются
      const spread = (i - 1.5) * 7;
      tx = stalker.x + stalker.facing * 10 + Math.cos(phase) * 4;
      ty = stalker.y - 6 + spread;
    } else if (i < 2) {
      // Передние когти
      const sign = i === 0 ? -1 : 1;
      tx =
        stalker.x +
        (stalker.mode === STALKER_JUMP ? hDirX * 22 : stalker.facing * 16) +
        Math.cos(phase) * 9 * stride;
      ty =
        stalker.y +
        (stalker.mode === STALKER_JUMP ? hDirY * 14 + sign * 8 : 13 + Math.sin(phase) * 6 * stride);
    } else {
      // Задние лапы
      const sign = i === 2 ? -1 : 1;
      tx = stalker.x - stalker.facing * 14 + Math.cos(phase + sign) * 8 * stride;
      ty = stalker.y + (stalker.mode === STALKER_JUMP ? 10 : 16) + Math.sin(phase) * 5 * stride;
    }

    const cx = limbPos[idx];
    const cy = limbPos[idx + 1];
    const vx = (cx - limbPrev[idx]) * 0.72;
    const vy = (cy - limbPrev[idx + 1]) * 0.72;

    limbPrev[idx] = cx;
    limbPrev[idx + 1] = cy;

    let nx = cx + vx + (tx - cx) * 0.32;
    let ny = cy + vy + (ty - cy) * 0.32;

    // Ограничиваем радиус вылета конечности вокруг корпуса
    const dx = nx - stalker.x;
    const dy = ny - stalker.y;
    const d = Math.hypot(dx, dy);
    if (d > LIMB_REACH) {
      const k = LIMB_REACH / d;
      nx = stalker.x + dx * k;
      ny = stalker.y + dy * k;
    }

    limbPos[idx] = Math.fround(nx);
    limbPos[idx + 1] = Math.fround(ny);
  }
}
