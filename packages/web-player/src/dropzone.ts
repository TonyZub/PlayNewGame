/**
 * Галерея картриджей, Drag & Drop зона (и выбор файла) и анимация «оживающей фотографии»:
 * 150 мс статичная картинка 1-в-1 → 250 мс сканирующая линия с векторным оверлеем →
 * бесшовная подмена живым sandbox iframe.
 * Источник требований: docs/SPEC.md §6.1–§6.3.
 */

import { getLocalizedGameSubtitle, getMessages, type Locale } from './i18n';
import { formatBytes } from './xray-inspector';

export const LIVING_PHOTO_HOLD_MS = 150;
export const LIVING_PHOTO_SCAN_MS = 250;
export const LIVING_PHOTO_TOTAL_MS = LIVING_PHOTO_HOLD_MS + LIVING_PHOTO_SCAN_MS;

export type StageState = 'idle' | 'holding' | 'scanning' | 'live' | 'error';

export interface GalleryCartridge {
  readonly id: string;
  readonly fileName: string;
  readonly title: string;
  readonly subtitle: string;
  readonly url: string;
  readonly source: 'showcase' | 'dist';
  readonly sizeBytes: number;
}

export interface GalleryManifest {
  readonly cartridges: readonly GalleryCartridge[];
}

export interface LivingPhotoTimings {
  readonly holdMs: number;
  readonly scanMs: number;
}

/**
 * Разбирает JSON манифеста галереи, отбрасывая некорректные записи.
 */
export function parseGalleryManifest(raw: unknown): GalleryCartridge[] {
  if (!raw || typeof raw !== 'object') return [];
  const obj = raw as { cartridges?: unknown };
  if (!Array.isArray(obj.cartridges)) return [];

  const result: GalleryCartridge[] = [];
  for (const item of obj.cartridges) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    if (
      typeof rec['id'] === 'string' &&
      typeof rec['fileName'] === 'string' &&
      typeof rec['title'] === 'string' &&
      typeof rec['url'] === 'string'
    ) {
      result.push({
        id: rec['id'],
        fileName: rec['fileName'],
        title: rec['title'],
        subtitle: typeof rec['subtitle'] === 'string' ? rec['subtitle'] : '',
        url: rec['url'],
        source: rec['source'] === 'showcase' ? 'showcase' : 'dist',
        sizeBytes: typeof rec['sizeBytes'] === 'number' ? rec['sizeBytes'] : 0,
      });
    }
  }
  return result;
}

/**
 * Загружает список доступных картриджей (`showcase/` и/или `dist/cartridges/test.png`).
 */
export async function loadGalleryManifest(
  manifestUrl = './cartridges/manifest.json',
): Promise<GalleryCartridge[]> {
  try {
    const response = await fetch(manifestUrl, { cache: 'no-store' });
    if (!response.ok) return [];
    const data: unknown = await response.json();
    return parseGalleryManifest(data);
  } catch {
    return [];
  }
}

/**
 * Рисует кадр сканирующей линии и векторного отладочного оверлея для фазы 150..400 мс.
 * Если передана `debugGeometry` (пары нормализованных сегментов `[x1, y1, x2, y2, ...]`),
 * отображает её; иначе синтезирует аккуратную архитектурную сетку/векторы кадра.
 */
