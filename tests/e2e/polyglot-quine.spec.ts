import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const REPO_ROOT = process.cwd();
const DEFAULT_TEST_CARTRIDGE_PATH = path.resolve(REPO_ROOT, 'dist/cartridges/test.png');
const SHOWCASE_CARTRIDGE_PATHS = [
  path.resolve(REPO_ROOT, 'showcase/aether-spire.png'),
  path.resolve(REPO_ROOT, 'showcase/lamplight-pursuit.png'),
  path.resolve(REPO_ROOT, 'showcase/solar-cantilever.png'),
  path.resolve(REPO_ROOT, 'showcase/jade-serpent.png'),
  path.resolve(REPO_ROOT, 'showcase/horizon-drift.png'),
  path.resolve(REPO_ROOT, 'showcase/chroma-snake.png'),
  path.resolve(REPO_ROOT, 'showcase/vesper-ward.png'),
];
const SHOWCASE_BUDGET_BYTES: Record<string, number> = {
  'aether-spire.png': 550 * 1024,
  'lamplight-pursuit.png': 350 * 1024,
  'solar-cantilever.png': 400 * 1024,
  'jade-serpent.png': 320 * 1024,
  'horizon-drift.png': 380 * 1024,
  'chroma-snake.png': 150 * 1024,
  'vesper-ward.png': 200 * 1024,
};
const MAX_CARTRIDGE_BYTES = 550 * 1024;
const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const ALLOWED_PROTOCOLS = new Set(['file:', 'blob:', 'data:', 'about:']);

interface PolyglotSession {
  context: BrowserContext;
  page: Page;
  consoleErrors: string[];
  pageErrors: string[];
  externalRequests: string[];
}

function resolveCartridgePaths(): string[] {
  const fromEnv = process.env['CARTRIDGE_PATHS'] ?? process.env['CARTRIDGE_PATH'];
  if (fromEnv && fromEnv.trim().length > 0) {
    return fromEnv
      .split(',')
      .map((entry) => entry.trim())
      .filter((entry) => entry.length > 0)
      .map((entry) => path.resolve(REPO_ROOT, entry));
  }

  const resolved: string[] = [];
  for (const showcasePath of SHOWCASE_CARTRIDGE_PATHS) {
    if (fs.existsSync(showcasePath)) {
      resolved.push(showcasePath);
    }
  }
  if (fs.existsSync(DEFAULT_TEST_CARTRIDGE_PATH) || resolved.length === 0) {
    resolved.push(DEFAULT_TEST_CARTRIDGE_PATH);
  }
  return resolved;
}

function assertPngHeaderAndSize(filePath: string, maxBytes = MAX_CARTRIDGE_BYTES): void {
  expect(
    fs.existsSync(filePath),
    `Картридж не найден: ${filePath}. Сначала соберите его (например: npm run build:cartridge -- test).`,
  ).toBe(true);

  const stat = fs.statSync(filePath);
  expect(stat.size, `Пустой файл картриджа: ${filePath}`).toBeGreaterThan(PNG_SIGNATURE.length);
  expect(
    stat.size,
    `Размер ${path.basename(filePath)} (${stat.size} Б) превышает бюджет ${maxBytes} Б (${(maxBytes / 1024).toFixed(0)} КБ).`,
  ).toBeLessThanOrEqual(maxBytes);

  const header = Buffer.alloc(PNG_SIGNATURE.length);
  const fd = fs.openSync(filePath, 'r');
  try {
    fs.readSync(fd, header, 0, PNG_SIGNATURE.length, 0);
  } finally {
    fs.closeSync(fd);
  }
  expect(header.equals(PNG_SIGNATURE), `Неверная PNG-сигнатура в ${filePath}`).toBe(true);
}

function runValidatorGate(filePath: string, maxBytes = MAX_CARTRIDGE_BYTES): void {
  assertPngHeaderAndSize(filePath, maxBytes);

  const npmExecPath = process.env['npm_execpath'];
  const result = npmExecPath
    ? spawnSync(process.execPath, [npmExecPath, 'run', 'validate', '--', filePath], {
        cwd: REPO_ROOT,
        encoding: 'utf8',
      })
    : spawnSync('npm', ['run', 'validate', '--', filePath], {
        cwd: REPO_ROOT,
        encoding: 'utf8',
        shell: process.platform === 'win32',
      });

  const combinedOutput = [result.stdout, result.stderr].filter(Boolean).join('\n').trim();
  expect(
    result.error,
    `Не удалось запустить валидатор для ${filePath}: ${result.error?.message ?? ''}`,
  ).toBeUndefined();
  expect(
    result.status,
    `Валидатор вернул код ${String(result.status)} для ${filePath}:\n${combinedOutput}`,
  ).toBe(0);
}

