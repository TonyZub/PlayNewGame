import { defineConfig } from '@playwright/test';

const isCI = Boolean(process.env['CI']);

const CHROMIUM_LAUNCH_OPTIONS = {
  args: [
    '--use-gl=angle',
    '--use-angle=swiftshader',
    '--enable-unsafe-swiftshader',
    '--ignore-gpu-blocklist',
  ],
};

export default defineConfig({
  testDir: './tests/e2e',
  outputDir: './test-results',
  fullyParallel: true,
  forbidOnly: isCI,
  retries: isCI ? 1 : 0,
  workers: isCI ? 2 : 3,
  timeout: 60_000,
  expect: {
    timeout: 10_000,
  },
  reporter: isCI ? [['github'], ['list']] : [['list']],
  use: {
    headless: true,
    acceptDownloads: true,
    viewport: { width: 960, height: 540 },
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    {
      name: 'chromium',
      testIgnore: /mobile-touch\.spec\.ts/,
      use: {
        browserName: 'chromium',
        hasTouch: false,
        isMobile: false,
        launchOptions: CHROMIUM_LAUNCH_OPTIONS,
      },
    },
    {
      name: 'mobile-landscape',
      testMatch: /mobile-touch\.spec\.ts/,
      use: {
        browserName: 'chromium',
        hasTouch: true,
        isMobile: true,
        viewport: { width: 844, height: 390 },
        launchOptions: CHROMIUM_LAUNCH_OPTIONS,
      },
    },
    {
      name: 'mobile-portrait',
      testMatch: /mobile-touch\.spec\.ts/,
      use: {
        browserName: 'chromium',
        hasTouch: true,
        isMobile: true,
        viewport: { width: 390, height: 844 },
        launchOptions: CHROMIUM_LAUNCH_OPTIONS,
      },
    },
  ],
});
