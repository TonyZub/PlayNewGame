/**
 * Локализация веб-плеера PlayNewGame (EN / RU):
 * автоопределение по navigator.language (ru* -> ru, иначе -> en),
 * сохранение выбора в localStorage и обновление document.documentElement.lang.
 */

export type Locale = 'en' | 'ru';

export const LOCALE_STORAGE_KEY = 'playnewgame:locale';

export type StageStateKey = 'idle' | 'holding' | 'scanning' | 'live' | 'error';

export interface I18nStrings {
  readonly pageTitle: string;
  readonly brandTagline: string;
  readonly openPng: string;
  readonly xrayBtn: string;
  readonly langToggleAria: string;
  readonly stageAria: string;
  readonly fileInputAria: string;
  readonly livingPhotoAlt: string;
  readonly dropTitle: string;
  readonly dropDesc: string;
  readonly pickFile: string;
  readonly dragHint: string;
  readonly errorTitle: string;
  readonly errorRetry: string;
  readonly errorNoEngine: string;
  readonly errorExpectedPng: (fileName: string) => string;
  readonly errorLoadFailed: (fileName: string, status: number) => string;
  readonly noFileSelected: string;
  readonly fullscreenEnter: string;
  readonly fullscreenExit: string;
  readonly reload: string;
  readonly downloadPng: string;
  readonly stageLabels: Readonly<Record<StageStateKey, string>>;
  readonly galleryTitle: string;
  readonly galleryHint: string;
  readonly galleryEmpty: string;
  readonly galleryLaunch: string;
  readonly galleryLaunchTitle: (title: string) => string;
  readonly galleryDownload: string;
  readonly galleryDownloadTitle: string;
  readonly flagshipBadge: string;
  readonly defaultGameSubtitle: string;
  readonly gameSubtitles: Readonly<Record<string, string>>;
  readonly xrayAria: string;
  readonly xrayKicker: string;
  readonly xrayTitle: string;
  readonly xrayCollapse: string;
  readonly xrayExpand: string;
  readonly xrayEmptyTitle: string;
  readonly xrayEmptyText: string;
  readonly xrayStatusOk: string;
  readonly xrayStatusWarn: string;
  readonly xrayMetaFrame: string;
  readonly xrayMetaRawSave: string;
  readonly xrayMetaCompression: string;
  readonly xrayBudgetTitle: string;
  readonly xrayLegendPixels: string;
  readonly xrayLegendState: string;
  readonly xrayLegendEngine: string;
  readonly xrayTotal: (used: string, limit: string, percent: string) => string;
  readonly xrayWithinBudget: string;
  readonly xrayOverBudget: string;
  readonly xrayChunksTitle: string;
  readonly xrayCols: readonly [string, string, string, string];
  readonly chunkDescriptions: Readonly<Record<string, string>>;
  readonly chunkDefaultDesc: string;
  readonly byteUnitB: string;
  readonly byteUnitKB: string;
  readonly aiKicker: string;
  readonly aiTitle: string;
  readonly aiCopy: string;
  readonly aiCopied: string;
  readonly aiCopyFailed: string;
  readonly aiCopiedAnnouncement: string;
  readonly aiCopyFailedAnnouncement: string;
  readonly aiSkillLink: string;
  readonly aiSkillLinkTitle: string;
  readonly aiSummary: string;
  readonly aiSteps: readonly [
    readonly [string, string],
    readonly [string, string],
    readonly [string, string],
  ];
}

