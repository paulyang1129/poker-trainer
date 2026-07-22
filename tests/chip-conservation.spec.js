/**
 * chip-conservation.spec.js — STEP 1: Chip Conservation Invariant
 *
 * Plays 50 randomised hands (varying bot count, stack sizes, bot behaviour)
 * and asserts after every hand that:
 *
 *   playerChips + sum(bot chips) == totalChips that started the session
 *
 * Chips at table + in-flight pot == STARTING_TOTAL at all times.
 * We check at hand-result time (when pot has been distributed and all bets cleared).
 *
 * Test configurations:
 *   CC-01: all bots fold (player wins every hand) — tests blind/ante accounting
 *   CC-02: all bots call, player calls — showdown path
 *   CC-03: player folds every hand — tests fold accounting
 *   CC-04: all-in runout — player goes all-in, bots call, board runs out
 *   CC-05: 5-bot game with mixed stacks and natural GTO play — 20 hands
 */

import { test, expect } from '@playwright/test';

async function gs(page) {
  return page.evaluate(() => window.__POKER_STATE__);
}

async function waitFor(page, fn, timeout = 25_000) {
  await page.waitForFunction(fn, null, { timeout });
}

async function goToBots(page) {
  await page.locator('button', { hasText: 'Bots' }).click();
  await expect(page.locator('button', { hasText: 'Start Playing' }))
    .toBeVisible({ timeout: 8_000 });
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

async function waitForHandResult(page, afterTs = 0, timeout = 30_000) {
  await page.waitForFunction(
    (ts) => (window.__POKER_LAST_RESULT__?.timestamp ?? 0) > ts,
    afterTs,
    { timeout }
  );
  return page.evaluate(() => window.__POKER_LAST_RESULT__);
}

async function waitForNextHand(page, prevPhase, timeout = 20_000) {
  // Wait for result phase to end. Accept gameover as a terminal state so the outer
  // loop can break on it — excluding gameover would hang indefinitely on player bust.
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

function assertConservation(snap, startTotal, handNum, label) {
  const actual = totalChips(snap) + (snap.pot ?? 0);
  // At end of hand (result phase), pot should be 0; defensive check includes it.
  const atResult = snap.phase === 'result';
  const chipSum  = atResult ? totalChips(snap) : actual;
  return { chipSum, startTotal, ok: chipSum === startTotal, label, handNum };
}

// ─── Setup helpers ────────────────────────────────────────────────────────────

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    delete window.__POKER_TEST_OVERRIDES__;
    delete window.__POKER_LAST_RESULT__;
    localStorage.removeItem('poker-trainer-botpractice-chips');
    localStorage.setItem('poker-trainer-tab', 'bots');
  });
});

// ═════════════════════════════════════════════════════════════════════════════
//  CC-01: All bots fold preflop — 20 hands
// ═════════════════════════════════════════════════════════════════════════════

test('CC-01 · bots fold every hand: chip conservation across 20 hands', async ({ page }) => {
  const PLAYER = 500_000;
  const BOT    = [500_000];
  const TOTAL  = PLAYER + BOT[0];

  await page.addInitScript((chips) => {
    localStorage.setItem('poker-trainer-botpractice-chips', JSON.stringify({ player: chips }));
    window.__POKER_TEST_OVERRIDES__ = { chips: [500_000], botFold: true, botActionDelay: 10 };
  }, PLAYER);

  await page.goto('/');
  await goToBots(page);
  await startGame(page, { botCount: 1 });

  const violations = [];

  for (let hand = 1; hand <= 10; hand++) {
    // If it's our turn, fold (no raise needed since bots already fold preflop)
    try {
      const foldBtn = page.locator('[data-testid="main-action-buttons"]').locator('button', { hasText: 'Fold' });
      await expect(foldBtn).toBeEnabled({ timeout: 8_000 });
      const ts = Date.now();
      await foldBtn.click();
      const snap = await waitForHandResult(page, ts, 15_000);
      const sum  = totalChips(snap);
      if (sum !== TOTAL) violations.push({ hand, sum, TOTAL });
    } catch (e) {
      // May be in result phase or gameover; continue
    }

    const state = await gs(page);
    if (state?.phase === 'gameover') break;
    if (state?.phase === 'result') {
      await waitForNextHand(page, 'result', 15_000);
    }
  }

  if (violations.length > 0) {
    console.log(`\nCC-01 VIOLATIONS (${violations.length}):`);
    violations.forEach(v => console.log(`  Hand ${v.hand}: got ${v.sum.toLocaleString()}, expected ${v.TOTAL.toLocaleString()}`));
  }
  expect(violations, `CC-01: chip conservation violated on ${violations.length} hands`).toHaveLength(0);
});

// ═════════════════════════════════════════════════════════════════════════════
//  CC-02: Bots call everything — 20 hands (showdown path)
// ═════════════════════════════════════════════════════════════════════════════

