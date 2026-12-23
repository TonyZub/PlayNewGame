/**
 * Сборка и разбор PNG/HTML-полиглота, HTML Reset Guard и DOMParser-санитайзер IDAT.
 * Источник требований: docs/SPEC.md §3.1, §3.3, §3.4.
 */

import {
  PNGM_CHUNK_TYPE,
  PNG_SIGNATURE,
  assemblePng,
  buildIhdrData,
  decodePnGmPayload,
  deflate,
  encodePnGmPayload,
  filterScanlines,
  parseIhdr,
  parsePngChunks,
  type IhdrData,
  type PnGmData,
  type PngChunk,
  type PngChunkInput,
  type PngFilterMode,
} from './png-codec';

export const PNG_STATE_ELEMENT_ID = 'png-state';
export const PNG_ENGINE_ELEMENT_ID = 'png-engine';
export const MAX_SANITIZE_ATTEMPTS = 32;

// Строим закрывающий тег динамически, чтобы при бандлинге самого polyglot.ts
// внутрь <script id="png-engine"> минификатор не сгенерировал литерал закрытия скрипта.
const closeTag = (name: string): string => ['</', name, '>'].join('');
const openTag = (body: string): string => ['<', body, '>'].join('');

const SCRIPT_CLOSE = closeTag('script');
const SCRIPT_CLOSE_RE = new RegExp('<(/script)', 'gi');
const FORBIDDEN_ANCESTORS =
  'noscript,iframe,noembed,noframes,template,svg,math,frameset,plaintext,title,textarea,style,xmp';
const EXTERNAL_FETCH_SELECTOR =
  'img[src],iframe[src],link[href],base[href],meta[http-equiv],audio[src],video[src],source[src],embed[src],object[data]';

/** Канонический HTML Reset Guard после IEND (docs/SPEC.md §3.4). */
export const HTML_RESET_GUARD = '-->"\'>' + SCRIPT_CLOSE + '</style></textarea></title></xmp>';

const TAIL_HEAD =
  HTML_RESET_GUARD +
  '<meta charset="utf-8"><style>html,body{margin:0;height:100%;overflow:hidden;background:#000}</style>';
const STATE_OPEN = openTag(`script id="${PNG_STATE_ELEMENT_ID}" type="text/plain"`);
const ENGINE_OPEN = openTag(`script id="${PNG_ENGINE_ELEMENT_ID}"`);

let utf8Encoder: TextEncoder | null = null;
let utf8Decoder: TextDecoder | null = null;
let latin1Decoder: TextDecoder | null = null;

const encodeUtf8 = (s: string): Uint8Array => (utf8Encoder ??= new TextEncoder()).encode(s);
const decodeUtf8 = (b: Uint8Array): string => (utf8Decoder ??= new TextDecoder('utf-8')).decode(b);
const decodeLatin1 = (b: Uint8Array): string =>
  (latin1Decoder ??= new TextDecoder('iso-8859-1')).decode(b);

/** Минимальный интерфейс DOM-документа для работы и с браузерным DOMParser, и с jsdom. */
export interface HtmlElementLike {
  readonly tagName: string;
  readonly textContent: string | null;
  closest(selector: string): HtmlElementLike | null;
}

export interface HtmlDocumentLike {
  getElementById(id: string): HtmlElementLike | null;
  querySelectorAll(selector: string): ArrayLike<HtmlElementLike>;
}

export type HtmlParser = (html: string) => HtmlDocumentLike;

export interface PolyglotTail {
  tailText: string;
  tailBytes: Uint8Array;
  stateBase64: string;
  engineJs: string;
}

export interface PolyglotVerifyResult {
  ok: boolean;
  reason?: string;
}

export interface BuildPolyglotOptions {
  width: number;
  height: number;
  /** 8-bit RGB пиксели (width * height * 3). Не мутируется. */
  rgb: Uint8Array;
  /** Строковый ID игры или uint32 FNV-1a хеш. */
  gameId: string | number;
  /** Несжатые байты состояния игры (выход game.serializeState()). */
  state: Uint8Array;
  /** Минифицированный JS-код движка и игры для #png-engine. */
  engineJs: string;
  /** Сжимать ли состояние через deflate-raw (по умолчанию true). */
  compressState?: boolean;
  /** Дополнительные биты флагов pnGm (биты 1..7, например PNGM_FLAG_QUICKSAVE). */
  extraFlags?: number;
  /** Стратегия фильтрации PNG-строк (по умолчанию 'adaptive'). */
  filter?: PngFilterMode;
  /** Максимум итераций флипа LSB синего канала (по умолчанию 32). */
  maxAttempts?: number;
  /** Дополнительные чанки между pnGm и IEND. */
  extraChunks?: readonly PngChunkInput[];
  /** Кастомный HTML-парсер (по умолчанию встроенный DOMParser). */
  parseHtml?: HtmlParser;
  /** Опциональный перехват сжатия IDAT (для тестов синтетического IDAT). */
  encodeIdat?: (scanlines: Uint8Array, attempt: number) => Promise<Uint8Array>;
}

