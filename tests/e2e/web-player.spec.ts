import { expect, test } from '@playwright/test';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';

const REPO_ROOT = process.cwd();
const PLAYER_DIST_DIR = path.resolve(REPO_ROOT, 'packages/web-player/dist');
const TEST_CARTRIDGE_PATH = path.resolve(REPO_ROOT, 'dist/cartridges/test.png');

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

test.describe('@playnewgame/web-player E2E', () => {
  let server: http.Server | null = null;
  let baseUrl = '';

  test.beforeAll(async () => {
    expect(
      fs.existsSync(TEST_CARTRIDGE_PATH),
      `Картридж не найден: ${TEST_CARTRIDGE_PATH}. Сначала соберите его: npm run build:cartridge -- test`,
    ).toBe(true);

    if (!fs.existsSync(path.join(PLAYER_DIST_DIR, 'index.html'))) {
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

  test('loads test.png into sandbox iframe via living-photo transition and populates X-Ray inspector', async ({
    browser,
  }) => {
    const context = await browser.newContext({
      acceptDownloads: true,
      viewport: { width: 1440, height: 900 },
    });
    const page = await context.newPage();

    const consoleErrors: string[] = [];
    const pageErrors: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });
    page.on('pageerror', (err) => {
      pageErrors.push(err.message);
    });

    try {
      await page.goto(baseUrl, { waitUntil: 'networkidle' });

      // Галерея подхватила test.png из собранной статики
      const galleryCard = page.locator('[data-gallery-card="test"]');
      await expect(galleryCard).toBeVisible();

      // Загружаем dist/cartridges/test.png через выбор файла (как Drop/Open с диска)
      await page.locator('[data-file-input]').setInputFiles(TEST_CARTRIDGE_PATH);

      // Ждём завершения «оживающей фотографии» (150 мс стоп-кадр + 250 мс сканер → live)
      const stage = page.locator('[data-player-stage]');
      await expect(stage).toHaveAttribute('data-stage-state', 'live', { timeout: 10_000 });

      // Проверяем sandbox-атрибуты iframe (без allow-same-origin)
      const iframeEl = page.locator('iframe[data-sandbox-iframe]');
      await expect(iframeEl).toBeVisible();
      await expect(iframeEl).toHaveAttribute('sandbox', 'allow-scripts allow-downloads');

      // Внутри изолированного iframe запущен картридж с живым #png-canvas 960×540
      const frame = page.frameLocator('iframe[data-sandbox-iframe]');
      await expect(frame.locator('html')).toHaveAttribute('data-png-ready', '1', {
        timeout: 10_000,
      });
      const canvas = frame.locator('#png-canvas');
      await expect(canvas).toBeVisible();
      const canvasDims = await canvas.evaluate((el) => ({
        w: (el as HTMLCanvasElement).width,
        h: (el as HTMLCanvasElement).height,
      }));
      expect(canvasDims).toEqual({ w: 960, h: 540 });

      // Проверяем панель X-Ray инспектора
      await expect(page.locator('[data-xray-status="ok"]')).toContainText(
        'Полиглот-совместимость проверена',
      );
      await expect(page.locator('[data-xray-budget-bar]')).toBeVisible();

      const chunkTypes = await page
        .locator('[data-chunk-type]')
        .evaluateAll((els) => els.map((el) => el.getAttribute('data-chunk-type')));
      expect(chunkTypes).toEqual(['IHDR', 'IDAT', 'pnGm', 'IEND', 'POLYGLOT_TAIL']);

      // Опциональный снимок для визуальной проверки глазами
      const shotPath = process.env['WEB_PLAYER_SHOT_PATH'];
      if (shotPath) {
        fs.mkdirSync(path.dirname(shotPath), { recursive: true });
        await page.screenshot({ path: shotPath, fullPage: true });
      }

      // Проверяем скачивание .png из X-Ray
      const [download] = await Promise.all([
        page.waitForEvent('download'),
        page.locator('[data-xray-download]').click(),
      ]);
      expect(download.suggestedFilename()).toBe('test.png');

      // Проверяем сворачивание/разворачивание X-Ray
      const xrayPanel = page.locator('[data-xray-panel]');
      await expect(xrayPanel).toHaveAttribute('data-collapsed', 'false');
      await page.locator('[data-xray-toggle]').click();
      await expect(xrayPanel).toHaveAttribute('data-collapsed', 'true');
      await page.locator('[data-xray-toggle]').click();
      await expect(xrayPanel).toHaveAttribute('data-collapsed', 'false');

      expect(consoleErrors).toEqual([]);
      expect(pageErrors).toEqual([]);
    } finally {
      await context.close();
    }
  });
});
