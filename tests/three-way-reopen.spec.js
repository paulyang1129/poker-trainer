/**
 * 3-way action-reopening tests.
 *
 * Scenario: player (BTN) raises, Bot A (index 0, SB) calls, Bot B (index 1, BB) 3-bets.
 * Because Bot A only called the *player's* raise — not the subsequent 3-bet —
 * action must reopen and Bot A must be given a second decision before the
 * betting round can close. Action moves clockwise, so after the BB's 3-bet the
 * player (BTN) acts first, then Bot A (SB) is re-prompted.
 *
 * HOOK DESIGN
 * -----------
 * __POKER_TEST_BOT_SEQ__ scripts exact getOppRaiseResponse responses IN ORDER:
 *
 *   SEQ[0] → Bot A's first response  (facing player's raise)
 *   SEQ[1] → Bot B's first response  (facing player's raise)
 *   SEQ[2] → Bot A's second response (re-prompted after Bot B 3-bets and the
 *            player calls the 3-bet)
 *
 * TIMING
 * ------
 * preflop botStreetAction also calls getOppRaiseResponse (SB completing BB's blind).
 * To avoid consuming SEQ entries there:
 *   1. __POKER_TEST_BOT_CALL__ is set in addInitScript → SB calls deterministically.
 *   2. After waitForMyTurn(), we page.evaluate to clear CALL and arm SEQ.
 * This ensures SEQ entries are consumed only inside handleRaise's multi-pass loop.
 *
 * 3W-01: Bot A calls → Bot B 3-bets → Bot A **folds** on re-prompt
 * 3W-02: Bot A calls → Bot B 3-bets → Bot A **calls** on re-prompt
 */
import { test, expect } from '@playwright/test';

// ── Helpers ───────────────────────────────────────────────────────────────────

async function goToBots(page) {
  await page.locator('button', { hasText: 'Bots' }).click();
  await expect(page.locator('button', { hasText: 'Start Playing' })).toBeVisible({ timeout: 8_000 });
}

async function startGame(page, { botCount = 2 } = {}) {
  await page.locator('button').filter({ hasText: new RegExp(`^${botCount}$`) }).click();
  await page.locator('button', { hasText: 'Start Playing' }).click();
  await page.waitForFunction(() => window.__POKER_STATE__?.phase !== 'setup', null, { timeout: 10_000 });
}

async function waitForMyTurn(page, timeout = 20_000) {
  const foldBtn = page.locator('[data-testid="main-action-buttons"]').locator('button', { hasText: 'Fold' });
  await expect(foldBtn).toBeEnabled({ timeout });
  await page.waitForFunction(() => !window.__POKER_STATE__?.botActing, null, { timeout });
}

async function waitForHandResult(page, afterTs = 0, timeout = 20_000) {
  await page.waitForFunction(
    (ts) => (window.__POKER_LAST_RESULT__?.timestamp ?? 0) > ts,
    afterTs,
    { timeout }
  );
  return page.evaluate(() => window.__POKER_LAST_RESULT__);
}

async function openRaiseAndPick(page, presetLabel) {
  await page.locator('[data-testid="main-action-buttons"]').locator('button', { hasText: /Raise|Bet/ }).last().click();
  const btn = page.locator('button', { hasText: presetLabel }).first();
  await expect(btn).toBeVisible({ timeout: 5_000 });
  await btn.click();
}

function totalChips(snap) {
  return snap.playerChips + snap.bots.reduce((s, b) => s + b.chips, 0);
}

// ── 3W-01: Bot A folds when re-prompted ──────────────────────────────────────

