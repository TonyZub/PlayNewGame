/**
 * Zero-alloc генератор 2D-геометрии графического романа (герой с развевающимся плащом и фонарём,
 * хищные теневые преследователи с Verlet-хвостами и бирюзовыми глазами, колбы, маяк, HUD).
 */

import {
  OUTCOME_CAUGHT,
  OUTCOME_WON,
  STALKER_BLINDED,
  STALKER_JUMP,
  type LamplightRenderFrame,
  type RenderHero,
  type RenderStalker,
} from '../render-types';

/** 9 float на вершину: x, y, u, v, r, g, b, a, mode */
export const FLOATS_PER_VERTEX = 9;
const MAX_VERTS = 16384;

const MODE_CIRCLE = 0;
const MODE_GLOW = 1;
const MODE_CAPSULE = 2;
const MODE_RECT = 3;

export class EntityBatch {
  readonly data = new Float32Array(MAX_VERTS * FLOATS_PER_VERTEX);
  vertexCount = 0;

  reset(): void {
    this.vertexCount = 0;
  }

  private pushVert(
    x: number,
    y: number,
    u: number,
    v: number,
    r: number,
    g: number,
    b: number,
    a: number,
    mode: number,
  ): void {
    if (this.vertexCount >= MAX_VERTS) return;
    let o = this.vertexCount * FLOATS_PER_VERTEX;
    const d = this.data;
    d[o++] = x;
    d[o++] = y;
    d[o++] = u;
    d[o++] = v;
    d[o++] = r;
    d[o++] = g;
    d[o++] = b;
    d[o++] = a;
    d[o] = mode;
    this.vertexCount++;
  }

  quad(
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    x3: number,
    y3: number,
    r: number,
    g: number,
    b: number,
    a: number,
    mode: number,
  ): void {
    if (this.vertexCount + 6 > MAX_VERTS) return;
    this.pushVert(x0, y0, -1, -1, r, g, b, a, mode);
    this.pushVert(x1, y1, 1, -1, r, g, b, a, mode);
    this.pushVert(x2, y2, 1, 1, r, g, b, a, mode);
    this.pushVert(x0, y0, -1, -1, r, g, b, a, mode);
    this.pushVert(x2, y2, 1, 1, r, g, b, a, mode);
    this.pushVert(x3, y3, -1, 1, r, g, b, a, mode);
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
    if (this.vertexCount + 3 > MAX_VERTS) return;
    this.pushVert(x0, y0, 0, 0, r, g, b, a, MODE_RECT);
    this.pushVert(x1, y1, 0, 0, r, g, b, a, MODE_RECT);
    this.pushVert(x2, y2, 0, 0, r, g, b, a, MODE_RECT);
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
    this.quad(x, y, x + w, y, x + w, y + h, x, y + h, r, g, b, a, MODE_RECT);
  }

  circle(
    cx: number,
    cy: number,
    radius: number,
    r: number,
    g: number,
    b: number,
    a: number,
    mode = MODE_CIRCLE,
  ): void {
    this.quad(
      cx - radius,
      cy - radius,
      cx + radius,
      cy - radius,
      cx + radius,
      cy + radius,
      cx - radius,
      cy + radius,
      r,
      g,
      b,
      a,
      mode,
    );
  }

  segment(
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    w0: number,
    w1: number,
    r: number,
    g: number,
    b: number,
    a: number,
  ): void {
    const dx = x1 - x0;
    const dy = y1 - y0;
    const len = Math.hypot(dx, dy);
    if (len < 0.01) {
      this.circle(x0, y0, Math.max(w0, w1), r, g, b, a, MODE_CIRCLE);
      return;
    }
    const nx = -dy / len;
    const ny = dx / len;
    this.quad(
      x0 + nx * w0,
      y0 + ny * w0,
      x1 + nx * w1,
      y1 + ny * w1,
      x1 - nx * w1,
      y1 - ny * w1,
      x0 - nx * w0,
      y0 - ny * w0,
      r,
      g,
      b,
      a,
      MODE_CAPSULE,
    );
    this.circle(x0, y0, w0 * 0.92, r, g, b, a, MODE_CIRCLE);
    this.circle(x1, y1, w1 * 0.92, r, g, b, a, MODE_CIRCLE);
  }
}

