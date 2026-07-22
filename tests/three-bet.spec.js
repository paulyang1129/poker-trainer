/**
 * Player-facing 3-bet tests — verifies that when a bot raises in response to the
 * player's raise, the player is given a new decision point (fold / call / re-raise),
 * and that chip totals are conserved throughout all scenarios.
 *
 * 3B-01: Player raises → bot 3-bets (all-in) → player calls → allInRunout auto-completes → conservation
 * 3B-02: Player raises → bot 3-bets → player folds → conservation + bot gained chips
 * 3B-03: Player raises → bot 3-bets → player all-in → conservation
 * 3B-04: Raise cap: after STREET_RAISE_CAP aggressive actions, Raise button is disabled
 */
import { test, expect } from '@playwright/test';

// ── Shared helpers ────────────────────────────────────────────────────────────

async function goToBots(page) {
  await page.locator('button', { hasText: 'Bots' }).click();
  await expect(page.locator('button', { hasText: 'Start Playing' })).toBeVisible({ timeout: 8_000 });
}

async function startGame(page, { botCount = 1 } = {}) {
  await page.locator('button').filter({ hasText: new RegExp(`^${botCount}$`) }).click();
  await page.locator('button', { hasText: 'Start Playing' }).click();
  await page.waitForFunction(() => window.__POKER_STATE__?.phase !== 'setup', null, { timeout: 10_000 });
}

// Waits until it's the player's turn: Fold button enabled and bots not acting.
async function waitForMyTurn(page, timeout = 20_000) {
  const foldBtn = page.locator('[data-testid="main-action-buttons"]').locator('button', { hasText: 'Fold' });
  await expect(foldBtn).toBeEnabled({ timeout });
  await page.waitForFunction(() => !window.__POKER_STATE__?.botActing, null, { timeout });
}

async function waitForHandResult(page, afterTs = 0, timeout = 30_000) {
  await page.waitForFunction(
    (ts) => (window.__POKER_LAST_RESULT__?.timestamp ?? 0) > ts,
    afterTs,
    { timeout }
  );
  return page.evaluate(() => window.__POKER_LAST_RESULT__);
}

// Opens the raise/bet menu and picks a preset by label.
async function openRaiseAndPick(page, presetLabel) {
  await page.locator('[data-testid="main-action-buttons"]').locator('button', { hasText: /Raise|Bet/ }).last().click();
  const btn = page.locator('button', { hasText: presetLabel }).first();
  await expect(btn).toBeVisible({ timeout: 5_000 });
  await btn.click();
}

async function doAllIn(page) {
  await page.locator('[data-testid="main-action-buttons"]').locator('button', { hasText: /Raise|Bet/ }).last().click();
  const allInBtn = page.locator('button', { hasText: 'All In' });
  await expect(allInBtn).toBeVisible({ timeout: 5_000 });
  await allInBtn.click();
}

function totalChips(snap) {
  return snap.playerChips + snap.bots.reduce((s, b) => s + b.chips, 0);
}

// ── 3B-01: Player raises → bot 3-bets (all-in) → player calls ────────────────
//
// Bot is given exactly 9k chips so it goes all-in on its first 3-bet (to 3× the
// player's 3× open = 9k). Once the bot is all-in, allInRunout auto-completes
// the remaining streets without requiring further player clicks.

test('3B-01 · player raises → bot 3-bets (all-in) → player calls → chip conservation', async ({ page }) => {
  const PLAYER_CHIPS = 100_000;
  const BOT_CHIPS    = [9_000];  // bot goes all-in when 3-betting to 9k
  const TOTAL        = PLAYER_CHIPS + BOT_CHIPS[0];

  await page.addInitScript(() => {
    delete window.__POKER_LAST_RESULT__;
    localStorage.removeItem('poker-trainer-botpractice-chips');
    localStorage.setItem('poker-trainer-tab', 'bots');
    window.__POKER_TEST_OVERRIDES__ = {
      botNeverBet: true, // Prevent the bot from opening preflop so tableBet=1000 (BB) when the player acts.
      bot3Bet: true,     // Force bot to always 3-bet (to 3× the facing bet) when facing a player raise.
      chips: [9_000],
    };
  });
  await page.addInitScript((c) => {
    localStorage.setItem('poker-trainer-botpractice-chips', JSON.stringify({ player: c }));
  }, PLAYER_CHIPS);

  await page.goto('/');
  await goToBots(page);
  await startGame(page, { botCount: 1 });

  // Player's first turn: raise 3× (to 3000). Bot will 3-bet to 9000 (all-in).
  await waitForMyTurn(page);
  await openRaiseAndPick(page, '3×');

  // Bot 3-bets → player gets a second decision point.
  await waitForMyTurn(page);
  const stateAfter3bet = await page.evaluate(() => window.__POKER_STATE__);
  console.log(`\n3B-01 · After bot 3-bet: toCall=${stateAfter3bet.toCall}, tableBet=${stateAfter3bet.tableBet}, streetRaiseCount=${stateAfter3bet.streetRaiseCount}`);
  expect(stateAfter3bet.toCall, '3-bet must require player to call more').toBeGreaterThan(0);

  // Player calls the 3-bet.
  const callBtn = page.locator('[data-testid="main-action-buttons"]').locator('button', { hasText: /^Call/ });
  await expect(callBtn).toBeEnabled({ timeout: 5_000 });
  const ts = Date.now();
  await callBtn.click();

  // Bot is all-in → allInRunout auto-completes the hand through flop/turn/river.
  const snap   = await waitForHandResult(page, ts, 45_000);
  const actual = totalChips(snap);

  console.log(`  EXPECTED total: $${TOTAL.toLocaleString()}`);
  console.log(`  ACTUAL   total: $${actual.toLocaleString()}`);
  console.log(`  ${actual === TOTAL ? 'PASS ✓' : 'FAIL ✗'}`);

  expect(actual, `chips must be conserved (expected ${TOTAL}, got ${actual})`).toBe(TOTAL);
});

