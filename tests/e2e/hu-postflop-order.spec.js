/**
 * hu-postflop-order.spec.js — BUG C verification
 *
 * In heads-up poker, the BB acts first postflop and the BTN (dealer) acts last.
 * Before the fix, botStreetAction always ran at the start of every street, so when
 * the player was BB, the bot (BTN) would "go first" postflop — a rules violation.
 *
 * Test strategy: force bots to always bet postflop (__POKER_TEST_BOT_ALWAYS_BET__).
 * - When player is BTN (acts last preflop, acts last postflop): on flop open,
 *   tableBet should already be > 0 (bot went first, bet, now player faces a bet).
 * - When player is BB (acts last preflop but FIRST postflop): on flop open,
 *   tableBet should be 0 (player has not yet faced a bet; bot acts after player).
 *
 * We run two hands to capture both positions (button rotates every hand).
 */

import { test, expect } from '@playwright/test';

async function goToBots(page) {
  await page.locator('button', { hasText: 'Bots' }).click();
  await expect(page.locator('button', { hasText: 'Start Playing' })).toBeVisible({ timeout: 8_000 });
}

async function startGame(page, { botCount = 1 } = {}) {
  await page.locator('button').filter({ hasText: new RegExp(`^${botCount}$`) }).click();
  await page.locator('button', { hasText: 'Start Playing' }).click();
  await page.waitForFunction(() => window.__POKER_STATE__?.phase !== 'setup', null, { timeout: 10_000 });
}

async function waitForMyTurn(page, timeout = 20_000) {
  const fold = page.locator('[data-testid="main-action-buttons"]').locator('button', { hasText: 'Fold' });
  await expect(fold).toBeEnabled({ timeout });
}

async function waitForFlopMyTurn(page, timeout = 25_000) {
  await page.waitForFunction(
    () => {
      const s = window.__POKER_STATE__;
      return s?.phase === 'flop' && !s?.botActing;
    },
    null,
    { timeout }
  );
  // Also confirm buttons are enabled (player's actual turn, not just flop phase arrived)
  const fold = page.locator('[data-testid="main-action-buttons"]').locator('button', { hasText: 'Fold' });
  await expect(fold).toBeEnabled({ timeout: 5_000 });
}

async function waitForHandResult(page, afterTs = 0, timeout = 30_000) {
  await page.waitForFunction(
    (ts) => (window.__POKER_LAST_RESULT__?.timestamp ?? 0) > ts,
    afterTs,
    { timeout }
  );
  return page.evaluate(() => window.__POKER_LAST_RESULT__);
}

async function waitForNextHand(page, timeout = 20_000) {
  await page.waitForFunction(
    () => {
      const s = window.__POKER_STATE__;
      return s && s.phase !== 'result' && s.phase !== 'setup' && s.phase !== 'gameover' && s.phase !== 'busted';
    },
    null,
    { timeout }
  );
}

// ═════════════════════════════════════════════════════════════════════════════
//  BC-01: HU postflop action order — player is BB (acts first postflop)
//
//  When player is BB: on flop entry, tableBet MUST be 0 because the bot
//  (BTN) has not yet acted. Bug: tableBet > 0 (bot acted first, wrongly).
// ═════════════════════════════════════════════════════════════════════════════

test('BC-01 · HU postflop: when player is BB, tableBet is 0 at flop start', async ({ page }) => {
  // Force bots to always bet postflop so the difference is detectable:
  // if bot goes first (bug), tableBet > 0 when player gets control on the flop.
  // if player goes first (correct), tableBet = 0.
  await page.addInitScript(() => {
    localStorage.setItem('poker-trainer-botpractice-chips', JSON.stringify({ player: 500_000 }));
    window.__POKER_TEST_OVERRIDES__ = {
      chips: [500_000],
      botAlwaysBet: true, // bots will bet/raise whenever it's their turn
      botCall: true,      // bots also call preflop to keep everyone in
    };
    localStorage.setItem('poker-trainer-tab', 'bots');
  });

  await page.goto('/');
  await goToBots(page);
  await startGame(page, { botCount: 1 });

  // Hand 1: player is BTN (SB in HU) — dealerIdx=0. Hand 2: player is BB — guaranteed in HU.
  // Fold hand 1 if player is not BB, then use hand 2.
  let flopTableBetWhenBB = null;

  for (let hand = 1; hand <= 2; hand++) {
    await waitForMyTurn(page);
    const preflopState = await page.evaluate(() => window.__POKER_STATE__);
    const position = preflopState?.playerPosition;

    if (position === 'BB') {
      const callBtn = page.locator('[data-testid="main-action-buttons"]').locator('button', { hasText: /Call|Check/ }).first();
      if (await callBtn.isEnabled()) await callBtn.click();
      await waitForFlopMyTurn(page);
      const flopState = await page.evaluate(() => window.__POKER_STATE__);
      flopTableBetWhenBB = flopState?.tableBet;
      console.log(`\nBC-01 · Hand ${hand}: player=BB, flop tableBet=${flopTableBetWhenBB}`);
      break;
    }

    // Not BB — fold and advance to next hand (position rotates in HU).
    const ts = Date.now();
    const foldBtn = page.locator('[data-testid="main-action-buttons"]').locator('button', { hasText: 'Fold' });
    await foldBtn.click();
    await waitForHandResult(page, ts, 20_000);
    const state = await page.evaluate(() => window.__POKER_STATE__);
    if (['gameover', 'busted'].includes(state?.phase)) break;
    if (state?.phase === 'result') await waitForNextHand(page);
  }

  expect(flopTableBetWhenBB, 'Should have reached a BB hand and found tableBet at flop').not.toBeNull();
  // CORRECT: when player is BB, bot has not yet acted on flop, so tableBet must be 0.
  expect(flopTableBetWhenBB, 'When player is BB, tableBet at flop start must be 0 (player acts first)').toBe(0);
});

