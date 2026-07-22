/**
 * hand-history.spec.js — Phase 1: data capture verification
 *
 * Tests that the hand history feature records correct data to localStorage.
 * No UI assertions — these tests verify the underlying data layer only.
 *
 *   HH-01: Normal hand to showdown — full action sequence, board, result
 *   HH-02: Preflop fold — fold recorded, no postflop actions, loss result
 *   HH-03: All-in runout — 5-card board recorded, result set
 *   HH-04: Split pot — result.won === null
 *   HH-05: 100-hand cap — play 101 hands, assert exactly 100 in storage
 *   HH-06: Survives page reload — record persists after full page reload
 */
import { test, expect } from '@playwright/test';

const HISTORY_KEY = '__POKER_HAND_HISTORY__';

// ─── Helpers ─────────────────────────────────────────────────────────────────

async function gs(page) {
  return page.evaluate(() => window.__POKER_STATE__);
}

async function waitFor(page, fn, timeout = 20_000) {
  await page.waitForFunction(fn, null, { timeout });
}

async function goToBots(page) {
  await page.locator('button', { hasText: 'Bots' }).click();
  await expect(page.locator('button', { hasText: 'Start Playing' })).toBeVisible({ timeout: 8_000 });
}

async function startGame(page, { botCount = 1 } = {}) {
  await page.locator('button').filter({ hasText: new RegExp(`^${botCount}$`) }).click();
  await page.locator('button', { hasText: 'Start Playing' }).click();
  await waitFor(page, () => window.__POKER_STATE__?.phase !== 'setup', 10_000);
}

async function waitForMyTurn(page, timeout = 30_000) {
  const fold = page.locator('[data-testid="main-action-buttons"]').locator('button', { hasText: 'Fold' });
  await expect(fold).toBeEnabled({ timeout });
}

async function doCallOrCheck(page) {
  const main     = page.locator('[data-testid="main-action-buttons"]');
  const callBtn  = main.locator('button', { hasText: 'Call' });
  const checkBtn = main.locator('button', { hasText: 'Check' });
  if (await callBtn.isVisible()) await callBtn.click();
  else await checkBtn.click();
}

async function waitForResult(page, timeout = 30_000) {
  await waitFor(page, () => window.__POKER_STATE__?.phase === 'result', timeout);
}

async function waitForHistory(page, minLen, timeout = 30_000) {
  await page.waitForFunction(
    (args) => {
      try { return JSON.parse(localStorage.getItem(args.key) || '[]').length >= args.n; }
      catch { return false; }
    },
    { key: HISTORY_KEY, n: minLen },
    { timeout }
  );
}

async function readHistory(page) {
  return page.evaluate((key) => {
    try { return JSON.parse(localStorage.getItem(key) || '[]'); }
    catch { return []; }
  }, HISTORY_KEY);
}

// ─── Setup ────────────────────────────────────────────────────────────────────

test.beforeEach(async ({ page }) => {
  await page.addInitScript((key) => {
    delete window.__POKER_TEST_OVERRIDES__;
    delete window.__POKER_LAST_RESULT__;
    localStorage.removeItem(key);
    localStorage.removeItem('poker-trainer-botpractice-chips');
    localStorage.setItem('poker-trainer-tab', 'bots');
  }, HISTORY_KEY);
});

// ═════════════════════════════════════════════════════════════════════════════
//  HH-01: Normal hand to showdown — full deterministic action trace
//
//  Hand 1: player is SB (dealerIdx=0, HU). Deterministic cards guarantee
//  a full-house win for the player. BotCall=true → bot checks all streets.
// ═════════════════════════════════════════════════════════════════════════════

