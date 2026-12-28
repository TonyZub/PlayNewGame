/**
 * Точка входа веб-плеера PlayNewGame (playnewgame.dev).
 * Объединяет галерею, Drag & Drop, анимацию «оживающей фотографии»,
 * изолированный SandboxHost, сворачиваемую панель XRayInspector,
 * AI Cartridge Builder и переключатель языка EN / RU (#lang-toggle).
 */

import './styles.css';
import { createAiPromptSection } from './ai-prompt';
import {
  LivingPhotoTransition,
  attachDropzone,
  loadGalleryManifest,
  renderGallery,
  type GalleryCartridge,
  type StageState,
} from './dropzone';
import { FullscreenController } from './fullscreen';
import {
  applyDocumentLocale,
  detectInitialLocale,
  getMessages,
  persistLocale,
  type Locale,
} from './i18n';
import {
  SandboxHost,
  inspectCartridgeBytes,
  triggerCartridgeDownload,
  type LoadedCartridge,
} from './sandbox-host';
import { XRayInspector } from './xray-inspector';

function createEl<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

export interface WebPlayerHandle {
  loadBytes(bytes: Uint8Array, fileName: string): Promise<void>;
  setLocale(locale: Locale): void;
  getLocale(): Locale;
  destroy(): void;
}

