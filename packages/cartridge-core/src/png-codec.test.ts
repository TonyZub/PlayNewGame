import { describe, expect, it } from 'vitest';
import {
  PNGM_CHUNK_TYPE,
  PNGM_FLAG_DEFLATE_RAW,
  PNGM_MAGIC,
  PNG_COLOR_TYPE_RGB,
  PNG_SIGNATURE,
  assemblePng,
  buildIhdrData,
  buildPngChunk,
  crc32,
  decodePnGmPayload,
  decodePng,
  deflate,
  encodePnGmPayload,
  encodePng,
  fnv1a32,
  hasPngSignature,
  mulberry32,
  parseIhdr,
  parsePngChunks,
  rgbaToRgb,
  type PngFilterMode,
} from '@playnewgame/cartridge-core';

const ascii = (s: string): Uint8Array => Uint8Array.from(s, (ch) => ch.charCodeAt(0));

function makeSyntheticRgb(width: number, height: number, seed = 0x1337): Uint8Array {
  const rng = mulberry32(seed);
  const rgb = new Uint8Array(width * height * 3);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 3;
      const checkerboard = ((x >> 3) ^ (y >> 3)) & 1;
      rgb[i] = ((x * 255) / Math.max(1, width - 1) + (checkerboard ? 16 : 0)) & 0xff;
      rgb[i + 1] = ((y * 255) / Math.max(1, height - 1)) & 0xff;
      rgb[i + 2] = (x + y + rng.int(0, 15)) & 0xff;
    }
  }
  return rgb;
}

describe('CRC32 & FNV-1a', () => {
  it('matches standard ISO 3309 / PNG CRC32 vectors and incremental chaining', () => {
    expect(crc32(new Uint8Array(0))).toBe(0x00000000);
    expect(crc32(ascii('123456789'))).toBe(0xcbf43926);
    expect(crc32(ascii('IEND'))).toBe(0xae426082);

    const a = ascii('1234');
    const b = ascii('56789');
    expect(crc32(b, crc32(a))).toBe(0xcbf43926);

    // Канонические 12 байт пустого чанка IEND (docs/SPEC.md §3.1)
    const iend = buildPngChunk('IEND', new Uint8Array(0));
    expect(iend).toEqual(
      new Uint8Array([0x00, 0x00, 0x00, 0x00, 0x49, 0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82]),
    );
  });

  it('matches standard 32-bit FNV-1a hash vectors', () => {
    expect(fnv1a32('')).toBe(0x811c9dc5);
    expect(fnv1a32('a')).toBe(0xe40c292c);
    expect(fnv1a32('foobar')).toBe(0xbf9cf968);

    const lamp = fnv1a32('lamplight-pursuit');
    const solar = fnv1a32('solar-cantilever');
    expect(lamp).toBeGreaterThanOrEqual(0);
    expect(lamp).toBeLessThanOrEqual(0xffffffff);
    expect(lamp).not.toBe(solar);
  });
});

