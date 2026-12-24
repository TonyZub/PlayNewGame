/**
 * Процедурный генератор 3D-мешей для Horizon Drift (без внешних ассетов):
 * - багги (кузов с фасками и дугой безопасности, тёмный каркас/спойлер, задние фонари/нитро-сопла, 4 колеса);
 * - маяк (обелиск-основание и вращающийся кристалл);
 * - ориентиры пустыни (сквозная песчаная арка, гранёная скала-монолит, скопление кристаллов).
 */

import type { HorizonMeshId, MeshData } from './types';

export const WHEEL_RADIUS = 0.44;
export const WHEEL_WIDTH = 0.36;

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

  addTri(a: number, b: number, c: number): void {
    this.idx.push(a, b, c);
  }

  addFlatQuad(
    p0: readonly [number, number, number],
    p1: readonly [number, number, number],
    p2: readonly [number, number, number],
    p3: readonly [number, number, number],
  ): void {
    const ux = p1[0] - p0[0],
      uy = p1[1] - p0[1],
      uz = p1[2] - p0[2];
    const vx = p2[0] - p0[0],
      vy = p2[1] - p0[1],
      vz = p2[2] - p0[2];
    const nx = uy * vz - uz * vy;
    const ny = uz * vx - ux * vz;
    const nz = ux * vy - uy * vx;
    const i0 = this.addVertex(p0[0], p0[1], p0[2], nx, ny, nz);
    const i1 = this.addVertex(p1[0], p1[1], p1[2], nx, ny, nz);
    const i2 = this.addVertex(p2[0], p2[1], p2[2], nx, ny, nz);
    const i3 = this.addVertex(p3[0], p3[1], p3[2], nx, ny, nz);
    this.addTri(i0, i1, i2);
    this.addTri(i0, i2, i3);
  }

  addFlatTri(
    p0: readonly [number, number, number],
    p1: readonly [number, number, number],
    p2: readonly [number, number, number],
  ): void {
    const ux = p1[0] - p0[0],
      uy = p1[1] - p0[1],
      uz = p1[2] - p0[2];
    const vx = p2[0] - p0[0],
      vy = p2[1] - p0[1],
      vz = p2[2] - p0[2];
    const nx = uy * vz - uz * vy;
    const ny = uz * vx - ux * vz;
    const nz = ux * vy - uy * vx;
    const i0 = this.addVertex(p0[0], p0[1], p0[2], nx, ny, nz);
    const i1 = this.addVertex(p1[0], p1[1], p1[2], nx, ny, nz);
    const i2 = this.addVertex(p2[0], p2[1], p2[2], nx, ny, nz);
    this.addTri(i0, i1, i2);
  }

  /** Параллелепипед с фасками 45° (компактный, с чёткими гранями для закатных бликов). */
  addBeveledBox(
    cx: number,
    cy: number,
    cz: number,
    sx: number,
    sy: number,
    sz: number,
    bevel = 0.06,
  ): void {
    const hx = sx * 0.5,
      hy = sy * 0.5,
      hz = sz * 0.5;
    const b = Math.min(bevel, hx * 0.4, hy * 0.4, hz * 0.4);
    const ix = hx - b,
      iy = hy - b,
      iz = hz - b;
    const p = (x: number, y: number, z: number): [number, number, number] => [
      cx + x,
      cy + y,
      cz + z,
    ];

    if (b <= 1e-4) {
      this.addFlatQuad(p(-hx, -hy, hz), p(hx, -hy, hz), p(hx, hy, hz), p(-hx, hy, hz));
      this.addFlatQuad(p(hx, -hy, -hz), p(-hx, -hy, -hz), p(-hx, hy, -hz), p(hx, hy, -hz));
      this.addFlatQuad(p(hx, -hy, hz), p(hx, -hy, -hz), p(hx, hy, -hz), p(hx, hy, hz));
      this.addFlatQuad(p(-hx, -hy, -hz), p(-hx, -hy, hz), p(-hx, hy, hz), p(-hx, hy, -hz));
      this.addFlatQuad(p(-hx, hy, hz), p(hx, hy, hz), p(hx, hy, -hz), p(-hx, hy, -hz));
      this.addFlatQuad(p(-hx, -hy, -hz), p(hx, -hy, -hz), p(hx, -hy, hz), p(-hx, -hy, hz));
      return;
    }

    // 6 основных граней
    this.addFlatQuad(p(-ix, -iy, hz), p(ix, -iy, hz), p(ix, iy, hz), p(-ix, iy, hz));
    this.addFlatQuad(p(ix, -iy, -hz), p(-ix, -iy, -hz), p(-ix, iy, -hz), p(ix, iy, -hz));
    this.addFlatQuad(p(hx, -iy, iz), p(hx, -iy, -iz), p(hx, iy, -iz), p(hx, iy, iz));
    this.addFlatQuad(p(-hx, -iy, -iz), p(-hx, -iy, iz), p(-hx, iy, iz), p(-hx, iy, -iz));
    this.addFlatQuad(p(-ix, hy, iz), p(ix, hy, iz), p(ix, hy, -iz), p(-ix, hy, -iz));
    this.addFlatQuad(p(-ix, -hy, -iz), p(ix, -hy, -iz), p(ix, -hy, iz), p(-ix, -hy, iz));

    // 12 рёберных фасок
    this.addFlatQuad(p(-ix, iy, hz), p(ix, iy, hz), p(ix, hy, iz), p(-ix, hy, iz));
    this.addFlatQuad(p(ix, iy, -hz), p(-ix, iy, -hz), p(-ix, hy, -iz), p(ix, hy, -iz));
    this.addFlatQuad(p(hx, iy, iz), p(hx, iy, -iz), p(ix, hy, -iz), p(ix, hy, iz));
    this.addFlatQuad(p(-hx, iy, -iz), p(-hx, iy, iz), p(-ix, hy, iz), p(-ix, hy, -iz));

    this.addFlatQuad(p(-ix, -hy, iz), p(ix, -hy, iz), p(ix, -iy, hz), p(-ix, -iy, hz));
    this.addFlatQuad(p(ix, -hy, -iz), p(-ix, -hy, -iz), p(-ix, -iy, -hz), p(ix, -iy, -hz));
    this.addFlatQuad(p(ix, -hy, iz), p(ix, -hy, -iz), p(hx, -iy, -iz), p(hx, -iy, iz));
    this.addFlatQuad(p(-ix, -hy, -iz), p(-ix, -hy, iz), p(-hx, -iy, iz), p(-hx, -iy, -iz));

    this.addFlatQuad(p(ix, -iy, hz), p(hx, -iy, iz), p(hx, iy, iz), p(ix, iy, hz));
    this.addFlatQuad(p(hx, -iy, -iz), p(ix, -iy, -hz), p(ix, iy, -hz), p(hx, iy, -iz));
    this.addFlatQuad(p(-ix, -iy, -hz), p(-hx, -iy, -iz), p(-hx, iy, -iz), p(-ix, iy, -hz));
    this.addFlatQuad(p(-hx, -iy, iz), p(-ix, -iy, hz), p(-ix, iy, hz), p(-hx, iy, iz));

    // 8 угловых фасок
    this.addFlatTri(p(ix, iy, hz), p(hx, iy, iz), p(ix, hy, iz));
    this.addFlatTri(p(hx, iy, -iz), p(ix, iy, -hz), p(ix, hy, -iz));
    this.addFlatTri(p(-ix, iy, -hz), p(-hx, iy, -iz), p(-ix, hy, -iz));
    this.addFlatTri(p(-hx, iy, iz), p(-ix, iy, hz), p(-ix, hy, iz));

    this.addFlatTri(p(hx, -iy, iz), p(ix, -iy, hz), p(ix, -hy, iz));
    this.addFlatTri(p(ix, -iy, -hz), p(hx, -iy, -iz), p(ix, -hy, -iz));
    this.addFlatTri(p(-hx, -iy, -iz), p(-ix, -iy, -hz), p(-ix, -hy, -iz));
    this.addFlatTri(p(-ix, -iy, hz), p(-hx, -iy, iz), p(-ix, -hy, iz));
  }

  /** Усечённый конус/призма вдоль оси Y, X или Z (с крышками, CCW наружу). */
  addCylinder(
    cx: number,
    cy: number,
    cz: number,
    rPos: number,
    rNeg: number,
    length: number,
    segments: number,
    axis: 'x' | 'y' | 'z' = 'y',
  ): void {
    const half = length * 0.5;
    const toWorld = (u: number, h: number, v: number): [number, number, number] => {
      if (axis === 'y') return [cx + u, cy + h, cz + v];
      if (axis === 'x') return [cx + h, cy + v, cz + u];
      return [cx + u, cy + v, cz + h];
    };

    for (let i = 0; i < segments; i++) {
      const a0 = (i / segments) * Math.PI * 2;
      const a1 = ((i + 1) / segments) * Math.PI * 2;
      const c0 = Math.cos(a0),
        s0 = Math.sin(a0);
      const c1 = Math.cos(a1),
        s1 = Math.sin(a1);

      const p00 = toWorld(c0 * rNeg, -half, s0 * rNeg);
      const p10 = toWorld(c1 * rNeg, -half, s1 * rNeg);
      const p11 = toWorld(c1 * rPos, half, s1 * rPos);
      const p01 = toWorld(c0 * rPos, half, s0 * rPos);

      if (axis === 'y' || axis === 'x') {
        this.addFlatQuad(p00, p01, p11, p10);
      } else {
        this.addFlatQuad(p00, p10, p11, p01);
      }

      if (rPos > 1e-4) {
        const capTop = toWorld(0, half, 0);
        if (axis === 'y' || axis === 'x') this.addFlatTri(capTop, p11, p01);
        else this.addFlatTri(capTop, p01, p11);
      }
      if (rNeg > 1e-4) {
        const capBot = toWorld(0, -half, 0);
        if (axis === 'y' || axis === 'x') this.addFlatTri(capBot, p00, p10);
        else this.addFlatTri(capBot, p10, p00);
      }
    }
  }

  /** Стойка/труба вдоль произвольного отрезка `(a -> b)` квадратного сечения. */
  addStrut(
    a: readonly [number, number, number],
    b: readonly [number, number, number],
    halfW: number,
  ): void {
    const dx = b[0] - a[0],
      dy = b[1] - a[1],
      dz = b[2] - a[2];
    const len = Math.hypot(dx, dy, dz) || 1;
    const fx = dx / len,
      fy = dy / len,
      fz = dz / len;
    const refX = Math.abs(fy) < 0.9 ? 0 : 1;
    const refY = Math.abs(fy) < 0.9 ? 1 : 0;
    const refZ = 0;

    let rx = fy * refZ - fz * refY;
    let ry = fz * refX - fx * refZ;
    let rz = fx * refY - fy * refX;
    const rLen = Math.hypot(rx, ry, rz) || 1;
    rx = (rx / rLen) * halfW;
    ry = (ry / rLen) * halfW;
    rz = (rz / rLen) * halfW;

    const ux = (ry * fz - rz * fy) / halfW;
    const uy = (rz * fx - rx * fz) / halfW;
    const uz = (rx * fy - ry * fx) / halfW;
    const uxS = ux * halfW,
      uyS = uy * halfW,
      uzS = uz * halfW;

    const ring = (
      o: readonly [number, number, number],
    ): [
      [number, number, number],
      [number, number, number],
      [number, number, number],
      [number, number, number],
    ] => [
      [o[0] - rx - uxS, o[1] - ry - uyS, o[2] - rz - uzS],
      [o[0] + rx - uxS, o[1] + ry - uyS, o[2] + rz - uzS],
      [o[0] + rx + uxS, o[1] + ry + uyS, o[2] + rz + uzS],
      [o[0] - rx + uxS, o[1] - ry + uyS, o[2] - rz + uzS],
    ];

    const r0 = ring(a);
    const r1 = ring(b);
    for (let i = 0; i < 4; i++) {
      const n = (i + 1) & 3;
      this.addFlatQuad(r0[i], r0[n], r1[n], r1[i]);
    }
    this.addFlatQuad(r0[3], r0[2], r0[1], r0[0]);
    this.addFlatQuad(r1[0], r1[1], r1[2], r1[3]);
  }

  /** Гранёная бипирамида-кристалл с заданным наклоном и центром. */
  addCrystalShard(
    cx: number,
    cy: number,
    cz: number,
    radius: number,
    height: number,
    tiltX = 0,
    tiltZ = 0,
    sides = 6,
  ): void {
    const beltY = height * 0.25;
    const top: [number, number, number] = [cx + tiltX, cy + height, cz + tiltZ];
    const bot: [number, number, number] = [cx, cy, cz];
    for (let i = 0; i < sides; i++) {
      const a0 = (i / sides) * Math.PI * 2;
      const a1 = ((i + 1) / sides) * Math.PI * 2;
      const p0: [number, number, number] = [
        cx + Math.cos(a0) * radius + tiltX * 0.25,
        cy + beltY,
        cz + Math.sin(a0) * radius + tiltZ * 0.25,
      ];
      const p1: [number, number, number] = [
        cx + Math.cos(a1) * radius + tiltX * 0.25,
        cy + beltY,
        cz + Math.sin(a1) * radius + tiltZ * 0.25,
      ];
      this.addFlatTri(top, p1, p0);
      this.addFlatTri(bot, p0, p1);
    }
  }

  build(): MeshData {
    const vertCount = this.pos.length / 3;
    if (vertCount > 65535) {
      throw new RangeError(`Horizon mesh exceeded Uint16 vertex budget: ${vertCount}`);
    }
    return {
      positions: new Float32Array(this.pos),
      normals: new Float32Array(this.nrm),
      indices: new Uint16Array(this.idx),
    };
  }
}

