/**
 * Динамические 3D-эффекты (столб маяка, следы колёс, шлейф пыли, пламя нитро)
 * и компактный 2D-векторный HUD (компас маяка, таймер энергии, счёт, спидометр и нитро)
 * для Horizon Drift.
 */

import type { HorizonRenderFrame } from '../types';

export const FX3D_STRIDE_FLOATS = 10; // x, y, z, r, g, b, a, u, v, kind
export const HUD_STRIDE_FLOATS = 10; // x, y, r, g, b, a, lx, ly, kind, extra

/** Zero-alloc батч полупрозрачных 3D-эффектов (луч маяка, следы, пыль, нитро). */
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
    r: number,
    g: number,
    b: number,
    a: number,
    kind: number,
  ): void {
    this.ensure(6);
    this.push(p0[0], p0[1], p0[2], r, g, b, a, u0, v0, kind);
    this.push(p1[0], p1[1], p1[2], r, g, b, a, u1, v0, kind);
    this.push(p2[0], p2[1], p2[2], r, g, b, a, u1, v1, kind);
    this.push(p0[0], p0[1], p0[2], r, g, b, a, u0, v0, kind);
    this.push(p2[0], p2[1], p2[2], r, g, b, a, u1, v1, kind);
    this.push(p3[0], p3[1], p3[2], r, g, b, a, u0, v1, kind);
  }
}

