/**
 * Автономный рантайм внутри PNG/HTML-картриджа: очистка DOM от мусорных байт PNG,
 * загрузка состояния из #png-state, стартовое меню-туториал на паузе (#png-menu / #png-play),
 * адаптивный мультитач Touch-UI (#png-touch-controls / #png-touch-toggle),
 * баннер Game Over / Victory (#png-status / #png-restart + KeyR), цикл fixed-timestep (1/60),
 * сбор InputSnapshot и Quine-пересохранение (Snap / F9).
 * Источник требований: docs/SPEC.md §3.3, §3.5 и docs/tasks/14, 19, 26.
 */

import { PNGM_FLAG_QUICKSAVE, decodePnGmPayload, rgbaToRgb } from './png-codec';
import {
  PNG_ENGINE_ELEMENT_ID,
  PNG_STATE_ELEMENT_ID,
  base64ToBytes,
  buildPolyglotCartridge,
  type HtmlParser,
} from './polyglot';
import type {
  CartridgeGame,
  CartridgeStatusOverlay,
  InputSnapshot,
  TouchControlProfile,
} from './types';

export const FIXED_DT = 1 / 60;
const MAX_FRAME_DT = 0.1;
export const MAX_DYNAMIC_WIDTH = 2560;
export const MAX_DYNAMIC_HEIGHT = 1440;
const MAX_DYNAMIC_DPR = 2;

export const PNG_CANVAS_ELEMENT_ID = 'png-canvas';
export const PNG_SNAP_BUTTON_ID = 'png-snap';
export const PNG_MENU_ELEMENT_ID = 'png-menu';
export const PNG_PLAY_BUTTON_ID = 'png-play';
export const PNG_STATUS_ELEMENT_ID = 'png-status';
export const PNG_RESTART_BUTTON_ID = 'png-restart';
export const PNG_TOUCH_CONTROLS_ID = 'png-touch-controls';
export const PNG_TOUCH_TOGGLE_ID = 'png-touch-toggle';

export interface BootCartridgeOptions {
  /** Сразу запускать симуляцию без стартового меню-паузы (по умолчанию false в картридже). */
  autoStart?: boolean;
  /** Переопределить захват RGB-пикселей с канваса (для headless/unit-тестов). */
  captureRgb?: (canvas: HTMLCanvasElement, targetWidth: number, targetHeight: number) => Uint8Array;
  /** Переопределить скачивание файла при Snap (по умолчанию Blob + URL.createObjectURL). */
  onSnapDownload?: (bytes: Uint8Array, filename: string) => void;
  /** Кастомный HTML-парсер для санитайзера при Snap (по умолчанию DOMParser). */
  parseHtml?: HtmlParser;
}

export type BootOptions = BootCartridgeOptions;

export interface CartridgeRuntimeHandle {
  readonly canvas: HTMLCanvasElement;
  readonly snapButton: HTMLButtonElement;
  readonly menuEl: HTMLDivElement;
  readonly playButton: HTMLButtonElement;
  readonly statusEl: HTMLDivElement;
  readonly restartButton: HTMLButtonElement;
  readonly touchControlsEl: HTMLDivElement | null;
  readonly touchToggleButton: HTMLButtonElement | null;
  readonly input: InputSnapshot;
  /** Возвращает true, пока открыто стартовое меню и симуляция на паузе. */
  isPaused(): boolean;
  /** Возвращает true, если встроенный Touch-UI включён (авто или через переключатель). */
  isTouchUiEnabled(): boolean;
  /** Принудительно включает или выключает встроенный Touch-UI (для профилей platformer/dpad/orbit). */
  setTouchUiEnabled(enabled: boolean): void;
  /** Закрывает стартовое меню и запускает симуляцию. */
  resume(): void;
  /** Сбрасывает игру (`onRestart` или `loadDefaultState`), скрывает оверлеи и продолжает симуляцию. */
  restart(): void;
  /** Выполняет действие статус-баннера (`onStatusAction` -> `onRestart` -> `loadDefaultState`). */
  triggerStatusAction(): void;
  /** Делает один фиксированный шаг симуляции вручную (удобно для тестов). */
  stepOnce(): void;
  /** Запускает Quine-пересохранение текущего кадра и состояния в новый .png-картридж. */
  snap(): Promise<Uint8Array>;
  /** Останавливает цикл и снимает обработчики событий. */
  destroy(): void;
}

/**
 * Вычисляет целевой HiDPI/2K backing-размер канваса, сохраняя пропорции `baseW × baseH`,
 * в пределах от `[baseW, baseH]` до `[MAX_DYNAMIC_WIDTH, MAX_DYNAMIC_HEIGHT]` (2560×1440).
 */
export function computeBackingSize(
  cssWidth: number,
  cssHeight: number,
  dpr: number,
  baseW: number,
  baseH: number,
): [number, number] {
  const safeDpr = Math.min(Math.max(1, Number.isFinite(dpr) ? dpr : 1), MAX_DYNAMIC_DPR);
  const rawScale =
    cssWidth > 0 && cssHeight > 0
      ? Math.min((cssWidth * safeDpr) / baseW, (cssHeight * safeDpr) / baseH)
      : 1;
  const maxScale = Math.min(MAX_DYNAMIC_WIDTH / baseW, MAX_DYNAMIC_HEIGHT / baseH);
  const scale = Math.max(1, Math.min(rawScale, maxScale));
  const w = Math.max(baseW, Math.min(MAX_DYNAMIC_WIDTH, Math.round(baseW * scale)));
  const h = Math.max(baseH, Math.min(MAX_DYNAMIC_HEIGHT, Math.round(baseH * scale)));
  return [w, h];
}

