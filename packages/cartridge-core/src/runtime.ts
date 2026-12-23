/**
 * Автономный рантайм внутри PNG/HTML-картриджа: очистка DOM от мусорных байт PNG,
 * загрузка состояния из #png-state, стартовое меню-туториал на паузе (#png-menu / #png-play),
 * баннер Game Over / Victory (#png-status / #png-restart + KeyR), цикл fixed-timestep (1/60),
 * сбор InputSnapshot и Quine-пересохранение (Snap / F9).
 * Источник требований: docs/SPEC.md §3.3, §3.5 и docs/tasks/14-runtime-menu-restart.md.
 */

import { PNGM_FLAG_QUICKSAVE, decodePnGmPayload, rgbaToRgb } from './png-codec';
import {
  PNG_ENGINE_ELEMENT_ID,
  PNG_STATE_ELEMENT_ID,
  base64ToBytes,
  buildPolyglotCartridge,
  type HtmlParser,
} from './polyglot';
import type { CartridgeGame, CartridgeStatusOverlay, InputSnapshot } from './types';

export const FIXED_DT = 1 / 60;
const MAX_FRAME_DT = 0.1;

export const PNG_CANVAS_ELEMENT_ID = 'png-canvas';
export const PNG_SNAP_BUTTON_ID = 'png-snap';
export const PNG_MENU_ELEMENT_ID = 'png-menu';
export const PNG_PLAY_BUTTON_ID = 'png-play';
export const PNG_STATUS_ELEMENT_ID = 'png-status';
export const PNG_RESTART_BUTTON_ID = 'png-restart';

export interface BootCartridgeOptions {
  /** Сразу запускать симуляцию без стартового меню-паузы (по умолчанию false в картридже). */
  autoStart?: boolean;
  /** Переопределить захват RGB-пикселей с канваса (для headless/unit-тестов). */
  captureRgb?: (canvas: HTMLCanvasElement) => Uint8Array;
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
  readonly input: InputSnapshot;
  /** Возвращает true, пока открыто стартовое меню и симуляция на паузе. */
  isPaused(): boolean;
  /** Закрывает стартовое меню и запускает симуляцию. */
  resume(): void;
  /** Сбрасывает игру (`onRestart` или `loadDefaultState`), скрывает оверлеи и продолжает симуляцию. */
  restart(): void;
  /** Выполняет действие статус-баннера (`onStatusAction` → `onRestart` → `loadDefaultState`). */
  triggerStatusAction(): void;
  /** Делает один фиксированный шаг симуляции вручную (удобно для тестов). */
  stepOnce(): void;
  /** Запускает Quine-пересохранение текущего кадра и состояния в новый .png-картридж. */
  snap(): Promise<Uint8Array>;
  /** Останавливает цикл и снимает обработчики событий. */
  destroy(): void;
}

/**
 * Снимает свежие пиксели с WebGL2 / WebGL / 2D-канваса и конвертирует RGBA -> RGB (без альфы).
 * Вызывать синхронно сразу после `game.render(alpha)`!
 */