// ── 3B-02: Player raises → bot 3-bets → player folds ─────────────────────────

test('3B-02 · player raises → bot 3-bets → player folds → chip conservation', async ({ page }) => {
  const PLAYER_CHIPS = 200_000;
  const BOT_CHIPS    = [500_000];
  const TOTAL        = PLAYER_CHIPS + BOT_CHIPS[0];

  await page.addInitScript(() => {
    delete window.__POKER_LAST_RESULT__;
    localStorage.removeItem('poker-trainer-botpractice-chips');
    localStorage.setItem('poker-trainer-tab', 'bots');
    window.__POKER_TEST_OVERRIDES__ = { bot3Bet: true, chips: [500_000] };
  });
  await page.addInitScript((c) => {
    localStorage.setItem('poker-trainer-botpractice-chips', JSON.stringify({ player: c }));
  }, PLAYER_CHIPS);

  await page.goto('/');
  await goToBots(page);
  await startGame(page, { botCount: 1 });

  await waitForMyTurn(page);
  await openRaiseAndPick(page, '3×');

  // Bot 3-bets → player gets action.
  await waitForMyTurn(page);
  const stateAfter3bet = await page.evaluate(() => window.__POKER_STATE__);
  console.log(`\n3B-02 · After bot 3-bet: toCall=${stateAfter3bet.toCall}`);
  expect(stateAfter3bet.toCall, '3-bet must require call').toBeGreaterThan(0);
  const botStartChips = BOT_CHIPS[0];

  // Player folds → hand ends immediately.
  const ts = Date.now();
  const foldBtn = page.locator('[data-testid="main-action-buttons"]').locator('button', { hasText: 'Fold' });
  await foldBtn.click();

  const snap   = await waitForHandResult(page, ts, 20_000);
  const actual = totalChips(snap);

  console.log(`  EXPECTED total: $${TOTAL.toLocaleString()}`);
  console.log(`  ACTUAL   total: $${actual.toLocaleString()}`);
  console.log(`  ${actual === TOTAL ? 'PASS ✓' : 'FAIL ✗'}`);

  expect(actual, `chips must be conserved (expected ${TOTAL}, got ${actual})`).toBe(TOTAL);
  expect(snap.bots[0].chips, 'bot gains chips when player folds').toBeGreaterThan(botStartChips);
});

// ── 3B-03: Player raises → bot 3-bets → player re-raises all-in ──────────────
//
// After the 3-bet hook is deleted, the player goes all-in. playerChips=0 after
// the raise, so auto-advance handles all remaining streets.

test('3B-03 · player raises → bot 3-bets → player goes all-in → chip conservation', async ({ page }) => {
  test.setTimeout(60_000);
  const PLAYER_CHIPS = 200_000;
  const BOT_CHIPS    = [500_000];
  const TOTAL        = PLAYER_CHIPS + BOT_CHIPS[0];

  await page.addInitScript(() => {
    delete window.__POKER_LAST_RESULT__;
    localStorage.removeItem('poker-trainer-botpractice-chips');
    localStorage.setItem('poker-trainer-tab', 'bots');
    window.__POKER_TEST_OVERRIDES__ = { bot3Bet: true, chips: [500_000], botActionDelay: 10, commitResultDelay: 0 };
  });
  await page.addInitScript((c) => {
    localStorage.setItem('poker-trainer-botpractice-chips', JSON.stringify({ player: c }));
  }, PLAYER_CHIPS);

  await page.goto('/');
  await goToBots(page);
  await startGame(page, { botCount: 1 });

  // Player raises → bot 3-bets → player confirmed to have action.
  await waitForMyTurn(page);
  await openRaiseAndPick(page, '3×');
  await waitForMyTurn(page);

  const state3bet = await page.evaluate(() => window.__POKER_STATE__);
  console.log(`\n3B-03 · After bot 3-bet: toCall=${state3bet.toCall}, streetRaiseCount=${state3bet.streetRaiseCount}`);
  expect(state3bet.toCall).toBeGreaterThan(0);

  // Delete 3-bet hook, set fold hook so bot folds the player's all-in quickly.
  await page.evaluate(() => {
    if (window.__POKER_TEST_OVERRIDES__) {
      delete window.__POKER_TEST_OVERRIDES__.bot3Bet;
      window.__POKER_TEST_OVERRIDES__.botFold = true;
    }
  });

  // Player goes all-in → bot folds → hand ends immediately.
  const ts = Date.now();
  await doAllIn(page);

  const snap   = await waitForHandResult(page, ts, 20_000);
  const actual = totalChips(snap);

  console.log(`  EXPECTED total: $${TOTAL.toLocaleString()}`);
  console.log(`  ACTUAL   total: $${actual.toLocaleString()}`);
  console.log(`  ${actual === TOTAL ? 'PASS ✓' : 'FAIL ✗'}`);

  expect(actual, `chips must be conserved (expected ${TOTAL}, got ${actual})`).toBe(TOTAL);
  // Player wins (bot folded to all-in).
  expect(snap.playerChips, 'player gains chips when bot folds').toBeGreaterThan(PLAYER_CHIPS);
});