export interface BuiltPolyglot {
  /** Итоговый бинарный буфер PNG + HTML-полиглота. */
  bytes: Uint8Array;
  /** Число потребовавшихся итераций флипа пикселей (0 = прошло с первой сборки). */
  attempts: number;
  /** Длина PNG-части до конца IEND. */
  pngBytesLength: number;
  /** Длина HTML-хвоста после IEND. */
  tailBytesLength: number;
  /** Base64-зеркало чанка pnGm в #png-state. */
  stateBase64: string;
  /** Итоговый JS-текст внутри #png-engine. */
  engineJs: string;
  /** Сырой payload чанка pnGm. */
  pnGmPayload: Uint8Array;
}

export interface PolyglotSections {
  totalBytes: number;
  signatureBytes: number;
  ihdrBytes: number;
  idatBytes: number;
  pnGmBytes: number;
  iendBytes: number;
  otherChunkBytes: number;
  tailBytes: number;
  stateMirrorBytes: number;
  engineBytes: number;
}

export interface ParsedPolyglot {
  chunks: PngChunk[];
  ihdr: IhdrData | null;
  iendEndOffset: number;
  tail: Uint8Array;
  tailText: string;
  hasResetGuard: boolean;
  pnGm: PnGmData | null;
  stateBase64: string | null;
  mirrorState: PnGmData | null;
  mirrorMatchesPnGm: boolean;
  engineJs: string | null;
  htmlValid: boolean | null;
  htmlError?: string;
  sections: PolyglotSections;
}

// --- Base64 (безопасный к большим буферам, без переполнения стека) ---

export function bytesToBase64(bytes: Uint8Array): string {
  if (bytes.length === 0) return '';
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const end = Math.min(i + chunkSize, bytes.length);
    let part = '';
    for (let j = i; j < end; j++) {
      part += String.fromCharCode(bytes[j]);
    }
    binary += part;
  }
  return btoa(binary);
}

