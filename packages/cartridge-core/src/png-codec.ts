/**
 * Минимальный PNG-кодек (8-bit RGB, color type 2, без альфы) и кастомный чанк `pnGm`
 * на встроенных Web Streams (`CompressionStream` / `DecompressionStream`).
 * Источник требований: docs/SPEC.md §3.1, §3.2.
 */

export const PNG_SIGNATURE = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
export const PNG_COLOR_TYPE_RGB = 2;
export const PNGM_CHUNK_TYPE = 'pnGm';
export const PNGM_MAGIC = 'PG01';
export const PNGM_FLAG_DEFLATE_RAW = 1;
export const PNGM_FLAG_QUICKSAVE = 2;

export type PngFilterMode = 'none' | 'sub' | 'up' | 'average' | 'paeth' | 'adaptive';

export interface PngChunkInput {
  /** 4 ASCII-буквы имени чанка (например, "IHDR", "IDAT", "pnGm", "IEND"). */
  type: string;
  /** Полезная нагрузка чанка. */
  data: Uint8Array;
}

export interface PngChunk {
  type: string;
  data: Uint8Array;
  /** Смещение начала чанка (поля Length) от начала файла в байтах. */
  offset: number;
  /** Полный размер чанка на диске (12 + data.length). */
  totalLength: number;
  /** CRC32, записанный в файле. */
  crc: number;
  /** Пересчитанный CRC32 от type + data. */
  expectedCrc: number;
  /** Признак валидности CRC32. */
  crcValid: boolean;
}

export interface ParsedPng {
  chunks: PngChunk[];
  /** Смещение первого байта сразу после чанка IEND. */
  iendEndOffset: number;
  /** Хвост файла после IEND (например, HTML-полиглот). */
  tail: Uint8Array;
}

export interface IhdrData {
  width: number;
  height: number;
  bitDepth: number;
  colorType: number;
  compressionMethod: number;
  filterMethod: number;
  interlaceMethod: number;
}

export interface PnGmEncodeOptions {
  /** Строковый ID игры (хешируется FNV-1a) или готовый uint32-хеш. */
  gameId: string | number;
  /** Несжатые сериализованные байты состояния игры. */
  state: Uint8Array;
  /** Сжимать ли payload через deflate-raw (по умолчанию true). */
  compress?: boolean;
  /** Дополнительные биты флагов (биты 1..7, по умолчанию 0). Бит 0 задаётся через `compress`. */
  extraFlags?: number;
}

export interface PnGmData {
  magic: string;
  gameIdHash: number;
  flags: number;
  compressed: boolean;
  /** Длина поля stateBytes внутри чанка pnGm. */
  storedLength: number;
  /** Восстановленные (распакованные) байты состояния игры. */
  state: Uint8Array;
  /** Исходные байты stateBytes из чанка (сжатые, если compressed === true). */
  rawStateBytes: Uint8Array;
}

export interface EncodePngOptions {
  width: number;
  height: number;
  /** Пиксели 8-bit RGB, длина строго width * height * 3. */
  rgb: Uint8Array;
  /** Стратегия фильтрации строк PNG (по умолчанию 'adaptive'). */
  filter?: PngFilterMode;
  /** Дополнительные чанки между IDAT и IEND (например, pnGm). */
  extraChunks?: readonly PngChunkInput[];
}

export interface DecodedPng extends IhdrData {
  /** Распакованные пиксели 8-bit RGB (длина width * height * 3). */
  rgb: Uint8Array;
  /** Все разобранные PNG-чанки со смещениями и статусами CRC32. */
  chunks: PngChunk[];
  /** Декодированный чанк pnGm, если присутствует в файле. */
  pnGm: PnGmData | null;
  /** Смещение сразу после IEND. */
  iendEndOffset: number;
  /** Хвост после IEND. */
  tail: Uint8Array;
}

// --- Табличный CRC32 (ISO 3309 / PNG) ---

let crcTable: Uint32Array | null = null;

function getCrcTable(): Uint32Array {
  if (crcTable) return crcTable;
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  crcTable = table;
  return table;
}

/**
 * Вычисляет CRC32 (ISO 3309 / PNG). Поддерживает инкрементальный расчёт через `prevCrc`:
 * `crc32(part2, crc32(part1)) === crc32(concat(part1, part2))`.
 */
