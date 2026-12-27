/**
 * 19 процедурных 3D-мешей Aether Spire (Y-up, right-handed, CCW outward winding, единичные split-нормали).
 * Локальная ориентация персонажей и оружия: +X вперёд, +Y вверх, ±Z плечи.
 * Порталы ориентированы лицом вдоль +Z (к камере у северного края арены).
 */

import type { AetherMeshId, MeshData } from './types';

class MeshBuilder {
  private readonly pos: number[] = [];
  private readonly nrm: number[] = [];
  private readonly idx: number[] = [];

  addTri(
    ax: number,
    ay: number,
    az: number,
    bx: number,
    by: number,
    bz: number,
    cx: number,
    cy: number,
    cz: number,
  ): void {
    const ux = bx - ax;
    const uy = by - ay;
    const uz = bz - az;
    const vx = cx - ax;
    const vy = cy - ay;
    const vz = cz - az;
    let nx = uy * vz - uz * vy;
    let ny = uz * vx - ux * vz;
    let nz = ux * vy - uy * vx;
    const len = Math.hypot(nx, ny, nz);
    if (len < 1e-6) return;
    nx /= len;
    ny /= len;
    nz /= len;
    const base = this.pos.length / 3;
    this.pos.push(ax, ay, az, bx, by, bz, cx, cy, cz);
    this.nrm.push(nx, ny, nz, nx, ny, nz, nx, ny, nz);
    this.idx.push(base, base + 1, base + 2);
  }

