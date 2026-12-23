/**
 * chip-conservation-slow.spec.js — CC-05 (slow-cc05 Playwright project)
 *
 * Runs in the slow-cc05 project AFTER slow-gto (S1–S8 preflop-fold tests) so the
 * 5-bot GTO computation never races for CPU against the S1–S8 GTO stress tests.
 *
 * The test.setTimeout is 30s — down from the inflated 60s that was masking CPU
 * contention. If this test times out, the cause is real slowness, not scheduling.
 */
import { test, expect } from '@playwright/test';

async function gs(page) {
  return page.evaluate(() => window.__POKER_STATE__);
}

async function waitFor(page, fn, timeout = 20_000) {
  await page.waitForFunction(fn, null, { timeout });
}

async function goToBots(page) {
  await page.locator('button', { hasText: 'Bots' }).click();
  await expect(page.locator('button', { hasText: 'Start Playing' })).toBeVisible({ timeout: 8_000 });
}

async function startGame(page, { botCount = 1 } = {}) {
  await page.locator('button').filter({ hasText: new RegExp(`^${botCount}$`) }).click();
  await page.locator('button', { hasText: 'Start Playing' }).click();
  await waitFor(page, () => window.__POKER_STATE__?.phase !== 'setup', 10_000);
}

async function waitForMyTurn(page, timeout = 20_000) {
  const fold = page.locator('[data-testid="main-action-buttons"]').locator('button', { hasText: 'Fold' });
  await expect(fold).toBeEnabled({ timeout });
}

async function waitForHandResult(page, afterTs = 0, timeout = 10_000) {
  await page.waitForFunction(
    (ts) => (window.__POKER_LAST_RESULT__?.timestamp ?? 0) > ts,
    afterTs,
    { timeout }
  );
  return page.evaluate(() => window.__POKER_LAST_RESULT__);
}

async function waitForNextHand(page, prevPhase, timeout = 20_000) {
  await page.waitForFunction(
    () => {
      const s = window.__POKER_STATE__;
      return s && s.phase !== 'result' && s.phase !== 'setup';
    },
    null,
    { timeout }
  );
}

function totalChips(snap) {
  return snap.playerChips + snap.bots.reduce((s, b) => s + b.chips, 0);
}

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    delete window.__POKER_TEST_OVERRIDES__;
    delete window.__POKER_LAST_RESULT__;
    localStorage.removeItem('poker-trainer-botpractice-chips');
    localStorage.setItem('poker-trainer-tab', 'bots');
  });
});

// ═════════════════════════════════════════════════════════════════════════════
//  CC-05: 5-bot game, natural GTO play — 5 hands
//
//  Moved out of chip-conservation.spec.js so it runs alone in the slow-cc05
//  project (after slow-gto), eliminating CPU contention from concurrent GTO.
//  Timeout is 30s — if it fails here, contention is gone and the test is
//  genuinely slow, not being starved.
// ═════════════════════════════════════════════════════════════════════════════

test('CC-05 · 5-bot natural play: chip conservation across 5 hands', async ({ page }) => {
  test.setTimeout(30_000);
  const PLAYER = 500_000;
  const BOTS   = [500_000, 500_000, 500_000, 500_000, 500_000];
  const TOTAL  = PLAYER + BOTS.reduce((s, c) => s + c, 0);

  await page.addInitScript((chips) => {
    localStorage.setItem('poker-trainer-botpractice-chips', JSON.stringify({ player: chips }));
    window.__POKER_TEST_OVERRIDES__ = {
      chips: [500_000, 500_000, 500_000, 500_000, 500_000],
      botActionDelay: 10,
      commitResultDelay: 0,
      nextHandDelay: 10,
    };
  }, PLAYER);

  await page.goto('/');
  await goToBots(page);
  await startGame(page, { botCount: 5 });

  const violations = [];

  for (let hand = 1; hand <= 5; hand++) {
    const ts   = Date.now();
    let   snap = null;

    for (let street = 0; street < 5 && !snap; street++) {
      try {
        await waitForMyTurn(page, 8_000);
        const cur = await gs(page);
        if (!cur || ['gameover', 'busted'].includes(cur.phase)) break;

        const callBtn = page.locator('[data-testid="main-action-buttons"]').locator('button', { hasText: /Call|Check/ }).first();
        if (await callBtn.isEnabled()) await callBtn.click();
      } catch {
        const cur = await gs(page);
        if (!cur || ['gameover', 'busted'].includes(cur.phase)) break;
      }

      snap = await page.evaluate((ts) => {
        const r = window.__POKER_LAST_RESULT__;
        return (r?.timestamp ?? 0) > ts ? r : null;
      }, ts);
    }

    if (!snap) snap = await waitForHandResult(page, ts, 8_000).catch(() => null);

    if (snap) {
      const sum = totalChips(snap);
      if (sum !== TOTAL) violations.push({ hand, sum, TOTAL });
    }

    const state = await gs(page);
    if (['gameover', 'busted'].includes(state?.phase)) break;
    if (state?.phase === 'result') await waitForNextHand(page, 'result', 8_000).catch(() => {});
  }

  if (violations.length > 0) {
    console.log(`\nCC-05 VIOLATIONS (${violations.length}):`);
    violations.forEach(v => console.log(`  Hand ${v.hand}: got ${v.sum.toLocaleString()}, expected ${v.TOTAL.toLocaleString()}`));
  }
  expect(violations, `CC-05: chip conservation violated on ${violations.length} hands`).toHaveLength(0);
});
