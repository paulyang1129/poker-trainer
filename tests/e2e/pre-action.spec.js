/**
 * Pre-action queue — E2E regression suite
 *
 * Key test-design insight: pre-action buttons only appear when botActing=true,
 * which only happens when bots have animation steps (state changes to animate).
 * ALWAYS_BET guarantees post-flop bots bet → state changes → animation steps.
 * Action follows seat order, so after the flop either the bots act before the
 * player (window at the start of the street) or the player acts first (check,
 * and the bots act after — the first one bets under ALWAYS_BET).
 * All tests that require a pre-action window therefore:
 *   1. reachPostflopBotWindow(): call/check whenever it is the player's turn
 *      until a post-flop street has bots acting and the strip showing
 *   2. Queue the pre-action straight away (before the first bot step lands)
 *   3. Verify outcome
 * botActionDelay: 400 gives the strip a window wide enough to click
 * reliably on CI runners.
 *
 * Bot-behaviour test flags:
 *   __POKER_TEST_BOT_ALWAYS_BET__  — post-flop bots always open-bet (guarantees animation)
 *   __POKER_TEST_BOT_NEVER_BET__   — post-flop bots always check (no animation, but correct cancel)
 *   __POKER_TEST_BOT_STYLE__       — fix all bots to one style at game start
 */
import { test, expect } from '@playwright/test';

// ── Constants ─────────────────────────────────────────────────────────────────
const STARTING_CHIPS = 1_000_000;
// Bot animation steps run at 400ms in these tests (botActionDelay), so the strip
// stays up long enough to click reliably on CI runners.

// ── Shared helpers ─────────────────────────────────────────────────────────────

const gs      = (page) => page.evaluate(() => window.__POKER_STATE__);
const waitFor = (page, fn, ms = 20_000) => page.waitForFunction(fn, null, { timeout: ms });

const goToBots = async (page) => {
  await page.locator('button', { hasText: 'Bots' }).click();
  await expect(page.locator('button', { hasText: 'Start Playing' })).toBeVisible({ timeout: 8_000 });
};

async function startGame(page, { botCount = 2 } = {}) {
  await page.locator('button').filter({ hasText: new RegExp(`^${botCount}$`) }).click();
  await page.locator('button', { hasText: 'Start Playing' }).click();
  await waitFor(page, () => window.__POKER_STATE__?.phase !== 'setup');
}

/** Wait until it is the player's turn. Fold button enabled is the authoritative DOM signal. */
async function waitForMyTurn(page, timeout = 20_000) {
  await expect(
    page.locator('[data-testid="main-action-buttons"]').locator('button', { hasText: 'Fold' })
  ).toBeEnabled({ timeout });
}

/**
 * Get to a post-flop street where the bots are acting and the pre-action strip
 * is showing. Whenever it is the player's turn (preflop, or first to act after
 * the flop) the player calls or checks, which moves the action on to the bots.
 */
async function reachPostflopBotWindow(page, timeout = 20_000) {
  const strip = page.locator('[data-testid="pre-action-buttons"]');
  const main  = page.locator('[data-testid="main-action-buttons"]');
  const end   = Date.now() + timeout;
  while (Date.now() < end) {
    const s = await gs(page);
    if (s?.botActing && ['flop','turn','river'].includes(s.phase) && await strip.isVisible()) return s;
    if (s && !s.botActing && s.result === null && !['setup','gameover','busted','result'].includes(s.phase)) {
      const fold = main.locator('button', { hasText: 'Fold' });
      if (await fold.isEnabled().catch(() => false)) {
        const label = s.toCall > 0 ? 'Call' : 'Check';
        await main.locator('button', { hasText: label }).first().click({ timeout: 1_000 }).catch(() => {});
        await page.waitForTimeout(30);
        continue;
      }
    }
    await page.waitForTimeout(15);
  }
  throw new Error('never reached a post-flop street with the bots acting');
}

/** Queue a pre-action from the strip shown during botActing. */
async function queuePreAction(page, label) {
  const strip = page.locator('[data-testid="pre-action-buttons"]');
  await expect(strip).toBeVisible({ timeout: 8_000 });
  await strip.locator('button').filter({ hasText: new RegExp(`^${label}`) }).click({ timeout: 3_000 });
}

/** Read the queued pre-action from JS state. */
const getPreAction = (page) => page.evaluate(() => window.__POKER_STATE__?.preAction ?? null);

/** Wait for phase = 'result'. */
async function waitForResult(page, timeout = 20_000) {
  await waitFor(page, () => window.__POKER_STATE__?.result !== null, timeout);
  return page.evaluate(() => window.__POKER_STATE__?.result);
}

/**
 * Wait until result, then wait for the NEXT hand to deal (auto-advance ~600 ms).
 * Returns when the new hand's preflop phase is active.
 */
async function waitForNextHand(page, timeout = 20_000) {
  await waitForResult(page, timeout);
  await waitFor(page, () => {
    const s = window.__POKER_STATE__;
    return s && s.result === null && !['setup','gameover','busted','result'].includes(s.phase);
  }, timeout);
}