test('HH-01 · showdown: action sequence, board, result, and bot hole cards recorded', async ({ page }) => {
  test.setTimeout(60_000);
  await page.addInitScript((key) => {
    localStorage.setItem('poker-trainer-botpractice-chips', JSON.stringify({ player: 500_000 }));
    window.__POKER_TEST_OVERRIDES__ = {
      chips:            [500_000],
      botCall:          true,
      botActionDelay:   10,
      commitResultDelay: 0,
      nextHandDelay:    10,
      // Player: A♥ K♠  Bot: 2♣ 3♦  Board: A♦ K♣ A♠ T♥ 7♦ → player Full House AAAKK
      playerHoleCards: [{ suit: 'H', rank: 'A' }, { suit: 'S', rank: 'K' }],
      botHoleCards:    { 0: [{ suit: 'C', rank: '2' }, { suit: 'D', rank: '3' }] },
      communityCards:  [
        { suit: 'D', rank: 'A' }, { suit: 'C', rank: 'K' }, { suit: 'S', rank: 'A' },
        { suit: 'H', rank: 'T' }, { suit: 'D', rank: '7' },
      ],
    };
    localStorage.removeItem(key);
    localStorage.setItem('poker-trainer-tab', 'bots');
  }, HISTORY_KEY);

  await page.goto('/');
  await goToBots(page);
  await startGame(page, { botCount: 1 });

  // ── Hand 1: player is BTN/dealer (dealerIdx=0 in HU), posts SB, calls preflop ──
  await waitForMyTurn(page);
  // In HU, the dealer is labeled 'BTN'; BTN also posts the small blind.
  expect((await gs(page)).playerPosition, 'HH-01: hand 1 player should be BTN').toBe('BTN');
  await doCallOrCheck(page);                        // preflop: call 500

  // Flop
  await waitFor(page, () => window.__POKER_STATE__?.phase === 'flop', 20_000);
  await waitForMyTurn(page);
  await doCallOrCheck(page);                        // check flop

  // Turn
  await waitFor(page, () => window.__POKER_STATE__?.phase === 'turn', 20_000);
  await waitForMyTurn(page);
  await doCallOrCheck(page);                        // check turn

  // River
  await waitFor(page, () => window.__POKER_STATE__?.phase === 'river', 20_000);
  await waitForMyTurn(page);
  await doCallOrCheck(page);                        // check river → showdown

  // Wait for result + history save
  await waitForResult(page);
  await waitForHistory(page, 1);

  const history = await readHistory(page);
  expect(history).toHaveLength(1);

  const rec = history[0];
  console.log('\nHH-01 action sequence:', JSON.stringify(rec.actions, null, 2));

  // All actions must have the required schema fields
  rec.actions.forEach((a, i) => {
    expect(typeof a.actor,  `action[${i}].actor`).toBe('string');
    expect(typeof a.action, `action[${i}].action`).toBe('string');
    expect(typeof a.amount, `action[${i}].amount`).toBe('number');
    expect(typeof a.street, `action[${i}].street`).toBe('string');
  });

  // ── Blinds: first two actions must be player SB and bot BB ──
  expect(rec.actions[0]).toMatchObject({ actor: 'player', action: 'blind', amount: 500,  street: 'preflop' });
  expect(rec.actions[1]).toMatchObject({ actor: '0',      action: 'blind', amount: 1000, street: 'preflop' });

  // ── Preflop: player called (BB bot option not recorded via changesOnly) ──
  const preflopActions = rec.actions.filter(a => a.street === 'preflop');
  const playerCall     = preflopActions.find(a => a.actor === 'player' && a.action === 'call');
  expect(playerCall, 'player must have called preflop').toBeDefined();
  expect(playerCall.amount).toBe(500);

  // ── Postflop: at least flop, turn, river each have recorded actions ──
  for (const street of ['flop', 'turn', 'river']) {
    const streetActions = rec.actions.filter(a => a.street === street);
    expect(streetActions.length, `${street} must have at least one action`).toBeGreaterThan(0);
    // Bot acts before player postflop (beginStreet runs bots first)
    const botFirst = streetActions.find(a => a.actor === '0');
    expect(botFirst, `bot must act on ${street}`).toBeDefined();
    const playerAct = streetActions.find(a => a.actor === 'player');
    expect(playerAct, `player must act on ${street}`).toBeDefined();
  }

  // ── Board: 5 community cards ──
  expect(rec.board).toHaveLength(5);
  expect(rec.board[0]).toMatchObject({ suit: 'D', rank: 'A' });

  // ── Result ──
  expect(rec.result.won).toBe(true);
  expect(rec.result.playerNet).toBeGreaterThan(0); // player won the hand
  expect(rec.result.handName).toBe('Full House');

  // ── Bot hole cards revealed at showdown ──
  expect(rec.botHoleCards['0']).toBeDefined();
  expect(rec.botHoleCards['0']).toHaveLength(2);
  expect(rec.botHoleCards['0'][0]).toMatchObject({ suit: 'C', rank: '2' });

  // ── Player hole cards stored ──
  expect(rec.playerHoleCards).toHaveLength(2);
  expect(rec.playerHoleCards[0]).toMatchObject({ suit: 'H', rank: 'A' });

  // ── Metadata ──
  expect(rec.handNum).toBe(1);
  expect(rec.playerPosition).toBe('BTN'); // HU dealer = BTN = SB
  expect(rec.blinds).toMatchObject({ sb: 500, bb: 1000 });
});

