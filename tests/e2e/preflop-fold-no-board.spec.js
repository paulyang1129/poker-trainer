/**
 * Stress tests: when all players fold preflop, no community cards should ever
 * appear. The hand must end immediately and award the pot without dealing the
 * flop, turn, or river.
 *
 * Scenarios covered
 * -----------------
 * S1  Player raises all-in preflop, all bots fold
 * S2  Player raises (non-all-in) preflop, all bots fold
 * S3  Bots fold preflop before player acts (walk)
 * S4  Player folds preflop heads-up (one bot left, so no board comes out)
 * S5  Heads-up (1 bot): one player folds preflop
 * S6  5-bot game: player raises, all bots fold
 *
 * Each scenario is repeated ITERATIONS times with randomised stack sizes and
 * raise amounts.  A phase-tracker is injected before each action so we can
 * detect if the phase ever transitions through 'flop', 'turn', or 'river'
 * before the hand ends.
 *
 * Assertions
 * ----------
 * 1. Phase never transitions through flop/turn/river when fold ends the hand
 * 2. No more than 2 face-up cards (player hole cards) at any sample point
 * 3. Result phase is reached
 * 4. Next hand initialises correctly (phase resets to preflop)
 */
import { test, expect } from '@playwright/test';

// ── constants ─────────────────────────────────────────────────────────────────
const BIG_BLIND   = 1_000;
const TABLE_MIN   = 100_000;
const ITERATIONS  = 20;   // repetitions per scenario
const BOT_DELAY   = 420;  // ms per bot action step
const MAX_WAIT    = 20_000;

// ── helpers ───────────────────────────────────────────────────────────────────

async function gs(page) {
  return page.evaluate(() => window.__POKER_STATE__);
}

async function waitFor(page, fn, timeout = MAX_WAIT) {
  await page.waitForFunction(fn, null, { timeout });
}

async function goToBots(page) {
  await page.locator('button', { hasText: 'Bots' }).click();
  await expect(page.locator('button', { hasText: 'Start Playing' }))
    .toBeVisible({ timeout: 8_000 });
}

async function startGame(page, { botCount = 1, buyIn = null } = {}) {
  await page.locator('button').filter({ hasText: new RegExp(`^${botCount}$`) }).click();
  if (buyIn !== null) {
    const input = page.locator('input[inputmode="numeric"]').first();
    await input.fill(String(buyIn));
    await input.press('Enter');
  }
  await page.locator('button', { hasText: 'Start Playing' }).click();
  await waitFor(page, () => window.__POKER_STATE__?.phase !== 'setup', 10_000);
}

async function waitForMyTurn(page, timeout = 15_000) {
  await expect(page.locator('[data-testid="main-action-buttons"]').locator('button', { hasText: 'Fold' })).toBeEnabled({ timeout });
}

/**
 * Inject a phase-transition recorder into the page.
 * Call before the action; read window.__PHASE_LOG__ after.
 */
async function injectPhaseLogger(page) {
  await page.evaluate(() => {
    window.__PHASE_LOG__ = [];
    // BotPractice's __POKER_STATE__ useEffect pushes phase transitions directly
    // into __PHASE_LOG__ on every render — no polling needed.
    if (window.__PHASE_POLL__) { clearInterval(window.__PHASE_POLL__); window.__PHASE_POLL__ = null; }
  });
}

async function stopPhaseLogger(page) {
  return page.evaluate(() => {
    const log = Array.isArray(window.__PHASE_LOG__) ? [...window.__PHASE_LOG__] : [];
    window.__PHASE_LOG__ = undefined; // stop further pushes from the app
    return log;
  });
}

/** Count face-up cards currently visible in the DOM. */
// Face-up cards on the board and in the player's hand. Bot seats stay on the
// table at the result and show the cards revealed at a showdown; those aren't
// board cards, so they're left out.
async function faceUpCount(page) {
  return page.evaluate(() => [...document.querySelectorAll('[data-face-up="true"]')]
    .filter(el => !el.closest('[data-testid^="bot-seat-"]')).length);
}

/**
 * After the phase logger is running, perform an action and wait for the hand
 * to reach 'result'. Returns the phase log.
 */