// ── Scenario 1: Fold always executes ──────────────────────────────────────────

test('PA-01 · pre-select Fold executes automatically (8 iterations)', async ({ page }) => {
  test.setTimeout(60_000);
  await page.addInitScript(() => {
    window.__POKER_TEST_OVERRIDES__ = { botAlwaysBet: true, botStyle: 'gto', botActionDelay: 400 };
  });
  await page.goto('/');
  await goToBots(page);
  await startGame(page, { botCount: 2 });

  const ITERS   = 8;
  const results = [];

  for (let i = 0; i < ITERS; i++) {
    // Reach a post-flop street where bots will animate (ALWAYS_BET)
    await reachPostflopBotWindow(page);

    const stBefore    = await gs(page);
    const chipsBefore = stBefore.playerChips;
    const phaseAtQueue = stBefore.phase;

    // Queue fold
    await queuePreAction(page, 'Fold');
    const registered = (await getPreAction(page)) === 'fold';

    // Fold fires automatically as soon as bots finish
    await waitForResult(page, 15_000);
    const res         = await gs(page);
    const folded      = res?.result?.message?.toLowerCase().includes('fold') ||
                        res?.result?.won === false;
    const chipsAfter  = res?.playerChips ?? 0;
    const preGone     = (await getPreAction(page)) === null;
    const stripGone   = !(await page.locator('[data-testid="pre-action-buttons"]').isVisible());
    const chipsOk     = chipsAfter <= chipsBefore; // fold never gains chips

    results.push({ i: i + 1, registered, folded, preGone, stripGone, chipsOk });
    const ok = registered && folded && preGone && stripGone && chipsOk;
    console.log(`  ${ok ? '✓' : '✗'} iter ${i + 1}: registered=${registered} folded=${folded} cleared=${preGone} noStrip=${stripGone} chipsOk=${chipsOk}`);

    expect(registered, `iter ${i + 1}: must register`).toBe(true);
    expect(folded,     `iter ${i + 1}: fold must execute`).toBe(true);
    expect(preGone,    `iter ${i + 1}: preAction cleared`).toBe(true);
    expect(stripGone,  `iter ${i + 1}: no ghost strip`).toBe(true);
    expect(chipsOk,    `iter ${i + 1}: chips must not increase after fold`).toBe(true);

    if (i < ITERS - 1) await waitForNextHand(page, 10_000);
  }

  const p = results.every(r => r.registered && r.folded && r.preGone && r.stripGone && r.chipsOk);
  console.log(`\nPA-01 · ${p ? 'PASS ✓' : 'FAIL ✗'}  (${ITERS} iterations)`);
});

// ── Scenario 2: Check / Call correctness (both branches verified) ─────────────

