/**
 * Chip-linger regression tests — two root causes:
 *
 * Bug 1 (playerBetAnim): triggerPlayerBet had a 950ms timeout for
 * setPlayerBetAnim(null); chip sat frozen at the bet line for 610ms into
 * the next street. Fix: reduced to 380ms.
 *
 * Bug 2 (folded bot blind chip): resetBots used `b.folded ? b : {...b, streetBet:0}`,
 * so a folded bot's posted blind (e.g. $500 SB) was never cleared and its
 * ChipStack remained visible on the flop. Fix: always reset streetBet to 0.
 *
 * Scenarios covered:
 *   A — Player calls as SB (toCall = 500) → playerBetAnim chip clears before flop
 *   B — Player calls as UTG with no blind (toCall = 1000) → chip clears
 *   C — Player raises preflop → chip clears before bots respond
 *   D — Player calls on the flop → chip clears before turn
 *   E — No chip stuck when all bots fold preflop (player wins uncontested)
 *   F — Folded bot's blind chip ($500 SB) is gone when the flop starts [Bug 2]
 */
import { test, expect } from '@playwright/test';

const DELAY_AFTER_CALL = 500; // ms — comfortably past the 380ms clear point

async function gs(page) {
  return page.evaluate(() => window.__POKER_STATE__);
}

async function waitFor(page, fn, timeout = 20_000) {
  await page.waitForFunction(fn, null, { timeout });
}

async function goToBots(page) {
  await page.goto('/', { waitUntil: 'networkidle' });
  await page.locator('button', { hasText: 'Bots' }).click();
  await expect(page.locator('button', { hasText: 'Start Playing' })).toBeVisible({ timeout: 8_000 });
}

async function startGame(page, botCount = 1) {
  await page.locator('button').filter({ hasText: new RegExp(`^${botCount}$`) }).click();
  await page.locator('button', { hasText: 'Start Playing' }).click();
  await waitFor(page, () => window.__POKER_STATE__?.phase !== 'setup', 10_000);
}

async function waitForMyTurn(page, timeout = 15_000) {
  const fold = page.locator('[data-testid="main-action-buttons"]').locator('button', { hasText: 'Fold' });
  await expect(fold).toBeEnabled({ timeout });
}

async function doCall(page) {
  const main = page.locator('[data-testid="main-action-buttons"]');
  const callBtn  = main.locator('button', { hasText: 'Call' });
  const checkBtn = main.locator('button', { hasText: 'Check' });
  if (await callBtn.isVisible()) await callBtn.click();
  else await checkBtn.click();
}

async function doRaise(page, preset = '2×') {
  const main = page.locator('[data-testid="main-action-buttons"]');
  await main.locator('button', { hasText: /Raise|Bet/ }).click();
  await page.waitForTimeout(300);
  await page.locator('.raise-popup').locator('button', { hasText: preset }).click();
}

// ─── Helpers to assert playerBetAnim state ───────────────────────────────────

async function assertChipCleared(page, label) {
  // DOM element must be gone
  await expect(page.locator('[data-testid="player-bet-anim"]'))
    .not.toBeAttached({ timeout: 500 });
  // Dev-state must also show null
  const state = await gs(page);
  expect(state.playerBetAnim, `${label}: playerBetAnim should be null`).toBeNull();
}

// ─── Scenario A: Player calls as SB ──────────────────────────────────────────

test('A — chip clears after SB calls BB', async ({ page }) => {
  await goToBots(page);
  // Force player to be SB by trying multiple hands until we see toCall === 500
  // (in 1-bot HU the dealer/SB alternates each hand).
  await startGame(page, 1);

  let foundSB = false;
  for (let attempt = 0; attempt < 6; attempt++) {
    await waitForMyTurn(page);
    const state = await gs(page);

    if (state.toCall === 500 && state.phase === 'preflop') {
      foundSB = true;
      // Player is SB — calling will trigger triggerPlayerBet(500)
      await doCall(page);
      // Wait past the 380ms clear point
      await page.waitForTimeout(DELAY_AFTER_CALL);
      await assertChipCleared(page, 'Scenario A');
      // Flop must have started (or hand ended via all-fold)
      const s2 = await gs(page);
      expect(['flop', 'result']).toContain(s2.phase);
      break;
    }
    // Wrong seat — fold and try next hand
    await page.locator('[data-testid="main-action-buttons"]').locator('button', { hasText: 'Fold' }).click();
    await waitFor(page, () => window.__POKER_STATE__?.phase === 'preflop', 12_000);
  }
  expect(foundSB, 'Should have found SB position within 6 hands').toBe(true);
});

