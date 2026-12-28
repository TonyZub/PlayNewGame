// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildPolyglotCartridge } from '@playnewgame/cartridge-core';
import { FullscreenController, type FullscreenState } from './fullscreen';
import { SandboxHost, inspectCartridgeBytes } from './sandbox-host';

describe('FullscreenController', () => {
  afterEach(() => {
    document.documentElement.classList.remove('has-pseudo-fullscreen');
    document.body.innerHTML = '';
    vi.restoreAllMocks();
  });

  it('использует нативный Fullscreen API и синхронизируется по fullscreenchange', async () => {
    const stage = document.createElement('section');
    document.body.appendChild(stage);

    let currentFsEl: Element | null = null;
    Object.defineProperty(document, 'fullscreenEnabled', {
      configurable: true,
      get: () => true,
    });
    Object.defineProperty(document, 'fullscreenElement', {
      configurable: true,
      get: () => currentFsEl,
    });

    const requestFullscreen = vi.fn(async () => {
      currentFsEl = stage;
      document.dispatchEvent(new Event('fullscreenchange'));
    });
    const exitFullscreen = vi.fn(async () => {
      currentFsEl = null;
      document.dispatchEvent(new Event('fullscreenchange'));
    });

    Object.defineProperty(stage, 'requestFullscreen', {
      configurable: true,
      value: requestFullscreen,
    });
    Object.defineProperty(document, 'exitFullscreen', {
      configurable: true,
      value: exitFullscreen,
    });

    const states: FullscreenState[] = [];
    const ctrl = new FullscreenController({
      target: stage,
      onChange: (s) => states.push(s),
    });

    const entered = await ctrl.toggle();
    expect(requestFullscreen).toHaveBeenCalledTimes(1);
    expect(entered).toEqual({ active: true, mode: 'native' });
    expect(stage.getAttribute('data-fullscreen')).toBe('native');
    expect(stage.classList.contains('is-pseudo-fullscreen')).toBe(false);

    // Имитируем выход по Esc со стороны браузера через fullscreenchange
    currentFsEl = null;
    document.dispatchEvent(new Event('fullscreenchange'));
    expect(ctrl.getState()).toEqual({ active: false, mode: 'none' });
    expect(stage.hasAttribute('data-fullscreen')).toBe(false);

    // Повторный вход и выход через exit()
    await ctrl.enter();
    expect(ctrl.isActive()).toBe(true);
    await ctrl.exit();
    expect(exitFullscreen).toHaveBeenCalledTimes(1);
    expect(ctrl.isActive()).toBe(false);
    expect(states).toEqual([
      { active: true, mode: 'native' },
      { active: false, mode: 'none' },
      { active: true, mode: 'native' },
      { active: false, mode: 'none' },
    ]);

    ctrl.destroy();
  });

  it('переходит в graceful fallback .is-pseudo-fullscreen при отсутствии API (iOS Safari) и выходит по Escape', async () => {
    const stage = document.createElement('section');
    document.body.appendChild(stage);

    Object.defineProperty(document, 'fullscreenEnabled', {
      configurable: true,
      get: () => false,
    });
    Object.defineProperty(document, 'fullscreenElement', {
      configurable: true,
      get: () => null,
    });

    const ctrl = new FullscreenController({ target: stage });
    const entered = await ctrl.enter();
    expect(entered).toEqual({ active: true, mode: 'pseudo' });
    expect(stage.classList.contains('is-pseudo-fullscreen')).toBe(true);
    expect(document.documentElement.classList.contains('has-pseudo-fullscreen')).toBe(true);
    expect(stage.getAttribute('data-fullscreen')).toBe('pseudo');

    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', cancelable: true }));
    expect(ctrl.getState()).toEqual({ active: false, mode: 'none' });
    expect(stage.classList.contains('is-pseudo-fullscreen')).toBe(false);
    expect(document.documentElement.classList.contains('has-pseudo-fullscreen')).toBe(false);

    ctrl.destroy();
  });

  it('переходит в .is-pseudo-fullscreen, если requestFullscreen отклоняется с ошибкой', async () => {
    const stage = document.createElement('section');
    document.body.appendChild(stage);

    Object.defineProperty(document, 'fullscreenEnabled', {
      configurable: true,
      get: () => true,
    });
    Object.defineProperty(document, 'fullscreenElement', {
      configurable: true,
      get: () => null,
    });
    Object.defineProperty(stage, 'requestFullscreen', {
      configurable: true,
      value: vi.fn(async () => {
        throw new Error('NotAllowedError');
      }),
    });

    const ctrl = new FullscreenController({ target: stage });
    const state = await ctrl.toggle();
    expect(state).toEqual({ active: true, mode: 'pseudo' });
    expect(stage.classList.contains('is-pseudo-fullscreen')).toBe(true);

    const exited = await ctrl.toggle();
    expect(exited).toEqual({ active: false, mode: 'none' });
    expect(stage.classList.contains('is-pseudo-fullscreen')).toBe(false);

    ctrl.destroy();
  });

  it('SandboxHost.mount выставляет allow="fullscreen" и allowFullscreen=true на iframe', async () => {
    const built = await buildPolyglotCartridge({
      width: 16,
      height: 16,
      rgb: new Uint8Array(16 * 16 * 3),
      gameId: 'fs-host-test',
      state: new Uint8Array([1, 2, 3]),
      engineJs: 'void 0;',
    });
    const loaded = await inspectCartridgeBytes(built.bytes, { fileName: 'fs-host-test.png' });

    const container = document.createElement('div');
    document.body.appendChild(container);
    const host = new SandboxHost(container);
    const iframe = host.mount(loaded);

    expect(iframe.getAttribute('sandbox')).toBe('allow-scripts allow-downloads');
    expect(iframe.getAttribute('allow')).toBe('fullscreen');
    expect(iframe.allowFullscreen).toBe(true);
    expect(iframe.hasAttribute('allowfullscreen')).toBe(true);

    host.destroy();
  });
});