describe('PNG chunk assembly, signature & CRC validation', () => {
  it('validates signature, chunk offsets, CRC32 and preserves trailing polyglot tail', async () => {
    const rgb = makeSyntheticRgb(16, 12);
    const png = await encodePng({ width: 16, height: 12, rgb });
    const tail = ascii('-->"\'></script><script id="png-engine">/*tail*/</script>');

    const combined = new Uint8Array(png.length + tail.length);
    combined.set(png, 0);
    combined.set(tail, png.length);

    expect(hasPngSignature(combined)).toBe(true);
    expect(hasPngSignature(new Uint8Array([0, 1, 2]))).toBe(false);

    const parsed = parsePngChunks(combined);
    expect(parsed.chunks.map((c) => c.type)).toEqual(['IHDR', 'IDAT', 'IEND']);
    expect(parsed.chunks[0].offset).toBe(PNG_SIGNATURE.length);
    expect(parsed.chunks[0].totalLength).toBe(12 + 13);
    expect(parsed.chunks.every((c) => c.crcValid)).toBe(true);
    expect(parsed.iendEndOffset).toBe(png.length);
    expect(parsed.tail).toEqual(tail);
  });

  it('detects corrupted CRC32 strictly and reports crcValid=false in inspection mode', async () => {
    const png = await encodePng({ width: 8, height: 8, rgb: makeSyntheticRgb(8, 8) });
    const corrupted = png.slice();
    // Портим один байт внутри данных IHDR (смещение 8 + 8 = 16)
    corrupted[16] ^= 0x01;

    expect(() => parsePngChunks(corrupted)).toThrow(/CRC32 mismatch in chunk "IHDR"/);

    const inspected = parsePngChunks(corrupted, { verifyCrc: false });
    expect(inspected.chunks[0].type).toBe('IHDR');
    expect(inspected.chunks[0].crcValid).toBe(false);
    expect(inspected.chunks[0].crc).not.toBe(inspected.chunks[0].expectedCrc);
    expect(inspected.chunks[1].crcValid).toBe(true);
    expect(inspected.chunks[2].crcValid).toBe(true);
  });

  it('rejects bad signature, truncated chunks, missing IEND, bad IEND length, and invalid types', () => {
    expect(() => parsePngChunks(new Uint8Array(16))).toThrow(/Invalid PNG signature/);
    expect(() => buildPngChunk('BAD', new Uint8Array(0))).toThrow(/Invalid PNG chunk type/);
    expect(() => buildPngChunk('PN1!', new Uint8Array(0))).toThrow(/Invalid PNG chunk type/);

    // Отсутствует IEND
    const noIend = assemblePng([{ type: 'IHDR', data: buildIhdrData(2, 2) }]);
    expect(() => parsePngChunks(noIend)).toThrow(/Missing IEND/);

    // Обрезанный заголовок чанка
    const truncHeader = new Uint8Array([...PNG_SIGNATURE, 0, 0, 0, 1, 0x49]);
    expect(() => parsePngChunks(truncHeader)).toThrow(/Truncated PNG chunk header/);

    // Обрезанные данные чанка (заявлено 100 байт)
    const truncData = new Uint8Array([
      ...PNG_SIGNATURE,
      0,
      0,
      0,
      100,
      0x49,
      0x48,
      0x44,
      0x52,
      0,
      0,
      0,
      0,
    ]);
    expect(() => parsePngChunks(truncData)).toThrow(/Truncated PNG chunk data/);

    // Ненулевой IEND
    const badIend = assemblePng([
      { type: 'IHDR', data: buildIhdrData(1, 1) },
      { type: 'IEND', data: new Uint8Array([1]) },
    ]);
    expect(() => parsePngChunks(badIend)).toThrow(/Invalid IEND chunk length/);
  });
});