function estimateLightAt(hero: RenderHero, px: number, py: number): number {
  const dx = px - hero.lanternX;
  const dy = py - hero.lanternY;
  const dist = Math.hypot(dx, dy);
  if (dist > hero.lanternRange) return 0;
  const lx = Math.cos(hero.lanternAngle);
  const ly = Math.sin(hero.lanternAngle);
  const cosAng = dist > 1 ? (dx * lx + dy * ly) / dist : 1;
  const cone = cosAng > Math.cos(hero.lanternHalfCone + 0.22) ? 1 : 0;
  const atten = Math.max(0, 1 - dist / Math.max(1, hero.lanternRange));
  const halo = Math.max(0, 1 - dist / 140) * 0.5;
  return Math.min(1, (cone * atten + halo) * hero.flicker);
}

function drawBeacon(b: EntityBatch, frame: LamplightRenderFrame, time: number): void {
  const { x, y, radius, lit } = frame.beacon;
  const pedY = y + radius;

  b.segment(x - 18, pedY, x + 18, pedY, 4, 4, 0.04, 0.05, 0.08, 1);
  b.segment(x, pedY, x, y + 8, 7, 5, 0.05, 0.06, 0.09, 1);
  b.segment(x - 17, y + 6, x + 17, y + 6, 4.5, 4.5, 0.08, 0.11, 0.16, 1);
  const rimR = 0.25 + lit * 0.75;
  const rimG = 0.42 + lit * 0.36;
  const rimB = 0.54 - lit * 0.24;
  b.segment(x - 16, y + 4, x + 16, y + 4, 1.8, 1.8, rimR, rimG, rimB, 0.9);

  for (const dx of [-12, 0, 12]) {
    b.segment(x + dx, y + 4, x + dx * 0.75, y - 16, 2.2, 1.8, 0.06, 0.08, 0.12, 1);
  }
  b.segment(x - 11, y - 16, x + 11, y - 16, 2.5, 2.5, 0.09, 0.13, 0.18, 1);

  const pulse = 0.9 + 0.1 * Math.sin(time * 7.5);
  if (lit > 0.03) {
    b.circle(x, y - 8, (30 + lit * 44) * pulse, 1.0, 0.68, 0.2, 0.5 * lit, MODE_GLOW);
    b.segment(
      x,
      y + 2,
      x + Math.sin(time * 9) * 3,
      y - 18 - lit * 22,
      10,
      2,
      1.0,
      0.62,
      0.14,
      0.95,
    );
    b.segment(
      x,
      y + 1,
      x - Math.cos(time * 11) * 2,
      y - 12 - lit * 14,
      6,
      1.5,
      1.0,
      0.93,
      0.68,
      0.98,
    );
  } else {
    b.circle(x, y - 5, 18 * pulse, 0.28, 0.78, 0.92, 0.3, MODE_GLOW);
    b.circle(x, y - 5, 4.5, 0.55, 0.9, 1.0, 0.88, MODE_CIRCLE);
  }
}

function drawFlasks(b: EntityBatch, frame: LamplightRenderFrame): void {
  for (let i = 0; i < frame.flasks.length; i++) {
    const f = frame.flasks[i];
    if (f.collected) continue;
    const fx = f.x;
    const fy = f.y + Math.sin(f.bobPhase) * 3;
    const pulse = 0.92 + 0.08 * Math.sin(f.bobPhase * 2.1);

    b.circle(fx, fy, 30 * pulse, 1.0, 0.66, 0.16, 0.38, MODE_GLOW);
    b.circle(fx, fy + 2, 9.6, 0.03, 0.04, 0.06, 0.96, MODE_CIRCLE);
    b.segment(fx, fy - 5, fx, fy - 11, 3.8, 3.3, 0.04, 0.05, 0.08, 1);
    b.circle(fx, fy + 2.5, 7.1, 0.98, 0.64, 0.14, 0.98, MODE_CIRCLE);
    b.circle(fx - 1.5, fy + 1, 3.8, 1.0, 0.9, 0.5, 0.94, MODE_CIRCLE);
    b.segment(fx, fy - 9, fx, fy - 12.5, 2.8, 2.8, 0.68, 0.44, 0.22, 1);
    b.circle(fx - 2.6, fy - 0.5, 1.9, 1.0, 0.98, 0.88, 0.96, MODE_CIRCLE);
  }
}

