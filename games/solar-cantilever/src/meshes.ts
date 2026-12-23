/**
 * Процедурный генератор 3D-мешей Solar Cantilever (без внешних ассетов).
 * Генерирует индексированную геометрию с фасками и корректными нормалями
 * под Directional Shadow Map и пост-обводку Sobel по глубине/нормалям.
 */

import { BALL_RADIUS, BLOCK_HALF_SIZE, PAN_RADIUS } from './levels';
import type { ArchSpan, LevelConfig, MeshData, MeshId } from './types';

class MeshBuilder {
  private readonly pos: number[] = [];
  private readonly nrm: number[] = [];
  private readonly idx: number[] = [];

  addVertex(x: number, y: number, z: number, nx: number, ny: number, nz: number): number {
    const len = Math.hypot(nx, ny, nz) || 1;
    const id = this.pos.length / 3;
    this.pos.push(x, y, z);
    this.nrm.push(nx / len, ny / len, nz / len);
    return id;
  }

  addTriangle(a: number, b: number, c: number): void {
    this.idx.push(a, b, c);
  }

  /** Добавляет плоский четырёхугольник (CCW) с вычисленной единичной нормалью. */
  addFlatQuad(
    p0: readonly [number, number, number],
    p1: readonly [number, number, number],
    p2: readonly [number, number, number],
    p3: readonly [number, number, number],
  ): void {
    const ux = p1[0] - p0[0];
    const uy = p1[1] - p0[1];
    const uz = p1[2] - p0[2];
    const vx = p2[0] - p0[0];
    const vy = p2[1] - p0[1];
    const vz = p2[2] - p0[2];
    const nx = uy * vz - uz * vy;
    const ny = uz * vx - ux * vz;
    const nz = ux * vy - uy * vx;
    const i0 = this.addVertex(p0[0], p0[1], p0[2], nx, ny, nz);
    const i1 = this.addVertex(p1[0], p1[1], p1[2], nx, ny, nz);
    const i2 = this.addVertex(p2[0], p2[1], p2[2], nx, ny, nz);
    const i3 = this.addVertex(p3[0], p3[1], p3[2], nx, ny, nz);
    this.addTriangle(i0, i1, i2);
    this.addTriangle(i0, i2, i3);
  }

  /** Добавляет плоский треугольник (CCW) с вычисленной единичной нормалью. */
  addFlatTri(
    p0: readonly [number, number, number],
    p1: readonly [number, number, number],
    p2: readonly [number, number, number],
  ): void {
    const ux = p1[0] - p0[0];
    const uy = p1[1] - p0[1];
    const uz = p1[2] - p0[2];
    const vx = p2[0] - p0[0];
    const vy = p2[1] - p0[1];
    const vz = p2[2] - p0[2];
    const nx = uy * vz - uz * vy;
    const ny = uz * vx - ux * vz;
    const nz = ux * vy - uy * vx;
    const i0 = this.addVertex(p0[0], p0[1], p0[2], nx, ny, nz);
    const i1 = this.addVertex(p1[0], p1[1], p1[2], nx, ny, nz);
    const i2 = this.addVertex(p2[0], p2[1], p2[2], nx, ny, nz);
    this.addTriangle(i0, i1, i2);
  }

