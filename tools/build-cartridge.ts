/**
 * CLI-сборщик PNG/HTML-картриджей PlayNewGame (`npm run build:cartridge -- [game] [--out <path>] [--steps <N>]`).
 *
 * 1. Собирает игру + автономный рантайм в единый минифицированный IIFE JS-бандл (Vite/Rollup)
 *    с проверкой запрета на web-player и внешние URL.
 * 2. Рендерит стартовый стоп-кадр в headless Chromium (Playwright) и снимает пиксели + начальный стейт.
 * 3. Упаковывает в санитизированный PNG/HTML-полиглот через cartridge-core и валидирует результат.
 */

import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { chromium } from '@playwright/test';
import { build as viteBuild, type Plugin } from 'vite';
import {
  base64ToBytes,
  buildPolyglotCartridge,
  type CartridgeMeta,
} from '@playnewgame/cartridge-core';
import { getWorkspaceAliases, REPO_ROOT, resolveGameTarget } from './game-registry';
import {
  createJsdomHtmlParser,
  formatValidationReport,
  MAX_CARTRIDGE_BYTES,
  validateCartridgeBytes,
} from './validate-cartridge';

const VIRTUAL_BOOT_ID = 'virtual:png-cartridge-entry';
const VIRTUAL_CAPTURE_ID = 'virtual:png-capture-entry';
const WEB_PLAYER_DIR = path
  .join(REPO_ROOT, 'packages', 'web-player')
  .replace(/\\/g, '/')
  .toLowerCase();

function createCartridgeGuardPlugin(virtualId: string, virtualSource: string): Plugin {
  const resolvedVirtualId = `\0${virtualId}`;
  return {
    name: 'playnewgame-cartridge-guard',
    resolveId(source) {
      if (source === virtualId) return resolvedVirtualId;
      if (/^https?:\/\//i.test(source)) {
        throw new Error(`Forbidden external URL import in cartridge bundle: ${source}`);
      }
      if (source === '@playnewgame/web-player' || source.startsWith('@playnewgame/web-player/')) {
        throw new Error(`Forbidden web-player import in cartridge bundle: ${source}`);
      }
      return null;
    },
    load(id) {
      if (id === resolvedVirtualId) return virtualSource;
      const normalized = id.replace(/\\/g, '/').toLowerCase();
      if (normalized.startsWith(WEB_PLAYER_DIR + '/')) {
        throw new Error(`web-player module leaked into cartridge bundle: ${id}`);
      }
      return null;
    },
  };
}

async function bundleVirtualIife(virtualId: string, virtualSource: string): Promise<string> {
  const result = await viteBuild({
    configFile: false,
    root: REPO_ROOT,
    logLevel: 'silent',
    resolve: {
      alias: getWorkspaceAliases(),
    },
    plugins: [createCartridgeGuardPlugin(virtualId, virtualSource)],
    esbuild: {
      charset: 'ascii',
    },
    build: {
      write: false,
      minify: 'esbuild',
      target: 'es2022',
      sourcemap: false,
      assetsInlineLimit: 0,
      rollupOptions: {
        input: virtualId,
        output: {
          format: 'iife',
          inlineDynamicImports: true,
        },
      },
    },
  });

  const outputs = Array.isArray(result) ? result : [result];
  for (const out of outputs) {
    if ('output' in out) {
      const chunk = out.output.find((item) => item.type === 'chunk');
      if (chunk && chunk.type === 'chunk') {
        return chunk.code.trim();
      }
    }
  }
  throw new Error(`Vite build produced no JS chunk for ${virtualId}`);
}

/** Собирает игру + `bootCartridge` в единый минифицированный автономный JS-бандл для `#png-engine`. */
export async function bundleGameEngine(entryPath: string): Promise<string> {
  const importPath = entryPath.replace(/\\/g, '/');
  const source = [
    `import { bootCartridge } from '@playnewgame/cartridge-core';`,
    `import * as gameMod from ${JSON.stringify(importPath)};`,
    `const factory = typeof gameMod.createGame === 'function' ? gameMod.createGame : gameMod.default;`,
    `const game = typeof factory === 'function' ? factory() : factory;`,
    `void bootCartridge(game);`,
  ].join('\n');

  return bundleVirtualIife(VIRTUAL_BOOT_ID, source);
}

interface CapturedFrameData {
  meta: CartridgeMeta;
  width: number;
  height: number;
  rgb: Uint8Array;
  state: Uint8Array;
}

/**
 * Рендерит стартовый стоп-кадр игры в headless Chromium (offline: true)
 * и извлекает точные 8-bit RGB пиксели + бинарный слепок состояния.
 */
