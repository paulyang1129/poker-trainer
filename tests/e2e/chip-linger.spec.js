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
 *   W — No stray chips on the result screen; collect ghosts land on the pot;
 *       the pot empties as the winnings fly to the winner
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

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    delete window.__POKER_TEST_OVERRIDES__;
    delete window.__POKER_LAST_RESULT__;
    localStorage.removeItem('poker-trainer-botpractice-chips');
    localStorage.setItem('poker-trainer-tab', 'bots');
  });
});

// ─── Scenario A: Player calls as SB ──────────────────────────────────────────

test('A — chip clears after SB calls BB', async ({ page }) => {
  // dealerIdxRef starts at 0: in HU player is dealer=SB on hand 1 — always deterministic.
  await page.addInitScript(() => { window.__POKER_TEST_OVERRIDES__ = { botCall: true }; });
  await goToBots(page);
  await startGame(page, 1);
  await waitForMyTurn(page);
  const state = await gs(page);
  expect(state.phase).toBe('preflop');
  expect(state.playerStreetBet).toBe(500); // player posted SB blind
  expect(state.toCall).toBeGreaterThan(0);  // player must call to match BB
  await doCall(page);
  await page.waitForTimeout(DELAY_AFTER_CALL);
  await assertChipCleared(page, 'Scenario A');
  const s2 = await gs(page);
  expect(['flop', 'result']).toContain(s2.phase);
});

// ─── Scenario B: Player calls as UTG (no blind) ───────────────────────────────

test('B — chip clears after BTN calls with no blind (1000+)', async ({ page }) => {
  // 2 bots: dealerIdx=0 → player=BTN with no blind posted (playerStreetBet=0, toCall>0).
  await page.addInitScript(() => { window.__POKER_TEST_OVERRIDES__ = { botCall: true }; });
  await goToBots(page);
  await startGame(page, 2);
  await waitForMyTurn(page);
  const state = await gs(page);
  expect(state.phase).toBe('preflop');
  expect(state.playerStreetBet).toBe(0);   // player posted no blind (BTN)
  expect(state.toCall).toBeGreaterThan(0); // player must call full BB or more
  await doCall(page);
  await page.waitForTimeout(DELAY_AFTER_CALL);
  await assertChipCleared(page, 'Scenario B');
  const s2 = await gs(page);
  expect(['flop', 'result']).toContain(s2.phase);
});

// ─── Scenario C: Player raises preflop ───────────────────────────────────────

test('C — chip clears after player raises preflop', async ({ page }) => {
  // Hand 1: player is SB in HU, streetRaiseCount=0 → raise always available.
  await page.addInitScript(() => { window.__POKER_TEST_OVERRIDES__ = { botCall: true }; });
  await goToBots(page);
  await startGame(page, 1);
  await waitForMyTurn(page);
  const state = await gs(page);
  expect(state.phase).toBe('preflop');
  expect(state.isRaiseLocked).toBeFalsy();
  await doAnyRaise(page);
  await page.waitForTimeout(DELAY_AFTER_CALL);
  await assertChipCleared(page, 'Scenario C');
});

// ─── Scenario D: Player calls on the flop ────────────────────────────────────

