/**
 * Динамическая 3D/2D-геометрия боевых эффектов и HUD флагманского рендера Aether Spire:
 *  - TelegraphBatch: чёткие напольные телеграфы атак (circle, line, ring, cone);
 *  - Fx3DBatch: 3D-дуги комбо-ударов и ломаные цепные молнии / лучи боссов;
 *  - packParticles: плотная упаковка частиц под GPU-инстансинг (drawArraysInstanced);
 *  - HudBatch + buildAetherHud: мировые HP-бары врагов, подсказки порталов, HUD героя
 *    (HP, Aegis, кристаллы Эфира, Dash, 1-1..3-4, биом, счёт), полоска босса снизу,
 *    16 уникальных иконок собранных реликвий и 3 карточки выбора строго по RELIC_CARD_RECTS.
 */

import type { Mat4 } from '@playnewgame/proc-kit/math3d';
import {
  RELIC_CARD_RECTS,
  type AetherRenderFrame,
  type RelicId,
  type RgbTuple,
  type TelegraphKind,
} from '../types';

export const TELEGRAPH_STRIDE_FLOATS = 12; // x, y, z, lx, ly, r, g, b, kind, progress, p2, extra
export const PARTICLE_INST_FLOATS = 9; // x, y, z, size, r, g, b, alpha, emissive
export const FX3D_STRIDE_FLOATS = 10; // x, y, z, r, g, b, a, u, v, kind
export const HUD_STRIDE_FLOATS = 10; // x, y, r, g, b, a, lx, ly, kind, extra

const TELEGRAPH_CODE: Record<TelegraphKind, number> = {
  circle: 0,
  line: 1,
  ring: 2,
  cone: 3,
};

/** Zero-alloc батч напольных телеграфов атак (y = 0.045). */
export class TelegraphBatch {
  data: Float32Array;
  vertexCount = 0;

  constructor(maxTelegraphs = 64) {
    this.data = new Float32Array(maxTelegraphs * 6 * TELEGRAPH_STRIDE_FLOATS);
  }

  clear(): void {
    this.vertexCount = 0;
  }

  private ensure(extra: number): void {
    const need = (this.vertexCount + extra) * TELEGRAPH_STRIDE_FLOATS;
    if (need <= this.data.length) return;
    const grown = new Float32Array(Math.max(need, this.data.length * 2));
    grown.set(this.data);
    this.data = grown;
  }

  private push(
    x: number,
    y: number,
    z: number,
    lx: number,
    ly: number,
    c: RgbTuple,
    kind: number,
    prog: number,
    p2: number,
  ): void {
    const o = this.vertexCount * TELEGRAPH_STRIDE_FLOATS;
    const d = this.data;
    d[o] = x;
    d[o + 1] = y;
    d[o + 2] = z;
    d[o + 3] = lx;
    d[o + 4] = ly;
    d[o + 5] = c[0];
    d[o + 6] = c[1];
    d[o + 7] = c[2];
    d[o + 8] = kind;
    d[o + 9] = prog;
    d[o + 10] = p2;
    d[o + 11] = 0;
    this.vertexCount++;
  }

  addQuad(
    p0: readonly [number, number],
    p1: readonly [number, number],
    p2: readonly [number, number],
    p3: readonly [number, number],
    u0: number,
    v0: number,
    u1: number,
    v1: number,
    c: RgbTuple,
    kind: number,
    prog: number,
    param2: number,
  ): void {
    const y = 0.045;
    this.ensure(6);
    this.push(p0[0], y, p0[1], u0, v0, c, kind, prog, param2);
    this.push(p1[0], y, p1[1], u1, v0, c, kind, prog, param2);
    this.push(p2[0], y, p2[1], u1, v1, c, kind, prog, param2);
    this.push(p0[0], y, p0[1], u0, v0, c, kind, prog, param2);
    this.push(p2[0], y, p2[1], u1, v1, c, kind, prog, param2);
    this.push(p3[0], y, p3[1], u0, v1, c, kind, prog, param2);
  }
}

export function buildTelegraphs(batch: TelegraphBatch, frame: AetherRenderFrame): void {
  batch.clear();
  const list = frame.telegraphs;
  for (let i = 0; i < list.length; i++) {
    const t = list[i];
    const code = TELEGRAPH_CODE[t.kind];
    const ca = Math.cos(t.angle);
    const sa = Math.sin(t.angle);
    if (t.kind === 'line') {
      const len = Math.max(0.2, t.radius);
      const hw = Math.max(0.18, t.width * 0.5);
      // dir = (ca, sa), perp = (-sa, ca)
      const px = -sa * hw;
      const pz = ca * hw;
      const ex = t.x + ca * len;
      const ez = t.z + sa * len;
      batch.addQuad(
        [t.x - px, t.z - pz],
        [ex - px, ez - pz],
        [ex + px, ez + pz],
        [t.x + px, t.z + pz],
        0,
        -1,
        1,
        1,
        t.color,
        code,
        t.progress,
        0,
      );
    } else {
      const r = Math.max(0.2, t.radius);
      // Поворачиваем квадрат по t.angle, чтобы конус смотрел вдоль локального +X!
      const ux = ca * r;
      const uz = sa * r;
      const vx = -sa * r;
      const vz = ca * r;
      const p2 = t.kind === 'ring' ? Math.max(0, Math.min(0.95, t.width / r)) : t.width;
      batch.addQuad(
        [t.x - ux - vx, t.z - uz - vz],
        [t.x + ux - vx, t.z + uz - vz],
        [t.x + ux + vx, t.z + uz + vz],
        [t.x - ux + vx, t.z - uz + vz],
        -1,
        -1,
        1,
        1,
        t.color,
        code,
        t.progress,
        p2,
      );
    }
  }
}