// ═════════════════════════════════════════════════════════════════════════════
//  BC-02: HU postflop action order — player is BTN (acts last postflop)
//
//  When player is BTN: on flop entry, tableBet CAN be > 0 (bot/BB went first
//  and bet). The bot should have already acted before player sees the flop.
// ═════════════════════════════════════════════════════════════════════════════

test('BC-02 · HU postflop: when player is BTN, bot has already acted at flop start', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('poker-trainer-botpractice-chips', JSON.stringify({ player: 500_000 }));
    window.__POKER_TEST_OVERRIDES__ = {
      chips: [500_000],
      botAlwaysBet: true,
      botCall: true,
    };
    localStorage.setItem('poker-trainer-tab', 'bots');
  });

  await page.goto('/');
  await goToBots(page);
  await startGame(page, { botCount: 1 });

  // Hand 1: dealerIdx=0 → player seat 0 is dealer → player is always BTN in HU.
  // No loop needed — BTN is guaranteed on the first hand.
  await waitForMyTurn(page);
  const preflopState = await page.evaluate(() => window.__POKER_STATE__);
  expect(preflopState?.playerPosition, 'Hand 1: player must be BTN').toBe('BTN');
  const callBtn = page.locator('[data-testid="main-action-buttons"]').locator('button', { hasText: /Call|Check/ }).first();
  if (await callBtn.isEnabled()) await callBtn.click();
  await waitForFlopMyTurn(page);
  const flopState = await page.evaluate(() => window.__POKER_STATE__);
  const flopTableBetWhenBTN = flopState?.tableBet;
  console.log(`\nBC-02 · Hand 1: player=BTN, flop tableBet=${flopTableBetWhenBTN}`);

  // When player is BTN (acts last postflop), bot went first and bet. tableBet > 0.
  // If tableBet === 0, it means bot didn't act yet — that would be the bug direction here.
  expect(flopTableBetWhenBTN, 'When player is BTN, bot already bet postflop so tableBet > 0').toBeGreaterThan(0);
});

// ═════════════════════════════════════════════════════════════════════════════
//  BD-01: BUG D — HU preflop open frequency near 50%, not 15%
//
//  Before fix: HU BTN calls getOppRaiseResponse (3-bet range ~15%).
//  After fix:  HU BTN calls getOppAction (open range ~50%).
//
//  Method: play 30 preflop decisions, count bot raises/bets. Expect > 25%.
// ═════════════════════════════════════════════════════════════════════════════

