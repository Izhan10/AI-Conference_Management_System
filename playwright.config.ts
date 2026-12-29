import { defineConfig } from '@playwright/test';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(fileURLToPath(import.meta.url));
const WEB_URL = 'http://127.0.0.1:3100';

export default defineConfig({
  testDir: path.join(root, 'e2e', 'tests'),
  outputDir: path.join(root, 'e2e', 'test-results'),
  timeout: 120_000,
  expect: {
    timeout: 20_000,
  },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [
    ['list'],
    [
      'html',
      {
        outputFolder: path.join(root, 'e2e', 'playwright-report'),
        open: 'never',
      },
    ],
    [
      'json',
      {
        outputFile: path.join(root, 'e2e', '.runtime', 'results.json'),
      },
    ],
  ],
  use: {
    baseURL: WEB_URL,
    browserName: 'chromium',
    viewport: { width: 1366, height: 850 },
    screenshot: 'only-on-failure',
    trace: 'retain-on-failure',
    video: 'off',
  },
  projects: [
    {
      name: 'setup',
      testMatch: /00-setup\.spec\.ts/,
    },
    {
      name: 'requirements',
      testMatch: /I[1-7]-.*\.spec\.ts/,
      dependencies: ['setup'],
    },
  ],
});