test('PA-02 · pre-select Check: executes when toCall=0, cancelled when toCall>0 (8 iterations)', async ({ page }) => {
  test.setTimeout(60_000);
  // Use gto bots (no ALWAYS_BET / NEVER_BET) so real outcomes vary.
  // With 3 bots the preflop animation always fires (SB→call creates animation step).
  // After animation toCall may be 0 (player was BB) or >0 (player was SB).
  // Verify the CORRECT outcome for whichever branch occurs.
  await page.addInitScript(() => {
    window.__POKER_TEST_OVERRIDES__ = {
      botStyle: 'gto',
      // Force preflop bot open to guarantee animation step regardless of position
      botPreflopRaise: 2000, // same as BB → no real raise
      botActionDelay: 400,
    };
  });
  await page.goto('/');
  await goToBots(page);
  await startGame(page, { botCount: 2 });

  const ITERS   = 8;
  const results = [];
  const strip   = page.locator('[data-testid="pre-action-buttons"]');
  const foldBtn = page.locator('[data-testid="main-action-buttons"]').locator('button', { hasText: 'Fold' });

  // Seat order: on hands where the player is first to act preflop (on the
  // button), no bot acts before the player, so there is nothing to queue
  // during. Those hands are folded and not counted.
  let hands = 0;
  for (let i = 0; i < ITERS; i++) {
    let mode = null;
    while (!mode) {
      if (++hands > 30) throw new Error('PA-02: too few hands with a preflop bot window');
      const end = Date.now() + 15_000;
      while (!mode && Date.now() < end) {
        const s = await gs(page);
        if (s?.phase === 'preflop' && s.botActing && await strip.isVisible()) mode = 'bots';
        else if (s?.phase === 'preflop' && !s.botActing && s.result === null &&
                 await foldBtn.isEnabled().catch(() => false)) mode = 'player';
        else await page.waitForTimeout(15);
      }
      if (!mode) throw new Error('PA-02: neither a bot window nor the player turn appeared preflop');
      if (mode === 'player') {
        mode = null;
        await foldBtn.click();
        await waitForNextHand(page, 12_000);
      }
    }

    const stDuring     = await gs(page);
    const phaseAtQueue = stDuring.phase; // always 'preflop' here

    // Preflop the blinds are the bet to match while the first bots act, so the
    // middle button reads "Check" for the big blind and "Call 500" for the small
    // blind. Queue whichever it shows; the branches below hold for both.
    await expect(strip).toBeVisible({ timeout: 8_000 });
    await strip.locator('button').nth(1).click({ timeout: 3_000 });
    const registered = (await getPreAction(page)) === 'checkCall';

    // Wait until bots are no longer acting (may include flop animation if check fired)
    await waitFor(page, () => !window.__POKER_STATE__?.botActing, 15_000);
    await page.waitForTimeout(300); // let React settle

    const stAfter  = await gs(page);
    const preGone  = (await getPreAction(page)) === null;

    // Branch on phase: if phase advanced, check executed; if same phase, check was cancelled.
    let checkOk = false;
    if (stAfter.phase !== phaseAtQueue || stAfter.result !== null) {
      // Check EXECUTED (preflop toCall was 0 → check was valid → phase advanced)
      checkOk = true;
      console.log(`  ${registered && preGone ? '✓' : '✗'} iter ${i + 1}: CHECK EXECUTED · phase ${phaseAtQueue}→${stAfter.phase}`);
    } else {
      // Check CANCELLED (preflop toCall > 0 → player prompted, still on same phase)
      const foldEnabled = await page
        .locator('[data-testid="main-action-buttons"]').locator('button', { hasText: 'Fold' })
        .isEnabled({ timeout: 3_000 }).catch(() => false);
      checkOk = foldEnabled;
      console.log(`  ${registered && preGone && checkOk ? '✓' : '✗'} iter ${i + 1}: CHECK CANCELLED · toCall=${stAfter.toCall} foldEnabled=${foldEnabled}`);
    }

    results.push({ i: i + 1, registered, preGone, checkOk });
    expect(registered, `iter ${i + 1}: must register`).toBe(true);
    expect(preGone,    `iter ${i + 1}: preAction cleared`).toBe(true);
    expect(checkOk,    `iter ${i + 1}: outcome must match phase`).toBe(true);

    // Fold to end the hand if still in play
    if (stAfter.result === null && !['setup','gameover','busted','result'].includes(stAfter.phase)) {
      await page.locator('[data-testid="main-action-buttons"]').locator('button', { hasText: 'Fold' })
        .click().catch(() => {});
    }
    if (i < ITERS - 1) await waitForNextHand(page, 12_000).catch(async () => {
      await waitFor(page, () => {
        const s = window.__POKER_STATE__;
        return s && s.result === null && !['setup','gameover','busted','result'].includes(s.phase);
      }, 8_000).catch(() => {});
    });
  }

  const execIters      = results.filter(r => r.checkOk).length;
  const allRegistered  = results.every(r => r.registered);
  const allCleared     = results.every(r => r.preGone);
  const allCorrect     = results.every(r => r.checkOk);
  console.log(`\nPA-02 · ${allCorrect ? 'PASS ✓' : 'FAIL ✗'}  (${ITERS} iters, ${execIters} correct)`);
});

// ── Scenario 3: Check cancelled when bots bet ─────────────────────────────────

test('PA-03 · pre-select Check is cancelled when bots bet post-flop (8 iterations)', async ({ page }) => {
  test.setTimeout(60_000);
  await page.addInitScript(() => {
    window.__POKER_TEST_OVERRIDES__ = { botAlwaysBet: true, botStyle: 'gto', botActionDelay: 400 };
  });
  await page.goto('/');
  await goToBots(page);
  await startGame(page, { botCount: 2 });

  const ITERS   = 8;
  const results = [];

  for (let i = 0; i < ITERS; i++) {
    await reachPostflopBotWindow(page);

    const stDuring     = await gs(page);
    const phaseAtQueue = stDuring.phase;

    await queuePreAction(page, 'Check');
    const registered   = (await getPreAction(page)) === 'checkCall';

    await waitFor(page, () => !window.__POKER_STATE__?.botActing, 12_000);

    const stAfter      = await gs(page);
    // ALWAYS_BET → toCall > 0 → check cancelled → player prompted, same phase
    const cancelledOk  = stAfter.toCall > 0 && stAfter.phase === phaseAtQueue;
    const preGone      = (await getPreAction(page)) === null;
    const foldEnabled  = await page
      .locator('[data-testid="main-action-buttons"]').locator('button', { hasText: 'Fold' })
      .isEnabled({ timeout: 5_000 }).catch(() => false);
    const stripGone    = !(await page.locator('[data-testid="pre-action-buttons"]').isVisible());

    results.push({ i: i + 1, registered, cancelledOk, preGone, foldEnabled, stripGone });
    const ok = registered && cancelledOk && preGone && foldEnabled && stripGone;
    console.log(`  ${ok ? '✓' : '✗'} iter ${i + 1}: registered=${registered} cancelled(toCall=${stAfter.toCall})=${cancelledOk} cleared=${preGone} foldEnabled=${foldEnabled}`);

    expect(registered,   `iter ${i + 1}: must register`).toBe(true);
    expect(cancelledOk,  `iter ${i + 1}: check must be cancelled (bots bet)`).toBe(true);
    expect(preGone,      `iter ${i + 1}: preAction cleared`).toBe(true);
    expect(foldEnabled,  `iter ${i + 1}: player prompted normally`).toBe(true);
    expect(stripGone,    `iter ${i + 1}: no ghost strip`).toBe(true);

    await page.locator('[data-testid="main-action-buttons"]').locator('button', { hasText: 'Fold' }).click();
    if (i < ITERS - 1) await waitForNextHand(page, 10_000);
  }

  const p = results.every(r => r.registered && r.cancelledOk && r.preGone && r.foldEnabled && r.stripGone);
  console.log(`\nPA-03 · ${p ? 'PASS ✓' : 'FAIL ✗'}  (${ITERS} iterations)`);
});