/** Основной корпус багги: заниженный нос (-Z), боковые крылья, кабина и дуга безопасности. */
function buildBuggyBodyMesh(): MeshData {
  const b = new MeshBuilder();
  // Главная ванна шасси
  b.addBeveledBox(0, 0.58, 0.05, 1.48, 0.42, 3.05, 0.09);
  // Заострённый капот спереди (-Z)
  b.addBeveledBox(0, 0.72, -0.88, 1.18, 0.3, 1.25, 0.08);
  // Моторный отсек сзади (+Z)
  b.addBeveledBox(0, 0.88, 0.96, 1.28, 0.42, 1.05, 0.08);
  // Боковые понтоны / расширители арок
  b.addBeveledBox(-0.82, 0.66, 0.06, 0.24, 0.24, 1.55, 0.05);
  b.addBeveledBox(0.82, 0.66, 0.06, 0.24, 0.24, 1.55, 0.05);
  // Козырёк крыши
  b.addBeveledBox(0, 1.38, 0.16, 1.08, 0.1, 0.92, 0.03);
  // Антикрыло-спойлер (верхняя плоскость)
  b.addBeveledBox(0, 1.32, 1.48, 1.62, 0.08, 0.34, 0.02);
  return b.build();
}

/** Тёмный металл багги: дуга безопасности, бамперы, защита днища и стойки спойлера. */
function buildBuggyTrimMesh(): MeshData {
  const b = new MeshBuilder();
  // Передний и задний силовые бамперы
  b.addBeveledBox(0, 0.54, -1.66, 1.36, 0.18, 0.22, 0.04);
  b.addBeveledBox(0, 0.56, 1.62, 1.42, 0.2, 0.22, 0.04);
  // Защита днища и картер
  b.addBeveledBox(0, 0.36, 0.0, 1.12, 0.14, 2.4, 0.03);
  // Поперечные рычаги подвески (передняя и задняя ось)
  b.addBeveledBox(0, 0.44, -1.32, 1.82, 0.12, 0.18, 0.02);
  b.addBeveledBox(0, 0.46, 1.28, 1.86, 0.12, 0.18, 0.02);
  // Трубчатая дуга безопасности (4 стойки)
  b.addStrut([-0.54, 0.78, -0.42], [-0.46, 1.36, -0.2], 0.045);
  b.addStrut([0.54, 0.78, -0.42], [0.46, 1.36, -0.2], 0.045);
  b.addStrut([-0.56, 0.95, 0.98], [-0.46, 1.36, 0.52], 0.045);
  b.addStrut([0.56, 0.95, 0.98], [0.46, 1.36, 0.52], 0.045);
  // Стойки заднего антикрыла
  b.addBeveledBox(-0.56, 1.12, 1.4, 0.08, 0.38, 0.22, 0.015);
  b.addBeveledBox(0.56, 1.12, 1.4, 0.08, 0.38, 0.22, 0.015);
  return b.build();
}