  /**
   * Добавляет архитектурный параллелепипед с чёткими фасками 45° по всем 12 рёбрам и 8 углам.
   * Split-нормали гарантируют выразительные блики и линии обводки Sobel.
   */
  addBeveledBox(
    cx: number,
    cy: number,
    cz: number,
    sx: number,
    sy: number,
    sz: number,
    bevel: number,
  ): void {
    const hx = sx * 0.5;
    const hy = sy * 0.5;
    const hz = sz * 0.5;
    const b = Math.min(bevel, hx * 0.45, hy * 0.45, hz * 0.45);
    if (b <= 1e-4) {
      this.addBox(cx, cy, cz, sx, sy, sz);
      return;
    }

    const ix = hx - b;
    const iy = hy - b;
    const iz = hz - b;

    const p = (x: number, y: number, z: number): [number, number, number] => [
      cx + x,
      cy + y,
      cz + z,
    ];

    // 6 основных граней
    this.addFlatQuad(p(-ix, -iy, hz), p(ix, -iy, hz), p(ix, iy, hz), p(-ix, iy, hz)); // +Z
    this.addFlatQuad(p(ix, -iy, -hz), p(-ix, -iy, -hz), p(-ix, iy, -hz), p(ix, iy, -hz)); // -Z
    this.addFlatQuad(p(hx, -iy, iz), p(hx, -iy, -iz), p(hx, iy, -iz), p(hx, iy, iz)); // +X
    this.addFlatQuad(p(-hx, -iy, -iz), p(-hx, -iy, iz), p(-hx, iy, iz), p(-hx, iy, -iz)); // -X
    this.addFlatQuad(p(-ix, hy, iz), p(ix, hy, iz), p(ix, hy, -iz), p(-ix, hy, -iz)); // +Y
    this.addFlatQuad(p(-ix, -hy, -iz), p(ix, -hy, -iz), p(ix, -hy, iz), p(-ix, -hy, iz)); // -Y

    // 4 верхних фаски (+Y к ±Z, ±X)
    this.addFlatQuad(p(-ix, iy, hz), p(ix, iy, hz), p(ix, hy, iz), p(-ix, hy, iz));
    this.addFlatQuad(p(ix, iy, -hz), p(-ix, iy, -hz), p(-ix, hy, -iz), p(ix, hy, -iz));
    this.addFlatQuad(p(hx, iy, iz), p(hx, iy, -iz), p(ix, hy, -iz), p(ix, hy, iz));
    this.addFlatQuad(p(-hx, iy, -iz), p(-hx, iy, iz), p(-ix, hy, iz), p(-ix, hy, -iz));

    // 4 нижних фаски (-Y к ±Z, ±X)
    this.addFlatQuad(p(-ix, -hy, iz), p(ix, -hy, iz), p(ix, -iy, hz), p(-ix, -iy, hz));
    this.addFlatQuad(p(ix, -hy, -iz), p(-ix, -hy, -iz), p(-ix, -iy, -hz), p(ix, -iy, -hz));
    this.addFlatQuad(p(ix, -hy, iz), p(ix, -hy, -iz), p(hx, -iy, -iz), p(hx, -iy, iz));
    this.addFlatQuad(p(-ix, -hy, -iz), p(-ix, -hy, iz), p(-hx, -iy, iz), p(-hx, -iy, -iz));

    // 4 вертикальных рёберных фаски (±X к ±Z)
    this.addFlatQuad(p(ix, -iy, hz), p(hx, -iy, iz), p(hx, iy, iz), p(ix, iy, hz));
    this.addFlatQuad(p(hx, -iy, -iz), p(ix, -iy, -hz), p(ix, iy, -hz), p(hx, iy, -iz));
    this.addFlatQuad(p(-ix, -iy, -hz), p(-hx, -iy, -iz), p(-hx, iy, -iz), p(-ix, iy, -hz));
    this.addFlatQuad(p(-hx, -iy, iz), p(-ix, -iy, hz), p(-ix, iy, hz), p(-hx, iy, iz));

    // 8 угловых треугольников (проверены на внешнюю CCW-ориентацию)
    this.addFlatTri(p(ix, iy, hz), p(hx, iy, iz), p(ix, hy, iz));
    this.addFlatTri(p(hx, iy, -iz), p(ix, iy, -hz), p(ix, hy, -iz));
    this.addFlatTri(p(-ix, iy, -hz), p(-hx, iy, -iz), p(-ix, hy, -iz));
    this.addFlatTri(p(-hx, iy, iz), p(-ix, iy, hz), p(-ix, hy, iz));

    this.addFlatTri(p(hx, -iy, iz), p(ix, -iy, hz), p(ix, -hy, iz));
    this.addFlatTri(p(ix, -iy, -hz), p(hx, -iy, -iz), p(ix, -hy, -iz));
    this.addFlatTri(p(-hx, -iy, -iz), p(-ix, -iy, -hz), p(-ix, -hy, -iz));
    this.addFlatTri(p(-ix, -iy, hz), p(-hx, -iy, iz), p(-ix, -hy, iz));
  }