export function base64ToBytes(base64: string): Uint8Array {
  const cleaned = base64.trim();
  if (cleaned.length === 0) return new Uint8Array(0);
  const binary = atob(cleaned);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

// --- Хвост полиглота и проверка HTML5-парсером ---

/**
 * Экранирует последовательность закрытия script-тега внутри JS-кода (идемпотентно),
 * чтобы встроенный код никогда не разорвал тег `#png-engine`.
 */
export function escapeInlineScript(js: string): string {
  return js.replace(/\r\n?/g, '\n').replace(SCRIPT_CLOSE_RE, '<\\$1');
}

/** Собирает HTML-хвост после IEND по шаблону docs/SPEC.md §3.4. */
export function buildPolyglotTail(stateBase64: string, engineJs: string): PolyglotTail {
  const safeEngineJs = escapeInlineScript(engineJs);
  const tailText =
    TAIL_HEAD + STATE_OPEN + stateBase64 + SCRIPT_CLOSE + ENGINE_OPEN + safeEngineJs + SCRIPT_CLOSE;
  return {
    tailText,
    tailBytes: encodeUtf8(tailText),
    stateBase64,
    engineJs: safeEngineJs,
  };
}

function getDefaultHtmlParser(): HtmlParser {
  if (typeof DOMParser === 'undefined') {
    throw new Error(
      'DOMParser is not available in this environment; pass `parseHtml` or run in a DOM environment',
    );
  }
  return (html: string) => new DOMParser().parseFromString(html, 'text/html');
}

/**
 * Проверяет буфер `PNG + HTML_TAIL` через HTML5-парсер (`iso-8859-1` → `DOMParser`):
 * 1) `#png-state` и `#png-engine` существуют, являются `<script>` и побайтово совпадают с исходными;
 * 2) нет лишних случайных `<script>` из байт PNG (которые вызвали бы SyntaxError);
 * 3) скрипты не попали внутрь неисполняемых контейнеров (`noscript`, `svg`, `template`, `iframe` и др.);
 * 4) байты PNG не породили тегов с внешними загрузками (`img[src]`, `link[href]` и т. д.).
 */
export function verifyPolyglotHtml(
  buffer: Uint8Array,
  expectedStateBase64: string,
  expectedEngineJs: string,
  options?: { parseHtml?: HtmlParser },
): PolyglotVerifyResult {
  const parse = options?.parseHtml ?? getDefaultHtmlParser();
  const doc = parse(decodeLatin1(buffer));

  const stateEl = doc.getElementById(PNG_STATE_ELEMENT_ID);
  if (!stateEl || stateEl.tagName.toUpperCase() !== 'SCRIPT') {
    return { ok: false, reason: 'Missing <script id="png-state">' };
  }

  const engineEl = doc.getElementById(PNG_ENGINE_ELEMENT_ID);
  if (!engineEl || engineEl.tagName.toUpperCase() !== 'SCRIPT') {
    return { ok: false, reason: 'Missing <script id="png-engine">' };
  }

  if (stateEl.textContent !== expectedStateBase64) {
    return { ok: false, reason: '#png-state textContent mismatch' };
  }

  // Поскольку буфер декодирован как iso-8859-1, сравниваем с байтовым (latin1) представлением UTF-8 кода
  if (engineEl.textContent !== decodeLatin1(encodeUtf8(expectedEngineJs))) {
    return { ok: false, reason: '#png-engine textContent mismatch' };
  }

  const scripts = doc.querySelectorAll('script');
  if (scripts.length !== 2) {
    return { ok: false, reason: `Unexpected stray <script> elements (found ${scripts.length})` };
  }

  if (stateEl.closest(FORBIDDEN_ANCESTORS) || engineEl.closest(FORBIDDEN_ANCESTORS)) {
    return { ok: false, reason: 'Cartridge scripts trapped inside non-executable container' };
  }

  if (doc.querySelectorAll(EXTERNAL_FETCH_SELECTOR).length > 0) {
    return { ok: false, reason: 'PNG bytes formed an element with external resource attribute' };
  }

  return { ok: true };
}

// --- Сборка и санитайзинг IDAT (docs/SPEC.md §3.4) ---

/**
 * Собирает PNG/HTML-полиглот с чанком `pnGm`, Base64-зеркалом и `DOMParser`-санитайзером `IDAT`.
 * При нарушении HTML5-парсинга инвертирует 1 младший бит синего канала в `(x, 0)` и пережимает `IDAT`
 * (до `maxAttempts = 32` попыток).
 */
export async function buildPolyglotCartridge(
  options: BuildPolyglotOptions,
): Promise<BuiltPolyglot> {
  const { width, height, rgb, gameId, state } = options;
  const filter: PngFilterMode = options.filter ?? 'adaptive';
  const maxAttempts = options.maxAttempts ?? MAX_SANITIZE_ATTEMPTS;
  const compressIdat = options.encodeIdat ?? ((scanlines: Uint8Array) => deflate(scanlines));

  const ihdr = buildIhdrData(width, height);
  const pnGmPayload = await encodePnGmPayload({
    gameId,
    state,
    compress: options.compressState ?? true,
    extraFlags: options.extraFlags,
  });
  const stateBase64 = bytesToBase64(pnGmPayload);
  const tail = buildPolyglotTail(stateBase64, options.engineJs);

  const pnGmChunk: PngChunkInput = { type: PNGM_CHUNK_TYPE, data: pnGmPayload };
  const iendChunk: PngChunkInput = { type: 'IEND', data: new Uint8Array(0) };
  const extraChunks = options.extraChunks ?? [];

  // Фильтруем scanlines один раз; на повторах при y=0 перефильтровываем только строки 0..1.
  const stride = width * 3;
  let workingRgb: Uint8Array | null = null;
  let scanlines = filterScanlines(rgb, width, height, filter);
  let lastReason = 'Unknown verification error';

  for (let attempt = 0; attempt <= maxAttempts; attempt++) {
    if (attempt > 0) {
      workingRgb ??= rgb.slice();
      const idx = attempt - 1;
      const x = idx % width;
      const y = Math.floor(idx / width) % height;
      // Инвертируем 1 младший бит синего канала (B) в пикселе (x, y)
      workingRgb[(y * width + x) * 3 + 2] ^= 1;

      if (y === 0) {
        const rowsToRefilter = Math.min(2, height);
        const partial = filterScanlines(
          workingRgb.subarray(0, rowsToRefilter * stride),
          width,
          rowsToRefilter,
          filter,
        );
        scanlines.set(partial, 0);
      } else {
        scanlines = filterScanlines(workingRgb, width, height, filter);
      }
    }

    const idat = await compressIdat(scanlines, attempt);
    const pngBytes = assemblePng([
      { type: 'IHDR', data: ihdr },
      { type: 'IDAT', data: idat },
      pnGmChunk,
      ...extraChunks,
      iendChunk,
    ]);

    const cartridge = new Uint8Array(pngBytes.length + tail.tailBytes.length);
    cartridge.set(pngBytes, 0);
    cartridge.set(tail.tailBytes, pngBytes.length);

    const check = verifyPolyglotHtml(cartridge, tail.stateBase64, tail.engineJs, {
      parseHtml: options.parseHtml,
    });
    if (check.ok) {
      return {
        bytes: cartridge,
        attempts: attempt,
        pngBytesLength: pngBytes.length,
        tailBytesLength: tail.tailBytes.length,
        stateBase64: tail.stateBase64,
        engineJs: tail.engineJs,
        pnGmPayload,
      };
    }
    lastReason = check.reason ?? lastReason;
  }

  throw new Error(`IDAT sanitizer failed after ${maxAttempts} attempts: ${lastReason}`);
}

// --- Парсер полиглота (для валидатора и X-Ray инспектора) ---

function extractBetween(text: string, startMarker: string, endMarker: string): string | null {
  const start = text.indexOf(startMarker);
  if (start === -1) return null;
  const contentStart = start + startMarker.length;
  const end = text.indexOf(endMarker, contentStart);
  if (end === -1) return null;
  return text.slice(contentStart, end);
}

function bytesEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

/**
 * Разбирает готовый PNG/HTML-полиглот на чанки, секции бюджета, канонический `pnGm`,
 * Base64-зеркало и код движка. При наличии `DOMParser` или `parseHtml` также проверяет HTML5-валидность.
 */
export async function parsePolyglot(
  bytes: Uint8Array,
  options?: { verifyCrc?: boolean; parseHtml?: HtmlParser },
): Promise<ParsedPolyglot> {
  const parsed = parsePngChunks(bytes, { verifyCrc: options?.verifyCrc ?? true });

  let ihdr: IhdrData | null = null;
  let ihdrBytes = 0;
  let idatBytes = 0;
  let pnGmBytes = 0;
  let iendBytes = 0;
  let otherChunkBytes = 0;
  let pnGmChunk: PngChunk | null = null;

  for (const chunk of parsed.chunks) {
    if (chunk.type === 'IHDR') {
      ihdrBytes += chunk.totalLength;
      if (chunk.data.length === 13) ihdr = parseIhdr(chunk.data);
    } else if (chunk.type === 'IDAT') {
      idatBytes += chunk.totalLength;
    } else if (chunk.type === PNGM_CHUNK_TYPE) {
      pnGmBytes += chunk.totalLength;
      pnGmChunk = chunk;
    } else if (chunk.type === 'IEND') {
      iendBytes += chunk.totalLength;
    } else {
      otherChunkBytes += chunk.totalLength;
    }
  }

  const pnGm = pnGmChunk ? await decodePnGmPayload(pnGmChunk.data) : null;
  const tailText = decodeUtf8(parsed.tail);
  const hasResetGuard = tailText.startsWith(HTML_RESET_GUARD);

  const stateBase64 = extractBetween(tailText, STATE_OPEN, SCRIPT_CLOSE);
  const engineJs = extractBetween(tailText, ENGINE_OPEN, SCRIPT_CLOSE);

  let mirrorState: PnGmData | null = null;
  let mirrorMatchesPnGm = false;
  if (stateBase64 !== null && stateBase64.trim().length > 0) {
    const mirrorBytes = base64ToBytes(stateBase64);
    mirrorState = await decodePnGmPayload(mirrorBytes);
    if (pnGmChunk) {
      mirrorMatchesPnGm = bytesEqual(mirrorBytes, pnGmChunk.data);
    }
  }

  let htmlValid: boolean | null = null;
  let htmlError: string | undefined;
  const canParseHtml = Boolean(options?.parseHtml) || typeof DOMParser !== 'undefined';
  if (canParseHtml && stateBase64 !== null && engineJs !== null) {
    const res = verifyPolyglotHtml(bytes, stateBase64, engineJs, { parseHtml: options?.parseHtml });
    htmlValid = res.ok;
    if (!res.ok) htmlError = res.reason;
  }

  const sections: PolyglotSections = {
    totalBytes: bytes.length,
    signatureBytes: PNG_SIGNATURE.length,
    ihdrBytes,
    idatBytes,
    pnGmBytes,
    iendBytes,
    otherChunkBytes,
    tailBytes: parsed.tail.length,
    stateMirrorBytes: stateBase64 ? encodeUtf8(stateBase64).length : 0,
    engineBytes: engineJs ? encodeUtf8(engineJs).length : 0,
  };

  return {
    chunks: parsed.chunks,
    ihdr,
    iendEndOffset: parsed.iendEndOffset,
    tail: parsed.tail,
    tailText,
    hasResetGuard,
    pnGm,
    stateBase64,
    mirrorState,
    mirrorMatchesPnGm,
    engineJs,
    htmlValid,
    htmlError,
    sections,
  };
}