// ═════════════════════════════════════════════════════════════════════════════
//  HH-02: Preflop fold — fold recorded, no postflop actions, loss result
// ═════════════════════════════════════════════════════════════════════════════

test('HH-02 · preflop fold: fold action recorded, no postflop actions, result won=false', async ({ page }) => {
  test.setTimeout(20_000);
  await page.addInitScript((key) => {
    localStorage.setItem('poker-trainer-botpractice-chips', JSON.stringify({ player: 500_000 }));
    window.__POKER_TEST_OVERRIDES__ = {
      chips:            [500_000],
      botCall:          true,
      botActionDelay:   10,
      commitResultDelay: 0,
      nextHandDelay:    10,
    };
    localStorage.removeItem(key);
    localStorage.setItem('poker-trainer-tab', 'bots');
  }, HISTORY_KEY);

  await page.goto('/');
  await goToBots(page);
  await startGame(page, { botCount: 1 });

  await waitForMyTurn(page);
  const foldBtn = page.locator('[data-testid="main-action-buttons"]').locator('button', { hasText: 'Fold' });
  await foldBtn.click();

  await waitForResult(page);
  await waitForHistory(page, 1);

  const history = await readHistory(page);
  expect(history).toHaveLength(1);

  const rec = history[0];
  console.log('\nHH-02 actions:', JSON.stringify(rec.actions));

  // Must have a fold action from the player
  const foldAction = rec.actions.find(a => a.actor === 'player' && a.action === 'fold');
  expect(foldAction, 'player fold action must exist').toBeDefined();
  expect(foldAction.amount).toBe(0);
  expect(foldAction.street).toBe('preflop');

  // No postflop actions
  const postflop = rec.actions.filter(a => ['flop', 'turn', 'river'].includes(a.street));
  expect(postflop, 'no postflop actions after preflop fold').toHaveLength(0);

  // Board is stored (5 community cards) but wasn't dealt out
  expect(rec.board).toHaveLength(5);

  // Result
  expect(rec.result.won).toBe(false);
  expect(rec.result.playerNet).toBeLessThan(0); // lost blind(s)

  // Bot hole cards NOT revealed on fold
  expect(Object.keys(rec.botHoleCards)).toHaveLength(0);
});

// ═════════════════════════════════════════════════════════════════════════════
//  HH-03: All-in runout — board runs to 5 cards, result recorded
// ═════════════════════════════════════════════════════════════════════════════