  /** Простой параллелепипед без фасок (для мелких соединительных деталей). */
  addBox(cx: number, cy: number, cz: number, sx: number, sy: number, sz: number): void {
    const hx = sx * 0.5;
    const hy = sy * 0.5;
    const hz = sz * 0.5;
    const p = (x: number, y: number, z: number): [number, number, number] => [
      cx + x,
      cy + y,
      cz + z,
    ];
    this.addFlatQuad(p(-hx, -hy, hz), p(hx, -hy, hz), p(hx, hy, hz), p(-hx, hy, hz));
    this.addFlatQuad(p(hx, -hy, -hz), p(-hx, -hy, -hz), p(-hx, hy, -hz), p(hx, hy, -hz));
    this.addFlatQuad(p(hx, -hy, hz), p(hx, -hy, -hz), p(hx, hy, -hz), p(hx, hy, hz));
    this.addFlatQuad(p(-hx, -hy, -hz), p(-hx, -hy, hz), p(-hx, hy, hz), p(-hx, hy, -hz));
    this.addFlatQuad(p(-hx, hy, hz), p(hx, hy, hz), p(hx, hy, -hz), p(-hx, hy, -hz));
    this.addFlatQuad(p(-hx, -hy, -hz), p(hx, -hy, -hz), p(hx, -hy, hz), p(-hx, -hy, hz));
  }

  /**
   * Добавляет усечённый конус/цилиндр вдоль оси Y или Z (с крышками).
   */
  addCylinder(
    cx: number,
    cy: number,
    cz: number,
    rTop: number,
    rBot: number,
    height: number,
    segments: number,
    axis: 'y' | 'z' = 'y',
    smoothSides = true,
  ): void {
    const half = height * 0.5;
    const slope = (rBot - rTop) / (height || 1);

    const toWorld = (u: number, h: number, v: number): [number, number, number] =>
      axis === 'y' ? [cx + u, cy + h, cz + v] : [cx + u, cy + v, cz + h];

    const toNorm = (nu: number, nh: number, nv: number): [number, number, number] =>
      axis === 'y' ? [nu, nh, nv] : [nu, nv, nh];

    // Боковая поверхность
    for (let i = 0; i < segments; i++) {
      const a0 = (i / segments) * Math.PI * 2;
      const a1 = ((i + 1) / segments) * Math.PI * 2;
      const c0 = Math.cos(a0);
      const s0 = Math.sin(a0);
      const c1 = Math.cos(a1);
      const s1 = Math.sin(a1);

      const p00 = toWorld(c0 * rBot, -half, s0 * rBot);
      const p10 = toWorld(c1 * rBot, -half, s1 * rBot);
      const p11 = toWorld(c1 * rTop, half, s1 * rTop);
      const p01 = toWorld(c0 * rTop, half, s0 * rTop);

      if (smoothSides) {
        const n0 = toNorm(c0, slope, s0);
        const n1 = toNorm(c1, slope, s1);
        const i0 = this.addVertex(p00[0], p00[1], p00[2], n0[0], n0[1], n0[2]);
        const i1 = this.addVertex(p10[0], p10[1], p10[2], n1[0], n1[1], n1[2]);
        const i2 = this.addVertex(p11[0], p11[1], p11[2], n1[0], n1[1], n1[2]);
        const i3 = this.addVertex(p01[0], p01[1], p01[2], n0[0], n0[1], n0[2]);
        // Для оси Y угол от +X к +Z идёт по часовой сверху -> порядок (i0, i3, i2, i1) даёт внешнюю CCW нормаль
        if (axis === 'y') {
          this.addTriangle(i0, i3, i2);
          this.addTriangle(i0, i2, i1);
        } else {
          this.addTriangle(i0, i1, i2);
          this.addTriangle(i0, i2, i3);
        }
      } else if (axis === 'y') {
        this.addFlatQuad(p00, p01, p11, p10);
      } else {
        this.addFlatQuad(p00, p10, p11, p01);
      }
    }

    // Верхняя крышка (+half)
    if (rTop > 1e-4) {
      const topCenter = toWorld(0, half, 0);
      const nTop = toNorm(0, 1, 0);
      const centerIdx = this.addVertex(
        topCenter[0],
        topCenter[1],
        topCenter[2],
        nTop[0],
        nTop[1],
        nTop[2],
      );
      const ring: number[] = [];
      for (let i = 0; i < segments; i++) {
        const a = (i / segments) * Math.PI * 2;
        const pt = toWorld(Math.cos(a) * rTop, half, Math.sin(a) * rTop);
        ring.push(this.addVertex(pt[0], pt[1], pt[2], nTop[0], nTop[1], nTop[2]));
      }
      for (let i = 0; i < segments; i++) {
        const next = (i + 1) % segments;
        if (axis === 'y') {
          this.addTriangle(centerIdx, ring[next], ring[i]);
        } else {
          this.addTriangle(centerIdx, ring[i], ring[next]);
        }
      }
    }

    // Нижняя крышка (-half)
    if (rBot > 1e-4) {
      const botCenter = toWorld(0, -half, 0);
      const nBot = toNorm(0, -1, 0);
      const centerIdx = this.addVertex(
        botCenter[0],
        botCenter[1],
        botCenter[2],
        nBot[0],
        nBot[1],
        nBot[2],
      );
      const ring: number[] = [];
      for (let i = 0; i < segments; i++) {
        const a = (i / segments) * Math.PI * 2;
        const pt = toWorld(Math.cos(a) * rBot, -half, Math.sin(a) * rBot);
        ring.push(this.addVertex(pt[0], pt[1], pt[2], nBot[0], nBot[1], nBot[2]));
      }
      for (let i = 0; i < segments; i++) {
        const next = (i + 1) % segments;
        if (axis === 'y') {
          this.addTriangle(centerIdx, ring[i], ring[next]);
        } else {
          this.addTriangle(centerIdx, ring[next], ring[i]);
        }
      }
    }
  }