/** Собирает 3D-эффекты: высокий бирюзовый столб маяка, двойные следы колёс, пыль и выхлоп нитро. */
export function buildHorizonFx3D(fx: Fx3DBatch, frame: HorizonRenderFrame): void {
  fx.clear();

  // 1. Высокий полупрозрачный бирюзовый световой столб маяка (виден издалека над дюнами!)
  const [bx, by, bz] = frame.beacon.pos;
  const beamH = 148;
  const baseHalfW = 2.6 + frame.beacon.pulse * 0.45;
  const topHalfW = 4.2;
  const beamAlpha = 0.72 + frame.beacon.pulse * 0.18;

  // 3 пересекающихся вертикальных плоскости под 60° (читается одинаково ярко с любого ракурса)
  for (let p = 0; p < 3; p++) {
    const ang = (p * Math.PI) / 3;
    const dxB = Math.cos(ang) * baseHalfW;
    const dzB = Math.sin(ang) * baseHalfW;
    const dxT = Math.cos(ang) * topHalfW;
    const dzT = Math.sin(ang) * topHalfW;
    fx.quad(
      [bx - dxB, by + 0.5, bz - dzB],
      [bx + dxB, by + 0.5, bz + dzB],
      [bx + dxT, by + beamH, bz + dzT],
      [bx - dxT, by + beamH, bz - dzT],
      -1,
      0,
      1,
      1,
      0.16,
      0.92,
      0.95,
      beamAlpha,
      0,
    );
  }

  // 2. Вектор «вправо» и «вверх» камеры для биллбордов пыли и пламени нитро
  const cam = frame.camera;
  const fdx = cam.target[0] - cam.eye[0];
  const fdy = cam.target[1] - cam.eye[1];
  const fdz = cam.target[2] - cam.eye[2];
  const fl = Math.hypot(fdx, fdy, fdz) || 1;
  const fxN = fdx / fl;
  const fyN = fdy / fl;
  const fzN = fdz / fl;
  // right = normalize(cross(fwd, up=(0,1,0))) = (-fzN, 0, fxN)
  const rLen = Math.hypot(-fzN, fxN) || 1;
  const rx = -fzN / rLen;
  const rz = fxN / rLen;
  // camUp = cross(right, fwd)
  const ux = -rz * fyN;
  const uy = rz * fxN - rx * fzN;
  const uz = rx * fyN;

  const addBillboard = (
    cx: number,
    cy: number,
    cz: number,
    rad: number,
    r: number,
    g: number,
    b: number,
    a: number,
  ): void => {
    if (a <= 0.005 || rad <= 0.05) return;
    const rrx = rx * rad;
    const rrz = rz * rad;
    const uux = ux * rad;
    const uuy = uy * rad;
    const uuz = uz * rad;
    fx.quad(
      [cx - rrx - uux, cy - uuy, cz - rrz - uuz],
      [cx + rrx - uux, cy - uuy, cz + rrz - uuz],
      [cx + rrx + uux, cy + uuy, cz + rrz + uuz],
      [cx - rrx + uux, cy + uuy, cz - rrz + uuz],
      -1,
      -1,
      1,
      1,
      r,
      g,
      b,
      a,
      2,
    );
  };

  // 3. Ленты следов колёс + шлейф пыли и нитро позади багги
  const tr = frame.trail;
  const trackOffset = 0.92;
  const trackHalfW = 0.24;
  for (let i = 0; i < tr.length - 1; i++) {
    const a = tr[i];
    const b = tr[i + 1];
    const segDist = Math.hypot(b.x - a.x, b.z - a.z);
    if (segDist > 12 || segDist < 0.05) continue;

    const rightAx = Math.cos(a.yaw);
    const rightAz = -Math.sin(a.yaw);
    const rightBx = Math.cos(b.yaw);
    const rightBz = -Math.sin(b.yaw);
    const fade = Math.min(a.alpha, b.alpha);
    const trackAlpha = fade * (0.34 + 0.36 * Math.max(a.drift, b.drift));

    // Левый и правый след на песке
    for (const side of [-1, 1]) {
      const aCx = a.x + rightAx * side * trackOffset;
      const aCz = a.z + rightAz * side * trackOffset;
      const bCx = b.x + rightBx * side * trackOffset;
      const bCz = b.z + rightBz * side * trackOffset;
      fx.quad(
        [aCx - rightAx * trackHalfW, a.y + 0.08, aCz - rightAz * trackHalfW],
        [aCx + rightAx * trackHalfW, a.y + 0.08, aCz + rightAz * trackHalfW],
        [bCx + rightBx * trackHalfW, b.y + 0.08, bCz + rightBz * trackHalfW],
        [bCx - rightBx * trackHalfW, b.y + 0.08, bCz - rightBz * trackHalfW],
        -1,
        0,
        1,
        1,
        0.34,
        0.16,
        0.18,
        trackAlpha,
        1,
      );
    }

    // Клубы тёплой золотистой пыли позади задних колёс (усиливаются в дрифте и на скорости)
    if (i % 2 === 0 || b.drift > 0.25) {
      const puffRad = 0.55 + (1 - fade) * 1.35 + b.drift * 0.75;
      const puffAlpha = fade * (0.16 + b.drift * 0.34);
      const liftY = 0.38 + (1 - fade) * 0.85;
      for (const side of [-1, 1]) {
        addBillboard(
          b.x + rightBx * side * (trackOffset + 0.12),
          b.y + liftY,
          b.z + rightBz * side * (trackOffset + 0.12),
          puffRad,
          0.96,
          0.66,
          0.38,
          puffAlpha,
        );
      }
    }

    // Бирюзово-золотой хвост нитро
    if (b.nitro) {
      addBillboard(b.x, b.y + 0.75, b.z, 0.65 + (1 - fade) * 0.45, 0.28, 0.94, 1.0, fade * 0.55);
    }
  }

  // 4. Живые вспышки нитро-сопел прямо за кормой багги
  if (frame.buggy.nitroActive) {
    const m = frame.buggy.bodyModel;
    const toWorld = (lx: number, ly: number, lz: number): [number, number, number] => [
      m[0] * lx + m[4] * ly + m[8] * lz + m[12],
      m[1] * lx + m[5] * ly + m[9] * lz + m[13],
      m[2] * lx + m[6] * ly + m[10] * lz + m[14],
    ];
    const flicker = 0.85 + 0.15 * Math.sin(frame.elapsedTime * 36);
    for (const sx of [-0.46, 0.46]) {
      const p1 = toWorld(sx, 0.74, 2.02);
      const p2 = toWorld(sx, 0.72, 2.55);
      addBillboard(p1[0], p1[1], p1[2], 0.52 * flicker, 0.65, 1.0, 1.0, 0.88);
      addBillboard(p2[0], p2[1], p2[2], 0.72 * flicker, 0.22, 0.9, 1.0, 0.56);
    }
  }
}

/** Компактный векторный 2D HUD-батч (аналогичен ShapeBatch из Jade Serpent). */
export class HudBatch {
  data: Float32Array;
  vertexCount = 0;

