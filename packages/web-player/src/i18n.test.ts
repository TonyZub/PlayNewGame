// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { buildPolyglotCartridge } from '@playnewgame/cartridge-core';
import { createAiPromptSection } from './ai-prompt';
import {
  LOCALE_STORAGE_KEY,
  MESSAGES,
  applyDocumentLocale,
  detectInitialLocale,
  getLocalizedGameSubtitle,
  persistLocale,
} from './i18n';
import { inspectCartridgeBytes } from './sandbox-host';
import { XRayInspector, formatBytes } from './xray-inspector';

function createMemoryStorage(
  initial: Record<string, string> = {},
): Pick<Storage, 'getItem' | 'setItem'> {
  const map = new Map<string, string>(Object.entries(initial));
  return {
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => {
      map.set(key, value);
    },
  };
}

describe('i18n (EN / RU)', () => {
  it('автоопределяет язык по navigator.language и уважает выбор в localStorage', () => {
    const empty = createMemoryStorage();
    expect(detectInitialLocale({ navigatorLanguage: 'ru', storage: empty })).toBe('ru');
    expect(detectInitialLocale({ navigatorLanguage: 'ru-RU', storage: empty })).toBe('ru');
    expect(detectInitialLocale({ navigatorLanguage: 'en-US', storage: empty })).toBe('en');
    expect(detectInitialLocale({ navigatorLanguage: 'de-DE', storage: empty })).toBe('en');
    expect(detectInitialLocale({ navigatorLanguage: '', storage: empty })).toBe('en');

    const savedRu = createMemoryStorage({ [LOCALE_STORAGE_KEY]: 'ru' });
    expect(detectInitialLocale({ navigatorLanguage: 'en-US', storage: savedRu })).toBe('ru');

    const savedEn = createMemoryStorage({ [LOCALE_STORAGE_KEY]: 'en' });
    expect(detectInitialLocale({ navigatorLanguage: 'ru-RU', storage: savedEn })).toBe('en');

    const invalid = createMemoryStorage({ [LOCALE_STORAGE_KEY]: 'fr' });
    expect(detectInitialLocale({ navigatorLanguage: 'ru-RU', storage: invalid })).toBe('ru');

    persistLocale('en', savedRu);
    expect(savedRu.getItem(LOCALE_STORAGE_KEY)).toBe('en');
  });

  it('содержит полные словари EN и RU для всего UI и всех 7 витринных игр', () => {
    const showcaseIds = [
      'aether-spire',
      'lamplight-pursuit',
      'solar-cantilever',
      'jade-serpent',
      'horizon-drift',
      'chroma-snake',
      'vesper-ward',
    ];

    expect(Object.keys(MESSAGES.en).sort()).toEqual(Object.keys(MESSAGES.ru).sort());

    for (const id of showcaseIds) {
      const enSub = getLocalizedGameSubtitle(id, 'en');
      const ruSub = getLocalizedGameSubtitle(id, 'ru');
      expect(enSub.length).toBeGreaterThan(10);
      expect(ruSub.length).toBeGreaterThan(10);
      expect(enSub).not.toBe(ruSub);
    }

    expect(MESSAGES.en.fullscreenEnter).toBe('Fullscreen');
    expect(MESSAGES.en.fullscreenExit).toBe('Exit fullscreen');
    expect(MESSAGES.ru.fullscreenEnter).toBe('На весь экран');
    expect(MESSAGES.ru.fullscreenExit).toBe('Свернуть');
    expect(MESSAGES.en.aiSteps).toHaveLength(3);
    expect(MESSAGES.ru.aiSteps).toHaveLength(3);
    expect(MESSAGES.en.xrayCols).toHaveLength(4);
    expect(MESSAGES.ru.xrayCols).toHaveLength(4);
    expect(formatBytes(512, 'en')).toBe('512 B');
    expect(formatBytes(2048, 'en')).toBe('2.00 KB');
    expect(formatBytes(512, 'ru')).toBe('512 Б');
    expect(formatBytes(2048, 'ru')).toBe('2.00 КБ');
  });

  it('обновляет document.documentElement.lang и живо переключает XRayInspector и AI Prompt Builder', async () => {
    applyDocumentLocale('en');
    expect(document.documentElement.lang).toBe('en');
    applyDocumentLocale('ru');
    expect(document.documentElement.lang).toBe('ru');

    const built = await buildPolyglotCartridge({
      width: 16,
      height: 16,
      rgb: new Uint8Array(16 * 16 * 3),
      gameId: 'i18n-test',
      state: new Uint8Array([1, 2, 3, 4]),
      engineJs: 'void 0;',
    });
    const loaded = await inspectCartridgeBytes(built.bytes, { fileName: 'i18n-test.png' });

    const xrayHost = document.createElement('div');
    const inspector = new XRayInspector(xrayHost, { locale: 'en' });
    inspector.renderCartridge(loaded);
    expect(xrayHost.querySelector('[data-xray-status="ok"]')?.textContent).toContain(
      'Polyglot compatibility verified',
    );
    expect(xrayHost.textContent).toContain('PNG Byte Structure');

    inspector.setLocale('ru');
    expect(xrayHost.querySelector('[data-xray-status="ok"]')?.textContent).toContain(
      'Полиглот-совместимость проверена',
    );
    expect(xrayHost.textContent).toContain('Структура байтов PNG');

    const ai = createAiPromptSection({ locale: 'en' });
    expect(ai.copyButton.textContent).toBe('Copy Prompt');
    expect(ai.element.textContent).toContain('Create Your Own Game with AI');

    ai.setLocale('ru');
    expect(ai.copyButton.textContent).toBe('Скопировать промпт');
    expect(ai.element.textContent).toContain('Создай свою игру с ИИ');
    ai.destroy();
  });
});