  /**
   * Добавляет полукруглую бетонную арку-пролёт (плоский верх под дорожкой и арочный вырез снизу).
   */
  addArchSpan(span: ArchSpan, archSegments = 12): void {
    const { minX, maxX, bottomY, topY, thicknessZ } = span;
    const hz = thicknessZ * 0.5;
    const midX = (minX + maxX) * 0.5;
    const halfSpan = (maxX - minX) * 0.5;
    const archWidth = halfSpan * 0.72;
    const archCrownY = topY - (topY - bottomY) * 0.24;
    const archSpringY = bottomY + (topY - bottomY) * 0.14;
    const archRise = Math.max(0.15, archCrownY - archSpringY);

    // Опорные колонны слева и справа от арочного проёма
    const pierW = halfSpan - archWidth;
    if (pierW > 0.05) {
      this.addBeveledBox(
        minX + pierW * 0.5,
        (bottomY + topY) * 0.5,
        0,
        pierW,
        topY - bottomY,
        thicknessZ,
        0.04,
      );
      this.addBeveledBox(
        maxX - pierW * 0.5,
        (bottomY + topY) * 0.5,
        0,
        pierW,
        topY - bottomY,
        thicknessZ,
        0.04,
      );
    }

    // Сегменты пазух свода (spandrels) между дугой арки и верхней плоскостью topY
    const arcPts: Array<[number, number]> = [];
    for (let i = 0; i <= archSegments; i++) {
      const theta = Math.PI * (1 - i / archSegments); // π -> 0 (слева направо)
      const ax = midX + Math.cos(theta) * archWidth;
      const ay = archSpringY + Math.sin(theta) * archRise;
      arcPts.push([ax, ay]);
    }

    for (let i = 0; i < archSegments; i++) {
      const [x0, y0] = arcPts[i];
      const [x1, y1] = arcPts[i + 1];

      // Передняя грань (+Z)
      this.addFlatQuad([x0, y0, hz], [x1, y1, hz], [x1, topY, hz], [x0, topY, hz]);
      // Задняя грань (-Z)
      this.addFlatQuad([x1, y1, -hz], [x0, y0, -hz], [x0, topY, -hz], [x1, topY, -hz]);
      // Верхняя плоскость (+Y)
      this.addFlatQuad([x0, topY, hz], [x1, topY, hz], [x1, topY, -hz], [x0, topY, -hz]);
      // Нижний свод арки (интрадос, нормаль внутрь арки/вниз)
      this.addFlatQuad([x1, y1, hz], [x0, y0, hz], [x0, y0, -hz], [x1, y1, -hz]);
    }
  }

