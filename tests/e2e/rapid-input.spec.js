/**
 * rapid-input.spec.js — Test 13
 *
 * Exercises the chip animation cleanup paths under rapid player input:
 *
 *   13A — fold while bot bet animation in flight → captureOutgoingBets (on fold path
 *         we skip collect, but doEndHand clears botBetAnim) → no orphaned opp-bet-anim
 *   13B — fold immediately after botActing clears (animation still in 820ms window) →
 *         commitResult cleanup + dealHand setBotBetAnim(null) → clean next deal
 */
import { test, expect } from '@playwright/test';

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
  await page.waitForFunction(() => !window.__POKER_STATE__?.botActing, null, { timeout });
}

// ─── 13A: fold while opp-bet-anim is in flight ───────────────────────────────
//
// botActionDelay:200 → animation enabled (≥100ms threshold).
// bot3Bet guarantees the bot bets in response to a player raise.
// Sequence:
//   player raises → bot responds (animation starts, botActing→false at ~200ms)
//   player can now act (fold button enabled) while bot animation is still in 820ms window
//   fold → doEndHand → captureOutgoingBets skipped (playerFolded), but setBotBetAnim(null)
//          fires in dealHand shortly after → next preflop has no orphan

test('13A — fold during bot bet animation window: no orphaned opp-bet-anim', async ({ page }) => {
  test.setTimeout(30_000);
  await page.addInitScript(() => {
    localStorage.removeItem('poker-trainer-botpractice-chips');
    localStorage.setItem('poker-trainer-tab', 'bots');
    window.__POKER_TEST_OVERRIDES__ = {
      botActionDelay: 200, // ≥100ms → animation fires
      bot3Bet: true,       // bot always bets in response to player raise
      botNeverBet: true,   // prevents bot opening so player acts first
      commitResultDelay: 0,
      nextHandDelay: 200,
    };
  });
  await page.goto('/');
  await goToBots(page);
  await startGame(page, 1);
  await waitForMyTurn(page);
  expect((await gs(page)).phase).toBe('preflop');

  const startState = await gs(page);
  const startTotal = startState.playerChips + startState.bots.reduce((s, b) => s + b.chips, 0)
    + (startState.pot ?? 0);

  // Raise → bot responds with a bet (animation fires, takes 200ms)
  const main = page.locator('[data-testid="main-action-buttons"]');
  await main.locator('button', { hasText: /Raise|Bet/ }).last().click();
  await page.locator('.raise-popup .grid button').first().click();

  // Wait for bot to finish acting (botActing→false) but animation still running (~820ms window)
  await waitFor(page, () => !window.__POKER_STATE__?.botActing, 5_000);

  // Fold immediately — animation may still be in flight
  const foldBtn = main.locator('button', { hasText: 'Fold' });
  await expect(foldBtn).toBeEnabled({ timeout: 3_000 });
  await foldBtn.click();

  // Wait for result
  await waitFor(page, () => window.__POKER_STATE__?.phase === 'result', 8_000);

  // No orphaned animation elements
  await expect(page.locator('[data-testid="opp-bet-anim"]')).not.toBeAttached({ timeout: 300 });
  await expect(page.locator('[data-testid="player-bet-anim"]')).not.toBeAttached({ timeout: 200 });

  // Chip conservation
  const rs = await gs(page);
  const endTotal = rs.playerChips + rs.bots.reduce((s, b) => s + b.chips, 0);
  expect(endTotal, '13A: chip conservation').toBe(startTotal);
});

// ─── 13B: next deal clean after rapid fold during bot animation window ────────
//
// Verifies that the NEXT hand starts with no stale botBetAnim — the dealHand
// setBotBetAnim(null) force-clear covers the case where the 820ms timeout
// hasn't fired by the time the next deal starts.

test('13B — next deal is clean after fold during bot animation window', async ({ page }) => {
  test.setTimeout(30_000);
  await page.addInitScript(() => {
    localStorage.removeItem('poker-trainer-botpractice-chips');
    localStorage.setItem('poker-trainer-tab', 'bots');
    window.__POKER_TEST_OVERRIDES__ = {
      botActionDelay: 200,
      bot3Bet: true,
      botNeverBet: true,
      commitResultDelay: 0,
      nextHandDelay: 100,
    };
  });
  await page.goto('/');
  await goToBots(page);
  await startGame(page, 1);
  await waitForMyTurn(page);

  // Raise → bot bets → immediately fold during animation window
  const main = page.locator('[data-testid="main-action-buttons"]');
  await main.locator('button', { hasText: /Raise|Bet/ }).last().click();
  await page.locator('.raise-popup .grid button').first().click();
  await waitFor(page, () => !window.__POKER_STATE__?.botActing, 5_000);
  const foldBtn = main.locator('button', { hasText: 'Fold' });
  await expect(foldBtn).toBeEnabled({ timeout: 3_000 });
  await foldBtn.click();

  // Wait for next preflop — check immediately (no wait) so we read state BEFORE
  // the new deal's own preflop bot-reveal animation starts (botActionDelay:200ms window).
  await waitFor(page, () => window.__POKER_STATE__?.phase === 'preflop', 10_000);

  // New deal must have no stale animation elements from the previous hand.
  // opp-bet-anim absence is checked with a short timeout; botBetAnim state is synchronous.
  await expect(page.locator('[data-testid="opp-bet-anim"]')).not.toBeAttached({ timeout: 100 });
  await expect(page.locator('[data-testid="player-bet-anim"]')).not.toBeAttached({ timeout: 100 });
  const ns = await gs(page);
  expect(ns.botBetAnim, '13B: botBetAnim null at new deal start').toBeNull();
  expect(ns.playerBetAnim, '13B: playerBetAnim null at new deal start').toBeNull();
});