/** Светящиеся элементы багги: задние стоп-сигналы и двойные сопла нитро-ускорителя. */
function buildBuggyLightsMesh(): MeshData {
  const b = new MeshBuilder();
  // Задняя световая полоса стоп-сигналов
  b.addBeveledBox(-0.46, 0.9, 1.52, 0.36, 0.13, 0.1, 0.02);
  b.addBeveledBox(0.46, 0.9, 1.52, 0.36, 0.13, 0.1, 0.02);
  // Два сопла нитро-выхлопа
  b.addCylinder(-0.26, 0.66, 1.66, 0.12, 0.14, 0.22, 10, 'z');
  b.addCylinder(0.26, 0.66, 1.66, 0.12, 0.14, 0.22, 10, 'z');
  return b.build();
}

/** Внедорожное колесо багги (ось вращения по X, с выраженным протектором и диском). */
function buildWheelMesh(): MeshData {
  const b = new MeshBuilder();
  // Основная шина (12-гранный цилиндр — отлично читается вращение на свету)
  b.addCylinder(0, 0, 0, WHEEL_RADIUS, WHEEL_RADIUS, WHEEL_WIDTH, 12, 'x');
  // Внутренний и внешний обод-ступица
  b.addCylinder(0, 0, 0, WHEEL_RADIUS * 0.56, WHEEL_RADIUS * 0.56, WHEEL_WIDTH + 0.05, 8, 'x');
  // 4 выразительных перекладины-спицы на диске для визуального считывания скорости вращения
  b.addBeveledBox(0, 0, 0, WHEEL_WIDTH + 0.07, WHEEL_RADIUS * 0.92, 0.1, 0.015);
  b.addBeveledBox(0, 0, 0, WHEEL_WIDTH + 0.07, 0.1, WHEEL_RADIUS * 0.92, 0.015);
  return b.build();
}

