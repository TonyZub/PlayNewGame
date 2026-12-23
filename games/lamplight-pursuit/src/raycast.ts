/**
 * Детерминированный 2D-рейкаст по AABB для проверки видимости луча фонаря
 * (ослепление преследователей и сжигание баррикад без утечки сквозь стены).
 */

import { isSolidActive, type SolidBlock } from './level';
import { SOLID_BARRICADE } from './render-types';

/**
 * Проверяет пересечение отрезка (x0, y0) -> (x1, y1) с AABB [rx, rx+rw] x [ry, ry+rh].
 * Возвращает параметр t в [0, 1] ближайшего попадания или -1, если пересечения нет.
 */
export function segmentAabbHit(
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  rx: number,
  ry: number,
  rw: number,
  rh: number,
): number {
  const dx = x1 - x0;
  const dy = y1 - y0;
  let tMin = 0;
  let tMax = 1;

  if (Math.abs(dx) < 1e-6) {
    if (x0 < rx || x0 > rx + rw) return -1;
  } else {
    const invDx = 1 / dx;
    let t1 = (rx - x0) * invDx;
    let t2 = (rx + rw - x0) * invDx;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
    }
    if (t1 > tMin) tMin = t1;
    if (t2 < tMax) tMax = t2;
    if (tMin > tMax) return -1;
  }

  if (Math.abs(dy) < 1e-6) {
    if (y0 < ry || y0 > ry + rh) return -1;
  } else {
    const invDy = 1 / dy;
    let t1 = (ry - y0) * invDy;
    let t2 = (ry + rh - y0) * invDy;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
    }
    if (t1 > tMin) tMin = t1;
    if (t2 < tMax) tMax = t2;
    if (tMin > tMax) return -1;
  }

  return tMin >= 0 && tMin <= 1 ? tMin : -1;
}

/**
 * Возвращает true, если между точками (x0, y0) и (x1, y1) нет активных преград.
 */
export function hasLineOfSight(
  solids: readonly SolidBlock[],
  barricadeIntact: Float32Array,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  ignoreBarricadeIndex = -1,
): boolean {
  for (let i = 0; i < solids.length; i++) {
    const b = solids[i];
    if (b.barricadeIndex === ignoreBarricadeIndex && ignoreBarricadeIndex >= 0) continue;
    if (!isSolidActive(b, barricadeIntact)) continue;
    if (segmentAabbHit(x0, y0, x1, y1, b.x, b.y, b.w, b.h) >= 0) {
      return false;
    }
  }
  return true;
}

/**
 * Нормализует разницу углов в диапазон [-PI, PI].
 */
export function angleDiff(a: number, b: number): number {
  let d = a - b;
  const twoPi = Math.PI * 2;
  while (d > Math.PI) d -= twoPi;
  while (d < -Math.PI) d += twoPi;
  return d;
}

/**
 * Возвращает интенсивность освещённости точки (tx, ty) лучом фонаря в [0, 1].
 * 0 — вне конуса/дальности или перекрыта стеной; > 0 — точка под прямым лучом.
 */
export function sampleLanternExposure(
  solids: readonly SolidBlock[],
  barricadeIntact: Float32Array,
  originX: number,
  originY: number,
  beamAngle: number,
  halfCone: number,
  range: number,
  oil: number,
  tx: number,
  ty: number,
): number {
  if (oil <= 0.01 || range <= 1) return 0;
  const dx = tx - originX;
  const dy = ty - originY;
  const distSq = dx * dx + dy * dy;
  if (distSq > range * range) return 0;
  const dist = Math.sqrt(distSq);
  if (dist < 1e-4) return 1;

  const ang = Math.atan2(dy, dx);
  const diff = Math.abs(angleDiff(ang, beamAngle));
  if (diff > halfCone) return 0;

  if (!hasLineOfSight(solids, barricadeIntact, originX, originY, tx, ty)) {
    return 0;
  }

  const angFactor = 1 - (diff / halfCone) * 0.65;
  const distFactor = 1 - (dist / range) * 0.55;
  const oilFactor = oil < 0.15 ? 0.35 + (oil / 0.15) * 0.65 : 1;
  return Math.max(0, Math.min(1, angFactor * distFactor * oilFactor));
}

/**
 * Находит индекс баррикады, на которую светит луч фонаря, либо -1.
 */
export function findLitBarricade(
  solids: readonly SolidBlock[],
  barricadeIntact: Float32Array,
  originX: number,
  originY: number,
  beamAngle: number,
  halfCone: number,
  range: number,
  oil: number,
): number {
  if (oil <= 0.02) return -1;
  let bestIdx = -1;
  let bestDistSq = range * range;

  for (let i = 0; i < solids.length; i++) {
    const b = solids[i];
    if (b.kind !== SOLID_BARRICADE || !isSolidActive(b, barricadeIntact)) continue;
    const cx = b.x + b.w * 0.5;
    const cy = b.y + b.h * 0.5;
    const dx = cx - originX;
    const dy = cy - originY;
    const distSq = dx * dx + dy * dy;
    if (distSq >= bestDistSq) continue;

    const diff = Math.abs(angleDiff(Math.atan2(dy, dx), beamAngle));
    if (diff > halfCone * 1.15) continue;

    if (hasLineOfSight(solids, barricadeIntact, originX, originY, cx, cy, b.barricadeIndex)) {
      bestDistSq = distSq;
      bestIdx = b.barricadeIndex;
    }
  }
  return bestIdx;
}
