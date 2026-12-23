/**
 * Процедурное запекание бесшовных текстур (по умолчанию 256×256) и карт нормалей (Собель)
 * при инициализации игры (< 30 мс). Полный детерминизм (mulberry32 / целочисленный хеш-шум).
 */

import { mulberry32 } from '@playnewgame/cartridge-core';

export interface BakedTexture {
  readonly width: number;
  readonly height: number;
  readonly rgba: Uint8Array;
  readonly heightMap: Uint8Array;
}

export interface UploadTextureOptions {
  wrap?: 'repeat' | 'clamp';
  filter?: 'linear' | 'nearest';
  mipmap?: boolean;
}

const { floor, min, max, imul } = Math;
const clampByte = (v: number): number => (v <= 0 ? 0 : v >= 255 ? 255 : Math.round(v));
const smooth = (t: number): number => t * t * (3 - 2 * t);

function putRgba(out: Uint8Array, i: number, r: number, g: number, b: number): void {
  out[i] = clampByte(r);
  out[i + 1] = clampByte(g);
  out[i + 2] = clampByte(b);
  out[i + 3] = 255;
}

function hash2(x: number, y: number, seed: number): number {
  let h = (imul(x, 374761393) + imul(y, 668265263) + imul(seed, 1442695041)) | 0;
  h = imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function tileNoise(u: number, v: number, px: number, py: number, seed: number): number {
  const fx = u * px,
    fy = v * py,
    x0 = floor(fx),
    y0 = floor(fy),
    sx = smooth(fx - x0),
    sy = smooth(fy - y0),
    ix1 = (x0 + 1) % px,
    iy1 = (y0 + 1) % py,
    a = hash2(x0, y0, seed),
    b = hash2(ix1, y0, seed),
    c = hash2(x0, iy1, seed),
    d = hash2(ix1, iy1, seed);
  return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
}

function tileFbm(u: number, v: number, p: number, seed: number): number {
  let sum = 0,
    amp = 0.5,
    freq = 1;
  for (let o = 0; o < 3; o++) {
    sum += tileNoise(u, v, p * freq, p * freq, (seed + o * 1013) | 0) * amp;
    amp *= 0.5;
    freq <<= 1;
  }
  return sum / 0.875;
}

function bakeWith(
  size: number,
  seed: number,
  tint: readonly [number, number, number],
  baseOff: number,
  baseScale: number,
  heightFn: (u: number, v: number, x: number, y: number, salt: number) => number,
): BakedTexture {
  const n = max(4, size | 0),
    salt = mulberry32(seed).nextUint32() | 0,
    rgba = new Uint8Array(n * n * 4),
    heightMap = new Uint8Array(n * n),
    inv = 1 / n;

  for (let y = 0; y < n; y++) {
    const v = y * inv;
    for (let x = 0; x < n; x++) {
      const i = y * n + x,
        h = heightFn(x * inv, v, x, y, salt),
        s = baseOff + h * baseScale;
      heightMap[i] = clampByte(h * 255);
      putRgba(rgba, i * 4, s * tint[0], s * tint[1], s * tint[2]);
    }
  }
  return { width: n, height: n, rgba, heightMap };
}

export function bakePaperGrain(size = 256, seed = 0x50415052): BakedTexture {
  return bakeWith(
    size,
    seed,
    [238, 231, 214],
    0.8,
    0.2,
    (u, v, x, y, s) =>
      tileFbm(u, v, 4, s) * 0.52 +
      tileNoise(u, v, 8, 32, s ^ 0x2f6e) * 0.32 +
      hash2(x, y, s ^ 0x71ab) * 0.16,
  );
}

export function bakeStoneMasonry(size = 256, seed = 0x53544f4e): BakedTexture {
  return bakeWith(size, seed, [0.94, 0.98, 1.08], 42, 112, (u, v, _x, _y, s) => {
    const ry = v * 8,
      row = floor(ry),
      fy = ry - row,
      rx = u * 4 + (row & 1) * 0.5,
      col = floor(rx) % 4,
      fx = rx - floor(rx),
      e = min(1, min(fx, 1 - fx) * 16, min(fy, 1 - fy) * 8);
    return smooth(e) * (0.58 + hash2(col, row % 8, s ^ 0x41c6) * 0.22 + tileFbm(u, v, 8, s) * 0.2);
  });
}

export function bakeConcrete(size = 256, seed = 0x434f4e43): BakedTexture {
  return bakeWith(size, seed, [244, 238, 224], 0.78, 0.22, (u, v, x, y, s) => {
    const fine = hash2(x, y, s ^ 0x5bd1),
      sx = (u * 2) % 1,
      sy = (v * 2) % 1,
      seam = min(1, min(sx, 1 - sx, sy, 1 - sy) * 64);
    return (
      (0.48 + tileFbm(u, v, 4, s) * 0.34 + fine * 0.14) *
      (0.78 + 0.22 * seam) *
      (fine < 0.04 ? 0.84 : 1)
    );
  });
}

export function normalMapFromHeight(
  heightData: Uint8Array | Float32Array,
  width: number,
  height = width,
  strength = 2.5,
): Uint8Array {
  const w = max(1, width | 0),
    h = max(1, height | 0),
    sc = heightData instanceof Uint8Array ? strength / 255 : strength,
    out = new Uint8Array(w * h * 4);

  for (let y = 0; y < h; y++) {
    const ym = ((y + h - 1) % h) * w,
      y0 = y * w,
      yp = ((y + 1) % h) * w;
    for (let x = 0; x < w; x++) {
      const xm = (x + w - 1) % w,
        xp = (x + 1) % w,
        tl = heightData[ym + xm],
        tr = heightData[ym + xp],
        bl = heightData[yp + xm],
        br = heightData[yp + xp],
        nx = -(tr + 2 * heightData[y0 + xp] + br - (tl + 2 * heightData[y0 + xm] + bl)) * sc,
        ny = -(bl + 2 * heightData[yp + x] + br - (tl + 2 * heightData[ym + x] + tr)) * sc,
        k = 127.5 / Math.hypot(nx, ny, 1);
      putRgba(out, (y0 + x) * 4, nx * k + 127.5, ny * k + 127.5, k + 127.5);
    }
  }
  return out;
}

/** Загружает RGBA-текстуру в `WebGL2RenderingContext` (константы WebGL2 ABI). */
export function uploadTexture2D(
  gl: WebGL2RenderingContext,
  rgba: Uint8Array,
  width: number,
  height: number,
  options?: UploadTextureOptions,
): WebGLTexture {
  const tex = gl.createTexture();
  if (!tex) throw Error();
  const T = 0xde1, // TEXTURE_2D
    wrap = options?.wrap === 'clamp' ? 0x812f : 0x2901, // CLAMP_TO_EDGE : REPEAT
    lin = options?.filter !== 'nearest',
    mip = options?.mipmap ?? true,
    mag = lin ? 0x2601 : 0x2600, // LINEAR : NEAREST
    minF = mip ? (lin ? 0x2703 : 0x2700) : mag; // LINEAR_MIPMAP_LINEAR : NEAREST_MIPMAP_NEAREST

  gl.bindTexture(T, tex);
  gl.texImage2D(T, 0, 0x1908, width, height, 0, 0x1908, 0x1401, rgba);
  [mag, minF, wrap, wrap].forEach((v, i) => gl.texParameteri(T, 0x2800 + i, v));
  if (mip) gl.generateMipmap(T);
  gl.bindTexture(T, null);
  return tex;
}