test('HH-03 · all-in runout: 5-card board recorded, player all-in action captured', async ({ page }) => {
  test.setTimeout(30_000);
  await page.addInitScript((key) => {
    localStorage.setItem('poker-trainer-botpractice-chips', JSON.stringify({ player: 200_000 }));
    window.__POKER_TEST_OVERRIDES__ = {
      chips:            [200_000],
      botCall:          true,
      botActionDelay:   10,
      commitResultDelay: 0,
      nextHandDelay:    10,
    };
    localStorage.removeItem(key);
    localStorage.setItem('poker-trainer-tab', 'bots');
  }, HISTORY_KEY);

  await page.goto('/');
  await goToBots(page);
  await startGame(page, { botCount: 1 });

  await waitForMyTurn(page);

  // Player goes all-in: Raise → All In
  const raiseBtn = page.locator('[data-testid="main-action-buttons"]').locator('button', { hasText: /Raise|Bet/ }).last();
  await expect(raiseBtn).toBeEnabled({ timeout: 5_000 });
  await raiseBtn.click();
  const allInBtn = page.locator('button', { hasText: 'All In' });
  await expect(allInBtn).toBeVisible({ timeout: 5_000 });
  await allInBtn.click();

  // Board runs out automatically (allInRunout effect) then result fires
  await waitForResult(page, 25_000);
  await waitForHistory(page, 1);

  const history = await readHistory(page);
  expect(history).toHaveLength(1);

  const rec = history[0];
  console.log('\nHH-03 actions:', JSON.stringify(rec.actions));

  // All-in action recorded from the player
  const allInAction = rec.actions.find(a => a.actor === 'player' && a.action === 'all-in');
  expect(allInAction, 'player all-in action must exist').toBeDefined();
  expect(allInAction.amount).toBeGreaterThan(0);
  expect(allInAction.street).toBe('preflop');

  // Full 5-card board was dealt and recorded
  expect(rec.board).toHaveLength(5);

  // Result is set
  expect(rec.result).not.toBeNull();
  expect(typeof rec.result.won).not.toBe('undefined');
  expect(rec.result.pot).toBeGreaterThan(0);
});

// ═════════════════════════════════════════════════════════════════════════════
//  HH-04: Split pot — result.won === null
// ═════════════════════════════════════════════════════════════════════════════

test('HH-04 · split pot: result.won is null when pot is split evenly', async ({ page }) => {
  test.setTimeout(30_000);
  await page.addInitScript((key) => {
    localStorage.setItem('poker-trainer-botpractice-chips', JSON.stringify({ player: 500_000 }));
    window.__POKER_TEST_OVERRIDES__ = {
      chips:            [500_000],
      botCall:          true,
      botActionDelay:   10,
      commitResultDelay: 0,
      nextHandDelay:    10,
      // Community = 4 aces + king: both players play the board → quads tie, split pot
      communityCards: [
        { suit: 'S', rank: 'A' }, { suit: 'H', rank: 'A' },
        { suit: 'D', rank: 'A' }, { suit: 'C', rank: 'A' },
        { suit: 'S', rank: 'K' },
      ],
    };
    localStorage.removeItem(key);
    localStorage.setItem('poker-trainer-tab', 'bots');
  }, HISTORY_KEY);

  await page.goto('/');
  await goToBots(page);
  await startGame(page, { botCount: 1 });

  // Call/check to showdown
  await waitForMyTurn(page);
  await doCallOrCheck(page);  // preflop

  for (const street of ['flop', 'turn', 'river']) {
    // Pass the street name as argument so it's available in the page context
    await page.waitForFunction(
      (s) => { const st = window.__POKER_STATE__; return st?.phase === s || st?.phase === 'result'; },
      street, { timeout: 10_000 }
    );
    const cur = await gs(page);
    if (cur.phase === 'result') break;
    await waitForMyTurn(page);
    await doCallOrCheck(page);
  }

  await waitForResult(page);
  await waitForHistory(page, 1);

  const history = await readHistory(page);
  expect(history).toHaveLength(1);

  const rec = history[0];
  console.log('\nHH-04 result:', JSON.stringify(rec.result));

  // Quads vs Quads (same board) → split → playerNet = 0 → won = null
  expect(rec.result.won).toBeNull();
  expect(rec.result.playerNet).toBe(0);
});

