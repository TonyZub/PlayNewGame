import { describe, expect, it } from 'vitest';
import {
  bakeConcrete,
  bakePaperGrain,
  bakeStoneMasonry,
  normalMapFromHeight,
  uploadTexture2D,
} from './tex-baker';

function bytesEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

function edgeContinuityStats(rgba: Uint8Array, size: number) {
  let seamX = 0;
  let interiorX = 0;
  let seamY = 0;
  let interiorY = 0;
  const mid = size >>> 1;

  for (let i = 0; i < size; i++) {
    const left = i * size * 4;
    const right = (i * size + (size - 1)) * 4;
    const midA = (i * size + mid) * 4;
    const midB = (i * size + mid + 1) * 4;
    seamX += Math.abs(rgba[left] - rgba[right]);
    interiorX += Math.abs(rgba[midA] - rgba[midB]);

    const top = i * 4;
    const bot = ((size - 1) * size + i) * 4;
    const rowA = (mid * size + i) * 4;
    const rowB = ((mid + 1) * size + i) * 4;
    seamY += Math.abs(rgba[top] - rgba[bot]);
    interiorY += Math.abs(rgba[rowA] - rgba[rowB]);
  }
  return {
    seamX: seamX / size,
    interiorX: interiorX / size,
    seamY: seamY / size,
    interiorY: interiorY / size,
  };
}

const BAKE_BUDGET_MS = process.env.CI ? 60 : 30;

function measureMedianMs<T>(fn: () => T): { result: T; medianMs: number } {
  // Full-size warmup to compile hot loops before timing
  let result = fn();
  const samples: number[] = [];
  for (let i = 0; i < 3; i++) {
    const t0 = performance.now();
    result = fn();
    samples.push(performance.now() - t0);
  }
  samples.sort((a, b) => a - b);
  return { result, medianMs: samples[1] };
}

