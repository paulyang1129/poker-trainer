/**
 * realtime-smoke.spec.js — Production-timing smoke tests
 *
 * Runs at REAL timing (no botActionDelay, commitResultDelay, or nextHandDelay overrides).
 * Covers the timing-sensitive bug classes fixed in this codebase:
 *
 *   RT-01: Full hand to showdown at real 420ms bot delays — chip-linger invariants
 *   RT-02: Fold double-action race (Bug E) — heroFolding guard at real timing
 *   RT-03: Hand-to-hand transition at real 600ms result delay — no chip artifacts
 *
 * Run individually:  npx playwright test tests/e2e/realtime-smoke.spec.js
 * Tag filter:        npx playwright test --grep @realtime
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

async function waitForMyTurn(page, timeout = 20_000) {
  const fold = page.locator('[data-testid="main-action-buttons"]').locator('button', { hasText: 'Fold' });
  await expect(fold).toBeEnabled({ timeout });
}

async function doCallOrCheck(page) {
  const main = page.locator('[data-testid="main-action-buttons"]');
  const callBtn  = main.locator('button', { hasText: 'Call' });
  const checkBtn = main.locator('button', { hasText: 'Check' });
  if (await callBtn.isVisible()) await callBtn.click();
  else await checkBtn.click();
}

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    delete window.__POKER_TEST_OVERRIDES__;
    delete window.__POKER_LAST_RESULT__;
    localStorage.removeItem('poker-trainer-botpractice-chips');
    localStorage.setItem('poker-trainer-tab', 'bots');
  });
});

// ─── RT-01: Full hand to showdown at real 420ms bot delays ───────────────────
//
// With botCall=true and NO timing overrides the bot takes the real 420ms per
// action. The chip-linger fix (380ms clear for playerBetAnim) must beat that
// 420ms window so no stale bet-chip elements survive into the next street.

test('RT-01 · full hand to showdown at real bot timing — chip-linger invariants @realtime', async ({ page }) => {
  test.setTimeout(30_000);
  await page.addInitScript(() => {
    window.__POKER_TEST_OVERRIDES__ = { botCall: true };
  });
  await goToBots(page);
  await startGame(page, 1); // HU — simplest path through all streets

  // ── Preflop ──
  await waitForMyTurn(page);
  expect((await gs(page)).phase).toBe('preflop');
  await doCallOrCheck(page);

  // ── Flop: assert bet-chip cleared before next street starts ──
  await waitFor(page, () => {
    const s = window.__POKER_STATE__;
    return s?.phase === 'flop' || s?.phase === 'result';
  }, 15_000);
  let s = await gs(page);
  if (s.phase === 'result') return; // hand ended preflop (BB check-wins), nothing to assert
  expect(s.phase).toBe('flop');
  // Wait for the 380ms playerBetAnim clear timer to fire (may have started before flop).
  // Poll until null rather than fixed delay so the test is both safe and precise.
  await waitFor(page, () => !window.__POKER_STATE__?.playerBetAnim, 2_000);
  let cs = await gs(page);
  expect(cs.playerBetAnim,    'RT-01 flop: playerBetAnim').toBeNull();
  await expect(page.locator('[data-testid="player-bet-anim"]')).not.toBeAttached({ timeout: 200 });
  for (const bot of cs.bots) {
    expect(bot.streetBet, `RT-01 flop: bot ${bot.name} streetBet`).toBe(0);
    await expect(page.locator(`[data-testid="bet-chip-${bot.id}"]`)).not.toBeAttached({ timeout: 100 });
  }

  // ── Flop action → Turn ──
  await waitForMyTurn(page);
  await doCallOrCheck(page);
  await waitFor(page, () => {
    const s = window.__POKER_STATE__;
    return s?.phase === 'turn' || s?.phase === 'result';
  }, 15_000);
  s = await gs(page);
  if (s.phase === 'result') return;
  expect(s.phase).toBe('turn');
  await waitFor(page, () => !window.__POKER_STATE__?.playerBetAnim, 2_000);
  cs = await gs(page);
  expect(cs.playerBetAnim, 'RT-01 turn: playerBetAnim').toBeNull();
  await expect(page.locator('[data-testid="player-bet-anim"]')).not.toBeAttached({ timeout: 200 });
  for (const bot of cs.bots) {
    expect(bot.streetBet, `RT-01 turn: bot ${bot.name} streetBet`).toBe(0);
    await expect(page.locator(`[data-testid="bet-chip-${bot.id}"]`)).not.toBeAttached({ timeout: 100 });
  }

  // ── Turn action → River ──
  await waitForMyTurn(page);
  await doCallOrCheck(page);
  await waitFor(page, () => {
    const s = window.__POKER_STATE__;
    return s?.phase === 'river' || s?.phase === 'result';
  }, 15_000);
  s = await gs(page);
  if (s.phase === 'result') return;
  expect(s.phase).toBe('river');
  await waitFor(page, () => !window.__POKER_STATE__?.playerBetAnim, 2_000);
  cs = await gs(page);
  expect(cs.playerBetAnim, 'RT-01 river: playerBetAnim').toBeNull();
  await expect(page.locator('[data-testid="player-bet-anim"]')).not.toBeAttached({ timeout: 200 });
  for (const bot of cs.bots) {
    expect(bot.streetBet, `RT-01 river: bot ${bot.name} streetBet`).toBe(0);
    await expect(page.locator(`[data-testid="bet-chip-${bot.id}"]`)).not.toBeAttached({ timeout: 100 });
  }

  // ── River action → Result ──
  await waitForMyTurn(page);
  await doCallOrCheck(page);
  await waitFor(page, () => window.__POKER_STATE__?.phase === 'result', 15_000);
  cs = await gs(page);
  expect(cs.playerBetAnim,    'RT-01 result: playerBetAnim').toBeNull();
  expect(cs.playerStreetBet,  'RT-01 result: playerStreetBet').toBe(0);
  await expect(page.locator('[data-testid="player-bet-anim"]')).not.toBeAttached({ timeout: 200 });
  for (const bot of cs.bots) {
    expect(bot.streetBet, `RT-01 result: bot ${bot.name} streetBet`).toBe(0);
    await expect(page.locator(`[data-testid="bet-chip-${bot.id}"]`)).not.toBeAttached({ timeout: 200 });
  }
});

// ─── RT-02: Fold double-action race (Bug E) ──────────────────────────────────
//
// The heroFolding guard must block a raise that arrives inside the real 370ms
// fold-animation window. Production users can click raise immediately after fold
// (e.g., accidental double-click or keyboard shortcut). With no commitResultDelay
// override the window is the full 370ms — the most dangerous real-world timing.

test('RT-02 · fold double-action race — raise blocked inside heroFolding window @realtime', async ({ page }) => {
  test.setTimeout(20_000);
  await page.addInitScript(() => {
    window.__POKER_TEST_OVERRIDES__ = { botCall: true };
  });
  await goToBots(page);
  await startGame(page, 1);
  await waitForMyTurn(page);
  expect((await gs(page)).phase).toBe('preflop');

  const main     = page.locator('[data-testid="main-action-buttons"]');
  const raiseBtn = main.locator('button', { hasText: /Raise|Bet/ }).last();
  const foldBtn  = main.locator('button', { hasText: 'Fold' });

  const before     = await gs(page);
  // Include pot: posted blinds are already in pot, not in chip counts.
  const startTotal = before.playerChips + before.bots.reduce((s, b) => s + b.chips, 0) + (before.pot ?? 0);

  // Fold click → doEndHand → setHeroFolding(true) scheduled; 370ms → commitResult
  await foldBtn.click();

  // Raise must be disabled within 100ms (React re-render after heroFolding state update)
  await expect(raiseBtn).toBeDisabled({ timeout: 100 });

  // force: true bypasses HTML disabled; React's !isDisabled guard still blocks onAction
  await raiseBtn.click({ force: true });

  // Raise popup must NOT open — the action was swallowed by the guard
  await expect(page.locator('.raise-popup')).not.toBeVisible({ timeout: 200 });

  // Wait for result and verify both the fold committed cleanly and chips balance
  await waitFor(page, () => window.__POKER_STATE__?.phase === 'result', 10_000);
  const rs = await gs(page);
  expect(rs.heroFolding, 'RT-02: heroFolding must be true through result phase').toBe(true);
  const endTotal = rs.playerChips + rs.bots.reduce((s, b) => s + b.chips, 0);
  expect(endTotal, 'RT-02: chip conservation after forced-action attempt').toBe(startTotal);
});

// ─── RT-03: Hand-to-hand transition at real 600ms result delay ───────────────
//
// The 600ms delay between result commit and the next deal (nextHandDelay hook)
// must fire at full production length with no override. This proves the timing
// is not accidentally bypassed and that the state is fully clean when the new
// deal starts.

test('RT-03 · hand-to-hand transition at real 600ms delay — no chip artifacts @realtime', async ({ page }) => {
  test.setTimeout(20_000);
  await page.addInitScript(() => {
    window.__POKER_TEST_OVERRIDES__ = { botCall: true };
  });
  await goToBots(page);
  await startGame(page, 1);
  await waitForMyTurn(page);
  expect((await gs(page)).phase).toBe('preflop');

  // Fold immediately: doEndHand fold path (370ms commitResult) → result → 600ms → preflop
  await page.locator('[data-testid="main-action-buttons"]').locator('button', { hasText: 'Fold' }).click();

  // Record timestamp when result phase is first detected
  await waitFor(page, () => window.__POKER_STATE__?.phase === 'result', 10_000);
  const resultTs = Date.now();

  // Wait for next preflop and measure elapsed time from result
  await waitFor(page, () => window.__POKER_STATE__?.phase === 'preflop', 10_000);
  const elapsed = Date.now() - resultTs;

  // Real 600ms delay: must be >= 500ms (100ms tolerance for polling overhead)
  expect(elapsed, `RT-03: transition took ${elapsed}ms — expected ≥ 500ms (real 600ms delay)`).toBeGreaterThanOrEqual(500);

  // Settle briefly then assert clean state — no artifacts from the previous hand
  await page.waitForTimeout(150);
  const ns = await gs(page);
  expect(ns.phase).toBe('preflop');
  // playerBetAnim and result are the only state that can carry from a previous hand.
  // bots' streetBet reflects freshly posted blinds, not a prior-hand artifact.
  expect(ns.playerBetAnim, 'RT-03: no stale playerBetAnim in new deal').toBeNull();
  expect(ns.result,        'RT-03: result must be null in new deal').toBeNull();
  await expect(page.locator('[data-testid="player-bet-anim"]')).not.toBeAttached({ timeout: 200 });
});

// ─── RT-04: Full hand with 2 bots at real timing — no animation elements survive ─
//
// 2-bot game at production timing (no overrides) so sequential bot animations fire.
// At every street boundary: opp-bet-anim, player-bet-anim, and all bet-chip-{id}
// elements must be absent (they're cleared by captureOutgoingBets/advanceToStreet).
// This exercises the botBetAnim id-guard path (bots bet at ~420ms apart) and
// verifies no chip elements orphan across the street or hand boundary.

test('RT-04 · 2-bot hand at real timing — no animation elements survive street/hand boundary @realtime', async ({ page }) => {
  test.setTimeout(60_000);
  await page.addInitScript(() => {
    window.__POKER_TEST_OVERRIDES__ = { botCall: true }; // all bots call → reaches showdown
  });
  await goToBots(page);
  await startGame(page, 2); // 2 bots → sequential animations when they both act

  async function assertNoAnimElements(label) {
    await expect(page.locator('[data-testid="opp-bet-anim"]')).not.toBeAttached({ timeout: 500 });
    await expect(page.locator('[data-testid="player-bet-anim"]')).not.toBeAttached({ timeout: 200 });
    const cs = await gs(page);
    expect(cs.botBetAnim,   `${label}: botBetAnim`).toBeNull();
    expect(cs.playerBetAnim, `${label}: playerBetAnim`).toBeNull();
    for (const bot of cs.bots) {
      expect(bot.streetBet, `${label}: bot ${bot.name} streetBet at street start`).toBe(0);
      await expect(page.locator(`[data-testid="bet-chip-${bot.id}"]`)).not.toBeAttached({ timeout: 200 });
    }
  }

  // ── Preflop ──
  await waitForMyTurn(page);
  expect((await gs(page)).phase).toBe('preflop');
  await doCallOrCheck(page);

  // ── Flop boundary ──
  await waitFor(page, () => {
    const s = window.__POKER_STATE__;
    return s?.phase === 'flop' || s?.phase === 'result';
  }, 20_000);
  let s = await gs(page);
  if (s.phase === 'result') return;
  expect(s.phase).toBe('flop');
  // Poll until playerBetAnim and botBetAnim are both clear (380ms / 820ms timers)
  await waitFor(page, () => !window.__POKER_STATE__?.playerBetAnim && !window.__POKER_STATE__?.botBetAnim, 3_000);
  await assertNoAnimElements('RT-04 flop');

  await waitForMyTurn(page, 20_000);
  await doCallOrCheck(page);

  // ── Turn boundary ──
  await waitFor(page, () => {
    const s = window.__POKER_STATE__;
    return s?.phase === 'turn' || s?.phase === 'result';
  }, 20_000);
  s = await gs(page);
  if (s.phase === 'result') return;
  expect(s.phase).toBe('turn');
  await waitFor(page, () => !window.__POKER_STATE__?.playerBetAnim && !window.__POKER_STATE__?.botBetAnim, 3_000);
  await assertNoAnimElements('RT-04 turn');

  await waitForMyTurn(page, 20_000);
  await doCallOrCheck(page);

  // ── River boundary ──
  await waitFor(page, () => {
    const s = window.__POKER_STATE__;
    return s?.phase === 'river' || s?.phase === 'result';
  }, 20_000);
  s = await gs(page);
  if (s.phase === 'result') return;
  expect(s.phase).toBe('river');
  await waitFor(page, () => !window.__POKER_STATE__?.playerBetAnim && !window.__POKER_STATE__?.botBetAnim, 3_000);
  await assertNoAnimElements('RT-04 river');

  await waitForMyTurn(page, 20_000);
  await doCallOrCheck(page);

  // ── Result boundary ──
  await waitFor(page, () => window.__POKER_STATE__?.phase === 'result', 15_000);
  await waitFor(page, () => !window.__POKER_STATE__?.potWinAnim, 2_000);
  const rs = await gs(page);
  expect(rs.botBetAnim,    'RT-04 result: botBetAnim').toBeNull();
  expect(rs.playerBetAnim, 'RT-04 result: playerBetAnim').toBeNull();
  await expect(page.locator('[data-testid="opp-bet-anim"]')).not.toBeAttached({ timeout: 200 });
  await expect(page.locator('[data-testid="player-bet-anim"]')).not.toBeAttached({ timeout: 200 });
});