  /** Выпуклый прямоугольник (4 вершины в порядке CCW при взгляде снаружи). */
  addQuad(
    a: readonly [number, number, number],
    b: readonly [number, number, number],
    c: readonly [number, number, number],
    d: readonly [number, number, number],
  ): void {
    this.addTri(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
    this.addTri(a[0], a[1], a[2], c[0], c[1], c[2], d[0], d[1], d[2]);
  }

  /** Осевой параллелепипед, заданный центром (cx, cy, cz) и полуразмерами (hx, hy, hz). */
  addBox(cx: number, cy: number, cz: number, hx: number, hy: number, hz: number): void {
    const x0 = cx - hx;
    const x1 = cx + hx;
    const y0 = cy - hy;
    const y1 = cy + hy;
    const z0 = cz - hz;
    const z1 = cz + hz;
    // +X
    this.addQuad([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1]);
    // -X
    this.addQuad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]);
    // +Y
    this.addQuad([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0]);
    // -Y
    this.addQuad([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]);
    // +Z
    this.addQuad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]);
    // -Z
    this.addQuad([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0]);
  }

  /** Усечённая призма по оси Y с произвольным числом граней (CCW снаружи). */
  addFrustum(
    cx: number,
    y0: number,
    y1: number,
    cz: number,
    rx0: number,
    rz0: number,
    rx1: number,
    rz1: number,
    sides: number,
    rot = 0,
  ): void {
    const bot: [number, number, number][] = [];
    const top: [number, number, number][] = [];
    for (let i = 0; i < sides; i++) {
      // Убывающий угол даёт CCW снаружи (правосторонняя Y-up СК)
      const a = rot - (i * Math.PI * 2) / sides;
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      bot.push([cx + ca * rx0, y0, cz + sa * rz0]);
      top.push([cx + ca * rx1, y1, cz + sa * rz1]);
    }
    for (let i = 0; i < sides; i++) {
      const next = (i + 1) % sides;
      this.addQuad(bot[i], bot[next], top[next], top[i]);
    }
    if (rx1 > 1e-4 || rz1 > 1e-4) {
      for (let i = 1; i < sides - 1; i++) {
        this.addTri(
          top[0][0],
          top[0][1],
          top[0][2],
          top[i][0],
          top[i][1],
          top[i][2],
          top[i + 1][0],
          top[i + 1][1],
          top[i + 1][2],
        );
      }
    }
    if (rx0 > 1e-4 || rz0 > 1e-4) {
      for (let i = 1; i < sides - 1; i++) {
        this.addTri(
          bot[0][0],
          bot[0][1],
          bot[0][2],
          bot[i + 1][0],
          bot[i + 1][1],
          bot[i + 1][2],
          bot[i][0],
          bot[i][1],
          bot[i][2],
        );
      }
    }
  }

  /** Бипирамида / кристалл по оси Y (закрытый CCW-объём). */
  addBipyramid(
    cx: number,
    cy: number,
    cz: number,
    rx: number,
    hy: number,
    rz: number,
    sides = 6,
  ): void {
    const ring: [number, number, number][] = [];
    for (let i = 0; i < sides; i++) {
      const a = -(i * Math.PI * 2) / sides;
      ring.push([cx + Math.cos(a) * rx, cy, cz + Math.sin(a) * rz]);
    }
    for (let i = 0; i < sides; i++) {
      const next = (i + 1) % sides;
      this.addTri(
        ring[i][0],
        ring[i][1],
        ring[i][2],
        ring[next][0],
        ring[next][1],
        ring[next][2],
        cx,
        cy + hy,
        cz,
      );
      this.addTri(
        ring[next][0],
        ring[next][1],
        ring[next][2],
        ring[i][0],
        ring[i][1],
        ring[i][2],
        cx,
        cy - hy,
        cz,
      );
    }
  }

  /** Икосаэдр заданного радиуса вокруг (cx, cy, cz). */
  addIcosahedron(cx: number, cy: number, cz: number, radius: number): void {
    const t = (1 + Math.sqrt(5)) / 2;
    const raw: readonly [number, number, number][] = [
      [-1, t, 0],
      [1, t, 0],
      [-1, -t, 0],
      [1, -t, 0],
      [0, -1, t],
      [0, 1, t],
      [0, -1, -t],
      [0, 1, -t],
      [t, 0, -1],
      [t, 0, 1],
      [-t, 0, -1],
      [-t, 0, 1],
    ];
    const verts = raw.map(([x, y, z]): [number, number, number] => {
      const l = Math.hypot(x, y, z);
      return [cx + (x / l) * radius, cy + (y / l) * radius, cz + (z / l) * radius];
    });
    const faces: readonly [number, number, number][] = [
      [0, 11, 5],
      [0, 5, 1],
      [0, 1, 7],
      [0, 7, 10],
      [0, 10, 11],
      [1, 5, 9],
      [5, 11, 4],
      [11, 10, 2],
      [10, 7, 6],
      [7, 1, 8],
      [3, 9, 4],
      [3, 4, 2],
      [3, 2, 6],
      [3, 6, 8],
      [3, 8, 9],
      [4, 9, 5],
      [2, 4, 11],
      [6, 2, 10],
      [8, 6, 7],
      [9, 8, 1],
    ];
    for (const [a, b, c] of faces) {
      this.addTri(
        verts[a][0],
        verts[a][1],
        verts[a][2],
        verts[b][0],
        verts[b][1],
        verts[b][2],
        verts[c][0],
        verts[c][1],
        verts[c][2],
      );
    }
  }

  /** Наклонённая пластина/плащ или лезвие вдоль произвольной призмы из 2 прямоугольных сечений. */
  addTaperedBeam(
    p0: readonly [number, number, number],
    h0: readonly [number, number, number],
    p1: readonly [number, number, number],
    h1: readonly [number, number, number],
  ): void {
    // Соединяем 4 угла заднего (-X) сечения с 4 углами переднего (+X) сечения
    const a0: [number, number, number] = [p0[0], p0[1] - h0[1], p0[2] - h0[2]];
    const a1: [number, number, number] = [p0[0], p0[1] - h0[1], p0[2] + h0[2]];
    const a2: [number, number, number] = [p0[0], p0[1] + h0[1], p0[2] + h0[2]];
    const a3: [number, number, number] = [p0[0], p0[1] + h0[1], p0[2] - h0[2]];

    const b0: [number, number, number] = [p1[0], p1[1] - h1[1], p1[2] - h1[2]];
    const b1: [number, number, number] = [p1[0], p1[1] - h1[1], p1[2] + h1[2]];
    const b2: [number, number, number] = [p1[0], p1[1] + h1[1], p1[2] + h1[2]];
    const b3: [number, number, number] = [p1[0], p1[1] + h1[1], p1[2] - h1[2]];

    // +X торцевая, -X торцевая, +Y верх, -Y низ, +Z бок, -Z бок (CCW наружу для p1[0] > p0[0])
    this.addQuad(b1, b0, b3, b2);
    this.addQuad(a0, a1, a2, a3);
    this.addQuad(a2, b2, b3, a3);
    this.addQuad(a0, b0, b1, a1);
    this.addQuad(a1, b1, b2, a2);
    this.addQuad(b0, a0, a3, b3);
  }

  build(): MeshData {
    return {
      positions: new Float32Array(this.pos),
      normals: new Float32Array(this.nrm),
      indices: new Uint16Array(this.idx),
    };
  }
}