export function drawScanOverlayFrame(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  progress: number,
  debugGeometry?: Float32Array,
): void {
  const p = Math.max(0, Math.min(1, progress));
  const scanY = p * height;

  ctx.clearRect(0, 0, width, height);

  // Зона следа за сканирующей линией — мягкий полупрозрачный шлейф с векторной сеткой
  const trailHeight = Math.min(scanY, height * 0.34);
  if (trailHeight > 1) {
    const grad = ctx.createLinearGradient(0, scanY - trailHeight, 0, scanY);
    grad.addColorStop(0, 'rgba(56, 189, 248, 0)');
    grad.addColorStop(0.75, 'rgba(56, 189, 248, 0.08)');
    grad.addColorStop(1, 'rgba(56, 189, 248, 0.24)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, scanY - trailHeight, width, trailHeight);
  }

  ctx.save();
  ctx.beginPath();
  ctx.rect(0, Math.max(0, scanY - trailHeight), width, trailHeight);
  ctx.clip();

  if (debugGeometry && debugGeometry.length >= 4) {
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.85)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    for (let i = 0; i + 3 < debugGeometry.length; i += 4) {
      ctx.moveTo(debugGeometry[i] * width, debugGeometry[i + 1] * height);
      ctx.lineTo(debugGeometry[i + 2] * width, debugGeometry[i + 3] * height);
    }
    ctx.stroke();
  } else {
    // Процедурная векторная сетка отладки (16×9 модульная сетка + диагональные маркеры узлов)
    const stepX = width / 16;
    const stepY = height / 9;

    ctx.strokeStyle = 'rgba(56, 189, 248, 0.35)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = stepX; x < width; x += stepX) {
      ctx.moveTo(x, 0);
      ctx.lineTo(x, height);
    }
    for (let y = stepY; y < height; y += stepY) {
      ctx.moveTo(0, y);
      ctx.lineTo(width, y);
    }
    ctx.stroke();

    // Узловые кресты и контрольные векторы
    ctx.strokeStyle = 'rgba(245, 158, 11, 0.72)';
    ctx.lineWidth = 1.25;
    ctx.beginPath();
    for (let gx = 2; gx < 16; gx += 3) {
      for (let gy = 2; gy < 9; gy += 2) {
        const cx = gx * stepX;
        const cy = gy * stepY;
        ctx.moveTo(cx - 5, cy);
        ctx.lineTo(cx + 5, cy);
        ctx.moveTo(cx, cy - 5);
        ctx.lineTo(cx, cy + 5);
      }
    }
    ctx.stroke();
  }
  ctx.restore();

  // Яркая сканирующая линия
  ctx.save();
  ctx.shadowColor = 'rgba(56, 189, 248, 0.95)';
  ctx.shadowBlur = 14;
  ctx.strokeStyle = '#7dd3fc';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.moveTo(0, scanY);
  ctx.lineTo(width, scanY);
  ctx.stroke();
  ctx.restore();
}

export interface LivingPhotoCallbacks {
  onStateChange?: (state: StageState) => void;
  onReveal?: () => void;
}

/**
 * Управляет визуальным переходом «оживающей фотографии» поверх контейнера sandbox `iframe`.
 */
export class LivingPhotoTransition {
  private readonly stageEl: HTMLElement;
  private readonly photoImg: HTMLImageElement;
  private readonly overlayCanvas: HTMLCanvasElement;
  private readonly scanCtx: CanvasRenderingContext2D | null;
  private readonly timings: LivingPhotoTimings;
  private readonly callbacks: LivingPhotoCallbacks;
  private photoUrl: string | null = null;
  private rafId = 0;
  private timerId = 0;
  private runId = 0;
  private state: StageState = 'idle';

  constructor(
    stageEl: HTMLElement,
    photoImg: HTMLImageElement,
    overlayCanvas: HTMLCanvasElement,
    callbacks: LivingPhotoCallbacks = {},
    timings: LivingPhotoTimings = { holdMs: LIVING_PHOTO_HOLD_MS, scanMs: LIVING_PHOTO_SCAN_MS },
  ) {
    this.stageEl = stageEl;
    this.photoImg = photoImg;
    this.overlayCanvas = overlayCanvas;
    this.scanCtx = overlayCanvas.getContext('2d');
    this.callbacks = callbacks;
    this.timings = timings;
    this.setState('idle');
  }

  getState(): StageState {
    return this.state;
  }