describe('8-bit RGB PNG encode/decode & IHDR ↔ IDAT checks', () => {
  const modes: PngFilterMode[] = ['none', 'sub', 'up', 'average', 'paeth', 'adaptive'];

  it.each(modes)('round-trips RGB pixels bit-identically with filter mode "%s"', async (filter) => {
    const width = 37;
    const height = 23;
    const rgb = makeSyntheticRgb(width, height, 42);

    const png = await encodePng({ width, height, rgb, filter });
    const decoded = await decodePng(png);

    expect(decoded.width).toBe(width);
    expect(decoded.height).toBe(height);
    expect(decoded.bitDepth).toBe(8);
    expect(decoded.colorType).toBe(PNG_COLOR_TYPE_RGB);
    expect(decoded.compressionMethod).toBe(0);
    expect(decoded.filterMethod).toBe(0);
    expect(decoded.interlaceMethod).toBe(0);
    expect(decoded.pnGm).toBeNull();
    expect(decoded.rgb).toEqual(rgb);
  });

  it('round-trips full target 960x540 RGB frame cleanly without stream deadlock', async () => {
    const width = 960;
    const height = 540;
    const rgb = new Uint8Array(width * height * 3);
    // Гладкий дневной градиент + блок архитектуры (похоже на стилизованный кадр игры)
    for (let y = 0; y < height; y++) {
      const sky = Math.floor((y / height) * 180);
      for (let x = 0; x < width; x++) {
        const i = (y * width + x) * 3;
        const inBlock = x >= 320 && x < 640 && y >= 180 && y < 420;
        rgb[i] = inBlock ? 235 : 80 + (sky >> 1);
        rgb[i + 1] = inBlock ? 120 : 150 + (sky >> 2);
        rgb[i + 2] = inBlock ? 65 : 230;
      }
    }

    const png = await encodePng({ width, height, rgb, filter: 'adaptive' });
    const decoded = await decodePng(png);
    expect(decoded.width).toBe(960);
    expect(decoded.height).toBe(540);
    expect(decoded.rgb.length).toBe(rgb.length);
    let mismatches = 0;
    for (let i = 0; i < rgb.length; i++) {
      if (decoded.rgb[i] !== rgb[i]) mismatches++;
    }
    expect(mismatches).toBe(0);
  });

  it('handles multiple consecutive IDAT chunks and rejects non-consecutive IDAT', async () => {
    const rgb = makeSyntheticRgb(10, 10, 99);
    const png = await encodePng({ width: 10, height: 10, rgb });
    const parsed = parsePngChunks(png);
    const ihdr = parsed.chunks[0].data;
    const idat = parsed.chunks[1].data;
    const mid = Math.floor(idat.length / 2);

    const multiIdat = assemblePng([
      { type: 'IHDR', data: ihdr },
      { type: 'IDAT', data: idat.subarray(0, mid) },
      { type: 'IDAT', data: idat.subarray(mid) },
      { type: 'IEND', data: new Uint8Array(0) },
    ]);
    const decoded = await decodePng(multiIdat);
    expect(decoded.rgb).toEqual(rgb);

    const splitIdat = assemblePng([
      { type: 'IHDR', data: ihdr },
      { type: 'IDAT', data: idat.subarray(0, mid) },
      { type: 'tEXt', data: ascii('k\0v') },
      { type: 'IDAT', data: idat.subarray(mid) },
      { type: 'IEND', data: new Uint8Array(0) },
    ]);
    await expect(decodePng(splitIdat)).rejects.toThrow(/Non-consecutive IDAT/);
  });

  it('rejects IHDR/IDAT size mismatch, unknown filter byte, non-RGB IHDR, and corrupt deflate', async () => {
    // IDAT меньше заявленного IHDR (4x4 требует 4 * (1 + 12) = 52 байт, даём 20)
    const shortIdat = await deflate(new Uint8Array(20));
    const mismatchPng = assemblePng([
      { type: 'IHDR', data: buildIhdrData(4, 4) },
      { type: 'IDAT', data: shortIdat },
      { type: 'IEND', data: new Uint8Array(0) },
    ]);
    await expect(decodePng(mismatchPng)).rejects.toThrow(/IDAT payload size mismatch/);

    // Неизвестный тип фильтра строки (5)
    const badFilterScanlines = new Uint8Array(2 * (1 + 2 * 3));
    badFilterScanlines[0] = 5;
    const badFilterPng = assemblePng([
      { type: 'IHDR', data: buildIhdrData(2, 2) },
      { type: 'IDAT', data: await deflate(badFilterScanlines) },
      { type: 'IEND', data: new Uint8Array(0) },
    ]);
    await expect(decodePng(badFilterPng)).rejects.toThrow(/Unsupported PNG scanline filter type 5/);

    // Неподдерживаемый colorType (6 = RGBA)
    const rgbaIhdr = buildIhdrData(2, 2);
    rgbaIhdr[9] = 6;
    const rgbaPng = assemblePng([
      { type: 'IHDR', data: rgbaIhdr },
      { type: 'IDAT', data: shortIdat },
      { type: 'IEND', data: new Uint8Array(0) },
    ]);
    await expect(decodePng(rgbaPng)).rejects.toThrow(/Unsupported PNG format/);

    // Повреждённый deflate-поток
    const corruptDeflatePng = assemblePng([
      { type: 'IHDR', data: buildIhdrData(2, 2) },
      { type: 'IDAT', data: new Uint8Array([0x78, 0x9c, 0xff, 0xff, 0xff, 0xff]) },
      { type: 'IEND', data: new Uint8Array(0) },
    ]);
    await expect(decodePng(corruptDeflatePng)).rejects.toThrow();

    // Проверка parseIhdr на некорректной длине и нулевых размерах
    expect(() => parseIhdr(new Uint8Array(12))).toThrow(/Invalid IHDR length/);
    const zeroIhdr = new Uint8Array(13);
    expect(() => parseIhdr(zeroIhdr)).toThrow(/Invalid IHDR dimensions/);
  });

  it('converts RGBA canvas buffers to RGB with optional vertical flip for WebGL', () => {
    // 2x2 RGBA: row 0 = [R1, G1, B1, A1], [R2, G2, B2, A2]; row 1 = [R3..], [R4..]
    const rgba = new Uint8Array([
      10, 20, 30, 255, 40, 50, 60, 128, 70, 80, 90, 0, 100, 110, 120, 255,
    ]);
    expect(rgbaToRgb(rgba, 2, 2, false)).toEqual(
      new Uint8Array([10, 20, 30, 40, 50, 60, 70, 80, 90, 100, 110, 120]),
    );
    expect(rgbaToRgb(rgba, 2, 2, true)).toEqual(
      new Uint8Array([70, 80, 90, 100, 110, 120, 10, 20, 30, 40, 50, 60]),
    );
    expect(() => rgbaToRgb(new Uint8Array(3), 2, 2)).toThrow(RangeError);
  });
});