function buildHeroBody(): MeshData {
  const m = new MeshBuilder();
  // Сапоги и поножи
  m.addBox(0.03, 0.28, -0.17, 0.14, 0.28, 0.11);
  m.addBox(0.03, 0.28, 0.17, 0.14, 0.28, 0.11);
  // Кираса (сужающаяся к поясу)
  m.addFrustum(0, 0.52, 1.24, 0, 0.24, 0.3, 0.31, 0.38, 6, Math.PI / 6);
  // Наплечники
  m.addBox(0.02, 1.18, -0.44, 0.2, 0.16, 0.15);
  m.addBox(0.02, 1.18, 0.44, 0.2, 0.16, 0.15);
  // Капюшон / шлем с выступом-визором (+X)
  m.addFrustum(0.02, 1.26, 1.72, 0, 0.22, 0.22, 0.17, 0.17, 6);
  m.addBox(0.18, 1.48, 0, 0.1, 0.08, 0.16);
  // Развевающийся плащ к -X
  m.addTaperedBeam([-0.55, 0.42, 0], [0, 0.07, 0.38], [-0.18, 1.22, 0], [0, 0.07, 0.3]);
  return m.build();
}

function buildHeroBlade(): MeshData {
  const m = new MeshBuilder();
  // Рукоять и гарда
  m.addBox(0.14, 0, 0, 0.16, 0.05, 0.05);
  m.addBox(0.32, 0, 0, 0.06, 0.07, 0.26);
  // Широкий рунический клинок с остриём вдоль +X
  m.addTaperedBeam([0.36, 0, 0], [0, 0.045, 0.13], [1.28, 0, 0], [0, 0.035, 0.11]);
  m.addTaperedBeam([1.28, 0, 0], [0, 0.035, 0.11], [1.68, 0, 0], [0, 0.012, 0.015]);
  return m.build();
}

function buildHeroShield(): MeshData {
  const m = new MeshBuilder();
  m.addBox(0, 0, 0, 0.07, 0.42, 0.34);
  m.addTaperedBeam([0.05, 0, 0], [0, 0.26, 0.22], [0.16, 0, 0], [0, 0.12, 0.1]);
  return m.build();
}

function buildEnemySkitter(): MeshData {
  const m = new MeshBuilder();
  // Приземистый хитиновый корпус
  m.addFrustum(-0.04, 0.18, 0.62, 0, 0.42, 0.36, 0.28, 0.26, 6);
  // Голова и мандибулы к +X
  m.addBox(0.42, 0.38, 0, 0.18, 0.15, 0.22);
  m.addTaperedBeam([0.52, 0.34, -0.14], [0, 0.06, 0.05], [0.76, 0.28, -0.08], [0, 0.02, 0.02]);
  m.addTaperedBeam([0.52, 0.34, 0.14], [0, 0.06, 0.05], [0.76, 0.28, 0.08], [0, 0.02, 0.02]);
  // 4 расставленных лапы
  m.addBox(0.18, 0.18, -0.44, 0.08, 0.18, 0.12);
  m.addBox(0.18, 0.18, 0.44, 0.08, 0.18, 0.12);
  m.addBox(-0.24, 0.18, -0.44, 0.08, 0.18, 0.12);
  m.addBox(-0.24, 0.18, 0.44, 0.08, 0.18, 0.12);
  return m.build();
}