function drawStalker(b: EntityBatch, st: RenderStalker, hero: RenderHero, time: number): void {
  const lightHit = Math.max(st.blindness, estimateLightAt(hero, st.x, st.y));
  const rimMix = Math.min(1, lightHit * 1.45);

  // Холодный бирюзовый кант в темноте → раскалённый янтарный ободок в луче фонаря
  const rimR = 0.14 + rimMix * 0.86;
  const rimG = 0.6 + rimMix * 0.22;
  const rimB = 0.8 - rimMix * 0.54;

  const toLx = hero.lanternX - st.x;
  const toLy = hero.lanternY - st.y;
  const toLd = Math.hypot(toLx, toLy) || 1;
  const rimOx = (toLx / toLd) * 2.1;
  const rimOy = (toLy / toLd) * 2.1;

  // 1. Вспышка ослепления на преследователе в луче
  if (st.blindness > 0.08 || rimMix > 0.35) {
    const aura = Math.max(st.blindness, rimMix * 0.55);
    b.circle(st.x, st.y, st.radius * (2.5 + aura * 0.9), 1.0, 0.72, 0.24, 0.34 * aura, MODE_GLOW);
  }

  // 2. Хвост (Verlet цепочка)
  const tail = st.tailPoints;
  const tNodes = tail.length >>> 1;
  for (let pass = 0; pass < 2; pass++) {
    const isRim = pass === 0;
    const cr = isRim ? rimR : 0.02;
    const cg = isRim ? rimG : 0.025;
    const cb = isRim ? rimB : 0.038;
    const ca = isRim ? 0.28 + rimMix * 0.62 : 0.99;
    const ox = isRim ? rimOx * 0.85 : 0;
    const oy = isRim ? rimOy * 0.85 : 0;
    const pad = isRim ? 1.3 : 0;

    for (let k = 0; k < tNodes - 1; k++) {
      const u0 = k / Math.max(1, tNodes - 1);
      const u1 = (k + 1) / Math.max(1, tNodes - 1);
      const w0 = (1 - u0 * 0.78) * 6.0 + pad;
      const w1 = (1 - u1 * 0.78) * 6.0 + pad;
      b.segment(
        tail[k * 2] + ox,
        tail[k * 2 + 1] + oy,
        tail[(k + 1) * 2] + ox,
        tail[(k + 1) * 2 + 1] + oy,
        w0,
        w1,
        cr,
        cg,
        cb,
        ca,
      );
    }
  }

  // 3. Мускулистые хищные лапы (Verlet) — утолщённое бедро, сужающееся к когтям
  const limbs = st.limbPoints;
  const lCount = limbs.length >>> 1;
  const dir = st.facing >= 0 ? 1 : -1;
  for (let k = 0; k < lCount; k++) {
    const lx = limbs[k * 2];
    const ly = limbs[k * 2 + 1];
    const rootX = st.x + (k < 2 ? dir * 6 : -dir * 7);
    const rootY = st.y + 3;
    const mx = (rootX + lx) * 0.5 + (k < 2 ? dir * 3.5 : -dir * 4.5);
    const my = (rootY + ly) * 0.5 - 4.5;

    b.segment(
      rootX + rimOx * 0.55,
      rootY + rimOy * 0.55,
      mx + rimOx * 0.55,
      my + rimOy * 0.55,
      4.6,
      3.1,
      rimR,
      rimG,
      rimB,
      0.26 + rimMix * 0.6,
    );
    b.segment(
      mx + rimOx * 0.55,
      my + rimOy * 0.55,
      lx + rimOx * 0.55,
      ly + rimOy * 0.55,
      2.9,
      1.4,
      rimR,
      rimG,
      rimB,
      0.24 + rimMix * 0.58,
    );

    b.segment(rootX, rootY, mx, my, 4.2, 2.6, 0.02, 0.025, 0.038, 0.99);
    b.segment(mx, my, lx, ly, 2.4, 1.0, 0.02, 0.025, 0.038, 0.99);
  }

  // 4. Приземистый хищный корпус, выгнутая спина, голова и заострённые уши
  const crouch = st.mode === STALKER_JUMP ? -2.0 : st.mode === STALKER_BLINDED ? 2.5 : 0;
  const hx = st.x + dir * 8.5;
  const hy = st.y - 4.5 + crouch;

  b.segment(
    st.x - dir * 9 + rimOx,
    st.y + 2 + rimOy,
    hx + rimOx,
    hy + rimOy,
    12.2,
    9.8,
    rimR,
    rimG,
    rimB,
    0.34 + rimMix * 0.62,
  );
  b.circle(hx + rimOx, hy + rimOy, 10.6, rimR, rimG, rimB, 0.38 + rimMix * 0.6, MODE_CIRCLE);

  b.segment(st.x - dir * 9, st.y + 2, hx, hy, 11.4, 9.0, 0.018, 0.022, 0.035, 1);
  b.circle(st.x - dir * 2, st.y + 1, st.radius * 0.82, 0.018, 0.022, 0.035, 1, MODE_CIRCLE);
  b.circle(hx, hy, 9.6, 0.018, 0.022, 0.035, 1, MODE_CIRCLE);
  // Заострённая пасть и уши-рожки
  b.tri(hx + dir * 5, hy - 2, hx + dir * 13, hy + 2, hx + dir * 3, hy + 6, 0.018, 0.022, 0.035, 1);
  b.tri(hx - dir * 1, hy - 6, hx - dir * 12, hy - 16, hx - dir * 7, hy - 2, 0.018, 0.022, 0.035, 1);
  b.tri(hx + dir * 3, hy - 6, hx - dir * 4, hy - 15, hx - dir * 2, hy - 4, 0.018, 0.022, 0.035, 1);

  // 5. Светящиеся раскосые бирюзовые глаза (визитная карточка во тьме)
  const eyePulse = 0.88 + 0.12 * Math.sin(time * 6.0 + st.x * 0.05);
  const blinded = st.blindness > 0.35;
  const er = blinded ? 1.0 : 0.22;
  const eg = blinded ? 0.92 : 0.97;
  const eb = blinded ? 0.64 : 1.0;

  const ex1 = st.eyeX + dir * 1.5;
  const ey1 = st.eyeY - 0.5 + crouch * 0.4;
  const ex2 = ex1 - dir * 5.0;
  const ey2 = ey1 - 1.4;

  b.circle(ex1, ey1, (blinded ? 17 : 14) * eyePulse, er, eg, eb, 0.52, MODE_GLOW);
  b.circle(ex2, ey2, 9.5 * eyePulse, er, eg, eb, 0.34, MODE_GLOW);
  // Острые раскосые зрачки
  b.segment(ex1 - dir * 2.6, ey1 - 1.1, ex1 + dir * 2.4, ey1 + 0.7, 2.0, 0.9, er, eg, eb, 1);
  b.circle(ex1, ey1, 1.8, 0.96, 1.0, 1.0, 1, MODE_CIRCLE);
  b.segment(ex2 - dir * 1.8, ey2 - 0.8, ex2 + dir * 1.6, ey2 + 0.5, 1.5, 0.7, er, eg, eb, 0.95);
}