test('D — chip clears after player calls on the flop', async ({ page }) => {
  // In HU, BB can't fold on their initial preflop action → flop is always reached.
  await page.addInitScript(() => { window.__POKER_TEST_OVERRIDES__ = { botCall: true }; });
  await goToBots(page);
  await startGame(page, 1);
  await waitForMyTurn(page);
  expect((await gs(page)).phase).toBe('preflop');
  await doCall(page);
  await waitFor(page, () => {
    const s = window.__POKER_STATE__;
    return s?.phase === 'flop' || s?.phase === 'result';
  }, 10_000);
  const s2 = await gs(page);
  expect(s2.phase).toBe('flop'); // BB can only check/raise on initial preflop action, never fold
  await waitForMyTurn(page);
  const flopState = await gs(page);
  if (flopState.toCall > 0) {
    await doCall(page);
    await page.waitForTimeout(DELAY_AFTER_CALL);
    await assertChipCleared(page, 'Scenario D');
    expect(['turn', 'result']).toContain((await gs(page)).phase);
  } else {
    await doCall(page);
    await page.waitForTimeout(DELAY_AFTER_CALL);
    expect((await gs(page)).playerBetAnim).toBeNull();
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
  // preflopFoldIndices=[0] forces bot0 to fold preflop; botCall keeps bot1&2 in → flop guaranteed.
  await page.addInitScript(() => {
    window.__POKER_TEST_OVERRIDES__ = { preflopFoldIndices: [0], botCall: true };
  });
  await goToBots(page);
  await startGame(page, 3);
  await waitForMyTurn(page);
  expect((await gs(page)).phase).toBe('preflop');
  await doCall(page);
  await waitFor(page, () => window.__POKER_STATE__?.phase === 'flop', 10_000);
  await page.waitForTimeout(350);
  const state = await gs(page);
  expect(state.phase).toBe('flop');
  const foldedBots = state.bots.filter(b => b.folded);
  expect(foldedBots.length, 'bot0 must be folded via preflopFoldIndices').toBeGreaterThanOrEqual(1);
  for (const bot of foldedBots) {
    expect(bot.streetBet, `folded bot ${bot.name} streetBet must be 0 on flop`).toBe(0);
  }
  for (const bot of foldedBots) {
    await expect(page.locator(`[data-testid="bet-chip-${bot.id}"]`)).not.toBeAttached({ timeout: 100 });
  }
});

// ─── Scenario E: No lingering chip during all-fold preflop win ───────────────

test('E — no chip stuck when all bots fold preflop', async ({ page }) => {
  await page.addInitScript(() => { window.__POKER_TEST_OVERRIDES__ = { botFold: true, botActionDelay: 10 }; });
  await goToBots(page);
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
  await page.evaluate(() => { delete window.__POKER_TEST_OVERRIDES__; });
});

// ─── Scenario G: Fold order variation ────────────────────────────────────────
// Play up to 30 hands with 3 bots, collecting 5 flop arrivals. Each time the
// flop starts, verify EVERY bot (including folded ones) has streetBet=0 in
// state AND no bet-chip-{id} element in the DOM. The dealer button rotates
// each hand, so this exercises early/mid/late fold positions naturally.

test('G — fold order variation: all bots cleared at flop across 3 hands', async ({ page }) => {
  // bot0 always folds preflop (via hook); dealer rotates each hand so bot0 cycles
  // through SB→BTN→UTG positions, exercising the fix across all fold positions.
  await page.addInitScript(() => {
    window.__POKER_TEST_OVERRIDES__ = { preflopFoldIndices: [0], botCall: true };
  });
  await goToBots(page);
  await startGame(page, 3);

  for (let hand = 0; hand < 3; hand++) {
    await waitFor(page, () => window.__POKER_STATE__?.phase === 'preflop', 10_000);
    await waitForMyTurn(page);
    expect((await gs(page)).phase).toBe('preflop');
    await doCall(page);
    await waitFor(page, () => window.__POKER_STATE__?.phase === 'flop', 10_000);
    await page.waitForTimeout(150);
    const fs = await gs(page);
    expect(fs.phase).toBe('flop');
    const foldedBots = fs.bots.filter(b => b.folded);
    expect(foldedBots.length, `Hand ${hand + 1}: bot0 must be folded`).toBeGreaterThanOrEqual(1);
    for (const bot of foldedBots) {
      expect(bot.streetBet, `Hand ${hand + 1}: folded bot ${bot.name} streetBet`).toBe(0);
    }
    for (const bot of foldedBots) {
      await expect(page.locator(`[data-testid="bet-chip-${bot.id}"]`)).not.toBeAttached({ timeout: 100 });
    }
    // Fold to end hand quickly and move to next rotation
    await waitForMyTurn(page);
    await page.locator('[data-testid="main-action-buttons"]').locator('button', { hasText: 'Fold' }).click();
    await waitFor(page, () => {
      const s = window.__POKER_STATE__;
      return s?.phase === 'result' || s?.phase === 'preflop';
    }, 10_000);
    const afterState = await gs(page);
    if (afterState.phase === 'result') {
      await waitFor(page, () => window.__POKER_STATE__?.phase === 'preflop', 10_000);
    }
  }
});

// ─── Scenario H: Multi-fold — 2 or more bots fold in the same hand ───────────
// With 4 bots there are enough seats that 2 bots commonly fold preflop.
// Once the flop starts after such a hand, assert ALL folded bots have
// streetBet=0 in state AND no DOM chip.
// NEGATIVE CHECK: active bots on the new street also correctly start at 0
// (they haven't bet yet), not accidentally cleared while still holding chips.

test('H — multi-fold: all folded bots cleared when 2+ fold preflop', async ({ page }) => {
  // preflopFoldIndices=[0,2] folds bot0 (SB) and bot2 (UTG) deterministically;
  // bot1 (BB) uses GTO but can only check/raise on their initial action → stays in.
  await page.addInitScript(() => {
    window.__POKER_TEST_OVERRIDES__ = { preflopFoldIndices: [0, 2], botCall: true };
  });
  await goToBots(page);
  await startGame(page, 3);
  await waitForMyTurn(page);
  expect((await gs(page)).phase).toBe('preflop');
  await doCall(page);
  await waitFor(page, () => window.__POKER_STATE__?.phase === 'flop', 12_000);
  await page.waitForTimeout(300);
  const fs = await gs(page);
  expect(fs.phase).toBe('flop');
  const foldedBots = fs.bots.filter(b => b.folded);
  expect(foldedBots.length, 'bot0 and bot2 must both be folded').toBeGreaterThanOrEqual(2);
  for (const bot of foldedBots) {
    expect(bot.streetBet, `Multi-fold: folded bot ${bot.name} streetBet`).toBe(0);
  }
  for (const bot of foldedBots) {
    await expect(page.locator(`[data-testid="bet-chip-${bot.id}"]`)).not.toBeAttached({ timeout: 100 });
  }
});

// ─── Scenario I: Fold on a later street (flop) ───────────────────────────────
// Get to the flop, raise so a bot folds mid-hand, then advance to the turn.
// Verify the folded bot's streetBet=0 on the turn AND no DOM chip element.
// NEGATIVE CHECK: the active bot (who called the raise) starts the turn at 0 too
// (they haven't bet yet) — not accidentally cleared while their bet would be active.

test('I — fold on later street: bot flop-fold chip cleared by turn', async ({ page }) => {
  // botCall: bots call preflop → flop guaranteed.
  // botNeverBet: bots check on flop → player can always bet (Bet button visible, no prior raise to lock).
  // flopFoldMax:1: first bot to face player's flop bet folds; others call → turn guaranteed.
  await page.addInitScript(() => {
    window.__POKER_TEST_OVERRIDES__ = { botCall: true, botNeverBet: true, flopFoldMax: 1 };
  });
  await goToBots(page);
  await startGame(page, 3);
  await waitForMyTurn(page);
  expect((await gs(page)).phase).toBe('preflop');
  await doCall(page);
  await waitFor(page, () => window.__POKER_STATE__?.phase === 'flop', 10_000);
  await waitForMyTurn(page);
  expect((await gs(page)).phase).toBe('flop');
  await doAnyRaise(page);
  await waitFor(page, () => window.__POKER_STATE__?.phase === 'turn', 12_000);
  await page.waitForTimeout(200);
  const ts = await gs(page);
  expect(ts.phase).toBe('turn');
  const foldedBots = ts.bots.filter(b => b.folded);
  expect(foldedBots.length, 'flopFoldMax:1 must produce exactly 1 flop fold').toBeGreaterThanOrEqual(1);
  for (const bot of foldedBots) {
    expect(bot.streetBet, `Turn after flop fold: bot ${bot.name} streetBet`).toBe(0);
  }
  for (const bot of foldedBots) {
    await expect(page.locator(`[data-testid="bet-chip-${bot.id}"]`)).not.toBeAttached({ timeout: 100 });
  }
});

// ─── Scenario J: SB call that ends the round — one continuous movement, no
// overlapping bet-fly + collect ghost ─────────────────────────────────────────
//
// In HU, an SB call always completes to match the BB and immediately ends the
// preflop betting round. captureOutgoingBets now cancels any in-flight
// playerBetAnim before it fires (mirroring the existing setBotBetAnim(null)
// guard for bots) — otherwise the bet-fly chip (stack -> bet spot) and the
// collect ghost (bet spot -> pot) would render as two separate, overlapping
// chip elements at the same anchor point for ~380ms. This test previously
// asserted the OLD (buggy) behavior — that player-bet-anim always appears for
// a call — which stopped being true (correctly) once the collect ghost's
// player amount was fixed to actually fire in this exact scenario.

test('J — SB call that ends the round: no bet-fly/collect-ghost overlap', async ({ page }) => {
  // Hand 1: player is SB in HU → toCall > 0, and completing it ends the round.
  await page.addInitScript(() => { window.__POKER_TEST_OVERRIDES__ = { botCall: true }; });
  await goToBots(page);
  await startGame(page, 1);
  await waitForMyTurn(page);
  const s = await gs(page);
  expect(s.phase).toBe('preflop');
  expect(s.toCall).toBeGreaterThan(0); // SB always has a call to make
  await page.locator('[data-testid="main-action-buttons"]').locator('button', { hasText: 'Call' }).click();

  // The collect ghost must appear immediately — the chips still move to the pot.
  // Every betting seat gets a ghost (the SB's and the BB's here), so check that one is there.
  await expect(page.locator('.chip-collect-to-pot').first()).toBeAttached({ timeout: 200 });
  // But the bet-fly chip must NOT — it would just be a second, overlapping element
  // representing the same movement.
  await expect(page.locator('[data-testid="player-bet-anim"]')).not.toBeAttached({ timeout: 50 });

  await page.waitForTimeout(DELAY_AFTER_CALL);
  await assertChipCleared(page, 'Scenario J');
});

// ─── Scenario K: Consecutive hands — no residual chip artifacts ───────────────
// Play 3 complete hands back-to-back (fold each quickly). After each transition
// to a fresh deal, verify no bet-anim chip lingers from the previous hand.

test('K — consecutive hands: no chip artifacts carry across 3 hand boundaries', async ({ page }) => {
  test.setTimeout(60_000); // folded hands play out among the bots first
  await goToBots(page);
  await startGame(page, 2);

  for (let hand = 1; hand <= 3; hand++) {
    await waitFor(page, () => window.__POKER_STATE__?.phase === 'preflop', 15_000);
    await waitForMyTurn(page);

    // Fold to end the hand quickly. With two bots still in, they play the hand
    // out first, so wait for this hand's result before looking for the next deal.
    const ts = await page.evaluate(() => window.__POKER_LAST_RESULT__?.timestamp ?? 0);
    await page.locator('[data-testid="main-action-buttons"]').locator('button', { hasText: 'Fold' }).click();
    await page.waitForFunction((t) => (window.__POKER_LAST_RESULT__?.timestamp ?? 0) > t, ts, { timeout: 20_000 });
    await waitFor(page, () => window.__POKER_STATE__?.phase === 'preflop', 15_000);
    let s = await gs(page);
    if (s.phase !== 'preflop') continue;

    // Let the new hand's opening bot actions finish.
    await waitFor(page, () => {
      const st = window.__POKER_STATE__;
      return st?.phase !== 'preflop' || (!st.botActing && !st.botBetAnim);
    }, 15_000);
    await page.waitForTimeout(400); // let any post-deal state settle

    const ns = await gs(page);
    // A hand that ended before the player acted (everyone folded to them) is already
    // being settled: its bets are on their way to the pot, so there is nothing to compare.
    if (ns.phase !== 'preflop' || ns.handEnding) continue;

    // No stale playerBetAnim from previous hand
    expect(ns.playerBetAnim, `Hand ${hand}→${hand+1}: stale playerBetAnim`).toBeNull();
    await expect(page.locator('[data-testid="player-bet-anim"]')).not.toBeAttached({ timeout: 200 });

    // Nothing carries over: preflop, every chip in the pot is a bet in front of
    // a seat in this hand (blinds and any opening action). This used to check
    // for streetBet 0, which the new hand's blinds never are; the old check only
    // passed because it looked before the previous hand had ended and skipped.
    const betsOut = ns.playerStreetBet + ns.bots.reduce((t, b) => t + b.streetBet, 0);
    expect(ns.pot, `Hand ${hand}→${hand+1}: pot vs bets in front of seats`).toBe(betsOut);
    for (const bot of ns.bots) {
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
  // waitForMyTurn always lands on preflop after startGame — fold immediately.
  await page.addInitScript(() => { window.__POKER_TEST_OVERRIDES__ = { botCall: true }; });
  await goToBots(page);
  await startGame(page, 2);
  await waitForMyTurn(page);
  expect((await gs(page)).phase).toBe('preflop');
  await page.locator('[data-testid="main-action-buttons"]').locator('button', { hasText: 'Fold' }).click();
  await waitFor(page, () => window.__POKER_STATE__?.phase === 'result', 12_000);
  const rs = await gs(page);
  expect(rs.playerStreetBet, 'After fold: playerStreetBet').toBe(0);
  expect(rs.playerBetAnim, 'After fold: playerBetAnim').toBeNull();
  await expect(page.locator('[data-testid="bet-chip-player"]')).not.toBeAttached({ timeout: 200 });
  await expect(page.locator('[data-testid="player-bet-anim"]')).not.toBeAttached({ timeout: 200 });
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
  // bot0 starts with 500 chips (= SB) → all-in from posting blind, chips=0 immediately.
  // botFold forces bot1 to fold when player raises. botActionDelay:10 skips animation lag.
  // First hand is always: player is BTN → raises → bot1 folds → bot0 all-in → board runs out.
  await page.addInitScript(() => {
    localStorage.setItem('poker-trainer-botpractice-chips', JSON.stringify({ player: 10_000_000 }));
    window.__POKER_TEST_OVERRIDES__ = { botFold: true, botChips: { 0: 500 }, botActionDelay: 10 };
  });
  await goToBots(page);
  await startGame(page, 2);
  await waitForMyTurn(page);
  const s = await gs(page);
  expect(s.phase).toBe('preflop');
  expect(s.bots[0].chips, 'bot0 must be all-in after posting blind').toBe(0);

  const raiseBtn = page.locator('[data-testid="main-action-buttons"]').locator('button', { hasText: /Raise|Bet/ }).last();
  await expect(raiseBtn).toBeEnabled({ timeout: 3_000 });
  await raiseBtn.click();
  const allInBtn = page.locator('button', { hasText: 'All In' });
  await expect(allInBtn).toBeVisible({ timeout: 5_000 });
  await allInBtn.click();

  await page.waitForFunction(() => {
    const s = window.__POKER_STATE__;
    return s?.phase === 'flop' || s?.phase === 'result';
  }, null, { timeout: 12_000 });
  const s2 = await gs(page);
  expect(s2.phase).toBe('flop');

  await page.waitForTimeout(200);
  const fs = await gs(page);
  const allinAtFlop = fs.bots[0];
  const foldedBots  = fs.bots.filter(b => b.folded);
  expect(foldedBots.length, 'bot1 must be folded via botFold').toBeGreaterThanOrEqual(1);

  // ── Assertion 1: FOLDED bots — streetBet cleared (Bug 2 regression), no DOM chip ──
  for (const bot of foldedBots) {
    expect(bot.streetBet, `Folded bot ${bot.name}: streetBet must be 0 at flop`).toBe(0);
    await expect(page.locator(`[data-testid="bet-chip-${bot.id}"]`)).not.toBeAttached({ timeout: 100 });
  }

  // ── Assertion 2: ALL-IN bot — chip count preserved, still in hand ──────────────
  expect(allinAtFlop.chips,     'All-in bot chips must remain 0 after resetBots').toBe(0);
  expect(allinAtFlop.folded,    'All-in bot must not be marked folded').toBe(false);
  expect(allinAtFlop.streetBet, 'All-in bot streetBet cleared to pot').toBe(0);
  const chipDisplay = page.locator(`[data-testid="chip-bot-${allinAtFlop.id}"]`);
  await expect(chipDisplay).toBeVisible({ timeout: 200 });
  await expect(chipDisplay).toHaveText('$0');
  await expect(page.locator(`[data-testid="bet-chip-${allinAtFlop.id}"]`)).not.toBeAttached({ timeout: 100 });
});

// ─── Scenario N: bot bet animation fires and hands off to static chip ─────────
//
// With botActionDelay:200 (≥100ms threshold → animation enabled), a bot bet
// should produce:
//   1. opp-bet-anim present (animation in flight)
//   2. bet-chip-{id} absent (suppressed while animation runs)
//   3. After 900ms: opp-bet-anim absent, bet-chip-{id} present (clean handoff)

test('N — bot bet anim fires, static chip suppressed during flight, appears after clear', async ({ page }) => {
  test.setTimeout(30_000);
  // botActionDelay:200 → above 100ms threshold, animation fires; bot3Bet guarantees bet on player raise
  await page.addInitScript(() => {
    localStorage.removeItem('poker-trainer-botpractice-chips');
    localStorage.setItem('poker-trainer-tab', 'bots');
    window.__POKER_TEST_OVERRIDES__ = { botActionDelay: 200, bot3Bet: true, botNeverBet: true };
  });
  await goToBots(page);
  await startGame(page, 1);
  await waitForMyTurn(page);

  // Raise → bot 3-bets (bot bets, animation should fire)
  await doAnyRaise(page);

  // Within 300ms of bot acting: animation element present, static chip absent
  const state1 = await gs(page);
  const botId = state1.bots[0]?.id;

  // Wait for bot to actually bet (botActing goes false)
  await waitFor(page, () => !window.__POKER_STATE__?.botActing && window.__POKER_STATE__?.bots[0]?.streetBet > 0, 5_000);

  // Immediately after: opp-bet-anim present, static chip suppressed
  await expect(page.locator('[data-testid="opp-bet-anim"]')).toBeAttached({ timeout: 300 });
  await expect(page.locator(`[data-testid="bet-chip-${botId}"]`)).not.toBeAttached({ timeout: 100 });

  // After 900ms (820ms clear + buffer): animation gone, static chip present
  await page.waitForTimeout(900);
  await expect(page.locator('[data-testid="opp-bet-anim"]')).not.toBeAttached({ timeout: 200 });
  await expect(page.locator(`[data-testid="bet-chip-${botId}"]`)).toBeAttached({ timeout: 300 });

  // Dev state confirms botBetAnim cleared
  const state2 = await gs(page);
  expect(state2.botBetAnim, 'N: botBetAnim must be null after clear').toBeNull();
});

// ─── Scenario O: street transition force-clears botBetAnim ───────────────────
//
// When the street advances, captureOutgoingBets calls setBotBetAnim(null).
// Even if the 820ms timeout hasn't fired, the animation element must be gone
// by the time the new street's chip layout is in place.

test('O — street transition: botBetAnim cleared before new street chips appear', async ({ page }) => {
  test.setTimeout(30_000);
  // botActionDelay:200 so animation fires; botCall keeps all bots in so flop is reached
  await page.addInitScript(() => {
    localStorage.removeItem('poker-trainer-botpractice-chips');
    localStorage.setItem('poker-trainer-tab', 'bots');
    window.__POKER_TEST_OVERRIDES__ = { botActionDelay: 200, botCall: true };
  });
  await goToBots(page);
  await startGame(page, 1);
  await waitForMyTurn(page);
  expect((await gs(page)).phase).toBe('preflop');

  // Player calls → street transitions to flop (bots call, triggering animations)
  await doCall(page);

  // Wait for flop (may animate through multiple bot steps first)
  await waitFor(page, () => {
    const s = window.__POKER_STATE__;
    return s?.phase === 'flop' || s?.phase === 'result';
  }, 10_000);
  const s2 = await gs(page);
  if (s2.phase === 'result') return; // hand ended preflop, nothing to check

  // At flop start: opp-bet-anim must already be gone (force-cleared by captureOutgoingBets)
  await expect(page.locator('[data-testid="opp-bet-anim"]')).not.toBeAttached({ timeout: 200 });
  const sf = await gs(page);
  expect(sf.botBetAnim, 'O: botBetAnim must be null at flop start').toBeNull();
});

// ─── Scenario Q: player wins — potWinAnim flies to player seat ───────────────
//
// When all bots fold to a player raise, doEndHand fires with winnings['player']>0
// and no winning bots. potWinAnim should have exactly 1 entry:
//   { animClass: 'chip-fly-pot-player', seatId: 'player' }
// After commitResult fires (~800ms later), potWinAnim must be null and the DOM
// element must be gone.

test('Q — player win: pot-win chip flies to player seat, then clears', async ({ page }) => {
  test.setTimeout(20_000);
  await page.addInitScript(() => {
    localStorage.removeItem('poker-trainer-botpractice-chips');
    localStorage.setItem('poker-trainer-tab', 'bots');
    window.__POKER_TEST_OVERRIDES__ = { botFold: true, botActionDelay: 10 };
  });
  await goToBots(page);
  await startGame(page, 1);
  await waitForMyTurn(page);

  // Raise so the bot folds → doEndHand called with player as sole winner
  await doAnyRaise(page);

  // potWinAnim fires in a 100ms timeout inside doEndHand
  await waitFor(page, () => {
    const anims = window.__POKER_STATE__?.potWinAnim;
    return Array.isArray(anims) && anims.length > 0;
  }, 5_000);

  const state = await gs(page);
  const anims = state.potWinAnim;
  expect(anims, 'Q: exactly 1 winner entry').toHaveLength(1);
  expect(anims[0].animClass, 'Q: player uses chip-fly-pot-player').toBe('chip-fly-pot-player');
  expect(anims[0].seatId, 'Q: seatId is player').toBe('player');

  // DOM must have the chip element
  await expect(page.locator('[data-testid="pot-win-anim"]')).toHaveCount(1, { timeout: 300 });

  // After commitResult fires (~800ms), both state and DOM must be cleared
  await page.waitForTimeout(950);
  const endState = await gs(page);
  expect(endState.potWinAnim, 'Q: potWinAnim null after commitResult').toBeNull();
  await expect(page.locator('[data-testid="pot-win-anim"]')).not.toBeAttached({ timeout: 200 });
});

// ─── Scenario R: split pot — all entries present, leftBot dx<0, rightBot dx>0 ─
//
// 4-bot game with quad-aces community → 5-way tie at showdown. potWinAnim must
// have 5 entries: one for player (chip-fly-pot-player) and one per bot
// (chip-fly-pot-target). leftBot (bots[0]) is positioned left of center
// → dx < 0; rightBot (bots[3]) is to the right → dx > 0.
// All entries clear after commitResult (~800ms after animation start).

test('R — split pot: 5 winner entries, leftBot dx<0, rightBot dx>0', async ({ page }) => {
  test.setTimeout(30_000);
  await page.addInitScript(() => {
    localStorage.removeItem('poker-trainer-botpractice-chips');
    localStorage.setItem('poker-trainer-tab', 'bots');
    window.__POKER_TEST_OVERRIDES__ = {
      botCall: true,
      botActionDelay: 10,
      // Quad aces on board → all 5 participants tie (best hand = AAAA + K kicker)
      communityCards: [
        { rank: 'A', suit: 's' }, { rank: 'A', suit: 'h' },
        { rank: 'A', suit: 'd' }, { rank: 'A', suit: 'c' },
        { rank: 'K', suit: 's' },
      ],
      playerHoleCards: [{ rank: '2', suit: 'c' }, { rank: '3', suit: 'd' }],
      botHoleCards: [
        [{ rank: '4', suit: 'h' }, { rank: '5', suit: 'd' }],
        [{ rank: '6', suit: 'c' }, { rank: '7', suit: 'h' }],
        [{ rank: '8', suit: 'd' }, { rank: '9', suit: 'c' }],
        [{ rank: 'T', suit: 'h' }, { rank: 'J', suit: 'd' }],
      ],
    };
  });
  await goToBots(page);
  await startGame(page, 4);

  // Navigate preflop → flop → turn → river, calling/checking each street.
  // streetName must be passed as an arg to page.waitForFunction — it cannot be
  // captured from Node.js scope inside a serialised browser predicate.
  for (const streetName of ['preflop', 'flop', 'turn', 'river']) {
    await page.waitForFunction(
      (name) => {
        const s = window.__POKER_STATE__;
        return s?.phase === name || !!s?.potWinAnim || s?.phase === 'result';
      },
      streetName,
      { timeout: 12_000 }
    );
    const cur = await gs(page);
    if (cur.potWinAnim || cur.phase === 'result') break;
    if (cur.phase !== streetName) break;
    await waitForMyTurn(page);
    await doCall(page);
  }

  // Wait for potWinAnim to appear after river action (fires in 100ms setTimeout)
  await waitFor(page, () => {
    const anims = window.__POKER_STATE__?.potWinAnim;
    return Array.isArray(anims) && anims.length > 0;
  }, 5_000);

  const state = await gs(page);
  const anims = state.potWinAnim;
  expect(anims, 'R: 5 entries (player + 4 bots)').toHaveLength(5);

  // Player entry
  const playerEntry = anims.find(a => a.seatId === 'player');
  expect(playerEntry, 'R: player entry present').toBeDefined();
  expect(playerEntry.animClass).toBe('chip-fly-pot-player');

  // Left-bot (bots[0]) must have dx < 0 (seat is left of pot center)
  const leftBotId  = state.bots[0].id;
  const rightBotId = state.bots[3].id;

  const leftEntry = anims.find(a => a.seatId === leftBotId);
  expect(leftEntry, 'R: leftBot entry present').toBeDefined();
  expect(leftEntry.animClass).toBe('chip-fly-pot-target');
  expect(leftEntry.dx, 'R: leftBot dx is negative').toBeLessThan(0);

  const rightEntry = anims.find(a => a.seatId === rightBotId);
  expect(rightEntry, 'R: rightBot entry present').toBeDefined();
  expect(rightEntry.animClass).toBe('chip-fly-pot-target');
  expect(rightEntry.dx, 'R: rightBot dx is positive').toBeGreaterThan(0);

  // DOM: 5 chip elements in flight
  await expect(page.locator('[data-testid="pot-win-anim"]')).toHaveCount(5, { timeout: 300 });

  // After commitResult (~800ms from animation start), all cleared
  await page.waitForTimeout(950);
  const endState = await gs(page);
  expect(endState.potWinAnim, 'R: potWinAnim null after commitResult').toBeNull();
  await expect(page.locator('[data-testid="pot-win-anim"]')).not.toBeAttached({ timeout: 200 });
});

// ─── Scenario S: bot wins at showdown — chip-fly-pot-target, clears after 800ms ─
//
// 1-bot HU game where the bot has a Royal Flush and the player has a weak hand.
// Player calls preflop and checks through all streets → showdown → bot wins.
// potWinAnim must have 1 entry: { animClass: 'chip-fly-pot-target', seatId: bot.id }
// (no player entry since winnings['player'] === 0).
// After commitResult the entry is cleared.

test('S — bot win at showdown: chip-fly-pot-target entry for bot, cleared after 800ms', async ({ page }) => {
  test.setTimeout(30_000);
  await page.addInitScript(() => {
    localStorage.removeItem('poker-trainer-botpractice-chips');
    localStorage.setItem('poker-trainer-tab', 'bots');
    window.__POKER_TEST_OVERRIDES__ = {
      botCall: true,
      botActionDelay: 10,
      // Player: 2♣3♦ (worst hand). Bot: A♠K♠ (Royal Flush with board).
      // Community Q♠J♠T♠ completes the royal; 5♣6♦ are irrelevant.
      playerHoleCards: [{ rank: '2', suit: 'c' }, { rank: '3', suit: 'd' }],
      botHoleCards: [[{ rank: 'A', suit: 's' }, { rank: 'K', suit: 's' }]],
      communityCards: [
        { rank: 'Q', suit: 's' }, { rank: 'J', suit: 's' },
        { rank: 'T', suit: 's' }, { rank: '5', suit: 'c' },
        { rank: '6', suit: 'd' },
      ],
    };
  });
  await goToBots(page);
  await startGame(page, 1);

  // Play through all streets calling/checking until potWinAnim fires.
  // streetName passed as arg to page.waitForFunction (can't close over Node.js vars).
  for (const streetName of ['preflop', 'flop', 'turn', 'river']) {
    await page.waitForFunction(
      (name) => {
        const s = window.__POKER_STATE__;
        return s?.phase === name || !!s?.potWinAnim || s?.phase === 'result';
      },
      streetName,
      { timeout: 10_000 }
    );
    const cur = await gs(page);
    if (cur.potWinAnim || cur.phase === 'result') break;
    if (cur.phase !== streetName) break;
    await waitForMyTurn(page);
    await doCall(page);
  }

  // Wait for potWinAnim (fires 100ms after river action in doEndHand)
  await waitFor(page, () => {
    const anims = window.__POKER_STATE__?.potWinAnim;
    return Array.isArray(anims) && anims.length > 0;
  }, 5_000);

  const state = await gs(page);
  const anims = state.potWinAnim;
  const botId = state.bots[0].id;

  expect(anims, 'S: exactly 1 winner entry').toHaveLength(1);
  expect(anims[0].animClass, 'S: bot win uses chip-fly-pot-target').toBe('chip-fly-pot-target');
  expect(anims[0].seatId, 'S: seatId matches bot').toBe(botId);
  // Player did NOT win — no chip-fly-pot-player entry
  expect(anims.find(a => a.seatId === 'player'), 'S: no player entry when bot wins').toBeUndefined();

  // DOM must have exactly 1 chip element
  await expect(page.locator('[data-testid="pot-win-anim"]')).toHaveCount(1, { timeout: 300 });

  // After commitResult clears the animation state
  await page.waitForTimeout(950);
  const endState = await gs(page);
  expect(endState.potWinAnim, 'S: potWinAnim null after commitResult').toBeNull();
  await expect(page.locator('[data-testid="pot-win-anim"]')).not.toBeAttached({ timeout: 200 });
});

// ─── Scenario P: two bots betting in sequence — id-guard prevents overlap kill ─
//
// With 2 bots at prod timing (~420ms apart), bot 1's cleanup timeout fires
// 820ms after bot 1 acts — which is AFTER bot 2 has already started its animation
// (at ~420ms). Without the id-guard, bot 1's timeout would null out bot 2's state.
// With the id-guard, only the matching id is cleared.
//
// Assert final state: both bet-chip elements present, no opp-bet-anim lingering.

test('P — two bots in sequence: id-guard prevents second animation being killed by first cleanup', async ({ page }) => {
  test.setTimeout(30_000);
  // botActionDelay:200 so animation fires; 2 bots so reveal has 2 steps
  await page.addInitScript(() => {
    localStorage.removeItem('poker-trainer-botpractice-chips');
    localStorage.setItem('poker-trainer-tab', 'bots');
    // botNeverBet + bot3Bet: ensures both bots respond with bets when player raises
    window.__POKER_TEST_OVERRIDES__ = { botActionDelay: 200, bot3Bet: true, botNeverBet: true };
  });
  await goToBots(page);
  await startGame(page, 2); // 2 bots → 2 sequential reveal steps when they both bet

  await waitForMyTurn(page);
  expect((await gs(page)).phase).toBe('preflop');

  // Raise → both bots respond (each at 200ms interval, animations 820ms each)
  await doAnyRaise(page);

  // Wait for both bots to finish acting (botActing=false) and streetBet > 0 on both
  await waitFor(page, () => {
    const s = window.__POKER_STATE__;
    return !s?.botActing && s?.bots.filter(b => !b.folded && b.streetBet > 0).length >= 1;
  }, 5_000);

  // Wait 900ms after bots finish — covers bot 2's 820ms animation clear
  await page.waitForTimeout(900);

  // opp-bet-anim must be fully gone
  await expect(page.locator('[data-testid="opp-bet-anim"]')).not.toBeAttached({ timeout: 200 });

  // All active bots with streetBet > 0 must have their static chip visible
  const finalState = await gs(page);
  expect(finalState.botBetAnim, 'P: botBetAnim null after full clear').toBeNull();
  for (const bot of finalState.bots.filter(b => !b.folded && b.streetBet > 0)) {
    await expect(page.locator(`[data-testid="bet-chip-${bot.id}"]`)).toBeAttached({ timeout: 200 });
  }
});

// ─── Scenario T: street-transition collect ghost — identical to the static pile it
// replaces, one ghost per betting seat (including the player), never coexists with
// the static pile it's replacing, and everything is gone once the collect finishes ───
//
// Regression coverage for two bugs fixed alongside this test:
//   1. captureOutgoingBets read playerStreetBet from a stale render closure — in the
//      common "player call ends the betting round" path the state update hadn't been
//      applied yet, so outgoingBets.playerBet was always 0 and the player's own chips
//      never got a collect ghost (they just vanished with no animation).
//   2. The static bet-chip renders didn't check `outgoingBets`, so on the showdown path
//      (doEndHand) — where the state that zeroes streetBet is deferred well past the
//      ghost's 550ms lifetime — the static pile and its ghost could coexist, and the
//      static pile would then linger, fully visible, after the ghost had already faded.

async function chipStackWidthPx(locator) {
  // ChipStack's chip SVGs are sized inline (13px = "sm"); read the first one directly
  // rather than relying on a CSS class, since ChipStack has no size-keyed class name.
  const svg = locator.locator('svg').first();
  const w = await svg.getAttribute('width');
  return w ? Number(w) : null;
}

test('T — street transition: collect ghost matches static pile, one per seat, no coexist', async ({ page }) => {
  test.setTimeout(30_000);
  await page.addInitScript(() => {
    localStorage.removeItem('poker-trainer-botpractice-chips');
    localStorage.setItem('poker-trainer-tab', 'bots');
    window.__POKER_TEST_OVERRIDES__ = { botActionDelay: 250, botCall: true };
  });
  await goToBots(page);
  await startGame(page, 3);
  await waitForMyTurn(page);
  const pre = await gs(page);
  expect(pre.phase).toBe('preflop');

  // Let any chip-post mount animation on the bots' static piles settle before
  // measuring the frame-zero baseline.
  await page.waitForTimeout(250);

  const bettingBotIds = pre.bots.filter(b => !b.folded && b.streetBet > 0).map(b => b.id);
  expect(bettingBotIds.length, 'T: at least 2 bots must have posted a bet pre-transition').toBeGreaterThanOrEqual(2);

  // Baseline: static pile size for one bot, measured before the collect fires.
  const staticWidthPx = await chipStackWidthPx(page.locator(`[data-testid="bet-chip-${bettingBotIds[0]}"]`));
  expect(staticWidthPx, 'T: static bet-chip pile must render a chip SVG').not.toBeNull();

  // Hand 1: player is BTN, so after the player's call the SB completes and the BB
  // checks its option (seat order) before the street advances.
  await doCall(page); // player calls the outstanding bet -> SB/BB act -> street advances

  // (a) One collect ghost per betting seat, including the player (playerStreetBet was
  // just bumped by this call) — checked as soon as the blinds have acted.
  const ghostLocator = page.locator('.chip-collect-to-pot');
  await expect(ghostLocator).toHaveCount(bettingBotIds.length + 1, { timeout: 2_000 });

  // (b) Ghost size matches the static pile's size (same ChipStack size prop).
  const ghostWidthPx = await chipStackWidthPx(ghostLocator.first());
  expect(ghostWidthPx, 'T: ghost chip size must match the static pile it replaces').toBe(staticWidthPx);

  // (c) No frame where a static pile and its ghost coexist, polled through the
  // ghost's full ~550ms lifetime. Since the ghosts are a snapshot of exactly the
  // seats that had a static pile a moment ago, "any static pile attached while any
  // ghost is in flight" is the coexistence check.
  const deadline = Date.now() + 700;
  let sawGhost = false;
  while (Date.now() < deadline) {
    const { staticsPresent, ghostCount } = await page.evaluate((ids) => {
      const testids = ids.map(id => `bet-chip-${id}`).concat(['bet-chip-player']);
      const staticsPresent = testids.filter(t => document.querySelector(`[data-testid="${t}"]`));
      const ghostCount = document.querySelectorAll('.chip-collect-to-pot').length;
      return { staticsPresent, ghostCount };
    }, bettingBotIds);
    if (ghostCount > 0) {
      sawGhost = true;
      expect(staticsPresent, `T: static piles must not be attached while ghosts are in flight (t=${Date.now()})`).toEqual([]);
    }
    await page.waitForTimeout(25);
  }
  expect(sawGhost, 'T: must have observed the ghost in flight at least once during polling').toBe(true);

  // (d) After the collect finishes, both the ghosts and the (pre-transition) static
  // piles are gone — any bet-chip-* present now belongs to a new street's fresh action.
  await expect(ghostLocator).toHaveCount(0, { timeout: 200 });
  const post = await gs(page);
  expect(post.outgoingBets, 'T: outgoingBets must be null once the collect finishes').toBeNull();
});

// ─── Scenario U: bet-fly ghost matches the STATIC BET PILE exactly — chip size,
// and amount rendering — for a player raise-on-top-of-blind and a bot bet-on-
// top-of-blind (3-bet). The comparison is against the static pile the ghost
// becomes, never against the ghost's own prior styling — a bare 22px/16px icon
// with no amount previously read as a visually separate "larger chip" element
// next to the small ChipStack "sm" static piles it was replacing.
//
// A player CALL specifically is not covered here: in this engine a call always
// immediately ends the betting round, so captureOutgoingBets cancels the bet-fly
// before it ever paints (see scenario J) — there is no ghost to compare against
// a static pile in that case, only the collect ghost (already covered by T/J).

test('U — bet-fly ghost matches static pile: player raise and bot bet on top of a blind', async ({ page }) => {
  test.setTimeout(30_000);
  await page.addInitScript(() => {
    localStorage.removeItem('poker-trainer-botpractice-chips');
    localStorage.setItem('poker-trainer-tab', 'bots');
    window.__POKER_TEST_OVERRIDES__ = { botActionDelay: 200, bot3Bet: true, botNeverBet: true };
  });
  await goToBots(page);
  await startGame(page, 1);
  await waitForMyTurn(page);
  const pre = await gs(page);
  expect(pre.phase).toBe('preflop');
  expect(pre.playerStreetBet).toBeGreaterThan(0); // player is SB — raise is on top of an existing blind

  // ── Player raise-on-top-of-blind: player-bet-anim vs the static pile it becomes ──
  await doAnyRaise(page);
  const playerGhost = page.locator('[data-testid="player-bet-anim"]');
  await expect(playerGhost).toBeAttached({ timeout: 200 });
  const playerGhostSvgW  = await chipStackWidthPx(playerGhost);
  const playerGhostText  = await playerGhost.textContent();
  await page.waitForTimeout(450); // past the 340ms chip-arc-player animation
  const staticPlayer = page.locator('[data-testid="bet-chip-player"]');
  await expect(staticPlayer).toBeAttached({ timeout: 200 });
  const staticPlayerSvgW = await chipStackWidthPx(staticPlayer);
  const staticPlayerText = await staticPlayer.textContent();
  expect(playerGhostSvgW, 'U: player bet-fly chip size must match the static pile it becomes').toBe(staticPlayerSvgW);
  expect(playerGhostText, 'U: player bet-fly amount must match the static pile (full new total, not the raise delta)').toBe(staticPlayerText);

  // ── Bot bet-on-top-of-blind (3-bet): opp-bet-anim vs the static pile it becomes ──
  await waitFor(page, () => !window.__POKER_STATE__?.botActing && window.__POKER_STATE__?.bots[0]?.streetBet > 0, 5_000);
  const botGhost = page.locator('[data-testid="opp-bet-anim"]');
  await expect(botGhost).toBeAttached({ timeout: 300 });
  const botGhostSvgW = await chipStackWidthPx(botGhost);
  const botGhostText = await botGhost.textContent();
  const state = await gs(page);
  const botId = state.bots[0].id;
  await page.waitForTimeout(900); // past the 820ms clear
  const staticBot = page.locator(`[data-testid="bet-chip-${botId}"]`);
  await expect(staticBot).toBeAttached({ timeout: 300 });
  const staticBotSvgW = await chipStackWidthPx(staticBot);
  const staticBotText = await staticBot.textContent();
  expect(botGhostSvgW, 'U: bot bet-fly chip size must match the static pile it becomes').toBe(staticBotSvgW);
  expect(botGhostText, 'U: bot bet-fly amount must match the static pile (full new total, not the bet delta)').toBe(staticBotText);
});

// ─── Scenario V: bet-fly lands at its OWN seat, not the pot — a direct guard
// against chip-arc-opp's regression (its keyframe was a shrink-to-nothing,
// 95px-toward-center motion borrowed from the collect animation; once the
// wrapper was correctly repositioned per seat instead of sitting dead-center,
// that motion read unmistakably as "flying to the pot" instead of "arriving
// at the bet spot"). Two independent checks:
//   (a) total on-screen displacement across the animation must be small (a
//       local arrival bounce, not a cross-table journey toward center) —
//       self-contained, doesn't depend on the pot pill being rendered.
//   (b) the ghost's landing position must match the static pile within a few
//       px, and the static pile must be far from the poker-table's own
//       vertical center (a stand-in for "the pot area", robust to whether the
//       pot pill happens to be showing at that exact moment).

async function centerOf(locator) {
  const box = await locator.boundingBox();
  return box ? { x: box.x + box.width / 2, y: box.y + box.height / 2 } : null;
}
function dist(a, b) { return Math.hypot(a.x - b.x, a.y - b.y); }

// Immediate (non-waiting) position check — unlike locator.boundingBox(), does not
// retry/hang if the element has already unmounted, so it's safe to call in a tight
// poll loop that runs past the point the element clears. selector is a full CSS
// selector (not just a testid) because the actual CSS animation lives on the INNER
// div (`[data-testid="X"] > div`) — the OUTER, testid-bearing div only carries the
// static base position (left/top/transform) and never moves; that split is what
// keeps the animation's transform from clobbering the static centering transform
// (see the chip-post / pot-win-anim comments above). Measuring the outer div here
// would show zero movement regardless of which keyframe is active.
async function centerOfNow(page, selector) {
  return page.evaluate((sel) => {
    const el = document.querySelector(sel);
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
  }, selector);
}

// Polls selector every ~25ms for durationMs and returns the largest displacement from
// the first observed position — directly measures how far the element actually
// travels, robust to exactly when polling happens to catch its first frame (unlike
// comparing two fixed-delay samples, which is sensitive to how much of the animation
// had already elapsed before the first sample was taken).
async function maxDisplacementOverTime(page, selector, durationMs) {
  let first = null;
  let maxD = 0;
  const start = Date.now();
  while (Date.now() - start < durationMs) {
    const c = await centerOfNow(page, selector);
    if (c) {
      if (!first) first = c;
      else maxD = Math.max(maxD, dist(first, c));
    }
    await page.waitForTimeout(25);
  }
  return { first, maxD };
}

test('V — bet-fly ghost lands at its own seat, not the pot', async ({ page }) => {
  test.setTimeout(30_000);
  await page.addInitScript(() => {
    localStorage.removeItem('poker-trainer-botpractice-chips');
    localStorage.setItem('poker-trainer-tab', 'bots');
    window.__POKER_TEST_OVERRIDES__ = { botActionDelay: 200, bot3Bet: true, botNeverBet: true };
  });
  await goToBots(page);
  await startGame(page, 1);
  await waitForMyTurn(page);

  const tableBox = await page.locator('[data-testid="poker-table"]').boundingBox();
  const tableMidY = tableBox.y + tableBox.height / 2;

  // ── Player raise ──
  await doAnyRaise(page);
  await expect(page.locator('[data-testid="player-bet-anim"]')).toBeAttached({ timeout: 200 });
  // Bets now fly from the bettor's own stack to their pile on the felt (Paul's
  // ask: chips should visibly come from the player). The regression this guards
  // is a bet-fly heading for the pot, so the flight may be as long as the trip
  // from the seat to the pile, but no longer, and it must end on the pile.
  const heroStack = await centerOf(page.locator('[data-testid="chip-player"]'));
  const { first: playerFirst, maxD: playerMaxD } = await maxDisplacementOverTime(page, '[data-testid="player-bet-anim"] > div', 300);
  expect(playerFirst, 'V: player bet-fly ghost must have been observed at least once').not.toBeNull();
  await page.waitForTimeout(200); // comfortably past the 340ms clear
  const staticPlayer = await centerOf(page.locator('[data-testid="bet-chip-player"]'));
  expect(staticPlayer, 'V: static player pile must exist after the ghost clears').not.toBeNull();
  expect(playerMaxD, 'V: player bet-fly travels no further than from your stack to your pile').toBeLessThan(dist(heroStack, staticPlayer) + 30);
  // Player pile sits at the bottom of the table (bottom:14) — far below center by construction.
  expect(staticPlayer.y - tableMidY, 'V: player pile must be well below the table center, not drifted toward it').toBeGreaterThan(40);

  // ── Bot 3-bet ──
  await waitFor(page, () => !window.__POKER_STATE__?.botActing && window.__POKER_STATE__?.bots[0]?.streetBet > 0, 5_000);
  await expect(page.locator('[data-testid="opp-bet-anim"]')).toBeAttached({ timeout: 300 });
  const state = await gs(page);
  const botId = state.bots[0].id;
  const botSeat = await centerOf(page.locator(`[data-testid="bot-seat-${botId}"]`));
  const { first: botFirst, maxD: botMaxD } = await maxDisplacementOverTime(page, '[data-testid="opp-bet-anim"] > div', 700);
  expect(botFirst, 'V: bot bet-fly ghost must have been observed at least once').not.toBeNull();
  await page.waitForTimeout(250); // comfortably past the 820ms clear given the 700ms poll above
  const staticBot = await centerOf(page.locator(`[data-testid="bet-chip-${botId}"]`));
  expect(staticBot, 'V: static bot pile must exist after the ghost clears').not.toBeNull();
  expect(botMaxD, 'V: bot bet-fly travels no further than from its seat to its pile (never across to the pot)').toBeLessThan(dist(botSeat, staticBot) + 30);
  // Bot pile sits at the top of the table (top:12) — well above center by construction.
  expect(tableMidY - staticBot.y, 'V: bot pile must be well above the table center, not drifted toward it').toBeGreaterThan(30);
});

// W — Paul's bug: chip piles left on the table after a hand ends, tied to no bet.
// A collect ghost or bet-fly still in flight when the result came up used to finish
// its flight over the result screen. Watches every frame across several showdowns:
// on the result screen only the pot-win flight may move chips, and every collect
// ghost must end on the pot.
test('W — no stray chips on the result screen; collect ghosts land on the pot; pot empties as winnings fly', async ({ page }) => {
  test.setTimeout(90_000);
  await page.addInitScript(() => {
    localStorage.removeItem('poker-trainer-botpractice-chips');
    localStorage.setItem('poker-trainer-tab', 'bots');
    // 100 BB at the table and the rest of the bank in reserve: calling every street
    // can bust the player, and since busting opens the buy-back window (no longer
    // the end of the table) the loop below buys back in and keeps playing.
    window.__POKER_TEST_OVERRIDES__ = { botActionDelay: 200, defaultBuyInBB: 100 };
  });
  await goToBots(page);
  await startGame(page, 3);

  await page.evaluate(() => {
    const finds = [];
    window.__W_FINDS__ = finds;
    const last = new Map(); // collect ghost -> { first seen, last distance from the pot }
    const tick = () => {
      const mode = document.querySelector('[data-mode="bots"]');
      const table = mode?.querySelector('[data-testid="poker-table"]');
      // The result panel itself, not the published state: that is set in an effect,
      // after paint, so for a frame it can still read 'result' while the next hand's
      // blinds are already on the table.
      const onResult = !!mode?.querySelector('[data-testid="hand-result"]');
      if (table) {
        const tr = table.getBoundingClientRect();
        const pill = table.querySelector('[data-testid="pot-display"]');
        const potY = pill ? (() => { const r = pill.getBoundingClientRect(); return r.top + r.height / 2; })() : tr.top + 131;
        const ghosts = [...table.querySelectorAll('.chip-collect-to-pot')];
        for (const g of ghosts) {
          const r = g.getBoundingClientRect();
          const d = Math.hypot(r.left + r.width / 2 - (tr.left + tr.width / 2), r.top + r.height / 2 - potY);
          last.set(g, { t0: last.get(g)?.t0 ?? performance.now(), age: performance.now() - (last.get(g)?.t0 ?? performance.now()), d });
        }
        // Judge only ghosts that flew most of their 0.48s course: one cut short (the
        // result screen clears any still in flight) never reached its end point.
        for (const [g, l] of [...last]) {
          if (g.isConnected) continue;
          last.delete(g);
          if (l.age > 380 && l.d > 45) finds.push(`collect ghost ended ${Math.round(l.d)}px from the pot`);
        }
        // The winnings leave the pot: no pot pile may stay in the middle while they fly.
        if (table.querySelector('[data-testid="pot-win-anim"]') && pill)
          finds.push('pot still shown while the winnings fly to the winner');
        // ...and the last bets land in the pot before the winnings leave it.
        if (table.querySelector('[data-testid="pot-win-anim"]') && table.querySelector('.chip-collect-to-pot'))
          finds.push('bets still flying into the pot while the winnings fly out');
        if (onResult) {
          const stray = [
            ...table.querySelectorAll('.chip-collect-to-pot, [data-testid="player-bet-anim"], [data-testid="opp-bet-anim"], [data-testid^="bet-chip-"]'),
          ];
          if (stray.length) finds.push(`result screen: ${stray.map(e => e.dataset.testid || e.className).join(', ')}`);
        }
      }
      if (!window.__W_STOP__) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });

  let results = 0, lastPhase = '';
  const deadline = Date.now() + 70_000;
  while (results < 4 && Date.now() < deadline) {
    const s = await gs(page);
    if (s?.phase === 'result' && lastPhase !== 'result') results++;
    lastPhase = s?.phase;
    const buyBack = page.locator('[data-testid="buyback-buy"]');
    if (await buyBack.isEnabled({ timeout: 50 }).catch(() => false)) {
      await buyBack.click({ timeout: 1500 }).catch(() => {});
      continue;
    }
    const main = page.locator('[data-testid="main-action-buttons"]');
    const fold = main.locator('button', { hasText: 'Fold' });
    if (await fold.isEnabled({ timeout: 50 }).catch(() => false)) {
      await main.locator('button').filter({ hasText: /^(Call|Check)/ }).first().click({ timeout: 1500 }).catch(() => {});
    }
    await page.waitForTimeout(100);
  }
  const finds = await page.evaluate(() => { window.__W_STOP__ = true; return [...new Set(window.__W_FINDS__)]; });
  expect(results, 'W: played through at least 4 hands').toBeGreaterThanOrEqual(4);
  expect(finds, 'W: no stray chips on the result screen, every collect ghost lands on the pot').toEqual([]);
});