export async function captureInitialFrame(
  entryPath: string,
  steps = 0,
): Promise<CapturedFrameData> {
  const importPath = entryPath.replace(/\\/g, '/');
  const captureScript = await bundleVirtualIife(
    VIRTUAL_CAPTURE_ID,
    [
      `import { FIXED_DT, bytesToBase64, captureCanvasRgb } from '@playnewgame/cartridge-core';`,
      `import * as gameMod from ${JSON.stringify(importPath)};`,
      `const factory = typeof gameMod.createGame === 'function' ? gameMod.createGame : gameMod.default;`,
      `const game = typeof factory === 'function' ? factory() : factory;`,
      `const [width, height] = game.meta.resolution;`,
      `const canvas = document.createElement('canvas');`,
      `canvas.width = width;`,
      `canvas.height = height;`,
      `document.body.style.margin = '0';`,
      `document.body.appendChild(canvas);`,
      `game.init(canvas, null);`,
      `game.loadDefaultState();`,
      `const emptyInput = { keysDown: new Set(), pointerX: 0.5, pointerY: 0.5, pointerButtons: 0, wheelDelta: 0 };`,
      `for (let i = 0; i < ${Math.max(0, steps | 0)}; i++) game.step(FIXED_DT, emptyInput);`,
      `game.render(0);`,
      `const rgb = captureCanvasRgb(canvas);`,
      `const state = game.serializeState();`,
      `window.__PNG_CAPTURE__ = { meta: game.meta, width, height, rgbBase64: bytesToBase64(rgb), stateBase64: bytesToBase64(state) };`,
    ].join('\n'),
  );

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
    const context = await browser.newContext({
      offline: true,
      viewport: { width: 960, height: 540 },
    });
    const page = await context.newPage();
    const errors: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(msg.text());
    });
    page.on('pageerror', (err) => errors.push(err.message));

    await page.setContent('<!doctype html><html><body></body></html>');
    await page.addScriptTag({ content: captureScript });

    if (errors.length > 0) {
      throw new Error(`Errors while capturing initial frame:\n${errors.join('\n')}`);
    }

    const captured = await page.evaluate(() => {
      const win = window as unknown as {
        __PNG_CAPTURE__?: {
          meta: CartridgeMeta;
          width: number;
          height: number;
          rgbBase64: string;
          stateBase64: string;
        };
      };
      return win.__PNG_CAPTURE__ ?? null;
    });

    if (!captured) {
      throw new Error('Failed to capture initial frame from headless Chromium');
    }

    return {
      meta: captured.meta,
      width: captured.width,
      height: captured.height,
      rgb: base64ToBytes(captured.rgbBase64),
      state: base64ToBytes(captured.stateBase64),
    };
  } finally {
    await browser.close();
  }
}

export interface BuildCartridgeCliOptions {
  game: string;
  outPath?: string;
  steps?: number;
}

export interface BuildCartridgeResult {
  outPath: string;
  bytes: Uint8Array;
  attempts: number;
  engineBytes: number;
  rawStateBytes: number;
  meta: CartridgeMeta;
}

export async function buildCartridge(
  options: BuildCartridgeCliOptions,
): Promise<BuildCartridgeResult> {
  const target = resolveGameTarget(options.game);
  const outPath = options.outPath
    ? path.resolve(process.cwd(), options.outPath)
    : target.defaultOutPath;

  const [engineJs, captured] = await Promise.all([
    bundleGameEngine(target.entryPath),
    captureInitialFrame(target.entryPath, options.steps ?? 0),
  ]);

  const parseHtml = createJsdomHtmlParser();
  const built = await buildPolyglotCartridge({
    width: captured.width,
    height: captured.height,
    rgb: captured.rgb,
    gameId: captured.meta.id,
    state: captured.state,
    engineJs,
    parseHtml,
  });

  if (built.bytes.length > MAX_CARTRIDGE_BYTES) {
    throw new Error(
      `Built cartridge exceeds 550 KB budget: ${built.bytes.length} bytes (${(built.bytes.length / 1024).toFixed(2)} KB)`,
    );
  }

  const validation = await validateCartridgeBytes(built.bytes, { filePath: outPath, parseHtml });
  if (!validation.ok) {
    throw new Error(
      `Built cartridge failed self-validation:\n${formatValidationReport(validation)}`,
    );
  }

  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, built.bytes);

  return {
    outPath,
    bytes: built.bytes,
    attempts: built.attempts,
    engineBytes: Buffer.byteLength(built.engineJs, 'utf8'),
    rawStateBytes: captured.state.length,
    meta: captured.meta,
  };
}

function parseCliArgs(argv: string[]): BuildCartridgeCliOptions {
  let game = 'test';
  let outPath: string | undefined;
  let steps = 0;
  let positionalSet = false;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--out' || arg === '-o') {
      const next = argv[++i];
      if (!next) throw new Error('Missing value for --out');
      outPath = next;
    } else if (arg === '--steps') {
      const next = argv[++i];
      const n = Number(next);
      if (!Number.isInteger(n) || n < 0) throw new Error(`Invalid --steps value: ${String(next)}`);
      steps = n;
    } else if (!arg.startsWith('-')) {
      if (!positionalSet) {
        game = arg;
        positionalSet = true;
      }
    } else {
      throw new Error(`Unknown option: ${arg}`);
    }
  }

  return { game, outPath, steps };
}

function isDirectRun(metaUrl: string): boolean {
  const arg = process.argv[1];
  if (!arg) return false;
  return pathToFileURL(path.resolve(arg)).href === metaUrl;
}

async function main(): Promise<void> {
  const opts = parseCliArgs(process.argv.slice(2));
  const t0 = performance.now();
  const res = await buildCartridge(opts);
  const elapsedMs = (performance.now() - t0).toFixed(0);
  const relOut = path.relative(process.cwd(), res.outPath);

  console.log(
    `[OK] Built ${relOut} (${res.meta.title}, ${res.meta.resolution[0]}x${res.meta.resolution[1]}) in ${elapsedMs} ms`,
  );
  console.log(
    `     Total: ${res.bytes.length.toLocaleString('en-US')} B (${(res.bytes.length / 1024).toFixed(2)} KB) | Engine JS: ${(res.engineBytes / 1024).toFixed(2)} KB | Raw state: ${res.rawStateBytes} B | Sanitizer flips: ${res.attempts}`,
  );
}

if (isDirectRun(import.meta.url)) {
  void main().catch((err: unknown) => {
    console.error(err instanceof Error ? (err.stack ?? err.message) : String(err));
    process.exit(1);
  });
}
