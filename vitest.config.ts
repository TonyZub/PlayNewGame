import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

const rootDir = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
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
  test: {
    environment: 'node',
    include: ['packages/*/src/**/*.test.ts', 'games/*/src/**/*.test.ts', 'tools/**/*.test.ts'],
    exclude: ['**/node_modules/**', '**/dist/**', 'tests/e2e/**'],
  },
});