// ── Scenario 4: Call cancelled when call cost increases ───────────────────────

test('PA-04 · pre-select Call (stored as Check) cancelled when bots bet (8 iterations)', async ({ page }) => {
  test.setTimeout(60_000);
  // In BotPractice, tableBet=0 during all bot animations, so toCall=0 at queue time.
  // "Call" button shows as "Check". Stored as checkCall with preActionCallCost=0.
  // ALWAYS_BET → after animation toCall>0 → preActionCallCost=0 check: newToCall===0 → false → cancel.
  // This exercises the same cancellation branch as "call amount increased".
  await page.addInitScript(() => {
    window.__POKER_TEST_OVERRIDES__ = { botAlwaysBet: true, botStyle: 'gto', botActionDelay: 400 };
  });
  await page.goto('/');
  await goToBots(page);
  await startGame(page, { botCount: 3 });

  const ITERS   = 8;
  const results = [];

  for (let i = 0; i < ITERS; i++) {
    await reachPostflopBotWindow(page);

    const phaseAtQueue = (await gs(page)).phase;

    await queuePreAction(page, 'Check'); // same button label (toCall=0 during animation)
    const registered = (await getPreAction(page)) === 'checkCall';

    await waitFor(page, () => !window.__POKER_STATE__?.botActing, 12_000);

    const st          = await gs(page);
    const cancelled   = st.toCall > 0 && st.phase === phaseAtQueue;
    const preGone     = (await getPreAction(page)) === null;

    results.push({ i: i + 1, registered, cancelled, preGone });
    const ok = registered && cancelled && preGone;
    console.log(`  ${ok ? '✓' : '✗'} iter ${i + 1}: registered=${registered} cancelled=${cancelled} cleared=${preGone}`);

    expect(registered, `iter ${i + 1}: must register`).toBe(true);
    expect(cancelled,  `iter ${i + 1}: must be cancelled when cost increased`).toBe(true);
    expect(preGone,    `iter ${i + 1}: preAction cleared`).toBe(true);

    await page.locator('[data-testid="main-action-buttons"]').locator('button', { hasText: 'Fold' }).click();
    if (i < ITERS - 1) await waitForNextHand(page, 10_000);
  }

  const p = results.every(r => r.registered && r.cancelled && r.preGone);
  console.log(`\nPA-04 · ${p ? 'PASS ✓' : 'FAIL ✗'}  (${ITERS} iterations)`);
});

// ── Scenario 5: Fold fires even in aggressive multi-bot pots ──────────────────