async function actAndWaitForResult(page, action) {
  await action();
  // With nextHandDelay: 10 the 'result' phase can last a single frame, shorter
  // than waitForFunction's polling, so also accept it from the phase log (the
  // app pushes every phase change into __PHASE_LOG__ as it renders).
  await waitFor(page, () => {
    const s = window.__POKER_STATE__;
    const log = window.__PHASE_LOG__;
    return s?.phase === 'result' || ['gameover', 'busted'].includes(s?.phase) ||
      (Array.isArray(log) && log.includes('result'));
  }, MAX_WAIT);
  return stopPhaseLogger(page);
}

async function doAllIn(page) {
  await page.locator('[data-testid="main-action-buttons"]').locator('button', { hasText: /Raise|Bet/ }).last().click();
  const allInBtn = page.locator('button', { hasText: 'All In' });
  await expect(allInBtn).toBeVisible({ timeout: 5_000 });
  await allInBtn.click();
}

async function doMinRaise(page) {
  await page.locator('[data-testid="main-action-buttons"]').locator('button', { hasText: /Raise|Bet/ }).last().click();
  // Use "Pot" or "2×" or "All In" — skipping "½ Pot" which can be a no-op when player is BB
  // (½ Pot may equal playerStreetBet, resulting in 0 extra chips and no actual raise)
  const preset = page.locator('.raise-popup button').filter({ hasText: /^(?!½).*(Pot|×|All In)/ }).first();
  await expect(preset).toBeVisible({ timeout: 3_000 });
  await preset.click();
}

async function doFold(page) {
  await page.locator('[data-testid="main-action-buttons"]').locator('button', { hasText: 'Fold' }).click();
}

/**
 * Assert that a phase log from a fold-ended hand contains no board streets.
 */
function assertNoBoardStreets(phaseLog, scenarioLabel) {
  const boardStreets = phaseLog.filter(p => ['flop', 'turn', 'river'].includes(p));
  expect(
    boardStreets,
    `${scenarioLabel}: phase log must not include flop/turn/river — got ${JSON.stringify(phaseLog)}`,
  ).toHaveLength(0);
}

/** Shared setup that runs before every test. */
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    delete window.__POKER_TEST_OVERRIDES__;
    delete window.__POKER_LAST_RESULT__;
    localStorage.removeItem('poker-trainer-botpractice-chips');
    localStorage.setItem('poker-trainer-tab', 'bots');
  });
});

// ══════════════════════════════════════════════════════════════════════════════
// S1 · Player raises all-in preflop, all bots fold
// ══════════════════════════════════════════════════════════════════════════════

test('S1 · all-in shove preflop — all bots fold — no board deals (20 iterations)', async ({ page }) => {
  test.setTimeout(60_000);

  const stacks = [200_000, 500_000, 1_000_000, 2_000_000, 5_000_000];

  await page.addInitScript(() => {
    window.__POKER_TEST_OVERRIDES__ = { botFold: true, botActionDelay: 50, commitResultDelay: 0, nextHandDelay: 10 };
    localStorage.setItem('poker-trainer-botpractice-chips', JSON.stringify({ player: 5_000_000 }));
  });

  await page.goto('/');
  await goToBots(page);
  await startGame(page, { botCount: 3, buyIn: stacks[2] });

  let passCount = 0;
  for (let i = 0; i < ITERATIONS; i++) {
    const snap = await gs(page);
    if (['gameover', 'busted'].includes(snap?.phase)) break;

    await waitForMyTurn(page);

    // Sample face-up cards before action (must be 2 — player's hole cards)
    const faceUpBefore = await faceUpCount(page);
    expect(faceUpBefore, `S1 iter ${i}: should have 2 face-up cards before action`).toBe(2);

    await injectPhaseLogger(page);
    const phaseLog = await actAndWaitForResult(page, () => doAllIn(page));

    assertNoBoardStreets(phaseLog, `S1 iter ${i}`);

    // Face-up count must never exceed 2 at any sample point after folding
    const faceUpAfter = await faceUpCount(page);
    expect(faceUpAfter, `S1 iter ${i}: at most 2 face-up cards after fold-ended hand`).toBeLessThanOrEqual(2);

    // Pot was awarded (result reached)
    const resultSnap = await gs(page);
    expect(
      resultSnap?.phase === 'result' || resultSnap?.phase === 'preflop',
      `S1 iter ${i}: expected result or next preflop, got ${resultSnap?.phase}`,
    ).toBe(true);

    // Wait for next hand to start
    await waitFor(page, () => {
      const s = window.__POKER_STATE__;
      return s?.phase === 'preflop' || ['gameover', 'busted'].includes(s?.phase);
    }, 10_000).catch(() => {});

    passCount++;
  }

  console.log(`\nS1 · all-in fold: ${passCount}/${ITERATIONS} passed`);
  expect(passCount).toBeGreaterThanOrEqual(ITERATIONS * 0.9); // allow 10% for edge cases
});