  /**
   * Добавляет полый чашеобразный противовес (кольцевой обод с фаской + утопленное дно).
   */
  addPanBowl(radius: number, depth: number, rimWidth: number, segments = 16): void {
    const innerR = Math.max(0.2, radius - rimWidth);
    const botR = radius * 0.78;

    for (let i = 0; i < segments; i++) {
      const a0 = (i / segments) * Math.PI * 2;
      const a1 = ((i + 1) / segments) * Math.PI * 2;
      const c0 = Math.cos(a0);
      const s0 = Math.sin(a0);
      const c1 = Math.cos(a1);
      const s1 = Math.sin(a1);

      const ob0: [number, number, number] = [c0 * botR, -depth, s0 * botR];
      const ob1: [number, number, number] = [c1 * botR, -depth, s1 * botR];
      const ot0: [number, number, number] = [c0 * radius, 0, s0 * radius];
      const ot1: [number, number, number] = [c1 * radius, 0, s1 * radius];
      const it0: [number, number, number] = [c0 * innerR, 0, s0 * innerR];
      const it1: [number, number, number] = [c1 * innerR, 0, s1 * innerR];
      const ib0: [number, number, number] = [
        c0 * (innerR * 0.9),
        -depth * 0.55,
        s0 * (innerR * 0.9),
      ];
      const ib1: [number, number, number] = [
        c1 * (innerR * 0.9),
        -depth * 0.55,
        s1 * (innerR * 0.9),
      ];

      // Внешняя коническая стенка
      this.addFlatQuad(ob0, ot0, ot1, ob1);
      // Верхний ободок
      this.addFlatQuad(ot0, it0, it1, ot1);
      // Внутренняя стенка чаши
      this.addFlatQuad(it0, ib0, ib1, it1);
      // Нижнее дно
      this.addFlatTri([0, -depth, 0], ob0, ob1);
      // Внутреннее дно (+Y)
      this.addFlatTri([0, -depth * 0.55, 0], ib1, ib0);
    }
  }

  /**
   * Латунный шар с едва утопленными экваториальным и меридиональным поясками:
   * вращение шара отлично читается на свету и в Sobel-обводке без растровых текстур.
   */
  addEngravedSphere(radius: number, rings = 16, segments = 24): void {
    const ringVerts: number[][] = [];

    for (let r = 0; r <= rings; r++) {
      const v = r / rings;
      const phi = v * Math.PI; // 0 (север) -> π (юг)
      const sinPhi = Math.sin(phi);
      const cosPhi = Math.cos(phi);
      const eqGroove = Math.abs(cosPhi) < 0.085 ? 0.965 : 1.0;

      const row: number[] = [];
      for (let s = 0; s <= segments; s++) {
        const u = s / segments;
        const theta = u * Math.PI * 2;
        const cosTh = Math.cos(theta);
        const sinTh = Math.sin(theta);

        // Тонкий меридиональный шов для считывания качения
        const merGroove = Math.abs(sinTh) < 0.075 && sinPhi > 0.25 ? 0.975 : 1.0;
        const rad = radius * Math.min(eqGroove, merGroove);

        const nx = sinPhi * cosTh;
        const ny = cosPhi;
        const nz = sinPhi * sinTh;
        row.push(this.addVertex(nx * rad, ny * rad, nz * rad, nx, ny, nz));
      }
      ringVerts.push(row);
    }

    for (let r = 0; r < rings; r++) {
      for (let s = 0; s < segments; s++) {
        const a = ringVerts[r][s];
        const b = ringVerts[r + 1][s];
        const c = ringVerts[r + 1][s + 1];
        const d = ringVerts[r][s + 1];
        if (r > 0) this.addTriangle(a, d, b);
        if (r < rings - 1) this.addTriangle(b, d, c);
      }
    }
  }

  /**
   * Гранёный кристалл-призма (октагональная бипирамида с цилиндрическим поясом).
   */
  addPrismCrystal(radius: number, halfHeight: number, sides = 8): void {
    const beltY = halfHeight * 0.28;
    const apexTop: [number, number, number] = [0, halfHeight, 0];
    const apexBot: [number, number, number] = [0, -halfHeight, 0];

    for (let i = 0; i < sides; i++) {
      const a0 = (i / sides) * Math.PI * 2;
      const a1 = ((i + 1) / sides) * Math.PI * 2;
      const p0t: [number, number, number] = [Math.cos(a0) * radius, beltY, Math.sin(a0) * radius];
      const p1t: [number, number, number] = [Math.cos(a1) * radius, beltY, Math.sin(a1) * radius];
      const p0b: [number, number, number] = [Math.cos(a0) * radius, -beltY, Math.sin(a0) * radius];
      const p1b: [number, number, number] = [Math.cos(a1) * radius, -beltY, Math.sin(a1) * radius];

      // Верхняя грань кристалла
      this.addFlatTri(apexTop, p1t, p0t);
      // Пояс кристалла
      this.addFlatQuad(p0b, p0t, p1t, p1b);
      // Нижняя грань кристалла
      this.addFlatTri(apexBot, p0b, p1b);
    }
  }