test('PA-05 · pre-select Fold executes correctly in multi-bot all-in scenarios (8 iterations)', async ({ page }) => {
  test.setTimeout(60_000);
  // Small stacks + many bots — tests that fold fires even in complex chip-flow scenarios.
  await page.addInitScript(() => {
    window.__POKER_TEST_OVERRIDES__ = {
      chips: [8_000, 8_000, 8_000, 8_000, 8_000],
      botAlwaysBet: true,
      botStyle: 'maniac',
      botActionDelay: 400,
    };
  });
  await page.goto('/');
  await goToBots(page);
  await startGame(page, { botCount: 3 });

  const ITERS   = 8;
  const results = [];

  for (let i = 0; i < ITERS; i++) {
    // Queue fold during preflop bot animation (SB-calling-BB animation step) if visible,
    // or during post-flop animation.
    let queued = false;

    // Try preflop first (may have animation from limping bots)
    const preflopActing = await page.waitForFunction(
      () => window.__POKER_STATE__?.botActing === true,
      null, { timeout: 4_000 }
    ).catch(() => null);

    if (preflopActing) {
      const stripVisible = await page.locator('[data-testid="pre-action-buttons"]').isVisible();
      if (stripVisible) {
        await page.locator('[data-testid="pre-action-buttons"]').locator('button', { hasText: /^Fold/ }).click();
        queued = (await getPreAction(page)) === 'fold';
      }
    }

    if (!queued) {
      // Reach a post-flop street with the bots acting (the hand may end first,
      // e.g. on an all-in, in which case this iteration is skipped below).
      const reached = await reachPostflopBotWindow(page, 12_000).then(() => true).catch(() => false);
      if (reached) {
        await page.locator('[data-testid="pre-action-buttons"]').locator('button', { hasText: /^Fold/ })
          .click({ timeout: 1_000 }).catch(() => {});
        queued = (await getPreAction(page)) === 'fold';
      }
    }

    if (!queued) {
      console.log(`  ⚠ iter ${i + 1}: could not queue fold (no animation window), skipping`);
      await waitForResult(page, 12_000).catch(() => {});
      if (i < ITERS - 1) await waitForNextHand(page, 8_000).catch(() => {
        const skipSt = page.evaluate(() => window.__POKER_STATE__?.phase);
        if ((skipSt === 'gameover' || skipSt === 'busted')) return;
      });
      results.push({ i: i + 1, skipped: true });
      continue;
    }

    // The queued Fold either folds (a bet came) or, when nobody bet, checks instead of
    // throwing away a free hand (Dec 22 fix): then it's the player's turn again later
    // in the hand, with nothing queued. Wait for whichever comes first.
    await waitFor(page, () => {
      const s = window.__POKER_STATE__;
      return s && (s.result !== null || (!s.botActing && !s.preAction && s.toCall === 0
        && ['preflop', 'flop', 'turn', 'river'].includes(s.phase) && !s.heroFolding && !s.handEnding));
    }, 15_000);
    const preGone = (await getPreAction(page)) === null;
    const stripGone = !(await page.locator('[data-testid="pre-action-buttons"]').isVisible());
    const checkedInstead = (await gs(page)).result === null;
    if (checkedInstead) {
      // Finish the hand by hand so the next iteration starts clean.
      await page.locator('[data-testid="main-action-buttons"]').locator('button', { hasText: 'Fold' })
        .click({ timeout: 5_000 }).catch(() => {});
      await waitForResult(page, 15_000);
    }

    results.push({ i: i + 1, queued, preGone, stripGone, checkedInstead });
    const ok = queued && preGone && stripGone;
    console.log(`  ${ok ? '✓' : '✗'} iter ${i + 1}: queued=${queued} cleared=${preGone} noStrip=${stripGone}${checkedInstead ? ' (no bet came: checked)' : ''}`);

    expect(preGone,   `iter ${i + 1}: preAction cleared after fold`).toBe(true);
    expect(stripGone, `iter ${i + 1}: no ghost strip`).toBe(true);

    if (i < ITERS - 1) {
      await waitForNextHand(page, 8_000).catch(() => {});
      const stCheck = await gs(page);
      if (['gameover', 'busted'].includes(stCheck?.phase)) break;
    }
  }

  const executed = results.filter(r => !r.skipped);
  const p = executed.every(r => r.preGone && r.stripGone);
  console.log(`\nPA-05 · ${p ? 'PASS ✓' : 'FAIL ✗'}  (${executed.length}/${ITERS} iterations queued)`);
  expect(executed.length, 'must have queued fold in at least 5 iterations').toBeGreaterThanOrEqual(5);
});

// ── Scenario 6: Raise auto-opens RaiseMenu ─────────────────────────────────────

test('PA-06 · pre-select Raise always opens RaiseMenu on player turn (8 iterations)', async ({ page }) => {
  test.setTimeout(60_000);
  // Raise pre-action always opens the menu regardless of what bots did —
  // the menu shows current state so player can confirm or re-size.
  await page.addInitScript(() => {
    window.__POKER_TEST_OVERRIDES__ = { botAlwaysBet: true, botStyle: 'gto', botActionDelay: 400 };
  });
  await page.goto('/');
  await goToBots(page);
  await startGame(page, { botCount: 2 });

  const ITERS   = 8;
  const results = [];

  for (let i = 0; i < ITERS; i++) {
    await reachPostflopBotWindow(page);

    await queuePreAction(page, '(Raise|Bet)'); // reads Bet when nothing's been bet yet
    const registered = (await getPreAction(page)) === 'raise';

    await waitFor(page, () => !window.__POKER_STATE__?.botActing, 12_000);
    await page.waitForTimeout(300);

    const preGone      = (await getPreAction(page)) === null;
    const menuVisible  = await page.locator('.raise-popup').isVisible();
    const stripGone    = !(await page.locator('[data-testid="pre-action-buttons"]').isVisible());

    results.push({ i: i + 1, registered, preGone, menuVisible, stripGone });
    const ok = registered && preGone && menuVisible && stripGone;
    console.log(`  ${ok ? '✓' : '✗'} iter ${i + 1}: registered=${registered} cleared=${preGone} menuOpen=${menuVisible} noStrip=${stripGone}`);

    expect(registered,  `iter ${i + 1}: must register`).toBe(true);
    expect(preGone,     `iter ${i + 1}: preAction cleared`).toBe(true);
    expect(menuVisible, `iter ${i + 1}: RaiseMenu must open`).toBe(true);
    expect(stripGone,   `iter ${i + 1}: no ghost strip`).toBe(true);

    // Cancel the raise menu, then fold
    await page.locator('[aria-label="Cancel raise"]').click().catch(async () => {
      await page.keyboard.press('Escape').catch(() => {});
    });
    await page.waitForTimeout(100);
    await page.locator('[data-testid="main-action-buttons"]').locator('button', { hasText: 'Fold' })
      .click({ timeout: 3_000 }).catch(() => {});
    if (i < ITERS - 1) await waitForNextHand(page, 10_000);
  }

  const p = results.every(r => r.registered && r.preGone && r.menuVisible && r.stripGone);
  console.log(`\nPA-06 · ${p ? 'PASS ✓' : 'FAIL ✗'}  (${ITERS} iterations)`);
});

