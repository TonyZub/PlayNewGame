import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';
import { build as viteBuild } from 'vite';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const virtualId = 'virtual:lamplight-shot';
const resolvedId = '\0' + virtualId;

const source = `
import { createGame } from './games/lamplight-pursuit/src/index.ts';
import { createLamplightRenderer } from './games/lamplight-pursuit/src/render/index.ts';

const game = createGame({ renderer: createLamplightRenderer() });
const [w, h] = game.meta.resolution;
const canvas = document.createElement('canvas');
canvas.width = w;
canvas.height = h;
canvas.style.cssText = 'display:block;width:960px;height:540px';
document.body.style.cssText = 'margin:0;background:#000';
document.body.appendChild(canvas);
const tInit0 = performance.now();
game.init(canvas, null);
const initMs = performance.now() - tInit0;
game.loadDefaultState();
const t0 = performance.now();
for (let i = 0; i < 10; i++) game.render(0);
const renderMs = (performance.now() - t0) / 10;
window.__SHOT_METRICS__ = { initMs: +initMs.toFixed(2), renderMs: +renderMs.toFixed(2) };
`;

const result = await viteBuild({
  configFile: false,
  root: rootDir,
  logLevel: 'silent',
  resolve: {
    alias: [
      {
        find: /^@playnewgame\/([^/]+)$/,
        replacement: path.join(rootDir, 'packages', '$1', 'src', 'index.ts'),
      },
      {
        find: /^@playnewgame\/([^/]+)\/(.+)$/,
        replacement: path.join(rootDir, 'packages', '$1', 'src', '$2'),
      },
    ],
  },
  plugins: [
    {
      name: 'virtual-lamplight-shot',
      resolveId(id) {
        return id === virtualId ? resolvedId : null;
      },
      load(id) {
        return id === resolvedId ? source : null;
      },
    },
  ],
  build: {
    write: false,
    minify: 'esbuild',
    target: 'es2022',
    rollupOptions: {
      input: virtualId,
      output: { format: 'iife', inlineDynamicImports: true },
    },
  },
});

const out = Array.isArray(result) ? result[0] : result;
const chunk = out.output.find((c) => c.type === 'chunk');
console.log('Lamplight bundled JS (with WebGL2 SDF renderer):', chunk.code.length, 'B', `(${(chunk.code.length / 1024).toFixed(2)} KB)`);

const browser = await chromium.launch({
  headless: true,
  args: [
    '--use-gl=angle',
    '--use-angle=swiftshader',
    '--enable-unsafe-swiftshader',
    '--ignore-gpu-blocklist',
  ],
});

try {
  const context = await browser.newContext({ offline: true, viewport: { width: 960, height: 540 } });
  const page = await context.newPage();
  const errors = [];
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  page.on('pageerror', (e) => errors.push(e.message));
  await page.setContent('<!doctype html><html><body></body></html>');
  await page.addScriptTag({ content: chunk.code });
  const metrics = await page.evaluate(() => window.__SHOT_METRICS__);
  console.log('Metrics (SwiftShader):', JSON.stringify(metrics), 'Errors:', errors.length);
  if (errors.length) {
    console.error(errors.join('\n'));
    process.exitCode = 1;
  }
  const outPng = path.join(rootDir, 'sandbox', 'prockit', 'shots', 'lamplight-pursuit.png');
  fs.mkdirSync(path.dirname(outPng), { recursive: true });
  await page.locator('canvas').screenshot({ path: outPng });
  console.log('Saved screenshot:', outPng, fs.statSync(outPng).size, 'B');
} finally {
  await browser.close();
}