/** Упаковывает частицы кадра в плотный буфер для GPU-инстансинга (`drawArraysInstanced`). */
export function packParticleInstances(
  out: Float32Array,
  frame: AetherRenderFrame,
  maxCount: number,
): number {
  const list = frame.particles;
  const n = Math.min(list.length, maxCount);
  let o = 0;
  for (let i = 0; i < n; i++) {
    const p = list[i];
    out[o++] = p.x;
    out[o++] = p.y;
    out[o++] = p.z;
    out[o++] = p.size;
    out[o++] = p.r;
    out[o++] = p.g;
    out[o++] = p.b;
    out[o++] = p.alpha;
    out[o++] = p.emissive;
  }
  return n;
}

/** Zero-alloc батч 3D-дуг слешей и цепных молний / лучей боссов. */
export class Fx3DBatch {
  data: Float32Array;
  vertexCount = 0;

  constructor(initialVerts = 2048) {
    this.data = new Float32Array(initialVerts * FX3D_STRIDE_FLOATS);
  }

  clear(): void {
    this.vertexCount = 0;
  }

  private ensure(extra: number): void {
    const need = (this.vertexCount + extra) * FX3D_STRIDE_FLOATS;
    if (need <= this.data.length) return;
    const grown = new Float32Array(Math.max(need, this.data.length * 2));
    grown.set(this.data);
    this.data = grown;
  }

  private push(
    x: number,
    y: number,
    z: number,
    r: number,
    g: number,
    b: number,
    a: number,
    u: number,
    v: number,
    kind: number,
  ): void {
    const o = this.vertexCount * FX3D_STRIDE_FLOATS;
    const d = this.data;
    d[o] = x;
    d[o + 1] = y;
    d[o + 2] = z;
    d[o + 3] = r;
    d[o + 4] = g;
    d[o + 5] = b;
    d[o + 6] = a;
    d[o + 7] = u;
    d[o + 8] = v;
    d[o + 9] = kind;
    this.vertexCount++;
  }

  quad(
    p0: readonly [number, number, number],
    p1: readonly [number, number, number],
    p2: readonly [number, number, number],
    p3: readonly [number, number, number],
    u0: number,
    v0: number,
    u1: number,
    v1: number,
    c: RgbTuple,
    a: number,
    kind: number,
  ): void {
    this.ensure(6);
    this.push(p0[0], p0[1], p0[2], c[0], c[1], c[2], a, u0, v0, kind);
    this.push(p1[0], p1[1], p1[2], c[0], c[1], c[2], a, u1, v0, kind);
    this.push(p2[0], p2[1], p2[2], c[0], c[1], c[2], a, u1, v1, kind);
    this.push(p0[0], p0[1], p0[2], c[0], c[1], c[2], a, u0, v0, kind);
    this.push(p2[0], p2[1], p2[2], c[0], c[1], c[2], a, u1, v1, kind);
    this.push(p3[0], p3[1], p3[2], c[0], c[1], c[2], a, u0, v1, kind);
  }
}

export function buildCombatFx3D(batch: Fx3DBatch, frame: AetherRenderFrame): void {
  batch.clear();

  // 1. Светящиеся 3D-дуги 3-ударного комбо клинком
  for (let i = 0; i < frame.slashes.length; i++) {
    const sl = frame.slashes[i];
    const alpha = Math.max(0, 1 - sl.progress) * (sl.heavy ? 1.0 : 0.88);
    if (alpha <= 0.01) continue;
    const segs = 12;
    const startAng = sl.angle - sl.arcSpan * 0.5;
    const innerR = sl.radius * (sl.heavy ? 0.34 : 0.45);
    const outerR = sl.radius * (0.94 + sl.progress * 0.14);
    const y = sl.y;

    for (let k = 0; k < segs; k++) {
      const t0 = k / segs;
      const t1 = (k + 1) / segs;
      const a0 = startAng + t0 * sl.arcSpan;
      const a1 = startAng + t1 * sl.arcSpan;
      const c0 = Math.cos(a0),
        s0 = Math.sin(a0);
      const c1 = Math.cos(a1),
        s1 = Math.sin(a1);
      // Лёгкий объёмный наклон дуги, чтобы она выглядела сочно в изометрии
      const tilt0 = Math.sin(t0 * Math.PI) * 0.18;
      const tilt1 = Math.sin(t1 * Math.PI) * 0.18;
      batch.quad(
        [sl.x + c0 * innerR, y + tilt0, sl.z + s0 * innerR],
        [sl.x + c1 * innerR, y + tilt1, sl.z + s1 * innerR],
        [sl.x + c1 * outerR, y + tilt1 * 0.5, sl.z + s1 * outerR],
        [sl.x + c0 * outerR, y + tilt0 * 0.5, sl.z + s0 * outerR],
        t0,
        0,
        t1,
        1,
        sl.color,
        alpha,
        0,
      );
    }
  }

  // 2. Цепные молнии и энергетические лучи боссов (с детерминированным зигзагом!)
  const camEye = frame.camera.eye;
  for (let i = 0; i < frame.lightning.length; i++) {
    const ln = frame.lightning[i];
    if (ln.alpha <= 0.01) continue;
    const dx = ln.x1 - ln.x0;
    const dy = ln.y1 - ln.y0;
    const dz = ln.z1 - ln.z0;
    const dist = Math.hypot(dx, dy, dz);
    if (dist < 0.05) continue;

    // Короткие и средние разряды — ломаная цепная молния; длинные толстые — мощный луч босса
    const isJagged = ln.width < 0.42 && dist < 12;
    const segs = isJagged ? 5 : 1;

    let px = ln.x0,
      py = ln.y0,
      pz = ln.z0;

    // Вектор «вбок» для ленты перпендикулярно лучу и взгляду камеры
    const mx = (ln.x0 + ln.x1) * 0.5;
    const my = (ln.y0 + ln.y1) * 0.5;
    const mz = (ln.z0 + ln.z1) * 0.5;
    const vx = camEye[0] - mx;
    const vy = camEye[1] - my;
    const vz = camEye[2] - mz;
    // cross(dir, toCam)
    let sx = dy * vz - dz * vy;
    let sy = dz * vx - dx * vz;
    let sz = dx * vy - dy * vx;
    const sLen = Math.hypot(sx, sy, sz) || 1;
    sx = (sx / sLen) * ln.width * 0.5;
    sy = (sy / sLen) * ln.width * 0.5;
    sz = (sz / sLen) * ln.width * 0.5;

    for (let k = 1; k <= segs; k++) {
      const f = k / segs;
      let nx = ln.x0 + dx * f;
      let ny = ln.y0 + dy * f;
      let nz = ln.z0 + dz * f;
      if (isJagged && k < segs) {
        const j = Math.sin(k * 7.3 + frame.elapsedTime * 42 + i * 3.1) * 0.42;
        nx += (sx / (ln.width * 0.5 || 1)) * j;
        ny += Math.cos(k * 5.7 + frame.elapsedTime * 35) * 0.24;
        nz += (sz / (ln.width * 0.5 || 1)) * j;
      }
      batch.quad(
        [px - sx, py - sy, pz - sz],
        [nx - sx, ny - sy, nz - sz],
        [nx + sx, ny + sy, nz + sz],
        [px + sx, py + sy, pz + sz],
        0,
        -1,
        1,
        1,
        ln.color,
        ln.alpha,
        1,
      );
      px = nx;
      py = ny;
      pz = nz;
    }
  }
}