test('3W-01 · 3-way: Bot A calls → Bot B 3-bets → Bot A folds (re-prompt) → conservation', async ({ page }) => {
  // Dealer=player(BTN), Bot0=SB(500), Bot1=BB(1000) on first hand (dealerIdx=0).
  const PLAYER_CHIPS = 100_000;
  const BOT_A_CHIPS  = 500_000;
  const BOT_B_CHIPS  = 500_000;
  const TOTAL        = PLAYER_CHIPS + BOT_A_CHIPS + BOT_B_CHIPS;

  // All addInitScript calls must be awaited so scripts are registered before page.goto.
  await page.addInitScript(() => {
    delete window.__POKER_LAST_RESULT__;
    localStorage.removeItem('poker-trainer-botpractice-chips');
    localStorage.setItem('poker-trainer-tab', 'bots');
    window.__POKER_TEST_OVERRIDES__ = {
      botNeverBet: true, // NEVER_BET keeps tableBet=BB(1000) after preflop — no bot open-raises.
      botCall: true,     // CALL ensures SB's preflop getOppRaiseResponse returns 'call' deterministically
      chips: [500_000, 500_000],
    };
  });
  await page.addInitScript(() => {
    localStorage.setItem('poker-trainer-botpractice-chips', JSON.stringify({ player: 100_000 }));
  });

  await page.goto('/');
  await goToBots(page);
  await startGame(page, { botCount: 2 });

  // Wait until preflop botStreetAction has run (player gets first action).
  await waitForMyTurn(page);

  // ARM SEQ now — preflop is already over, so no SEQ entries are consumed there.
  //   [0] Bot A (SB) faces player's 3× raise → CALL  (to 3000)
  //   [1] Bot B (BB) faces player's 3× raise → RAISE (3-bet to 9000)
  //   [2] Bot A re-prompted after Bot B's 3-bet → FOLD
  await page.evaluate(() => {
    delete window.__POKER_TEST_OVERRIDES__.botCall;
    window.__POKER_TEST_OVERRIDES__.botSeq = ['call', 'raise', 'fold'];
  });

  // Player raises 3× (to 3×BB = 3000).
  await openRaiseAndPick(page, '3×');

  // Bot A calls, Bot B 3-bets; action then comes back to the player (BTN) before Bot A.
  // effectiveTableBet > raiseTotal → player is given action again.
  await waitForMyTurn(page);
  const stateAfterSeq = await page.evaluate(() => window.__POKER_STATE__);
  const { bots, toCall, tableBet, pot, playerChips } = stateAfterSeq;

  console.log(`\n3W-01 · After sequence: tableBet=${tableBet}, toCall=${toCall}, pot=${pot}`);
  console.log(`  Bot A (SB/idx0): folded=${bots[0].folded}, streetBet=${bots[0].streetBet}, chips=${bots[0].chips}`);
  console.log(`  Bot B (BB/idx1): folded=${bots[1].folded}, streetBet=${bots[1].streetBet}, chips=${bots[1].chips}`);

  // ── After the 3-bet the player (BTN) acts before Bot A (SB) ──────────────────
  // Clockwise order: BB 3-bets → BTN (player) → SB. So at this prompt only 2
  // SEQ entries are used and Bot A still has the 3000 it called.
  const seqAtPrompt = await page.evaluate(() => window.__POKER_TEST_OVERRIDES__?.botSeq?.length ?? -1);
  console.log(`  SEQ remaining at player prompt: ${seqAtPrompt} (expected 1 → Bot A not yet re-prompted)`);
  expect(seqAtPrompt, 'player acts on the 3-bet before Bot A is re-prompted').toBe(1);
  expect(bots[0].folded, 'Bot A is still in, waiting to act after the player').toBe(false);
  expect(bots[0].streetBet, 'Bot A has only called the original raise').toBe(3000);
  expect(bots[1].folded, 'Bot B (the 3-better) must still be active').toBe(false);
  expect(bots[1].streetBet, 'Bot B raised above the player raise level').toBeGreaterThan(3000);
  expect(toCall, 'player faces the 3-bet (toCall > 0)').toBeGreaterThan(0);
  expect(tableBet, 'tableBet reflects the 3-bet level').toBe(bots[1].streetBet);

  // ── Interim conservation (before player acts) ────────────────────────────────
  const interimTotal = playerChips + bots.reduce((s, b) => s + b.chips, 0) + pot;
  console.log(`  Interim total: $${interimTotal.toLocaleString()} (expected $${TOTAL.toLocaleString()})`);
  expect(interimTotal, 'chips conserved after full action sequence').toBe(TOTAL);

  // ── Player calls the 3-bet → Bot A is re-prompted and folds ─────────────────
  await page.locator('[data-testid="main-action-buttons"]').locator('button', { hasText: 'Call' }).click();
  await page.waitForFunction(() => window.__POKER_STATE__?.phase === 'flop', null, { timeout: 15_000 });
  await waitForMyTurn(page);
  const flopState = await page.evaluate(() => window.__POKER_STATE__);
  const seqRemaining = await page.evaluate(() => window.__POKER_TEST_OVERRIDES__?.botSeq?.length ?? -1);
  console.log(`  SEQ remaining after player call: ${seqRemaining} (expected 0 → Bot A was re-prompted)`);
  expect(seqRemaining, 'all 3 SEQ entries consumed → Bot A was re-prompted').toBe(0);
  expect(flopState.bots[0].folded, 'Bot A must have folded when re-prompted').toBe(true);
  expect(flopState.bots[1].folded, 'Bot B must still be active').toBe(false);
  const flopTotal = flopState.playerChips + flopState.bots.reduce((s, b) => s + b.chips, 0) + flopState.pot;
  expect(flopTotal, 'chips conserved going to the flop').toBe(TOTAL);

  // ── Player folds on the flop → hand ends; Bot B wins the pot ───────────────
  const ts = Date.now();
  await page.locator('[data-testid="main-action-buttons"]').locator('button', { hasText: 'Fold' }).click();

  const snap   = await waitForHandResult(page, ts);
  const actual = totalChips(snap);
  console.log(`  Final total: $${actual.toLocaleString()}`);
  console.log(`  ${actual === TOTAL ? 'PASS ✓' : 'FAIL ✗'}`);

  expect(actual, `final chips conserved (expected ${TOTAL})`).toBe(TOTAL);
  expect(snap.bots[0].chips, 'Bot A lost chips by folding').toBeLessThan(BOT_A_CHIPS);
  expect(snap.bots[1].chips, 'Bot B won the pot').toBeGreaterThan(BOT_B_CHIPS);
});

