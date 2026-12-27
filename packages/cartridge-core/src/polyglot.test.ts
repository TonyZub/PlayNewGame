// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import {
  BitReader,
  BitWriter,
  FIXED_DT,
  HTML_RESET_GUARD,
  MAX_DYNAMIC_HEIGHT,
  MAX_DYNAMIC_WIDTH,
  PNGM_FLAG_QUICKSAVE,
  PNG_CANVAS_ELEMENT_ID,
  PNG_ENGINE_ELEMENT_ID,
  PNG_MENU_ELEMENT_ID,
  PNG_PLAY_BUTTON_ID,
  PNG_RESTART_BUTTON_ID,
  PNG_SNAP_BUTTON_ID,
  PNG_STATE_ELEMENT_ID,
  PNG_STATUS_ELEMENT_ID,
  PNG_TOUCH_CONTROLS_ID,
  PNG_TOUCH_TOGGLE_ID,
  base64ToBytes,
  bootCartridge,
  buildPolyglotCartridge,
  buildPolyglotTail,
  bytesToBase64,
  captureCanvasRgb,
  computeBackingSize,
  decodePng,
  deflate,
  escapeInlineScript,
  fnv1a32,
  mulberry32,
  parsePolyglot,
  verifyPolyglotHtml,
  type CartridgeGame,
  type CartridgeStatusOverlay,
  type InputSnapshot,
  type TouchControlProfile,
} from '@playnewgame/cartridge-core';

const ascii = (s: string): Uint8Array => Uint8Array.from(s, (ch) => ch.charCodeAt(0));

/** Собирает валидный несжатый zlib stored block (RFC 1950/1951), сохраняющий сырые байты дословно в IDAT. */
function makeStoredZlib(raw: Uint8Array): Uint8Array {
  const len = raw.length;
  if (len > 0xffff) throw new RangeError('Test helper supports <= 65535 bytes');
  let s1 = 1;
  let s2 = 0;
  for (let i = 0; i < len; i++) {
    s1 = (s1 + raw[i]) % 65521;
    s2 = (s2 + s1) % 65521;
  }
  const adler = ((s2 << 16) | s1) >>> 0;
  const out = new Uint8Array(2 + 5 + len + 4);
  out[0] = 0x78; // CMF: deflate, 32K window
  out[1] = 0x01; // FLG: no dict, check bits valid (0x7801 % 31 === 0)
  out[2] = 0x01; // BFINAL=1, BTYPE=00 (uncompressed stored block)
  out[3] = len & 0xff;
  out[4] = (len >>> 8) & 0xff;
  out[5] = ~len & 0xff;
  out[6] = (~len >>> 8) & 0xff;
  out.set(raw, 7);
  out[7 + len] = (adler >>> 24) & 0xff;
  out[8 + len] = (adler >>> 16) & 0xff;
  out[9 + len] = (adler >>> 8) & 0xff;
  out[10 + len] = adler & 0xff;
  return out;
}

function makeRgb(width: number, height: number, seed = 101): Uint8Array {
  const rng = mulberry32(seed);
  const rgb = new Uint8Array(width * height * 3);
  for (let i = 0; i < rgb.length; i++) rgb[i] = rng.int(0, 255);
  return rgb;
}

/** Создаёт синтетический IDAT, буквально содержащий заданную ASCII-последовательность в валидном zlib-блоке. */
function makeBreakingIdat(scanlines: Uint8Array, injection: string): Uint8Array {
  const mutated = scanlines.slice();
  const payload = ascii(injection);
  // Кладём ASCII-последовательность поверх байт строки (с сохранением filter byte = 0)
  mutated[0] = 0;
  mutated.set(payload.subarray(0, Math.min(payload.length, mutated.length - 1)), 1);
  return makeStoredZlib(mutated);
}

describe('Base64, Reset Guard & inline script escaping', () => {
  it('round-trips Base64 for empty, full-byte-range, and >64KB buffers', () => {
    expect(bytesToBase64(new Uint8Array(0))).toBe('');
    expect(base64ToBytes('')).toEqual(new Uint8Array(0));

    const allBytes = Uint8Array.from({ length: 256 }, (_, i) => i);
    expect(base64ToBytes(bytesToBase64(allBytes))).toEqual(allBytes);

    const large = makeRgb(160, 160, 55); // 76 800 байт (> 64 КБ, проверяем отсутствие stack overflow)
    const roundTripped = base64ToBytes(bytesToBase64(large));
    expect(roundTripped.length).toBe(large.length);
    let diff = 0;
    for (let i = 0; i < large.length; i++) if (roundTripped[i] !== large[i]) diff++;
    expect(diff).toBe(0);
  });

  it('builds exact HTML Reset Guard and tail from docs/SPEC.md §3.4 and escapes closing script tags', () => {
    const closeScript = ['</', 'script>'].join('');
    expect(HTML_RESET_GUARD).toBe(`-->"'>${closeScript}</style></textarea></title></xmp>`);

    const rawJs = `const tag="${closeScript}";\r\nconst up="${closeScript.toUpperCase()}";const ru="Привет…";`;
    const escaped = escapeInlineScript(rawJs);
    expect(escaped).not.toMatch(new RegExp('<(/script)', 'i'));
    expect(escaped).not.toContain('\r');
    expect(escapeInlineScript(escaped)).toBe(escaped); // идемпотентность

    const tail = buildPolyglotTail('AAAA', rawJs);
    expect(tail.tailText.startsWith(HTML_RESET_GUARD)).toBe(true);
    expect(tail.tailText).toContain(
      `<script id="${PNG_STATE_ELEMENT_ID}" type="text/plain">AAAA${closeScript}`,
    );
    expect(tail.tailText).toContain(
      `<script id="${PNG_ENGINE_ELEMENT_ID}">${escaped}${closeScript}`,
    );
  });
});