// =========================================================================
// Векторный 2D HUD, мировые полоски, иконки 16 реликвий и 3 карточки выбора
// =========================================================================

export class HudBatch {
  data: Float32Array;
  vertexCount = 0;

  constructor(initialVerts = 8192) {
    this.data = new Float32Array(initialVerts * HUD_STRIDE_FLOATS);
  }

  clear(): void {
    this.vertexCount = 0;
  }

  private ensure(extra: number): void {
    const need = (this.vertexCount + extra) * HUD_STRIDE_FLOATS;
    if (need <= this.data.length) return;
    const grown = new Float32Array(Math.max(need, this.data.length * 2));
    grown.set(this.data);
    this.data = grown;
  }

  private push(
    x: number,
    y: number,
    r: number,
    g: number,
    b: number,
    a: number,
    lx: number,
    ly: number,
    kind: number,
    extra: number,
  ): void {
    const o = this.vertexCount * HUD_STRIDE_FLOATS;
    const d = this.data;
    d[o] = x;
    d[o + 1] = y;
    d[o + 2] = r;
    d[o + 3] = g;
    d[o + 4] = b;
    d[o + 5] = a;
    d[o + 6] = lx;
    d[o + 7] = ly;
    d[o + 8] = kind;
    d[o + 9] = extra;
    this.vertexCount++;
  }

  tri(
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    r: number,
    g: number,
    b: number,
    a: number,
  ): void {
    this.ensure(3);
    this.push(x0, y0, r, g, b, a, 0, 0, 0, 0);
    this.push(x1, y1, r, g, b, a, 0, 0, 0, 0);
    this.push(x2, y2, r, g, b, a, 0, 0, 0, 0);
  }

  rect(
    x: number,
    y: number,
    w: number,
    h: number,
    r: number,
    g: number,
    b: number,
    a: number,
  ): void {
    if (w <= 0 || h <= 0 || a <= 0.004) return;
    this.ensure(6);
    this.push(x, y, r, g, b, a, 0, 0, 0, 0);
    this.push(x + w, y, r, g, b, a, 0, 0, 0, 0);
    this.push(x + w, y + h, r, g, b, a, 0, 0, 0, 0);
    this.push(x, y, r, g, b, a, 0, 0, 0, 0);
    this.push(x + w, y + h, r, g, b, a, 0, 0, 0, 0);
    this.push(x, y + h, r, g, b, a, 0, 0, 0, 0);
  }

  frameBox(
    x: number,
    y: number,
    w: number,
    h: number,
    t: number,
    r: number,
    g: number,
    b: number,
    a: number,
  ): void {
    this.rect(x, y, w, t, r, g, b, a);
    this.rect(x, y + h - t, w, t, r, g, b, a);
    this.rect(x, y, t, h, r, g, b, a);
    this.rect(x + w - t, y, t, h, r, g, b, a);
  }

  diamond(
    cx: number,
    cy: number,
    rx: number,
    ry: number,
    r: number,
    g: number,
    b: number,
    a: number,
  ): void {
    this.tri(cx, cy - ry, cx + rx, cy, cx, cy + ry, r, g, b, a);
    this.tri(cx, cy - ry, cx, cy + ry, cx - rx, cy, r, g, b, a);
  }

  circle(
    cx: number,
    cy: number,
    radius: number,
    r: number,
    g: number,
    b: number,
    a: number,
    extra = 0,
  ): void {
    if (radius <= 0.1 || a <= 0.004) return;
    this.ensure(6);
    this.push(cx - radius, cy - radius, r, g, b, a, -1, -1, 1, extra);
    this.push(cx + radius, cy - radius, r, g, b, a, 1, -1, 1, extra);
    this.push(cx + radius, cy + radius, r, g, b, a, 1, 1, 1, extra);
    this.push(cx - radius, cy - radius, r, g, b, a, -1, -1, 1, extra);
    this.push(cx + radius, cy + radius, r, g, b, a, 1, 1, 1, extra);
    this.push(cx - radius, cy + radius, r, g, b, a, -1, 1, 1, extra);
  }

  capsule(
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    radius: number,
    r: number,
    g: number,
    b: number,
    a: number,
  ): void {
    const dx = x1 - x0;
    const dy = y1 - y0;
    const len = Math.hypot(dx, dy);
    if (len < 1e-3) {
      this.circle(x0, y0, radius, r, g, b, a, 0);
      return;
    }
    const tx = dx / len;
    const ty = dy / len;
    const nx = -ty * radius;
    const ny = tx * radius;
    const halfRatio = (len * 0.5) / radius;
    const ex = tx * radius;
    const ey = ty * radius;
    const ax = x0 - ex;
    const ay = y0 - ey;
    const bx = x1 + ex;
    const by = y1 + ey;
    const lx = halfRatio + 1;

    this.ensure(6);
    this.push(ax - nx, ay - ny, r, g, b, a, -lx, -1, 2, halfRatio);
    this.push(bx - nx, by - ny, r, g, b, a, lx, -1, 2, halfRatio);
    this.push(bx + nx, by + ny, r, g, b, a, lx, 1, 2, halfRatio);
    this.push(ax - nx, ay - ny, r, g, b, a, -lx, -1, 2, halfRatio);
    this.push(bx + nx, by + ny, r, g, b, a, lx, 1, 2, halfRatio);
    this.push(ax + nx, ay + ny, r, g, b, a, -lx, 1, 2, halfRatio);
  }
}