  constructor(initialVerts = 4096) {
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
    if (len < 1e-3) return;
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

const HUD_GLYPHS: Record<string, readonly (readonly [number, number, number, number])[]> = {
  '0': [
    [0, 0, 1, 0],
    [1, 0, 1, 1],
    [1, 1, 0, 1],
    [0, 1, 0, 0],
  ],
  '1': [[0.65, 0, 0.65, 1]],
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
  S: [
    [1, 0, 0, 0],
    [0, 0, 0, 0.5],
    [0, 0.5, 1, 0.5],
    [1, 0.5, 1, 1],
    [1, 1, 0, 1],
  ],
  M: [
    [0, 1, 0, 0],
    [0, 0, 0.5, 0.55],
    [0.5, 0.55, 1, 0],
    [1, 0, 1, 1],
  ],
  K: [
    [0, 0, 0, 1],
    [1, 0, 0, 0.5],
    [0, 0.5, 1, 1],
  ],
  H: [
    [0, 0, 0, 1],
    [1, 0, 1, 1],
    [0, 0.5, 1, 0.5],
  ],
  N: [
    [0, 1, 0, 0],
    [0, 0, 1, 1],
    [1, 1, 1, 0],
  ],
  I: [[0.5, 0, 0.5, 1]],
  T: [
    [0, 0, 1, 0],
    [0.5, 0, 0.5, 1],
  ],
  R: [
    [0, 1, 0, 0],
    [0, 0, 1, 0],
    [1, 0, 1, 0.5],
    [1, 0.5, 0, 0.5],
    [0.35, 0.5, 1, 1],
  ],
  O: [
    [0, 0, 1, 0],
    [1, 0, 1, 1],
    [1, 1, 0, 1],
    [0, 1, 0, 0],
  ],
  A: [
    [0, 1, 0.5, 0],
    [0.5, 0, 1, 1],
    [0.2, 0.65, 0.8, 0.65],
  ],
  '/': [[0.9, 0, 0.1, 1]],
};

function drawHudText(
  hud: HudBatch,
  text: string,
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
  let cursor = x;
  const step = gw + stroke * 2.5;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === ' ') {
      cursor += gw * 0.65;
      continue;
    }
    const segs = HUD_GLYPHS[ch];
    if (segs) {
      for (let k = 0; k < segs.length; k++) {
        const s = segs[k];
        hud.capsule(
          cursor + s[0] * gw,
          y + s[1] * gh,
          cursor + s[2] * gw,
          y + s[3] * gh,
          stroke,
          r,
          g,
          b,
          a,
        );
      }
    }
    cursor += step;
  }
}