function drawHero(b: EntityBatch, hero: RenderHero, time: number): void {
  const { x, y, vx, vy, halfW, halfH, facing, onGround, wallSlide, runPhase } = hero;
  const dir = facing >= 0 ? 1 : -1;
  const speed = Math.hypot(vx, vy);
  const speedNorm = Math.min(1, Math.abs(vx) / 260);
  const lean = onGround ? dir * speedNorm * 4.0 : Math.max(-6, Math.min(6, vx * 0.022));

  // Вектор к фонарю для направленного тёплого контрового света
  const toLx = hero.lanternX - x;
  const toLy = hero.lanternY - y;
  const toLd = Math.hypot(toLx, toLy) || 1;
  const rx = (toLx / toLd) * 2.0;
  const ry = (toLy / toLd) * 2.0;
  const rimA = 0.62 + 0.38 * hero.flicker;

  const headX = x + lean * 0.75;
  const headY = y - halfH + 7;
  const shX = headX - dir * 1;
  const shY = headY + 7;
  const hipX = x - lean * 0.25;
  const hipY = y + 4;
  const footY = y + halfH - 1;

  // 0. Тонкие графические штрихи траектории прыжка (читаемость вектора движения на стоп-кадре!)
  if (!onGround && speed > 140) {
    const nvx = -vx / speed;
    const nvy = -vy / speed;
    for (let i = 0; i < 2; i++) {
      const off = i === 0 ? -9 : 11;
      const sx = hipX + nvx * 16 - nvy * off;
      const sy = hipY + nvy * 16 + nvx * off;
      b.segment(sx, sy, sx + nvx * 34, sy + nvy * 34, 1.3, 0.3, 0.65, 0.72, 0.85, 0.24);
    }
  }

  // 1. Выразительный развевающийся плащ-шарф курьера (сужающийся острый шлейф, без «квадратного» края)
  const trailDirX = onGround ? -dir : -Math.sign(vx || dir);
  const wave = Math.sin(time * 9.5 + runPhase * 6.28) * 2.8;
  const cMidX = shX + trailDirX * 15;
  const cMidY = shY + 3 + Math.max(-4, Math.min(7, -vy * 0.025)) + wave * 0.5;
  const cTipX = shX + trailDirX * 30;
  const cTipY = shY - 3 + Math.max(-6, Math.min(9, -vy * 0.04)) + wave;
  const cLowX = hipX + trailDirX * 13;
  const cLowY = hipY + 8 + wave * 0.4;

  // Тёплая кромка плаща + заострённый графический силуэт
  b.segment(
    shX + rx,
    shY - 1 + ry,
    cTipX + rx * 0.5,
    cTipY + ry * 0.5,
    2.0,
    0.7,
    1.0,
    0.76,
    0.32,
    rimA * 0.74,
  );
  b.tri(shX, shY - 2, cTipX, cTipY, cMidX, cMidY + 5, 0.04, 0.052, 0.082, 0.98);
  b.tri(shX, shY - 1, cMidX, cMidY + 5, cLowX, cLowY, 0.04, 0.052, 0.082, 0.98);
  b.tri(shX, shY, cLowX, cLowY, hipX - dir * 2, hipY + 4, 0.04, 0.052, 0.082, 0.98);

  // 2. Атлетичные согнутые ноги с коленом (сразу читается длинный прыжок через провал!)
  let fKneeX: number, fKneeY: number, fFootX: number, fFootY: number;
  let bKneeX: number, bKneeY: number, bFootX: number, bFootY: number;

  if (!onGround && wallSlide === 0) {
    // Передняя нога поджата вперёд-вверх, задняя оттолкнулась назад
    fKneeX = hipX + dir * 9;
    fKneeY = hipY + 6;
    fFootX = hipX + dir * 12;
    fFootY = footY - 4;

    bKneeX = hipX - dir * 7;
    bKneeY = hipY + 9;
    bFootX = hipX - dir * 15;
    bFootY = footY + 1;
  } else if (wallSlide !== 0) {
    fKneeX = hipX + wallSlide * 5;
    fKneeY = hipY + 7;
    fFootX = hipX + wallSlide * 7;
    fFootY = footY - 3;
    bKneeX = hipX + wallSlide * 3;
    bKneeY = hipY + 10;
    bFootX = hipX + wallSlide * 6;
    bFootY = footY + 1;
  } else {
    const ph = runPhase * Math.PI * 2;
    const s1 = Math.sin(ph) * 10 * speedNorm;
    const s2 = -s1;
    fKneeX = hipX + s1 * 0.6 + dir * 2;
    fKneeY = hipY + 8 - Math.max(0, s1 * dir * 0.25);
    fFootX = hipX + s1;
    fFootY = footY - Math.max(0, s1 * dir * 0.35);

    bKneeX = hipX + s2 * 0.6 + dir * 2;
    bKneeY = hipY + 8 - Math.max(0, s2 * dir * 0.25);
    bFootX = hipX + s2;
    bFootY = footY - Math.max(0, s2 * dir * 0.35);
  }

  // Задняя нога
  b.segment(
    hipX + rx * 0.6,
    hipY + ry * 0.6,
    bKneeX + rx * 0.6,
    bKneeY + ry * 0.6,
    4.2,
    3.4,
    0.96,
    0.66,
    0.24,
    rimA * 0.65,
  );
  b.segment(
    bKneeX + rx * 0.6,
    bKneeY + ry * 0.6,
    bFootX + rx * 0.6,
    bFootY + ry * 0.6,
    3.2,
    2.6,
    0.96,
    0.66,
    0.24,
    rimA * 0.65,
  );
  b.segment(hipX, hipY, bKneeX, bKneeY, 3.8, 3.0, 0.03, 0.04, 0.062, 1);
  b.segment(bKneeX, bKneeY, bFootX, bFootY, 2.9, 2.4, 0.03, 0.04, 0.062, 1);

  // Передняя нога
  b.segment(
    hipX + rx * 0.7,
    hipY + ry * 0.7,
    fKneeX + rx * 0.7,
    fKneeY + ry * 0.7,
    4.4,
    3.5,
    1.0,
    0.76,
    0.32,
    rimA * 0.82,
  );
  b.segment(
    fKneeX + rx * 0.7,
    fKneeY + ry * 0.7,
    fFootX + rx * 0.7,
    fFootY + ry * 0.7,
    3.4,
    2.8,
    1.0,
    0.76,
    0.32,
    rimA * 0.82,
  );
  b.segment(hipX, hipY, fKneeX, fKneeY, 4.0, 3.1, 0.045, 0.058, 0.088, 1);
  b.segment(fKneeX, fKneeY, fFootX, fFootY, 3.0, 2.5, 0.045, 0.058, 0.088, 1);

  // 3. Торс и капюшон курьера
  b.segment(
    shX + rx,
    shY + ry,
    hipX + rx,
    hipY + ry,
    halfW * 0.78,
    halfW * 0.64,
    1.0,
    0.8,
    0.36,
    rimA,
  );
  b.circle(headX + rx, headY + ry, 7.6, 1.0, 0.82, 0.38, rimA, MODE_CIRCLE);

  b.segment(shX, shY, hipX, hipY, halfW * 0.72, halfW * 0.58, 0.045, 0.06, 0.09, 1);
  b.circle(headX, headY, 7.0, 0.05, 0.066, 0.1, 1, MODE_CIRCLE);
  // Острый капюшон сзади и козырёк спереди
  b.tri(
    headX - dir * 2,
    headY - 6,
    headX - dir * 11,
    headY + 2,
    headX - dir * 1,
    headY + 5,
    0.05,
    0.066,
    0.1,
    1,
  );
  b.tri(
    headX + dir * 2,
    headY - 4,
    headX + dir * 9.5,
    headY - 1,
    headX + dir * 2,
    headY + 2,
    0.05,
    0.066,
    0.1,
    1,
  );

  // 4. Свободная рука вперёд (баланс в прыжке) + рука с фонарём
  if (!onGround) {
    const reachX = shX + dir * 12;
    const reachY = shY + 2;
    b.segment(shX, shY, reachX, reachY, 2.8, 2.0, 0.045, 0.06, 0.09, 1);
  }

  const lx = hero.lanternX;
  const ly = hero.lanternY;
  const handX = lx - (toLx / toLd) * 3;
  const handY = ly - 3;
  b.segment(
    shX + rx * 0.7,
    shY + ry * 0.7,
    handX + rx * 0.7,
    handY + ry * 0.7,
    3.2,
    2.4,
    1.0,
    0.84,
    0.42,
    rimA,
  );
  b.segment(shX, shY, handX, handY, 2.8, 2.1, 0.055, 0.072, 0.105, 1);

  // 5. Латунный масляный фонарь и раскалённое янтарное ядро
  b.circle(lx, ly, 30 * hero.flicker, 1.0, 0.78, 0.3, 0.56 * hero.flicker, MODE_GLOW);
  b.segment(lx, ly - 6, lx, ly + 6, 4.8, 4.8, 0.14, 0.095, 0.055, 1);
  b.circle(lx, ly, 4.3, 1.0, 0.84, 0.36, 0.99, MODE_CIRCLE);
  b.circle(lx, ly, 2.4, 1.0, 0.99, 0.88, 1, MODE_CIRCLE);
}