function buildEnemySentinel(): MeshData {
  const m = new MeshBuilder();
  // Массивные ноги и корпус щитоносца
  m.addBox(0, 0.36, -0.22, 0.18, 0.36, 0.14);
  m.addBox(0, 0.36, 0.22, 0.18, 0.36, 0.14);
  m.addFrustum(0, 0.68, 1.56, 0, 0.34, 0.42, 0.42, 0.5, 6, Math.PI / 6);
  // Рогатый шлем
  m.addBox(0.05, 1.76, 0, 0.22, 0.22, 0.22);
  m.addBox(0.05, 2.02, -0.18, 0.06, 0.14, 0.06);
  m.addBox(0.05, 2.02, 0.18, 0.06, 0.14, 0.06);
  // Ростовой башенный щит спереди (+X)
  m.addBox(0.52, 0.92, 0.16, 0.1, 0.72, 0.46);
  return m.build();
}

function buildEnemyArcanist(): MeshData {
  const m = new MeshBuilder();
  // Парящая роба
  m.addFrustum(0, 0.22, 1.48, 0, 0.46, 0.46, 0.2, 0.2, 6);
  // Высокий колпак-корона
  m.addFrustum(0.02, 1.48, 2.06, 0, 0.22, 0.22, 0.04, 0.04, 6);
  // Посох с кристаллом (+X/+Z)
  m.addBox(0.42, 1.05, 0.36, 0.05, 0.85, 0.05);
  m.addBipyramid(0.42, 2.02, 0.36, 0.16, 0.24, 0.16, 6);
  return m.build();
}

function buildEnemyObelisk(): MeshData {
  const m = new MeshBuilder();
  // Нижняя пирамидальная база
  m.addFrustum(0, 0.08, 0.86, 0, 0.52, 0.52, 0.3, 0.3, 4, Math.PI / 4);
  // Парящая верхняя часть обелиска
  m.addFrustum(0, 1.38, 2.38, 0, 0.34, 0.34, 0.08, 0.08, 4, Math.PI / 4);
  // Центральный кристалл-ядро между половинками
  m.addBipyramid(0, 1.12, 0, 0.26, 0.26, 0.26, 6);
  return m.build();
}

function buildEnemyReaper(): MeshData {
  const m = new MeshBuilder();
  // Призрачный плащ-силуэт
  m.addFrustum(-0.08, 0.18, 1.46, 0, 0.38, 0.36, 0.26, 0.32, 6);
  // Наклонённый острый капюшон
  m.addTaperedBeam([-0.14, 1.62, 0], [0, 0.2, 0.2], [0.28, 1.56, 0], [0, 0.12, 0.12]);
  // Две серповидных косы по флангам (+X)
  m.addTaperedBeam([0.1, 1.02, -0.46], [0, 0.08, 0.05], [0.88, 0.88, -0.34], [0, 0.03, 0.03]);
  m.addTaperedBeam([0.1, 1.02, 0.46], [0, 0.08, 0.05], [0.88, 0.88, 0.34], [0, 0.03, 0.03]);
  return m.build();
}