// ── 3W-02: Bot A calls when re-prompted ──────────────────────────────────────

test('3W-02 · 3-way: Bot A calls → Bot B 3-bets → Bot A calls (re-prompt) → conservation', async ({ page }) => {
  const PLAYER_CHIPS = 100_000;
  const BOT_A_CHIPS  = 500_000;
  const BOT_B_CHIPS  = 500_000;
  const TOTAL        = PLAYER_CHIPS + BOT_A_CHIPS + BOT_B_CHIPS;

  await page.addInitScript(() => {
    delete window.__POKER_LAST_RESULT__;
    localStorage.removeItem('poker-trainer-botpractice-chips');
    localStorage.setItem('poker-trainer-tab', 'bots');
    window.__POKER_TEST_OVERRIDES__ = {
      botNeverBet: true,
      botCall: true,
      chips: [500_000, 500_000],
    };
  });
  await page.addInitScript(() => {
    localStorage.setItem('poker-trainer-botpractice-chips', JSON.stringify({ player: 100_000 }));
  });

  await page.goto('/');
  await goToBots(page);
  await startGame(page, { botCount: 2 });

  await waitForMyTurn(page);

  // ARM SEQ after preflop — entries apply only to handleRaise's loop.
  //   [0] Bot A → CALL player's raise
  //   [1] Bot B → RAISE (3-bet)
  //   [2] Bot A → CALL the 3-bet (re-prompted)
  await page.evaluate(() => {
    delete window.__POKER_TEST_OVERRIDES__.botCall;
    window.__POKER_TEST_OVERRIDES__.botSeq = ['call', 'raise', 'call'];
  });

  await openRaiseAndPick(page, '3×');

  // Bot A calls, Bot B 3-bets; the player is prompted next (facing the 3-bet).
  await waitForMyTurn(page);
  const stateAfterSeq = await page.evaluate(() => window.__POKER_STATE__);
  const { bots, toCall, tableBet, pot, playerChips } = stateAfterSeq;

  console.log(`\n3W-02 · After sequence: tableBet=${tableBet}, toCall=${toCall}, pot=${pot}`);
  console.log(`  Bot A (SB/idx0): folded=${bots[0].folded}, streetBet=${bots[0].streetBet}, chips=${bots[0].chips}`);
  console.log(`  Bot B (BB/idx1): folded=${bots[1].folded}, streetBet=${bots[1].streetBet}, chips=${bots[1].chips}`);

  // ── After the 3-bet the player (BTN) acts before Bot A (SB) ──────────────────
  const seqAtPrompt = await page.evaluate(() => window.__POKER_TEST_OVERRIDES__?.botSeq?.length ?? -1);
  console.log(`  SEQ remaining at player prompt: ${seqAtPrompt} (expected 1 → Bot A not yet re-prompted)`);
  expect(seqAtPrompt, 'player acts on the 3-bet before Bot A is re-prompted').toBe(1);
  expect(bots[0].folded, 'Bot A is still in').toBe(false);
  expect(bots[0].streetBet, 'Bot A has only called the original raise').toBe(3000);
  expect(bots[1].folded, 'Bot B (3-better) must still be active').toBe(false);
  expect(bots[1].streetBet, 'Bot B raised above the player raise level').toBeGreaterThan(3000);
  expect(toCall, 'player faces the 3-bet (toCall > 0)').toBeGreaterThan(0);
  // The betting round is NOT closed: player's streetBet < tableBet.
  expect(stateAfterSeq.playerStreetBet, 'player has not yet matched the 3-bet').toBeLessThan(tableBet);

  // ── Interim conservation ─────────────────────────────────────────────────────
  const interimTotal = playerChips + bots.reduce((s, b) => s + b.chips, 0) + pot;
  console.log(`  Interim total: $${interimTotal.toLocaleString()} (expected $${TOTAL.toLocaleString()})`);
  expect(interimTotal, 'chips conserved after full action sequence').toBe(TOTAL);

  // ── Player calls → Bot A is re-prompted and calls → three-way flop ──────────
  const threeBet = bots[1].streetBet;
  await page.locator('[data-testid="main-action-buttons"]').locator('button', { hasText: 'Call' }).click();
  await page.waitForFunction(() => window.__POKER_STATE__?.phase === 'flop', null, { timeout: 15_000 });
  await waitForMyTurn(page);
  const flopState = await page.evaluate(() => window.__POKER_STATE__);
  const seqRemaining = await page.evaluate(() => window.__POKER_TEST_OVERRIDES__?.botSeq?.length ?? -1);
  console.log(`  SEQ remaining after player call: ${seqRemaining} (expected 0 → Bot A was re-prompted)`);
  expect(seqRemaining, 'all 3 SEQ entries consumed → Bot A was re-prompted').toBe(0);
  expect(flopState.bots[0].folded, 'Bot A called the re-prompt').toBe(false);
  expect(flopState.bots[1].folded, 'Bot B still in').toBe(false);
  // Each of the three put the 3-bet in preflop.
  expect(flopState.pot, 'pot holds three 3-bets').toBe(threeBet * 3);
  const flopTotal = flopState.playerChips + flopState.bots.reduce((s, b) => s + b.chips, 0) + flopState.pot;
  expect(flopTotal, 'chips conserved going to the flop').toBe(TOTAL);

  // ── Player folds on the flop → 2-bot showdown; conservation must hold ──────
  const ts = Date.now();
  await page.locator('[data-testid="main-action-buttons"]').locator('button', { hasText: 'Fold' }).click();

  const snap   = await waitForHandResult(page, ts);
  const actual = totalChips(snap);
  console.log(`  Final total: $${actual.toLocaleString()}`);
  console.log(`  ${actual === TOTAL ? 'PASS ✓' : 'FAIL ✗'}`);

  expect(actual, `final chips conserved (expected ${TOTAL})`).toBe(TOTAL);
  expect(snap.playerChips, 'player lost chips by folding').toBeLessThan(PLAYER_CHIPS);
  expect(
    snap.bots[0].chips + snap.bots[1].chips,
    'bots combined gained what player lost'
  ).toBeGreaterThan(BOT_A_CHIPS + BOT_B_CHIPS);
});