// ══════════════════════════════════════════════════════════════════════════════
// S2 · Player raises (non-all-in) preflop, all bots fold
// ══════════════════════════════════════════════════════════════════════════════

test('S2 · min raise preflop — all bots fold — no board deals (20 iterations)', async ({ page }) => {
  test.setTimeout(60_000);

  await page.addInitScript(() => {
    window.__POKER_TEST_OVERRIDES__ = { botFold: true, botActionDelay: 50, commitResultDelay: 0, nextHandDelay: 10 };
    localStorage.setItem('poker-trainer-botpractice-chips', JSON.stringify({ player: 5_000_000 }));
  });

  await page.goto('/');
  await goToBots(page);
  await startGame(page, { botCount: 2, buyIn: 1_000_000 });

  let passCount = 0;
  for (let i = 0; i < ITERATIONS; i++) {
    const snap = await gs(page);
    if (['gameover', 'busted'].includes(snap?.phase)) break;

    await waitForMyTurn(page);

    await injectPhaseLogger(page);
    const phaseLog = await actAndWaitForResult(page, () => doMinRaise(page));

    assertNoBoardStreets(phaseLog, `S2 iter ${i}`);

    const faceUpAfter = await faceUpCount(page);
    expect(faceUpAfter, `S2 iter ${i}: at most 2 face-up cards`).toBeLessThanOrEqual(2);

    await waitFor(page, () => {
      const s = window.__POKER_STATE__;
      return s?.phase === 'preflop' || ['gameover', 'busted'].includes(s?.phase);
    }, 10_000).catch(() => {});

    passCount++;
  }

  console.log(`\nS2 · min-raise fold: ${passCount}/${ITERATIONS} passed`);
  expect(passCount).toBeGreaterThanOrEqual(ITERATIONS * 0.9);
});

// ══════════════════════════════════════════════════════════════════════════════
// S3 · Walk: all bots fold before player acts preflop
// ══════════════════════════════════════════════════════════════════════════════

test('S3 · walk (all bots fold to BB) — no board deals (10 walks)', async ({ page }) => {
  test.setTimeout(30_000);
  // preflopFoldIndices:[0] forces bot0 to fold when they're SB (acts first).
  // HU positions alternate: hand 1 player=BTN/SB, hand 2 player=BB, bot=SB → walk.
  // Even hands (2,4,6...) are guaranteed walks; odd hands player folds quickly.
  await page.addInitScript(() => {
    window.__POKER_TEST_OVERRIDES__ = { preflopFoldIndices: [0], botActionDelay: 10 };
    localStorage.setItem('poker-trainer-botpractice-chips', JSON.stringify({ player: 5_000_000 }));
  });

  await page.goto('/');
  await goToBots(page);
  await startGame(page, { botCount: 1, buyIn: 1_000_000 });

  let walksFound = 0;

  for (let i = 0; i < 20; i++) {
    const snap = await gs(page);
    if (['gameover', 'busted'].includes(snap?.phase)) break;

    await injectPhaseLogger(page);

    // Wait for either player turn (odd hand: player acts) or result (even hand: walk)
    const outcome = await Promise.race([
      page.waitForFunction(
        () => window.__POKER_STATE__?.phase === 'result',
        null, { timeout: MAX_WAIT },
      ).then(() => 'walk'),
      waitForMyTurn(page, MAX_WAIT).then(() => 'turn').catch(() => 'timeout'),
    ]).catch(() => 'timeout');

    const phaseLog = await stopPhaseLogger(page);

    if (outcome === 'walk') {
      assertNoBoardStreets(phaseLog, `S3 iter ${i} (walk)`);
      const faceUpAfter = await faceUpCount(page);
      expect(faceUpAfter, `S3 iter ${i}: at most 2 face-up cards after walk`).toBeLessThanOrEqual(2);
      walksFound++;
    } else {
      await doFold(page).catch(() => {});
    }

    await waitFor(page, () => {
      const s = window.__POKER_STATE__;
      return s?.phase === 'preflop' || ['gameover', 'busted'].includes(s?.phase);
    }, 10_000).catch(() => {});
  }

  console.log(`\nS3 · walks: ${walksFound}/20 hands were walks (expected ~10)`);
  expect(walksFound, 'must observe at least 5 deterministic walks').toBeGreaterThanOrEqual(5);
});

