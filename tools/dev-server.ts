/**
 * Локальный dev-сервер с Vite HMR для разработки игр (`npm run dev -- [game] [--port <N>]`).
 */

import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { createServer, type Plugin } from 'vite';
import { getWorkspaceAliases, REPO_ROOT, resolveGameTarget } from './game-registry';

const VIRTUAL_DEV_ENTRY = '/@png-dev-entry';
const RESOLVED_DEV_ENTRY = `\0${VIRTUAL_DEV_ENTRY}`;

function createDevHostPlugin(gameName: string, entryPath: string): Plugin {
  const importPath = entryPath.replace(/\\/g, '/');
  return {
    name: 'playnewgame-dev-host',
    resolveId(id) {
      if (id === VIRTUAL_DEV_ENTRY) return RESOLVED_DEV_ENTRY;
      return null;
    },
    load(id) {
      if (id !== RESOLVED_DEV_ENTRY) return null;
      return [
        `import { bootCartridge } from '@playnewgame/cartridge-core';`,
        `import * as gameMod from ${JSON.stringify(importPath)};`,
        `const factory = typeof gameMod.createGame === 'function' ? gameMod.createGame : gameMod.default;`,
        `const game = typeof factory === 'function' ? factory() : factory;`,
        `const handlePromise = bootCartridge(game);`,
        `if (import.meta.hot) {`,
        `  import.meta.hot.dispose(() => {`,
        `    void handlePromise.then((h) => h.destroy());`,
        `  });`,
        `}`,
      ].join('\n');
    },
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const url = req.url?.split('?')[0];
        if (url === '/' || url === '/index.html') {
          const rawHtml = [
            '<!doctype html>',
            '<html lang="en">',
            '<head>',
            '  <meta charset="utf-8">',
            `  <title>PlayNewGame Dev — ${gameName}</title>`,
            '  <style>html,body{margin:0;height:100%;overflow:hidden;background:#000}</style>',
            '</head>',
            '<body>',
            `  <script type="module" src="${VIRTUAL_DEV_ENTRY}"></script>`,
            '</body>',
            '</html>',
          ].join('\n');
          void server.transformIndexHtml(url, rawHtml).then((html) => {
            res.statusCode = 200;
            res.setHeader('Content-Type', 'text/html; charset=utf-8');
            res.end(html);
          }, next);
          return;
        }
        next();
      });
    },
  };
}

function parseArgs(argv: string[]): { game: string; port: number } {
  let game = 'test';
  let port = 5173;
  let positionalSet = false;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--port' || arg === '-p') {
      const next = Number(argv[++i]);
      if (!Number.isInteger(next) || next <= 0 || next > 65535) {
        throw new Error(`Invalid --port value`);
      }
      port = next;
    } else if (!arg.startsWith('-')) {
      if (!positionalSet) {
        game = arg;
        positionalSet = true;
      }
    } else {
      throw new Error(`Unknown option: ${arg}`);
    }
  }
  return { game, port };
}

function isDirectRun(metaUrl: string): boolean {
  const arg = process.argv[1];
  if (!arg) return false;
  return pathToFileURL(path.resolve(arg)).href === metaUrl;
}

async function main(): Promise<void> {
  const { game, port } = parseArgs(process.argv.slice(2));
  const target = resolveGameTarget(game);

  const server = await createServer({
    configFile: false,
    root: REPO_ROOT,
    resolve: {
      alias: getWorkspaceAliases(),
    },
    plugins: [createDevHostPlugin(target.name, target.entryPath)],
    server: {
      port,
      strictPort: false,
    },
  });

  await server.listen();
  console.log(
    `[PlayNewGame dev] Game: ${target.name} (${path.relative(REPO_ROOT, target.entryPath)})`,
  );
  server.printUrls();
}

if (isDirectRun(import.meta.url)) {
  void main().catch((err: unknown) => {
    console.error(err instanceof Error ? (err.stack ?? err.message) : String(err));
    process.exit(1);
  });
}