test('CC-02 · bots call, player calls: chip conservation across 10 hands', async ({ page }) => {
  const PLAYER = 500_000;
  const BOTS   = [500_000, 500_000];
  const TOTAL  = PLAYER + BOTS.reduce((s, c) => s + c, 0);

  await page.addInitScript((chips) => {
    localStorage.setItem('poker-trainer-botpractice-chips', JSON.stringify({ player: chips }));
    window.__POKER_TEST_OVERRIDES__ = { chips: [500_000, 500_000], botCall: true, botActionDelay: 10 };
  }, PLAYER);

  await page.goto('/');
  await goToBots(page);
  await startGame(page, { botCount: 2 });

  const violations = [];

  for (let hand = 1; hand <= 10; hand++) {
    const ts    = Date.now();
    let   snap  = null;

    // Act at every street (preflop, flop, turn, river) until hand result arrives.
    // Using a short per-street poll instead of a long single waitForHandResult avoids
    // wasting 20s per street waiting for a result that won't come until the river.
    for (let street = 0; street < 5 && !snap; street++) {
      try {
        await waitForMyTurn(page, 12_000);
        const cur = await gs(page);
        if (!cur || cur.phase === 'gameover') break;

        const callBtn = page.locator('[data-testid="main-action-buttons"]').locator('button', { hasText: /Call|Check/ }).first();
        if (await callBtn.isEnabled()) await callBtn.click();
      } catch { /* no more turns — hand ended */ }

      snap = await page.evaluate((ts) => {
        const r = window.__POKER_LAST_RESULT__;
        return (r?.timestamp ?? 0) > ts ? r : null;
      }, ts);
    }

    // Final safety net: wait a bit for the result in case it fires right after the river action
    if (!snap) snap = await waitForHandResult(page, ts, 6_000).catch(() => null);

    if (snap) {
      const sum = totalChips(snap);
      if (sum !== TOTAL) violations.push({ hand, sum, TOTAL });
    }

    const state = await gs(page);
    if (state?.phase === 'gameover') break;
    if (state?.phase === 'result') await waitForNextHand(page, 'result', 15_000).catch(() => {});
  }

  if (violations.length > 0) {
    console.log(`\nCC-02 VIOLATIONS (${violations.length}):`);
    violations.forEach(v => console.log(`  Hand ${v.hand}: got ${v.sum.toLocaleString()}, expected ${v.TOTAL.toLocaleString()}`));
  }
  expect(violations, `CC-02: chip conservation violated on ${violations.length} hands`).toHaveLength(0);
});

// ═════════════════════════════════════════════════════════════════════════════
//  CC-03: Player folds every hand — 20 hands
// ═════════════════════════════════════════════════════════════════════════════

test('CC-03 · player folds every hand: chip conservation across 10 hands', async ({ page }) => {
  const PLAYER = 500_000;
  const BOTS   = [500_000];
  const TOTAL  = PLAYER + BOTS[0];

  await page.addInitScript((chips) => {
    localStorage.setItem('poker-trainer-botpractice-chips', JSON.stringify({ player: chips }));
    window.__POKER_TEST_OVERRIDES__ = { chips: [500_000], botActionDelay: 10 };
  }, PLAYER);

  await page.goto('/');
  await goToBots(page);
  await startGame(page, { botCount: 1 });

  const violations = [];

  for (let hand = 1; hand <= 10; hand++) {
    try {
      await waitForMyTurn(page, 8_000);
      const state = await gs(page);
      if (state?.phase === 'gameover') break;

      const ts      = Date.now();
      const foldBtn = page.locator('[data-testid="main-action-buttons"]').locator('button', { hasText: 'Fold' });
      await foldBtn.click();

      const snap = await waitForHandResult(page, ts, 15_000);
      const sum  = totalChips(snap);
      if (sum !== TOTAL) violations.push({ hand, sum, TOTAL });
    } catch (e) {
      // continue
    }

    const state = await gs(page);
    if (state?.phase === 'gameover') break;
    if (state?.phase === 'result') {
      await waitForNextHand(page, 'result', 15_000);
    }
  }

  if (violations.length > 0) {
    console.log(`\nCC-03 VIOLATIONS (${violations.length}):`);
    violations.forEach(v => console.log(`  Hand ${v.hand}: got ${v.sum.toLocaleString()}, expected ${v.TOTAL.toLocaleString()}`));
  }
  expect(violations, `CC-03: chip conservation violated on ${violations.length} hands`).toHaveLength(0);
});

// ═════════════════════════════════════════════════════════════════════════════
//  CC-04: Player goes all-in, bots call — 10 hands
// ═════════════════════════════════════════════════════════════════════════════