/** Обелиск-основание целевого энергетического маяка. */
function buildBeaconBaseMesh(): MeshData {
  const b = new MeshBuilder();
  b.addCylinder(0, 0.45, 0, 2.2, 2.8, 0.9, 8, 'y');
  b.addCylinder(0, 1.25, 0, 1.4, 1.85, 0.75, 8, 'y');
  // 4 вертикальных пилона вокруг парящего кристалла
  for (let i = 0; i < 4; i++) {
    const a = i * (Math.PI * 0.5) + Math.PI * 0.25;
    const px = Math.cos(a) * 1.35;
    const pz = Math.sin(a) * 1.35;
    b.addBeveledBox(px, 2.35, pz, 0.34, 2.2, 0.34, 0.05);
  }
  return b.build();
}

/** Парящий вращающийся кристалл-сердцевина маяка. */
function buildBeaconCrystalMesh(): MeshData {
  const b = new MeshBuilder();
  b.addCrystalShard(0, -1.25, 0, 0.95, 2.5, 0, 0, 8);
  return b.build();
}

/** Монументальная сквозная песчаная арка пустыни (широкий пролёт для проезда багги). */
function buildArchMesh(): MeshData {
  const b = new MeshBuilder();
  // Две массивные опоры слева и справа (внутренний просвет ~9.4 ед., высота ~7.2 ед.)
  b.addBeveledBox(-6.0, 3.6, 0, 2.5, 7.6, 2.6, 0.22);
  b.addBeveledBox(6.0, 3.6, 0, 2.5, 7.6, 2.6, 0.22);
  // Скошенные пяты свода
  b.addBeveledBox(-4.4, 6.8, 0, 2.4, 1.8, 2.35, 0.18);
  b.addBeveledBox(4.4, 6.8, 0, 2.4, 1.8, 2.35, 0.18);
  // Верхняя перемычка свода арки
  b.addBeveledBox(0, 8.25, 0, 11.4, 1.9, 2.25, 0.22);
  // Венчающий карниз
  b.addBeveledBox(0, 9.45, 0, 7.8, 0.75, 1.8, 0.12);
  return b.build();
}