describe('Custom chunk pnGm', () => {
  it('round-trips compressed (deflate-raw) and uncompressed payloads with FNV-1a and flags', async () => {
    // Типичный повторяющийся бинарный снапшот игры (~2 КБ)
    const state = new Uint8Array(2048);
    const rng = mulberry32(777);
    for (let i = 0; i < state.length; i++) {
      state[i] = i % 16 === 0 ? rng.int(0, 255) : i & 0x0f;
    }

    // Сжатый вариант (по умолчанию compress: true)
    const compressedPayload = await encodePnGmPayload({
      gameId: 'lamplight-pursuit',
      state,
      extraFlags: 0b0000_0100,
    });
    const decodedCompressed = await decodePnGmPayload(compressedPayload);
    expect(decodedCompressed.magic).toBe(PNGM_MAGIC);
    expect(decodedCompressed.gameIdHash).toBe(fnv1a32('lamplight-pursuit'));
    expect(decodedCompressed.compressed).toBe(true);
    expect(decodedCompressed.flags).toBe(PNGM_FLAG_DEFLATE_RAW | 0b0000_0100);
    expect(decodedCompressed.storedLength).toBeLessThan(state.length);
    expect(decodedCompressed.rawStateBytes.length).toBe(decodedCompressed.storedLength);
    expect(decodedCompressed.state).toEqual(state);

    // Несжатый вариант (compress: false)
    const rawPayload = await encodePnGmPayload({
      gameId: 'solar-cantilever',
      state,
      compress: false,
      extraFlags: 0b0000_0010,
    });
    const decodedRaw = await decodePnGmPayload(rawPayload);
    expect(decodedRaw.magic).toBe(PNGM_MAGIC);
    expect(decodedRaw.gameIdHash).toBe(fnv1a32('solar-cantilever'));
    expect(decodedRaw.compressed).toBe(false);
    expect(decodedRaw.flags).toBe(0b0000_0010);
    expect(decodedRaw.storedLength).toBe(state.length);
    expect(decodedRaw.rawStateBytes).toEqual(state);
    expect(decodedRaw.state).toEqual(state);

    // Пустой стейт и предвычисленный числовой хеш
    const emptyCompressed = await encodePnGmPayload({
      gameId: 0xdeadbeef,
      state: new Uint8Array(0),
      compress: true,
    });
    const decodedEmpty = await decodePnGmPayload(emptyCompressed);
    expect(decodedEmpty.gameIdHash).toBe(0xdeadbeef);
    expect(decodedEmpty.state).toEqual(new Uint8Array(0));
  });

  it('embeds pnGm inside PNG (IHDR + IDAT + pnGm + IEND) and round-trips through decodePng', async () => {
    const rgb = makeSyntheticRgb(24, 16, 2026);
    const state = new Uint8Array([0x01, 0x02, 0x03, 0xfe, 0xff, 0x42, 0x00, 0x99]);
    const pnGmPayload = await encodePnGmPayload({ gameId: 'lamplight-pursuit', state });

    const png = await encodePng({
      width: 24,
      height: 16,
      rgb,
      extraChunks: [{ type: PNGM_CHUNK_TYPE, data: pnGmPayload }],
    });

    const decoded = await decodePng(png);
    expect(decoded.chunks.map((c) => c.type)).toEqual(['IHDR', 'IDAT', 'pnGm', 'IEND']);
    expect(decoded.rgb).toEqual(rgb);
    expect(decoded.pnGm).not.toBeNull();
    expect(decoded.pnGm?.gameIdHash).toBe(fnv1a32('lamplight-pursuit'));
    expect(decoded.pnGm?.compressed).toBe(true);
    expect(decoded.pnGm?.state).toEqual(state);
  });

  it('rejects malformed pnGm payloads (short header, bad magic, length mismatch, duplicate chunk)', async () => {
    await expect(decodePnGmPayload(new Uint8Array(12))).rejects.toThrow(/at least 13 bytes/);

    const badMagic = await encodePnGmPayload({
      gameId: 'x',
      state: new Uint8Array([1, 2]),
      compress: false,
    });
    badMagic[3] = 0x32; // "PG02"
    await expect(decodePnGmPayload(badMagic)).rejects.toThrow(/Invalid pnGm magic/);

    const badLen = await encodePnGmPayload({
      gameId: 'x',
      state: new Uint8Array([1, 2, 3]),
      compress: false,
    });
    // Заявляем stateLength = 10 при фактических 3 байтах
    badLen[12] = 10;
    await expect(decodePnGmPayload(badLen)).rejects.toThrow(/Invalid pnGm stateLength/);

    // Дублирующийся чанк pnGm
    const p = await encodePnGmPayload({ gameId: 'x', state: new Uint8Array([7]), compress: false });
    const dupPng = await encodePng({
      width: 2,
      height: 2,
      rgb: makeSyntheticRgb(2, 2),
      extraChunks: [
        { type: PNGM_CHUNK_TYPE, data: p },
        { type: PNGM_CHUNK_TYPE, data: p },
      ],
    });
    await expect(decodePng(dupPng)).rejects.toThrow(/Duplicate pnGm/);
  });
});