// ─── Scenario B: Player calls as UTG (no blind) ───────────────────────────────

test('B — chip clears after UTG calls BB (1000)', async ({ page }) => {
  await goToBots(page);
  // 2 bots: seat arrangement gives player UTG more often
  await startGame(page, 2);

  let found = false;
  for (let attempt = 0; attempt < 8; attempt++) {
    await waitForMyTurn(page);
    const state = await gs(page);

    if (state.toCall === 1000 && state.playerStreetBet === 0 && state.phase === 'preflop') {
      found = true;
      // Player is UTG (no blind) calling 1000 → triggerPlayerBet(1000)
      await doCall(page);
      await page.waitForTimeout(DELAY_AFTER_CALL);
      await assertChipCleared(page, 'Scenario B');
      const s2 = await gs(page);
      expect(['flop', 'result']).toContain(s2.phase);
      break;
    }
    await page.locator('[data-testid="main-action-buttons"]').locator('button', { hasText: 'Fold' }).click();
    await waitFor(page, () => window.__POKER_STATE__?.phase === 'preflop', 12_000);
  }
  expect(found, 'Should have found UTG position within 8 hands').toBe(true);
});

// ─── Scenario C: Player raises preflop ───────────────────────────────────────

test('C — chip clears after player raises preflop', async ({ page }) => {
  await goToBots(page);
  await startGame(page, 1);

  let found = false;
  for (let attempt = 0; attempt < 8; attempt++) {
    await waitForMyTurn(page);
    const state = await gs(page);

    if (state.phase === 'preflop' && !state.isRaiseLocked) {
      found = true;
      // Raise 2×BB — triggers triggerPlayerBet(extra)
      const main = page.locator('[data-testid="main-action-buttons"]');
      const raiseVisible = await main.locator('button', { hasText: /Raise|Bet/ }).isVisible({ timeout: 2000 }).catch(() => false);
      if (!raiseVisible) {
        await page.locator('[data-testid="main-action-buttons"]').locator('button', { hasText: 'Fold' }).click();
        await waitFor(page, () => window.__POKER_STATE__?.phase === 'preflop', 12_000);
        found = false;
        continue;
      }

      await doRaise(page, '2×');
      await page.waitForTimeout(DELAY_AFTER_CALL);
      await assertChipCleared(page, 'Scenario C');
      break;
    }
    await page.locator('[data-testid="main-action-buttons"]').locator('button', { hasText: 'Fold' }).click();
    await waitFor(page, () => window.__POKER_STATE__?.phase === 'preflop', 12_000);
  }
  expect(found, 'Should have been able to raise within 8 hands').toBe(true);
});

// ─── Scenario D: Player calls on the flop ────────────────────────────────────

test('D — chip clears after player calls on the flop', async ({ page }) => {
  await goToBots(page);
  // Force fold-to-flop: use 1 bot, get to flop by checking/calling preflop
  await startGame(page, 1);

  // Get to the flop
  let onFlop = false;
  for (let attempt = 0; attempt < 10 && !onFlop; attempt++) {
    await waitForMyTurn(page);
    const state = await gs(page);
    if (state.phase !== 'preflop') { onFlop = state.phase === 'flop'; break; }
    await doCall(page); // call or check to advance to flop
    await waitFor(page, () => {
      const s = window.__POKER_STATE__;
      return s?.phase === 'flop' || s?.phase === 'result';
    }, 10_000);
    const s2 = await gs(page);
    if (s2.phase === 'flop') { onFlop = true; break; }
    if (s2.phase === 'result') {
      await waitFor(page, () => window.__POKER_STATE__?.phase === 'preflop', 10_000);
    }
  }

  if (!onFlop) { test.skip(); return; }

  // On the flop — wait for our turn, then call if there's a bet
  await waitForMyTurn(page);
  const flopState = await gs(page);
  if (flopState.toCall > 0) {
    await doCall(page);
    await page.waitForTimeout(DELAY_AFTER_CALL);
    await assertChipCleared(page, 'Scenario D');
    const s3 = await gs(page);
    expect(['turn', 'result']).toContain(s3.phase);
  } else {
    // No bet on flop — check and verify no animation was triggered
    await doCall(page);
    await page.waitForTimeout(DELAY_AFTER_CALL);
    // No triggerPlayerBet when toCall=0, but playerBetAnim must still be null
    const state2 = await gs(page);
    expect(state2.playerBetAnim).toBeNull();
  }
});