function downscaleRgbNearest(
  src: Uint8Array,
  srcW: number,
  srcH: number,
  dstW: number,
  dstH: number,
): Uint8Array {
  const dst = new Uint8Array(dstW * dstH * 3);
  for (let y = 0; y < dstH; y++) {
    const sy = Math.min(srcH - 1, Math.floor(((y + 0.5) * srcH) / dstH));
    for (let x = 0; x < dstW; x++) {
      const sx = Math.min(srcW - 1, Math.floor(((x + 0.5) * srcW) / dstW));
      const si = (sy * srcW + sx) * 3;
      const di = (y * dstW + x) * 3;
      dst[di] = src[si];
      dst[di + 1] = src[si + 1];
      dst[di + 2] = src[si + 2];
    }
  }
  return dst;
}

/**
 * Снимает свежие пиксели с WebGL2 / WebGL / 2D-канваса и конвертирует RGBA -> RGB (без альфы).
 * Если `canvas` крупнее целевого `targetWidth × targetHeight` (например, HiDPI/2K при `Snap`),
 * даунскейлит кадр через временный 2D-канвас обратно в `targetWidth × targetHeight` (960×540).
 * Вызывать синхронно сразу после `game.render(alpha)`!
 */
export function captureCanvasRgb(
  canvas: HTMLCanvasElement,
  targetWidth = canvas.width,
  targetHeight = canvas.height,
): Uint8Array {
  const width = canvas.width;
  const height = canvas.height;

  if (width !== targetWidth || height !== targetHeight) {
    const tmp = document.createElement('canvas');
    tmp.width = targetWidth;
    tmp.height = targetHeight;
    const tmpCtx = tmp.getContext('2d');
    if (tmpCtx) {
      tmpCtx.fillStyle = '#000';
      tmpCtx.fillRect(0, 0, targetWidth, targetHeight);
      tmpCtx.imageSmoothingEnabled = true;
      tmpCtx.imageSmoothingQuality = 'high';
      tmpCtx.drawImage(canvas, 0, 0, targetWidth, targetHeight);
      const img = tmpCtx.getImageData(0, 0, targetWidth, targetHeight);
      const rgba = new Uint8Array(img.data.buffer, img.data.byteOffset, img.data.byteLength);
      return rgbaToRgb(rgba, targetWidth, targetHeight, false);
    }
    const fullRgb = captureCanvasRgb(canvas, width, height);
    return downscaleRgbNearest(fullRgb, width, height, targetWidth, targetHeight);
  }

  const gl =
    (canvas.getContext('webgl2') as WebGL2RenderingContext | null) ??
    (canvas.getContext('webgl') as WebGLRenderingContext | null);
  if (gl) {
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    const rgba = new Uint8Array(width * height * 4);
    gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, rgba);
    return rgbaToRgb(rgba, width, height, true);
  }

  const ctx2d = canvas.getContext('2d');
  if (ctx2d) {
    const img = ctx2d.getImageData(0, 0, width, height);
    const rgba = new Uint8Array(img.data.buffer, img.data.byteOffset, img.data.byteLength);
    return rgbaToRgb(rgba, width, height, false);
  }

  throw new Error('Unable to capture canvas pixels: no WebGL2/WebGL/2D context available');
}