describe('tex-baker — procedural seamless textures', () => {
  it('bakes deterministic 256x256 paper, stone, and concrete textures under budget', () => {
    const bakers = [
      ['paper', bakePaperGrain],
      ['stone', bakeStoneMasonry],
      ['concrete', bakeConcrete],
    ] as const;

    for (const [name, bake] of bakers) {
      const { result: texA, medianMs } = measureMedianMs(() => bake(256, 42));
      const texB = bake(256, 42);
      const texDiff = bake(256, 43);

      expect(texA.width).toBe(256);
      expect(texA.height).toBe(256);
      expect(texA.rgba.length).toBe(256 * 256 * 4);
      expect(texA.heightMap.length).toBe(256 * 256);

      // Strict byte-for-byte determinism
      expect(bytesEqual(texA.rgba, texB.rgba)).toBe(true);
      expect(bytesEqual(texA.heightMap, texB.heightMap)).toBe(true);
      expect(bytesEqual(texA.rgba, texDiff.rgba)).toBe(false);

      // Opaque alpha & non-flat contrast
      let minR = 255;
      let maxR = 0;
      let badAlpha = 0;
      for (let i = 0; i < texA.rgba.length; i += 4) {
        if (texA.rgba[i + 3] !== 255) badAlpha++;
        if (texA.rgba[i] < minR) minR = texA.rgba[i];
        if (texA.rgba[i] > maxR) maxR = texA.rgba[i];
      }
      expect(badAlpha).toBe(0);
      expect(maxR - minR, `${name} contrast`).toBeGreaterThan(20);

      // Seamless boundary check (no abrupt seam compared to interior pixel deltas)
      const stats = edgeContinuityStats(texA.rgba, 256);
      expect(stats.seamX, `${name} X seam`).toBeLessThan(stats.interiorX * 3 + 12);
      expect(stats.seamY, `${name} Y seam`).toBeLessThan(stats.interiorY * 3 + 12);

      // Performance gate: median of 3 runs after warmup (< 30 ms local, < 60 ms on shared CI CPU)
      expect(medianMs, `${name} bake time`).toBeLessThan(BAKE_BUDGET_MS);
    }
  });

  it('computes valid unit normal maps with toroidal Sobel wrapping', () => {
    // 1. Flat heightmap -> (128, 128, 255, 255)
    const flat = new Uint8Array(16 * 16).fill(128);
    const flatN = normalMapFromHeight(flat, 16, 16, 2);
    let flatBad = 0;
    for (let i = 0; i < flatN.length; i += 4) {
      if (
        flatN[i] !== 128 ||
        flatN[i + 1] !== 128 ||
        flatN[i + 2] !== 255 ||
        flatN[i + 3] !== 255
      ) {
        flatBad++;
      }
    }
    expect(flatBad).toBe(0);

    // 2. Slope rising in +X -> normal tilts toward -X (r < 128)
    const ramp = new Float32Array(16 * 16);
    for (let y = 0; y < 16; y++) {
      for (let x = 0; x < 16; x++) {
        ramp[y * 16 + x] = x / 15;
      }
    }
    const rampN = normalMapFromHeight(ramp, 16, 16, 2);
    const midIdx = (8 * 16 + 8) * 4;
    expect(rampN[midIdx]).toBeLessThan(120);
    expect(rampN[midIdx + 1]).toBe(128);
    expect(rampN[midIdx + 2]).toBeGreaterThan(200);

    // 3. Stone masonry normal map: all vectors normalized & outward-facing + fast
    const stone = bakeStoneMasonry(256, 7);
    const { result: stoneN, medianMs } = measureMedianMs(() =>
      normalMapFromHeight(stone.heightMap, 256, 256, 2.5),
    );
    expect(medianMs, 'normalMap bake time').toBeLessThan(BAKE_BUDGET_MS);

    let minLen = Infinity;
    let maxLen = 0;
    let minNz = Infinity;
    let badAlpha = 0;
    for (let i = 0; i < stoneN.length; i += 4) {
      const nx = (stoneN[i] / 255) * 2 - 1;
      const ny = (stoneN[i + 1] / 255) * 2 - 1;
      const nz = (stoneN[i + 2] / 255) * 2 - 1;
      const len = Math.hypot(nx, ny, nz);
      if (len < minLen) minLen = len;
      if (len > maxLen) maxLen = len;
      if (nz < minNz) minNz = nz;
      if (stoneN[i + 3] !== 255) badAlpha++;
    }
    expect(minLen).toBeGreaterThan(0.95);
    expect(maxLen).toBeLessThan(1.05);
    expect(minNz).toBeGreaterThan(0);
    expect(badAlpha).toBe(0);

    const seam = edgeContinuityStats(stoneN, 256);
    expect(seam.seamX).toBeLessThan(seam.interiorX * 3 + 15);
    expect(seam.seamY).toBeLessThan(seam.interiorY * 3 + 15);
  });

  it('uploads RGBA texture into WebGL2 context with repeat and mipmaps', () => {
    const calls: string[] = [];
    const fakeTex = {} as WebGLTexture;
    const gl = {
      TEXTURE_2D: 0x0de1,
      RGBA: 0x1908,
      UNSIGNED_BYTE: 0x1401,
      REPEAT: 0x2901,
      CLAMP_TO_EDGE: 0x812f,
      LINEAR: 0x2601,
      NEAREST: 0x2600,
      LINEAR_MIPMAP_LINEAR: 0x2703,
      NEAREST_MIPMAP_NEAREST: 0x2700,
      TEXTURE_WRAP_S: 0x2802,
      TEXTURE_WRAP_T: 0x2803,
      TEXTURE_MAG_FILTER: 0x2800,
      TEXTURE_MIN_FILTER: 0x2801,
      createTexture: () => fakeTex,
      bindTexture: (_t: number, tex: WebGLTexture | null) => calls.push(tex ? 'bind' : 'unbind'),
      texImage2D: () => calls.push('texImage2D'),
      texParameteri: () => calls.push('param'),
      generateMipmap: () => calls.push('mipmap'),
    } as unknown as WebGL2RenderingContext;

    const tex = uploadTexture2D(gl, new Uint8Array(16), 2, 2);
    expect(tex).toBe(fakeTex);
    expect(calls).toEqual([
      'bind',
      'texImage2D',
      'param',
      'param',
      'param',
      'param',
      'mipmap',
      'unbind',
    ]);
  });
});
