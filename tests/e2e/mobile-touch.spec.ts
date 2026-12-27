import { expect, test, type Page } from '@playwright/test';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const REPO_ROOT = process.cwd();
const PLAYER_DIST_DIR = path.resolve(REPO_ROOT, 'packages/web-player/dist');
const ALLOWED_PROTOCOLS = new Set(['file:', 'blob:', 'data:', 'about:']);

const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
};

interface MobileCartridgeSpec {
  id: string;
  filePath: string;
  profile: 'platformer' | 'orbit' | 'dpad' | 'custom';
  expectedKeys: readonly string[];
}

const MOBILE_CARTRIDGES: readonly MobileCartridgeSpec[] = [
  {
    id: 'aether-spire',
    filePath: path.resolve(REPO_ROOT, 'showcase/aether-spire.png'),
    profile: 'custom',
    expectedKeys: [],
  },
  {
    id: 'lamplight-pursuit',
    filePath: path.resolve(REPO_ROOT, 'showcase/lamplight-pursuit.png'),
    profile: 'platformer',
    expectedKeys: ['ArrowLeft', 'ArrowRight', 'ShiftLeft', 'Space'],
  },
  {
    id: 'solar-cantilever',
    filePath: path.resolve(REPO_ROOT, 'showcase/solar-cantilever.png'),
    profile: 'orbit',
    expectedKeys: ['KeyQ', 'KeyE', 'KeyC', 'Space'],
  },
  {
    id: 'jade-serpent',
    filePath: path.resolve(REPO_ROOT, 'showcase/jade-serpent.png'),
    profile: 'custom',
    expectedKeys: [],
  },
  {
    id: 'horizon-drift',
    filePath: path.resolve(REPO_ROOT, 'showcase/horizon-drift.png'),
    profile: 'dpad',
    expectedKeys: ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'],
  },
  {
    id: 'chroma-snake',
    filePath: path.resolve(REPO_ROOT, 'showcase/chroma-snake.png'),
    profile: 'custom',
    expectedKeys: [],
  },
  {
    id: 'vesper-ward',
    filePath: path.resolve(REPO_ROOT, 'showcase/vesper-ward.png'),
    profile: 'dpad',
    expectedKeys: ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'],
  },
];

function runNpmScript(args: string[]): { status: number | null; output: string } {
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

  const output = [result.stdout, result.stderr].filter(Boolean).join('\n').trim();
  expect(result.error, `Не удалось запустить npm ${args.join(' ')}`).toBeUndefined();
  return { status: result.status, output };
}