export const MESSAGES: Readonly<Record<Locale, I18nStrings>> = {
  en: {
    pageTitle: 'PlayNewGame — Whole WebGL2 Games Inside a Single .png',
    brandTagline: 'A whole game inside one .png — comes alive here and runs offline',
    openPng: 'Open .png',
    xrayBtn: 'X-Ray',
    langToggleAria: 'Switch language (English / Russian)',
    stageAria: 'Game stage and PNG dropzone',
    fileInputAria: 'Choose PNG cartridge',
    livingPhotoAlt: 'Cartridge freeze frame',
    dropTitle: 'Drop a .png cartridge here',
    dropDesc:
      'The image comes alive from the exact same frame in a sandboxed iframe while X-Ray inspects every byte on the right.',
    pickFile: 'Choose .png from disk',
    dragHint: 'Release .png cartridge to launch',
    errorTitle: 'Could not launch cartridge',
    errorRetry: 'Choose another .png',
    errorNoEngine:
      'No embedded #png-engine script was found in this PNG. X-Ray chunk breakdown is shown on the right.',
    errorExpectedPng: (fileName) => `Expected a .png cartridge, got "${fileName}".`,
    errorLoadFailed: (fileName, status) => `Failed to load ${fileName} (HTTP ${status})`,
    noFileSelected: 'No file selected',
    fullscreenEnter: 'Fullscreen',
    fullscreenExit: 'Exit fullscreen',
    reload: 'Restart',
    downloadPng: 'Download .png',
    stageLabels: {
      idle: 'Waiting for cartridge',
      holding: 'Freeze frame (150 ms)',
      scanning: 'X-Ray scan (250 ms)',
      live: 'Live · Sandbox',
      error: 'Format error',
    },
    galleryTitle: 'Cartridge Gallery',
    galleryHint: 'Click Launch, or download any .png and rename it to .html to play offline',
    galleryEmpty: 'No cartridges found in showcase/ yet — drop any .png cartridge above.',
    galleryLaunch: 'Launch',
    galleryLaunchTitle: (title) => `Launch ${title}`,
    galleryDownload: 'Download .png',
    galleryDownloadTitle: 'Download .png and rename to .html to play offline',
    flagshipBadge: 'FLAGSHIP',
    defaultGameSubtitle: 'PlayNewGame PNG/HTML polyglot cartridge',
    gameSubtitles: {
      'aether-spire':
        'Flagship · Isometric 3D action-roguelike · 3 biomes, 3 multi-phase bosses & 16 relics',
      'lamplight-pursuit': '2D stealth chase · chiaroscuro lantern & 2D platformer AI',
      'solar-cantilever': '3D physics diorama · balancing cantilever & 5 levels',
      'jade-serpent': '2D temple spline shooter · 12 temples, combos & special orbs',
      'horizon-drift': '3D sunset desert · dune buggy, drifts, jumps & nitro',
      'chroma-snake': '2D colorful snake · built by external AI via PlayNewGame skill',
      'vesper-ward': '3D corridor FPS · 3 sectors, built by external AI via PlayNewGame skill',
      test: 'Phase 1 test cartridge · WebGL2 polyglot & Quine',
    },
    xrayAria: 'Cartridge X-Ray Inspector',
    xrayKicker: 'X-RAY INSPECTOR',
    xrayTitle: 'PNG Byte Structure',
    xrayCollapse: 'Collapse',
    xrayExpand: 'Expand X-Ray',
    xrayEmptyTitle: 'No cartridge loaded yet',
    xrayEmptyText:
      'Launch a cartridge from the gallery or drop any .png — chunks, CRC32 checksums, and byte budget appear here.',
    xrayStatusOk: '✓ Polyglot compatibility verified',
    xrayStatusWarn: '⚠ Format issues detected',
    xrayMetaFrame: 'Frame',
    xrayMetaRawSave: 'Save (raw)',
    xrayMetaCompression: 'Compression',
    xrayBudgetTitle: 'Byte Budget Breakdown',
    xrayLegendPixels: 'Screenshot pixels',
    xrayLegendState: 'Compressed save (pnGm + b64)',
    xrayLegendEngine: 'Engine + HTML tail',
    xrayTotal: (used, limit, percent) => `Total: ${used} / ${limit} (${percent})`,
    xrayWithinBudget: 'Within budget',
    xrayOverBudget: 'Over budget',
    xrayChunksTitle: 'File Sections & Chunks',
    xrayCols: ['Chunk', 'Offset', 'Size', 'CRC32'],
    chunkDescriptions: {
      IHDR: 'Image header (dimensions, 8-bit RGB)',
      IDAT: 'Compressed screenshot pixels (HTML-sanitized zlib)',
      pnGm: 'Canonical PlayNewGame binary save chunk (PG01)',
      IEND: 'End of PNG stream (image viewers stop here)',
      POLYGLOT_TAIL: 'HTML Reset Guard + Base64 state mirror + JS engine',
    },
    chunkDefaultDesc: 'Auxiliary PNG chunk',
    byteUnitB: 'B',
    byteUnitKB: 'KB',
    aiKicker: 'AI CARTRIDGE BUILDER',
    aiTitle: 'Create Your Own Game with AI',
    aiCopy: 'Copy Prompt',
    aiCopied: '✓ Copied!',
    aiCopyFailed: 'Copy failed',
    aiCopiedAnnouncement: 'Prompt copied to clipboard.',
    aiCopyFailedAnnouncement: 'Automatic copy failed — select the prompt text manually.',
    aiSkillLink: 'Skill guide on GitHub',
    aiSkillLinkTitle: 'Open full skill guide docs/architecture/create-game-skill.md on GitHub',
    aiSummary: 'Base AI prompt (click to collapse)',
    aiSteps: [
      ['Copy the base prompt', 'Already includes links to the PlayNewGame repo and SDK skill.'],
      [
        'Paste into ChatGPT / Claude / Gemini',
        'Describe your game idea or attach a reference image.',
      ],
      [
        'Build the .png and drop it here',
        'Launch your cartridge in the player and inspect bytes in X-Ray.',
      ],
    ],
  },
  ru: {
    pageTitle: 'PlayNewGame — PNG/HTML Polyglot Web Player',
    brandTagline: 'Целая игра в одном .png — оживает в плеере и работает офлайн',
    openPng: 'Открыть .png',
    xrayBtn: 'X-Ray',
    langToggleAria: 'Переключить язык (English / Русский)',
    stageAria: 'Игровая сцена и зона перетаскивания PNG',
    fileInputAria: 'Выбрать PNG-картридж',
    livingPhotoAlt: 'Стоп-кадр картриджа',
    dropTitle: 'Перетащите .png-картридж сюда',
    dropDesc:
      'Картинка оживёт с того же кадра в изолированном sandbox iframe, а справа откроется X-Ray разбор всех байтов файла.',
    pickFile: 'Выбрать .png с диска',
    dragHint: 'Отпустите .png-картридж для запуска',
    errorTitle: 'Не удалось запустить картридж',
    errorRetry: 'Выбрать другой .png',
    errorNoEngine:
      'В PNG-файле не найден встроенный движок #png-engine. Справа показан X-Ray разбор чанков.',
    errorExpectedPng: (fileName) => `Ожидается .png-картридж, получен файл "${fileName}".`,
    errorLoadFailed: (fileName, status) => `Не удалось загрузить ${fileName} (HTTP ${status})`,
    noFileSelected: 'Файл не выбран',
    fullscreenEnter: 'На весь экран',
    fullscreenExit: 'Свернуть',
    reload: 'Перезапустить',
    downloadPng: 'Скачать .png',
    stageLabels: {
      idle: 'Ожидание картриджа',
      holding: 'Стоп-кадр (150 мс)',
      scanning: 'Сканирование X-Ray (250 мс)',
      live: 'В эфире · Sandbox',
      error: 'Ошибка формата',
    },
    galleryTitle: 'Галерея картриджей',
    galleryHint: 'Нажмите «Запустить» или скачайте .png и переименуйте в .html для запуска офлайн',
    galleryEmpty:
      'Готовые картриджи в showcase/ пока не найдены — перетащите любой .png-картридж в зону выше.',
    galleryLaunch: 'Запустить',
    galleryLaunchTitle: (title) => `Запустить ${title}`,
    galleryDownload: 'Скачать .png',
    galleryDownloadTitle: 'Скачайте .png и переименуйте в .html для офлайн-запуска',
    flagshipBadge: 'ФЛАГМАН',
    defaultGameSubtitle: 'PNG/HTML полиглот-картридж PlayNewGame',
    gameSubtitles: {
      'aether-spire':
        'Флагман · Изометрический 3D action-roguelike · 3 биома, 3 босса и 16 реликвий',
      'lamplight-pursuit': '2D стелс-погоня · кьяроскуро-свет и 2D-навигация',
      'solar-cantilever': '3D физическая диорама · баланс консоли и 5 уровней',
      'jade-serpent': '2D храмовый шутер по сплайну · 12 храмов, комбо и спецшары',
      'horizon-drift': '3D закатная пустыня · багги, дрифт, трамплины и нитро',
      'chroma-snake': '2D цветная змейка · собрана внешним ИИ по скиллу PlayNewGame',
      'vesper-ward': '3D коридорный FPS · 3 сектора, собран внешним ИИ по скиллу PlayNewGame',
      test: 'Тестовый картридж Фазы 1 · WebGL2 полиглот и Quine',
    },
    xrayAria: 'X-Ray инспектор картриджа',
    xrayKicker: 'X-RAY INSPECTOR',
    xrayTitle: 'Структура байтов PNG',
    xrayCollapse: 'Свернуть',
    xrayExpand: 'Развернуть X-Ray',
    xrayEmptyTitle: 'Картридж ещё не выбран',
    xrayEmptyText:
      'Запустите картридж из галереи или перетащите любой .png — здесь появятся чанки, CRC32 и карта бюджета байтов.',
    xrayStatusOk: '✓ Полиглот-совместимость проверена',
    xrayStatusWarn: '⚠ Обнаружены проблемы формата',
    xrayMetaFrame: 'Кадр',
    xrayMetaRawSave: 'Сейв (raw)',
    xrayMetaCompression: 'Сжатие',
    xrayBudgetTitle: 'Распределение бюджета байтов',
    xrayLegendPixels: 'Пиксели скриншота',
    xrayLegendState: 'Сжатый сейв (pnGm + b64)',
    xrayLegendEngine: 'Движок + HTML-хвост',
    xrayTotal: (used, limit, percent) => `Итого: ${used} / ${limit} (${percent})`,
    xrayWithinBudget: 'В бюджете',
    xrayOverBudget: 'Превышен',
    xrayChunksTitle: 'Секции и чанки файла',
    xrayCols: ['Чанк', 'Смещение', 'Размер', 'CRC32'],
    chunkDescriptions: {
      IHDR: 'Заголовок изображения (размер, 8-bit RGB)',
      IDAT: 'Сжатые пиксели скриншота (санитизированный zlib)',
      pnGm: 'Канонический бинарный сейв PlayNewGame (PG01)',
      IEND: 'Конец PNG-потока (стоп для просмотрщиков)',
      POLYGLOT_TAIL: 'HTML Reset Guard + Base64-зеркало + движок JS',
    },
    chunkDefaultDesc: 'Вспомогательный чанк PNG',
    byteUnitB: 'Б',
    byteUnitKB: 'КБ',
    aiKicker: 'AI CARTRIDGE BUILDER',
    aiTitle: 'Создай свою игру с ИИ',
    aiCopy: 'Скопировать промпт',
    aiCopied: '✓ Скопировано!',
    aiCopyFailed: 'Не удалось скопировать',
    aiCopiedAnnouncement: 'Промпт скопирован в буфер обмена.',
    aiCopyFailedAnnouncement:
      'Не удалось скопировать промпт автоматически — выделите текст вручную.',
    aiSkillLink: 'Гайд-скилл на GitHub',
    aiSkillLinkTitle: 'Открыть полный гайд-скилл docs/architecture/create-game-skill.md на GitHub',
    aiSummary: 'Базовый промпт для ИИ (можно свернуть)',
    aiSteps: [
      [
        'Скопируйте базовый промпт',
        'Он уже содержит ссылки на репозиторий и SDK-скилл PlayNewGame.',
      ],
      [
        'Вставьте в ChatGPT / Claude / Gemini',
        'Опишите идею или прикрепите картинку-референс вашей будущей игры.',
      ],
      [
        'Соберите .png и перетащите сюда',
        'Запустите картридж в плеере и проверьте чанки в X-Ray инспекторе.',
      ],
    ],
  },
};