export function crc32(data: Uint8Array, prevCrc = 0): number {
  const table = getCrcTable();
  let c = (prevCrc ^ 0xffffffff) >>> 0;
  for (let i = 0; i < data.length; i++) {
    c = table[(c ^ data[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

// --- FNV-1a 32-bit ---

let textEncoder: TextEncoder | null = null;

/** Вычисляет 32-битный FNV-1a хеш строки (UTF-8) для поля `gameIdHash` чанка `pnGm`. */
export function fnv1a32(input: string): number {
  const bytes = (textEncoder ??= new TextEncoder()).encode(input);
  let hash = 0x811c9dc5;
  for (let i = 0; i < bytes.length; i++) {
    hash ^= bytes[i];
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

// --- Web Streams deflate / inflate ---

async function runTransform(
  data: Uint8Array,
  stream: CompressionStream | DecompressionStream,
): Promise<Uint8Array> {
  const writer = stream.writable.getWriter();
  const reader = stream.readable.getReader();
  const input: Uint8Array<ArrayBuffer> =
    data.buffer instanceof ArrayBuffer ? (data as Uint8Array<ArrayBuffer>) : new Uint8Array(data);

  const writeTask = (async () => {
    await writer.write(input);
    await writer.close();
  })();

  const readTask = (async () => {
    const parts: Uint8Array[] = [];
    let total = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      parts.push(value);
      total += value.byteLength;
    }
    const out = new Uint8Array(total);
    let offset = 0;
    for (const part of parts) {
      out.set(part, offset);
      offset += part.byteLength;
    }
    return out;
  })();

  const [, out] = await Promise.all([writeTask, readTask]);
  return out;
}

/** Сжимает данные в формат zlib (`deflate`) через встроенный `CompressionStream`. */
export function deflate(data: Uint8Array): Promise<Uint8Array> {
  return runTransform(data, new CompressionStream('deflate'));
}

/** Распаковывает zlib-поток (`deflate`) через встроенный `DecompressionStream`. */
export function inflate(data: Uint8Array): Promise<Uint8Array> {
  return runTransform(data, new DecompressionStream('deflate'));
}

/** Сжимает данные в сырой `deflate-raw` через встроенный `CompressionStream`. */
export function deflateRaw(data: Uint8Array): Promise<Uint8Array> {
  return runTransform(data, new CompressionStream('deflate-raw'));
}

/** Распаковывает сырой `deflate-raw` через встроенный `DecompressionStream`. */
export function inflateRaw(data: Uint8Array): Promise<Uint8Array> {
  return runTransform(data, new DecompressionStream('deflate-raw'));
}

// --- Утилиты работы с байтами и чанками ---

function readUint32BE(buf: Uint8Array, off: number): number {
  return ((buf[off] << 24) | (buf[off + 1] << 16) | (buf[off + 2] << 8) | buf[off + 3]) >>> 0;
}

function writeUint32BE(buf: Uint8Array, off: number, val: number): void {
  buf[off] = (val >>> 24) & 0xff;
  buf[off + 1] = (val >>> 16) & 0xff;
  buf[off + 2] = (val >>> 8) & 0xff;
  buf[off + 3] = val & 0xff;
}

function encodeChunkType(type: string): Uint8Array {
  if (type.length !== 4) {
    throw new Error(`Invalid PNG chunk type "${type}": expected 4 ASCII letters`);
  }
  const out = new Uint8Array(4);
  for (let i = 0; i < 4; i++) {
    const code = type.charCodeAt(i);
    const isLetter = (code >= 65 && code <= 90) || (code >= 97 && code <= 122);
    if (!isLetter) {
      throw new Error(`Invalid PNG chunk type "${type}": non-ASCII-letter byte`);
    }
    out[i] = code;
  }
  return out;
}

function decodeAscii4(buf: Uint8Array, off: number): string {
  return String.fromCharCode(buf[off], buf[off + 1], buf[off + 2], buf[off + 3]);
}

/** Проверяет наличие 8-байтной PNG-сигнатуры в начале буфера. */
export function hasPngSignature(bytes: Uint8Array): boolean {
  if (bytes.length < PNG_SIGNATURE.length) return false;
  for (let i = 0; i < PNG_SIGNATURE.length; i++) {
    if (bytes[i] !== PNG_SIGNATURE[i]) return false;
  }
  return true;
}

/** Собирает один PNG-чанк `[Length(4) | Type(4) | Data(N) | CRC32(4)]`. */
export function buildPngChunk(type: string, data: Uint8Array): Uint8Array {
  const typeBytes = encodeChunkType(type);
  const out = new Uint8Array(12 + data.length);
  writeUint32BE(out, 0, data.length);
  out.set(typeBytes, 4);
  out.set(data, 8);
  const crc = crc32(data, crc32(typeBytes));
  writeUint32BE(out, 8 + data.length, crc);
  return out;
}

/** Собирает PNG-файл из сигнатуры и последовательности чанков. */
export function assemblePng(chunks: readonly PngChunkInput[]): Uint8Array {
  const built = chunks.map((c) => buildPngChunk(c.type, c.data));
  let total = PNG_SIGNATURE.length;
  for (const b of built) total += b.length;

  const out = new Uint8Array(total);
  out.set(PNG_SIGNATURE, 0);
  let offset = PNG_SIGNATURE.length;
  for (const b of built) {
    out.set(b, offset);
    offset += b.length;
  }
  return out;
}

/**
 * Разбирает PNG-файл на чанки до `IEND` включительно, проверяя сигнатуру и CRC32.
 * При `verifyCrc: false` не бросает ошибку на битом CRC, а выставляет `crcValid: false`
 * (удобно для валидатора и X-Ray инспектора).
 */
export function parsePngChunks(bytes: Uint8Array, options?: { verifyCrc?: boolean }): ParsedPng {
  const verifyCrc = options?.verifyCrc ?? true;
  if (!hasPngSignature(bytes)) {
    throw new Error('Invalid PNG signature');
  }

  const chunks: PngChunk[] = [];
  let pos = PNG_SIGNATURE.length;
  let foundIend = false;

  while (pos < bytes.length) {
    if (pos + 12 > bytes.length) {
      throw new Error(`Truncated PNG chunk header at offset ${pos}`);
    }
    const length = readUint32BE(bytes, pos);
    if (length > bytes.length - pos - 12) {
      throw new Error(`Truncated PNG chunk data at offset ${pos} (declared ${length} bytes)`);
    }

    const typeBytes = bytes.subarray(pos + 4, pos + 8);
    const type = decodeAscii4(bytes, pos + 4);
    const data = bytes.subarray(pos + 8, pos + 8 + length);
    const crc = readUint32BE(bytes, pos + 8 + length);
    const expectedCrc = crc32(data, crc32(typeBytes));
    const crcValid = crc === expectedCrc;

    if (verifyCrc && !crcValid) {
      throw new Error(
        `CRC32 mismatch in chunk "${type}" at offset ${pos}: expected 0x${expectedCrc.toString(16).padStart(8, '0')}, got 0x${crc.toString(16).padStart(8, '0')}`,
      );
    }

    const totalLength = 12 + length;
    chunks.push({ type, data, offset: pos, totalLength, crc, expectedCrc, crcValid });
    pos += totalLength;

    if (type === 'IEND') {
      if (length !== 0) {
        throw new Error(`Invalid IEND chunk length: expected 0, got ${length}`);
      }
      foundIend = true;
      break;
    }
  }

  if (!foundIend) {
    throw new Error('Missing IEND chunk');
  }

  return {
    chunks,
    iendEndOffset: pos,
    tail: bytes.subarray(pos),
  };
}

// --- IHDR ---

/** Собирает 13-байтный payload чанка `IHDR` для 8-bit RGB (color type 2). */
export function buildIhdrData(width: number, height: number): Uint8Array {
  if (!Number.isInteger(width) || width <= 0 || width > 0x7fffffff) {
    throw new RangeError(`Invalid PNG width: ${width}`);
  }
  if (!Number.isInteger(height) || height <= 0 || height > 0x7fffffff) {
    throw new RangeError(`Invalid PNG height: ${height}`);
  }
  const ihdr = new Uint8Array(13);
  writeUint32BE(ihdr, 0, width);
  writeUint32BE(ihdr, 4, height);
  ihdr[8] = 8; // bit depth = 8
  ihdr[9] = PNG_COLOR_TYPE_RGB; // color type = 2 (RGB, без альфы)
  ihdr[10] = 0; // compression = deflate
  ihdr[11] = 0; // filter method = 0
  ihdr[12] = 0; // interlace = none
  return ihdr;
}

/** Разбирает 13-байтный payload чанка `IHDR`. */
export function parseIhdr(data: Uint8Array): IhdrData {
  if (data.length !== 13) {
    throw new Error(`Invalid IHDR length: expected 13, got ${data.length}`);
  }
  const width = readUint32BE(data, 0);
  const height = readUint32BE(data, 4);
  if (width === 0 || height === 0) {
    throw new Error(`Invalid IHDR dimensions: ${width}x${height}`);
  }
  return {
    width,
    height,
    bitDepth: data[8],
    colorType: data[9],
    compressionMethod: data[10],
    filterMethod: data[11],
    interlaceMethod: data[12],
  };
}

// --- Фильтры строк PNG (0..4) ---

const RGB_BPP = 3;

function paethPredictor(a: number, b: number, c: number): number {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
}

function applyRowFilter(
  filterType: number,
  rgb: Uint8Array,
  rowOff: number,
  prevOff: number,
  stride: number,
  dest: Uint8Array,
  destOff: number,
): number {
  let score = 0;
  for (let x = 0; x < stride; x++) {
    const raw = rgb[rowOff + x];
    const a = x >= RGB_BPP ? rgb[rowOff + x - RGB_BPP] : 0;
    const b = prevOff >= 0 ? rgb[prevOff + x] : 0;
    let pred = 0;
    if (filterType === 1) {
      pred = a;
    } else if (filterType === 2) {
      pred = b;
    } else if (filterType === 3) {
      pred = (a + b) >>> 1;
    } else if (filterType === 4) {
      const c = prevOff >= 0 && x >= RGB_BPP ? rgb[prevOff + x - RGB_BPP] : 0;
      pred = paethPredictor(a, b, c);
    }
    const v = (raw - pred) & 0xff;
    dest[destOff + x] = v;
    score += v < 128 ? v : 256 - v;
  }
  return score;
}

const FIXED_FILTER_CODE: Record<Exclude<PngFilterMode, 'adaptive'>, number> = {
  none: 0,
  sub: 1,
  up: 2,
  average: 3,
  paeth: 4,
};

/** Преобразует RGB-пиксели в сырые PNG scanlines (байт фильтра + строка). */
export function filterScanlines(
  rgb: Uint8Array,
  width: number,
  height: number,
  mode: PngFilterMode = 'adaptive',
): Uint8Array {
  const stride = width * RGB_BPP;
  if (rgb.length !== stride * height) {
    throw new RangeError(
      `RGB buffer length mismatch: expected ${stride * height}, got ${rgb.length}`,
    );
  }
  const out = new Uint8Array(height * (1 + stride));

  if (mode !== 'adaptive') {
    const code = FIXED_FILTER_CODE[mode];
    for (let y = 0; y < height; y++) {
      const outOff = y * (1 + stride);
      out[outOff] = code;
      applyRowFilter(code, rgb, y * stride, y > 0 ? (y - 1) * stride : -1, stride, out, outOff + 1);
    }
    return out;
  }

  // Адаптивный выбор лучшего фильтра (0..4) по минимуму суммы модулей байтов строки
  const candidate = new Uint8Array(stride);
  const bestRow = new Uint8Array(stride);
  for (let y = 0; y < height; y++) {
    const rowOff = y * stride;
    const prevOff = y > 0 ? rowOff - stride : -1;
    let bestType = 0;
    let bestScore = Number.POSITIVE_INFINITY;

    for (let t = 0; t <= 4; t++) {
      const score = applyRowFilter(t, rgb, rowOff, prevOff, stride, candidate, 0);
      if (score < bestScore) {
        bestScore = score;
        bestType = t;
        bestRow.set(candidate);
      }
    }

    const outOff = y * (1 + stride);
    out[outOff] = bestType;
    out.set(bestRow, outOff + 1);
  }
  return out;
}

/** Восстанавливает 8-bit RGB пиксели из распакованного потока PNG scanlines (фильтры 0..4). */
export function unfilterScanlines(raw: Uint8Array, width: number, height: number): Uint8Array {
  const stride = width * RGB_BPP;
  const expected = height * (1 + stride);
  if (raw.length !== expected) {
    throw new Error(
      `IDAT payload size mismatch with IHDR (${width}x${height} RGB): expected ${expected} bytes, got ${raw.length}`,
    );
  }

  const rgb = new Uint8Array(height * stride);
  for (let y = 0; y < height; y++) {
    const inOff = y * (1 + stride);
    const filterType = raw[inOff];
    const rowOff = y * stride;
    const prevOff = y > 0 ? rowOff - stride : -1;

    if (filterType === 0) {
      rgb.set(raw.subarray(inOff + 1, inOff + 1 + stride), rowOff);
    } else if (filterType === 1) {
      for (let x = 0; x < stride; x++) {
        const a = x >= RGB_BPP ? rgb[rowOff + x - RGB_BPP] : 0;
        rgb[rowOff + x] = (raw[inOff + 1 + x] + a) & 0xff;
      }
    } else if (filterType === 2) {
      for (let x = 0; x < stride; x++) {
        const b = prevOff >= 0 ? rgb[prevOff + x] : 0;
        rgb[rowOff + x] = (raw[inOff + 1 + x] + b) & 0xff;
      }
    } else if (filterType === 3) {
      for (let x = 0; x < stride; x++) {
        const a = x >= RGB_BPP ? rgb[rowOff + x - RGB_BPP] : 0;
        const b = prevOff >= 0 ? rgb[prevOff + x] : 0;
        rgb[rowOff + x] = (raw[inOff + 1 + x] + ((a + b) >>> 1)) & 0xff;
      }
    } else if (filterType === 4) {
      for (let x = 0; x < stride; x++) {
        const a = x >= RGB_BPP ? rgb[rowOff + x - RGB_BPP] : 0;
        const b = prevOff >= 0 ? rgb[prevOff + x] : 0;
        const c = prevOff >= 0 && x >= RGB_BPP ? rgb[prevOff + x - RGB_BPP] : 0;
        rgb[rowOff + x] = (raw[inOff + 1 + x] + paethPredictor(a, b, c)) & 0xff;
      }
    } else {
      throw new Error(`Unsupported PNG scanline filter type ${filterType} on row ${y}`);
    }
  }
  return rgb;
}

/**
 * Конвертирует RGBA-буфер канваса в плотный RGB (без альфы).
 * Для WebGL `gl.readPixels` (снизу вверх) передайте `flipY = true`.
 */
export function rgbaToRgb(
  rgba: Uint8Array,
  width: number,
  height: number,
  flipY = false,
): Uint8Array {
  const expected = width * height * 4;
  if (rgba.length !== expected) {
    throw new RangeError(`RGBA buffer length mismatch: expected ${expected}, got ${rgba.length}`);
  }
  const rgb = new Uint8Array(width * height * 3);
  for (let y = 0; y < height; y++) {
    const srcY = flipY ? height - 1 - y : y;
    const srcRow = srcY * width * 4;
    const dstRow = y * width * 3;
    for (let x = 0; x < width; x++) {
      const s = srcRow + x * 4;
      const d = dstRow + x * 3;
      rgb[d] = rgba[s];
      rgb[d + 1] = rgba[s + 1];
      rgb[d + 2] = rgba[s + 2];
    }
  }
  return rgb;
}

// --- Кастомный чанк pnGm (docs/SPEC.md §3.2) ---

/**
 * Кодирует payload чанка `pnGm`:
 * `magic ("PG01", 4B) | gameIdHash (uint32 BE, 4B) | flags (1B) | stateLength (uint32 BE, 4B) | stateBytes`.
 */
export async function encodePnGmPayload(options: PnGmEncodeOptions): Promise<Uint8Array> {
  const compress = options.compress ?? true;
  const gameIdHash =
    typeof options.gameId === 'string' ? fnv1a32(options.gameId) : options.gameId >>> 0;
  const extra = (options.extraFlags ?? 0) & ~PNGM_FLAG_DEFLATE_RAW & 0xff;
  const flags = compress ? extra | PNGM_FLAG_DEFLATE_RAW : extra;
  const stateBytes = compress ? await deflateRaw(options.state) : options.state;

  const payload = new Uint8Array(13 + stateBytes.length);
  payload[0] = 0x50; // 'P'
  payload[1] = 0x47; // 'G'
  payload[2] = 0x30; // '0'
  payload[3] = 0x31; // '1'
  writeUint32BE(payload, 4, gameIdHash);
  payload[8] = flags;
  writeUint32BE(payload, 9, stateBytes.length);
  payload.set(stateBytes, 13);
  return payload;
}

/** Декодирует payload чанка `pnGm`, проверяя magic `"PG01"` и длину `stateLength`. */
export async function decodePnGmPayload(payload: Uint8Array): Promise<PnGmData> {
  if (payload.length < 13) {
    throw new Error(`Invalid pnGm payload: expected at least 13 bytes, got ${payload.length}`);
  }
  const magic = decodeAscii4(payload, 0);
  if (magic !== PNGM_MAGIC) {
    throw new Error(`Invalid pnGm magic: expected "${PNGM_MAGIC}", got "${magic}"`);
  }
  const gameIdHash = readUint32BE(payload, 4);
  const flags = payload[8];
  const storedLength = readUint32BE(payload, 9);
  if (payload.length !== 13 + storedLength) {
    throw new Error(
      `Invalid pnGm stateLength: header declares ${storedLength} bytes, payload has ${payload.length - 13}`,
    );
  }

  const rawStateBytes = payload.slice(13, 13 + storedLength);
  const compressed = (flags & PNGM_FLAG_DEFLATE_RAW) !== 0;
  const state = compressed ? await inflateRaw(rawStateBytes) : rawStateBytes;

  return {
    magic,
    gameIdHash,
    flags,
    compressed,
    storedLength,
    state,
    rawStateBytes,
  };
}

// --- Высокоуровневое кодирование / декодирование PNG ---

/** Кодирует 8-bit RGB изображение (+ опциональные чанки, например `pnGm`) в валидный PNG. */
export async function encodePng(options: EncodePngOptions): Promise<Uint8Array> {
  const ihdr = buildIhdrData(options.width, options.height);
  const scanlines = filterScanlines(options.rgb, options.width, options.height, options.filter);
  const idat = await deflate(scanlines);

  const chunks: PngChunkInput[] = [
    { type: 'IHDR', data: ihdr },
    { type: 'IDAT', data: idat },
    ...(options.extraChunks ?? []),
    { type: 'IEND', data: new Uint8Array(0) },
  ];
  return assemblePng(chunks);
}

/**
 * Декодирует 8-bit RGB PNG (color type 2) с полной проверкой сигнатуры, CRC32,
 * соответствия IHDR ↔ IDAT и декодированием чанка `pnGm` (если он есть).
 */
export async function decodePng(bytes: Uint8Array): Promise<DecodedPng> {
  const parsed = parsePngChunks(bytes, { verifyCrc: true });
  if (parsed.chunks.length === 0 || parsed.chunks[0].type !== 'IHDR') {
    throw new Error('First PNG chunk must be IHDR');
  }

  const ihdr = parseIhdr(parsed.chunks[0].data);
  if (ihdr.bitDepth !== 8 || ihdr.colorType !== PNG_COLOR_TYPE_RGB) {
    throw new Error(
      `Unsupported PNG format: expected 8-bit RGB (colorType=2), got bitDepth=${ihdr.bitDepth}, colorType=${ihdr.colorType}`,
    );
  }
  if (ihdr.compressionMethod !== 0 || ihdr.filterMethod !== 0 || ihdr.interlaceMethod !== 0) {
    throw new Error(
      `Unsupported PNG parameters: compression=${ihdr.compressionMethod}, filter=${ihdr.filterMethod}, interlace=${ihdr.interlaceMethod}`,
    );
  }

  // Сбор всех IDAT-чанков (по спецификации PNG они обязаны идти подряд)
  const idatParts: Uint8Array[] = [];
  let totalIdat = 0;
  let idatStarted = false;
  let idatEnded = false;
  let pnGmChunk: PngChunk | null = null;

  for (let i = 1; i < parsed.chunks.length; i++) {
    const chunk = parsed.chunks[i];
    if (chunk.type === 'IDAT') {
      if (idatEnded) {
        throw new Error('Non-consecutive IDAT chunks');
      }
      idatStarted = true;
      idatParts.push(chunk.data);
      totalIdat += chunk.data.length;
    } else {
      if (idatStarted) idatEnded = true;
      if (chunk.type === PNGM_CHUNK_TYPE) {
        if (pnGmChunk !== null) {
          throw new Error('Duplicate pnGm chunk');
        }
        pnGmChunk = chunk;
      }
    }
  }

  if (idatParts.length === 0) {
    throw new Error('Missing IDAT chunk');
  }

  let idatData: Uint8Array;
  if (idatParts.length === 1) {
    idatData = idatParts[0];
  } else {
    idatData = new Uint8Array(totalIdat);
    let offset = 0;
    for (const part of idatParts) {
      idatData.set(part, offset);
      offset += part.length;
    }
  }

  const rawScanlines = await inflate(idatData);
  const rgb = unfilterScanlines(rawScanlines, ihdr.width, ihdr.height);
  const pnGm = pnGmChunk ? await decodePnGmPayload(pnGmChunk.data) : null;

  return {
    ...ihdr,
    rgb,
    chunks: parsed.chunks,
    pnGm,
    iendEndOffset: parsed.iendEndOffset,
    tail: parsed.tail,
  };
}
