import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig, type Plugin } from 'vite';

const packageDir = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(packageDir, '..', '..');
const showcaseDir = path.join(repoRoot, 'showcase');
const builtCartridgesDir = path.join(repoRoot, 'dist', 'cartridges');

interface CartridgeCatalogEntry {
  id: string;
  fileName: string;
  title: string;
  subtitle: string;
  url: string;
  source: 'showcase' | 'dist';
  sizeBytes: number;
}

const SHOWCASE_ORDER = [
  'aether-spire',
  'lamplight-pursuit',
  'solar-cantilever',
  'jade-serpent',
  'horizon-drift',
  'chroma-snake',
  'vesper-ward',
];

const KNOWN_TITLES: Record<string, { title: string; subtitle: string }> = {
  'aether-spire': {
    title: 'Aether Spire',
    subtitle: 'Флагман · Изометрический 3D action-roguelike · 3 биома, 3 босса и 16 реликвий',
  },
  'lamplight-pursuit': {
    title: 'Lamplight Pursuit',
    subtitle: '2D стелс-погоня · кьяроскуро-свет и 2D-навигация',
  },
  'solar-cantilever': {
    title: 'Solar Cantilever',
    subtitle: '3D физическая диорама · баланс консоли и 5 уровней',
  },
  'jade-serpent': {
    title: 'Jade Serpent',
    subtitle: '2D храмовый шутер по сплайну · 12 храмов, комбо и спецшары',
  },
  'horizon-drift': {
    title: 'Horizon Drift',
    subtitle: '3D закатная пустыня · багги, дрифт, трамплины и нитро',
  },
  'chroma-snake': {
    title: 'Chroma Snake',
    subtitle: '2D цветная змейка · собрана внешним ИИ по скиллу PlayNewGame',
  },
  'vesper-ward': {
    title: 'Vesper Ward',
    subtitle: '3D коридорный FPS · 3 сектора, собран внешним ИИ по скиллу PlayNewGame',
  },
  test: {
    title: 'Bouncing Square',
    subtitle: 'Тестовый картридж Фазы 1 · WebGL2 полиглот и Quine',
  },
};

function prettifyId(id: string): string {
  return id
    .split(/[-_]+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}

function scanCartridgeFiles(): Array<CartridgeCatalogEntry & { absPath: string }> {
  const found = new Map<string, CartridgeCatalogEntry & { absPath: string }>();

  const addDir = (dir: string, source: 'showcase' | 'dist'): void => {
    if (!fs.existsSync(dir)) return;
    const entries = fs
      .readdirSync(dir, { withFileTypes: true })
      .filter((entry) => entry.isFile() && entry.name.toLowerCase().endsWith('.png'))
      .sort((a, b) => {
        const idA = a.name.slice(0, -4);
        const idB = b.name.slice(0, -4);
        const rankA = SHOWCASE_ORDER.indexOf(idA);
        const rankB = SHOWCASE_ORDER.indexOf(idB);
        if (rankA !== -1 || rankB !== -1) {
          return (rankA === -1 ? 999 : rankA) - (rankB === -1 ? 999 : rankB);
        }
        return a.name.localeCompare(b.name);
      });

    for (const entry of entries) {
      if (found.has(entry.name)) continue;
      const absPath = path.join(dir, entry.name);
      const stat = fs.statSync(absPath);
      const id = entry.name.slice(0, -4);
      const known = KNOWN_TITLES[id];
      found.set(entry.name, {
        id,
        fileName: entry.name,
        title: known?.title ?? prettifyId(id),
        subtitle: known?.subtitle ?? 'PNG/HTML полиглот-картридж PlayNewGame',
        url: `./cartridges/${encodeURIComponent(entry.name)}`,
        source,
        sizeBytes: stat.size,
        absPath,
      });
    }
  };

  addDir(showcaseDir, 'showcase');
  if (found.size === 0) {
    addDir(builtCartridgesDir, 'dist');
  }

  return [...found.values()];
}

function cartridgesCatalogPlugin(): Plugin {
  return {
    name: 'playnewgame-cartridges-catalog',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const urlPath = (req.url ?? '').split('?')[0];
        if (urlPath === '/cartridges/manifest.json') {
          const catalog = scanCartridgeFiles().map(({ absPath: _abs, ...pub }) => pub);
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          res.end(JSON.stringify({ cartridges: catalog }, null, 2));
          return;
        }
        if (urlPath.startsWith('/cartridges/') && urlPath.toLowerCase().endsWith('.png')) {
          const requestedName = decodeURIComponent(urlPath.slice('/cartridges/'.length));
          const match = scanCartridgeFiles().find((item) => item.fileName === requestedName);
          if (match && fs.existsSync(match.absPath)) {
            res.setHeader('Content-Type', 'image/png');
            fs.createReadStream(match.absPath).pipe(res);
            return;
          }
        }
        next();
      });
    },
    closeBundle() {
      const outCartridgesDir = path.join(packageDir, 'dist', 'cartridges');
      fs.mkdirSync(outCartridgesDir, { recursive: true });
      const items = scanCartridgeFiles();
      const catalog: CartridgeCatalogEntry[] = [];
      for (const { absPath, ...pub } of items) {
        fs.copyFileSync(absPath, path.join(outCartridgesDir, pub.fileName));
        catalog.push(pub);
      }
      fs.writeFileSync(
        path.join(outCartridgesDir, 'manifest.json'),
        JSON.stringify({ cartridges: catalog }, null, 2) + '\n',
        'utf8',
      );
    },
  };
}

export default defineConfig({
  root: packageDir,
  base: './',
  resolve: {
    alias: [
      {
        find: /^@playnewgame\/([^/]+)$/,
        replacement: path.join(repoRoot, 'packages', '$1', 'src', 'index.ts'),
      },
      {
        find: /^@playnewgame\/([^/]+)\/(.+)$/,
        replacement: path.join(repoRoot, 'packages', '$1', 'src', '$2'),
      },
    ],
  },
  build: {
    outDir: path.join(packageDir, 'dist'),
    emptyOutDir: true,
    target: 'es2022',
  },
  plugins: [cartridgesCatalogPlugin()],
});