function assertCleanSession(session: PolyglotSession, label: string): void {
  expect(session.consoleErrors, `${label}: console.error`).toEqual([]);
  expect(session.pageErrors, `${label}: uncaught pageerror`).toEqual([]);
  expect(session.externalRequests, `${label}: запрещённые сетевые запросы`).toEqual([]);
}

async function waitFrames(page: Page, count: number): Promise<void> {
  await page.evaluate(async (n) => {
    for (let i = 0; i < n; i += 1) {
      await new Promise<void>((resolve) => {
        requestAnimationFrame(() => resolve());
      });
    }
  }, count);
}

async function openPolyglotOffline(
  browser: Browser,
  pngPath: string,
  tmpDir: string,
  htmlFileName: string,
  options: { expectQuicksave: boolean; startMenuShotPath?: string },
): Promise<PolyglotSession> {
  const htmlPath = path.join(tmpDir, htmlFileName);
  fs.copyFileSync(pngPath, htmlPath);

  const context = await browser.newContext({
    offline: true,
    acceptDownloads: true,
    viewport: { width: 960, height: 540 },
  });
  const page = await context.newPage();

  const consoleErrors: string[] = [];
  const pageErrors: string[] = [];
  const externalRequests: string[] = [];

  page.on('console', (msg) => {
    if (msg.type() === 'error') {
      consoleErrors.push(msg.text());
    }
  });
  page.on('pageerror', (err) => {
    pageErrors.push(err.message);
  });
  page.on('request', (req) => {
    const url = req.url();
    try {
      const protocol = new URL(url).protocol;
      if (!ALLOWED_PROTOCOLS.has(protocol)) {
        externalRequests.push(url);
      }
    } catch {
      externalRequests.push(url);
    }
  });

  await page.goto(pathToFileURL(htmlPath).href, { waitUntil: 'load' });
  await page.waitForSelector('html[data-png-ready="1"]', { timeout: 10_000 });
  await expect(page.locator('html')).toHaveAttribute('data-png-paused', '1');

  const canvas = page.locator('#png-canvas');
  await expect(canvas).toBeVisible();
  const box = await canvas.boundingBox();
  expect(box, 'У #png-canvas отсутствует геометрия').not.toBeNull();
  expect(box?.width ?? 0).toBeGreaterThan(0);
  expect(box?.height ?? 0).toBeGreaterThan(0);

  // Проверяем стартовое меню-туториал #png-menu на паузе
  const menu = page.locator('#png-menu[role="dialog"]');
  const playBtn = page.locator('#png-play[data-png-play]');
  await expect(menu).toBeVisible();
  await expect(playBtn).toBeVisible();

  const savedBadge = page.locator('[data-png-saved]');
  if (options.expectQuicksave) {
    await expect(savedBadge).toBeVisible();
    await expect(playBtn).toHaveText('Resume');
  } else {
    await expect(savedBadge).toHaveCount(0);
    await expect(playBtn).toHaveText('Play');
  }

  if (options.startMenuShotPath) {
    fs.mkdirSync(path.dirname(options.startMenuShotPath), { recursive: true });
    await page.screenshot({ path: options.startMenuShotPath });
  }

  // Закрываем стартовое меню кликом по #png-play и проверяем запуск симуляции
  await playBtn.click();
  await expect(menu).toBeHidden();
  await expect(page.locator('html')).toHaveAttribute('data-png-paused', '0');

  // На десктопе (hasTouch: false) слой #png-touch-controls по умолчанию скрыт
  await expect(page.locator('html')).toHaveAttribute('data-png-touch', '0');
  const touchControls = page.locator('#png-touch-controls');
  if ((await touchControls.count()) > 0) {
    await expect(touchControls).toBeHidden();
  }

  await waitFrames(page, 8);

  const canvasMetrics = await page.evaluate(() => {
    const el = document.getElementById('png-canvas');
    const stateEl = document.getElementById('png-state');
    const engineEl = document.getElementById('png-engine');
    const snapEl = document.querySelector('#png-snap[data-png-snap]');

    return {
      isCanvas: el instanceof HTMLCanvasElement,
      width: el instanceof HTMLCanvasElement ? el.width : 0,
      height: el instanceof HTMLCanvasElement ? el.height : 0,
      hasStateScript: Boolean(stateEl?.textContent && stateEl.textContent.trim().length > 0),
      hasEngineScript: Boolean(engineEl?.textContent && engineEl.textContent.trim().length > 0),
      hasSnapButton: Boolean(snapEl),
      hasCleanedPngGarbage: !document.body.innerText.includes('IHDR'),
    };
  });

  expect(canvasMetrics.isCanvas).toBe(true);
  expect(canvasMetrics.width).toBeGreaterThan(0);
  expect(canvasMetrics.height).toBeGreaterThan(0);
  expect(canvasMetrics.hasStateScript).toBe(true);
  expect(canvasMetrics.hasEngineScript).toBe(true);
  expect(canvasMetrics.hasSnapButton).toBe(true);
  expect(canvasMetrics.hasCleanedPngGarbage).toBe(true);

  const session: PolyglotSession = {
    context,
    page,
    consoleErrors,
    pageErrors,
    externalRequests,
  };
  assertCleanSession(session, htmlFileName);
  return session;
}

