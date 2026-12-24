/**
 * Точка входа веб-плеера PlayNewGame (GitHub Pages).
 * Объединяет галерею, Drag & Drop, анимацию «оживающей фотографии»,
 * изолированный SandboxHost и сворачиваемую панель XRayInspector.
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
import {
  SandboxHost,
  inspectCartridgeBytes,
  triggerCartridgeDownload,
  type LoadedCartridge,
} from './sandbox-host';
import { XRayInspector } from './xray-inspector';

const STAGE_LABELS: Record<StageState, string> = {
  idle: 'Ожидание картриджа',
  holding: 'Стоп-кадр (150 мс)',
  scanning: 'Сканирование X-Ray (250 мс)',
  live: 'В эфире · Sandbox',
  error: 'Ошибка формата',
};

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
  destroy(): void;
}

export function mountWebPlayer(root: HTMLElement): WebPlayerHandle {
  const shell = createEl('div', 'app-shell');

  // Скрытый file input для выбора .png с диска
  const fileInput = createEl('input', 'sr-only');
  fileInput.type = 'file';
  fileInput.accept = 'image/png,.png';
  fileInput.setAttribute('data-file-input', '');
  fileInput.setAttribute('aria-label', 'Выбрать PNG-картридж');

  // Верхняя панель
  const topbar = createEl('header', 'topbar');
  const brand = createEl('div', 'brand');
  brand.append(createEl('span', 'brand-mark', '.PNG'));
  const brandText = createEl('div', 'brand-text');
  brandText.append(
    createEl('h1', undefined, 'PlayNewGame'),
    createEl('p', undefined, 'Целая игра в одном .png — оживает в плеере и работает офлайн'),
  );
  brand.append(brandText);

  const topActions = createEl('div', 'topbar-actions');
  const openBtn = createEl('button', 'btn btn-primary', 'Открыть .png');
  openBtn.type = 'button';
  openBtn.setAttribute('data-open-file', '');
  openBtn.addEventListener('click', () => fileInput.click());

  const headerXrayBtn = createEl('button', 'btn btn-secondary', 'X-Ray');
  headerXrayBtn.type = 'button';
  headerXrayBtn.setAttribute('data-header-xray-toggle', '');

  topActions.append(openBtn, headerXrayBtn);
  topbar.append(brand, topActions);

  // Основная сетка
  const workspace = createEl('main', 'workspace');
  const stageCol = createEl('div', 'stage-column');

  // Сцена плеера + Dropzone + «оживающая фотография» + Sandbox iframe
  const stageFrame = createEl('section', 'stage-frame');
  stageFrame.setAttribute('data-player-stage', '');
  stageFrame.setAttribute('aria-label', 'Игровая сцена и зона перетаскивания PNG');

  const sandboxContainer = createEl('div', 'stage-sandbox');
  const photoImg = createEl('img', 'stage-photo');
  photoImg.alt = 'Стоп-кадр картриджа';
  photoImg.setAttribute('data-living-photo', '');

  const scanCanvas = createEl('canvas', 'stage-scan-overlay');
  scanCanvas.setAttribute('data-scan-overlay', '');

  const dropOverlay = createEl('div', 'dropzone-overlay');
  dropOverlay.setAttribute('data-dropzone', '');
  dropOverlay.append(
    createEl('div', 'dropzone-icon', 'PNG'),
    createEl('h2', 'dropzone-title', 'Перетащите .png-картридж сюда'),
    createEl(
      'p',
      'dropzone-desc',
      'Картинка оживёт с того же кадра в изолированном sandbox iframe, а справа откроется X-Ray разбор всех байтов файла.',
    ),
  );
  const pickBtn = createEl('button', 'btn btn-primary', 'Выбрать .png с диска');
  pickBtn.type = 'button';
  pickBtn.addEventListener('click', () => fileInput.click());
  dropOverlay.append(pickBtn);

  const errorOverlay = createEl('div', 'stage-error');
  errorOverlay.setAttribute('data-stage-error', '');
  const errorTitle = createEl('h2', 'stage-error-title', 'Не удалось запустить картридж');
  const errorMsg = createEl('p', 'stage-error-msg', '');
  const errorRetryBtn = createEl('button', 'btn btn-secondary', 'Выбрать другой .png');
  errorRetryBtn.type = 'button';
  errorRetryBtn.addEventListener('click', () => fileInput.click());
  errorOverlay.append(errorTitle, errorMsg, errorRetryBtn);

  const dragHint = createEl('div', 'drag-hint');
  dragHint.append(createEl('div', 'drag-hint-pill', 'Отпустите .png-картридж для запуска'));

  stageFrame.append(sandboxContainer, photoImg, scanCanvas, dropOverlay, errorOverlay, dragHint);

  // Нижняя панель управления сценой
  const toolbar = createEl('div', 'stage-toolbar');
  const stageMeta = createEl('div', 'stage-meta');
  const stagePill = createEl('span', 'stage-pill', STAGE_LABELS.idle);
  stagePill.setAttribute('data-stage-pill', '');
  const stageFileName = createEl('span', 'stage-filename', 'Файл не выбран');
  stageFileName.setAttribute('data-stage-filename', '');
  stageMeta.append(stagePill, stageFileName);

  const stageActions = createEl('div', 'stage-actions');
  const reloadBtn = createEl('button', 'btn btn-ghost', 'Перезапустить');
  reloadBtn.type = 'button';
  reloadBtn.disabled = true;
  reloadBtn.setAttribute('data-stage-reload', '');

  const downloadBtn = createEl('button', 'btn btn-secondary', 'Скачать .png');
  downloadBtn.type = 'button';
  downloadBtn.disabled = true;
  downloadBtn.setAttribute('data-stage-download', '');

  stageActions.append(reloadBtn, downloadBtn);
  toolbar.append(stageMeta, stageActions);

  // Галерея картриджей
  const gallerySection = createEl('section', 'gallery-section');
  const galleryHeader = createEl('div', 'gallery-header');
  galleryHeader.append(
    createEl('h2', undefined, 'Галерея картриджей'),
    createEl(
      'p',
      undefined,
      'Нажмите «Запустить» или скачайте .png и переименуйте в .html для запуска офлайн',
    ),
  );
  const galleryGrid = createEl('div', 'gallery-grid');
  galleryGrid.setAttribute('data-gallery-grid', '');
  gallerySection.append(galleryHeader, galleryGrid);

  // Карточка «Создай свою игру с ИИ»
  const aiPromptSection = createAiPromptSection();

  stageCol.append(stageFrame, toolbar, gallerySection, aiPromptSection.element);

  // Колонка X-Ray инспектора
  const xrayCol = createEl('div', 'xray-column');
  const xrayInspector = new XRayInspector(xrayCol, {
    initiallyCollapsed: false,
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
  let activeCartridge: LoadedCartridge | null = null;
  let galleryItems: GalleryCartridge[] = [];

  const transition = new LivingPhotoTransition(stageFrame, photoImg, scanCanvas, {
    onStateChange: (state) => {
      stagePill.textContent = STAGE_LABELS[state];
      stagePill.setAttribute('data-state', state);
    },
    onReveal: () => {
      sandboxHost.focus();
    },
  });

  const refreshGallery = (): void => {
    renderGallery({
      container: galleryGrid,
      cartridges: galleryItems,
      activeFileName: activeCartridge?.fileName ?? null,
      onLaunch: (item) => {
        void launchGalleryItem(item);
      },
    });
  };

  const showError = (message: string, fileName?: string): void => {
    sandboxHost.unmount();
    transition.setError();
    errorMsg.textContent = message;
    if (fileName) {
      stageFileName.textContent = fileName;
    }
  };

  const loadBytes = async (bytes: Uint8Array, fileName: string): Promise<void> => {
    stageFileName.textContent = fileName;
    try {
      const cartridge = await inspectCartridgeBytes(bytes, { fileName });
      activeCartridge = cartridge;
      reloadBtn.disabled = false;
      downloadBtn.disabled = false;
      xrayInspector.renderCartridge(cartridge);
      refreshGallery();

      if (!cartridge.parsed.engineJs) {
        showError(
          'В PNG-файле не найден встроенный движок #png-engine. Справа показан X-Ray разбор чанков.',
          fileName,
        );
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
        throw new Error(`Не удалось загрузить ${item.fileName} (HTTP ${response.status})`);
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
    destroy(): void {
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