  /**
   * Запускает последовательность:
   * 1) `holdMs` (150 мс) статичной картинки 1-в-1;
   * 2) `scanMs` (250 мс) проход сканирующей линии с векторным оверлеем;
   * 3) ожидание готовности `readyPromise` (iframe load) и бесшовное раскрытие живого канваса.
   */
  start(
    pngBytes: Uint8Array,
    readyPromise: Promise<void>,
    options?: { resolution?: [number, number] | null; debugGeometry?: Float32Array },
  ): Promise<void> {
    this.cancel();
    const myRun = ++this.runId;

    const payload =
      pngBytes.buffer instanceof ArrayBuffer
        ? (pngBytes as Uint8Array<ArrayBuffer>)
        : new Uint8Array(pngBytes);
    this.photoUrl = URL.createObjectURL(new Blob([payload], { type: 'image/png' }));
    this.photoImg.src = this.photoUrl;

    const [w, h] = options?.resolution ?? [960, 540];
    this.overlayCanvas.width = w;
    this.overlayCanvas.height = h;
    this.scanCtx?.clearRect(0, 0, w, h);

    this.setState('holding');

    return new Promise<void>((resolve) => {
      const reducedMotion =
        typeof window !== 'undefined' &&
        typeof window.matchMedia === 'function' &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches;

      const holdMs = reducedMotion ? Math.min(this.timings.holdMs, 60) : this.timings.holdMs;
      const scanMs = reducedMotion ? Math.min(this.timings.scanMs, 80) : this.timings.scanMs;

      this.timerId = window.setTimeout(() => {
        if (myRun !== this.runId) {
          resolve();
          return;
        }
        this.setState('scanning');
        const scanStart = performance.now();

        const step = (now: number): void => {
          if (myRun !== this.runId) {
            resolve();
            return;
          }
          const elapsed = now - scanStart;
          const progress = scanMs > 0 ? Math.min(1, elapsed / scanMs) : 1;

          if (this.scanCtx) {
            drawScanOverlayFrame(this.scanCtx, w, h, progress, options?.debugGeometry);
          }

          if (progress < 1) {
            this.rafId = requestAnimationFrame(step);
            return;
          }

          // Ждём загрузки iframe (с верхним ограничением, чтобы не зависнуть)
          const waitReady = Promise.race([
            readyPromise,
            new Promise<void>((r) => {
              window.setTimeout(r, 1500);
            }),
          ]);

          void waitReady.then(() => {
            if (myRun !== this.runId) {
              resolve();
              return;
            }
            this.scanCtx?.clearRect(0, 0, w, h);
            this.setState('live');
            this.callbacks.onReveal?.();
            resolve();
          });
        };

        this.rafId = requestAnimationFrame(step);
      }, holdMs);
    });
  }

  setError(): void {
    this.cancel();
    this.setState('error');
  }

  reset(): void {
    this.cancel();
    this.setState('idle');
  }

  cancel(): void {
    this.runId += 1;
    if (this.timerId) {
      window.clearTimeout(this.timerId);
      this.timerId = 0;
    }
    if (this.rafId) {
      cancelAnimationFrame(this.rafId);
      this.rafId = 0;
    }
    if (this.photoUrl) {
      URL.revokeObjectURL(this.photoUrl);
      this.photoUrl = null;
    }
    this.photoImg.removeAttribute('src');
    this.scanCtx?.clearRect(0, 0, this.overlayCanvas.width, this.overlayCanvas.height);
  }

  private setState(next: StageState): void {
    this.state = next;
    this.stageEl.setAttribute('data-stage-state', next);
    this.callbacks.onStateChange?.(next);
  }
}

export interface DropzoneOptions {
  dropTarget: HTMLElement;
  fileInput: HTMLInputElement;
  getLocale?: () => Locale;
  onFileSelected: (bytes: Uint8Array, fileName: string) => void | Promise<void>;
  onError: (message: string) => void;
}

/**
 * Подключает Drag & Drop и выбор `.png`-файла к целевой зоне.
 */
export function attachDropzone(options: DropzoneOptions): () => void {
  const { dropTarget, fileInput, onFileSelected, onError } = options;
  let dragDepth = 0;

  const handleFile = async (file: File | undefined): Promise<void> => {
    if (!file) return;
    if (!file.name.toLowerCase().endsWith('.png') && file.type !== 'image/png') {
      const m = getMessages(options.getLocale?.() ?? 'ru');
      onError(m.errorExpectedPng(file.name));
      return;
    }
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      await onFileSelected(bytes, file.name);
    } catch (err) {
      onError(err instanceof Error ? err.message : String(err));
    }
  };

  const onDragEnter = (e: DragEvent): void => {
    e.preventDefault();
    dragDepth += 1;
    dropTarget.classList.add('is-dragover');
  };

  const onDragOver = (e: DragEvent): void => {
    e.preventDefault();
    if (e.dataTransfer) {
      e.dataTransfer.dropEffect = 'copy';
    }
  };

  const onDragLeave = (e: DragEvent): void => {
    e.preventDefault();
    dragDepth = Math.max(0, dragDepth - 1);
    if (dragDepth === 0) {
      dropTarget.classList.remove('is-dragover');
    }
  };

  const onDrop = (e: DragEvent): void => {
    e.preventDefault();
    dragDepth = 0;
    dropTarget.classList.remove('is-dragover');
    const file = e.dataTransfer?.files[0];
    void handleFile(file);
  };

  const onInputChange = (): void => {
    const file = fileInput.files?.[0];
    fileInput.value = '';
    void handleFile(file);
  };

  dropTarget.addEventListener('dragenter', onDragEnter);
  dropTarget.addEventListener('dragover', onDragOver);
  dropTarget.addEventListener('dragleave', onDragLeave);
  dropTarget.addEventListener('drop', onDrop);
  fileInput.addEventListener('change', onInputChange);

  return () => {
    dropTarget.removeEventListener('dragenter', onDragEnter);
    dropTarget.removeEventListener('dragover', onDragOver);
    dropTarget.removeEventListener('dragleave', onDragLeave);
    dropTarget.removeEventListener('drop', onDrop);
    fileInput.removeEventListener('change', onInputChange);
  };
}