/** Гранёная пустынная скала-монолит / столб-худу. */
function buildRockMesh(): MeshData {
  const b = new MeshBuilder();
  b.addCylinder(0, 1.5, 0, 2.1, 2.9, 3.2, 7, 'y');
  b.addCylinder(0.25, 4.3, -0.15, 1.35, 2.05, 2.9, 6, 'y');
  b.addCylinder(-0.15, 6.6, 0.1, 0.55, 1.25, 2.2, 6, 'y');
  return b.build();
}

/** Скопление гранёных пустынных энергетических кристаллов. */
function buildCrystalClusterMesh(): MeshData {
  const b = new MeshBuilder();
  b.addCrystalShard(0, 0, 0, 0.65, 3.1, 0.18, -0.12, 6);
  b.addCrystalShard(-0.75, 0, 0.45, 0.48, 2.1, -0.45, 0.35, 6);
  b.addCrystalShard(0.7, 0, -0.35, 0.45, 1.85, 0.42, -0.28, 6);
  return b.build();
}

/** Генерирует полный набор статических процедурных 3D-мешей Horizon Drift при init(). */
export function generateHorizonMeshes(): Record<HorizonMeshId, MeshData> {
  return {
    buggyBody: buildBuggyBodyMesh(),
    buggyTrim: buildBuggyTrimMesh(),
    buggyLights: buildBuggyLightsMesh(),
    wheel: buildWheelMesh(),
    beaconBase: buildBeaconBaseMesh(),
    beaconCrystal: buildBeaconCrystalMesh(),
    arch: buildArchMesh(),
    rock: buildRockMesh(),
    crystal: buildCrystalClusterMesh(),
  };
}
