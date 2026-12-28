/**
 * Разбор PNG/HTML-картриджей через @playnewgame/cartridge-core и безопасный запуск
 * извлечённого полиглота внутри изолированного sandbox iframe.
 * Источник требований: docs/SPEC.md §3, §6.4.
 */

import {
  PNG_ENGINE_ELEMENT_ID,
  PNG_STATE_ELEMENT_ID,
  escapeInlineScript,
  hasPngSignature,
  parsePolyglot,
  type HtmlParser,
  type ParsedPolyglot,
} from '@playnewgame/cartridge-core';

export const MAX_CARTRIDGE_BYTES = 550 * 1024;
export const SANDBOX_ATTRIBUTES = 'allow-scripts allow-downloads';

const closeTag = (name: string): string => ['</', name, '>'].join('');
const openTag = (body: string): string => ['<', body, '>'].join('');
const SCRIPT_CLOSE = closeTag('script');

export interface LoadedCartridge {
  readonly fileName: string;
  readonly bytes: Uint8Array;
  readonly parsed: ParsedPolyglot;
  readonly allCrcsValid: boolean;
  readonly withinBudget: boolean;
  readonly polyglotCompatible: boolean;
  readonly issues: readonly string[];
}

export interface InspectCartridgeOptions {
  fileName?: string;
  parseHtml?: HtmlParser;
}

/**
 * Анализирует сырые байты PNG-файла без привязки к исходникам конкретной игры.
 * Использует `verifyCrc: false`, чтобы собрать полную таблицу чанков для X-Ray
 * даже при повреждённой контрольной сумме.
 */
export async function inspectCartridgeBytes(
  bytes: Uint8Array,
  options?: InspectCartridgeOptions,
): Promise<LoadedCartridge> {
  const fileName = options?.fileName ?? 'cartridge.png';
  if (!hasPngSignature(bytes)) {
    throw new Error(`Файл "${fileName}" не является валидным PNG (отсутствует сигнатура PNG).`);
  }

  const parsed = await parsePolyglot(bytes, {
    verifyCrc: false,
    parseHtml: options?.parseHtml,
  });

  const issues: string[] = [];
  const allCrcsValid = parsed.chunks.length > 0 && parsed.chunks.every((chunk) => chunk.crcValid);
  const withinBudget = bytes.length > 0 && bytes.length <= MAX_CARTRIDGE_BYTES;

  if (!allCrcsValid) {
    const bad = parsed.chunks
      .filter((c) => !c.crcValid)
      .map((c) => `${c.type}@${c.offset}`)
      .join(', ');
    issues.push(`Ошибка CRC32 в чанках: ${bad}`);
  }
  if (!withinBudget) {
    issues.push(`Размер ${(bytes.length / 1024).toFixed(1)} КБ превышает лимит 550 КБ`);
  }
  if (!parsed.ihdr) {
    issues.push('Отсутствует или повреждён заголовок IHDR');
  }
  if (!parsed.pnGm) {
    issues.push('Отсутствует чанк состояния pnGm');
  }
  if (!parsed.hasResetGuard) {
    issues.push('После IEND отсутствует HTML Reset Guard');
  }
  if (!parsed.stateBase64 || !parsed.mirrorMatchesPnGm) {
    issues.push('Зеркало #png-state отсутствует или не совпадает с чанком pnGm');
  }
  if (!parsed.engineJs || parsed.engineJs.trim().length === 0) {
    issues.push('Отсутствует встроенный движок #png-engine');
  }
  if (parsed.htmlValid === false) {
    issues.push(`HTML5 DOMParser: ${parsed.htmlError ?? 'полиглотная проверка не пройдена'}`);
  }

  const polyglotCompatible = issues.length === 0;

  return {
    fileName,
    bytes,
    parsed,
    allCrcsValid,
    withinBudget,
    polyglotCompatible,
    issues,
  };
}

/**
 * Формирует автономный HTML-документ извлечённого полиглота для безопасного запуска
 * в изолированном `<iframe sandbox="allow-scripts allow-downloads">`.
 */
export function buildSandboxSrcdoc(parsed: ParsedPolyglot): string {
  if (!parsed.engineJs || parsed.engineJs.trim().length === 0) {
    throw new Error('Картридж не содержит исполняемого кода движка (#png-engine).');
  }

  const stateBase64 = parsed.stateBase64 ?? '';
  const safeEngine = escapeInlineScript(parsed.engineJs);

  return [
    '<!doctype html>',
    '<html><head><meta charset="utf-8">',
    '<style>html,body{margin:0;width:100%;height:100%;overflow:hidden;background:#000}</style>',
    openTag(`script id="${PNG_STATE_ELEMENT_ID}" type="text/plain"`),
    stateBase64,
    SCRIPT_CLOSE,
    '</head><body>',
    openTag(`script id="${PNG_ENGINE_ELEMENT_ID}"`),
    safeEngine,
    SCRIPT_CLOSE,
    '</body></html>',
  ].join('');
}

/**
 * Инициирует скачивание байт картриджа как `.png` (для локальной офлайн-проверки).
 */
export function triggerCartridgeDownload(bytes: Uint8Array, fileName: string): void {
  const safeName = fileName.toLowerCase().endsWith('.png') ? fileName : `${fileName}.png`;
  const payload =
    bytes.buffer instanceof ArrayBuffer
      ? (bytes as Uint8Array<ArrayBuffer>)
      : new Uint8Array(bytes);
  const blob = new Blob([payload], { type: 'image/png' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = safeName;
  anchor.style.display = 'none';
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * Управляет жизненным циклом изолированного sandbox `iframe`, исполняющего картридж.
 */
export class SandboxHost {
  private readonly container: HTMLElement;
  private iframe: HTMLIFrameElement | null = null;

  constructor(container: HTMLElement) {
    this.container = container;
  }

  mount(cartridge: LoadedCartridge, onLoaded?: () => void): HTMLIFrameElement {
    this.unmount();

    const iframe = document.createElement('iframe');
    iframe.className = 'sandbox-iframe';
    iframe.setAttribute('sandbox', SANDBOX_ATTRIBUTES);
    iframe.setAttribute('allow', 'fullscreen');
    iframe.allowFullscreen = true;
    iframe.setAttribute('referrerpolicy', 'no-referrer');
    iframe.setAttribute('data-sandbox-iframe', '');
    iframe.title = `PlayNewGame Sandbox: ${cartridge.fileName}`;

    if (onLoaded) {
      iframe.addEventListener('load', () => onLoaded(), { once: true });
    }

    iframe.srcdoc = buildSandboxSrcdoc(cartridge.parsed);
    this.container.replaceChildren(iframe);
    this.iframe = iframe;
    return iframe;
  }

  focus(): void {
    try {
      this.iframe?.focus();
    } catch {
      // Игнорируем ограничения фокуса в headless/неактивных вкладках.
    }
  }

  getIframe(): HTMLIFrameElement | null {
    return this.iframe;
  }

  unmount(): void {
    if (this.iframe) {
      this.iframe.srcdoc = '';
      this.iframe.remove();
      this.iframe = null;
    }
    this.container.replaceChildren();
  }

  destroy(): void {
    this.unmount();
  }
}