  build(): MeshData {
    const vertCount = this.pos.length / 3;
    if (vertCount > 65535) {
      throw new RangeError(`Procedural mesh exceeded Uint16 vertex budget: ${vertCount}`);
    }
    return {
      positions: new Float32Array(this.pos),
      normals: new Float32Array(this.nrm),
      indices: new Uint16Array(this.idx),
    };
  }
}

/** Центральная бетонная опора в море + причальная ступень для резервных противовесов. */
function buildPierMesh(level: LevelConfig): MeshData {
  const b = new MeshBuilder();
  const pivotY = level.pivotY;

  // Широкое подводное и надводное ступенчатое основание
  b.addCylinder(0, -1.0, 0, 1.85, 2.35, 2.2, 12, 'y', false);
  b.addCylinder(0, 0.28, 0, 1.48, 1.72, 0.44, 12, 'y', false);

  // Основная вертикальная колонна-пилон
  b.addBeveledBox(0, (0.5 + (pivotY - 0.35)) * 0.5, 0, 1.28, pivotY - 0.85, 1.72, 0.1);

  // Две щёки вилки шарнира на вершине колонны (спереди и сзади по Z)
  b.addBeveledBox(0, pivotY - 0.18, 0.96, 1.05, 0.95, 0.34, 0.06);
  b.addBeveledBox(0, pivotY - 0.18, -0.96, 1.05, 0.95, 0.34, 0.06);

  // Боковые консоли крепления гидравлических стопоров
  b.addBeveledBox(-1.05, 1.5, 0, 1.15, 0.42, 0.72, 0.06);
  b.addBeveledBox(1.05, 1.5, 0, 1.15, 0.42, 0.72, 0.06);

  // Передний причал-плинт для резервных блоков (чтобы игрок видел запас противовесов в 3D)
  b.addBeveledBox(0, 0.16, 3.85, 4.9, 0.64, 1.9, 0.09);
  // Соединительный мостик от центральной колонны к причалу
  b.addBeveledBox(0, 0.12, 2.15, 1.15, 0.56, 1.95, 0.06);

  return b.build();
}

/** Ось шарнира и фланцы на центре вращения консоли. */
function buildHingeMesh(): MeshData {
  const b = new MeshBuilder();
  b.addCylinder(0, 0, 0, 0.36, 0.36, 2.48, 16, 'z', true);
  b.addCylinder(0, 0, 1.18, 0.48, 0.48, 0.16, 16, 'z', false);
  b.addCylinder(0, 0, -1.18, 0.48, 0.48, 0.16, 16, 'z', false);
  return b.build();
}

/** Бетонная часть качающейся консоли: арки, ступица, плиты дорожки и выносные балки чаш. */
function buildCantileverConcreteMesh(level: LevelConfig): MeshData {
  const b = new MeshBuilder();

  // Центральная замковая ступица вокруг шарнира
  b.addBeveledBox(0, 0.08, 0, 1.12, 1.24, 1.48, 0.09);

  // Монументальные бетонные арки под дорожкой
  for (const arch of level.arches) {
    b.addArchSpan(arch, 12);
  }

  // Плиты верхней дорожки с фасками (разрыв моста формируется промежутком между плитами!)
  for (const seg of level.deckSegments) {
    const cx = (seg.minX + seg.maxX) * 0.5;
    const cz = (seg.minZ + seg.maxZ) * 0.5;
    const cy = seg.topY - seg.thickness * 0.5;
    b.addBeveledBox(cx, cy, cz, seg.maxX - seg.minX, seg.thickness, seg.maxZ - seg.minZ, 0.055);
  }

  // Бетонные парапеты-бортики дорожки (светлый кремовый бетон для чистого силуэта и бликов)
  for (const rail of level.rails) {
    const cx = (rail.minX + rail.maxX) * 0.5;
    const cz = (rail.minZ + rail.maxZ) * 0.5;
    const bodyH = Math.max(0.08, rail.height - 0.05);
    const cy = rail.baseY + bodyH * 0.5;
    b.addBeveledBox(cx, cy, cz, rail.maxX - rail.minX, bodyH, rail.maxZ - rail.minZ, 0.025);
  }

  // Выносные бетонные балки-кронштейны к боковым чашам (встык к внешнему ободу, не заходя внутрь чаши)
  for (const pan of level.pans) {
    const [px, py, pz] = pan.localPos;
    const zSign = pz >= 0 ? 1 : -1;
    const beamStartZ = pan.armAnchorZ;
    const beamEndZ = pz - zSign * (pan.radius * 0.92);
    const beamCenterZ = (beamStartZ + beamEndZ) * 0.5;
    const beamLenZ = Math.max(0.35, Math.abs(beamEndZ - beamStartZ) + 0.16);

    // Поперечная балка от основного тела консоли к внешнему ободу чаши
    b.addBeveledBox(px, py - 0.2, beamCenterZ, 0.48, 0.28, beamLenZ, 0.045);
    // Продольная стяжка к точке крепления armAnchorX (если балка смещена по X)
    const dxArm = Math.abs(px - pan.armAnchorX);
    if (dxArm > 0.05) {
      const linkCx = (px + pan.armAnchorX) * 0.5;
      b.addBeveledBox(linkCx, py - 0.18, beamStartZ, dxArm + 0.42, 0.32, 0.38, 0.045);
    }
  }

  return b.build();
}