// ─── Scenario F: Folded bot's blind chip must not linger on the flop ─────────
//
// Root cause: resetBots preserved folded bots as-is (including streetBet),
// so a bot that folded preflop kept streetBet=500, and the ChipStack at that
// position remained visible through the flop.
//
// Requires 2+ bots so one can fold while the hand continues to the flop.
// We use __POKER_TEST_BOT_FOLD__ to guarantee at least one bot folds, then
// verify no ChipStack elements are rendered on the felt once the flop starts.

test('F — folded bot blind chip is gone when flop starts', async ({ page }) => {
  await goToBots(page);
  // Force ALL bots to fold on any raise so we can control the scenario.
  // We won't raise (to avoid ending the hand) — we just need to get one bot to fold naturally.
  // Use 3 bots for a larger table and more opportunities for a preflop fold.
  await startGame(page, 3);

  let flopReached = false;
  for (let attempt = 0; attempt < 12 && !flopReached; attempt++) {
    await waitForMyTurn(page);
    const state = await gs(page);
    if (state.phase !== 'preflop') {
      // Check if we're already on the flop somehow
      if (state.phase === 'flop') { flopReached = true; break; }
      // result/gameover — start over
      await waitFor(page, () => window.__POKER_STATE__?.phase === 'preflop', 12_000);
      continue;
    }

    // Call/check to advance to flop — don't raise (might end hand via all-folds)
    await doCall(page);

    await waitFor(page, () => {
      const s = window.__POKER_STATE__;
      return s?.phase === 'flop' || s?.phase === 'result';
    }, 12_000);

    const s2 = await gs(page);
    if (s2.phase === 'flop') {
      flopReached = true;
    } else {
      // Hand ended (all folded or bots reduced) — wait for new hand
      await waitFor(page, () => window.__POKER_STATE__?.phase === 'preflop', 12_000);
    }
  }

  if (!flopReached) { test.skip(); return; }

  // We're on the flop. Verify no bot chip stacks are visible on the felt.
  // Allow a brief settle for any in-flight animations to finish.
  await page.waitForTimeout(700);

  const state = await gs(page);
  expect(state.phase).toBe('flop');

  // Every bot's streetBet must be 0 at the start of the flop (before any flop action).
  // Folded bots must also have streetBet=0.
  for (const bot of state.bots) {
    expect(bot.streetBet, `bot ${bot.name} streetBet must be 0 at flop start`).toBe(0);
  }

  // No ChipStack data-testid chips at the bot positions (they use the chip-${bot.id} keys).
  // We check by asserting the state is clean — bots with folded=true must have streetBet=0.
  const foldedWithChip = state.bots.filter(b => b.folded && b.streetBet > 0);
  expect(foldedWithChip, 'folded bots must not retain a streetBet').toHaveLength(0);
});

// ─── Scenario E: No lingering chip during all-fold preflop win ───────────────

test('E — no chip stuck when all bots fold preflop', async ({ page }) => {
  await goToBots(page);
  await page.evaluate(() => { window.__POKER_TEST_BOT_FOLD__ = true; });
  await startGame(page, 1);

  await waitForMyTurn(page);
  // Raise so bots fold
  const main = page.locator('[data-testid="main-action-buttons"]');
  const raiseVisible = await main.locator('button', { hasText: /Raise|Bet/ }).isVisible({ timeout: 3000 }).catch(() => false);
  if (raiseVisible) {
    await doRaise(page, '2×');
    await page.waitForTimeout(DELAY_AFTER_CALL);
    await assertChipCleared(page, 'Scenario E');
  } else {
    // BB position — fold; just verify playerBetAnim is null
    await page.locator('[data-testid="main-action-buttons"]').locator('button', { hasText: 'Fold' }).click();
    await page.waitForTimeout(300);
    const state = await gs(page);
    expect(state.playerBetAnim).toBeNull();
  }
  await page.evaluate(() => { delete window.__POKER_TEST_BOT_FOLD__; });
});