// ═════════════════════════════════════════════════════════════════════════════
//  HH-05: 100-hand cap — play 101 hands, assert exactly 100 records stored
// ═════════════════════════════════════════════════════════════════════════════

test('HH-05 · storage cap: 101 hands played → exactly 100 records kept (FIFO eviction)', async ({ page }) => {
  test.setTimeout(60_000);
  await page.addInitScript((key) => {
    localStorage.setItem('poker-trainer-botpractice-chips', JSON.stringify({ player: 5_000_000 }));
    window.__POKER_TEST_OVERRIDES__ = {
      chips:            [5_000_000],
      botCall:          true,
      botActionDelay:   10,
      commitResultDelay: 0,
      nextHandDelay:    10,
    };
    localStorage.removeItem(key);
    localStorage.setItem('poker-trainer-tab', 'bots');
  }, HISTORY_KEY);

  await page.goto('/');
  await goToBots(page);
  await startGame(page, { botCount: 1 });

  const TARGET_HANDS = 101;

  for (let hand = 1; hand <= TARGET_HANDS; hand++) {
    try {
      await waitForMyTurn(page, 8_000);
    } catch {
      break; // timed out, game may have ended
    }

    const state = await gs(page);
    if (!state || state.phase === 'gameover') break;

    const foldBtn = page.locator('[data-testid="main-action-buttons"]').locator('button', { hasText: 'Fold' });
    await foldBtn.click();

    // Wait for result or next hand (whichever comes first)
    try {
      await page.waitForFunction(
        () => {
          const s = window.__POKER_STATE__;
          return s?.phase === 'result' || s?.phase === 'preflop';
        },
        null, { timeout: 5_000 }
      );
    } catch { break; }

    const s2 = await gs(page);
    if (s2?.phase === 'gameover') break;
    if (s2?.phase === 'result') {
      // Wait for next hand
      try {
        await page.waitForFunction(
          () => {
            const s = window.__POKER_STATE__;
            return s && s.phase !== 'result' && s.phase !== 'setup';
          },
          null, { timeout: 5_000 }
        );
      } catch { break; }
    }
  }

  // Wait until the final record (hand 101) has been stored (and FIFO eviction has run).
  // waitForHistory(page, 100) would fire after hand 100 before hand 101 is saved.
  await page.waitForFunction(
    (args) => {
      try {
        const h = JSON.parse(localStorage.getItem(args.key) || '[]');
        return h.length >= 100 && h[h.length - 1].handNum >= args.target;
      } catch { return false; }
    },
    { key: HISTORY_KEY, target: TARGET_HANDS },
    { timeout: 10_000 }
  );

  const history = await readHistory(page);
  console.log(`\nHH-05: played ${TARGET_HANDS} hands, storage has ${history.length} records`);
  console.log(`  first.handNum=${history[0]?.handNum} last.handNum=${history[history.length - 1]?.handNum}`);

  // With FIFO eviction at cap=100, playing 101 hands must produce exactly 100 records.
  expect(history).toHaveLength(100);

  // The oldest record (hand 1) was evicted; hand 2 is now first.
  expect(history[0].handNum).toBe(2);
  // The newest record (hand 101) is last.
  expect(history[history.length - 1].handNum).toBe(TARGET_HANDS);
});

// ═════════════════════════════════════════════════════════════════════════════
//  HH-06: Survives page reload — record persists in localStorage after reload
// ═════════════════════════════════════════════════════════════════════════════