/** Металлические накладки-поручни бортиков, нижние балки-стяжки под разрывом и проушины стопоров. */
function buildCantileverMetalMesh(level: LevelConfig): MeshData {
  const b = new MeshBuilder();

  // Тонкие тёмно-бронзовые накладки поверх бетонных парапетов (чёткий акцент без затемнения желоба)
  for (const rail of level.rails) {
    const cx = (rail.minX + rail.maxX) * 0.5;
    const cz = (rail.minZ + rail.maxZ) * 0.5;
    const trimH = 0.055;
    const cy = rail.baseY + rail.height - trimH * 0.5;
    b.addBeveledBox(
      cx,
      cy,
      cz,
      rail.maxX - rail.minX,
      trimH,
      Math.max(0.08, (rail.maxZ - rail.minZ) * 0.82),
      0.014,
    );
  }

  // Структурные стальные фермы-стяжки снизу под любыми разрывами между соседними арками (кроме центральной ступицы)
  for (let i = 0; i < level.arches.length - 1; i++) {
    const a = level.arches[i];
    const next = level.arches[i + 1];
    const gap = next.minX - a.maxX;
    const midX = (a.maxX + next.minX) * 0.5;
    if (gap > 0.25 && Math.abs(midX) > 0.45) {
      const tieLen = gap + 0.85;
      const tieY = Math.max(a.bottomY, next.bottomY) + 0.1;
      b.addBeveledBox(midX, tieY, 0.52, tieLen, 0.14, 0.16, 0.025);
      b.addBeveledBox(midX, tieY, -0.52, tieLen, 0.14, 0.16, 0.025);
    }
  }

  // Нижние металлические упоры-проушины под гидравлические стопоры
  for (const stopper of level.stoppers) {
    const [ax, ay, az] = stopper.cantileverAnchor;
    b.addBeveledBox(ax, ay + 0.06, az, 0.46, 0.24, 0.52, 0.04);
  }

  return b.build();
}

/** Боковая чаша противовеса (рендерится отдельным инстансом для подсветки при наведении). */
function buildPanBowlMesh(): MeshData {
  const b = new MeshBuilder();
  b.addPanBowl(PAN_RADIUS, 0.36, 0.14, 16);
  return b.build();
}

/** Гидравлический цилиндр (единичной высоты 1.0 вдоль +Y от 0 до 1, масштабируется по длине). */
function buildStopperCylinderMesh(): MeshData {
  const b = new MeshBuilder();
  b.addCylinder(0, 0.5, 0, 0.21, 0.24, 1.0, 12, 'y', true);
  b.addCylinder(0, 0.96, 0, 0.26, 0.26, 0.1, 12, 'y', false);
  return b.build();
}

/** Выдвижной шток гидравлического стопора (единичной высоты 1.0 вдоль +Y от 0 до 1). */
function buildStopperPistonMesh(): MeshData {
  const b = new MeshBuilder();
  b.addCylinder(0, 0.5, 0, 0.125, 0.125, 1.0, 12, 'y', true);
  b.addBeveledBox(0, 0.96, 0, 0.34, 0.12, 0.34, 0.025);
  return b.build();
}

/** Пьедестал приёмника-призмы на дорожке. */
function buildPrismBaseMesh(): MeshData {
  const b = new MeshBuilder();
  b.addCylinder(0, 0.08, 0, 0.62, 0.72, 0.16, 8, 'y', false);
  b.addPanBowl(0.58, 0.12, 0.11, 8);
  return b.build();
}

