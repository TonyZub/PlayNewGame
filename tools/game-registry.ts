/**
 * Реестр игр и общие пути/алиасы монорепозитория для CLI-сборщика и dev-сервера.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const toolsDir = path.dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = path.resolve(toolsDir, '..');
export const DEFAULT_CARTRIDGE_OUT_DIR = path.join(REPO_ROOT, 'dist', 'cartridges');

export interface ResolvedGameTarget {
  /** Имя цели из CLI (например, "test", "lamplight-pursuit", "solar-cantilever"). */
  name: string;
  /** Абсолютный путь к точке входа игры (экспортирует `createGame()`). */
  entryPath: string;
  /** Путь выходного `.png` по умолчанию. */
  defaultOutPath: string;
}

const BUILTIN_FIXTURES: Record<string, { entry: string; outName: string }> = {
  test: {
    entry: path.join(REPO_ROOT, 'tools', 'fixtures', 'bouncing-square.ts'),
    outName: 'test.png',
  },
  'bouncing-square': {
    entry: path.join(REPO_ROOT, 'tools', 'fixtures', 'bouncing-square.ts'),
    outName: 'bouncing-square.png',
  },
};

/**
 * Разрешает имя игры в абсолютный путь к её точке входа и выходной путь `.png`.
 * Поддерживает встроенный фикстур `test` / `bouncing-square` и игры в `games/<game>/src/{index,main}.ts`.
 */
export function resolveGameTarget(rawName: string): ResolvedGameTarget {
  const name = rawName.trim();
  if (name.length === 0) {
    throw new Error('Game name cannot be empty');
  }

  const builtin = BUILTIN_FIXTURES[name];
  if (builtin) {
    return {
      name,
      entryPath: builtin.entry,
      defaultOutPath: path.join(DEFAULT_CARTRIDGE_OUT_DIR, builtin.outName),
    };
  }

  const candidates = [
    path.join(REPO_ROOT, 'games', name, 'src', 'index.ts'),
    path.join(REPO_ROOT, 'games', name, 'src', 'main.ts'),
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      return {
        name,
        entryPath: candidate,
        defaultOutPath: path.join(DEFAULT_CARTRIDGE_OUT_DIR, `${name}.png`),
      };
    }
  }

  throw new Error(
    `Unknown game "${name}". Expected "test", "bouncing-square", or games/${name}/src/index.ts`,
  );
}

/** Алиасы `@playnewgame/*` для Vite (совпадают с tsconfig.base.json и vitest.config.ts). */
export function getWorkspaceAliases(): Array<{ find: RegExp; replacement: string }> {
  return [
    {
      find: /^@playnewgame\/([^/]+)$/,
      replacement: path.join(REPO_ROOT, 'packages', '$1', 'src', 'index.ts'),
    },
    {
      find: /^@playnewgame\/([^/]+)\/(.+)$/,
      replacement: path.join(REPO_ROOT, 'packages', '$1', 'src', '$2'),
    },
  ];
}