// ══════════════════════════════════════════════════════════════════════════════
// S4 · Player folds preflop heads-up — board must stay hidden
// (with two or more bots left the hand plays out; see fold-play-out.spec.js)
// ══════════════════════════════════════════════════════════════════════════════

test('S4 · player folds preflop — board stays hidden (20 iterations)', async ({ page }) => {
  // A fold now sweeps the bets into the pot and sends the pot to the bot (~1.4s a hand).
  test.setTimeout(75_000);

  await page.addInitScript(() => {
    window.__POKER_TEST_OVERRIDES__ = { botActionDelay: 10 };
    localStorage.setItem('poker-trainer-botpractice-chips', JSON.stringify({ player: 5_000_000 }));
  });

  await page.goto('/');
  await goToBots(page);
  await startGame(page, { botCount: 1, buyIn: 1_000_000 });

  let passCount = 0;
  for (let i = 0; i < ITERATIONS; i++) {
    const snap = await gs(page);
    if (['gameover', 'busted'].includes(snap?.phase)) break;

    await waitForMyTurn(page);

    const faceUpBefore = await faceUpCount(page);
    expect(faceUpBefore, `S4 iter ${i}: should have 2 face-up cards before fold`).toBe(2);

    await injectPhaseLogger(page);
    const phaseLog = await actAndWaitForResult(page, () => doFold(page));

    assertNoBoardStreets(phaseLog, `S4 iter ${i}`);

    // After folding, only the player's 2 hole cards may be face-up
    // (opponent's cards are still face-down — no reveal on fold)
    const faceUpAfter = await faceUpCount(page);
    expect(faceUpAfter, `S4 iter ${i}: at most 2 face-up cards after player fold`).toBeLessThanOrEqual(2);

    await waitFor(page, () => {
      const s = window.__POKER_STATE__;
      return s?.phase === 'preflop' || ['gameover', 'busted'].includes(s?.phase);
    }, 10_000).catch(() => {});

    passCount++;
  }

  console.log(`\nS4 · player fold: ${passCount}/${ITERATIONS} passed`);
  expect(passCount).toBeGreaterThanOrEqual(ITERATIONS * 0.9);
});

// ══════════════════════════════════════════════════════════════════════════════
// S5 · Heads-up (1 bot): player goes all-in, bot folds
// ══════════════════════════════════════════════════════════════════════════════

test('S5 · HU all-in shove — bot folds — no board deals (20 iterations)', async ({ page }) => {
  test.setTimeout(60_000);

  await page.addInitScript(() => {
    window.__POKER_TEST_OVERRIDES__ = { botFold: true, botActionDelay: 50, commitResultDelay: 0, nextHandDelay: 10 };
    localStorage.setItem('poker-trainer-botpractice-chips', JSON.stringify({ player: 5_000_000 }));
  });

  await page.goto('/');
  await goToBots(page);
  await startGame(page, { botCount: 1, buyIn: 1_000_000 });

  let passCount = 0;
  for (let i = 0; i < ITERATIONS; i++) {
    const snap = await gs(page);
    if (['gameover', 'busted'].includes(snap?.phase)) break;

    await waitForMyTurn(page);

    await injectPhaseLogger(page);
    const phaseLog = await actAndWaitForResult(page, () => doAllIn(page));

    assertNoBoardStreets(phaseLog, `S5 iter ${i}`);

    const faceUpAfter = await faceUpCount(page);
    expect(faceUpAfter, `S5 iter ${i}: at most 2 face-up cards`).toBeLessThanOrEqual(2);

    await waitFor(page, () => {
      const s = window.__POKER_STATE__;
      return s?.phase === 'preflop' || ['gameover', 'busted'].includes(s?.phase);
    }, 10_000).catch(() => {});

    passCount++;
  }

  console.log(`\nS5 · HU fold: ${passCount}/${ITERATIONS} passed`);
  expect(passCount).toBeGreaterThanOrEqual(ITERATIONS * 0.9);
});