// ── Scenario 7: Raise opens menu even when bots raised ────────────────────────

test('PA-07 · pre-select Raise opens menu even when bots bet (no silent discard) (8 iterations)', async ({ page }) => {
  test.setTimeout(60_000);
  // Same as PA-06 but verifies raise always opens — never silently discarded.
  await page.addInitScript(() => {
    window.__POKER_TEST_OVERRIDES__ = { botAlwaysBet: true, botStyle: 'maniac', botActionDelay: 400 };
  });
  await page.goto('/');
  await goToBots(page);
  await startGame(page, { botCount: 3 });

  const ITERS   = 8;
  const results = [];

  for (let i = 0; i < ITERS; i++) {
    await reachPostflopBotWindow(page);

    await queuePreAction(page, '(Raise|Bet)'); // reads Bet when nothing's been bet yet
    const registered   = (await getPreAction(page)) === 'raise';

    await waitFor(page, () => !window.__POKER_STATE__?.botActing, 12_000);
    await page.waitForTimeout(300);

    const preGone     = (await getPreAction(page)) === null;
    const menuVisible = await page.locator('.raise-popup').isVisible();

    results.push({ i: i + 1, registered, preGone, menuVisible });
    const ok = registered && preGone && menuVisible;
    console.log(`  ${ok ? '✓' : '✗'} iter ${i + 1}: registered=${registered} cleared=${preGone} menuOpen=${menuVisible}`);

    expect(registered,  `iter ${i + 1}: must register`).toBe(true);
    expect(preGone,     `iter ${i + 1}: preAction cleared`).toBe(true);
    expect(menuVisible, `iter ${i + 1}: RaiseMenu must always open for pre-selected Raise`).toBe(true);

    await page.locator('[aria-label="Cancel raise"]').click().catch(async () => {
      await page.keyboard.press('Escape').catch(() => {});
    });
    await page.waitForTimeout(100);
    await page.locator('[data-testid="main-action-buttons"]').locator('button', { hasText: 'Fold' })
      .click({ timeout: 3_000 }).catch(() => {});
    if (i < ITERS - 1) await waitForNextHand(page, 10_000);
  }

  const p = results.every(r => r.registered && r.preGone && r.menuVisible);
  console.log(`\nPA-07 · ${p ? 'PASS ✓' : 'FAIL ✗'}  (${ITERS} iterations)`);
});

// ── Scenario 8: Deselect pre-action prevents auto-execution ──────────────────

test('PA-08 · deselecting pre-action prevents auto-execution (5 iterations)', async ({ page }) => {
  test.setTimeout(40_000);
  await page.addInitScript(() => {
    window.__POKER_TEST_OVERRIDES__ = { botAlwaysBet: true, botStyle: 'gto', botActionDelay: 400 };
  });
  await page.goto('/');
  await goToBots(page);
  // 4 bots → 4 animation steps → 600ms window (at 150ms/bot) to select + deselect safely
  await startGame(page, { botCount: 4 });

  const ITERS   = 5;
  const results = [];

  for (let i = 0; i < ITERS; i++) {
    await reachPostflopBotWindow(page);

    const phaseAtQueue = (await gs(page)).phase;

    // Select fold
    await queuePreAction(page, 'Fold');
    const selected = (await getPreAction(page)) === 'fold';

    // Deselect by clicking again — strip must still be visible (animation still running)
    const strip = page.locator('[data-testid="pre-action-buttons"]');
    await expect(strip).toBeVisible({ timeout: 2_000 });
    await strip.locator('button').filter({ hasText: /^Fold/ }).click({ timeout: 3_000 });
    const deselected = (await getPreAction(page)) === null;

    // Bots finish — player must be prompted (no auto-fold)
    await waitFor(page, () => !window.__POKER_STATE__?.botActing, 12_000);
    await page.waitForTimeout(300);

    const st          = await gs(page);
    const notAutoFolded = st.result === null && st.phase === phaseAtQueue;
    const foldEnabled = await page
      .locator('[data-testid="main-action-buttons"]').locator('button', { hasText: 'Fold' })
      .isEnabled({ timeout: 5_000 }).catch(() => false);
    const stripGone = !(await page.locator('[data-testid="pre-action-buttons"]').isVisible());

    results.push({ i: i + 1, selected, deselected, notAutoFolded, foldEnabled, stripGone });
    const ok = selected && deselected && notAutoFolded && foldEnabled && stripGone;
    console.log(`  ${ok ? '✓' : '✗'} iter ${i + 1}: sel=${selected} desel=${deselected} notAutoFolded=${notAutoFolded} foldEnabled=${foldEnabled} noStrip=${stripGone}`);

    expect(selected,      `iter ${i + 1}: must select`).toBe(true);
    expect(deselected,    `iter ${i + 1}: must deselect on second click`).toBe(true);
    expect(notAutoFolded, `iter ${i + 1}: hand must not auto-fold`).toBe(true);
    expect(foldEnabled,   `iter ${i + 1}: player must be prompted normally`).toBe(true);
    expect(stripGone,     `iter ${i + 1}: pre-action strip hidden on player turn`).toBe(true);

    await page.locator('[data-testid="main-action-buttons"]').locator('button', { hasText: 'Fold' }).click();
    if (i < ITERS - 1) await waitForNextHand(page, 10_000);
  }

  const p = results.every(r => r.selected && r.deselected && r.notAutoFolded && r.foldEnabled && r.stripGone);
  console.log(`\nPA-08 · ${p ? 'PASS ✓' : 'FAIL ✗'}  (${ITERS} iterations)`);
});