export interface GalleryRenderOptions {
  container: HTMLElement;
  cartridges: readonly GalleryCartridge[];
  activeFileName: string | null;
  locale?: Locale;
  onLaunch: (item: GalleryCartridge) => void;
}

/**
 * Рендерит витрину-галерею доступных `.png`-картриджей с кнопками запуска и скачивания.
 */
export function renderGallery(options: GalleryRenderOptions): void {
  const { container, cartridges, activeFileName, onLaunch } = options;
  const locale: Locale = options.locale ?? 'ru';
  const m = getMessages(locale);

  if (cartridges.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'gallery-empty';
    empty.textContent = m.galleryEmpty;
    container.replaceChildren(empty);
    return;
  }

  const fragment = document.createDocumentFragment();
  for (const item of cartridges) {
    const card = document.createElement('article');
    card.className = 'gallery-card';
    card.setAttribute('data-gallery-card', item.id);
    if (item.id === 'aether-spire') {
      card.classList.add('is-featured');
    }
    if (activeFileName === item.fileName) {
      card.classList.add('is-active');
    }

    const thumbBtn = document.createElement('button');
    thumbBtn.type = 'button';
    thumbBtn.className = 'gallery-thumb-btn';
    thumbBtn.title = m.galleryLaunchTitle(item.title);
    thumbBtn.addEventListener('click', () => onLaunch(item));

    const img = document.createElement('img');
    img.className = 'gallery-thumb';
    img.src = item.url;
    img.alt = `${item.title} (${item.fileName})`;
    img.loading = 'lazy';
    thumbBtn.append(img);

    const badge = document.createElement('span');
    badge.className = 'gallery-badge';
    badge.textContent =
      item.sizeBytes > 0
        ? `${item.fileName} · ${formatBytes(item.sizeBytes, locale)}`
        : item.fileName;
    thumbBtn.append(badge);

    const info = document.createElement('div');
    info.className = 'gallery-info';

    if (item.id === 'aether-spire') {
      const flagshipTag = document.createElement('span');
      flagshipTag.className = 'gallery-flagship-tag';
      flagshipTag.textContent = m.flagshipBadge;
      info.append(flagshipTag);
    }

    const title = document.createElement('h3');
    title.className = 'gallery-title';
    title.textContent = item.title;

    const subtitle = document.createElement('p');
    subtitle.className = 'gallery-subtitle';
    subtitle.textContent = getLocalizedGameSubtitle(item.id, locale, item.subtitle);

    const actions = document.createElement('div');
    actions.className = 'gallery-actions';

    const launchBtn = document.createElement('button');
    launchBtn.type = 'button';
    launchBtn.className = 'btn btn-primary';
    launchBtn.setAttribute('data-gallery-launch', item.id);
    launchBtn.textContent = m.galleryLaunch;
    launchBtn.addEventListener('click', () => onLaunch(item));

    const downloadLink = document.createElement('a');
    downloadLink.className = 'btn btn-secondary';
    downloadLink.href = item.url;
    downloadLink.download = item.fileName;
    downloadLink.setAttribute('data-gallery-download', item.id);
    downloadLink.textContent = m.galleryDownload;
    downloadLink.title = m.galleryDownloadTitle;

    actions.append(launchBtn, downloadLink);
    info.append(title, subtitle, actions);
    card.append(thumbBtn, info);
    fragment.append(card);
  }

  container.replaceChildren(fragment);
}
