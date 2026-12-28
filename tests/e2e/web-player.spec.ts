import { expect, test } from '@playwright/test';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';

const REPO_ROOT = process.cwd();
const PLAYER_DIST_DIR = path.resolve(REPO_ROOT, 'packages/web-player/dist');
const AETHER_CARTRIDGE_PATH = path.resolve(REPO_ROOT, 'showcase/aether-spire.png');
const LAMPLIGHT_CARTRIDGE_PATH = path.resolve(REPO_ROOT, 'showcase/lamplight-pursuit.png');
const SOLAR_CARTRIDGE_PATH = path.resolve(REPO_ROOT, 'showcase/solar-cantilever.png');
const JADE_CARTRIDGE_PATH = path.resolve(REPO_ROOT, 'showcase/jade-serpent.png');
const HORIZON_CARTRIDGE_PATH = path.resolve(REPO_ROOT, 'showcase/horizon-drift.png');
const CHROMA_CARTRIDGE_PATH = path.resolve(REPO_ROOT, 'showcase/chroma-snake.png');
const VESPER_CARTRIDGE_PATH = path.resolve(REPO_ROOT, 'showcase/vesper-ward.png');

const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
};

function runNpmScript(args: string[]): void {
  const npmExecPath = process.env['npm_execpath'];
  const result = npmExecPath
    ? spawnSync(process.execPath, [npmExecPath, ...args], {
        cwd: REPO_ROOT,
        encoding: 'utf8',
      })
    : spawnSync('npm', args, {
        cwd: REPO_ROOT,
        encoding: 'utf8',
        shell: process.platform === 'win32',
      });

  if (result.status !== 0) {
    const out = [result.stdout, result.stderr].filter(Boolean).join('\n');
    throw new Error(`npm ${args.join(' ')} failed (${String(result.status)}):\n${out}`);
  }
}

async function startStaticServer(rootDir: string): Promise<{ server: http.Server; url: string }> {
  const server = http.createServer((req, res) => {
    const reqPath = decodeURIComponent((req.url ?? '/').split('?')[0]);
    const rel = reqPath === '/' ? 'index.html' : reqPath.replace(/^\/+/, '');
    const filePath = path.resolve(rootDir, rel);

    if (
      !filePath.startsWith(rootDir) ||
      !fs.existsSync(filePath) ||
      !fs.statSync(filePath).isFile()
    ) {
      res.writeHead(404);
      res.end('Not Found');
      return;
    }

    const ext = path.extname(filePath).toLowerCase();
    res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] ?? 'application/octet-stream' });
    fs.createReadStream(filePath).pipe(res);
  });

  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve());
  });

  const addr = server.address() as AddressInfo;
  return { server, url: `http://127.0.0.1:${addr.port}` };
}