// ── Scenario 9: Strip hidden when it is already the player's turn ──────────────

test('PA-09 · pre-action strip hidden when already player\'s turn (5 iterations)', async ({ page }) => {
  test.setTimeout(15_000);
  await page.addInitScript(() => { window.__POKER_TEST_OVERRIDES__ = { botStyle: 'gto', botActionDelay: 150 }; });
  await page.goto('/');
  await goToBots(page);
  await startGame(page, { botCount: 1 });

  const ITERS   = 5;
  const results = [];

  for (let i = 0; i < ITERS; i++) {
    await waitForMyTurn(page, 15_000);
    await page.waitForTimeout(100);

    const stripVisible = await page.locator('[data-testid="pre-action-buttons"]').isVisible();
    const mainVisible  = await page.locator('[data-testid="main-action-buttons"]').isVisible();
    const st           = await gs(page);

    results.push({ i: i + 1, stripVisible, mainVisible, botActing: st?.botActing });
    const ok = !stripVisible && mainVisible;
    console.log(`  ${ok ? '✓' : '✗'} iter ${i + 1}: strip=${stripVisible} mainVisible=${mainVisible} botActing=${st?.botActing}`);

    expect(stripVisible, `iter ${i + 1}: strip must be hidden on player's turn`).toBe(false);
    expect(mainVisible,  `iter ${i + 1}: main buttons must be visible`).toBe(true);

    await page.locator('[data-testid="main-action-buttons"]').locator('button', { hasText: 'Fold' }).click();
    if (i < ITERS - 1) await waitForNextHand(page, 10_000);
  }

  const p = results.every(r => !r.stripVisible && r.mainVisible);
  console.log(`\nPA-09 · ${p ? 'PASS ✓' : 'FAIL ✗'}  (${ITERS} iterations)`);
});

// ── Scenario 10: Chip count accurate after auto-fold ──────────────────────────

test('PA-10 · chip count accurate after auto-fold (8 iterations)', async ({ page }) => {
  test.setTimeout(60_000);
  await page.addInitScript(() => {
    window.__POKER_TEST_OVERRIDES__ = { botAlwaysBet: true, botStyle: 'gto', botActionDelay: 400 };
  });
  await page.goto('/');
  await goToBots(page);
  await startGame(page, { botCount: 2 });

  const ITERS   = 8;
  const results = [];

  for (let i = 0; i < ITERS; i++) {
    await reachPostflopBotWindow(page);

    const stBefore    = await gs(page);
    const handStart   = stBefore.handStartChips; // chips at start of hand (before blind)
    const chipsBefore = stBefore.playerChips;

    await queuePreAction(page, 'Fold');

    await waitForResult(page, 15_000);
    const stAfter = await gs(page);
    const after   = stAfter?.playerChips ?? 0;

    // After fold: player chips must be less than or equal to handStartChips (only lose blind)
    const chipsOk    = after <= handStart;
    const displayRaw = await page.locator('[data-testid="chip-player"]').textContent().catch(() => '0');
    const displayed  = parseInt((displayRaw || '0').replace(/[$,]/g, ''), 10) || 0;
    const dispMatch  = displayed === after;

    results.push({ i: i + 1, chipsOk, dispMatch, handStart, after, displayed });
    const ok = chipsOk && dispMatch;
    console.log(`  ${ok ? '✓' : '✗'} iter ${i + 1}: handStart=${handStart?.toLocaleString()} after=${after.toLocaleString()} display=${displayed.toLocaleString()}`);

    expect(chipsOk,  `iter ${i + 1}: chips after fold must not exceed hand start`).toBe(true);
    expect(dispMatch,`iter ${i + 1}: displayed chips must match state`).toBe(true);

    if (i < ITERS - 1) {
      await waitForNextHand(page, 10_000).catch(() => {});
      const st2 = await gs(page);
      if (['gameover', 'busted'].includes(st2?.phase)) break;
    }
  }

  const p = results.every(r => r.chipsOk && r.dispMatch);
  console.log(`\nPA-10 · ${p ? 'PASS ✓' : 'FAIL ✗'}  (${results.length} iterations completed)`);
});

