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

const { min, max, imul, sqrt } = Math;
const smooth = (t: number): number => t * t * (3 - 2 * t);
const c8 = (n: number): Uint8ClampedArray => new Uint8ClampedArray(n);
const toU8 = (c: Uint8ClampedArray): Uint8Array => new Uint8Array(c.buffer);

function putRgba(out: Uint8ClampedArray, i: number, r: number, g: number, b: number): void {
  out[i] = r;
  out[i + 1] = g;
  out[i + 2] = b;
  out[i + 3] = 255;
}

function hash2(x: number, y: number, seed: number): number {
  let h = (imul(x, 374761393) + imul(y, 668265263) + imul(seed, 1442695041)) | 0;
  h = imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function addNoise(
  buf: Float32Array,
  n: number,
  px: number,
  py: number,
  amp: number,
  seed: number,
): void {
  const rows = new Float32Array(py * n);
  for (let y = 0, dst = 0; y < py; y++) {
    for (let x = 0; x < n; x++, dst++) {
      const f = (x * px) / n,
        i = f | 0,
        a = hash2(i, y, seed);
      rows[dst] = (a + (hash2((i + 1) % px, y, seed) - a) * smooth(f - i)) * amp;
    }
  }
  for (let y = 0, dst = 0; y < n; y++) {
    const f = (y * py) / n,
      j = f | 0,
      s = smooth(f - j),
      r0 = j * n,
      r1 = ((j + 1) % py) * n;
    for (let x = 0; x < n; x++, dst++) {
      const a = rows[r0 + x];
      buf[dst] += a + (rows[r1 + x] - a) * s;
    }
  }
}

function bakeWith(
  size: number,
  seed: number,
  tint: readonly [number, number, number],
  baseOff: number,
  baseScale: number,
  fbmPeriod: number,
  fbmScale: number,
  heightFn: (u: number, v: number, x: number, y: number, salt: number, fbm: number) => number,
  extra?: (buf: Float32Array, n: number, salt: number) => void,
): BakedTexture {
  const n = max(4, size | 0),
    salt = mulberry32(seed).nextUint32(),
    rc = c8(n * n * 4),
    hc = c8(n * n),
    fbm = new Float32Array(n * n),
    inv = 1 / n;
  for (let o = 0, amp = fbmScale / 1.75, freq = fbmPeriod; o < 3; o++, amp *= 0.5, freq <<= 1) {
    addNoise(fbm, n, freq, freq, amp, salt + o * 1013);
  }
  if (extra) extra(fbm, n, salt);

  for (let y = 0, i = 0; y < n; y++) {
    const v = y * inv;
    for (let x = 0; x < n; x++, i++) {
      const h = heightFn(x * inv, v, x, y, salt, fbm[i]),
        s = baseOff + h * baseScale;
      hc[i] = h * 255;
      putRgba(rc, i * 4, s * tint[0], s * tint[1], s * tint[2]);
    }
  }
  return { width: n, height: n, rgba: toU8(rc), heightMap: toU8(hc) };
}

export function bakePaperGrain(size = 256, seed = 0x50415052): BakedTexture {
  return bakeWith(
    size,
    seed,
    [238, 231, 214],
    0.8,
    0.2,
    4,
    0.52,
    (_u, _v, x, y, s, fbm) => fbm + hash2(x, y, s ^ 0x71ab) * 0.16,
    (buf, n, s) => addNoise(buf, n, 8, 32, 0.32, s ^ 0x2f6e),
  );
}

export function bakeStoneMasonry(size = 256, seed = 0x53544f4e): BakedTexture {
  return bakeWith(size, seed, [0.94, 0.98, 1.08], 42, 112, 8, 0.2, (u, v, _x, _y, s, fbm) => {
    const row = (v *= 8) | 0,
      fy = v - row,
      rxI = (u = u * 4 + (row & 1) * 0.5) | 0,
      fx = u - rxI,
      e = min(1, min(fx, 1 - fx) * 16, min(fy, 1 - fy) * 8);
    return smooth(e) * (0.58 + hash2(rxI & 3, row & 7, s ^ 0x41c6) * 0.22 + fbm);
  });
}

export function bakeConcrete(size = 256, seed = 0x434f4e43): BakedTexture {
  return bakeWith(size, seed, [244, 238, 224], 0.78, 0.22, 4, 0.34, (u, v, x, y, s, fbm) => {
    const fine = hash2(x, y, s ^ 0x5bd1),
      sx = (u *= 2) - (u | 0),
      sy = (v *= 2) - (v | 0),
      seam = min(1, min(sx, 1 - sx, sy, 1 - sy) * 64);
    return (0.48 + fbm + fine * 0.14) * (0.78 + 0.22 * seam) * (fine < 0.04 ? 0.84 : 1);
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
    oc = c8(w * h * 4);

  for (let y = 0, o = 0; y < h; y++) {
    const ym = ((y + h - 1) % h) * w,
      y0 = y * w,
      yp = ((y + 1) % h) * w;
    for (let x = 0; x < w; x++, o += 4) {
      const xm = (x + w - 1) % w,
        xp = (x + 1) % w,
        tl = heightData[ym + xm],
        tr = heightData[ym + xp],
        bl = heightData[yp + xm],
        br = heightData[yp + xp],
        nx = -(tr + 2 * heightData[y0 + xp] + br - (tl + 2 * heightData[y0 + xm] + bl)) * sc,
        ny = -(bl + 2 * heightData[yp + x] + br - (tl + 2 * heightData[ym + x] + tr)) * sc,
        k = 127.5 / sqrt(nx * nx + ny * ny + 1);
      putRgba(oc, o, nx * k + 127.5, ny * k + 127.5, k + 127.5);
    }
  }
  return toU8(oc);
}

/** Загружает RGBA-текстуру в `WebGL2RenderingContext` (константы WebGL2 ABI). */
export function uploadTexture2D(
  gl: WebGL2RenderingContext,
  rgba: Uint8Array,
  width: number,
  height: number,
  options: UploadTextureOptions = {},
): WebGLTexture {
  const tex = gl.createTexture();
  if (!tex) throw Error();
  const T = 0xde1, // TEXTURE_2D
    wrap = options.wrap === 'clamp' ? 0x812f : 0x2901, // CLAMP_TO_EDGE : REPEAT
    lin = options.filter !== 'nearest' ? 1 : 0,
    mip = options.mipmap ?? true,
    mag = 0x2600 | lin; // LINEAR : NEAREST

  gl.bindTexture(T, tex);
  gl.texImage2D(T, 0, 0x1908, width, height, 0, 0x1908, 0x1401, rgba);
  [mag, mip ? 0x2700 | (lin * 3) : mag, wrap, wrap].forEach((v, i) =>
    gl.texParameteri(T, 0x2800 + i, v),
  );
  if (mip) gl.generateMipmap(T);
  gl.bindTexture(T, null);
  return tex;
}