function buildBossWarden(): MeshData {
  const m = new MeshBuilder();
  // Колоннообразные ноги и широкая морская броня
  m.addBox(0, 0.54, -0.44, 0.3, 0.54, 0.24);
  m.addBox(0, 0.54, 0.44, 0.3, 0.54, 0.24);
  m.addFrustum(0, 1.02, 2.42, 0, 0.58, 0.72, 0.72, 0.9, 6, Math.PI / 6);
  // Массивные гребни-наплечники
  m.addFrustum(0, 2.02, 2.74, -0.96, 0.32, 0.26, 0.14, 0.14, 4);
  m.addFrustum(0, 2.02, 2.74, 0.96, 0.32, 0.26, 0.14, 0.14, 4);
  // Шлем-корона с рогами
  m.addFrustum(0.08, 2.42, 3.06, 0, 0.36, 0.36, 0.24, 0.24, 6);
  m.addBox(0.12, 3.16, -0.28, 0.09, 0.26, 0.09);
  m.addBox(0.12, 3.16, 0.28, 0.09, 0.26, 0.09);
  // Трезубец в правой руке (+X/+Z)
  m.addBox(0.74, 1.62, 0.86, 0.1, 1.38, 0.1);
  m.addBox(0.74, 2.95, 0.86, 0.12, 0.1, 0.42);
  m.addBipyramid(0.74, 3.32, 0.86, 0.12, 0.34, 0.12, 4);
  m.addBipyramid(0.74, 3.24, 0.52, 0.09, 0.26, 0.09, 4);
  m.addBipyramid(0.74, 3.24, 1.2, 0.09, 0.26, 0.09, 4);
  return m.build();
}

function buildBossColossus(): MeshData {
  const m = new MeshBuilder();
  // Тяжёлые базальтовые опоры
  m.addBox(0, 0.56, -0.52, 0.36, 0.56, 0.3);
  m.addBox(0, 0.56, 0.52, 0.36, 0.56, 0.3);
  // Громадный торс-горнило
  m.addFrustum(0, 1.06, 2.62, 0, 0.72, 0.84, 0.94, 1.08, 6);
  // Голова-горн
  m.addBox(0.2, 2.86, 0, 0.36, 0.34, 0.38);
  // Две кузнечных руки-молота
  m.addBox(0.45, 1.68, -1.24, 0.3, 0.52, 0.26);
  m.addBox(0.95, 1.22, -1.24, 0.42, 0.38, 0.42);
  m.addBox(0.45, 1.68, 1.24, 0.3, 0.52, 0.26);
  m.addBox(0.95, 1.22, 1.24, 0.42, 0.38, 0.42);
  return m.build();
}

function buildBossArchon(): MeshData {
  const m = new MeshBuilder();
  // Высокий парящий серафим-архонт
  m.addFrustum(0, 0.48, 2.38, 0, 0.52, 0.52, 0.36, 0.46, 6);
  // Голова + сияющий нимб-корона
  m.addBipyramid(0.05, 2.74, 0, 0.3, 0.4, 0.3, 6);
  m.addBox(-0.18, 3.06, -0.42, 0.08, 0.42, 0.08);
  m.addBox(-0.18, 3.06, 0.42, 0.08, 0.42, 0.08);
  m.addBox(-0.18, 3.36, 0, 0.08, 0.09, 0.52);
  // 4 геометрических крыла
  m.addTaperedBeam([-0.38, 2.38, -1.65], [0, 0.22, 0.1], [-0.14, 2.02, -0.45], [0, 0.3, 0.1]);
  m.addTaperedBeam([-0.38, 2.38, 1.65], [0, 0.22, 0.1], [-0.14, 2.02, 0.45], [0, 0.3, 0.1]);
  m.addTaperedBeam([-0.42, 1.48, -1.3], [0, 0.16, 0.08], [-0.16, 1.56, -0.42], [0, 0.22, 0.08]);
  m.addTaperedBeam([-0.42, 1.48, 1.3], [0, 0.16, 0.08], [-0.16, 1.56, 0.42], [0, 0.22, 0.08]);
  // Астральное копьё (+X)
  m.addTaperedBeam([0.32, 1.8, 0.62], [0, 0.07, 0.07], [1.96, 1.8, 0.62], [0, 0.02, 0.02]);
  return m.build();
}

function buildPillar(): MeshData {
  const m = new MeshBuilder();
  // Ступенчатый цоколь
  m.addBox(0, 0.18, 0, 0.88, 0.18, 0.88);
  m.addBox(0, 0.44, 0, 0.72, 0.1, 0.72);
  // Восьмигранный ствол колонны
  m.addFrustum(0, 0.54, 3.08, 0, 0.56, 0.56, 0.5, 0.5, 8, Math.PI / 8);
  // Капитель
  m.addBox(0, 3.24, 0, 0.76, 0.16, 0.76);
  m.addBox(0, 3.48, 0, 0.88, 0.1, 0.88);
  return m.build();
}