// ── 3B-04: Raise cap enforced after STREET_RAISE_CAP aggressive actions ───────
//
// With the 3-bet hook active, every time the player raises the bot re-raises.
// After 4 total aggressive actions (player raise → bot 3-bet → player 4-bet →
// bot 5-bet [= cap]), the Raise button must be locked. The player then folds
// to end the hand quickly.

test('3B-04 · raise cap: Raise button locks after STREET_RAISE_CAP raises, then fold → conservation', async ({ page }) => {
  const PLAYER_CHIPS = 100_000;
  const BOT_CHIPS    = [1_000_000];
  const TOTAL        = PLAYER_CHIPS + BOT_CHIPS[0];

  await page.addInitScript(() => {
    delete window.__POKER_LAST_RESULT__;
    localStorage.removeItem('poker-trainer-botpractice-chips');
    localStorage.setItem('poker-trainer-tab', 'bots');
    window.__POKER_TEST_OVERRIDES__ = {
      botNeverBet: true, // NEVER_BET prevents bot from opening preflop, keeping tableBet=1000 (BB).
      bot3Bet: true,     // 3BET causes the bot to always re-raise when facing a player raise.
      chips: [1_000_000],
    };
  });
  await page.addInitScript((c) => {
    localStorage.setItem('poker-trainer-botpractice-chips', JSON.stringify({ player: c }));
  }, PLAYER_CHIPS);

  await page.goto('/');
  await goToBots(page);
  await startGame(page, { botCount: 1 });

  // Raise 1: player raises 2×. Bot 3-bets (raise 2). streetRaiseCount=2.
  await waitForMyTurn(page);
  await openRaiseAndPick(page, '2×');
  await waitForMyTurn(page);

  const s2 = await page.evaluate(() => window.__POKER_STATE__);
  console.log(`\n3B-04 · After bot 3-bet: streetRaiseCount=${s2.streetRaiseCount}, isRaiseLocked=${s2.isRaiseLocked}`);
  expect(s2.streetRaiseCount, 'should be 2 raises after player raise + bot 3-bet').toBeGreaterThanOrEqual(2);
  expect(s2.isRaiseLocked, 'raise should NOT be locked at count=2').toBe(false);

  // Raise 3: player raises 2×. Bot 4-bets (raise 4 = cap). streetRaiseCount=4.
  await openRaiseAndPick(page, '2×');
  await waitForMyTurn(page);

  const s3 = await page.evaluate(() => window.__POKER_STATE__);
  console.log(`  After player 4-bet + bot 4-bet: streetRaiseCount=${s3.streetRaiseCount}, isRaiseLocked=${s3.isRaiseLocked}`);

  const handEnded = !['preflop', 'flop', 'turn', 'river'].includes(s3.phase);
  if (handEnded) {
    // Edge case: all-in cascade ended the hand before cap was hit — still verify conservation.
    console.log('  Hand ended during raise sequence — checking conservation only.');
    const snap   = await page.evaluate(() => window.__POKER_LAST_RESULT__);
    const actual = totalChips(snap);
    console.log(`  EXPECTED total: $${TOTAL.toLocaleString()}, ACTUAL: $${actual.toLocaleString()}`);
    expect(actual, `chips conserved (expected ${TOTAL})`).toBe(TOTAL);
  } else {
    expect(s3.isRaiseLocked, 'Raise must be locked after STREET_RAISE_CAP reached').toBe(true);
    console.log('  Raise cap enforced ✓');

    // Player folds the 4-bet → hand ends immediately (no flop needed).
    const ts      = Date.now();
    const foldBtn = page.locator('[data-testid="main-action-buttons"]').locator('button', { hasText: 'Fold' });
    await foldBtn.click();

    const snap   = await waitForHandResult(page, ts, 20_000);
    const actual = totalChips(snap);
    console.log(`  EXPECTED total: $${TOTAL.toLocaleString()}`);
    console.log(`  ACTUAL   total: $${actual.toLocaleString()}`);
    console.log(`  ${actual === TOTAL ? 'PASS ✓' : 'FAIL ✗'}`);
    expect(actual, `chips conserved (expected ${TOTAL})`).toBe(TOTAL);
  }
});
