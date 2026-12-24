/**
 * Бесконечный детерминированный процедурный ландшафт закатной пустыни Horizon Drift:
 * - непрерывная функция высоты `sampleHeight(x, z, seed)` (плавные дюны, каньоны, плато, естественные трамплины);
 * - аналитическая/разностная нормаль поверхности `sampleNormal(x, z, seed)`;
 * - процедурные ориентиры по секторам (`getVisibleLandmarks`: арки, скалы, кристаллы без хранения карты);
 * - zero-alloc скользящая сетка террейна (`createTerrainGridCache`) вокруг багги.
 */

import type { LandmarkSpec, TerrainMeshData, Vec3Tuple } from './types';

export const DEFAULT_TERRAIN_SEED = 0x484f525a; // 'HORZ'
export const TERRAIN_GRID_CELLS = 64;
export const TERRAIN_CELL_SIZE = 3.5; // 64 * 3.5 = 224 ед. (±112 ед. от багги до тумана горизонта)
export const SECTOR_SIZE = 64;

/** Быстрый детерминированный хеш целых координат сектора -> [0, 1). */
function hash2i(ix: number, iz: number, seed: number): number {
  let h = (Math.imul(ix | 0, 374761393) + Math.imul(iz | 0, 668265263) + (seed | 0)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/** Плавный 2D value-noise с эрмитовой интерполяцией в [0, 1]. */
function valueNoise2D(x: number, z: number, seed: number): number {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx);
  const uz = fz * fz * (3 - 2 * fz);

  const a = hash2i(ix, iz, seed);
  const b = hash2i(ix + 1, iz, seed);
  const c = hash2i(ix, iz + 1, seed);
  const d = hash2i(ix + 1, iz + 1, seed);

  const ab = a + (b - a) * ux;
  const cd = c + (d - c) * ux;
  return ab + (cd - ab) * uz;
}

/**
 * Детерминированная непрерывная высота бесконечного пустынного ландшафта в точке `(x, z)`.
 * Сочетает длинные песчаные дюны, мягкие плато-месы, широкие каньоны и естественные трамплины,
 * избегая резких непроходимых вертикальных стен.
 */
export function sampleHeight(x: number, z: number, seed = DEFAULT_TERRAIN_SEED): number {
  const s = seed >>> 0;
  // Фазовые сдвиги от зерна (чтобы разные seed давали разный рельеф)
  const ox = ((s & 0xffff) / 65535) * 40;
  const oz = (((s >>> 16) & 0xffff) / 65535) * 40;

  const px = x + ox;
  const pz = z + oz;

  // 1. Крупные плавные дюны (два повёрнутых направления ветра)
  const d1 = Math.sin(px * 0.032 + pz * 0.019) * 3.1;
  const d2 = Math.cos(px * 0.017 - pz * 0.038) * 2.4;

  // 2. Широкие долины-каньоны и мягкие возвышенности-плато (value noise)
  const macro = valueNoise2D(px * 0.011, pz * 0.011, s ^ 0x13579bdf);
  const plateau = (smoothstep(0.32, 0.72, macro) - 0.5) * 9.5;

  // 3. Средние волны рельефа и естественные гребни-трамплины
  const mid = (valueNoise2D(px * 0.034, pz * 0.034, s ^ 0x2468ace0) - 0.5) * 4.2;
  const ridgeRaw = 1 - Math.abs(valueNoise2D(px * 0.026, pz * 0.026, s ^ 0x55aa33cc) * 2 - 1);
  const duneCrest = Math.pow(ridgeRaw, 2.2) * 2.6;

  // 4. Лёгкая мелкая волна песка для живой работы 4-точечной подвески
  const ripple = Math.sin(px * 0.12 - pz * 0.09) * 0.28;

  let h = d1 + d2 + plateau + mid + duneCrest + ripple;

  // 5. Выразительный стартовый гребень дюны у (0, 0) с обзорным спуском в долину к первому маяку (-Z)
  const distOriginSq = x * x + z * z;
  if (distOriginSq < 2500) {
    const startBlend = Math.exp(-distOriginSq / 620);
    // Плавная стартовая вершина (высота ~5.8, наклон ~0 на самом гребне) -> красивый обзор вперёд
    const startTarget = 5.8 - Math.min(2.4, distOriginSq * 0.004);
    h = h * (1 - startBlend) + startTarget * startBlend;
  }

  // Естественный мягкий трамплин по пути к первому маяку (z ≈ -56, x ≈ 6)
  const rampDx = x - 6;
  const rampDz = z + 56;
  const rampDistSq = rampDx * rampDx * 0.015 + rampDz * rampDz * 0.008;
  if (rampDistSq < 6) {
    const rampEnv = Math.exp(-rampDistSq);
    h += rampEnv * 3.2;
  }

  return h;
}

/** Вычисляет единичную нормаль поверхности террейна методом центральных разностей. */
export function sampleNormal(
  out: Vec3Tuple,
  x: number,
  z: number,
  seed = DEFAULT_TERRAIN_SEED,
): Vec3Tuple {
  const eps = 0.35;
  const hL = sampleHeight(x - eps, z, seed);
  const hR = sampleHeight(x + eps, z, seed);
  const hB = sampleHeight(x, z - eps, seed);
  const hF = sampleHeight(x, z + eps, seed);

  const nx = hL - hR;
  const ny = 2 * eps;
  const nz = hB - hF;
  const len = Math.hypot(nx, ny, nz) || 1;
  out[0] = nx / len;
  out[1] = ny / len;
  out[2] = nz / len;
  return out;
}

/**
 * Детерминированно генерирует видимые ориентиры (песчаные арки, скалы-монолиты, кристаллы)
 * вокруг `(centerX, centerZ)` в радиусе `radius` без хранения всей карты.
 */
export function getVisibleLandmarks(
  centerX: number,
  centerZ: number,
  radius: number,
  seed: number,
  beaconX: number,
  beaconZ: number,
): LandmarkSpec[] {
  const result: LandmarkSpec[] = [];
  const rSq = radius * radius;

  // 1. Гарантированная витринная песчаная арка прямо по курсу стартового кадра (z = -34)
  const arch0X = 3.2;
  const arch0Z = -34;
  if ((arch0X - centerX) ** 2 + (arch0Z - centerZ) ** 2 <= rSq) {
    result.push({
      kind: 'arch',
      x: arch0X,
      y: sampleHeight(arch0X, arch0Z, seed) - 0.6,
      z: arch0Z,
      yaw: 0.14,
      scale: 1.15,
      tint: 0.25,
      solidRadius: 0,
    });
  }

  // 2. Окружающие кристаллы возле активного маяка (подчёркивают цель на горизонте)
  if ((beaconX - centerX) ** 2 + (beaconZ - centerZ) ** 2 <= (radius + 14) ** 2) {
    for (let i = 0; i < 3; i++) {
      const a = i * ((Math.PI * 2) / 3) + 0.45;
      const dist = 7.4;
      const cx = beaconX + Math.cos(a) * dist;
      const cz = beaconZ + Math.sin(a) * dist;
      result.push({
        kind: 'crystal',
        x: cx,
        y: sampleHeight(cx, cz, seed) - 0.15,
        z: cz,
        yaw: a + 0.8,
        scale: 0.95 + (i % 2) * 0.25,
        tint: 0.85,
        solidRadius: 0,
      });
    }
  }

  // 3. Бесконечные процедурные сектора (64 × 64 ед.)
  const minSx = Math.floor((centerX - radius) / SECTOR_SIZE);
  const maxSx = Math.floor((centerX + radius) / SECTOR_SIZE);
  const minSz = Math.floor((centerZ - radius) / SECTOR_SIZE);
  const maxSz = Math.floor((centerZ + radius) / SECTOR_SIZE);

  for (let sx = minSx; sx <= maxSx; sx++) {
    for (let sz = minSz; sz <= maxSz; sz++) {
      // До 2 ориентиров на сектор по чистому хешу
      for (let slot = 0; slot < 2; slot++) {
        const sSeed = (seed ^ Math.imul(slot + 1, 0x9e3779b9)) >>> 0;
        const rx = hash2i(sx * 3 + slot, sz * 5 + 1, sSeed);
        const rz = hash2i(sx * 7 + 2, sz * 3 + slot, sSeed ^ 0x5bf03635);
        const rk = hash2i(sx + slot * 11, sz - slot * 7, sSeed ^ 0x3c6ef372);

        const lx = (sx + 0.14 + rx * 0.72) * SECTOR_SIZE;
        const lz = (sz + 0.14 + rz * 0.72) * SECTOR_SIZE;

        const dCamSq = (lx - centerX) ** 2 + (lz - centerZ) ** 2;
        if (dCamSq > rSq) continue;

        // Очищаем стартовую точку, коридор к стартовой арке и зону вокруг маяка
        const dArch0Sq = (lx - arch0X) ** 2 + (lz - arch0Z) ** 2;
        if (lx * lx + lz * lz < 20 * 20) continue;
        if (dArch0Sq < 16 * 16) continue;
        if ((lx - beaconX) ** 2 + (lz - beaconZ) ** 2 < 14 * 14) continue;

        const yaw = (hash2i(sx, sz, sSeed ^ 0x7f4a7c15) - 0.5) * Math.PI * 2;
        const scale = 0.8 + hash2i(sx + 5, sz + 9, sSeed ^ 0x1b873593) * 0.65;
        const tint = hash2i(sx - 3, sz + 4, sSeed ^ 0x85ebca6b);
        const ly = sampleHeight(lx, lz, seed);

        if (slot === 0 && rk < 0.34) {
          // Не ставим вторую случайную арку вплотную к витринной стартовой арке
          if (dArch0Sq < 48 * 48) continue;
          result.push({
            kind: 'arch',
            x: lx,
            y: ly - 0.6,
            z: lz,
            yaw,
            scale: scale * 1.05,
            tint,
            solidRadius: 0,
          });
        } else if (rk < 0.78) {
          result.push({
            kind: 'rock',
            x: lx,
            y: ly - 0.5,
            z: lz,
            yaw,
            scale,
            tint,
            solidRadius: 2.15 * scale,
          });
        } else {
          result.push({
            kind: 'crystal',
            x: lx,
            y: ly - 0.15,
            z: lz,
            yaw,
            scale: scale * 0.85,
            tint,
            solidRadius: 0,
          });
        }
      }
    }
  }

  return result;
}

export interface TerrainGridCache {
  readonly data: TerrainMeshData;
  update(centerX: number, centerZ: number, seed: number): TerrainMeshData;
}

/**
 * Создаёт переиспользуемый буфер скользящей сетки террейна (zero-alloc на 60 FPS).
 * Вершины и нормали пересчитываются только при сдвиге привязанной к сетке ячейки (gx, gz).
 */
export function createTerrainGridCache(
  cells = TERRAIN_GRID_CELLS,
  cellSize = TERRAIN_CELL_SIZE,
): TerrainGridCache {
  const vertsPerSide = cells + 1;
  const vertCount = vertsPerSide * vertsPerSide;
  const positions = new Float32Array(vertCount * 3);
  const normals = new Float32Array(vertCount * 3);
  const indices = new Uint16Array(cells * cells * 6);

  // Топология сетки (CCW, лицевая сторона вверх +Y)
  let ptr = 0;
  for (let iz = 0; iz < cells; iz++) {
    for (let ix = 0; ix < cells; ix++) {
      const i00 = iz * vertsPerSide + ix;
      const i10 = i00 + 1;
      const i01 = i00 + vertsPerSide;
      const i11 = i01 + 1;
      // Вправо +X, вперёд +Z -> (i00, i01, i10) и (i10, i01, i11) дают нормаль +Y
      indices[ptr++] = i00;
      indices[ptr++] = i01;
      indices[ptr++] = i10;
      indices[ptr++] = i10;
      indices[ptr++] = i01;
      indices[ptr++] = i11;
    }
  }

  const data: TerrainMeshData = {
    positions,
    normals,
    indices,
    gridVersion: 0,
  };

  let lastGx = Number.NaN;
  let lastGz = Number.NaN;
  let lastSeed = -1;
  const halfSpan = cells * cellSize * 0.5;
  const tmpNorm: Vec3Tuple = [0, 1, 0];

  return {
    data,
    update(centerX: number, centerZ: number, seed: number): TerrainMeshData {
      const gx = Math.round(centerX / cellSize);
      const gz = Math.round(centerZ / cellSize);
      if (gx === lastGx && gz === lastGz && seed === lastSeed) {
        return data;
      }

      lastGx = gx;
      lastGz = gz;
      lastSeed = seed;

      const baseX = gx * cellSize - halfSpan;
      const baseZ = gz * cellSize - halfSpan;

      let vIdx = 0;
      for (let iz = 0; iz < vertsPerSide; iz++) {
        const wz = baseZ + iz * cellSize;
        for (let ix = 0; ix < vertsPerSide; ix++) {
          const wx = baseX + ix * cellSize;
          const wy = sampleHeight(wx, wz, seed);
          sampleNormal(tmpNorm, wx, wz, seed);

          positions[vIdx] = wx;
          positions[vIdx + 1] = wy;
          positions[vIdx + 2] = wz;
          normals[vIdx] = tmpNorm[0];
          normals[vIdx + 1] = tmpNorm[1];
          normals[vIdx + 2] = tmpNorm[2];
          vIdx += 3;
        }
      }

      data.gridVersion++;
      return data;
    },
  };
}