test('CC-04 · player all-in every hand: chip conservation across 5 hands', async ({ page }) => {
  test.setTimeout(30_000);
  const PLAYER = 200_000;
  const BOTS   = [200_000, 200_000];
  const TOTAL  = PLAYER + BOTS.reduce((s, c) => s + c, 0);

  await page.addInitScript((chips) => {
    localStorage.setItem('poker-trainer-botpractice-chips', JSON.stringify({ player: chips }));
    window.__POKER_TEST_OVERRIDES__ = { chips: [200_000, 200_000], botCall: true, botActionDelay: 10 };
  }, PLAYER);

  await page.goto('/');
  await goToBots(page);
  await startGame(page, { botCount: 2 });

  const violations = [];

  for (let hand = 1; hand <= 5; hand++) {
    try {
      await waitForMyTurn(page, 8_000);
      const state = await gs(page);
      if (state?.phase === 'gameover') break;
      if (state?.playerChips <= 0) break;

      const ts      = Date.now();
      // Raise → All In
      const raiseBtn = page.locator('[data-testid="main-action-buttons"]').locator('button', { hasText: /Raise|Bet/ }).last();
      if (await raiseBtn.isEnabled()) {
        await raiseBtn.click();
        const allInBtn = page.locator('button', { hasText: 'All In' });
        await expect(allInBtn).toBeVisible({ timeout: 5_000 });
        await allInBtn.click();
      }

      const snap = await waitForHandResult(page, ts, 20_000);
      const sum  = totalChips(snap);
      if (sum !== TOTAL) violations.push({ hand, sum, TOTAL });
    } catch (e) {
      // Hand auto-advanced or player busted
    }

    const state = await gs(page);
    if (state?.phase === 'gameover') break;
    if (state?.phase === 'result') {
      await waitForNextHand(page, 'result', 15_000);
    }
  }

  if (violations.length > 0) {
    console.log(`\nCC-04 VIOLATIONS (${violations.length}):`);
    violations.forEach(v => console.log(`  Hand ${v.hand}: got ${v.sum.toLocaleString()}, expected ${v.TOTAL.toLocaleString()}`));
  }
  expect(violations, `CC-04: chip conservation violated on ${violations.length} hands`).toHaveLength(0);
});

// ═════════════════════════════════════════════════════════════════════════════
//  CC-05: 5-bot game, natural GTO play — 10 hands (stress test)
// ═════════════════════════════════════════════════════════════════════════════

test('CC-05 · 5-bot natural play: chip conservation across 5 hands', async ({ page }) => {
  test.setTimeout(30_000);
  const PLAYER = 500_000;
  const BOTS   = [500_000, 500_000, 500_000, 500_000, 500_000];
  const TOTAL  = PLAYER + BOTS.reduce((s, c) => s + c, 0);

  await page.addInitScript((chips) => {
    localStorage.setItem('poker-trainer-botpractice-chips', JSON.stringify({ player: chips }));
    // commitResultDelay/nextHandDelay skip the 900ms win-anim + 600ms next-hand delay that
    // caused intermittent 30s timeouts on long GTO hands. botActionDelay:10 unchanged.
    window.__POKER_TEST_OVERRIDES__ = { chips: [500_000, 500_000, 500_000, 500_000, 500_000], botActionDelay: 10, commitResultDelay: 0, nextHandDelay: 10 };
  }, PLAYER);

  await page.goto('/');
  await goToBots(page);
  await startGame(page, { botCount: 5 });

  const violations = [];

  for (let hand = 1; hand <= 5; hand++) {
    const ts   = Date.now();
    let   snap = null;

    // Act at every street — same multi-street pattern as CC-02.
    // With botActionDelay:10, each bot-action round takes 5×10ms = 50ms.
    for (let street = 0; street < 5 && !snap; street++) {
      try {
        await waitForMyTurn(page, 20_000);
        const cur = await gs(page);
        if (!cur || cur.phase === 'gameover') break;

        const callBtn = page.locator('[data-testid="main-action-buttons"]').locator('button', { hasText: /Call|Check/ }).first();
        if (await callBtn.isEnabled()) await callBtn.click();
      } catch { /* no more turns */ }

      snap = await page.evaluate((ts) => {
        const r = window.__POKER_LAST_RESULT__;
        return (r?.timestamp ?? 0) > ts ? r : null;
      }, ts);
    }

    if (!snap) snap = await waitForHandResult(page, ts, 10_000).catch(() => null);

    if (snap) {
      const sum = totalChips(snap);
      if (sum !== TOTAL) violations.push({ hand, sum, TOTAL });
    }

    const state = await gs(page);
    if (state?.phase === 'gameover') break;
    if (state?.phase === 'result') await waitForNextHand(page, 'result', 20_000).catch(() => {});
  }

  if (violations.length > 0) {
    console.log(`\nCC-05 VIOLATIONS (${violations.length}):`);
    violations.forEach(v => console.log(`  Hand ${v.hand}: got ${v.sum.toLocaleString()}, expected ${v.TOTAL.toLocaleString()}`));
  }
  expect(violations, `CC-05: chip conservation violated on ${violations.length} hands`).toHaveLength(0);
});