test('HH-06 · persistence: hand history survives full page reload', async ({ page }) => {
  test.setTimeout(60_000);
  await page.addInitScript((key) => {
    localStorage.setItem('poker-trainer-botpractice-chips', JSON.stringify({ player: 500_000 }));
    window.__POKER_TEST_OVERRIDES__ = {
      chips:            [500_000],
      botCall:          true,
      botActionDelay:   10,
      commitResultDelay: 0,
      nextHandDelay:    10,
      playerHoleCards: [{ suit: 'H', rank: 'A' }, { suit: 'S', rank: 'A' }],
      botHoleCards:    { 0: [{ suit: 'C', rank: '2' }, { suit: 'D', rank: '3' }] },
    };
    localStorage.removeItem(key);
    localStorage.setItem('poker-trainer-tab', 'bots');
  }, HISTORY_KEY);

  await page.goto('/');
  await goToBots(page);
  await startGame(page, { botCount: 1 });

  // Play one hand to completion (fold for speed)
  await waitForMyTurn(page);
  const foldBtn = page.locator('[data-testid="main-action-buttons"]').locator('button', { hasText: 'Fold' });
  await foldBtn.click();

  await waitForResult(page);
  await waitForHistory(page, 1);

  // Record the first history entry before reload
  const historyBefore = await readHistory(page);
  expect(historyBefore).toHaveLength(1);
  const savedHandNum = historyBefore[0].handNum;
  expect(savedHandNum).toBeGreaterThan(0);

  // Open a FRESH page in the same browser context to simulate a reload without
  // re-running the test's addInitScript (which would clear localStorage).
  // Pages in the same context share localStorage but do not inherit per-page init scripts.
  const page2 = await page.context().newPage();
  await page2.goto('/');

  const historyAfter = await readHistory(page2);
  console.log(`\nHH-06: before reload=${historyBefore.length} records, after new page=${historyAfter.length} records`);

  expect(historyAfter).toHaveLength(1);
  expect(historyAfter[0].handNum).toBe(savedHandNum);
  expect(historyAfter[0].result).not.toBeNull();
  expect(historyAfter[0].actions.length).toBeGreaterThan(0);
  // Player hole cards persisted
  expect(historyAfter[0].playerHoleCards).toHaveLength(2);
  expect(historyAfter[0].playerHoleCards[0]).toMatchObject({ suit: 'H', rank: 'A' });

  await page2.close();
});

// ═════════════════════════════════════════════════════════════════════════════
//  HH-07: Trainer grades attached — player action entries carry evaluateDecision grades
// ═════════════════════════════════════════════════════════════════════════════

test('HH-07 · grades: player action entries carry evaluateDecision grades', async ({ page }) => {
  test.setTimeout(60_000);
  await page.addInitScript((key) => {
    localStorage.setItem('poker-trainer-botpractice-chips', JSON.stringify({ player: 500_000 }));
    window.__POKER_TEST_OVERRIDES__ = {
      chips:            [500_000],
      botCall:          true,
      botActionDelay:   10,
      commitResultDelay: 0,
      nextHandDelay:    10,
      // Pocket aces — folding is a clear mistake, evDelta will be very negative
      playerHoleCards: [{ suit: 'H', rank: 'A' }, { suit: 'S', rank: 'A' }],
    };
    localStorage.removeItem(key);
    localStorage.setItem('poker-trainer-tab', 'bots');
  }, HISTORY_KEY);

  await page.goto('/');
  await goToBots(page);
  await startGame(page, { botCount: 1 });

  // Fold pocket aces preflop — evaluateDecision grades this as 'mistake'
  await waitForMyTurn(page);
  const foldBtn = page.locator('[data-testid="main-action-buttons"]').locator('button', { hasText: 'Fold' });
  await foldBtn.click();

  await waitForResult(page);
  await waitForHistory(page, 1);

  const history = await readHistory(page);
  expect(history).toHaveLength(1);

  const rec = history[0];
  console.log('\nHH-07 actions:', JSON.stringify(rec.actions, null, 2));

  // Player fold action must have a grade attached
  const foldAction = rec.actions.find(a => a.actor === 'player' && a.action === 'fold');
  expect(foldAction, 'player fold action must exist').toBeDefined();

  const grade = foldAction.grade;
  expect(grade, 'fold action must have a non-null grade').not.toBeNull();
  expect(grade, 'grade must be an object').toBeDefined();

  // Folding AA preflop is a clear mistake — the grade must reflect that
  expect(grade.isCorrect).toBe(false);
  expect(grade.verdict).toBe('mistake');
  expect(grade.evDelta).toBeLessThan(0);
  expect(grade.correctActions).not.toContain('fold');
});