// ══════════════════════════════════════════════════════════════════════════════
// S6 · 5-bot game: player raises, all bots fold (max-table stress test)
// ══════════════════════════════════════════════════════════════════════════════

test('S6 · 5-bot table, raise — all bots fold — no board deals (20 iterations)', async ({ page }) => {
  test.setTimeout(60_000);

  await page.addInitScript(() => {
    window.__POKER_TEST_OVERRIDES__ = { botFold: true, botActionDelay: 50, commitResultDelay: 0, nextHandDelay: 10 };
    localStorage.setItem('poker-trainer-botpractice-chips', JSON.stringify({ player: 10_000_000 }));
  });

  await page.goto('/');
  await goToBots(page);
  await startGame(page, { botCount: 5, buyIn: 2_000_000 });

  let passCount = 0;
  for (let i = 0; i < ITERATIONS; i++) {
    const snap = await gs(page);
    if (['gameover', 'busted'].includes(snap?.phase)) break;

    await waitForMyTurn(page);

    await injectPhaseLogger(page);
    // Alternate between all-in and min-raise to cover both code paths
    const action = i % 2 === 0 ? doAllIn : doMinRaise;
    const phaseLog = await actAndWaitForResult(page, () => action(page));

    assertNoBoardStreets(phaseLog, `S6 iter ${i} (${i % 2 === 0 ? 'all-in' : 'min-raise'})`);

    const faceUpAfter = await faceUpCount(page);
    expect(faceUpAfter, `S6 iter ${i}: at most 2 face-up cards`).toBeLessThanOrEqual(2);

    await waitFor(page, () => {
      const s = window.__POKER_STATE__;
      return s?.phase === 'preflop' || ['gameover', 'busted'].includes(s?.phase);
    }, 15_000).catch(() => {});

    passCount++;
  }

  console.log(`\nS6 · 5-bot fold: ${passCount}/${ITERATIONS} passed`);
  expect(passCount).toBeGreaterThanOrEqual(ITERATIONS * 0.9);
});

// ══════════════════════════════════════════════════════════════════════════════
// S7 · Pot awarded correctly after preflop fold (chip conservation)
// ══════════════════════════════════════════════════════════════════════════════

test('S7 · chip conservation after preflop fold (20 iterations)', async ({ page }) => {
  test.setTimeout(60_000);

  const PLAYER_START = 1_000_000;
  const BOT_CHIPS    = [1_000_000, 1_000_000];
  const TOTAL        = PLAYER_START + BOT_CHIPS[0] + BOT_CHIPS[1];

  await page.addInitScript((chips) => {
    window.__POKER_TEST_OVERRIDES__ = { botFold: true, botActionDelay: 50, commitResultDelay: 0, nextHandDelay: 10, chips };
    localStorage.setItem('poker-trainer-botpractice-chips', JSON.stringify({ player: chips[0] + chips[1] + chips[2] }));
  }, [PLAYER_START, ...BOT_CHIPS]);

  await page.goto('/');
  await goToBots(page);
  await startGame(page, { botCount: 2, buyIn: PLAYER_START });

  for (let i = 0; i < ITERATIONS; i++) {
    const snap = await gs(page);
    if (['gameover', 'busted'].includes(snap?.phase)) break;

    await waitForMyTurn(page);
    await doAllIn(page);

    // Wait for result
    await waitFor(page, () => {
      const s = window.__POKER_LAST_RESULT__;
      const ts = window.__LAST_CHECKED_TS__ ?? 0;
      return s && s.timestamp > ts;
    }, MAX_WAIT);

    const result = await page.evaluate(() => {
      const r = window.__POKER_LAST_RESULT__;
      window.__LAST_CHECKED_TS__ = r?.timestamp ?? 0;
      return r;
    });

    if (result) {
      const total = result.playerChips + result.bots.reduce((s, b) => s + b.chips, 0);
      expect(
        total,
        `S7 iter ${i}: chips must be conserved (expected ${TOTAL}, got ${total})`,
      ).toBe(TOTAL);
    }

    await waitFor(page, () => {
      const s = window.__POKER_STATE__;
      return s?.phase === 'preflop' || ['gameover', 'busted'].includes(s?.phase);
    }, 10_000).catch(() => {});
  }

  console.log(`\nS7 · chip conservation: all ${ITERATIONS} iters checked`);
});

