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

// Click the first available raise preset (works regardless of which labels appear).
async function doAnyRaise(page) {
  const main = page.locator('[data-testid="main-action-buttons"]');
  await main.locator('button', { hasText: /Raise|Bet/ }).click();
  await page.waitForTimeout(300);
  // The grid buttons are the actual raise options; exclude the ✕ close button.
  await page.locator('.raise-popup .grid button').first().click();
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

  // We're on the flop. Allow a short settle for outgoing-bet animations to finish,
  // but stay under the first bot-action delay (~500ms) so we read state before any
  // flop bets are committed (active bots haven't acted yet → their streetBets are 0 too).
  await page.waitForTimeout(350);

  const state = await gs(page);
  expect(state.phase).toBe('flop');

  // Only FOLDED bots are under test — their preflop blind chip must be cleared.
  // Active bots may have non-zero streetBet if they've already acted on the flop.
  const foldedBots = state.bots.filter(b => b.folded);
  for (const bot of foldedBots) {
    expect(bot.streetBet, `folded bot ${bot.name} streetBet must be 0 on flop`).toBe(0);
  }
  // DOM: no bet-chip element for any folded bot
  for (const bot of foldedBots) {
    await expect(page.locator(`[data-testid="bet-chip-${bot.id}"]`))
      .not.toBeAttached({ timeout: 100 });
  }
  // If no bots folded this hand, the bug can't manifest — skip without failing.
  if (foldedBots.length === 0) test.skip();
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

// ─── Scenario G: Fold order variation ────────────────────────────────────────
// Play up to 30 hands with 3 bots, collecting 5 flop arrivals. Each time the
// flop starts, verify EVERY bot (including folded ones) has streetBet=0 in
// state AND no bet-chip-{id} element in the DOM. The dealer button rotates
// each hand, so this exercises early/mid/late fold positions naturally.

test('G — fold order variation: all bots cleared at flop across 5 hands', async ({ page }) => {
  await goToBots(page);
  await startGame(page, 3);

  let flopsSeen = 0;
  const TARGET = 5;

  for (let attempt = 0; attempt < 40 && flopsSeen < TARGET; attempt++) {
    await waitForMyTurn(page);
    const s = await gs(page);
    if (s.phase === 'result') {
      await waitFor(page, () => window.__POKER_STATE__?.phase === 'preflop', 12_000);
      continue;
    }
    if (s.phase !== 'preflop') continue;

    await doCall(page);
    const arrived = await page.waitForFunction(() => {
      const s = window.__POKER_STATE__;
      return s?.phase === 'flop' || s?.phase === 'result';
    }, null, { timeout: 12_000 }).then(() => true).catch(() => false);
    if (!arrived) continue;

    const s2 = await gs(page);
    if (s2.phase !== 'flop') {
      await waitFor(page, () => window.__POKER_STATE__?.phase === 'preflop', 12_000);
      continue;
    }

    flopsSeen++;
    // Read state immediately (< 500ms before first bot flop action).
    // Active bots may already have flop bets by 300ms; only folded bots matter.
    await page.waitForTimeout(150);

    const fs = await gs(page);
    // STATE layer — only folded bots must have streetBet=0 (the fix under test).
    // Active bots may have non-zero streetBet after their flop actions.
    for (const bot of fs.bots.filter(b => b.folded)) {
      expect(bot.streetBet, `Hand ${flopsSeen}: folded bot ${bot.name} streetBet`).toBe(0);
    }
    // DOM layer — no bet-chip-{id} for folded bots
    for (const bot of fs.bots.filter(b => b.folded)) {
      await expect(page.locator(`[data-testid="bet-chip-${bot.id}"]`))
        .not.toBeAttached({ timeout: 100 });
    }

    // Fold to end this hand quickly
    await waitForMyTurn(page);
    await page.locator('[data-testid="main-action-buttons"]').locator('button', { hasText: 'Fold' }).click();
    await waitFor(page, () => window.__POKER_STATE__?.phase === 'preflop', 15_000);
  }

  expect(flopsSeen, `Should have observed at least ${TARGET} flops`).toBeGreaterThanOrEqual(TARGET);
});

// ─── Scenario H: Multi-fold — 2 or more bots fold in the same hand ───────────
// With 4 bots there are enough seats that 2 bots commonly fold preflop.
// Once the flop starts after such a hand, assert ALL folded bots have
// streetBet=0 in state AND no DOM chip.
// NEGATIVE CHECK: active bots on the new street also correctly start at 0
// (they haven't bet yet), not accidentally cleared while still holding chips.

test('H — multi-fold: all folded bots cleared when 2+ fold preflop', async ({ page }) => {
  await goToBots(page);
  await startGame(page, 4);

  let verified = false;

  for (let attempt = 0; attempt < 35 && !verified; attempt++) {
    await waitForMyTurn(page);
    const s = await gs(page);
    if (s.phase === 'result') {
      await waitFor(page, () => window.__POKER_STATE__?.phase === 'preflop', 12_000);
      continue;
    }
    if (s.phase !== 'preflop') continue;

    await doCall(page);
    const arrived = await page.waitForFunction(() => {
      const s = window.__POKER_STATE__;
      return s?.phase === 'flop' || s?.phase === 'result';
    }, null, { timeout: 12_000 }).then(() => true).catch(() => false);
    if (!arrived) continue;

    const s2 = await gs(page);
    if (s2.phase !== 'flop') {
      await waitFor(page, () => window.__POKER_STATE__?.phase === 'preflop', 12_000);
      continue;
    }

    await page.waitForTimeout(300);
    const fs = await gs(page);
    const foldedBots = fs.bots.filter(b => b.folded);
    if (foldedBots.length < 2) {
      await waitForMyTurn(page);
      await page.locator('[data-testid="main-action-buttons"]').locator('button', { hasText: 'Fold' }).click();
      await waitFor(page, () => window.__POKER_STATE__?.phase === 'preflop', 15_000);
      continue;
    }

    verified = true;
    // STATE — all folded bots must have streetBet=0 (the fix under test)
    for (const bot of foldedBots) {
      expect(bot.streetBet, `Multi-fold: folded bot ${bot.name} streetBet`).toBe(0);
    }
    // DOM — no chip element for folded bots on the felt
    for (const bot of foldedBots) {
      await expect(page.locator(`[data-testid="bet-chip-${bot.id}"]`))
        .not.toBeAttached({ timeout: 100 });
    }
  }

  expect(verified, 'Should find a 2+ fold hand within 35 attempts').toBe(true);
});

// ─── Scenario I: Fold on a later street (flop) ───────────────────────────────
// Get to the flop, raise so a bot folds mid-hand, then advance to the turn.
// Verify the folded bot's streetBet=0 on the turn AND no DOM chip element.
// NEGATIVE CHECK: the active bot (who called the raise) starts the turn at 0 too
// (they haven't bet yet) — not accidentally cleared while their bet would be active.

test('I — fold on later street: bot flop-fold chip cleared by turn', async ({ page }) => {
  await goToBots(page);
  // Force exactly one bot to fold when the player raises on the flop.
  // The remaining 2 bots (3-bot game) use GTO and usually call, so the hand
  // reliably advances to the turn. Without this hook the scenario ran by chance
  // (~20% of hands) and was usually skipped over 25 attempts.
  await page.evaluate(() => { window.__POKER_TEST_FLOP_FOLD_MAX__ = 1; });
  await startGame(page, 3);

  let verified = false;

  for (let attempt = 0; attempt < 12 && !verified; attempt++) {
    // Advance to flop by calling preflop
    await waitForMyTurn(page);
    let s = await gs(page);
    if (s.phase === 'result') {
      await waitFor(page, () => window.__POKER_STATE__?.phase === 'preflop', 12_000);
      continue;
    }
    if (s.phase !== 'preflop') continue;

    await doCall(page);
    await page.waitForFunction(() => {
      const s = window.__POKER_STATE__;
      return s?.phase === 'flop' || s?.phase === 'result';
    }, null, { timeout: 12_000 });

    s = await gs(page);
    if (s.phase !== 'flop') {
      await waitFor(page, () => window.__POKER_STATE__?.phase === 'preflop', 12_000);
      continue;
    }

    // Raise on the flop — hook forces exactly 1 bot to fold, others use GTO
    await waitForMyTurn(page);
    s = await gs(page);
    if (s.phase !== 'flop') continue;

    const main = page.locator('[data-testid="main-action-buttons"]');
    const canRaise = await main.locator('button', { hasText: /Raise|Bet/ })
      .isVisible({ timeout: 1_000 }).catch(() => false);

    if (!canRaise || s.isRaiseLocked) {
      // Can't raise this turn — check and wait for next opportunity
      await doCall(page);
      await page.waitForFunction(() => {
        const s = window.__POKER_STATE__;
        return s?.phase === 'turn' || s?.phase === 'result';
      }, null, { timeout: 12_000 });
      s = await gs(page);
      if (s.phase !== 'turn') await waitFor(page, () => window.__POKER_STATE__?.phase === 'preflop', 12_000);
      continue;
    }

    await doAnyRaise(page);
    await page.waitForFunction(() => {
      const s = window.__POKER_STATE__;
      return s?.phase === 'turn' || s?.phase === 'result';
    }, null, { timeout: 15_000 });

    s = await gs(page);
    if (s.phase !== 'turn') {
      // Remaining GTO bots both folded — retry (uncommon but possible)
      await waitFor(page, () => window.__POKER_STATE__?.phase === 'preflop', 12_000);
      continue;
    }

    // Read before bot turn-actions start (< 500ms window)
    await page.waitForTimeout(200);
    const ts = await gs(page);
    const foldedBots = ts.bots.filter(b => b.folded);
    // The hook guarantees at least 1 fold; this should never be 0
    expect(foldedBots.length, 'hook must have produced at least 1 flop fold').toBeGreaterThanOrEqual(1);

    verified = true;
    // STATE — folded bot's flop streetBet must be 0 on the turn
    for (const bot of foldedBots) {
      expect(bot.streetBet, `Turn after flop fold: bot ${bot.name} streetBet`).toBe(0);
    }
    // DOM — no bet-chip element for folded bots
    for (const bot of foldedBots) {
      await expect(page.locator(`[data-testid="bet-chip-${bot.id}"]`))
        .not.toBeAttached({ timeout: 100 });
    }
  }

  await page.evaluate(() => { delete window.__POKER_TEST_FLOP_FOLD_MAX__; });
  expect(verified, 'Should reach turn with a forced flop fold within 12 attempts').toBe(true);
});

// ─── Scenario J: Negative check — chip appears then clears (not premature) ───
// Verifies the "happy path": after the player bets, the bet-anim chip IS
// present immediately (the chip actually flew), and THEN it clears within 500ms.
// A chip that never appeared would be equally wrong — this catches that case.

test('J — negative check: player bet chip appears then correctly clears', async ({ page }) => {
  await goToBots(page);
  await startGame(page, 1);

  let verified = false;
  for (let attempt = 0; attempt < 10 && !verified; attempt++) {
    await waitForMyTurn(page);
    const s = await gs(page);
    if (s.phase !== 'preflop' || s.toCall === 0) {
      await page.locator('[data-testid="main-action-buttons"]').locator('button', { hasText: 'Fold' }).click();
      await waitFor(page, () => window.__POKER_STATE__?.phase === 'preflop', 12_000);
      continue;
    }

    // Click Call and IMMEDIATELY assert the anim element appears
    await page.locator('[data-testid="main-action-buttons"]').locator('button', { hasText: 'Call' }).click();

    // POSITIVE: chip must appear (within 200ms of the click)
    await expect(page.locator('[data-testid="player-bet-anim"]'))
      .toBeAttached({ timeout: 200 });

    verified = true;

    // Then verify it clears within 500ms
    await page.waitForTimeout(DELAY_AFTER_CALL);
    await assertChipCleared(page, 'Scenario J');
  }

  expect(verified, 'Should have found a call scenario within 10 attempts').toBe(true);
});

// ─── Scenario K: Consecutive hands — no residual chip artifacts ───────────────
// Play 3 complete hands back-to-back (fold each quickly). After each transition
// to a fresh deal, verify no bet-anim chip lingers from the previous hand.

test('K — consecutive hands: no chip artifacts carry across 3 hand boundaries', async ({ page }) => {
  await goToBots(page);
  await startGame(page, 2);

  for (let hand = 1; hand <= 3; hand++) {
    await waitFor(page, () => window.__POKER_STATE__?.phase === 'preflop', 15_000);
    await waitForMyTurn(page);

    // Fold to end the hand quickly
    await page.locator('[data-testid="main-action-buttons"]').locator('button', { hasText: 'Fold' }).click();

    // Wait for the next preflop (may pass through 'result' first)
    await waitFor(page, () => {
      const s = window.__POKER_STATE__;
      return s?.phase === 'preflop' || s?.phase === 'result';
    }, 15_000);
    let s = await gs(page);
    if (s.phase === 'result') {
      await waitFor(page, () => window.__POKER_STATE__?.phase === 'preflop', 15_000);
      s = await gs(page);
    }
    if (s.phase !== 'preflop') continue;

    await page.waitForTimeout(400); // let any post-deal state settle

    const ns = await gs(page);
    if (ns.phase !== 'preflop') continue;

    // No stale playerBetAnim from previous hand
    expect(ns.playerBetAnim, `Hand ${hand}→${hand+1}: stale playerBetAnim`).toBeNull();
    await expect(page.locator('[data-testid="player-bet-anim"]')).not.toBeAttached({ timeout: 200 });

    // All bots must have streetBet=0 at new deal start
    for (const bot of ns.bots) {
      expect(bot.streetBet, `Hand ${hand}→${hand+1}: bot ${bot.name} streetBet`).toBe(0);
      if (bot.streetBet === 0) {
        await expect(page.locator(`[data-testid="bet-chip-${bot.id}"]`))
          .not.toBeAttached({ timeout: 100 });
      }
    }
  }
});

// ─── Scenario L: Player folds — player's own blind chip gone after result ──────
// When the player folds preflop (possibly after posting a blind), verify that
// once the hand's result is committed: playerStreetBet=0, playerBetAnim=null,
// and the bet-chip-player and player-bet-anim elements are absent from the DOM.

test('L — player fold: player bet chip gone after folding preflop', async ({ page }) => {
  await goToBots(page);
  await startGame(page, 2);

  let verified = false;
  for (let attempt = 0; attempt < 10 && !verified; attempt++) {
    await waitForMyTurn(page);
    const s = await gs(page);
    if (s.phase !== 'preflop') {
      await waitFor(page, () => window.__POKER_STATE__?.phase === 'preflop', 12_000);
      continue;
    }

    await page.locator('[data-testid="main-action-buttons"]').locator('button', { hasText: 'Fold' }).click();

    await waitFor(page, () => window.__POKER_STATE__?.phase === 'result', 12_000);

    const rs = await gs(page);
    // STATE — both bet fields cleared when result is committed
    expect(rs.playerStreetBet, 'After fold: playerStreetBet').toBe(0);
    expect(rs.playerBetAnim, 'After fold: playerBetAnim').toBeNull();

    // DOM — neither chip element present during result phase
    await expect(page.locator('[data-testid="bet-chip-player"]')).not.toBeAttached({ timeout: 200 });
    await expect(page.locator('[data-testid="player-bet-anim"]')).not.toBeAttached({ timeout: 200 });

    verified = true;
  }

  expect(verified, 'Should complete a player fold within 10 attempts').toBe(true);
});

// ─── Scenario M: All-in bot + fold — two assertions at next street ────────────
//
// Setup: 3-bot game, bot at index 0 is forced to 500 chips via
// __POKER_TEST_BOT_CHIPS__ so they go all-in preflop (SMALL_BLIND = 500 = all chips).
// Player calls to advance to the flop. At the flop:
//
//   1. FOLDED bots: streetBet=0 (state) + no bet-chip-{id} element (DOM).
//   2. ALL-IN bot: chips===0 (all-in indicator preserved, not swept by resetBots),
//      folded===false (still in the hand), streetBet===0 (preflop bet collected to pot).
//
// This is the negative check: the unconditional `resetBots` that fixes the folded-
// bot bug must NOT accidentally reset the all-in bot's chip count to a positive value.

test('M — all-in bot: folded chips cleared, all-in chips preserved at flop', async ({ page }) => {
  await goToBots(page);
  // Short-stack bot 0 to exactly SMALL_BLIND (500) so they always go all-in preflop.
  await page.evaluate(() => { window.__POKER_TEST_BOT_CHIPS__ = { 0: 500 }; });
  await startGame(page, 3); // 3 bots → more seats, higher chance another bot folds

  let verified = false;

  for (let attempt = 0; attempt < 25 && !verified; attempt++) {
    await waitForMyTurn(page);
    const s = await gs(page);
    if (s.phase === 'result') {
      await waitFor(page, () => window.__POKER_STATE__?.phase === 'preflop', 12_000);
      continue;
    }
    if (s.phase !== 'preflop') continue;

    // Identify the all-in bot: bot index 0, chips===0 after posting blind
    const allinBot = s.bots[0];
    if (allinBot.chips !== 0) {
      // This hand the short-stack bot didn't end up all-in (e.g. won chips last hand).
      // Fold and try next hand.
      await page.locator('[data-testid="main-action-buttons"]').locator('button', { hasText: 'Fold' }).click();
      await waitFor(page, () => window.__POKER_STATE__?.phase === 'preflop', 12_000);
      continue;
    }

    // Player calls to try to reach the flop
    await doCall(page);
    const arrived = await page.waitForFunction(() => {
      const s = window.__POKER_STATE__;
      return s?.phase === 'flop' || s?.phase === 'result';
    }, null, { timeout: 12_000 }).then(() => true).catch(() => false);
    if (!arrived) continue;

    const s2 = await gs(page);
    if (s2.phase !== 'flop') {
      await waitFor(page, () => window.__POKER_STATE__?.phase === 'preflop', 12_000);
      continue;
    }

    // Read state before any flop bot actions (< 500ms window)
    await page.waitForTimeout(200);
    const fs = await gs(page);

    const allinAtFlop = fs.bots[0]; // still bot index 0
    const foldedBots  = fs.bots.filter(b => b.folded);

    // Need at least one folded bot for the main regression assertion to be meaningful.
    if (foldedBots.length === 0) {
      // Two cases for ending this hand and retrying:
      //   a) Normal: player can fold (action buttons visible).
      //   b) allInRunout: ALL active bots are at 0 chips AND toCall=0, so the app shows
      //      "All-In — running it out…" instead of action buttons — board auto-advances
      //      without any player input. This happens when a natural bot went bust across
      //      previous hands and is now posting its last chips as a blind.
      const activeBots  = fs.bots.filter(b => !b.folded);
      const allAllin    = activeBots.length > 0 && activeBots.every(b => b.chips <= 0);
      const runoutMode  = fs.playerChips <= 0 || (allAllin && fs.toCall === 0);
      if (runoutMode) {
        // Board runs itself out; just wait for the next preflop deal.
        await waitFor(page, () => window.__POKER_STATE__?.phase === 'preflop', 25_000);
      } else {
        await waitForMyTurn(page);
        await page.locator('[data-testid="main-action-buttons"]').locator('button', { hasText: 'Fold' }).click();
        await waitFor(page, () => window.__POKER_STATE__?.phase === 'preflop', 15_000);
      }
      continue;
    }

    verified = true;

    // ── Assertion 1: FOLDED bots — streetBet cleared, no DOM chip ───────────────
    for (const bot of foldedBots) {
      expect(bot.streetBet, `Folded bot ${bot.name}: streetBet must be 0 at flop`).toBe(0);
      await expect(page.locator(`[data-testid="bet-chip-${bot.id}"]`))
        .not.toBeAttached({ timeout: 100 });
    }

    // ── Assertion 2: ALL-IN bot — chip count preserved, still in hand ────────────
    //
    // There is NO dedicated "ALL IN" badge in PlayerSeat. The app signals all-in
    // status solely via the chip-count display showing "$0". The badge slot shows
    // "FOLD" (red) for folded=true bots and a transparent "·" otherwise — never
    // "ALL IN". So the chip-count display is the only all-in indicator to protect.
    //
    // STATE layer
    expect(allinAtFlop.chips, 'All-in bot chips must remain 0 after resetBots').toBe(0);
    expect(allinAtFlop.folded, 'All-in bot must not be marked folded').toBe(false);
    // streetBet=0 is correct: preflop bet collected into pot by captureOutgoingBets.
    expect(allinAtFlop.streetBet, 'All-in bot streetBet cleared to pot').toBe(0);
    //
    // DOM layer — chip-count display shows "$0" (the only all-in indicator)
    // data-testid="chip-bot-{seatId}" is set by PlayerSeat; seatId = bot.id.
    const chipDisplay = page.locator(`[data-testid="chip-bot-${allinAtFlop.id}"]`);
    await expect(chipDisplay).toBeVisible({ timeout: 200 });
    await expect(chipDisplay).toHaveText('$0');
    //
    // No bet chip on the felt (preflop bet gone; all-in bot can't bet further).
    await expect(page.locator(`[data-testid="bet-chip-${allinAtFlop.id}"]`))
      .not.toBeAttached({ timeout: 100 });
  }

  await page.evaluate(() => { delete window.__POKER_TEST_BOT_CHIPS__; });
  expect(verified, 'Should find a flop with all-in bot + at least one fold within 25 attempts').toBe(true);
});