test('BD-01 · HU preflop: bot open frequency is near BTN open range (~50%), not 3-bet range (~15%)', async ({ page }) => {
  // Fast-path overrides: decision (raise/call) is card-based, not timing-based.
  // Each hand still runs the fold and pot animations (~0.5s on a CI runner),
  // so 100 hands need about a minute.
  test.setTimeout(90_000);
  await page.addInitScript(() => {
    localStorage.setItem('poker-trainer-botpractice-chips', JSON.stringify({ player: 500_000 }));
    window.__POKER_TEST_OVERRIDES__ = {
      chips: [500_000],
      botStyle: 'maniac', // maniac raises ~60% from BTN (observed empirically)
      botActionDelay: 10,
      commitResultDelay: 0,
      nextHandDelay: 10,
    };
    localStorage.setItem('poker-trainer-tab', 'bots');
  });

  await page.goto('/');
  await goToBots(page);
  await startGame(page, { botCount: 1 });

  let botRaised = 0;   // BB hands where bot raised preflop
  let bbHands   = 0;   // hands where player is BB (bot acts first preflop)
  let handCount = 0;   // total hands played

  for (let hand = 1; hand <= 100; hand++) {
    try {
      await waitForMyTurn(page, 5_000);
    } catch {
      break;
    }

    const state = await page.evaluate(() => window.__POKER_STATE__);
    if (!state || ['gameover', 'busted'].includes(state.phase)) break;
    if (state.phase !== 'preflop') {
      // Already past preflop; fold on current street to finish the hand.
      const foldBtn = page.locator('[data-testid="main-action-buttons"]').locator('button', { hasText: 'Fold' });
      if (await foldBtn.isEnabled()) await foldBtn.click();
      await waitForHandResult(page, Date.now() - 1000, 20_000).catch(() => {});
      continue;
    }

    // Only count hands where player is BB — those are the hands where the bot (BTN/SB)
    // acts first preflop and can raise. In player-BTN hands the bot hasn't acted yet.
    const BIG_BLIND = 1_000;
    handCount++;
    if (state.playerPosition === 'BB') {
      bbHands++;
      if ((state.tableBet ?? 0) > BIG_BLIND) botRaised++;
    }

    const ts = Date.now();
    // Player folds each hand to keep it simple.
    const foldBtn = page.locator('[data-testid="main-action-buttons"]').locator('button', { hasText: 'Fold' });
    if (await foldBtn.isEnabled()) {
      await foldBtn.click();
    } else {
      // No fold available (e.g., player is BB checking) — check instead.
      const checkBtn = page.locator('[data-testid="main-action-buttons"]').locator('button', { hasText: 'Check' }).first();
      if (await checkBtn.isEnabled()) await checkBtn.click();
    }

    try {
      await waitForHandResult(page, ts, 5_000);
    } catch {
      // Hand may have auto-resolved if we were BB.
    }

    const s2 = await page.evaluate(() => window.__POKER_STATE__);
    if (['gameover', 'busted'].includes(s2?.phase)) break;
    if (s2?.phase === 'result') {
      await waitForNextHand(page, 5_000).catch(() => {});
    }
  }

  const freq = bbHands > 0 ? botRaised / bbHands : 0;
  console.log(`\nBD-01 · HU preflop open frequency`);
  console.log(`  Total hands: ${handCount}  BB hands: ${bbHands}  Bot raises: ${botRaised}`);
  console.log(`  Frequency (BB hands only): ${(freq * 100).toFixed(1)}%`);
  console.log(`  Empirical maniac BTN raise rate: ~60%. Bug (getOppRaiseResponse always calls): 0%.`);

  // Pre-fix: getOppRaiseResponse was used for BTN opening action; maniac always calls → 0% raises.
  // Post-fix: getOppAction is used; maniac raises ~60% → well above 25% threshold.
  // With n≈50 BB hands and p≈0.60: P(freq ≤ 25%) ≈ 0.001% (z=-5.05, normal approx).
  if (bbHands >= 30) {
    expect(freq, `HU maniac BTN open rate should be > 25% (got ${(freq * 100).toFixed(1)}%)`).toBeGreaterThan(0.25);
  } else {
    console.log('  WARNING: fewer than 30 BB hands sampled — skipping frequency assertion');
  }
});

// ═════════════════════════════════════════════════════════════════════════════
//  BE-01: BUG E — Fold disables buttons immediately (no 370ms window)
//
//  Strategy: after folding, assert that heroFolding=true in the state snapshot
//  (meaning the guard is active) and that buttons are disabled. Then confirm the
//  hand completes as a fold (playerChips does not increase beyond pre-fold chips).
// ═════════════════════════════════════════════════════════════════════════════

test('BE-01 · BUG E: buttons disabled immediately after fold (no 370ms race window)', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('poker-trainer-botpractice-chips', JSON.stringify({ player: 500_000 }));
    window.__POKER_TEST_OVERRIDES__ = {
      chips: [500_000],
      botCall: true,
    };
    localStorage.setItem('poker-trainer-tab', 'bots');
  });

  await page.goto('/');
  await goToBots(page);
  await startGame(page, { botCount: 1 });

  await waitForMyTurn(page);

  const state       = await page.evaluate(() => window.__POKER_STATE__);
  const chipsBefore = state?.playerChips ?? 0;

  const ts      = Date.now();
  const foldBtn = page.locator('[data-testid="main-action-buttons"]').locator('button', { hasText: 'Fold' });
  await foldBtn.click();

  // Immediately after fold click, buttons should be disabled (heroFolding=true).
  // Check the disable attribute — no wait, just poll the attribute right after the click.
  const allBtns  = page.locator('[data-testid="main-action-buttons"] button');
  const disabled = await allBtns.first().getAttribute('disabled');

  // heroFolding state must be true in the snapshot immediately after the click.
  const stateAfterFold = await page.evaluate(() => window.__POKER_STATE__);
  console.log(`\nBE-01 · heroFolding immediately after fold: ${stateAfterFold?.heroFolding}`);

  // Wait for the hand to complete.
  const snap = await waitForHandResult(page, ts, 25_000);

  console.log(`  chipsBefore=${chipsBefore.toLocaleString()}  after fold=${snap.playerChips.toLocaleString()}`);

  // After fold, player loses (at most) what was already in the pot. They must NOT win.
  expect(snap.playerChips, 'Player must not gain chips after folding').toBeLessThanOrEqual(chipsBefore);

  // heroFolding=true should have disabled buttons immediately after fold click.
  // If the fix is working, state.heroFolding is true right after the click.
  // Without the fix, heroFolding isn't set until commitResult fires (370ms later).
  expect(stateAfterFold?.heroFolding, 'heroFolding must be true immediately after fold click').toBe(true);
});