/** Собирает компактный закатный HUD: компас маяка, таймер энергии, счёт, спидометр и нитро. */
export function buildHorizonHud(
  hud: HudBatch,
  frame: HorizonRenderFrame,
  width: number,
  height: number,
): void {
  hud.clear();
  const h = frame.hud;

  // 1. Верхний центр: компас направления на маяк + дистанция в метрах
  const compW = 240;
  const compX = (width - compW) * 0.5;
  const compY = 14;
  hud.rect(compX, compY, compW, 24, 0.11, 0.08, 0.18, 0.72);
  hud.capsule(compX + 2, compY, compX + compW - 2, compY, 1.1, 0.98, 0.66, 0.34, 0.75);
  hud.capsule(compX + 2, compY + 24, compX + compW - 2, compY + 24, 1.1, 0.98, 0.66, 0.34, 0.75);

  // Деления шкалы компаса (центр = прямо по курсу)
  for (let i = -4; i <= 4; i++) {
    const tx = compX + compW * 0.5 + i * 26;
    const th = i === 0 ? 12 : 6;
    hud.rect(tx - 0.8, compY + 12 - th * 0.5, 1.6, th, 0.95, 0.78, 0.56, i === 0 ? 0.75 : 0.35);
  }

  // Бирюзовый ромб-указатель на целевой маяк (отклонение compassAngle ∈ [-π, π])
  // Отрицательный compassAngle в СК yaw (yaw влево +, forward = (-sin, -cos)): инвертируем на экране (+право)
  const normAngle = Math.max(-1, Math.min(1, -h.compassAngle / (Math.PI * 0.6)));
  const markerX = compX + compW * 0.5 + normAngle * (compW * 0.44);
  hud.diamond(markerX, compY + 12, 7.5, 7.5, 0.18, 0.96, 0.96, 0.98);
  hud.diamond(markerX, compY + 12, 3.6, 3.6, 0.9, 1.0, 1.0, 1.0);

  // Дистанция до маяка прямо под компасом
  const distText = `${Math.round(h.beaconDistance)}M`;
  const distW = distText.length * 10.6;
  drawHudText(
    hud,
    distText,
    (width - distW) * 0.5,
    compY + 30,
    6.8,
    10,
    1.3,
    0.64,
    0.98,
    0.98,
    0.94,
  );

  // 2. Левый верхний угол: таймер солнечной энергии + маяки и счёт
  const leftW = 166;
  hud.rect(18, 14, leftW, 50, 0.11, 0.08, 0.18, 0.72);
  hud.capsule(20, 14, 16 + leftW, 14, 1.1, 0.98, 0.66, 0.34, 0.75);
  hud.capsule(20, 64, 16 + leftW, 64, 1.1, 0.98, 0.66, 0.34, 0.75);

  const timeFrac = Math.max(0, Math.min(1, h.timeLeft / Math.max(1, h.maxTime)));
  const lowTime = h.timeLeft < 10;
  const pulse = lowTime ? 0.65 + 0.35 * Math.sin(frame.elapsedTime * 11) : 1;
  hud.rect(26, 22, 104, 10, 0.06, 0.05, 0.1, 0.9);
  hud.rect(
    26,
    22,
    104 * timeFrac,
    10,
    lowTime ? 1.0 : 0.98,
    lowTime ? 0.24 : 0.68,
    lowTime ? 0.18 : 0.26,
    0.96 * pulse,
  );
  const timeNum = `${Math.ceil(Math.max(0, h.timeLeft))}`;
  drawHudText(
    hud,
    timeNum,
    136,
    21,
    6.8,
    11,
    1.35,
    1.0,
    lowTime ? 0.42 : 0.92,
    lowTime ? 0.32 : 0.68,
    0.98,
  );
  // Строчная 's' чуть ниже цифр, чтобы `45s` безошибочно отличалось от `455`!
  drawHudText(
    hud,
    'S',
    136 + timeNum.length * 10.2 + 2,
    24.5,
    5.0,
    7.5,
    1.1,
    0.96,
    lowTime ? 0.42 : 0.74,
    lowTime ? 0.32 : 0.46,
    0.92,
  );

  // Нижняя строка левой плашки: собранные маяки + счёт
  hud.diamond(32, 49, 5.5, 5.5, 0.18, 0.96, 0.96, 0.98);
  drawHudText(hud, `${h.beaconsCollected}`, 44, 43, 6.8, 11, 1.35, 0.72, 0.98, 0.98, 0.98);
  drawHudText(hud, `${Math.floor(h.score)}`, 84, 43, 6.8, 11, 1.35, 1.0, 0.94, 0.84, 0.98);

  // 3. Правый нижний угол: спидометр + полоска нитро
  const rightW = 166;
  const rx = width - 18 - rightW;
  const ry = height - 66;
  hud.rect(rx, ry, rightW, 50, 0.11, 0.08, 0.18, 0.72);
  hud.capsule(rx + 2, ry, rx + rightW - 2, ry, 1.1, 0.98, 0.66, 0.34, 0.75);
  hud.capsule(rx + 2, ry + 50, rx + rightW - 2, ry + 50, 1.1, 0.98, 0.66, 0.34, 0.75);

  const spdStr = `${Math.max(0, h.speedKmh)}`;
  drawHudText(hud, spdStr, rx + 12, ry + 10, 8.8, 14, 1.6, 1.0, 0.95, 0.86, 0.98);
  drawHudText(
    hud,
    'KM/H',
    rx + 12 + spdStr.length * 13 + 6,
    ry + 14,
    5.4,
    9,
    1.1,
    0.95,
    0.72,
    0.46,
    0.86,
  );

  // Полоска нитро
  const nitroFrac = Math.max(0, Math.min(1, h.nitro));
  const nitroOn = frame.buggy.nitroActive;
  drawHudText(hud, 'NITRO', rx + 12, ry + 33, 4.8, 8, 1.0, 0.52, 0.94, 0.98, 0.9);
  hud.rect(rx + 60, ry + 32, 94, 9, 0.06, 0.05, 0.1, 0.9);
  hud.rect(
    rx + 60,
    ry + 32,
    94 * nitroFrac,
    9,
    nitroOn ? 0.56 : 0.18,
    nitroOn ? 1.0 : 0.88,
    0.96,
    0.96,
  );

  // Индикатор прыжка AIR при отрыве от дюны
  if (h.airTime > 0.32) {
    hud.rect(rx + 96, ry - 26, 70, 20, 0.16, 0.1, 0.24, 0.8);
    drawHudText(hud, 'AIR', rx + 114, ry - 21, 7.0, 10, 1.35, 1.0, 0.84, 0.36, 0.98);
  }
}