// ═════════════════════════════════════════════════════════════════════════════
//  HH-08: Multi-action street — bot bets then calls player raise on same street
//         The diff must produce TWO distinct entries, not one merged amount.
// ═════════════════════════════════════════════════════════════════════════════

test('HH-08 · multi-action street: bot bet+call recorded as two distinct entries', async ({ page }) => {
  test.setTimeout(30_000);
  await page.addInitScript((key) => {
    window.__POKER_TEST_OVERRIDES__ = {
      botAlwaysBet:      true,  // bot bets on every street via botStreetAction
      botCall:           true,  // bot calls any raise via getOppRaiseResponse
      botActionDelay:    10,
      commitResultDelay: 0,
      nextHandDelay:     10,
    };
    localStorage.removeItem(key);
    localStorage.setItem('poker-trainer-tab', 'bots');
  }, HISTORY_KEY);

  await page.goto('/');
  await goToBots(page);
  await startGame(page, { botCount: 1 });

  // Preflop: player calls (BTN/SB posted 500, needs to call 500 more to match BB)
  await waitForMyTurn(page);
  await doCallOrCheck(page);  // → both players at 9000 chips, pot = 2000

  // Flop: bot bets first (botAlwaysBet=true, bots run before player on flop when player is BTN)
  await page.waitForFunction(
    () => window.__POKER_STATE__?.phase === 'flop',
    null, { timeout: 10_000 }
  );
  await waitForMyTurn(page);

  // Player goes all-in to force the bot to call and complete a multi-action street
  const raiseBtn = page.locator('[data-testid="main-action-buttons"]').locator('button', { hasText: /Raise|Bet/ }).last();
  await expect(raiseBtn).toBeEnabled({ timeout: 5_000 });
  await raiseBtn.click();
  const allInBtn = page.locator('button', { hasText: 'All In' });
  await expect(allInBtn).toBeVisible({ timeout: 5_000 });
  await allInBtn.click();

  // Both all-in → allInRunout auto-advances to result
  await waitForResult(page, 20_000);
  await waitForHistory(page, 1);

  const history = await readHistory(page);
  expect(history).toHaveLength(1);

  const rec = history[0];
  console.log('\nHH-08 all actions:', JSON.stringify(rec.actions, null, 2));

  const botFlopActions = rec.actions.filter(a => a.actor === '0' && a.street === 'flop');
  console.log('\nHH-08 bot flop actions:', JSON.stringify(botFlopActions));

  // Must have exactly 2 bot flop actions: initial bet + all-in call of player raise
  expect(botFlopActions).toHaveLength(2);

  // First action is the opening bet from botStreetAction
  expect(botFlopActions[0].action).toBe('bet');
  expect(botFlopActions[0].amount).toBeGreaterThan(0);

  // Second action is the all-in call of the player's raise
  expect(botFlopActions[1].action).toBe('all-in');
  expect(botFlopActions[1].amount).toBeGreaterThan(0);

  // The two amounts must be distinct (not merged into a single entry)
  expect(botFlopActions[0].amount).not.toBe(botFlopActions[1].amount);

  // Bot's total flop investment must equal the player's all-in amount
  // (both started the flop with 9000 chips after the preflop call)
  const botFlopTotal  = botFlopActions.reduce((s, a) => s + a.amount, 0);
  const playerAllinAct = rec.actions.find(a => a.actor === 'player' && a.action === 'all-in' && a.street === 'flop');
  expect(playerAllinAct, 'player must have gone all-in on the flop').toBeDefined();
  expect(botFlopTotal).toBe(playerAllinAct.amount);
});