/** Кристаллический приёмник-призма. */
function buildPrismCrystalMesh(): MeshData {
  const b = new MeshBuilder();
  b.addPrismCrystal(0.42, 0.62, 8);
  return b.build();
}

/** Латунный шар с гравированными поясками для визуального чтения качения. */
function buildBallMesh(): MeshData {
  const b = new MeshBuilder();
  b.addEngravedSphere(BALL_RADIUS, 16, 24);
  return b.build();
}

/**
 * Терракотовый куб-противовес с чёткими фасками и архитектурным пояском захвата.
 */
function buildBlockMesh(): MeshData {
  const b = new MeshBuilder();
  const s = BLOCK_HALF_SIZE * 2;
  // Нижняя и верхняя секции куба с узкой утопленной канавкой по центру
  b.addBeveledBox(0, -s * 0.27, 0, s, s * 0.46, s, 0.075);
  b.addBeveledBox(0, s * 0.27, 0, s, s * 0.46, s, 0.075);
  b.addBeveledBox(0, 0, 0, s * 0.88, s * 0.2, s * 0.88, 0.03);
  return b.build();
}

/** Генерирует полный набор процедурных 3D-мешей для выбранной конфигурации башни. */
export function generateLevelMeshes(level: LevelConfig): Record<MeshId, MeshData> {
  return {
    pier: buildPierMesh(level),
    hinge: buildHingeMesh(),
    cantileverConcrete: buildCantileverConcreteMesh(level),
    cantileverMetal: buildCantileverMetalMesh(level),
    panBowl: buildPanBowlMesh(),
    stopperCylinder: buildStopperCylinderMesh(),
    stopperPiston: buildStopperPistonMesh(),
    prismBase: buildPrismBaseMesh(),
    prismCrystal: buildPrismCrystalMesh(),
    ball: buildBallMesh(),
    block: buildBlockMesh(),
  };
}

/** Обновляет только зависящие от уровня меши консоли и опоры при переключении башни. */
export function generateLevelSpecificMeshes(level: LevelConfig): Partial<Record<MeshId, MeshData>> {
  return {
    pier: buildPierMesh(level),
    cantileverConcrete: buildCantileverConcreteMesh(level),
    cantileverMetal: buildCantileverMetalMesh(level),
  };
}

/** Проверяет базовую валидность меша (используется в юнит-тестах). */
export function validateMeshData(mesh: MeshData): {
  valid: boolean;
  vertexCount: number;
  triangleCount: number;
  reason?: string;
} {
  if (mesh.positions.length === 0 || mesh.positions.length % 3 !== 0) {
    return { valid: false, vertexCount: 0, triangleCount: 0, reason: 'Invalid positions length' };
  }
  if (mesh.normals.length !== mesh.positions.length) {
    return { valid: false, vertexCount: 0, triangleCount: 0, reason: 'Normals length mismatch' };
  }
  if (mesh.indices.length === 0 || mesh.indices.length % 3 !== 0) {
    return { valid: false, vertexCount: 0, triangleCount: 0, reason: 'Invalid indices length' };
  }

  const vertexCount = mesh.positions.length / 3;
  const triangleCount = mesh.indices.length / 3;

  for (let i = 0; i < mesh.positions.length; i++) {
    if (!Number.isFinite(mesh.positions[i]) || !Number.isFinite(mesh.normals[i])) {
      return { valid: false, vertexCount, triangleCount, reason: `Non-finite float at ${i}` };
    }
  }

  for (let v = 0; v < vertexCount; v++) {
    const nx = mesh.normals[v * 3];
    const ny = mesh.normals[v * 3 + 1];
    const nz = mesh.normals[v * 3 + 2];
    const len = Math.hypot(nx, ny, nz);
    if (Math.abs(len - 1) > 1e-2) {
      return {
        valid: false,
        vertexCount,
        triangleCount,
        reason: `Non-unit normal at vertex ${v}: len=${len}`,
      };
    }
  }

  for (let i = 0; i < mesh.indices.length; i++) {
    if (mesh.indices[i] >= vertexCount) {
      return {
        valid: false,
        vertexCount,
        triangleCount,
        reason: `Index out of range at ${i}: ${mesh.indices[i]} >= ${vertexCount}`,
      };
    }
  }

  return { valid: true, vertexCount, triangleCount };
}