export function buildWorldEntities(batch: EntityBatch, frame: LamplightRenderFrame): void {
  batch.reset();
  const time = (frame.tick + frame.alpha) / 60;
  drawBeacon(batch, frame, time);
  drawFlasks(batch, frame);
  for (let i = 0; i < frame.stalkers.length; i++) {
    drawStalker(batch, frame.stalkers[i], frame.hero, time);
  }
  drawHero(batch, frame.hero, time);
}

export function buildHudEntities(batch: EntityBatch, frame: LamplightRenderFrame): void {
  batch.reset();
  const { width, height, hero, outcome } = frame;
  const oil = Math.max(0, Math.min(1, hero.oil));

  // Миниатюрный значок капли масла + латунная шкала в верхнем левом углу
  const ix = 22;
  const iy = 21;
  batch.circle(ix, iy, 12, 1.0, 0.68, 0.2, 0.28, MODE_GLOW);
  batch.circle(ix, iy + 1, 5.2, 0.04, 0.05, 0.08, 0.95, MODE_CIRCLE);
  batch.circle(ix, iy + 1.2, 3.6, 0.98, 0.68, 0.18, 0.98, MODE_CIRCLE);
  batch.tri(ix - 3.2, iy, ix, iy - 6.5, ix + 3.2, iy, 0.98, 0.76, 0.28, 0.98);

  const x = 36;
  const y = 16;
  const w = 138;
  const h = 10;
  batch.rect(x - 2, y - 2, w + 4, h + 4, 0.03, 0.04, 0.06, 0.84);
  batch.rect(x - 1, y - 1, w + 2, h + 2, 0.48, 0.36, 0.2, 0.7);
  batch.rect(x, y, w, h, 0.05, 0.065, 0.095, 0.94);

  const fillW = Math.round(w * oil);
  if (fillW > 0) {
    const low = oil < 0.22;
    batch.rect(x, y, fillW, h, low ? 0.94 : 0.96, low ? 0.28 : 0.64, 0.16, 0.96);
    batch.rect(x, y, fillW, 3, 1.0, low ? 0.56 : 0.88, low ? 0.36 : 0.48, 0.85);
  }

  if (outcome === OUTCOME_WON || outcome === OUTCOME_CAUGHT) {
    const won = outcome === OUTCOME_WON;
    batch.rect(0, height * 0.44, width, 56, 0.02, 0.03, 0.05, 0.68);
    batch.rect(
      0,
      height * 0.44,
      width,
      2,
      won ? 1.0 : 0.24,
      won ? 0.78 : 0.92,
      won ? 0.3 : 1.0,
      0.9,
    );
    batch.rect(
      0,
      height * 0.44 + 54,
      width,
      2,
      won ? 1.0 : 0.24,
      won ? 0.78 : 0.92,
      won ? 0.3 : 1.0,
      0.9,
    );
    batch.circle(
      width * 0.5,
      height * 0.44 + 28,
      36,
      won ? 1.0 : 0.22,
      won ? 0.76 : 0.92,
      won ? 0.26 : 1.0,
      0.45,
      MODE_GLOW,
    );
  }
}