for (const cartridgePath of resolveCartridgePaths()) {
  const cartridgeName = path.basename(cartridgePath);

  test.describe(`Polyglot & Quine gate: ${cartridgeName}`, () => {
    let tmpDir = '';

    test.beforeEach(() => {
      tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'playnewgame-e2e-'));
    });

    test.afterEach(() => {
      if (tmpDir && fs.existsSync(tmpDir)) {
        fs.rmSync(tmpDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
      }
    });

    test('offline file:// launch with #png-menu, Play, R restart, F9 Snap Quine, validate test2.png, and reload test2.html', async ({
      browser,
    }) => {
      // 1. Валидация исходного картриджа (PNG/CRC32/IHDR↔IDAT/pnGm/хвост/бюджет).
      const sourceBudget = SHOWCASE_BUDGET_BYTES[cartridgeName] ?? MAX_CARTRIDGE_BYTES;
      runValidatorGate(cartridgePath, sourceBudget);

      const startMenuShotTarget =
        process.env['START_MENU_SHOT_PATH'] &&
        cartridgeName === (process.env['START_MENU_SHOT_GAME'] ?? 'lamplight-pursuit.png')
          ? process.env['START_MENU_SHOT_PATH']
          : undefined;

      // 2. Копия .png → .html, офлайн-открытие по file://, проверка #png-menu → #png-play → живой canvas.
      const gen1 = await openPolyglotOffline(browser, cartridgePath, tmpDir, 'cartridge.html', {
        expectQuicksave: false,
        startMenuShotPath: startMenuShotTarget,
      });
      const snapPath = path.join(tmpDir, 'test2.png');

      try {
        // Проверка хоткея рестарта R во время активной игры (без возврата в стартовое меню и ошибок)
        await gen1.page.keyboard.press('KeyR');
        await expect(gen1.page.locator('#png-menu')).toBeHidden();
        await expect(gen1.page.locator('html')).toHaveAttribute('data-png-paused', '0');
        await waitFrames(gen1.page, 4);

        // 3. Триггер Quine Snap по F9 и перехват скачивания нового .png.
        const [download] = await Promise.all([
          gen1.page.waitForEvent('download'),
          gen1.page.keyboard.press('F9'),
        ]);
        expect(download.suggestedFilename()).toMatch(/\.png$/i);
        await download.saveAs(snapPath);
        assertCleanSession(gen1, 'cartridge.html (after F9 Snap)');
      } finally {
        await gen1.context.close();
      }

      // 4. Полная валидация скачанного test2.png тем же валидатором (чистый 960×540 canvas RGB).
      runValidatorGate(snapPath);

      // 5. Повторное офлайн-открытие test2.png как test2.html (квиксейв: Saved state + Resume) и кнопка #png-snap.
      const gen2 = await openPolyglotOffline(browser, snapPath, tmpDir, 'test2.html', {
        expectQuicksave: true,
      });
      const snap3Path = path.join(tmpDir, 'test3.png');

      try {
        const [download3] = await Promise.all([
          gen2.page.waitForEvent('download'),
          gen2.page.locator('#png-snap[data-png-snap]').click(),
        ]);
        expect(download3.suggestedFilename()).toMatch(/\.png$/i);
        await download3.saveAs(snap3Path);
        assertCleanSession(gen2, 'test2.html (after #png-snap click)');
      } finally {
        await gen2.context.close();
      }

      // 6. Контроль валидности файла третьего поколения (кнопка #png-snap).
      runValidatorGate(snap3Path);
    });
  });
}