describe('Polyglot assembly, parser & IDAT DOMParser sanitizer', () => {
  it('builds and parses a valid PNG/HTML polyglot with byte-exact #png-state and #png-engine', async () => {
    const width = 32;
    const height = 18;
    const rgb = makeRgb(width, height, 42);
    const state = new Uint8Array([1, 2, 3, 4, 5, 250, 251, 252]);
    const engineJs = 'window.__pngBooted=true;console.log("ok…Привет");';

    const built = await buildPolyglotCartridge({
      width,
      height,
      rgb,
      gameId: 'lamplight-pursuit',
      state,
      engineJs,
    });

    expect(built.attempts).toBe(0);
    expect(built.bytes.length).toBe(built.pngBytesLength + built.tailBytesLength);

    // 1. Валидный PNG + CRC32 + IHDR ↔ IDAT + pnGm
    const decoded = await decodePng(built.bytes);
    expect(decoded.width).toBe(width);
    expect(decoded.height).toBe(height);
    expect(decoded.rgb).toEqual(rgb);
    expect(decoded.pnGm?.gameIdHash).toBe(fnv1a32('lamplight-pursuit'));
    expect(decoded.pnGm?.state).toEqual(state);

    // 2. HTML5 DOMParser побайтово совпадает по #png-state и #png-engine
    const htmlCheck = verifyPolyglotHtml(built.bytes, built.stateBase64, built.engineJs);
    expect(htmlCheck).toEqual({ ok: true });

    // 3. Парсер полиглота извлекает чанки, зеркало и разбивку бюджета
    const parsed = await parsePolyglot(built.bytes);
    expect(parsed.hasResetGuard).toBe(true);
    expect(parsed.htmlValid).toBe(true);
    expect(parsed.mirrorMatchesPnGm).toBe(true);
    expect(parsed.mirrorState?.state).toEqual(state);
    expect(parsed.engineJs).toBe(engineJs);
    expect(parsed.sections.totalBytes).toBe(built.bytes.length);
    expect(
      parsed.sections.signatureBytes +
        parsed.sections.ihdrBytes +
        parsed.sections.idatBytes +
        parsed.sections.pnGmBytes +
        parsed.sections.iendBytes +
        parsed.sections.otherChunkBytes +
        parsed.sections.tailBytes,
    ).toBe(built.bytes.length);
  });

  it('sanitizes synthetic IDAT containing <plaintext> within <= 32 attempts by flipping LSB of (0,0) blue', async () => {
    const width = 24;
    const height = 8;
    const rgb = makeRgb(width, height, 7);
    const originalRgb = rgb.slice();
    const state = new Uint8Array([9, 8, 7, 6]);
    const engineJs = 'const answer=42;';

    const built = await buildPolyglotCartridge({
      width,
      height,
      rgb,
      gameId: 'test',
      state,
      engineJs,
      encodeIdat: async (scanlines, attempt) => {
        if (attempt === 0) return makeBreakingIdat(scanlines, '<plaintext>swallows everything');
        return deflate(scanlines);
      },
    });

    // Исходный буфер rgb вызывающего кода не мутирован
    expect(rgb).toEqual(originalRgb);
    expect(built.attempts).toBe(1);

    // Декодированный PNG отличается ровно на 1 младший бит синего канала пикселя (0, 0)
    const decoded = await decodePng(built.bytes);
    const expectedRgb = originalRgb.slice();
    expectedRgb[2] ^= 1;
    expect(decoded.rgb).toEqual(expectedRgb);

    // Побайтовое совпадение #png-state и #png-engine после санитайзинга
    expect(verifyPolyglotHtml(built.bytes, built.stateBase64, built.engineJs)).toEqual({
      ok: true,
    });
  });

  it('neutralizes <!-- via Reset Guard and sanitizes stray <script>, </script> in engine, <noscript>, and <img src>', async () => {
    const width = 24;
    const height = 8;
    const rgb = makeRgb(width, height, 19);
    const state = new Uint8Array([11, 22, 33]);
    const closeScript = ['</', 'script>'].join('');
    const engineJs = `const s="${closeScript}";window.__ok=1;`;

    // 1. Одиночный `<!--` в IDAT закрывается Reset Guard'ом (`-->`) с первой попытки
    const commentBuilt = await buildPolyglotCartridge({
      width,
      height,
      rgb,
      gameId: 'test',
      state,
      engineJs,
      encodeIdat: async (scanlines, attempt) => {
        if (attempt === 0) return makeBreakingIdat(scanlines, '<!-- unclosed png comment');
        return deflate(scanlines);
      },
    });
    expect(commentBuilt.attempts).toBe(0);
    expect(
      verifyPolyglotHtml(commentBuilt.bytes, commentBuilt.stateBase64, commentBuilt.engineJs),
    ).toEqual({
      ok: true,
    });

    // 2. Случайный <script> + </script> в IDAT, <noscript>, <img src=x> ловятся санитайзером и чинятся
    const breakingInjections = [
      `<script>syntax error ( ${closeScript}`,
      '<noscript>',
      '<img src="broken">',
      '<svg><desc>',
    ];

    for (const injection of breakingInjections) {
      const fixed = await buildPolyglotCartridge({
        width,
        height,
        rgb,
        gameId: 'test',
        state,
        engineJs,
        encodeIdat: async (scanlines, attempt) => {
          if (attempt === 0) return makeBreakingIdat(scanlines, injection);
          return deflate(scanlines);
        },
      });
      expect(fixed.attempts).toBe(1);
      expect(verifyPolyglotHtml(fixed.bytes, fixed.stateBase64, fixed.engineJs)).toEqual({
        ok: true,
      });
    }
  });

  it('retries multiple pixels across (x, 0) and fails cleanly when maxAttempts (32) is exceeded', async () => {
    const width = 16;
    const height = 4;
    const rgb = makeRgb(width, height, 303);

    const multiRetry = await buildPolyglotCartridge({
      width,
      height,
      rgb,
      gameId: 'test',
      state: new Uint8Array([5]),
      engineJs: '1+1',
      encodeIdat: async (scanlines, attempt) => {
        if (attempt < 3) return makeBreakingIdat(scanlines, '<plaintext>');
        return deflate(scanlines);
      },
    });
    expect(multiRetry.attempts).toBe(3);

    const decoded = await decodePng(multiRetry.bytes);
    const expectedRgb = rgb.slice();
    expectedRgb[0 * 3 + 2] ^= 1;
    expectedRgb[1 * 3 + 2] ^= 1;
    expectedRgb[2 * 3 + 2] ^= 1;
    expect(decoded.rgb).toEqual(expectedRgb);

    await expect(
      buildPolyglotCartridge({
        width,
        height,
        rgb,
        gameId: 'test',
        state: new Uint8Array([5]),
        engineJs: '1+1',
        encodeIdat: async (scanlines) => makeBreakingIdat(scanlines, '<plaintext>'),
      }),
    ).rejects.toThrow(/IDAT sanitizer failed after 32 attempts/);
  });
});