function runValidatorGate(filePath: string): void {
  expect(fs.existsSync(filePath), `Картридж не найден: ${filePath}`).toBe(true);
  const { status, output } = runNpmScript(['run', 'validate', '--', filePath]);
  expect(status, `Валидатор вернул код ${String(status)} для ${filePath}:\n${output}`).toBe(0);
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

test.describe('Mobile & Tablet Touch E2E gate', () => {
  let tmpDir = '';

  test.beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'playnewgame-mobile-e2e-'));
  });

  test.afterEach(() => {
    if (tmpDir && fs.existsSync(tmpDir)) {
      fs.rmSync(tmpDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    }
  });

  for (const spec of MOBILE_CARTRIDGES) {
    test(`${spec.id}: auto Touch UI, #png-touch-toggle, virtual button taps, and clean mobile Snap`, async ({
      browser,
    }, testInfo) => {
      expect(fs.existsSync(spec.filePath), `Картридж не найден: ${spec.filePath}`).toBe(true);

      const htmlPath = path.join(tmpDir, `${spec.id}.html`);
      fs.copyFileSync(spec.filePath, htmlPath);

      const projectUse = testInfo.project.use;
      const context = await browser.newContext({
        offline: true,
        acceptDownloads: true,
        hasTouch: true,
        isMobile: true,
        viewport: projectUse.viewport ?? { width: 844, height: 390 },
      });
      const page = await context.newPage();

      const consoleErrors: string[] = [];
      const pageErrors: string[] = [];
      const externalRequests: string[] = [];

      page.on('console', (msg) => {
        if (msg.type() === 'error') consoleErrors.push(msg.text());
      });
      page.on('pageerror', (err) => {
        pageErrors.push(err.message);
      });
      page.on('request', (req) => {
        const url = req.url();
        try {
          if (!ALLOWED_PROTOCOLS.has(new URL(url).protocol)) {
            externalRequests.push(url);
          }
        } catch {
          externalRequests.push(url);
        }
      });

      try {
        await page.goto(pathToFileURL(htmlPath).href, { waitUntil: 'load' });
        await page.waitForSelector('html[data-png-ready="1"]', { timeout: 10_000 });
        await expect(page.locator('html')).toHaveAttribute('data-png-touch', '1');
        await expect(page.locator('html')).toHaveAttribute('data-png-paused', '1');

        const menu = page.locator('#png-menu[role="dialog"]');
        const playBtn = page.locator('#png-play[data-png-play]');
        await expect(menu).toBeVisible();

        if (spec.profile === 'custom') {
          // Для custom-профиля (Jade Serpent) встроенный DOM-оверлей не создаётся — касания идут напрямую на <canvas>
          await expect(page.locator('#png-touch-toggle')).toHaveCount(0);
          await expect(page.locator('#png-touch-controls')).toHaveCount(0);
          await playBtn.tap();
          await expect(menu).toBeHidden();
          await expect(page.locator('html')).toHaveAttribute('data-png-paused', '0');
        } else {
          // 1. Проверка переключателя #png-touch-toggle (выключение Touch UI до старта)
          const toggleBtn = page.locator('#png-touch-toggle[data-png-touch-toggle]');
          const touchControls = page.locator(
            `#png-touch-controls[data-png-touch-profile="${spec.profile}"]`,
          );

          await expect(touchControls).toBeHidden();
          await expect(toggleBtn).toBeVisible();
          await expect(toggleBtn).toHaveAttribute('aria-pressed', 'true');
          await expect(toggleBtn).toHaveText('Touch UI: On');

          await toggleBtn.tap();
          await expect(toggleBtn).toHaveAttribute('aria-pressed', 'false');
          await expect(toggleBtn).toHaveText('Touch UI: Off');

          await playBtn.tap();
          await expect(menu).toBeHidden();
          await expect(page.locator('html')).toHaveAttribute('data-png-paused', '0');
          await expect(touchControls).toBeHidden();

          // 2. Перезагрузка с Touch UI: On → тап по #png-play → автоматическое появление #png-touch-controls
          await page.reload({ waitUntil: 'load' });
          await page.waitForSelector('html[data-png-ready="1"]', { timeout: 10_000 });
          await expect(toggleBtn).toHaveAttribute('aria-pressed', 'true');

          await playBtn.tap();
          await expect(menu).toBeHidden();
          await expect(page.locator('html')).toHaveAttribute('data-png-paused', '0');
          await expect(touchControls).toBeVisible();

          for (const code of spec.expectedKeys) {
            const btn = touchControls.locator(`[data-png-key="${code}"]`);
            await expect(btn).toBeVisible();
            await btn.tap();
          }
        }

        // Тап по самому канвасу (прицеливание/орбита без ошибок)
        const canvas = page.locator('#png-canvas');
        await expect(canvas).toBeVisible();
        const box = await canvas.boundingBox();
        expect(box).not.toBeNull();
        if (box) {
          await page.touchscreen.tap(box.x + box.width * 0.5, box.y + box.height * 0.45);
        }

        await waitFrames(page, 6);

        // Скриншот мобильного картриджа с активным #png-touch-controls (landscape 844×390)
        const shotPath = process.env['MOBILE_TOUCH_SHOT_PATH'];
        if (
          shotPath &&
          testInfo.project.name === 'mobile-landscape' &&
          spec.id === 'lamplight-pursuit'
        ) {
          fs.mkdirSync(path.dirname(shotPath), { recursive: true });
          await page.screenshot({ path: shotPath });
        }

        // 3. Мобильный Snap → чистый 960×540 canvas PNG без DOM-кнопок → validate PASS
        const snapPath = path.join(tmpDir, `${spec.id}-mobile-snap.png`);
        const [download] = await Promise.all([
          page.waitForEvent('download'),
          page.locator('#png-snap[data-png-snap]').tap(),
        ]);
        expect(download.suggestedFilename()).toMatch(/\.png$/i);
        await download.saveAs(snapPath);

        expect(consoleErrors).toEqual([]);
        expect(pageErrors).toEqual([]);
        expect(externalRequests).toEqual([]);

        runValidatorGate(snapPath);
      } finally {
        await context.close();
      }
    });
  }

  test('web-player is responsive on mobile (no horizontal overflow) and launches Touch UI in sandbox iframe', async ({
    browser,
  }, testInfo) => {
    if (!fs.existsSync(path.join(PLAYER_DIST_DIR, 'index.html'))) {
      const built = runNpmScript(['run', 'build', '--workspace=@playnewgame/web-player']);
      expect(built.status, built.output).toBe(0);
    }

    const { server, url } = await startStaticServer(PLAYER_DIST_DIR);
    const projectUse = testInfo.project.use;
    const context = await browser.newContext({
      acceptDownloads: true,
      hasTouch: true,
      isMobile: true,
      viewport: projectUse.viewport ?? { width: 390, height: 844 },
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
      await page.goto(url, { waitUntil: 'networkidle' });

      const overflow = await page.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        innerWidth: window.innerWidth,
      }));
      expect(
        overflow.scrollWidth,
        `Горизонтальное переполнение web-player на ${testInfo.project.name}: ${overflow.scrollWidth} > ${overflow.innerWidth}`,
      ).toBeLessThanOrEqual(overflow.innerWidth + 1);

      for (const id of [
        'aether-spire',
        'lamplight-pursuit',
        'solar-cantilever',
        'jade-serpent',
        'horizon-drift',
        'chroma-snake',
        'vesper-ward',
      ]) {
        await expect(page.locator(`[data-gallery-card="${id}"]`)).toBeVisible();
      }

      await page.locator('[data-gallery-launch="lamplight-pursuit"]').tap();
      await expect(page.locator('[data-player-stage]')).toHaveAttribute(
        'data-stage-state',
        'live',
        {
          timeout: 20_000,
        },
      );

      const iframeEl = page.locator('iframe[data-sandbox-iframe]');
      await iframeEl.scrollIntoViewIfNeeded();
      const frame = page.frameLocator('iframe[data-sandbox-iframe]');
      await expect(frame.locator('html')).toHaveAttribute('data-png-ready', '1', {
        timeout: 10_000,
      });
      await expect(frame.locator('html')).toHaveAttribute('data-png-touch', '1');
      await expect(frame.locator('#png-menu[role="dialog"]')).toBeVisible();

      const playBtn = frame.locator('#png-play[data-png-play]');
      await playBtn.scrollIntoViewIfNeeded();
      await playBtn.tap();
      await expect(frame.locator('#png-menu')).toBeHidden();
      await expect(
        frame.locator('#png-touch-controls[data-png-touch-profile="platformer"]'),
      ).toBeVisible();

      const playerShotPath = process.env['MOBILE_PLAYER_SHOT_PATH'];
      if (playerShotPath && testInfo.project.name === 'mobile-portrait') {
        fs.mkdirSync(path.dirname(playerShotPath), { recursive: true });
        await page.screenshot({ path: playerShotPath, fullPage: true });
      }

      expect(consoleErrors).toEqual([]);
      expect(pageErrors).toEqual([]);
    } finally {
      await context.close();
      await new Promise<void>((resolve) => {
        server.close(() => resolve());
      });
    }
  });
});