function triggerBrowserDownload(bytes: Uint8Array, filename: string): void {
  const payload =
    bytes.buffer instanceof ArrayBuffer
      ? (bytes as Uint8Array<ArrayBuffer>)
      : new Uint8Array(bytes);
  const blob = new Blob([payload], { type: 'image/png' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.style.display = 'none';
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function createAudioContext(): AudioContext | null {
  try {
    const win = window as Window & { webkitAudioContext?: typeof AudioContext };
    const Ctor = window.AudioContext ?? win.webkitAudioContext;
    return Ctor ? new Ctor() : null;
  } catch {
    return null;
  }
}

function clamp01(v: number): number {
  return v <= 0 ? 0 : v >= 1 ? 1 : v;
}

function bytesEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

function isEditableTarget(target: EventTarget | null): boolean {
  if (!target || typeof (target as HTMLElement).tagName !== 'string') return false;
  const el = target as HTMLElement;
  const tag = el.tagName.toUpperCase();
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el.isContentEditable;
}

function detectTouchDevice(): boolean {
  const coarse =
    typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches;
  const maxTouch =
    typeof navigator !== 'undefined' && typeof navigator.maxTouchPoints === 'number'
      ? navigator.maxTouchPoints
      : 0;
  return coarse || maxTouch > 0;
}

const RUNTIME_STYLE_ID = 'png-runtime-style';
const RUNTIME_LOCK_RULE =
  'html,body,#png-canvas,#png-touch-controls button{touch-action:none;user-select:none;-webkit-user-select:none;-webkit-touch-callout:none;-webkit-tap-highlight-color:transparent}';
const OVERLAY_BACKDROP_CSS =
  'position:fixed;inset:0;z-index:20;display:flex;align-items:center;justify-content:center;padding:12px;box-sizing:border-box;background:rgba(7,10,16,0.52);backdrop-filter:blur(3px);font-family:system-ui,-apple-system,sans-serif;color:#f3f5f8';
const CARD_CSS =
  'max-width:460px;width:100%;max-height:calc(100vh - 24px);overflow-y:auto;padding:18px 22px;border-radius:12px;border:1px solid rgba(255,255,255,0.18);background:rgba(13,17,25,0.9);box-shadow:0 18px 48px rgba(0,0,0,0.55);text-align:left;box-sizing:border-box';
const PRIMARY_BTN_CSS =
  'display:inline-flex;align-items:center;justify-content:center;padding:10px 22px;border:none;border-radius:8px;background:#f59e0b;color:#11161f;font:700 14px/1.2 system-ui,-apple-system,sans-serif;cursor:pointer';
const SECONDARY_BTN_CSS =
  'display:inline-flex;align-items:center;justify-content:center;padding:9px 14px;border:1px solid rgba(255,255,255,0.24);border-radius:8px;background:rgba(255,255,255,0.08);color:#e2e8f0;font:600 12px/1.2 system-ui,-apple-system,sans-serif;cursor:pointer';
const TOUCH_BTN_BG = 'rgba(12,16,24,0.64)';
const TOUCH_BTN_ACTIVE_BG = 'rgba(245,158,11,0.82)';
const TOUCH_BTN_CSS = `min-width:54px;min-height:54px;padding:0 12px;border-radius:14px;border:1px solid rgba(255,255,255,0.3);background:${TOUCH_BTN_BG};color:#f4f6f8;font:700 14px/1 system-ui,-apple-system,sans-serif;backdrop-filter:blur(4px);pointer-events:auto;display:inline-flex;align-items:center;justify-content:center;cursor:pointer`;

function createStartMenu(
  game: CartridgeGame,
  isSavedState: boolean,
  hasTouchToggle: boolean,
): {
  menuEl: HTMLDivElement;
  playButton: HTMLButtonElement;
  touchToggleButton: HTMLButtonElement | null;
} {
  const menuEl = document.createElement('div');
  menuEl.id = PNG_MENU_ELEMENT_ID;
  menuEl.setAttribute('role', 'dialog');
  menuEl.setAttribute('aria-modal', 'true');
  menuEl.style.cssText = OVERLAY_BACKDROP_CSS;

  const card = document.createElement('div');
  card.style.cssText = CARD_CSS;

  const header = document.createElement('div');
  header.style.cssText =
    'display:flex;align-items:center;justify-content:space-between;gap:10px;margin-bottom:10px';

  const title = document.createElement('h2');
  title.textContent = game.meta.title;
  title.style.cssText = 'margin:0;font:700 22px/1.2 system-ui,-apple-system,sans-serif;color:#fff';
  header.appendChild(title);

  if (isSavedState) {
    const badge = document.createElement('span');
    badge.setAttribute('data-png-saved', '');
    badge.textContent = 'Saved state';
    badge.style.cssText =
      'padding:3px 9px;border-radius:999px;background:rgba(56,189,248,0.18);border:1px solid rgba(56,189,248,0.48);color:#bae6fd;font:600 11px/1.2 system-ui,-apple-system,sans-serif;white-space:nowrap';
    header.appendChild(badge);
  }
  card.appendChild(header);

  const body = document.createElement('div');
  body.style.cssText = 'margin:0 0 12px;font-size:13px;line-height:1.48;color:#d6dce6';
  const lines = (game.meta.tutorial?.trim() || game.meta.controlsHint)
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l.length > 0);
  for (const line of lines) {
    const p = document.createElement('p');
    p.textContent = line;
    p.style.cssText = 'margin:0 0 6px';
    body.appendChild(p);
  }
  card.appendChild(body);

  const hotkeys = document.createElement('div');
  hotkeys.textContent = 'R - Restart  |  F9 - Snap .png';
  hotkeys.style.cssText =
    'margin:0 0 14px;padding-top:10px;border-top:1px solid rgba(255,255,255,0.12);font:500 12px/1.3 system-ui,-apple-system,sans-serif;color:#9aa6b8';
  card.appendChild(hotkeys);

  const actions = document.createElement('div');
  actions.style.cssText =
    'display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap';

  const playButton = document.createElement('button');
  playButton.id = PNG_PLAY_BUTTON_ID;
  playButton.type = 'button';
  playButton.setAttribute('data-png-play', '');
  playButton.textContent = isSavedState ? 'Resume' : 'Play';
  playButton.style.cssText = PRIMARY_BTN_CSS;
  actions.appendChild(playButton);

  let touchToggleButton: HTMLButtonElement | null = null;
  if (hasTouchToggle) {
    touchToggleButton = document.createElement('button');
    touchToggleButton.id = PNG_TOUCH_TOGGLE_ID;
    touchToggleButton.type = 'button';
    touchToggleButton.setAttribute('data-png-touch-toggle', '');
    touchToggleButton.style.cssText = SECONDARY_BTN_CSS;
    actions.appendChild(touchToggleButton);
  }

  card.appendChild(actions);
  menuEl.appendChild(card);
  return { menuEl, playButton, touchToggleButton };
}

function createStatusBanner(): {
  statusEl: HTMLDivElement;
  titleEl: HTMLHeadingElement;
  subtitleEl: HTMLParagraphElement;
  restartButton: HTMLButtonElement;
} {
  const statusEl = document.createElement('div');
  statusEl.id = PNG_STATUS_ELEMENT_ID;
  statusEl.setAttribute('role', 'status');
  statusEl.hidden = true;
  statusEl.style.cssText = OVERLAY_BACKDROP_CSS + ';display:none';

  const card = document.createElement('div');
  card.style.cssText = CARD_CSS + ';max-width:400px;text-align:center';

  const titleEl = document.createElement('h2');
  titleEl.setAttribute('data-png-status-title', '');
  titleEl.style.cssText =
    'margin:0 0 8px;font:700 22px/1.2 system-ui,-apple-system,sans-serif;color:#fff';
  card.appendChild(titleEl);

  const subtitleEl = document.createElement('p');
  subtitleEl.setAttribute('data-png-status-subtitle', '');
  subtitleEl.style.cssText = 'margin:0 0 18px;font-size:13px;line-height:1.45;color:#d6dce6';
  card.appendChild(subtitleEl);

  const restartButton = document.createElement('button');
  restartButton.id = PNG_RESTART_BUTTON_ID;
  restartButton.type = 'button';
  restartButton.setAttribute('data-png-restart', '');
  restartButton.textContent = 'Restart (R)';
  restartButton.style.cssText = PRIMARY_BTN_CSS;
  card.appendChild(restartButton);

  statusEl.appendChild(card);
  return { statusEl, titleEl, subtitleEl, restartButton };
}

// Кортеж кнопки: [keyCode, label, ariaLabel, side(0=left|1=right), gridArea?, extraCss?]
type TouchBtnTuple = readonly [string, string, string, 0 | 1, string?, string?];
type BuiltInTouchProfile = 'platformer' | 'dpad' | 'orbit';

function isBuiltInTouchProfile(profile: TouchControlProfile): profile is BuiltInTouchProfile {
  return profile === 'platformer' || profile === 'dpad' || profile === 'orbit';
}

const TOUCH_PROFILES: Record<
  BuiltInTouchProfile,
  readonly [string, string, readonly TouchBtnTuple[]]
> = {
  platformer: [
    'display:flex;gap:10px;pointer-events:none',
    'display:flex;gap:10px;pointer-events:none',
    [
      ['ArrowLeft', '\u25c0', 'Move left', 0, '', 'font-size:20px;min-width:60px;min-height:60px'],
      [
        'ArrowRight',
        '\u25b6',
        'Move right',
        0,
        '',
        'font-size:20px;min-width:60px;min-height:60px',
      ],
      ['ShiftLeft', 'Focus', 'Focus lantern', 1, '', 'min-width:64px;min-height:60px'],
      ['Space', 'Jump', 'Jump', 1, '', 'min-width:68px;min-height:60px'],
    ],
  ],
  dpad: [
    'display:grid;grid-template-columns:repeat(3,54px);grid-template-rows:repeat(2,54px);gap:6px;pointer-events:none',
    'display:flex;align-items:flex-end;pointer-events:none',
    [
      ['ArrowUp', '\u25b2', 'Up', 0, '1 / 2', 'font-size:18px;padding:0'],
      ['ArrowLeft', '\u25c0', 'Left', 0, '2 / 1', 'font-size:18px;padding:0'],
      ['ArrowDown', '\u25bc', 'Down', 0, '2 / 2', 'font-size:18px;padding:0'],
      ['ArrowRight', '\u25b6', 'Right', 0, '2 / 3', 'font-size:18px;padding:0'],
      ['Space', 'Action', 'Action', 1, '', 'min-width:74px;min-height:64px'],
    ],
  ],
  orbit: [
    'display:flex;gap:8px;pointer-events:none',
    'display:flex;gap:8px;pointer-events:none',
    [
      [
        'KeyQ',
        'L Stop',
        'Toggle left stopper',
        0,
        '',
        'min-width:64px;min-height:48px;font-size:13px',
      ],
      [
        'KeyE',
        'R Stop',
        'Toggle right stopper',
        0,
        '',
        'min-width:64px;min-height:48px;font-size:13px',
      ],
      ['KeyC', 'Reset Cam', 'Reset camera', 1, '', 'min-width:78px;min-height:48px;font-size:12px'],
      [
        'Space',
        'Drop',
        'Drop counterweight',
        1,
        '',
        'min-width:64px;min-height:48px;font-size:13px',
      ],
    ],
  ],
};

function createTouchControls(profile: BuiltInTouchProfile): {
  container: HTMLDivElement;
  buttons: Array<{ el: HTMLButtonElement; code: string }>;
} {
  const container = document.createElement('div');
  container.id = PNG_TOUCH_CONTROLS_ID;
  container.setAttribute('data-png-touch-profile', profile);
  container.hidden = true;
  container.style.cssText =
    'position:fixed;left:0;right:0;bottom:0;z-index:15;display:none;justify-content:space-between;align-items:flex-end;gap:12px;padding:0 max(14px,env(safe-area-inset-right)) max(14px,env(safe-area-inset-bottom)) max(14px,env(safe-area-inset-left));pointer-events:none;box-sizing:border-box';

  const [leftCss, rightCss, specs] = TOUCH_PROFILES[profile];
  const leftGroup = document.createElement('div');
  const rightGroup = document.createElement('div');
  leftGroup.style.cssText = leftCss;
  rightGroup.style.cssText = rightCss;
  const buttons: Array<{ el: HTMLButtonElement; code: string }> = [];

  for (const [code, label, ariaLabel, side, gridArea, extraCss] of specs) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.textContent = label;
    btn.setAttribute('aria-label', ariaLabel);
    btn.setAttribute('data-png-key', code);
    btn.style.cssText = TOUCH_BTN_CSS + (extraCss ? ';' + extraCss : '');
    if (gridArea) btn.style.gridArea = gridArea;
    (side === 0 ? leftGroup : rightGroup).appendChild(btn);
    buttons.push({ el: btn, code });
  }

  container.appendChild(leftGroup);
  container.appendChild(rightGroup);
  return { container, buttons };
}

/**
 * Точка входа картриджа: очищает DOM от бинарного текста PNG, инициализирует канвас и игру,
 * восстанавливает состояние из `#png-state`, показывает стартовое меню на паузе (если `!autoStart`),
 * запускает цикл fixed-timestep (1/60), адаптивный Touch-UI, баннер статуса и `Snap`/`F9`.
 */
export async function bootCartridge(
  game: CartridgeGame,
  options?: BootCartridgeOptions,
): Promise<CartridgeRuntimeHandle> {
  // 1. Читаем #png-state и #png-engine до очистки document.body
  const stateEl = document.getElementById(PNG_STATE_ELEMENT_ID);
  const engineEl = document.getElementById(PNG_ENGINE_ELEMENT_ID);
  const initialStateBase64 = stateEl?.textContent?.trim() ?? '';
  const cachedEngineJs = engineEl?.textContent ?? '';

  // Переносим #png-state и #png-engine в <head>, чтобы при очистке <body> они оставались в DOM
  if (document.head) {
    if (stateEl) document.head.appendChild(stateEl);
    if (engineEl) document.head.appendChild(engineEl);
    if (!document.querySelector('meta[name="viewport"]')) {
      const vp = document.createElement('meta');
      vp.name = 'viewport';
      vp.content =
        'width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no,viewport-fit=cover';
      document.head.appendChild(vp);
    }
    if (!document.getElementById(RUNTIME_STYLE_ID)) {
      const styleEl = document.createElement('style');
      styleEl.id = RUNTIME_STYLE_ID;
      styleEl.textContent = RUNTIME_LOCK_RULE;
      document.head.appendChild(styleEl);
    }
  }

  // 2. Очищаем document.body от мусорных текстовых и случайных узлов PNG + защита от зума/скролла
  document.title = game.meta.title;
  document.documentElement.style.cssText = 'margin:0;height:100%;overflow:hidden;background:#000';
  document.body.replaceChildren();
  document.body.style.cssText =
    'margin:0;width:100%;height:100%;overflow:hidden;background:#000;display:flex;align-items:center;justify-content:center;position:relative';

  // 3. Создаём полноэкранный канвас с сохранением пропорций meta.resolution
  const [width, height] = game.meta.resolution;
  const canvas = document.createElement('canvas');
  canvas.id = PNG_CANVAS_ELEMENT_ID;
  canvas.width = width;
  canvas.height = height;
  canvas.style.cssText = `display:block;max-width:100vw;max-height:100vh;width:min(100vw,calc(100vh*${width}/${height}));height:auto;aspect-ratio:${width}/${height};image-rendering:auto;touch-action:none`;
  document.body.appendChild(canvas);

  // 4. Кнопка Snap (F9) всегда поверх канваса и оверлеев (z-index: 30)
  const snapButton = document.createElement('button');
  snapButton.id = PNG_SNAP_BUTTON_ID;
  snapButton.type = 'button';
  snapButton.setAttribute('data-png-snap', '');
  snapButton.textContent = 'Snap (F9)';
  snapButton.title = `${game.meta.controlsHint} | F9: Save PNG cartridge`;
  snapButton.style.cssText =
    'position:fixed;top:max(10px,env(safe-area-inset-top));right:max(10px,env(safe-area-inset-right));z-index:30;padding:6px 12px;border:1px solid rgba(255,255,255,0.28);border-radius:6px;background:rgba(12,14,18,0.78);color:#f4f6f8;font:600 12px/1.2 system-ui,sans-serif;cursor:pointer;backdrop-filter:blur(4px)';
  document.body.appendChild(snapButton);

  // 5. Инициализация аудио, игры и восстановление состояния
  const audio = createAudioContext();
  const unlockAudio = (): void => {
    if (audio && audio.state === 'suspended') {
      void audio.resume().catch(() => {});
    }
  };

  game.init(canvas, audio);

  let isSavedState = false;
  if (initialStateBase64.length > 0) {
    const pnGm = await decodePnGmPayload(base64ToBytes(initialStateBase64));
    if ((pnGm.flags & PNGM_FLAG_QUICKSAVE) !== 0) {
      isSavedState = true;
    } else {
      game.loadDefaultState();
      isSavedState = !bytesEqual(pnGm.state, game.serializeState());
    }
    game.deserializeState(pnGm.state);
  } else {
    game.loadDefaultState();
  }

  // 6. Автоопределение сенсорного устройства, меню (#png-menu), баннер (#png-status) и Touch-UI
  const touchProfile: TouchControlProfile = game.meta.touchControls ?? 'none';
  const hasBuiltInTouch = isBuiltInTouchProfile(touchProfile);
  let isTouchDevice = detectTouchDevice();
  let touchUiOverride: boolean | null = null;

  const autoStart = options?.autoStart ?? false;
  let paused = !autoStart;

  const { menuEl, playButton, touchToggleButton } = createStartMenu(
    game,
    isSavedState,
    hasBuiltInTouch,
  );
  if (!paused) {
    menuEl.hidden = true;
    menuEl.style.display = 'none';
  }
  document.body.appendChild(menuEl);

  const { statusEl, titleEl, subtitleEl, restartButton } = createStatusBanner();
  document.body.appendChild(statusEl);

  const touchBuilt = hasBuiltInTouch ? createTouchControls(touchProfile) : null;
  const touchControlsEl = touchBuilt?.container ?? null;
  if (touchControlsEl) {
    document.body.appendChild(touchControlsEl);
  }

  // 7. Сбор InputSnapshot и изолированный мультитач-роутинг по pointerId
  const input: InputSnapshot = {
    keysDown: new Set<string>(),
    pointerX: 0.5,
    pointerY: 0.5,
    pointerButtons: 0,
    wheelDelta: 0,
    isTouch: isTouchDevice,
  };

  const activeButtonPointers = new Map<number, { code: string; el: HTMLButtonElement }>();
  const activeTouchKeyCounts = new Map<string, number>();
  let activeCanvasPointerId: number | null = null;

  const setTouchBtnVisual = (el: HTMLButtonElement, active: boolean): void => {
    el.dataset.active = active ? '1' : '0';
    el.style.background = active ? TOUCH_BTN_ACTIVE_BG : TOUCH_BTN_BG;
    el.style.color = active ? '#11161f' : '#f4f6f8';
  };

  const releaseTouchPointer = (pointerId: number): void => {
    const entry = activeButtonPointers.get(pointerId);
    if (!entry) return;
    activeButtonPointers.delete(pointerId);
    const prev = activeTouchKeyCounts.get(entry.code) ?? 1;
    if (prev <= 1) {
      activeTouchKeyCounts.delete(entry.code);
      input.keysDown.delete(entry.code);
    } else {
      activeTouchKeyCounts.set(entry.code, prev - 1);
    }
    let stillHeldOnBtn = false;
    for (const active of activeButtonPointers.values()) {
      if (active.el === entry.el) {
        stillHeldOnBtn = true;
        break;
      }
    }
    if (!stillHeldOnBtn) setTouchBtnVisual(entry.el, false);
  };

  const releaseAllTouchButtons = (): void => {
    for (const entry of activeButtonPointers.values()) {
      setTouchBtnVisual(entry.el, false);
    }
    for (const code of activeTouchKeyCounts.keys()) {
      input.keysDown.delete(code);
    }
    activeButtonPointers.clear();
    activeTouchKeyCounts.clear();
  };

  const isTouchUiEnabled = (): boolean => hasBuiltInTouch && (touchUiOverride ?? isTouchDevice);

  const syncTouchUi = (): void => {
    const enabled = isTouchUiEnabled();
    document.documentElement.dataset.pngTouch = isTouchDevice ? '1' : '0';
    if (touchToggleButton) {
      touchToggleButton.textContent = enabled ? 'Touch UI: On' : 'Touch UI: Off';
      touchToggleButton.setAttribute('aria-pressed', enabled ? 'true' : 'false');
    }
    if (touchControlsEl) {
      const visible = enabled && !paused && statusEl.hidden;
      if (visible) {
        touchControlsEl.hidden = false;
        touchControlsEl.style.display = 'flex';
      } else {
        if (!touchControlsEl.hidden) releaseAllTouchButtons();
        touchControlsEl.hidden = true;
        touchControlsEl.style.display = 'none';
      }
    }
  };

  const setTouchUiEnabled = (enabled: boolean): void => {
    if (!hasBuiltInTouch) return;
    touchUiOverride = enabled;
    syncTouchUi();
  };

  const markTouchSeen = (e: PointerEvent): void => {
    if (e.pointerType !== 'touch') return;
    if (!isTouchDevice) {
      isTouchDevice = true;
      input.isTouch = true;
      syncTouchUi();
    }
  };

  let lastStatusKey = '';
  const syncStatusOverlay = (): void => {
    const overlay: CartridgeStatusOverlay | null =
      !paused && game.getStatusOverlay ? game.getStatusOverlay() : null;
    if (!overlay) {
      if (lastStatusKey !== '') {
        lastStatusKey = '';
        statusEl.hidden = true;
        statusEl.style.display = 'none';
        syncTouchUi();
      }
      return;
    }
    const subtitle = overlay.subtitle ?? '';
    const actionLabel = overlay.actionLabel ?? 'Restart (R)';
    const key = `${overlay.title}\0${subtitle}\0${actionLabel}`;
    if (key === lastStatusKey) return;
    lastStatusKey = key;
    titleEl.textContent = overlay.title;
    subtitleEl.textContent = subtitle;
    subtitleEl.hidden = subtitle.length === 0;
    subtitleEl.style.display = subtitle.length === 0 ? 'none' : '';
    restartButton.textContent = actionLabel;
    statusEl.hidden = false;
    statusEl.style.display = 'flex';
    syncTouchUi();
  };

  // Первый рендер — живая сцена сразу видна под меню и готова к Snap
  let lastAlpha = 0;

  // Opt-in авторазрешение канваса (до 2560x1440) для игр, реализующих game.resize(w, h)
  const syncCanvasSize = (forceNotify: boolean, shouldRender: boolean): void => {
    if (!game.resize) return;
    let cssW = canvas.clientWidth;
    let cssH = canvas.clientHeight;
    if (cssW <= 0 || cssH <= 0) {
      const vw = window.innerWidth || width;
      const vh = window.innerHeight || height;
      if (vw / vh > width / height) {
        cssH = vh;
        cssW = vh * (width / height);
      } else {
        cssW = vw;
        cssH = vw * (height / width);
      }
    }
    const [nextW, nextH] = computeBackingSize(
      cssW,
      cssH,
      window.devicePixelRatio || 1,
      width,
      height,
    );
    const changed = nextW !== canvas.width || nextH !== canvas.height;
    if (!changed && !forceNotify) return;
    if (changed) {
      canvas.width = nextW;
      canvas.height = nextH;
    }
    game.resize(nextW, nextH);
    if (shouldRender) game.render(lastAlpha);
  };

  syncCanvasSize(true, false);
  game.render(lastAlpha);
  syncStatusOverlay();
  syncTouchUi();
  document.documentElement.dataset.pngReady = '1';
  document.documentElement.dataset.pngPaused = paused ? '1' : '0';

  const updatePointerCoords = (e: PointerEvent): void => {
    const rect = canvas.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) {
      input.pointerX = clamp01((e.clientX - rect.left) / rect.width);
      input.pointerY = clamp01((e.clientY - rect.top) / rect.height);
    }
  };

  let snapping = false;
  let rafId = 0;
  let lastTime = performance.now();
  let accumulator = 0;
  let destroyed = false;

  const tick = (now: number): void => {
    if (destroyed || paused) {
      rafId = 0;
      return;
    }
    if (!snapping) {
      const frameDt = Math.min(Math.max(0, (now - lastTime) / 1000), MAX_FRAME_DT);
      lastTime = now;
      accumulator += frameDt;
      while (accumulator >= FIXED_DT) {
        game.step(FIXED_DT, input);
        input.wheelDelta = 0;
        accumulator -= FIXED_DT;
      }
      lastAlpha = accumulator / FIXED_DT;
      game.render(lastAlpha);
      syncStatusOverlay();
    }
    rafId = requestAnimationFrame(tick);
  };

  const ensureLoopRunning = (): void => {
    if (destroyed || paused || rafId !== 0) return;
    lastTime = performance.now();
    accumulator = 0;
    rafId = requestAnimationFrame(tick);
  };

  const resume = (): void => {
    unlockAudio();
    if (!paused) return;
    paused = false;
    menuEl.hidden = true;
    menuEl.style.display = 'none';
    document.documentElement.dataset.pngPaused = '0';
    input.keysDown.clear();
    input.wheelDelta = 0;
    syncStatusOverlay();
    syncTouchUi();
    ensureLoopRunning();
  };

  const applyGameAction = (action: () => void): void => {
    unlockAudio();
    if (paused) {
      paused = false;
      menuEl.hidden = true;
      menuEl.style.display = 'none';
      document.documentElement.dataset.pngPaused = '0';
    }
    releaseAllTouchButtons();
    activeCanvasPointerId = null;
    input.keysDown.clear();
    input.pointerButtons = 0;
    input.wheelDelta = 0;
    accumulator = 0;
    lastAlpha = 0;
    lastTime = performance.now();
    action();
    game.render(0);
    syncStatusOverlay();
    syncTouchUi();
    ensureLoopRunning();
  };

  const restart = (): void => {
    applyGameAction(() => {
      if (game.onRestart) {
        game.onRestart();
      } else {
        game.loadDefaultState();
      }
    });
  };

  const triggerStatusAction = (): void => {
    applyGameAction(() => {
      if (game.onStatusAction) {
        game.onStatusAction();
      } else if (game.onRestart) {
        game.onRestart();
      } else {
        game.loadDefaultState();
      }
    });
  };

  const snap = async (): Promise<Uint8Array> => {
    if (snapping) {
      throw new Error('Snap already in progress');
    }
    snapping = true;
    snapButton.disabled = true;
    snapButton.textContent = 'Saving...';
    try {
      // Синхронный рендер прямо перед захватом; при HiDPI/2K даунскейлим в meta.resolution (960x540)
      game.render(lastAlpha);
      const capture = options?.captureRgb ?? captureCanvasRgb;
      const rgb = capture(canvas, width, height);
      const state = game.serializeState();
      const engineJs =
        document.getElementById(PNG_ENGINE_ELEMENT_ID)?.textContent ?? cachedEngineJs;

      const built = await buildPolyglotCartridge({
        width,
        height,
        rgb,
        gameId: game.meta.id,
        state,
        engineJs,
        extraFlags: PNGM_FLAG_QUICKSAVE,
        parseHtml: options?.parseHtml,
      });

      const filename = `${game.meta.id}-snap.png`;
      const download = options?.onSnapDownload ?? triggerBrowserDownload;
      download(built.bytes, filename);
      return built.bytes;
    } finally {
      snapping = false;
      lastTime = performance.now();
      snapButton.disabled = false;
      snapButton.textContent = 'Snap (F9)';
    }
  };

  const onKeyDown = (e: KeyboardEvent): void => {
    unlockAudio();
    if (e.code === 'F9') {
      e.preventDefault();
      if (!snapping) void snap();
      return;
    }
    if (e.code === 'KeyR' && !e.ctrlKey && !e.metaKey && !e.altKey && !isEditableTarget(e.target)) {
      e.preventDefault();
      restart();
      return;
    }
    if (paused) {
      if (e.code === 'Enter' || e.code === 'Space') {
        e.preventDefault();
        resume();
      }
      return;
    }
    if (
      !statusEl.hidden &&
      (e.code === 'Enter' || e.code === 'Space') &&
      !e.ctrlKey &&
      !e.metaKey &&
      !e.altKey &&
      !isEditableTarget(e.target)
    ) {
      e.preventDefault();
      triggerStatusAction();
      return;
    }
    input.keysDown.add(e.code);
  };

  const onKeyUp = (e: KeyboardEvent): void => {
    if (!activeTouchKeyCounts.has(e.code)) {
      input.keysDown.delete(e.code);
    }
  };

  const onBlur = (): void => {
    releaseAllTouchButtons();
    activeCanvasPointerId = null;
    input.keysDown.clear();
    input.pointerButtons = 0;
  };

  const onPointerDown = (e: PointerEvent): void => {
    unlockAudio();
    markTouchSeen(e);
    if (activeButtonPointers.has(e.pointerId)) return;
    if (e.pointerType === 'touch') e.preventDefault();
    if (activeCanvasPointerId === null || e.pointerType !== 'touch') {
      activeCanvasPointerId = e.pointerId;
      updatePointerCoords(e);
      input.pointerButtons = e.pointerType === 'touch' ? e.buttons || 1 : e.buttons;
    }
  };

  const onPointerMove = (e: PointerEvent): void => {
    if (activeButtonPointers.has(e.pointerId)) return;
    if (activeCanvasPointerId !== null && e.pointerId !== activeCanvasPointerId) return;
    updatePointerCoords(e);
    input.pointerButtons =
      e.pointerType === 'touch'
        ? activeCanvasPointerId === e.pointerId
          ? e.buttons || 1
          : 0
        : e.buttons;
  };

  const onPointerUp = (e: PointerEvent): void => {
    if (activeButtonPointers.has(e.pointerId)) {
      releaseTouchPointer(e.pointerId);
      return;
    }
    if (activeCanvasPointerId !== null && e.pointerId !== activeCanvasPointerId) return;
    if (e.pointerId === activeCanvasPointerId) {
      activeCanvasPointerId = null;
    }
    updatePointerCoords(e);
    input.pointerButtons = e.pointerType === 'touch' ? 0 : e.buttons;
  };

  const onWheel = (e: WheelEvent): void => {
    e.preventDefault();
    input.wheelDelta += e.deltaY;
  };

  const stopOverlayPointer = (e: Event): void => {
    if ('pointerType' in e) {
      markTouchSeen(e as PointerEvent);
    }
    e.stopPropagation();
  };

  const onSnapClick = (e: MouseEvent): void => {
    e.stopPropagation();
    unlockAudio();
    if (!snapping) void snap();
  };

  const onPlayClick = (e: MouseEvent): void => {
    e.stopPropagation();
    resume();
  };

  const onTouchToggleClick = (e: MouseEvent): void => {
    e.stopPropagation();
    setTouchUiEnabled(!isTouchUiEnabled());
  };

  const onRestartClick = (e: MouseEvent): void => {
    e.stopPropagation();
    triggerStatusAction();
  };

  // Подписки на виртуальные кнопки мультитач-оверлея
  const touchBtnCleanups: Array<() => void> = [];
  if (touchBuilt) {
    for (const { el, code } of touchBuilt.buttons) {
      const onBtnDown = (e: PointerEvent): void => {
        e.preventDefault();
        e.stopPropagation();
        unlockAudio();
        markTouchSeen(e);
        if (activeButtonPointers.has(e.pointerId)) return;
        try {
          el.setPointerCapture?.(e.pointerId);
        } catch {
          // Игнорируем в окружениях без поддержки pointer capture (например, синтетические события)
        }
        activeButtonPointers.set(e.pointerId, { code, el });
        activeTouchKeyCounts.set(code, (activeTouchKeyCounts.get(code) ?? 0) + 1);
        input.keysDown.add(code);
        setTouchBtnVisual(el, true);
      };
      const onBtnMove = (e: PointerEvent): void => {
        e.stopPropagation();
      };
      const onBtnUp = (e: PointerEvent): void => {
        e.preventDefault();
        e.stopPropagation();
        releaseTouchPointer(e.pointerId);
      };
      el.addEventListener('pointerdown', onBtnDown);
      el.addEventListener('pointermove', onBtnMove);
      el.addEventListener('pointerup', onBtnUp);
      el.addEventListener('pointercancel', onBtnUp);
      el.addEventListener('lostpointercapture', onBtnUp);
      touchBtnCleanups.push(() => {
        el.removeEventListener('pointerdown', onBtnDown);
        el.removeEventListener('pointermove', onBtnMove);
        el.removeEventListener('pointerup', onBtnUp);
        el.removeEventListener('pointercancel', onBtnUp);
        el.removeEventListener('lostpointercapture', onBtnUp);
      });
    }
  }

  const onWindowResize = (): void => {
    syncCanvasSize(false, true);
  };
  let resizeObserver: ResizeObserver | null = null;
  if (game.resize) {
    window.addEventListener('resize', onWindowResize);
    if (typeof ResizeObserver !== 'undefined') {
      resizeObserver = new ResizeObserver(() => {
        syncCanvasSize(false, true);
      });
      resizeObserver.observe(canvas);
    }
  }

  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);
  window.addEventListener('blur', onBlur);
  canvas.addEventListener('pointerdown', onPointerDown);
  window.addEventListener('pointermove', onPointerMove);
  window.addEventListener('pointerup', onPointerUp);
  window.addEventListener('pointercancel', onPointerUp);
  canvas.addEventListener('wheel', onWheel, { passive: false });
  snapButton.addEventListener('pointerdown', stopOverlayPointer);
  snapButton.addEventListener('click', onSnapClick);
  menuEl.addEventListener('pointerdown', stopOverlayPointer);
  playButton.addEventListener('click', onPlayClick);
  touchToggleButton?.addEventListener('click', onTouchToggleClick);
  statusEl.addEventListener('pointerdown', stopOverlayPointer);
  restartButton.addEventListener('click', onRestartClick);

  // 8. Ручной шаг (для unit-тестов) и автозапуск при autoStart: true
  const stepOnce = (): void => {
    game.step(FIXED_DT, input);
    input.wheelDelta = 0;
    lastAlpha = 0;
    game.render(0);
    syncStatusOverlay();
  };

  if (!paused) {
    ensureLoopRunning();
  }

  const destroy = (): void => {
    if (destroyed) return;
    destroyed = true;
    if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = 0;
    }
    releaseAllTouchButtons();
    for (const off of touchBtnCleanups) off();
    if (game.resize) {
      window.removeEventListener('resize', onWindowResize);
      resizeObserver?.disconnect();
      resizeObserver = null;
    }
    window.removeEventListener('keydown', onKeyDown);
    window.removeEventListener('keyup', onKeyUp);
    window.removeEventListener('blur', onBlur);
    canvas.removeEventListener('pointerdown', onPointerDown);
    window.removeEventListener('pointermove', onPointerMove);
    window.removeEventListener('pointerup', onPointerUp);
    window.removeEventListener('pointercancel', onPointerUp);
    canvas.removeEventListener('wheel', onWheel);
    snapButton.removeEventListener('pointerdown', stopOverlayPointer);
    snapButton.removeEventListener('click', onSnapClick);
    menuEl.removeEventListener('pointerdown', stopOverlayPointer);
    playButton.removeEventListener('click', onPlayClick);
    touchToggleButton?.removeEventListener('click', onTouchToggleClick);
    statusEl.removeEventListener('pointerdown', stopOverlayPointer);
    restartButton.removeEventListener('click', onRestartClick);
    if (audio) void audio.close().catch(() => {});
  };

  return {
    canvas,
    snapButton,
    menuEl,
    playButton,
    statusEl,
    restartButton,
    touchControlsEl,
    touchToggleButton,
    input,
    isPaused: () => paused,
    isTouchUiEnabled,
    setTouchUiEnabled,
    resume,
    restart,
    triggerStatusAction,
    stepOnce,
    snap,
    destroy,
  };
}
