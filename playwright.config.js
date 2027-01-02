import { defineConfig } from '@playwright/test';

const use = { baseURL: 'http://localhost:5173', headless: true };

export default defineConfig({
  testDir: './tests/e2e',
  timeout: 60_000,
  expect: { timeout: 30_000 },
  webServer: {
    command: 'npm run dev',
    url: 'http://localhost:5173',
    reuseExistingServer: true,
    timeout: 30_000,
  },

  // Full-suite runs must be on AC power. 10x back-to-back on battery (2026-08-02/03)
  // produced cascading failures (0→43/102) and run times up to 2.2h vs a 4.5m baseline,
  // tracking macOS battery-power CPU throttling, not test-suite flakiness — 5/5 clean
  // AC-power reruns (caffeinate, pmset-logged) confirmed it. Retries below are insurance
  // for genuine timing-margin contention (see fast project note), not a mask for that.
  retries: 1,

  // Project chain: fast (parallel) → slow-gto (S1–S8) → slow-cc05 (CC-05) → friends.
  //
  // slow-gto and slow-cc05 each contain exactly one file, so Playwright assigns
  // them one worker regardless of the top-level workers setting — effectively
  // serial execution with no CPU contention from concurrent heavy tests.
  //
  // fast has ~93 tests across 15 files on 6 workers — several heavy files (chip-linger,
  // full-regression, pre-action, hand-history) run concurrently for most of its runtime.
  // pre-action.spec.js (PA-01–06) and the @realtime-tagged tests have the least timing
  // margin and are the ones most likely to trip under that contention.
  workers: 6,
  projects: [
    {
      name: 'fast',
      use,
      testIgnore: [
        '**/preflop-fold-no-board.spec.js',
        '**/chip-conservation-slow.spec.js',
        '**/friends.spec.js',
        '**/friends-chip-frames.spec.js',
        '**/friends-chat.spec.js',
        '**/friends-second.spec.js',
        '**/friends-safety.spec.js',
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
    // Play with friends drives two or three pages at once. Run alone, last: in the
    // fast pool it ran beside W (chip-linger) and starved its frame sampling, so W
    // saw collect ghosts end 45-50px short of the pot (failed 2 of 5 runs; main
    // without these tests passed 3 of 3).
    {
      name: 'friends',
      use,
      testMatch: ['**/friends.spec.js', '**/friends-chip-frames.spec.js', '**/friends-chat.spec.js', '**/friends-second.spec.js', '**/friends-safety.spec.js'],
      dependencies: ['slow-cc05'],
    },
  ],
});