export function getMessages(locale: Locale): I18nStrings {
  return MESSAGES[locale];
}

export function getLocalizedGameSubtitle(
  id: string,
  locale: Locale,
  fallbackSubtitle?: string,
): string {
  const dict = MESSAGES[locale];
  const known = dict.gameSubtitles[id];
  if (known) return known;
  if (fallbackSubtitle && fallbackSubtitle.trim().length > 0) return fallbackSubtitle;
  return dict.defaultGameSubtitle;
}

export interface DetectLocaleOptions {
  navigatorLanguage?: string | null;
  storage?: Pick<Storage, 'getItem'> | null;
}

/**
 * Определяет стартовый язык: сохранённый в localStorage, иначе по navigator.language (ru* -> ru, остальное -> en).
 */
export function detectInitialLocale(options?: DetectLocaleOptions): Locale {
  const storage =
    options?.storage !== undefined
      ? options.storage
      : typeof window !== 'undefined'
        ? (() => {
            try {
              return window.localStorage;
            } catch {
              return null;
            }
          })()
        : null;

  if (storage) {
    try {
      const saved = storage.getItem(LOCALE_STORAGE_KEY);
      if (saved === 'en' || saved === 'ru') {
        return saved;
      }
    } catch {
      // Игнорируем ограничения доступа к localStorage
    }
  }

  const rawLang =
    options?.navigatorLanguage !== undefined
      ? (options.navigatorLanguage ?? '')
      : typeof navigator !== 'undefined'
        ? (navigator.language ?? '')
        : '';

  return rawLang.trim().toLowerCase().startsWith('ru') ? 'ru' : 'en';
}

export function persistLocale(locale: Locale, storage?: Pick<Storage, 'setItem'> | null): void {
  const target =
    storage !== undefined
      ? storage
      : typeof window !== 'undefined'
        ? (() => {
            try {
              return window.localStorage;
            } catch {
              return null;
            }
          })()
        : null;

  if (!target) return;
  try {
    target.setItem(LOCALE_STORAGE_KEY, locale);
  } catch {
    // Игнорируем ошибки записи (например, приватный режим)
  }
}

export function applyDocumentLocale(locale: Locale): void {
  if (typeof document === 'undefined') return;
  document.documentElement.lang = locale;
  document.title = MESSAGES[locale].pageTitle;
}