export function captureCanvasRgb(canvas: HTMLCanvasElement): Uint8Array {
  const width = canvas.width;
  const height = canvas.height;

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

const OVERLAY_BACKDROP_CSS =
  'position:fixed;inset:0;z-index:20;display:flex;align-items:center;justify-content:center;padding:16px;box-sizing:border-box;background:rgba(7,10,16,0.52);backdrop-filter:blur(3px);font-family:system-ui,-apple-system,sans-serif;color:#f3f5f8';
const CARD_CSS =
  'max-width:460px;width:100%;padding:22px 24px;border-radius:12px;border:1px solid rgba(255,255,255,0.18);background:rgba(13,17,25,0.9);box-shadow:0 18px 48px rgba(0,0,0,0.55);text-align:left;box-sizing:border-box';
const PRIMARY_BTN_CSS =
  'display:inline-flex;align-items:center;justify-content:center;padding:10px 22px;border:none;border-radius:8px;background:#f59e0b;color:#11161f;font:700 14px/1.2 system-ui,-apple-system,sans-serif;cursor:pointer';

function createStartMenu(
  game: CartridgeGame,
  isSavedState: boolean,
): { menuEl: HTMLDivElement; playButton: HTMLButtonElement } {
  const menuEl = document.createElement('div');
  menuEl.id = PNG_MENU_ELEMENT_ID;
  menuEl.setAttribute('role', 'dialog');
  menuEl.setAttribute('aria-modal', 'true');
  menuEl.style.cssText = OVERLAY_BACKDROP_CSS;

  const card = document.createElement('div');
  card.style.cssText = CARD_CSS;

  const header = document.createElement('div');
  header.style.cssText =
    'display:flex;align-items:center;justify-content:space-between;gap:10px;margin-bottom:12px';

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
  body.style.cssText = 'margin:0 0 14px;font-size:13px;line-height:1.5;color:#d6dce6';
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
    'margin:0 0 16px;padding-top:10px;border-top:1px solid rgba(255,255,255,0.12);font:500 12px/1.3 system-ui,-apple-system,sans-serif;color:#9aa6b8';
  card.appendChild(hotkeys);

  const playButton = document.createElement('button');
  playButton.id = PNG_PLAY_BUTTON_ID;
  playButton.type = 'button';
  playButton.setAttribute('data-png-play', '');
  playButton.textContent = isSavedState ? 'Resume' : 'Play';
  playButton.style.cssText = PRIMARY_BTN_CSS;
  card.appendChild(playButton);

  menuEl.appendChild(card);
  return { menuEl, playButton };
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

/**
 * Точка входа картриджа: очищает DOM от бинарного текста PNG, инициализирует канвас и игру,
 * восстанавливает состояние из `#png-state`, показывает стартовое меню на паузе (если `!autoStart`),
 * запускает цикл fixed-timestep (1/60), единый баннер статуса (`getStatusOverlay`) и `Snap`/`F9`.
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
  }

  // 2. Очищаем document.body от мусорных текстовых и случайных узлов PNG
  document.title = game.meta.title;
  document.documentElement.style.cssText = 'margin:0;height:100%;overflow:hidden;background:#000';
  document.body.replaceChildren();
  document.body.style.cssText =
    'margin:0;width:100%;height:100%;overflow:hidden;background:#000;display:flex;align-items:center;justify-content:center;position:relative;user-select:none';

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
    'position:fixed;top:10px;right:10px;z-index:30;padding:6px 12px;border:1px solid rgba(255,255,255,0.28);border-radius:6px;background:rgba(12,14,18,0.78);color:#f4f6f8;font:600 12px/1.2 system-ui,sans-serif;cursor:pointer;backdrop-filter:blur(4px)';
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

  // 6. Создаём стартовое меню (#png-menu) и баннер статуса (#png-status)
  const autoStart = options?.autoStart ?? false;
  let paused = !autoStart;
  const { menuEl, playButton } = createStartMenu(game, isSavedState);
  if (!paused) {
    menuEl.hidden = true;
    menuEl.style.display = 'none';
  }
  document.body.appendChild(menuEl);

  const { statusEl, titleEl, subtitleEl, restartButton } = createStatusBanner();
  document.body.appendChild(statusEl);

  let lastStatusKey = '';
  const syncStatusOverlay = (): void => {
    const overlay: CartridgeStatusOverlay | null =
      !paused && game.getStatusOverlay ? game.getStatusOverlay() : null;
    if (!overlay) {
      if (lastStatusKey !== '') {
        lastStatusKey = '';
        statusEl.hidden = true;
        statusEl.style.display = 'none';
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
  };

  // Первый рендер — живая сцена сразу видна под меню и готова к Snap
  let lastAlpha = 0;
  game.render(lastAlpha);
  syncStatusOverlay();
  document.documentElement.dataset.pngReady = '1';
  document.documentElement.dataset.pngPaused = paused ? '1' : '0';

  // 7. Сбор InputSnapshot
  const input: InputSnapshot = {
    keysDown: new Set<string>(),
    pointerX: 0.5,
    pointerY: 0.5,
    pointerButtons: 0,
    wheelDelta: 0,
  };

  const updatePointer = (e: PointerEvent): void => {
    const rect = canvas.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) {
      input.pointerX = clamp01((e.clientX - rect.left) / rect.width);
      input.pointerY = clamp01((e.clientY - rect.top) / rect.height);
    }
    input.pointerButtons = e.buttons;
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
    input.keysDown.clear();
    input.wheelDelta = 0;
    accumulator = 0;
    lastAlpha = 0;
    lastTime = performance.now();
    action();
    game.render(0);
    syncStatusOverlay();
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
      // Синхронный рендер прямо перед readPixels гарантирует чистый непустой <canvas>
      game.render(lastAlpha);
      const capture = options?.captureRgb ?? captureCanvasRgb;
      const rgb = capture(canvas);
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
    input.keysDown.delete(e.code);
  };

  const onBlur = (): void => {
    input.keysDown.clear();
    input.pointerButtons = 0;
  };

  const onPointerDown = (e: PointerEvent): void => {
    unlockAudio();
    updatePointer(e);
  };

  const onPointerMove = (e: PointerEvent): void => {
    updatePointer(e);
  };

  const onPointerUp = (e: PointerEvent): void => {
    updatePointer(e);
  };

  const onWheel = (e: WheelEvent): void => {
    e.preventDefault();
    input.wheelDelta += e.deltaY;
  };

  const stopOverlayPointer = (e: Event): void => {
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

  const onRestartClick = (e: MouseEvent): void => {
    e.stopPropagation();
    triggerStatusAction();
  };

  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);
  window.addEventListener('blur', onBlur);
  canvas.addEventListener('pointerdown', onPointerDown);
  window.addEventListener('pointermove', onPointerMove);
  window.addEventListener('pointerup', onPointerUp);
  canvas.addEventListener('wheel', onWheel, { passive: false });
  snapButton.addEventListener('pointerdown', stopOverlayPointer);
  snapButton.addEventListener('click', onSnapClick);
  menuEl.addEventListener('pointerdown', stopOverlayPointer);
  playButton.addEventListener('click', onPlayClick);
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
    window.removeEventListener('keydown', onKeyDown);
    window.removeEventListener('keyup', onKeyUp);
    window.removeEventListener('blur', onBlur);
    canvas.removeEventListener('pointerdown', onPointerDown);
    window.removeEventListener('pointermove', onPointerMove);
    window.removeEventListener('pointerup', onPointerUp);
    canvas.removeEventListener('wheel', onWheel);
    snapButton.removeEventListener('pointerdown', stopOverlayPointer);
    snapButton.removeEventListener('click', onSnapClick);
    menuEl.removeEventListener('pointerdown', stopOverlayPointer);
    playButton.removeEventListener('click', onPlayClick);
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
    input,
    isPaused: () => paused,
    resume,
    restart,
    triggerStatusAction,
    stepOnce,
    snap,
    destroy,
  };
}