/** Полный компактный векторный шрифт A-Z, 0-9 и знаки для имён боссов, биомов и карточек реликвий. */
const FONT: Record<string, readonly (readonly [number, number, number, number])[]> = {
  A: [
    [0, 1, 0.5, 0],
    [0.5, 0, 1, 1],
    [0.2, 0.65, 0.8, 0.65],
  ],
  B: [
    [0, 0, 0, 1],
    [0, 0, 0.85, 0],
    [0.85, 0, 0.85, 0.45],
    [0, 0.48, 0.9, 0.48],
    [0.95, 0.52, 0.95, 1],
    [0, 1, 0.95, 1],
  ],
  C: [
    [1, 0, 0, 0],
    [0, 0, 0, 1],
    [0, 1, 1, 1],
  ],
  D: [
    [0, 0, 0, 1],
    [0, 0, 0.72, 0],
    [0.72, 0, 1, 0.28],
    [1, 0.28, 1, 0.72],
    [1, 0.72, 0.72, 1],
    [0.72, 1, 0, 1],
  ],
  E: [
    [1, 0, 0, 0],
    [0, 0, 0, 1],
    [0, 0.5, 0.85, 0.5],
    [0, 1, 1, 1],
  ],
  F: [
    [1, 0, 0, 0],
    [0, 0, 0, 1],
    [0, 0.5, 0.85, 0.5],
  ],
  G: [
    [1, 0, 0, 0],
    [0, 0, 0, 1],
    [0, 1, 1, 1],
    [1, 1, 1, 0.52],
    [0.5, 0.52, 1, 0.52],
  ],
  H: [
    [0, 0, 0, 1],
    [1, 0, 1, 1],
    [0, 0.5, 1, 0.5],
  ],
  I: [
    [0.2, 0, 0.8, 0],
    [0.5, 0, 0.5, 1],
    [0.2, 1, 0.8, 1],
  ],
  J: [
    [0.85, 0, 0.85, 0.82],
    [0.85, 0.82, 0.55, 1],
    [0.55, 1, 0.1, 0.85],
  ],
  K: [
    [0, 0, 0, 1],
    [1, 0, 0, 0.52],
    [0.15, 0.48, 1, 1],
  ],
  L: [
    [0, 0, 0, 1],
    [0, 1, 0.95, 1],
  ],
  M: [
    [0, 1, 0, 0],
    [0, 0, 0.5, 0.55],
    [0.5, 0.55, 1, 0],
    [1, 0, 1, 1],
  ],
  N: [
    [0, 1, 0, 0],
    [0, 0, 1, 1],
    [1, 1, 1, 0],
  ],
  O: [
    [0, 0, 1, 0],
    [1, 0, 1, 1],
    [1, 1, 0, 1],
    [0, 1, 0, 0],
  ],
  P: [
    [0, 1, 0, 0],
    [0, 0, 1, 0],
    [1, 0, 1, 0.52],
    [1, 0.52, 0, 0.52],
  ],
  Q: [
    [0, 0, 1, 0],
    [1, 0, 1, 1],
    [1, 1, 0, 1],
    [0, 1, 0, 0],
    [0.55, 0.65, 1.05, 1.05],
  ],
  R: [
    [0, 1, 0, 0],
    [0, 0, 1, 0],
    [1, 0, 1, 0.5],
    [1, 0.5, 0, 0.5],
    [0.35, 0.5, 1, 1],
  ],
  S: [
    [1, 0.08, 0.12, 0],
    [0.12, 0, 0, 0.45],
    [0, 0.45, 1, 0.55],
    [1, 0.55, 0.9, 1],
    [0.9, 1, 0, 0.94],
  ],
  T: [
    [0, 0, 1, 0],
    [0.5, 0, 0.5, 1],
  ],
  U: [
    [0, 0, 0, 1],
    [0, 1, 1, 1],
    [1, 1, 1, 0],
  ],
  V: [
    [0, 0, 0.5, 1],
    [0.5, 1, 1, 0],
  ],
  W: [
    [0, 0, 0.2, 1],
    [0.2, 1, 0.5, 0.45],
    [0.5, 0.45, 0.8, 1],
    [0.8, 1, 1, 0],
  ],
  X: [
    [0, 0, 1, 1],
    [1, 0, 0, 1],
  ],
  Y: [
    [0, 0, 0.5, 0.48],
    [1, 0, 0.5, 0.48],
    [0.5, 0.48, 0.5, 1],
  ],
  Z: [
    [0, 0, 1, 0],
    [1, 0, 0, 1],
    [0, 1, 1, 1],
  ],
  '0': [
    [0, 0, 1, 0],
    [1, 0, 1, 1],
    [1, 1, 0, 1],
    [0, 1, 0, 0],
  ],
  '1': [[0.6, 0, 0.6, 1]],
  '2': [
    [0, 0, 1, 0],
    [1, 0, 1, 0.5],
    [1, 0.5, 0, 0.5],
    [0, 0.5, 0, 1],
    [0, 1, 1, 1],
  ],
  '3': [
    [0, 0, 1, 0],
    [1, 0, 1, 1],
    [0, 0.5, 1, 0.5],
    [0, 1, 1, 1],
  ],
  '4': [
    [0, 0, 0, 0.5],
    [0, 0.5, 1, 0.5],
    [1, 0, 1, 1],
  ],
  '5': [
    [1, 0, 0, 0],
    [0, 0, 0, 0.5],
    [0, 0.5, 1, 0.5],
    [1, 0.5, 1, 1],
    [1, 1, 0, 1],
  ],
  '6': [
    [1, 0, 0, 0],
    [0, 0, 0, 1],
    [0, 1, 1, 1],
    [1, 1, 1, 0.5],
    [1, 0.5, 0, 0.5],
  ],
  '7': [
    [0, 0, 1, 0],
    [1, 0, 0.55, 1],
  ],
  '8': [
    [0, 0, 1, 0],
    [1, 0, 1, 1],
    [1, 1, 0, 1],
    [0, 1, 0, 0],
    [0, 0.5, 1, 0.5],
  ],
  '9': [
    [1, 0.5, 0, 0.5],
    [0, 0.5, 0, 0],
    [0, 0, 1, 0],
    [1, 0, 1, 1],
    [1, 1, 0, 1],
  ],
  '-': [[0.15, 0.5, 0.85, 0.5]],
  '+': [
    [0.1, 0.5, 0.9, 0.5],
    [0.5, 0.15, 0.5, 0.85],
  ],
  '/': [[0.9, 0, 0.1, 1]],
  '%': [
    [0.9, 0, 0.1, 1],
    [0.15, 0.15, 0.25, 0.15],
    [0.75, 0.85, 0.85, 0.85],
  ],
  '.': [[0.45, 0.92, 0.55, 0.92]],
  ':': [
    [0.5, 0.25, 0.5, 0.3],
    [0.5, 0.72, 0.5, 0.78],
  ],
  '!': [
    [0.5, 0, 0.5, 0.68],
    [0.5, 0.9, 0.5, 0.94],
  ],
  '·': [[0.5, 0.5, 0.52, 0.5]],
};