export function mountWebPlayer(root: HTMLElement): WebPlayerHandle {
  let locale: Locale = detectInitialLocale();
  applyDocumentLocale(locale);

  let currentStageState: StageState = 'idle';
  let activeCartridge: LoadedCartridge | null = null;
  let activeFileName: string | null = null;
  let galleryItems: GalleryCartridge[] = [];

  const shell = createEl('div', 'app-shell');

  // Скрытый file input для выбора .png с диска
  const fileInput = createEl('input', 'sr-only');
  fileInput.type = 'file';
  fileInput.accept = 'image/png,.png';
  fileInput.setAttribute('data-file-input', '');

  // Верхняя панель
  const topbar = createEl('header', 'topbar');
  const brand = createEl('div', 'brand');
  brand.append(createEl('span', 'brand-mark', '.PNG'));
  const brandText = createEl('div', 'brand-text');
  const brandTitle = createEl('h1', undefined, 'PlayNewGame');
  const brandTagline = createEl('p');
  brandText.append(brandTitle, brandTagline);
  brand.append(brandText);

  const topActions = createEl('div', 'topbar-actions');

  const langToggleBtn = createEl('button', 'btn btn-ghost lang-toggle');
  langToggleBtn.id = 'lang-toggle';
  langToggleBtn.type = 'button';
  langToggleBtn.setAttribute('data-lang-toggle', '');
  const langEnSpan = createEl('span', 'lang-opt', 'EN');
  langEnSpan.setAttribute('data-lang-opt', 'en');
  const langSep = createEl('span', 'lang-sep', '|');
  langSep.setAttribute('aria-hidden', 'true');
  const langRuSpan = createEl('span', 'lang-opt', 'RU');
  langRuSpan.setAttribute('data-lang-opt', 'ru');
  langToggleBtn.append(langEnSpan, langSep, langRuSpan);

  const openBtn = createEl('button', 'btn btn-primary');
  openBtn.type = 'button';
  openBtn.setAttribute('data-open-file', '');
  openBtn.addEventListener('click', () => fileInput.click());

  const headerXrayBtn = createEl('button', 'btn btn-secondary');
  headerXrayBtn.type = 'button';
  headerXrayBtn.setAttribute('data-header-xray-toggle', '');

  topActions.append(langToggleBtn, openBtn, headerXrayBtn);
  topbar.append(brand, topActions);

  // Основная сетка
  const workspace = createEl('main', 'workspace');
  const stageCol = createEl('div', 'stage-column');

  // Сцена плеера + Dropzone + «оживающая фотография» + Sandbox iframe
  const stageFrame = createEl('section', 'stage-frame');
  stageFrame.setAttribute('data-player-stage', '');

  const sandboxContainer = createEl('div', 'stage-sandbox');
  const photoImg = createEl('img', 'stage-photo');
  photoImg.setAttribute('data-living-photo', '');

  const scanCanvas = createEl('canvas', 'stage-scan-overlay');
  scanCanvas.setAttribute('data-scan-overlay', '');

  const dropOverlay = createEl('div', 'dropzone-overlay');
  dropOverlay.setAttribute('data-dropzone', '');
  const dropTitle = createEl('h2', 'dropzone-title');
  const dropDesc = createEl('p', 'dropzone-desc');
  const pickBtn = createEl('button', 'btn btn-primary');
  pickBtn.type = 'button';
  pickBtn.addEventListener('click', () => fileInput.click());
  dropOverlay.append(createEl('div', 'dropzone-icon', 'PNG'), dropTitle, dropDesc, pickBtn);

  const errorOverlay = createEl('div', 'stage-error');
  errorOverlay.setAttribute('data-stage-error', '');
  const errorTitle = createEl('h2', 'stage-error-title');
  const errorMsg = createEl('p', 'stage-error-msg', '');
  const errorRetryBtn = createEl('button', 'btn btn-secondary');
  errorRetryBtn.type = 'button';
  errorRetryBtn.addEventListener('click', () => fileInput.click());
  errorOverlay.append(errorTitle, errorMsg, errorRetryBtn);

  const dragHint = createEl('div', 'drag-hint');
  const dragHintPill = createEl('div', 'drag-hint-pill');
  dragHint.append(dragHintPill);

  const fsExitBtn = createEl('button', 'stage-fs-exit');
  fsExitBtn.type = 'button';
  fsExitBtn.setAttribute('data-stage-fullscreen-exit', '');

  stageFrame.append(
    sandboxContainer,
    photoImg,
    scanCanvas,
    dropOverlay,
    errorOverlay,
    dragHint,
    fsExitBtn,
  );

  // Нижняя панель управления сценой
  const toolbar = createEl('div', 'stage-toolbar');
  const stageMeta = createEl('div', 'stage-meta');
  const stagePill = createEl('span', 'stage-pill');
  stagePill.setAttribute('data-stage-pill', '');
  const stageFileName = createEl('span', 'stage-filename');
  stageFileName.setAttribute('data-stage-filename', '');
  stageMeta.append(stagePill, stageFileName);

  const stageActions = createEl('div', 'stage-actions');
  const fullscreenBtn = createEl('button', 'btn btn-ghost');
  fullscreenBtn.id = 'fullscreen-btn';
  fullscreenBtn.type = 'button';
  fullscreenBtn.disabled = true;
  fullscreenBtn.setAttribute('data-stage-fullscreen', '');
  fullscreenBtn.setAttribute('aria-pressed', 'false');

  const reloadBtn = createEl('button', 'btn btn-ghost');
  reloadBtn.type = 'button';
  reloadBtn.disabled = true;
  reloadBtn.setAttribute('data-stage-reload', '');

  const downloadBtn = createEl('button', 'btn btn-secondary');
  downloadBtn.type = 'button';
  downloadBtn.disabled = true;
  downloadBtn.setAttribute('data-stage-download', '');

  stageActions.append(fullscreenBtn, reloadBtn, downloadBtn);
  toolbar.append(stageMeta, stageActions);

  // Галерея картриджей
  const gallerySection = createEl('section', 'gallery-section');
  const galleryHeader = createEl('div', 'gallery-header');
  const galleryTitle = createEl('h2');
  const galleryHint = createEl('p');
  galleryHeader.append(galleryTitle, galleryHint);
  const galleryGrid = createEl('div', 'gallery-grid');
  galleryGrid.setAttribute('data-gallery-grid', '');
  gallerySection.append(galleryHeader, galleryGrid);

  // Карточка «Создай свою игру с ИИ» / «Create Your Own Game with AI»
  const aiPromptSection = createAiPromptSection({ locale });

  stageCol.append(stageFrame, toolbar, gallerySection, aiPromptSection.element);

  // Колонка X-Ray инспектора
  const xrayCol = createEl('div', 'xray-column');
  const xrayInspector = new XRayInspector(xrayCol, {
    initiallyCollapsed: false,
    locale,
    onCollapseChange: (collapsed) => {
      workspace.classList.toggle('is-xray-collapsed', collapsed);
      headerXrayBtn.setAttribute('aria-pressed', String(!collapsed));
    },
  });
  headerXrayBtn.setAttribute('aria-pressed', 'true');
  headerXrayBtn.addEventListener('click', () => {
    xrayInspector.setCollapsed(!xrayInspector.isCollapsed());
  });

  workspace.append(stageCol, xrayCol);
  shell.append(fileInput, topbar, workspace);
  root.replaceChildren(shell);

  // Контроллеры
  const sandboxHost = new SandboxHost(sandboxContainer);

  const updateFullscreenLabels = (active: boolean): void => {
    const m = getMessages(locale);
    fullscreenBtn.textContent = active ? m.fullscreenExit : m.fullscreenEnter;
    fullscreenBtn.setAttribute('aria-pressed', String(active));
    fullscreenBtn.setAttribute('data-fullscreen', String(active));
    fsExitBtn.textContent = `✕ ${m.fullscreenExit}`;
    fsExitBtn.setAttribute('aria-label', m.fullscreenExit);
  };

  const fullscreen = new FullscreenController({
    target: stageFrame,
    onChange: (fsState) => {
      updateFullscreenLabels(fsState.active);
      if (fsState.active) {
        sandboxHost.focus();
      }
    },
  });

  fullscreenBtn.addEventListener('click', () => {
    void fullscreen.toggle();
  });

  fsExitBtn.addEventListener('click', () => {
    void fullscreen.exit();
  });

  const refreshGallery = (): void => {
    renderGallery({
      container: galleryGrid,
      cartridges: galleryItems,
      activeFileName: activeCartridge?.fileName ?? null,
      locale,
      onLaunch: (item) => {
        void launchGalleryItem(item);
      },
    });
  };

  const applyLocaleToUi = (): void => {
    const m = getMessages(locale);
    applyDocumentLocale(locale);

    fileInput.setAttribute('aria-label', m.fileInputAria);
    brandTagline.textContent = m.brandTagline;
    openBtn.textContent = m.openPng;
    headerXrayBtn.textContent = m.xrayBtn;

    langToggleBtn.setAttribute('aria-label', m.langToggleAria);
    langToggleBtn.setAttribute('data-locale', locale);
    langEnSpan.classList.toggle('is-active', locale === 'en');
    langRuSpan.classList.toggle('is-active', locale === 'ru');

    stageFrame.setAttribute('aria-label', m.stageAria);
    photoImg.alt = m.livingPhotoAlt;
    dropTitle.textContent = m.dropTitle;
    dropDesc.textContent = m.dropDesc;
    pickBtn.textContent = m.pickFile;
    dragHintPill.textContent = m.dragHint;
    errorTitle.textContent = m.errorTitle;
    errorRetryBtn.textContent = m.errorRetry;

    stagePill.textContent = m.stageLabels[currentStageState];
    stagePill.setAttribute('data-state', currentStageState);
    if (!activeFileName) {
      stageFileName.textContent = m.noFileSelected;
    }

    updateFullscreenLabels(fullscreen.isActive());
    reloadBtn.textContent = m.reload;
    downloadBtn.textContent = m.downloadPng;

    galleryTitle.textContent = m.galleryTitle;
    galleryHint.textContent = m.galleryHint;

    xrayInspector.setLocale(locale);
    aiPromptSection.setLocale(locale);
    refreshGallery();
  };

  const setLocale = (nextLocale: Locale): void => {
    locale = nextLocale;
    persistLocale(locale);
    applyLocaleToUi();
  };

  langToggleBtn.addEventListener('click', () => {
    setLocale(locale === 'en' ? 'ru' : 'en');
  });

  const transition = new LivingPhotoTransition(stageFrame, photoImg, scanCanvas, {
    onStateChange: (state) => {
      currentStageState = state;
      stagePill.textContent = getMessages(locale).stageLabels[state];
      stagePill.setAttribute('data-state', state);
    },
    onReveal: () => {
      sandboxHost.focus();
    },
  });

  applyLocaleToUi();

  const showError = (message: string, fileName?: string): void => {
    if (fullscreen.isActive()) {
      void fullscreen.exit();
    }
    sandboxHost.unmount();
    transition.setError();
    errorMsg.textContent = message;
    if (fileName) {
      activeFileName = fileName;
      stageFileName.textContent = fileName;
    }
  };

  const loadBytes = async (bytes: Uint8Array, fileName: string): Promise<void> => {
    activeFileName = fileName;
    stageFileName.textContent = fileName;
    try {
      const cartridge = await inspectCartridgeBytes(bytes, { fileName });
      activeCartridge = cartridge;
      fullscreenBtn.disabled = false;
      reloadBtn.disabled = false;
      downloadBtn.disabled = false;
      xrayInspector.renderCartridge(cartridge);
      refreshGallery();

      if (!cartridge.parsed.engineJs) {
        fullscreenBtn.disabled = true;
        showError(getMessages(locale).errorNoEngine, fileName);
        return;
      }

      const readyPromise = new Promise<void>((resolve) => {
        sandboxHost.mount(cartridge, () => resolve());
      });

      await transition.start(cartridge.bytes, readyPromise, {
        resolution: cartridge.parsed.ihdr
          ? [cartridge.parsed.ihdr.width, cartridge.parsed.ihdr.height]
          : null,
      });
    } catch (err) {
      activeCartridge = null;
      fullscreenBtn.disabled = true;
      reloadBtn.disabled = true;
      downloadBtn.disabled = true;
      xrayInspector.renderEmpty();
      refreshGallery();
      showError(err instanceof Error ? err.message : String(err), fileName);
    }
  };

  const launchGalleryItem = async (item: GalleryCartridge): Promise<void> => {
    stageFrame.scrollIntoView({ block: 'start' });
    try {
      const response = await fetch(item.url, { cache: 'no-store' });
      if (!response.ok) {
        throw new Error(getMessages(locale).errorLoadFailed(item.fileName, response.status));
      }
      const bytes = new Uint8Array(await response.arrayBuffer());
      await loadBytes(bytes, item.fileName);
    } catch (err) {
      showError(err instanceof Error ? err.message : String(err), item.fileName);
    }
  };

  reloadBtn.addEventListener('click', () => {
    if (activeCartridge) {
      void loadBytes(activeCartridge.bytes, activeCartridge.fileName);
    }
  });

  downloadBtn.addEventListener('click', () => {
    if (activeCartridge) {
      triggerCartridgeDownload(activeCartridge.bytes, activeCartridge.fileName);
    }
  });

  // Подключаем Drag & Drop на сцену и на всё окно
  const detachDropzone = attachDropzone({
    dropTarget: stageFrame,
    fileInput,
    getLocale: () => locale,
    onFileSelected: (bytes, fileName) => loadBytes(bytes, fileName),
    onError: (msg) => showError(msg),
  });

  const onWindowDragOver = (e: DragEvent): void => {
    e.preventDefault();
  };
  const onWindowDrop = (e: DragEvent): void => {
    if (!stageFrame.contains(e.target as Node | null)) {
      e.preventDefault();
      const file = e.dataTransfer?.files[0];
      if (file) {
        void file
          .arrayBuffer()
          .then((buf) => loadBytes(new Uint8Array(buf), file.name))
          .catch((err: unknown) => showError(err instanceof Error ? err.message : String(err)));
      }
    }
  };
  window.addEventListener('dragover', onWindowDragOver);
  window.addEventListener('drop', onWindowDrop);

  // Загружаем манифест галереи
  void loadGalleryManifest().then((items) => {
    galleryItems = items;
    refreshGallery();
  });

  return {
    loadBytes,
    setLocale,
    getLocale(): Locale {
      return locale;
    },
    destroy(): void {
      fullscreen.destroy();
      detachDropzone();
      window.removeEventListener('dragover', onWindowDragOver);
      window.removeEventListener('drop', onWindowDrop);
      transition.cancel();
      sandboxHost.destroy();
      aiPromptSection.destroy();
    },
  };
}

const appRoot = typeof document !== 'undefined' ? document.getElementById('app') : null;
if (appRoot) {
  mountWebPlayer(appRoot);
}