describe('Autonomous runtime & Quine snap cycle (runtime.ts)', () => {
  let cleanup: (() => void) | null = null;

  afterEach(() => {
    cleanup?.();
    cleanup = null;
    document.head.replaceChildren();
    document.body.replaceChildren();
    delete document.documentElement.dataset.pngReady;
    delete document.documentElement.dataset.pngPaused;
    delete document.documentElement.dataset.pngTouch;
  });

  function createMiniGame(): {
    game: CartridgeGame;
    getState: () => { tick: number; x: number; renderCount: number };
    setOverlay: (next: CartridgeStatusOverlay | null) => void;
  } {
    let tick = 0;
    let x = 0;
    let renderCount = 0;
    let overlay: CartridgeStatusOverlay | null = null;
    const rng = mulberry32(1234);

    const game: CartridgeGame = {
      meta: {
        id: 'test',
        title: 'Mini Quine Test',
        version: 1,
        resolution: [16, 12],
        controlsHint: 'ArrowRight to move',
        tutorial: 'Reach the beacon.\nAvoid shadows and collect oil.',
      },
      init() {
        // jsdom без WebGL2
      },
      loadDefaultState() {
        tick = 1;
        x = 5;
        overlay = null;
        rng.state = 1234;
      },
      step(dt: number, input: InputSnapshot) {
        expect(dt).toBeCloseTo(FIXED_DT, 8);
        tick += 1;
        const move = input.keysDown.has('ArrowRight') ? 2 : 1;
        x += move + (rng.int(0, 1) > 0 ? 1 : 0);
      },
      render() {
        renderCount += 1;
      },
      serializeState(): Uint8Array {
        const w = new BitWriter();
        w.writeBits(tick, 16);
        w.writeSigned(x, 16);
        w.writeBits(rng.state, 32);
        return w.toUint8Array();
      },
      deserializeState(bytes: Uint8Array) {
        const r = new BitReader(bytes);
        tick = r.readBits(16);
        x = r.readSigned(16);
        rng.state = r.readBits(32);
      },
      getStatusOverlay() {
        return overlay;
      },
    };
    return {
      game,
      getState: () => ({ tick, x, renderCount }),
      setOverlay: (next) => {
        overlay = next;
      },
    };
  }

  it('clears PNG garbage DOM, restores #png-state, shows Saved state menu, and produces a valid Quine generation 2 cartridge', async () => {
    const initialRgb = makeRgb(16, 12, 11);
    const snapRgb = makeRgb(16, 12, 22);
    const engineJs = '/*quine-engine-v1*/console.info("boot");';

    // Собираем картридж 1-го поколения с не-дефолтным стейтом (tick=10, x=50)
    const w0 = new BitWriter();
    w0.writeBits(10, 16);
    w0.writeSigned(50, 16);
    w0.writeBits(0xabcdef01, 32);
    const cart1 = await buildPolyglotCartridge({
      width: 16,
      height: 12,
      rgb: initialRgb,
      gameId: 'test',
      state: w0.toUint8Array(),
      engineJs,
    });

    // Имитируем открытие cart1.png как .html в браузере (с мусорными байтами PNG в body)
    const latin1 = new TextDecoder('iso-8859-1').decode(cart1.bytes);
    const parsedDoc = new DOMParser().parseFromString(latin1, 'text/html');
    document.head.replaceChildren(...Array.from(parsedDoc.head.childNodes));
    document.body.replaceChildren(...Array.from(parsedDoc.body.childNodes));
    expect(document.body.textContent).toContain('PNG');

    const downloads: Array<{ bytes: Uint8Array; filename: string }> = [];
    const { game, getState } = createMiniGame();

    const handle = await bootCartridge(game, {
      captureRgb: () => snapRgb,
      onSnapDownload: (bytes, filename) => downloads.push({ bytes, filename }),
    });
    cleanup = () => handle.destroy();

    // Мусорные байты PNG удалены, канвас, меню и кнопка Snap созданы, флаг готовности выставлен
    expect(document.body.textContent).not.toContain('PNG');
    expect(document.getElementById(PNG_CANVAS_ELEMENT_ID)).toBe(handle.canvas);
    expect(document.getElementById(PNG_SNAP_BUTTON_ID)).toBe(handle.snapButton);
    expect(document.getElementById(PNG_MENU_ELEMENT_ID)).toBe(handle.menuEl);
    expect(document.getElementById(PNG_PLAY_BUTTON_ID)).toBe(handle.playButton);
    expect(document.querySelector('[data-png-snap]')).toBe(handle.snapButton);
    expect(document.documentElement.dataset.pngReady).toBe('1');
    expect(document.documentElement.dataset.pngPaused).toBe('1');
    expect(document.getElementById(PNG_STATE_ELEMENT_ID)?.textContent).toBe(cart1.stateBase64);
    expect(document.getElementById(PNG_ENGINE_ELEMENT_ID)?.textContent).toBe(engineJs);

    // По умолчанию старт на паузе; квиксейв показывает бейдж "Saved state" и кнопку "Resume"
    expect(handle.isPaused()).toBe(true);
    expect(handle.menuEl.hidden).toBe(false);
    expect(handle.menuEl.querySelector('[data-png-saved]')?.textContent).toBe('Saved state');
    expect(handle.playButton.textContent).toBe('Resume');
    expect(handle.menuEl.textContent).toContain('Reach the beacon.');
    expect(getState().renderCount).toBeGreaterThanOrEqual(1);

    // Пока меню открыто, игровые клавиши не попадают в input.keysDown
    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'ArrowRight' }));
    expect(handle.input.keysDown.has('ArrowRight')).toBe(false);

    // Состояние восстановлено из #png-state
    expect(getState().tick).toBe(10);
    expect(getState().x).toBe(50);

    // Клик по #png-play закрывает меню и снимает паузу
    handle.playButton.click();
    expect(handle.isPaused()).toBe(false);
    expect(handle.menuEl.hidden).toBe(true);
    expect(document.documentElement.dataset.pngPaused).toBe('0');

    // Симулируем ввод клавиши и шаг симуляции
    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'ArrowRight' }));
    handle.stepOnce();
    window.dispatchEvent(new KeyboardEvent('keyup', { code: 'ArrowRight' }));
    expect(getState().tick).toBe(11);
    expect(getState().x).toBeGreaterThanOrEqual(52);

    // Quine Snap → поколение 2 (test-snap.png) с флагом PNGM_FLAG_QUICKSAVE
    const cart2Bytes = await handle.snap();
    expect(downloads).toHaveLength(1);
    expect(downloads[0].filename).toBe('test-snap.png');
    expect(downloads[0].bytes).toBe(cart2Bytes);

    // Проверяем, что картридж 2-го поколения полностью валиден как PNG и как HTML-полиглот
    const decoded2 = await decodePng(cart2Bytes);
    expect(decoded2.width).toBe(16);
    expect(decoded2.height).toBe(12);
    expect(decoded2.rgb).toEqual(snapRgb);
    expect(decoded2.pnGm?.state).toEqual(game.serializeState());
    expect((decoded2.pnGm?.flags ?? 0) & PNGM_FLAG_QUICKSAVE).toBe(PNGM_FLAG_QUICKSAVE);

    const parsed2 = await parsePolyglot(cart2Bytes);
    expect(parsed2.hasResetGuard).toBe(true);
    expect(parsed2.htmlValid).toBe(true);
    expect(parsed2.mirrorMatchesPnGm).toBe(true);
    expect(parsed2.engineJs).toBe(engineJs);
  });

  it('shows Play menu for fresh start, closes on Space/Enter without leaking key, and allows Snap while paused', async () => {
    const downloads: Array<{ bytes: Uint8Array; filename: string }> = [];
    const { game, getState } = createMiniGame();
    const handle = await bootCartridge(game, {
      captureRgb: () => makeRgb(16, 12, 3),
      onSnapDownload: (bytes, filename) => downloads.push({ bytes, filename }),
    });
    cleanup = () => handle.destroy();

    expect(getState().tick).toBe(1);
    expect(getState().x).toBe(5);
    expect(document.documentElement.dataset.pngReady).toBe('1');
    expect(handle.isPaused()).toBe(true);
    expect(handle.menuEl.hidden).toBe(false);
    expect(handle.menuEl.querySelector('[data-png-saved]')).toBeNull();
    expect(handle.playButton.textContent).toBe('Play');

    // Триггер Snap по F9 и кнопке #png-snap работает прямо на паузе
    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'F9', cancelable: true }));
    await new Promise((r) => setTimeout(r, 80));
    expect(downloads).toHaveLength(1);
    expect(downloads[0].filename).toBe('test-snap.png');

    handle.snapButton.click();
    await new Promise((r) => setTimeout(r, 80));
    expect(downloads).toHaveLength(2);
    expect(downloads[1].filename).toBe('test-snap.png');

    // Space закрывает меню и НЕ протекает в input.keysDown
    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Space', cancelable: true }));
    expect(handle.isPaused()).toBe(false);
    expect(handle.menuEl.hidden).toBe(true);
    expect(handle.input.keysDown.has('Space')).toBe(false);
  });

  it('renders #png-status banner from getStatusOverlay() and resets on #png-restart click and KeyR', async () => {
    const { game, getState, setOverlay } = createMiniGame();
    const handle = await bootCartridge(game, {
      autoStart: true,
      captureRgb: () => makeRgb(16, 12, 5),
      onSnapDownload: () => {},
    });
    cleanup = () => handle.destroy();

    // При autoStart: true стартовое меню сразу скрыто
    expect(handle.isPaused()).toBe(false);
    expect(handle.menuEl.hidden).toBe(true);
    expect(document.getElementById(PNG_STATUS_ELEMENT_ID)).toBe(handle.statusEl);
    expect(document.getElementById(PNG_RESTART_BUTTON_ID)).toBe(handle.restartButton);
    expect(handle.statusEl.hidden).toBe(true);

    // Продвигаем игру и имитируем Game Over
    handle.stepOnce();
    handle.stepOnce();
    expect(getState().tick).toBe(3);

    setOverlay({
      title: 'Caught in the Dark',
      subtitle: 'Aim your lantern to hold them back.',
      actionLabel: 'Try Again (R)',
    });
    handle.stepOnce();

    expect(handle.statusEl.hidden).toBe(false);
    expect(handle.statusEl.querySelector('[data-png-status-title]')?.textContent).toBe(
      'Caught in the Dark',
    );
    expect(handle.statusEl.querySelector('[data-png-status-subtitle]')?.textContent).toBe(
      'Aim your lantern to hold them back.',
    );
    expect(handle.restartButton.textContent).toBe('Try Again (R)');

    // Клик по #png-restart сбрасывает игру в стартовое состояние и скрывает баннер
    const rendersBefore = getState().renderCount;
    handle.restartButton.click();
    expect(getState().tick).toBe(1);
    expect(getState().x).toBe(5);
    expect(getState().renderCount).toBeGreaterThan(rendersBefore);
    expect(handle.statusEl.hidden).toBe(true);

    // Снова вызываем баннер (победа) и проверяем, что Ctrl+R не перехватывается, а KeyR сбрасывает
    handle.stepOnce();
    setOverlay({ title: 'Beacon Lit!' });
    handle.stepOnce();
    expect(handle.statusEl.hidden).toBe(false);
    expect(handle.restartButton.textContent).toBe('Restart (R)');

    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyR', ctrlKey: true }));
    expect(handle.statusEl.hidden).toBe(false);

    // KeyR внутри текстового поля не перехватывается
    const inputEl = document.createElement('input');
    document.body.appendChild(inputEl);
    inputEl.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyR', bubbles: true }));
    expect(handle.statusEl.hidden).toBe(false);
    inputEl.remove();

    // Чистый KeyR сбрасывает игру и скрывает баннер
    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyR', cancelable: true }));
    expect(getState().tick).toBe(1);
    expect(handle.statusEl.hidden).toBe(true);
  });

  it('invokes onStatusAction() on #png-restart click / Enter / Space and onRestart() on KeyR without losing level progress', async () => {
    let level = 1;
    let levelTick = 0;
    let status: 'playing' | 'won' | 'lost' = 'playing';
    let defaultCalls = 0;
    let statusActionCalls = 0;
    let restartCalls = 0;
    let renders = 0;

    const multiLevelGame: CartridgeGame = {
      meta: {
        id: 'multi',
        title: 'Multi-Level Tower',
        version: 1,
        resolution: [16, 12],
        controlsHint: 'R: retry level',
      },
      init() {},
      loadDefaultState() {
        defaultCalls += 1;
        level = 1;
        levelTick = 0;
        status = 'playing';
      },
      step() {
        levelTick += 1;
      },
      render() {
        renders += 1;
      },
      serializeState() {
        return new Uint8Array([level, levelTick]);
      },
      deserializeState(bytes: Uint8Array) {
        level = bytes[0] ?? 1;
        levelTick = bytes[1] ?? 0;
      },
      getStatusOverlay() {
        if (status === 'won') {
          return {
            title: `Level ${level}/5 Complete!`,
            actionLabel: 'Next Level (Enter)',
          };
        }
        if (status === 'lost') {
          return {
            title: `Level ${level}/5 Failed`,
            actionLabel: 'Retry Level (R)',
          };
        }
        return null;
      },
      onStatusAction() {
        statusActionCalls += 1;
        if (status === 'won') {
          level = level < 5 ? level + 1 : 1;
        }
        levelTick = 0;
        status = 'playing';
      },
      onRestart() {
        restartCalls += 1;
        levelTick = 0;
        status = 'playing';
      },
    };

    const handle = await bootCartridge(multiLevelGame, {
      autoStart: true,
      captureRgb: () => makeRgb(16, 12, 9),
      onSnapDownload: () => {},
    });
    cleanup = () => handle.destroy();

    expect(defaultCalls).toBe(1);
    expect(level).toBe(1);

    // Во время активной игры Space проходит в input.keysDown и не вызывает onStatusAction
    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Space' }));
    expect(handle.input.keysDown.has('Space')).toBe(true);
    expect(statusActionCalls).toBe(0);
    window.dispatchEvent(new KeyboardEvent('keyup', { code: 'Space' }));

    // Победа на уровне 1 -> клик по #png-restart вызывает onStatusAction() и переводит на уровень 2
    status = 'won';
    handle.stepOnce();
    expect(handle.statusEl.hidden).toBe(false);
    expect(handle.restartButton.textContent).toBe('Next Level (Enter)');

    const rendersBeforeClick = renders;
    handle.restartButton.click();
    expect(statusActionCalls).toBe(1);
    expect(restartCalls).toBe(0);
    expect(defaultCalls).toBe(1);
    expect(level).toBe(2);
    expect(levelTick).toBe(0);
    expect(handle.statusEl.hidden).toBe(true);
    expect(renders).toBeGreaterThan(rendersBeforeClick);

    // Победа на уровне 2 -> нажатие Enter при открытом #png-status переводит на уровень 3
    status = 'won';
    handle.stepOnce();
    expect(handle.statusEl.hidden).toBe(false);
    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Enter', cancelable: true }));
    expect(statusActionCalls).toBe(2);
    expect(level).toBe(3);
    expect(handle.statusEl.hidden).toBe(true);
    expect(handle.input.keysDown.has('Enter')).toBe(false);

    // Победа на уровне 3 -> нажатие Space при открытом #png-status переводит на уровень 4 без утечки Space
    status = 'won';
    handle.stepOnce();
    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Space', cancelable: true }));
    expect(statusActionCalls).toBe(3);
    expect(level).toBe(4);
    expect(handle.statusEl.hidden).toBe(true);
    expect(handle.input.keysDown.has('Space')).toBe(false);

    // Поражение на уровне 4 -> KeyR вызывает onRestart() (остаётся на уровне 4, НЕ сбрасывает на уровень 1)
    handle.stepOnce();
    status = 'lost';
    handle.stepOnce();
    expect(handle.statusEl.hidden).toBe(false);
    expect(levelTick).toBe(2);

    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyR', cancelable: true }));
    expect(restartCalls).toBe(1);
    expect(defaultCalls).toBe(1);
    expect(level).toBe(4);
    expect(levelTick).toBe(0);
    expect(handle.statusEl.hidden).toBe(true);

    // Fallback: если onStatusAction не задан, но задан onRestart, клик #png-restart вызывает onRestart()
    handle.destroy();
    delete multiLevelGame.onStatusAction;
    const handle2 = await bootCartridge(multiLevelGame, {
      autoStart: true,
      captureRgb: () => makeRgb(16, 12, 9),
      onSnapDownload: () => {},
    });
    cleanup = () => handle2.destroy();
    level = 3;
    status = 'lost';
    handle2.stepOnce();
    expect(handle2.statusEl.hidden).toBe(false);
    handle2.restartButton.click();
    expect(restartCalls).toBe(2);
    expect(level).toBe(3);
    expect(handle2.statusEl.hidden).toBe(true);
  });

  function makePointerEvt(
    type: string,
    opts: {
      pointerId: number;
      pointerType?: string;
      clientX?: number;
      clientY?: number;
      buttons?: number;
    },
  ): Event {
    const evt = new MouseEvent(type, {
      bubbles: true,
      cancelable: true,
      clientX: opts.clientX ?? 0,
      clientY: opts.clientY ?? 0,
      buttons: opts.buttons ?? 0,
    });
    Object.defineProperty(evt, 'pointerId', { value: opts.pointerId });
    Object.defineProperty(evt, 'pointerType', { value: opts.pointerType ?? 'touch' });
    return evt;
  }

  function createProfileGame(
    profile: TouchControlProfile,
    getOverlay?: () => CartridgeStatusOverlay | null,
  ): CartridgeGame {
    return {
      meta: {
        id: `touch-${profile}`,
        title: `Touch ${profile}`,
        version: 1,
        resolution: [960, 540],
        controlsHint: 'Controls',
        touchControls: profile,
      },
      init() {},
      loadDefaultState() {},
      step() {},
      render() {},
      serializeState() {
        return new Uint8Array([1]);
      },
      deserializeState() {},
      getStatusOverlay: getOverlay,
    };
  }

  it('auto-detects touch devices, hides touch UI on desktop by default, and toggles via #png-touch-toggle', async () => {
    const origMaxTouch = Object.getOwnPropertyDescriptor(navigator, 'maxTouchPoints');
    const origMatchMedia = window.matchMedia;
    const setTouchEnv = (isTouch: boolean): void => {
      Object.defineProperty(navigator, 'maxTouchPoints', {
        configurable: true,
        value: isTouch ? 5 : 0,
      });
      Object.defineProperty(window, 'matchMedia', {
        configurable: true,
        value: (query: string) => ({
          matches: isTouch && query.includes('coarse'),
          media: query,
        }),
      });
    };

    try {
      // 1. Десктоп: Touch UI выключен по умолчанию, но есть переключатель #png-touch-toggle в меню
      setTouchEnv(false);
      const desktopHandle = await bootCartridge(createProfileGame('platformer'), {
        captureRgb: () => makeRgb(16, 12, 1),
        onSnapDownload: () => {},
      });
      cleanup = () => desktopHandle.destroy();

      expect(desktopHandle.input.isTouch).toBe(false);
      expect(document.documentElement.dataset.pngTouch).toBe('0');
      expect(document.getElementById(PNG_TOUCH_TOGGLE_ID)).toBe(desktopHandle.touchToggleButton);
      expect(document.getElementById(PNG_TOUCH_CONTROLS_ID)).toBe(desktopHandle.touchControlsEl);
      expect(desktopHandle.touchToggleButton?.textContent).toBe('Touch UI: Off');
      expect(desktopHandle.touchToggleButton?.getAttribute('aria-pressed')).toBe('false');
      expect(desktopHandle.touchControlsEl?.hidden).toBe(true);

      // После старта на десктопе #png-touch-controls остаётся скрытым
      desktopHandle.playButton.click();
      expect(desktopHandle.touchControlsEl?.hidden).toBe(true);

      // Принудительное включение через #png-touch-toggle показывает оверлей
      desktopHandle.touchToggleButton?.click();
      expect(desktopHandle.isTouchUiEnabled()).toBe(true);
      expect(desktopHandle.touchToggleButton?.textContent).toBe('Touch UI: On');
      expect(desktopHandle.touchControlsEl?.hidden).toBe(false);

      // Выключение скрывает обратно
      desktopHandle.touchToggleButton?.click();
      expect(desktopHandle.isTouchUiEnabled()).toBe(false);
      expect(desktopHandle.touchControlsEl?.hidden).toBe(true);

      // Авто-включение при первом касании pointerType='touch' на устройстве с maxTouchPoints=0
      desktopHandle.destroy();
      const autoEnableHandle = await bootCartridge(createProfileGame('orbit'), {
        autoStart: true,
        captureRgb: () => makeRgb(16, 12, 1),
        onSnapDownload: () => {},
      });
      cleanup = () => autoEnableHandle.destroy();
      expect(autoEnableHandle.touchControlsEl?.hidden).toBe(true);
      autoEnableHandle.canvas.dispatchEvent(
        makePointerEvt('pointerdown', {
          pointerId: 10,
          pointerType: 'touch',
          clientX: 50,
          clientY: 50,
        }),
      );
      expect(autoEnableHandle.input.isTouch).toBe(true);
      expect(autoEnableHandle.isTouchUiEnabled()).toBe(true);
      expect(autoEnableHandle.touchControlsEl?.hidden).toBe(false);
      autoEnableHandle.destroy();

      // 2. Сенсорное устройство: скрыто на #png-menu, появляется после #png-play, скрывается на #png-status
      setTouchEnv(true);
      let statusOverlay: CartridgeStatusOverlay | null = null;
      const touchHandle = await bootCartridge(
        createProfileGame('platformer', () => statusOverlay),
        {
          captureRgb: () => makeRgb(16, 12, 2),
          onSnapDownload: () => {},
        },
      );
      cleanup = () => touchHandle.destroy();

      expect(touchHandle.input.isTouch).toBe(true);
      expect(document.documentElement.dataset.pngTouch).toBe('1');
      expect(touchHandle.touchToggleButton?.textContent).toBe('Touch UI: On');
      expect(touchHandle.touchControlsEl?.hidden).toBe(true); // пока открыто #png-menu

      touchHandle.playButton.click();
      expect(touchHandle.touchControlsEl?.hidden).toBe(false);

      // При Game Over оверлей скрывается
      statusOverlay = { title: 'Caught in the Dark' };
      touchHandle.stepOnce();
      expect(touchHandle.statusEl.hidden).toBe(false);
      expect(touchHandle.touchControlsEl?.hidden).toBe(true);

      // При рестарте оверлей возвращается
      statusOverlay = null;
      touchHandle.restartButton.click();
      expect(touchHandle.statusEl.hidden).toBe(true);
      expect(touchHandle.touchControlsEl?.hidden).toBe(false);
    } finally {
      if (origMaxTouch) {
        Object.defineProperty(navigator, 'maxTouchPoints', origMaxTouch);
      } else {
        Object.defineProperty(navigator, 'maxTouchPoints', { configurable: true, value: 0 });
      }
      Object.defineProperty(window, 'matchMedia', { configurable: true, value: origMatchMedia });
    }
  });

  it('builds all touch profiles (platformer/dpad/orbit/none/custom) and isolates multitouch buttons from canvas pointer', async () => {
    const expectedKeys: Record<'platformer' | 'dpad' | 'orbit', string[]> = {
      platformer: ['ArrowLeft', 'ArrowRight', 'ShiftLeft', 'Space'],
      dpad: ['ArrowUp', 'ArrowLeft', 'ArrowDown', 'ArrowRight', 'Space'],
      orbit: ['KeyQ', 'KeyE', 'KeyC', 'Space'],
    };

    for (const profile of ['platformer', 'dpad', 'orbit'] as const) {
      const h = await bootCartridge(createProfileGame(profile), {
        autoStart: true,
        captureRgb: () => makeRgb(16, 12, 3),
        onSnapDownload: () => {},
      });
      const keys = Array.from(h.touchControlsEl?.querySelectorAll('[data-png-key]') ?? [], (el) =>
        el.getAttribute('data-png-key'),
      );
      expect(keys).toEqual(expectedKeys[profile]);
      expect(document.getElementById('png-runtime-style')?.textContent).toContain(
        'touch-action:none',
      );
      h.destroy();
    }

    for (const profile of ['none', 'custom'] as const) {
      const h = await bootCartridge(createProfileGame(profile), {
        autoStart: true,
        captureRgb: () => makeRgb(16, 12, 3),
        onSnapDownload: () => {},
      });
      expect(h.touchControlsEl).toBeNull();
      expect(h.touchToggleButton).toBeNull();
      expect(document.getElementById(PNG_TOUCH_CONTROLS_ID)).toBeNull();
      expect(document.getElementById('png-runtime-style')?.textContent).toContain(
        'touch-action:none',
      );
      h.destroy();
    }

    // Проверка одновременного мультитача: кнопка ArrowRight (id=1) + Jump (id=2) + прицеливание на canvas (id=3)
    const h = await bootCartridge(createProfileGame('platformer'), {
      autoStart: true,
      captureRgb: () => makeRgb(16, 12, 4),
      onSnapDownload: () => {},
    });
    cleanup = () => h.destroy();
    h.setTouchUiEnabled(true);

    h.canvas.getBoundingClientRect = () =>
      ({
        left: 0,
        top: 0,
        width: 200,
        height: 100,
        right: 200,
        bottom: 100,
        x: 0,
        y: 0,
        toJSON: () => ({}),
      }) as DOMRect;

    const rightBtn = h.touchControlsEl?.querySelector('[data-png-key="ArrowRight"]');
    const jumpBtn = h.touchControlsEl?.querySelector('[data-png-key="Space"]');
    expect(rightBtn).not.toBeNull();
    expect(jumpBtn).not.toBeNull();

    // 1. Палец #1 зажимает ArrowRight -> pointerX/Y не сдвигаются
    rightBtn?.dispatchEvent(
      makePointerEvt('pointerdown', { pointerId: 1, clientX: 10, clientY: 90 }),
    );
    expect(h.input.keysDown.has('ArrowRight')).toBe(true);
    expect(h.input.pointerX).toBe(0.5);
    expect(h.input.pointerY).toBe(0.5);

    // 2. Палец #2 одновременно зажимает Space (Jump)
    jumpBtn?.dispatchEvent(
      makePointerEvt('pointerdown', { pointerId: 2, clientX: 190, clientY: 90 }),
    );
    expect(h.input.keysDown.has('ArrowRight')).toBe(true);
    expect(h.input.keysDown.has('Space')).toBe(true);

    // 3. Палец #3 касается и двигается по canvas -> обновляет pointerX/Y и pointerButtons=1
    h.canvas.dispatchEvent(
      makePointerEvt('pointerdown', { pointerId: 3, clientX: 150, clientY: 25, buttons: 0 }),
    );
    expect(h.input.pointerX).toBeCloseTo(0.75, 5);
    expect(h.input.pointerY).toBeCloseTo(0.25, 5);
    expect(h.input.pointerButtons).toBe(1);

    // Смещение пальца #1 на кнопке ArrowRight НЕ сбивает прицеливание пальца #3
    window.dispatchEvent(makePointerEvt('pointermove', { pointerId: 1, clientX: 12, clientY: 92 }));
    expect(h.input.pointerX).toBeCloseTo(0.75, 5);
    expect(h.input.pointerY).toBeCloseTo(0.25, 5);

    // 4. Отпускаем палец #1 -> снимается только ArrowRight; Space и canvas-указатель #3 живы
    rightBtn?.dispatchEvent(makePointerEvt('pointerup', { pointerId: 1 }));
    expect(h.input.keysDown.has('ArrowRight')).toBe(false);
    expect(h.input.keysDown.has('Space')).toBe(true);
    expect(h.input.pointerButtons).toBe(1);

    // 5. pointercancel на пальце #2 -> снимает Space
    jumpBtn?.dispatchEvent(makePointerEvt('pointercancel', { pointerId: 2 }));
    expect(h.input.keysDown.has('Space')).toBe(false);

    // 6. Отпускаем палец #3 на canvas -> pointerButtons=0
    window.dispatchEvent(
      makePointerEvt('pointerup', { pointerId: 3, clientX: 150, clientY: 25, buttons: 0 }),
    );
    expect(h.input.pointerButtons).toBe(0);
  });

  it('computes 16:9 HiDPI/2K backing sizes within [meta.resolution .. 2560x1440]', () => {
    expect(computeBackingSize(960, 540, 1, 960, 540)).toEqual([960, 540]);
    expect(computeBackingSize(640, 360, 1, 960, 540)).toEqual([960, 540]);
    expect(computeBackingSize(1920, 1080, 1, 960, 540)).toEqual([1920, 1080]);
    expect(computeBackingSize(1280, 720, 1.5, 960, 540)).toEqual([1920, 1080]);
    expect(computeBackingSize(2560, 1440, 1, 960, 540)).toEqual([
      MAX_DYNAMIC_WIDTH,
      MAX_DYNAMIC_HEIGHT,
    ]);
    // 4K или DPR > 2 ограничиваются потолком 2560x1440 и DPR <= 2
    expect(computeBackingSize(3840, 2160, 2, 960, 540)).toEqual([2560, 1440]);
    expect(computeBackingSize(1000, 562.5, 3, 960, 540)).toEqual([2000, 1125]);
    // Не-16:9 контейнер сохраняет точные пропорции 16:9
    expect(computeBackingSize(2560, 1080, 1, 960, 540)).toEqual([1920, 1080]);
  });

  it('keeps fixed resolution without resize(), scales up to 2K with opt-in resize(), and snaps at meta.resolution', async () => {
    const origW = Object.getOwnPropertyDescriptor(window, 'innerWidth');
    const origH = Object.getOwnPropertyDescriptor(window, 'innerHeight');
    const origDpr = Object.getOwnPropertyDescriptor(window, 'devicePixelRatio');
    const setViewport = (w: number, h: number, dpr = 1): void => {
      Object.defineProperty(window, 'innerWidth', { configurable: true, value: w });
      Object.defineProperty(window, 'innerHeight', { configurable: true, value: h });
      Object.defineProperty(window, 'devicePixelRatio', { configurable: true, value: dpr });
    };

    try {
      setViewport(2560, 1440, 1);

      // 1. Игра БЕЗ resize(): остаётся строго на 960x540 (100% обратная совместимость)
      const legacyGame = createProfileGame('none');
      const legacyHandle = await bootCartridge(legacyGame, {
        captureRgb: () => makeRgb(960, 540, 1),
        onSnapDownload: () => {},
      });
      expect(legacyHandle.canvas.width).toBe(960);
      expect(legacyHandle.canvas.height).toBe(540);
      window.dispatchEvent(new Event('resize'));
      expect(legacyHandle.canvas.width).toBe(960);
      expect(legacyHandle.canvas.height).toBe(540);
      legacyHandle.destroy();

      // 2. Игра С opt-in resize(): стартует в 2560x1440, реагирует на ресайз и при Snap снимает meta.resolution
      const resizeCalls: Array<[number, number]> = [];
      let renders = 0;
      const hiDpiGame: CartridgeGame = {
        meta: {
          id: 'hidpi-test',
          title: 'HiDPI Test',
          version: 1,
          resolution: [32, 18],
          controlsHint: 'F9: Snap',
        },
        init() {},
        loadDefaultState() {},
        step() {},
        render() {
          renders += 1;
        },
        resize(w: number, h: number) {
          resizeCalls.push([w, h]);
        },
        serializeState() {
          return new Uint8Array([42]);
        },
        deserializeState() {},
      };

      const capturedTargets: Array<[number, number, number, number]> = [];
      const hiHandle = await bootCartridge(hiDpiGame, {
        captureRgb: (canvas, targetW, targetH) => {
          capturedTargets.push([canvas.width, canvas.height, targetW, targetH]);
          return makeRgb(targetW, targetH, 7);
        },
        onSnapDownload: () => {},
      });
      cleanup = () => hiHandle.destroy();

      expect(hiHandle.canvas.width).toBe(2560);
      expect(hiHandle.canvas.height).toBe(1440);
      expect(resizeCalls).toEqual([[2560, 1440]]);
      expect(renders).toBe(1);

      // Ресайз окна до 1920x1080 обновляет backing size, вызывает resize() и сразу перерисовывает
      setViewport(1920, 1080, 1);
      window.dispatchEvent(new Event('resize'));
      expect(hiHandle.canvas.width).toBe(1920);
      expect(hiHandle.canvas.height).toBe(1080);
      expect(resizeCalls).toEqual([
        [2560, 1440],
        [1920, 1080],
      ]);
      expect(renders).toBe(2);

      // Snap на HiDPI-канвасе (1920x1080) снимает PNG строго в meta.resolution (32x18)
      const snapped = await hiHandle.snap();
      expect(capturedTargets).toEqual([[1920, 1080, 32, 18]]);
      const decoded = await decodePng(snapped);
      expect(decoded.width).toBe(32);
      expect(decoded.height).toBe(18);
    } finally {
      if (origW) Object.defineProperty(window, 'innerWidth', origW);
      if (origH) Object.defineProperty(window, 'innerHeight', origH);
      if (origDpr) Object.defineProperty(window, 'devicePixelRatio', origDpr);
    }
  });

  it('downscales oversized canvas to targetWidth x targetHeight in captureCanvasRgb', () => {
    const bigCanvas = document.createElement('canvas');
    bigCanvas.width = 8;
    bigCanvas.height = 4;

    const drawCalls: Array<[unknown, number, number, number, number]> = [];
    const origCreate = document.createElement.bind(document);
    const createSpy = (tagName: string): HTMLElement => {
      const el = origCreate(tagName);
      if (tagName.toLowerCase() === 'canvas') {
        const c = el as HTMLCanvasElement;
        c.getContext = ((kind: string) => {
          if (kind !== '2d') return null;
          return {
            fillStyle: '',
            imageSmoothingEnabled: false,
            imageSmoothingQuality: 'low',
            fillRect: () => {},
            drawImage: (src: unknown, dx: number, dy: number, dw: number, dh: number) => {
              drawCalls.push([src, dx, dy, dw, dh]);
            },
            getImageData: (_x: number, _y: number, w: number, h: number) => {
              const data = new Uint8ClampedArray(w * h * 4);
              for (let i = 0; i < w * h; i++) {
                data[i * 4] = 12;
                data[i * 4 + 1] = 34;
                data[i * 4 + 2] = 56;
                data[i * 4 + 3] = 255;
              }
              return { data, width: w, height: h };
            },
          };
        }) as HTMLCanvasElement['getContext'];
      }
      return el;
    };

    const prevCreate = document.createElement;
    document.createElement = createSpy as typeof document.createElement;
    try {
      const rgb = captureCanvasRgb(bigCanvas, 4, 2);
      expect(drawCalls).toEqual([[bigCanvas, 0, 0, 4, 2]]);
      expect(rgb.length).toBe(4 * 2 * 3);
      expect(Array.from(rgb.subarray(0, 6))).toEqual([12, 34, 56, 12, 34, 56]);
    } finally {
      document.createElement = prevCreate;
    }
  });
});