function buildBrazier(): MeshData {
  const m = new MeshBuilder();
  // База-пьедестал
  m.addFrustum(0, 0, 0.82, 0, 0.46, 0.46, 0.3, 0.3, 6);
  // Расширяющаяся чаша огня
  m.addFrustum(0, 0.82, 1.18, 0, 0.32, 0.32, 0.56, 0.56, 6);
  return m.build();
}

function buildAnvil(): MeshData {
  const m = new MeshBuilder();
  // Тяжёлый постамент и верхняя наковальня-укрытие
  m.addBox(0, 0.24, 0, 0.76, 0.24, 0.54);
  m.addFrustum(0, 0.48, 0.82, 0, 0.58, 0.42, 0.46, 0.34, 4, Math.PI / 4);
  m.addBox(0, 1.0, 0, 0.92, 0.2, 0.52);
  return m.build();
}

function buildAltar(): MeshData {
  const m = new MeshBuilder();
  // Двухступенчатый восьмигранный алтарь
  m.addFrustum(0, 0, 0.24, 0, 1.38, 1.38, 1.24, 1.24, 8, Math.PI / 8);
  m.addFrustum(0, 0.24, 0.62, 0, 0.96, 0.96, 0.78, 0.78, 8, Math.PI / 8);
  // Центральный рунический столб-чаша
  m.addFrustum(0, 0.62, 1.08, 0, 0.42, 0.42, 0.54, 0.54, 6);
  return m.build();
}

function buildPortalArch(): MeshData {
  const m = new MeshBuilder();
  // Левая и правая опоры (портал смотрит вдоль +Z)
  m.addBox(-1.28, 0.2, 0, 0.44, 0.2, 0.44);
  m.addBox(1.28, 0.2, 0, 0.44, 0.2, 0.44);
  m.addBox(-1.24, 1.65, 0, 0.3, 1.25, 0.32);
  m.addBox(1.24, 1.65, 0, 0.3, 1.25, 0.32);
  // Ступенчатая перемычка сверху
  m.addBox(0, 3.06, 0, 1.64, 0.22, 0.38);
  m.addBox(0, 3.38, 0, 1.12, 0.14, 0.32);
  return m.build();
}

function buildPortalCore(): MeshData {
  const m = new MeshBuilder();
  m.addBox(0, 1.5, 0, 0.92, 1.32, 0.1);
  return m.build();
}

function buildCrystal(): MeshData {
  const m = new MeshBuilder();
  m.addBipyramid(0, 0, 0, 0.32, 0.62, 0.32, 6);
  return m.build();
}

function buildOrb(): MeshData {
  const m = new MeshBuilder();
  m.addIcosahedron(0, 0, 0, 0.5);
  return m.build();
}

/** Генерирует полный набор из 19 процедурных 3D-мешей для WebGL2-рендера Aether Spire. */
export function generateAetherMeshes(): Record<AetherMeshId, MeshData> {
  return {
    heroBody: buildHeroBody(),
    heroBlade: buildHeroBlade(),
    heroShield: buildHeroShield(),
    enemySkitter: buildEnemySkitter(),
    enemySentinel: buildEnemySentinel(),
    enemyArcanist: buildEnemyArcanist(),
    enemyObelisk: buildEnemyObelisk(),
    enemyReaper: buildEnemyReaper(),
    bossWarden: buildBossWarden(),
    bossColossus: buildBossColossus(),
    bossArchon: buildBossArchon(),
    pillar: buildPillar(),
    brazier: buildBrazier(),
    anvil: buildAnvil(),
    altar: buildAltar(),
    portalArch: buildPortalArch(),
    portalCore: buildPortalCore(),
    crystal: buildCrystal(),
    orb: buildOrb(),
  };
}