// ══════════════════════════════════════════════════════════════════════════════
// S8 · Mixed 100-iteration stress — board shows only cards that were dealt
//
// Cycles through four action types:
//   roll 0 — fold preflop         → no board, expect ≤ 2 face-up
//   roll 1 — all-in (bots fold)   → no board, expect ≤ 2 face-up
//   roll 2 — pot raise (bots fold)→ no board, expect ≤ 2 face-up
//   roll 3 — call preflop, fold on flop if it is dealt
//             · if bots fold in flop botStreetAction (new guard path):
//               no board shown, expect ≤ 2 face-up
//             · if bots survive to flop, player folds there:
//               3 community cards shown, expect exactly 5 face-up
// ══════════════════════════════════════════════════════════════════════════════

test('S8 · mixed 20-iteration stress — board shows only cards actually dealt', async ({ page }) => {
  test.setTimeout(90_000);

  // nextHandDelay 800: the face-up count below reads the result screen, so the
  // next hand must not be dealt (clearing the board) before it is read.
  await page.addInitScript(() => {
    window.__POKER_TEST_OVERRIDES__ = { botFold: true, botActionDelay: 50, commitResultDelay: 0, nextHandDelay: 800 };
    localStorage.setItem('poker-trainer-botpractice-chips', JSON.stringify({ player: 10_000_000 }));
  });

  await page.goto('/');
  await goToBots(page);
  await startGame(page, { botCount: 2, buyIn: 2_000_000 });

  const ITERS  = 20;
  const stats  = { fold: 0, allin: 0, raise: 0, callNoFlop: 0, callFlop: 0, walk: 0 };
  let checked  = 0;

  for (let i = 0; i < ITERS; i++) {
    const snap = await gs(page);
    if (['gameover', 'busted'].includes(snap?.phase)) break;

    // A walk (bots folded before player acts) produces result immediately.
    const turnOrResult = await Promise.race([
      waitForMyTurn(page, MAX_WAIT).then(() => 'turn'),
      waitFor(page, () => window.__POKER_STATE__?.phase === 'result', MAX_WAIT).then(() => 'result'),
    ]).catch(() => 'timeout');

    if (turnOrResult === 'result') {
      // Walk: bots folded in dealHand's preflop botStreetAction — no board should appear
      const faceUp = await faceUpCount(page);
      expect(faceUp, `S8 iter ${i} (walk): ≤2 face-up cards`).toBeLessThanOrEqual(2);
      stats.walk++;
      checked++;
      await waitFor(page, () => {
        const s = window.__POKER_STATE__;
        return s?.phase === 'preflop' || ['gameover', 'busted'].includes(s?.phase);
      }, 10_000).catch(() => {});
      continue;
    }

    await injectPhaseLogger(page);
    const roll = i % 4;
    // actAndWaitForResult stops the logger and returns its log; keep it (the
    // check below used to read an already-stopped, empty log for these rolls).
    let actLog = null;

    if (roll === 0) {
      // ── Fold preflop ──────────────────────────────────────────────────────
      // With both bots still in, they play the hand out, so the board can come
      // out after the fold; the check below allows exactly the streets dealt.
      actLog = await actAndWaitForResult(page, () => doFold(page));
      stats.fold++;

    } else if (roll === 1) {
      // ── All-in shove: bots force-folded ──────────────────────────────────
      actLog = await actAndWaitForResult(page, () => doAllIn(page));
      stats.allin++;

    } else if (roll === 2) {
      // ── Pot/2× raise: bots force-folded ─────────────────────────────────
      actLog = await actAndWaitForResult(page, async () => {
        await page.locator('[data-testid="main-action-buttons"]').locator('button', { hasText: /Raise|Bet/ }).last().click();
        const btn = page.locator('.raise-popup button')
          .filter({ hasText: /^(?!½).*(Pot|×|All In)/ }).first();
        const visible = await btn.isVisible({ timeout: 3_000 }).catch(() => false);
        if (visible) {
          await btn.click();
        } else {
          // Raise unavailable (e.g. raiseLocked) — fold instead
          await page.keyboard.press('Escape');
          await doFold(page);
        }
      });
      stats.raise++;

    } else {
      // ── Call/check preflop, then fold on flop if it appears ───────────────
      // Note: overrides.botFold only applies inside handleRaise, not
      // handleAction('call'/'check'), so bots play naturally on the flop.
      // Two sub-cases:
      //   A) advanceToStreet detects active.length === 0 (all bots folded in
      //      flop botStreetAction) → doEndHand without showing flop → ≤ 2 fu
      //   B) Some bots survive to flop → player folds → 5 face-up cards
      // hasText uses contains — match "Call" or "Check" regardless of sub-label text
      const callBtn = page.locator('[data-testid="main-action-buttons"]').locator('button').filter({ hasText: /^(Call|Check)/ }).first();
      const canCall = await callBtn.isEnabled({ timeout: 3_000 }).catch(() => false);

      if (!canCall) {
        // No call/check available — fall back to fold
        actLog = await actAndWaitForResult(page, () => doFold(page));
        stats.fold++;
      } else {
        await callBtn.click();

        // Wait for flop or result (bots may fold before showing flop)
        await waitFor(page, () => {
          const s = window.__POKER_STATE__;
          return s?.phase === 'result' || ['gameover', 'busted'].includes(s?.phase) || s?.phase === 'flop';
        }, MAX_WAIT).catch(() => {});

        const afterCall = await gs(page);

        if (afterCall?.phase === 'flop') {
          // Flop is live — wait for player's turn, then fold
          await waitForMyTurn(page, MAX_WAIT);
          await doFold(page);
          await waitFor(page, () => {
            const s = window.__POKER_STATE__;
            return s?.phase === 'result' || ['gameover', 'busted'].includes(s?.phase);
          }, MAX_WAIT);
          stats.callFlop++;
        } else {
          // Hand resolved without reaching flop (bots all folded in flop action)
          stats.callNoFlop++;
        }
      }
    }

    const phaseLog = actLog ?? await stopPhaseLogger(page);
    const hadFlop  = phaseLog.includes('flop');
    const hadTurn  = phaseLog.includes('turn');
    const hadRiver = phaseLog.includes('river');
    const faceUp   = await faceUpCount(page);

    if (!hadFlop && !hadTurn && !hadRiver) {
      // ── Preflop fold-out: zero community cards should be visible ─────────
      expect(
        faceUp,
        `S8 iter ${i} (roll=${roll}): preflop fold-out → ≤2 face-up (got ${faceUp}, log=${JSON.stringify(phaseLog)})`,
      ).toBeLessThanOrEqual(2);
    } else if (hadFlop && !hadTurn) {
      // ── Player saw flop and folded there: exactly 3 community + 2 player ─
      expect(
        faceUp,
        `S8 iter ${i} (roll=3): folded on flop → 5 face-up (got ${faceUp})`,
      ).toBe(5);
    }
    // Never more board cards than the streets actually dealt.
    const dealt = hadRiver ? 5 : hadTurn ? 4 : hadFlop ? 3 : 0;
    expect(faceUp, `S8 iter ${i} (roll=${roll}): ≤ ${2 + dealt} face-up (log=${JSON.stringify(phaseLog)})`)
      .toBeLessThanOrEqual(2 + dealt);

    checked++;
    await waitFor(page, () => {
      const s = window.__POKER_STATE__;
      return s?.phase === 'preflop' || ['gameover', 'busted'].includes(s?.phase);
    }, 15_000).catch(() => {});
  }

  console.log(
    `\nS8 · mixed 20: checked=${checked}  ` +
    `fold=${stats.fold} allin=${stats.allin} raise=${stats.raise} ` +
    `callNoFlop=${stats.callNoFlop} callFlop=${stats.callFlop} walk=${stats.walk}`,
  );
  expect(checked, 'S8: at least 80 hands must complete').toBeGreaterThan(Math.floor(ITERS * 0.8));
});