function textWidth(text: string, gw: number, stroke: number): number {
  const step = gw + stroke * 2.4;
  let w = 0;
  for (let i = 0; i < text.length; i++) {
    w += text[i] === ' ' ? gw * 0.65 : step;
  }
  return Math.max(0, w - stroke * 2.4);
}

function drawText(
  hud: HudBatch,
  raw: string,
  x: number,
  y: number,
  gw: number,
  gh: number,
  stroke: number,
  r: number,
  g: number,
  b: number,
  a: number,
): void {
  const text = raw.toUpperCase();
  let cx = x;
  const step = gw + stroke * 2.4;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === ' ') {
      cx += gw * 0.65;
      continue;
    }
    const segs = FONT[ch];
    if (segs) {
      for (let k = 0; k < segs.length; k++) {
        const s = segs[k];
        hud.capsule(
          cx + s[0] * gw,
          y + s[1] * gh,
          cx + s[2] * gw,
          y + s[3] * gh,
          stroke,
          r,
          g,
          b,
          a,
        );
      }
    }
    cx += step;
  }
}

function drawTextCentered(
  hud: HudBatch,
  text: string,
  cx: number,
  y: number,
  gw: number,
  gh: number,
  stroke: number,
  r: number,
  g: number,
  b: number,
  a: number,
): void {
  const w = textWidth(text, gw, stroke);
  drawText(hud, text, cx - w * 0.5, y, gw, gh, stroke, r, g, b, a);
}

/** Рисует уникальную геометрическую эмблему для каждой из 16 реликвий. */
function drawRelicIcon(
  hud: HudBatch,
  id: RelicId,
  cx: number,
  cy: number,
  rad: number,
  c: RgbTuple,
): void {
  const s = Math.max(1.2, rad * 0.14);
  const [r, g, b] = c;
  // Мягкий фон-ореол и рамка медальона
  hud.circle(cx, cy, rad * 1.15, r, g, b, 0.24, -1.6);
  hud.circle(cx, cy, rad, 0.08, 0.09, 0.14, 0.92);
  hud.circle(cx, cy, rad, r, g, b, 0.92, 0.82);

  const k = rad * 0.56;
  switch (id % 8) {
    case 0: // Lightning / Aegis: молния или щит
      if (id === 0) {
        hud.capsule(cx + k * 0.3, cy - k, cx - k * 0.3, cy + k * 0.05, s, r, g, b, 1);
        hud.capsule(cx - k * 0.3, cy + k * 0.05, cx + k * 0.35, cy + k * 0.05, s, r, g, b, 1);
        hud.capsule(cx + k * 0.35, cy + k * 0.05, cx - k * 0.25, cy + k, s, r, g, b, 1);
      } else {
        hud.diamond(cx, cy, k * 0.85, k * 0.95, r, g, b, 0.92);
        hud.diamond(cx, cy, k * 0.42, k * 0.5, 1, 0.96, 0.85, 0.95);
      }
      break;
    case 1: // Nova / Solar Cleave: солнечная 4-лучевая звезда
      hud.capsule(cx - k, cy, cx + k, cy, s, r, g, b, 1);
      hud.capsule(cx, cy - k, cx, cy + k, s, r, g, b, 1);
      hud.diamond(cx, cy, k * 0.55, k * 0.55, 1, 0.95, 0.82, 0.95);
      break;
    case 2: // Orbiting Blades / Aether Surge: 3 орбитальных клинка
      hud.circle(cx, cy, k * 0.85, r, g, b, 0.72, 0.72);
      for (let i = 0; i < 3; i++) {
        const a = (i * Math.PI * 2) / 3 - Math.PI * 0.5;
        hud.diamond(
          cx + Math.cos(a) * k * 0.78,
          cy + Math.sin(a) * k * 0.78,
          k * 0.28,
          k * 0.28,
          1,
          0.98,
          0.9,
          1,
        );
      }
      break;
    case 3: // Ricochet / Phantom: зигзаг-отскок
      hud.capsule(cx - k * 0.85, cy + k * 0.55, cx - k * 0.1, cy - k * 0.55, s, r, g, b, 1);
      hud.capsule(cx - k * 0.1, cy - k * 0.55, cx + k * 0.3, cy + k * 0.35, s, r, g, b, 1);
      hud.capsule(cx + k * 0.3, cy + k * 0.35, cx + k * 0.88, cy - k * 0.55, s, 1, 0.96, 0.88, 1);
      break;
    case 4: // Vampiric / Cinder: острый клинок / пламя
      hud.tri(
        cx,
        cy - k,
        cx + k * 0.72,
        cy + k * 0.65,
        cx - k * 0.72,
        cy + k * 0.65,
        r,
        g,
        b,
        0.96,
      );
      hud.tri(
        cx,
        cy - k * 0.45,
        cx + k * 0.32,
        cy + k * 0.45,
        cx - k * 0.32,
        cy + k * 0.45,
        1,
        0.94,
        0.82,
        0.9,
      );
      break;
    case 5: // Frost Wake / Prism Split: 6-лучевая снежинка/призма
      for (let i = 0; i < 3; i++) {
        const a = (i * Math.PI) / 3;
        hud.capsule(
          cx - Math.cos(a) * k,
          cy - Math.sin(a) * k,
          cx + Math.cos(a) * k,
          cy + Math.sin(a) * k,
          s * 0.9,
          r,
          g,
          b,
          1,
        );
      }
      break;
    case 6: // Twin Strike / Iron Will: скрещённые клинки
      hud.capsule(cx - k * 0.8, cy - k * 0.8, cx + k * 0.8, cy + k * 0.8, s, r, g, b, 1);
      hud.capsule(cx + k * 0.8, cy - k * 0.8, cx - k * 0.8, cy + k * 0.8, s, 1, 0.95, 0.84, 0.95);
      break;
    default: // Executioner / Soul Harvest: рунический полумесяц + ядро
      hud.circle(cx, cy, k * 0.85, r, g, b, 0.95, 0.56);
      hud.diamond(cx, cy, k * 0.36, k * 0.36, 1, 0.96, 0.86, 1);
      break;
  }
}