test.describe('@playnewgame/web-player showcase E2E', () => {
  let server: http.Server | null = null;
  let baseUrl = '';

  test.beforeAll(async () => {
    for (const filePath of [
      AETHER_CARTRIDGE_PATH,
      LAMPLIGHT_CARTRIDGE_PATH,
      SOLAR_CARTRIDGE_PATH,
      JADE_CARTRIDGE_PATH,
      HORIZON_CARTRIDGE_PATH,
      CHROMA_CARTRIDGE_PATH,
      VESPER_CARTRIDGE_PATH,
    ]) {
      expect(fs.existsSync(filePath), `Витринный картридж не найден: ${filePath}`).toBe(true);
    }

    const manifestPath = path.join(PLAYER_DIST_DIR, 'cartridges', 'manifest.json');
    if (!fs.existsSync(path.join(PLAYER_DIST_DIR, 'index.html')) || !fs.existsSync(manifestPath)) {
      runNpmScript(['run', 'build', '--workspace=@playnewgame/web-player']);
    }

    const started = await startStaticServer(PLAYER_DIST_DIR);
    server = started.server;
    baseUrl = started.url;
  });

  test.afterAll(async () => {
    if (server) {
      await new Promise<void>((resolve) => {
        server?.close(() => resolve());
      });
    }
  });

  test('renders both showcase cartridges in gallery, launches them in sandbox iframe, and populates X-Ray', async ({
    browser,
  }) => {
    const context = await browser.newContext({
      acceptDownloads: true,
      locale: 'en-US',
      permissions: ['clipboard-read', 'clipboard-write'],
      viewport: { width: 1440, height: 960 },
    });
    const page = await context.newPage();

    const consoleErrors: string[] = [];
    const pageErrors: string[] = [];
    const httpErrors: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });
    page.on('pageerror', (err) => {
      pageErrors.push(err.message);
    });
    page.on('response', (res) => {
      if (res.status() >= 400) {
        httpErrors.push(`${res.status()} ${res.url()}`);
      }
    });

    try {
      await page.goto(baseUrl, { waitUntil: 'networkidle' });

      // 0. Проверяем фавикон, CNAME, canonical, OpenGraph и theme-color без 404 в собранной статике
      const cnamePath = path.join(PLAYER_DIST_DIR, 'CNAME');
      expect(fs.existsSync(cnamePath), 'dist/CNAME отсутствует после vite build').toBe(true);
      expect(fs.readFileSync(cnamePath, 'utf8').trim()).toBe('playnewgame.dev');

      await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
        'href',
        'https://playnewgame.dev/',
      );
      await expect(page.locator('meta[property="og:url"]')).toHaveAttribute(
        'content',
        'https://playnewgame.dev/',
      );
      await expect(page.locator('meta[property="og:type"]')).toHaveAttribute('content', 'website');
      await expect(page.locator('meta[property="og:title"]')).toHaveAttribute(
        'content',
        /PlayNewGame/,
      );
      await expect(page.locator('meta[property="og:description"]')).toHaveAttribute(
        'content',
        /PNG\/HTML/i,
      );
      await expect(page.locator('link[rel="icon"]')).toHaveAttribute('href', './favicon.svg');
      await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute('content', '#0b0f17');
      const faviconRes = await page.request.get(`${baseUrl}/favicon.svg`);
      expect(faviconRes.status()).toBe(200);
      expect(faviconRes.headers()['content-type'] ?? '').toContain('image/svg+xml');
      expect(await faviconRes.text()).toContain('<svg');

      // 0b. Проверяем автоопределение локали EN на en-US и переключатель #lang-toggle
      await expect(page.locator('html')).toHaveAttribute('lang', 'en');
      const langToggle = page.locator('#lang-toggle');
      await expect(langToggle).toBeVisible();
      await expect(langToggle).toHaveAttribute('data-locale', 'en');

      // 1. В галерее присутствуют все 7 витринных картриджей (Aether Spire — первой, флагманской карточкой)
      const expectedIds = [
        'aether-spire',
        'lamplight-pursuit',
        'solar-cantilever',
        'jade-serpent',
        'horizon-drift',
        'chroma-snake',
        'vesper-ward',
      ];
      for (const id of expectedIds) {
        await expect(page.locator(`[data-gallery-card="${id}"]`)).toBeVisible();
      }
      const renderedCardIds = await page
        .locator('[data-gallery-card]')
        .evaluateAll((els) => els.map((el) => el.getAttribute('data-gallery-card')));
      expect(renderedCardIds).toEqual(expectedIds);
      await expect(page.locator('[data-gallery-card="aether-spire"]')).toContainText(/FLAGSHIP/i);
      await expect(page.locator('[data-gallery-card="chroma-snake"]')).toContainText(
        /external AI|внешним ИИ/i,
      );
      await expect(page.locator('[data-gallery-card="vesper-ward"]')).toContainText(
        /3D corridor FPS|3D коридорный FPS/i,
      );

      const thumbWidths = await page
        .locator('.gallery-thumb')
        .evaluateAll((imgs) => imgs.map((img) => (img as HTMLImageElement).naturalWidth));
      expect(thumbWidths).toEqual([960, 960, 960, 960, 960, 960, 960]);

      // 2. Запускаем Vesper Ward из галереи → «оживающая фотография» → sandbox iframe + X-Ray
      await page.locator('[data-gallery-launch="vesper-ward"]').click();

      const stage = page.locator('[data-player-stage]');
      await expect(stage).toHaveAttribute('data-stage-state', 'live', { timeout: 10_000 });

      const iframeEl = page.locator('iframe[data-sandbox-iframe]');
      await expect(iframeEl).toBeVisible();
      await expect(iframeEl).toHaveAttribute('sandbox', 'allow-scripts allow-downloads');
      await expect(iframeEl).toHaveAttribute('allow', 'fullscreen');
      expect(await iframeEl.evaluate((el) => (el as HTMLIFrameElement).allowFullscreen)).toBe(true);

      const frame = page.frameLocator('iframe[data-sandbox-iframe]');
      await expect(frame.locator('html')).toHaveAttribute('data-png-ready', '1', {
        timeout: 10_000,
      });
      await expect(frame.locator('html')).toHaveAttribute('data-png-paused', '1');
      await expect(frame.locator('#png-menu[role="dialog"]')).toBeVisible();
      await frame.locator('#png-play[data-png-play]').click();
      await expect(frame.locator('#png-menu')).toBeHidden();
      await expect(frame.locator('html')).toHaveAttribute('data-png-paused', '0');

      const canvas = frame.locator('#png-canvas');
      await expect(canvas).toBeVisible();
      expect(
        await canvas.evaluate((el) => ({
          w: (el as HTMLCanvasElement).width,
          h: (el as HTMLCanvasElement).height,
        })),
      ).toEqual({ w: 960, h: 540 });

      await expect(page.locator('[data-xray-status="ok"]')).toContainText(
        /Polyglot compatibility verified|Полиглот-совместимость проверена/,
      );
      await expect(page.locator('[data-xray-status="ok"]')).toContainText('vesper-ward.png');
      await expect(page.locator('[data-xray-budget-bar]')).toBeVisible();

      const vesperChunks = await page
        .locator('[data-chunk-type]')
        .evaluateAll((els) => els.map((el) => el.getAttribute('data-chunk-type')));
      expect(vesperChunks).toEqual(['IHDR', 'IDAT', 'pnGm', 'IEND', 'POLYGLOT_TAIL']);

      // 3. Загружаем флагман Aether Spire через выбор файла (как Drag & Drop с диска)
      await page.locator('[data-file-input]').setInputFiles(AETHER_CARTRIDGE_PATH);
      await expect(stage).toHaveAttribute('data-stage-state', 'live', { timeout: 10_000 });
      await expect(frame.locator('html')).toHaveAttribute('data-png-ready', '1', {
        timeout: 10_000,
      });
      await expect(frame.locator('html')).toHaveAttribute('data-png-paused', '1');
      await expect(frame.locator('#png-menu[role="dialog"]')).toBeVisible();
      await frame.locator('#png-play[data-png-play]').click();
      await expect(frame.locator('#png-menu')).toBeHidden();
      await expect(frame.locator('html')).toHaveAttribute('data-png-paused', '0');
      await expect(page.locator('[data-xray-status="ok"]')).toContainText('aether-spire.png');

      const aetherChunks = await page
        .locator('[data-chunk-type]')
        .evaluateAll((els) => els.map((el) => el.getAttribute('data-chunk-type')));
      expect(aetherChunks).toEqual(['IHDR', 'IDAT', 'pnGm', 'IEND', 'POLYGLOT_TAIL']);

      // Даём 3D-сцене отрисовать несколько кадров перед снимком витрины
      await frame.locator('#png-canvas').evaluate(async () => {
        for (let i = 0; i < 4; i += 1) {
          await new Promise<void>((r) => {
            requestAnimationFrame(() => r());
          });
        }
      });

      // 3b. Проверяем кнопку #fullscreen-btn (вход в fullscreen / pseudo-fullscreen, 100vw×100vh и выход)
      const fullscreenBtn = page.locator('#fullscreen-btn');
      const fsExitBtn = page.locator('[data-stage-fullscreen-exit]');
      await expect(fullscreenBtn).toBeVisible();
      await expect(fullscreenBtn).toBeEnabled();
      await expect(fullscreenBtn).toHaveText('Fullscreen');
      await expect(fullscreenBtn).toHaveAttribute('aria-pressed', 'false');
      await expect(fsExitBtn).toBeHidden();

      await fullscreenBtn.click();
      await expect(stage).toHaveAttribute('data-fullscreen', /^(native|pseudo)$/);
      await expect(fullscreenBtn).toHaveAttribute('aria-pressed', 'true');
      await expect(fullscreenBtn).toHaveText('Exit fullscreen');
      await expect(fsExitBtn).toBeVisible();
      await expect(fsExitBtn).toContainText('Exit fullscreen');

      const fsMetrics = await page.evaluate(() => {
        const stageEl = document.querySelector('[data-player-stage]');
        const iframe = document.querySelector('iframe[data-sandbox-iframe]');
        const stageRect = stageEl?.getBoundingClientRect();
        const iframeRect = iframe?.getBoundingClientRect();
        return {
          vw: window.innerWidth,
          vh: window.innerHeight,
          stageW: stageRect?.width ?? 0,
          stageH: stageRect?.height ?? 0,
          iframeW: iframeRect?.width ?? 0,
          iframeH: iframeRect?.height ?? 0,
        };
      });
      expect(fsMetrics.stageW).toBeGreaterThanOrEqual(fsMetrics.vw - 2);
      expect(fsMetrics.stageH).toBeGreaterThanOrEqual(fsMetrics.vh - 2);
      expect(fsMetrics.iframeW).toBeGreaterThanOrEqual(fsMetrics.vw - 2);
      expect(fsMetrics.iframeH).toBeGreaterThanOrEqual(fsMetrics.vh - 2);

      const fsShotPath = process.env['WEB_PLAYER_FULLSCREEN_SHOT_PATH'];
      if (fsShotPath) {
        await frame.locator('#png-canvas').evaluate(async () => {
          for (let i = 0; i < 4; i += 1) {
            await new Promise<void>((r) => {
              requestAnimationFrame(() => r());
            });
          }
        });
        fs.mkdirSync(path.dirname(fsShotPath), { recursive: true });
        await page.screenshot({ path: fsShotPath });
      }

      await fsExitBtn.click();
      await expect(stage).not.toHaveAttribute('data-fullscreen', /.+/);
      await expect(fullscreenBtn).toHaveAttribute('aria-pressed', 'false');
      await expect(fullscreenBtn).toHaveText('Fullscreen');
      await expect(fsExitBtn).toBeHidden();

      // 4. Проверяем блок AI Cartridge Builder и кнопку #copy-ai-prompt (на EN)
      const aiSection = page.locator('[data-ai-prompt-section]');
      await expect(aiSection).toBeVisible();
      await expect(aiSection).toContainText('Create Your Own Game with AI');
      await expect(page.locator('[data-ai-prompt-text]')).toContainText(
        'docs/architecture/create-game-skill.md',
      );
      const skillLink = page.locator('[data-ai-skill-link]');
      await expect(skillLink).toHaveAttribute(
        'href',
        'https://github.com/TonyZub/PlayNewGame/blob/main/docs/architecture/create-game-skill.md',
      );

      const copyPromptBtn = page.locator('#copy-ai-prompt');
      await expect(copyPromptBtn).toBeVisible();
      await copyPromptBtn.click();
      await expect(copyPromptBtn).toHaveAttribute('data-copied', 'true');
      await expect(copyPromptBtn).toContainText(/Copied!|Скопировано!/);

      const clipboardText = await page.evaluate(() => navigator.clipboard.readText());
      expect(clipboardText).toContain('https://github.com/TonyZub/PlayNewGame');
      expect(clipboardText).toContain('docs/architecture/create-game-skill.md');

      const shotPath = process.env['WEB_PLAYER_SHOT_PATH'];
      if (shotPath) {
        await stage.scrollIntoViewIfNeeded();
        await frame.locator('#png-canvas').evaluate(async () => {
          for (let i = 0; i < 4; i += 1) {
            await new Promise<void>((r) => {
              requestAnimationFrame(() => r());
            });
          }
        });
        fs.mkdirSync(path.dirname(shotPath), { recursive: true });
        await page.screenshot({ path: shotPath, fullPage: true });
      }

      // 4b. Переключаем язык EN -> RU через #lang-toggle (без остановки sandbox iframe) и проверяем localStorage
      await langToggle.click();
      await expect(page.locator('html')).toHaveAttribute('lang', 'ru');
      await expect(langToggle).toHaveAttribute('data-locale', 'ru');
      await expect(fullscreenBtn).toHaveText('На весь экран');
      await fullscreenBtn.click();
      await expect(fullscreenBtn).toHaveText('Свернуть');
      await expect(fsExitBtn).toContainText('Свернуть');
      await fsExitBtn.click();
      await expect(fullscreenBtn).toHaveText('На весь экран');
      await expect(page.locator('[data-xray-status="ok"]')).toContainText(
        'Полиглот-совместимость проверена',
      );
      await expect(page.locator('[data-gallery-card="vesper-ward"]')).toContainText(
        '3D коридорный FPS',
      );
      await expect(aiSection).toContainText('Создай свою игру с ИИ');
      expect(await page.evaluate(() => localStorage.getItem('playnewgame:locale'))).toBe('ru');

      // 5. Проверяем скачивание .png из X-Ray и сворачивание панели
      const [download] = await Promise.all([
        page.waitForEvent('download'),
        page.locator('[data-xray-download]').click(),
      ]);
      expect(download.suggestedFilename()).toBe('aether-spire.png');

      const xrayPanel = page.locator('[data-xray-panel]');
      await expect(xrayPanel).toHaveAttribute('data-collapsed', 'false');
      await page.locator('[data-xray-toggle]').click();
      await expect(xrayPanel).toHaveAttribute('data-collapsed', 'true');
      await page.locator('[data-xray-toggle]').click();
      await expect(xrayPanel).toHaveAttribute('data-collapsed', 'false');

      // 6. Проверяем сохранение выбранного языка в localStorage после перезагрузки и обратное переключение RU -> EN
      await page.reload({ waitUntil: 'networkidle' });
      await expect(page.locator('html')).toHaveAttribute('lang', 'ru');
      await expect(langToggle).toHaveAttribute('data-locale', 'ru');
      await langToggle.click();
      await expect(page.locator('html')).toHaveAttribute('lang', 'en');
      await expect(langToggle).toHaveAttribute('data-locale', 'en');
      expect(await page.evaluate(() => localStorage.getItem('playnewgame:locale'))).toBe('en');

      expect(consoleErrors).toEqual([]);
      expect(pageErrors).toEqual([]);
      expect(httpErrors).toEqual([]);
    } finally {
      await context.close();
    }
  });
});