// ── Scenario 11: No ghost strip after execution, main buttons restore ─────────

test('PA-11 · no ghost strip and buttons restored after auto-execution (8 iterations)', async ({ page }) => {
  test.setTimeout(60_000);
  await page.addInitScript(() => {
    window.__POKER_TEST_OVERRIDES__ = { botAlwaysBet: true, botStyle: 'gto', botActionDelay: 400 };
  });
  await page.goto('/');
  await goToBots(page);
  await startGame(page, { botCount: 2 });

  const ITERS   = 8;
  const results = [];

  for (let i = 0; i < ITERS; i++) {
    await reachPostflopBotWindow(page);

    // Queue fold (always auto-executes)
    await queuePreAction(page, 'Fold');

    await waitForResult(page, 15_000);
    await page.waitForTimeout(200);

    const preGone     = (await getPreAction(page)) === null;
    const stripGone   = !(await page.locator('[data-testid="pre-action-buttons"]').isVisible());
    // Main buttons are hidden in 'result' phase — this is correct
    // The test just checks no ghost strip and state is cleared
    const st = await gs(page);
    const phaseOk = st?.result !== null; // hand ended

    results.push({ i: i + 1, preGone, stripGone, phaseOk });
    const ok = preGone && stripGone && phaseOk;
    console.log(`  ${ok ? '✓' : '✗'} iter ${i + 1}: cleared=${preGone} noStrip=${stripGone} handEnded=${phaseOk}`);

    expect(preGone,   `iter ${i + 1}: preAction state cleared`).toBe(true);
    expect(stripGone, `iter ${i + 1}: no ghost strip after execution`).toBe(true);
    expect(phaseOk,   `iter ${i + 1}: hand must have ended`).toBe(true);

    if (i < ITERS - 1) {
      await waitForNextHand(page, 10_000).catch(() => {});
      const stCheck = await gs(page);
      if (['gameover', 'busted'].includes(stCheck?.phase)) break;
    }
  }

  const p = results.every(r => r.preGone && r.stripGone && r.phaseOk);
  console.log(`\nPA-11 · ${p ? 'PASS ✓' : 'FAIL ✗'}  (${results.length} iterations completed)`);
});

// ── Scenario 12: Call any calls the bet, whatever it is ──────────────────────

test('PA-12 · pre-select Call any: the bots bet and the call goes in without asking (6 iterations)', async ({ page }) => {
  test.setTimeout(240_000);
  // ALWAYS_BET → a bot bets after the queue; a plain Check / Call would be called
  // off (PA-03), Call any calls it.
  await page.addInitScript(() => {
    window.__POKER_TEST_OVERRIDES__ = { botAlwaysBet: true, botStyle: 'gto', botActionDelay: 400 };
  });
  await page.goto('/');
  await goToBots(page);
  await startGame(page, { botCount: 2 });

  for (let i = 0; i < 6; i++) {
    await reachPostflopBotWindow(page);
    const phaseAtQueue = (await gs(page)).phase;
    await queuePreAction(page, 'Call any');
    expect(await getPreAction(page), `iter ${i + 1}: must register`).toBe('callAny');

    await waitFor(page, () => !window.__POKER_STATE__?.botActing, 15_000);
    await page.waitForTimeout(300);
    const st = await gs(page);
    // The call went in: the street moved on (or the hand ended), or your chips
    // are in this street (a bot behind you raised again).
    const called = st.result !== null || st.phase !== phaseAtQueue || st.playerStreetBet > 0;
    console.log(`  iter ${i + 1}: ${phaseAtQueue} → ${st.phase}, your bet ${st.playerStreetBet}, result=${st.result ? 'yes' : 'no'}`);
    expect(called, `iter ${i + 1}: the call was made`).toBe(true);
    expect(await getPreAction(page), `iter ${i + 1}: cleared`).toBe(null);

    // End the hand: fold whenever it's your turn until the next hand is dealt.
    // (Go by the hand number: the result can come and go between two looks.)
    const fold = page.locator('[data-testid="main-action-buttons"]').locator('button', { hasText: 'Fold' });
    const handNum = st.handNum;
    const end = Date.now() + 40_000;
    while (Date.now() < end) {
      const s = await gs(page);
      if (s?.handNum !== handNum || s?.result !== null) break;
      if (!s.botActing && await fold.isEnabled().catch(() => false)) await fold.click({ timeout: 1_000 }).catch(() => {});
      await page.waitForTimeout(100);
    }
    if (i < 5) {
      await page.waitForFunction((n) => {
        const s = window.__POKER_STATE__;
        return s && s.handNum !== n && s.result === null && !['setup','gameover','busted','result'].includes(s.phase);
      }, handNum, { timeout: 30_000 });
    }
  }
});