function projectWorld(
  x: number,
  y: number,
  z: number,
  vp: Mat4,
  w: number,
  h: number,
): [number, number] | null {
  const cw = vp[3] * x + vp[7] * y + vp[11] * z + vp[15];
  if (cw <= 0.1) return null;
  const nx = (vp[0] * x + vp[4] * y + vp[8] * z + vp[12]) / cw;
  const ny = (vp[1] * x + vp[5] * y + vp[9] * z + vp[13]) / cw;
  const nz = (vp[2] * x + vp[6] * y + vp[10] * z + vp[14]) / cw;
  if (nz < -1.1 || nz > 1.1) return null;
  return [(nx * 0.5 + 0.5) * w, (0.5 - ny * 0.5) * h];
}

/** Разбивает короткое описание карточки реликвии на 2–3 строки по ширине. */
function wrapText(text: string, maxChars: number): string[] {
  const words = text.split(' ');
  const lines: string[] = [];
  let cur = '';
  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    if (!cur) cur = w;
    else if (cur.length + 1 + w.length <= maxChars) cur += ' ' + w;
    else {
      lines.push(cur);
      cur = w;
    }
  }
  if (cur) lines.push(cur);
  return lines;
}

/** Собирает весь 2D-слой поверх пост-обработки: мировые HP-бары, порталы, HUD и карточки реликвий. */
export function buildAetherHud(
  hud: HudBatch,
  frame: AetherRenderFrame,
  viewProj: Mat4,
  width: number,
  height: number,
): void {
  hud.clear();
  const h = frame.hud;

  // 1. Мировые полоски HP и таблички порталов (скрываем во время модального выбора реликвий)
  if (!h.relicChoice) {
    for (let i = 0; i < frame.worldBars.length; i++) {
      const wb = frame.worldBars[i];
      const p = projectWorld(wb.x, wb.y, wb.z, viewProj, width, height);
      if (!p) continue;
      const bw = wb.isElite ? 44 : 32;
      const bh = wb.isElite ? 6 : 4.5;
      const bx = p[0] - bw * 0.5;
      const by = p[1] - 6;
      hud.rect(bx - 1, by - 1, bw + 2, bh + 2, 0.05, 0.05, 0.08, 0.85);
      const fill = Math.max(0, Math.min(1, wb.ratio)) * bw;
      hud.rect(
        bx,
        by,
        fill,
        bh,
        wb.isElite ? 0.96 : 0.94,
        wb.isElite ? 0.58 : 0.22,
        wb.isElite ? 0.14 : 0.2,
        0.96,
      );
      if (wb.isElite) {
        hud.frameBox(bx - 1.5, by - 1.5, bw + 3, bh + 3, 1.1, 0.98, 0.82, 0.34, 0.9);
      }
    }

    // 2. Парящие таблички над порталами (`RELIC`, `FORGE`, `HEAL`, `BOSS`, `NEXT`)
    for (let i = 0; i < frame.portalHints.length; i++) {
      const ph = frame.portalHints[i];
      const p = projectWorld(ph.x, ph.y, ph.z, viewProj, width, height);
      if (!p) continue;
      const gw = 5.4,
        gh = 8.5,
        st = 1.1;
      const tw = textWidth(ph.label, gw, st);
      const pw = tw + 16;
      const px = p[0] - pw * 0.5;
      const py = p[1] - 18;
      const alpha = ph.active ? 0.95 : 0.5;
      hud.rect(px, py, pw, 18, 0.06, 0.07, 0.12, alpha * 0.85);
      hud.frameBox(px, py, pw, 18, 1.2, ph.color[0], ph.color[1], ph.color[2], alpha);
      drawTextCentered(
        hud,
        ph.label,
        p[0],
        py + 4.5,
        gw,
        gh,
        st,
        ph.color[0],
        ph.color[1],
        ph.color[2],
        alpha,
      );
    }
  }

  // Биомный акцентный цвет для рамок HUD
  const accent: RgbTuple =
    h.biome === 0 ? [0.22, 0.9, 0.86] : h.biome === 1 ? [0.98, 0.54, 0.18] : [0.94, 0.78, 0.36];

  // 3. Левый верхний угол: HP, Aegis Shield, кристаллы Эфира и готовность Dash
  const lx = 16,
    ly = 14,
    lw = 214,
    lh = 64;
  hud.rect(lx, ly, lw, lh, 0.06, 0.08, 0.12, 0.82);
  hud.frameBox(lx, ly, lw, lh, 1.2, accent[0], accent[1], accent[2], 0.72);

  // Полоска HP
  const hpX = lx + 10,
    hpY = ly + 10,
    hpW = 140,
    hpH = 12;
  const hpFrac = Math.max(0, Math.min(1, h.hp / Math.max(1, h.maxHp)));
  hud.rect(hpX, hpY, hpW, hpH, 0.14, 0.06, 0.08, 0.94);
  hud.rect(hpX, hpY, hpW * hpFrac, hpH, 0.92, 0.22, 0.26, 0.98);
  hud.rect(hpX, hpY, hpW * hpFrac, 3.5, 1.0, 0.56, 0.52, 0.55);
  drawText(
    hud,
    `${Math.ceil(Math.max(0, h.hp))}/${h.maxHp}`,
    hpX + hpW + 7,
    hpY + 1.5,
    5.2,
    9,
    1.1,
    0.98,
    0.92,
    0.88,
    0.96,
  );

  // Кристаллы Эфира (для Cast)
  const aethY = ly + 35;
  const maxCrystals = Math.max(1, Math.min(6, h.maxAether));
  for (let i = 0; i < maxCrystals; i++) {
    const cx = lx + 18 + i * 18;
    const filled = i < h.aether;
    hud.diamond(cx, aethY, 6.8, 7.6, 0.04, 0.08, 0.12, 0.95);
    if (filled) {
      hud.diamond(cx, aethY, 5.5, 6.4, 0.2, 0.94, 0.98, 0.98);
      hud.diamond(cx, aethY - 1, 2.4, 3.0, 0.92, 1.0, 1.0, 0.95);
    } else {
      hud.diamond(cx, aethY, 5.2, 6.0, 0.18, 0.3, 0.38, 0.65);
    }
  }
  // Иконка Aegis Shield рядом с Эфиром
  if (h.shieldReady) {
    const sx = lx + lw - 24;
    hud.circle(sx, aethY, 9.5, 0.34, 0.92, 1.0, 0.32, -1.6);
    hud.diamond(sx, aethY, 6.4, 7.4, 0.42, 0.95, 1.0, 0.96);
    hud.diamond(sx, aethY, 3.2, 3.8, 0.96, 1.0, 1.0, 0.96);
  }

  // Полоска готовности рывка (Dash)
  const dashY = ly + 50;
  hud.rect(lx + 10, dashY, lw - 20, 6, 0.05, 0.08, 0.12, 0.92);
  const dFrac = Math.max(0, Math.min(1, h.dashReady));
  hud.rect(
    lx + 10,
    dashY,
    (lw - 20) * dFrac,
    6,
    dFrac >= 0.99 ? 0.98 : 0.45,
    dFrac >= 0.99 ? 0.84 : 0.72,
    dFrac >= 0.99 ? 0.36 : 0.88,
    0.95,
  );

  // 4. Правый верхний угол: уровень 1-1..3-4, название биома, счёт и собранные реликвии
  const rw = 224,
    rh = 44,
    rx = width - 16 - rw,
    ry = 14;
  hud.rect(rx, ry, rw, rh, 0.06, 0.08, 0.12, 0.82);
  hud.frameBox(rx, ry, rw, rh, 1.2, accent[0], accent[1], accent[2], 0.72);

  const stageStr = `${h.biome + 1}-${h.roomNumber}`;
  drawText(hud, stageStr, rx + 10, ry + 8, 7.0, 11, 1.35, accent[0], accent[1], accent[2], 0.98);
  drawText(hud, h.biomeName, rx + 52, ry + 10, 4.6, 8, 1.0, 0.94, 0.93, 0.9, 0.94);

  const scoreStr = `SCORE ${Math.floor(h.score)}`;
  drawText(hud, scoreStr, rx + 10, ry + 27, 4.8, 8.2, 1.0, 0.98, 0.86, 0.48, 0.95);
  if (h.enemiesLeft > 0) {
    const foeStr = `FOES ${h.enemiesLeft}`;
    const fw = textWidth(foeStr, 4.6, 1.0);
    drawText(hud, foeStr, rx + rw - 10 - fw, ry + 27, 4.6, 8.2, 1.0, 1.0, 0.48, 0.42, 0.95);
  }

  // Компактная полоса иконок собранных реликвий под правой плашкой
  if (h.ownedRelics.length > 0) {
    const perRow = 8;
    for (let i = 0; i < h.ownedRelics.length; i++) {
      const rel = h.ownedRelics[i];
      const col = i % perRow;
      const row = (i / perRow) | 0;
      const icx = rx + rw - 14 - col * 26;
      const icy = ry + rh + 17 + row * 26;
      drawRelicIcon(hud, rel.id, icx, icy, 10.5, rel.color);
      // Точки уровня реликвии (1..3)
      for (let lv = 0; lv < Math.min(3, rel.level); lv++) {
        hud.circle(icx - 5 + lv * 5, icy + 11, 1.8, 1.0, 0.9, 0.42, 0.98);
      }
    }
  }

  // 5. Центральный баннер события (`SUNKEN CLOISTER 1-1`, `ROOM CLEARED` и т. д.)
  if (h.bannerAlpha > 0.02 && h.bannerText.length > 0 && !h.relicChoice) {
    const ba = Math.min(1, h.bannerAlpha);
    const gw = 7.4,
      gh = 12,
      st = 1.4;
    const bw = Math.min(width - 80, textWidth(h.bannerText, gw, st) + 46);
    const bx = (width - bw) * 0.5;
    const by = 68;
    hud.rect(bx, by, bw, 28, 0.05, 0.07, 0.12, ba * 0.78);
    hud.capsule(bx + 4, by, bx + bw - 4, by, 1.2, accent[0], accent[1], accent[2], ba * 0.9);
    hud.capsule(
      bx + 4,
      by + 28,
      bx + bw - 4,
      by + 28,
      1.2,
      accent[0],
      accent[1],
      accent[2],
      ba * 0.9,
    );
    drawTextCentered(hud, h.bannerText, width * 0.5, by + 8, gw, gh, st, 0.98, 0.96, 0.9, ba);
  }

  // 6. Полоска HP босса внизу экрана (с именем и фазой)
  if (h.boss && !h.relicChoice) {
    const boss = h.boss;
    const bw = 460,
      bh = 16;
    const bx = (width - bw) * 0.5;
    const by = height - 42;
    hud.rect(bx - 12, by - 22, bw + 24, 48, 0.05, 0.05, 0.09, 0.84);
    hud.frameBox(bx - 12, by - 22, bw + 24, 48, 1.3, 0.96, 0.74, 0.3, 0.88);
    drawTextCentered(hud, boss.name, width * 0.5, by - 16, 6.2, 10, 1.25, 1.0, 0.88, 0.56, 0.98);

    const bFrac = Math.max(0, Math.min(1, boss.hp / Math.max(1, boss.maxHp)));
    hud.rect(bx, by, bw, bh, 0.14, 0.05, 0.07, 0.96);
    hud.rect(bx, by, bw * bFrac, bh, 0.92, 0.18, 0.24, 0.98);
    hud.rect(bx, by, bw * bFrac, 4.5, 1.0, 0.62, 0.34, 0.65);

    // Маркеры фаз босса
    for (let p = 1; p < boss.maxPhase; p++) {
      const px = bx + (bw * p) / boss.maxPhase;
      hud.rect(px - 1, by, 2, bh, 0.05, 0.04, 0.06, 0.95);
    }
    for (let p = 0; p < boss.maxPhase; p++) {
      const px = bx + bw - 8 - (boss.maxPhase - 1 - p) * 14;
      const active = p < boss.phase;
      hud.diamond(
        px,
        by - 11,
        4.5,
        4.5,
        active ? 1.0 : 0.3,
        active ? 0.78 : 0.28,
        active ? 0.24 : 0.34,
        0.96,
      );
    }
  }

  // 7. 3 карточки выбора реликвии на алтаре — СТРОГО по RELIC_CARD_RECTS из ../types!
  if (h.relicChoice) {
    hud.rect(0, 0, width, height, 0.03, 0.04, 0.08, 0.62);
    drawTextCentered(
      hud,
      'CHOOSE A RELIC',
      width * 0.5,
      height * 0.13,
      9.5,
      15,
      1.75,
      0.98,
      0.88,
      0.56,
      0.98,
    );
    drawTextCentered(
      hud,
      'PRESS 1 2 3 OR CLICK A CARD',
      width * 0.5,
      height * 0.185,
      5.0,
      8.5,
      1.05,
      0.72,
      0.86,
      0.94,
      0.88,
    );

    for (let i = 0; i < 3; i++) {
      const card = h.relicChoice[i];
      const nr = RELIC_CARD_RECTS[i];
      const cx = nr.x * width;
      const cy = nr.y * height;
      const cw = nr.w * width;
      const ch = nr.h * height;
      const midX = cx + cw * 0.5;
      const [cr, cg, cb] = card.color;

      // Свечение при наведении
      if (card.hovered) {
        hud.rect(cx - 5, cy - 5, cw + 10, ch + 10, cr, cg, cb, 0.22);
      }

      // Тело карточки
      hud.rect(
        cx,
        cy,
        cw,
        ch,
        card.hovered ? 0.11 : 0.07,
        card.hovered ? 0.13 : 0.08,
        card.hovered ? 0.2 : 0.14,
        0.95,
      );
      // Верхняя цветная полоса
      hud.rect(cx + 2, cy + 2, cw - 4, 6, cr, cg, cb, card.hovered ? 1.0 : 0.82);
      hud.frameBox(
        cx,
        cy,
        cw,
        ch,
        card.hovered ? 2.4 : 1.5,
        card.hovered ? 1.0 : cr,
        card.hovered ? 0.92 : cg,
        card.hovered ? 0.58 : cb,
        0.96,
      );

      // Бейдж клавиши [1] / [2] / [3]
      hud.rect(cx + 10, cy + 16, 22, 20, cr, cg, cb, 0.24);
      hud.frameBox(cx + 10, cy + 16, 22, 20, 1.2, cr, cg, cb, 0.9);
      drawTextCentered(hud, card.keyLabel, cx + 21, cy + 20, 6.5, 11, 1.35, 1.0, 0.98, 0.9, 1);

      // Уровень реликвии
      const lvStr = `LV ${card.nextLevel}`;
      const lvW = textWidth(lvStr, 5.0, 1.05);
      drawText(hud, lvStr, cx + cw - 12 - lvW, cy + 22, 5.0, 8.5, 1.05, 0.98, 0.84, 0.42, 0.95);

      // Уникальная крупная эмблема реликвии
      drawRelicIcon(hud, card.id, midX, cy + ch * 0.34, 30, card.color);

      // Название и тег синергии
      drawTextCentered(hud, card.name, midX, cy + ch * 0.55, 5.8, 10, 1.25, 0.98, 0.97, 0.93, 0.98);
      drawTextCentered(hud, card.tag, midX, cy + ch * 0.635, 4.6, 8, 1.0, cr, cg, cb, 0.95);

      // Разделитель и описание эффекта (2–3 строки)
      hud.rect(cx + 22, cy + ch * 0.71, cw - 44, 1.2, cr, cg, cb, 0.45);
      const lines = wrapText(card.desc, 22);
      for (let li = 0; li < Math.min(3, lines.length); li++) {
        drawTextCentered(
          hud,
          lines[li],
          midX,
          cy + ch * 0.75 + li * 15,
          4.4,
          7.6,
          0.95,
          0.84,
          0.88,
          0.92,
          0.92,
        );
      }
    }
  }
}
