import { defineConfig } from '@playwright/test';

const use = { baseURL: 'http://localhost:5173', headless: true };

export default defineConfig({
  testDir: './tests',
  timeout: 60_000,
  expect: { timeout: 30_000 },
  webServer: {
    command: 'npm run dev',
    url: 'http://localhost:5173',
    reuseExistingServer: true,
    timeout: 30_000,
  },

  // Three-project chain: fast (parallel) → slow-gto (S1–S8) → slow-cc05 (CC-05).
  //
  // slow-gto and slow-cc05 each contain exactly one file, so Playwright assigns
  // them one worker regardless of the top-level workers setting — effectively
  // serial execution with no CPU contention from concurrent heavy tests.
  workers: 6,
  projects: [
    {
      name: 'fast',
      use,
      testIgnore: [
        '**/preflop-fold-no-board.spec.js',
        '**/chip-conservation-slow.spec.js',
      ],
    },
    {
      name: 'slow-gto',
      use,
      testMatch: '**/preflop-fold-no-board.spec.js',
      dependencies: ['fast'],
    },
    {
      name: 'slow-cc05',
      use,
      testMatch: '**/chip-conservation-slow.spec.js',
      dependencies: ['slow-gto'],
    },
  ],
});
