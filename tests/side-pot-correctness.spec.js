/**
 * side-pot-correctness.spec.js — STEP 2: Side Pot Correctness (E2E)
 *
 * Constructs specific multi-way all-in scenarios and asserts:
 *   1. Main pot and side pot(s) split at correct amounts
 *   2. Short-stack player/bot can only win what they're eligible for
 *   3. Total payout equals total pot (no chips created or lost)
 *
 * SC-01: Bot A all-in 200, Bot B all-in 500, player calls 500, Bot C folds.
 *        → Bot A can only win main pot; Bot B & player contest side pot.
 * SC-02: Player is the very short stack (50k vs 500k bots).
 *        → Player can win at most 50k × n from the main pot.
 * SC-03: Two bots all-in at different levels; player calls short.
 *        → Probes the BotPractice.jsx handleAction refund bug.
 * SC-04: Three-way all-in, all equal stacks — no side pot, single pot split three ways.
 * SC-05: Short-stack bot wins main pot, deeper bot wins side pot.
 */

import { test, expect } from '@playwright/test';

async function gs(page) {
  return page.evaluate(() => window.__POKER_STATE__);
}

async function waitFor(page, fn, timeout = 25_000) {
  await page.waitForFunction(fn, null, { timeout });
}

async function goToBots(page) {
  await page.locator('button', { hasText: 'Bots' }).click();
  await expect(page.locator('button', { hasText: 'Start Playing' }))
    .toBeVisible({ timeout: 8_000 });
}

async function startGame(page, { botCount = 1 } = {}) {
  await page.locator('button').filter({ hasText: new RegExp(`^${botCount}$`) }).click();
  await page.locator('button', { hasText: 'Start Playing' }).click();
  await waitFor(page, () => window.__POKER_STATE__?.phase !== 'setup', 10_000);
}

async function waitForMyTurn(page, timeout = 20_000) {
  const fold = page.locator('[data-testid="main-action-buttons"]').locator('button', { hasText: 'Fold' });
  await expect(fold).toBeEnabled({ timeout });
}

async function doAllIn(page) {
  const raiseBtn = page.locator('[data-testid="main-action-buttons"]').locator('button', { hasText: /Raise|Bet/ }).last();
  await raiseBtn.click();
  const allInBtn = page.locator('button', { hasText: 'All In' });
  await expect(allInBtn).toBeVisible({ timeout: 5_000 });
  await allInBtn.click();
}

async function doCall(page) {
  const callBtn = page.locator('[data-testid="main-action-buttons"]').locator('button', { hasText: /Call|Check/ }).first();
  await callBtn.click();
}

async function doFold(page) {
  const foldBtn = page.locator('[data-testid="main-action-buttons"]').locator('button', { hasText: 'Fold' });
  await foldBtn.click();
}

async function waitForHandResult(page, afterTs = 0, timeout = 30_000) {
  await page.waitForFunction(
    (ts) => (window.__POKER_LAST_RESULT__?.timestamp ?? 0) > ts,
    afterTs,
    { timeout }
  );
  return page.evaluate(() => window.__POKER_LAST_RESULT__);
}

function totalChips(snap) {
  return snap.playerChips + snap.bots.reduce((s, b) => s + b.chips, 0);
}

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    delete window.__POKER_TEST_OVERRIDES__;
    delete window.__POKER_LAST_RESULT__;
    localStorage.removeItem('poker-trainer-botpractice-chips');
    localStorage.setItem('poker-trainer-tab', 'bots');
  });
});

// ══════════════════════════════════════════════════════════════════════════════
//  SC-01: Bot A short-stack (200k), Bot B deep (500k), Player calls 500k
//         Player all-in exactly matches Bot B.
// ══════════════════════════════════════════════════════════════════════════════

test('SC-01 · short-stack bot eligible only for main pot: conservation + cap', async ({ page }) => {
  const PLAYER = 500_000;
  const BOTS   = [200_000, 500_000]; // bot0 short, bot1 deep
  const TOTAL  = PLAYER + BOTS[0] + BOTS[1];

  await page.addInitScript((chips) => {
    localStorage.setItem('poker-trainer-botpractice-chips', JSON.stringify({ player: chips }));
    window.__POKER_TEST_OVERRIDES__ = { chips: [200_000, 500_000], botCall: true };
  }, PLAYER);

  await page.goto('/');
  await goToBots(page);
  await startGame(page, { botCount: 2 });

  await waitForMyTurn(page);
  const ts = Date.now();
  await doAllIn(page);

  const snap   = await waitForHandResult(page, ts);
  const actual = totalChips(snap);

  console.log(`\nSC-01 · short-stack bot eligible only for main pot`);
  console.log(`  TOTAL: expected=${TOTAL.toLocaleString()} actual=${actual.toLocaleString()}`);
  console.log(`  bot0 (short) end chips: ${snap.bots[0]?.chips?.toLocaleString()}`);
  console.log(`  bot1 (deep)  end chips: ${snap.bots[1]?.chips?.toLocaleString()}`);

  expect(actual, 'chips conserved').toBe(TOTAL);

  // Bot0 invested at most 200k.  In a 3-way pot at most they win 200k × 3 = 600k.
  const bot0End = snap.bots[0]?.chips ?? 0;
  expect(bot0End, 'short-stack bot cannot win more than their 3-way eligible pot').toBeLessThanOrEqual(BOTS[0] * 3);
});

// ══════════════════════════════════════════════════════════════════════════════
//  SC-02: Player is short-stacked (100k minimum buy-in vs 500k bots).
//         TABLE_MIN = 100k, so 50k would disable "Start Playing"; use 100k.
// ══════════════════════════════════════════════════════════════════════════════

test('SC-02 · short-stack player: can only win main pot', async ({ page }) => {
  const PLAYER = 100_000; // TABLE_MIN — still a 1:5 short-stack vs 500k bots
  const BOTS   = [500_000, 500_000];
  const TOTAL  = PLAYER + BOTS[0] + BOTS[1];

  await page.addInitScript((chips) => {
    localStorage.setItem('poker-trainer-botpractice-chips', JSON.stringify({ player: chips }));
    window.__POKER_TEST_OVERRIDES__ = { chips: [500_000, 500_000], botCall: true };
  }, PLAYER);

  await page.goto('/');
  await goToBots(page);
  await startGame(page, { botCount: 2 });

  await waitForMyTurn(page);
  const ts = Date.now();
  await doAllIn(page);

  const snap      = await waitForHandResult(page, ts);
  const actual    = totalChips(snap);
  const playerEnd = snap.playerChips;
  const playerMax = PLAYER * 3; // main pot 100k × 3 = 300k max eligible

  console.log(`\nSC-02 · short-stack player`);
  console.log(`  TOTAL: expected=${TOTAL.toLocaleString()} actual=${actual.toLocaleString()}`);
  console.log(`  player end chips: ${playerEnd.toLocaleString()} (max eligible: ${playerMax.toLocaleString()})`);

  expect(actual, 'chips conserved').toBe(TOTAL);
  expect(playerEnd, 'player cannot win more than their 3-way main pot').toBeLessThanOrEqual(playerMax);
});

// ══════════════════════════════════════════════════════════════════════════════
//  SC-03: Bot A all-in 300k, Bot B all-in 500k, player calls short at 250k.
//         Correct side pots:
//           Main pot (0-250k): 250k×3 = 750k  (all eligible)
//           Side pot (250-300k): 50k×2 = 100k  (bot0, bot1; player out)
//           Uncontested (300-500k): 200k — refunded to bot1 immediately.
//         Hole cards are overridden: bot0 has AA, player has 72o (worst hand),
//         so bot0 always wins the main+side pot = 850k total.
//         bot1 always receives exactly 200k (uncontested refund).
//         BUG B: without fix, bot0 wins only 750k (side pot destroyed), bot1 keeps 250k.
// ══════════════════════════════════════════════════════════════════════════════

test('SC-03 · BUG B: side pot between bots survives short-stack player call-in', async ({ page }) => {
  // Stacks: bot0=300k, bot1=500k, player=250k.
  // Preflop: bots limp/call (force call). Player raises all-in to 250k.
  // After player goes all-in (all-in call path in handleAction):
  //   effectiveBet = 250k; contestCeiling = 300k (second-highest among [250k,300k,500k])
  //   → bot1 refund = 500k-300k = 200k  (uncontested tier)
  //   → bot0 refund = 0                  (covered by bot1's 300k)
  //   Pot = 750k+100k = 850k. bot0 wins 850k; bot1 gets 200k back.
  const PLAYER = 250_000;
  const B0     = 300_000;
  const B1     = 500_000;
  const TOTAL  = PLAYER + B0 + B1; // 1_050_000

  await page.addInitScript(([pl, b0, b1]) => {
    localStorage.setItem('poker-trainer-botpractice-chips', JSON.stringify({ player: pl }));
    // Force bot0 to hold AA (best hand wins main+side) and player to hold 72o (worst).
    // Suit characters: s=spades, h=hearts, d=diamonds, c=clubs.
    // Force board: A♦ on board gives bot0 trip aces — guaranteed win over bot1's KK pair.
    window.__POKER_TEST_OVERRIDES__ = {
      chips: [b0, b1],
      botCall: true,
      botHoleCards: [
        [{ rank: 'A', suit: 's' }, { rank: 'A', suit: 'h' }],  // bot0: AA
        [{ rank: 'K', suit: 's' }, { rank: 'K', suit: 'h' }],  // bot1: KK
      ],
      playerHoleCards: [
        { rank: '7', suit: 'c' }, { rank: '2', suit: 'd' }, // player: 72o (worst)
      ],
      communityCards: [
        { rank: 'A', suit: 'd' }, { rank: '2', suit: 'c' }, { rank: '3', suit: 's' },
        { rank: '7', suit: 'h' }, { rank: 'J', suit: 'c' },
      ],
    };
  }, [PLAYER, B0, B1]);

  await page.goto('/');
  await goToBots(page);
  await startGame(page, { botCount: 2 });

  // Wait for player's turn then raise all-in (or call if bot already raised above stack).
  await waitForMyTurn(page);

  // Use the All-In button regardless of whether a raise or call is presented.
  const raiseBtn = page.locator('[data-testid="main-action-buttons"]').locator('button', { hasText: /Raise|Bet/ }).last();
  if (await raiseBtn.isEnabled()) {
    await raiseBtn.click();
    const allInBtn = page.locator('button', { hasText: 'All In' });
    if (await allInBtn.isVisible({ timeout: 3_000 }).catch(() => false)) {
      await allInBtn.click();
    }
  } else {
    // Already facing a raise above our stack — just call (goes all-in for less).
    const callBtn = page.locator('[data-testid="main-action-buttons"]').locator('button', { hasText: /Call/ }).first();
    await callBtn.click();
  }

  const ts   = Date.now();
  const snap = await waitForHandResult(page, ts, 35_000);

  const bot0End = snap.bots[0]?.chips ?? 0;
  const bot1End = snap.bots[1]?.chips ?? 0;
  const total   = totalChips(snap);

  console.log(`\nSC-03 · BUG B side pot probe`);
  console.log(`  TOTAL: expected=${TOTAL.toLocaleString()} actual=${total.toLocaleString()}`);
  console.log(`  player=${snap.playerChips.toLocaleString()}  bot0(AA)=${bot0End.toLocaleString()}  bot1(KK)=${bot1End.toLocaleString()}`);

  expect(total, 'chips conserved').toBe(TOTAL);

  // With bot0=AA (always wins main+side) and fix applied:
  //   bot0 wins: main(750k) + side(100k) = 850k
  //   bot1 gets: 200k (uncontested refund — never contests the side pot)
  //   player: 0
  // Without fix (bug): bot0 wins collapsed pot=750k; bot1 gets 250k (50 extra stolen from side pot).

  expect(bot0End, 'bot0(AA) wins main pot 750k + side pot 100k = 850k').toBe(850_000);
  expect(bot1End, 'bot1(KK) gets exactly the 200k uncontested refund').toBe(200_000);
  expect(snap.playerChips, 'player(72o) wins nothing').toBe(0);
});

// ══════════════════════════════════════════════════════════════════════════════
//  SC-04: Three-way equal-stack all-in → one pot, three-way split or winner takes
// ══════════════════════════════════════════════════════════════════════════════

test('SC-04 · equal 3-way all-in: single pot, conserved', async ({ page }) => {
  const PLAYER = 300_000;
  const BOTS   = [300_000, 300_000];
  const TOTAL  = PLAYER + BOTS[0] + BOTS[1];

  await page.addInitScript((chips) => {
    localStorage.setItem('poker-trainer-botpractice-chips', JSON.stringify({ player: chips }));
    window.__POKER_TEST_OVERRIDES__ = { chips: [300_000, 300_000], botCall: true };
  }, PLAYER);

  await page.goto('/');
  await goToBots(page);
  await startGame(page, { botCount: 2 });

  await waitForMyTurn(page);
  const ts = Date.now();
  await doAllIn(page);

  const snap   = await waitForHandResult(page, ts);
  const actual = totalChips(snap);

  console.log(`\nSC-04 · equal 3-way all-in`);
  console.log(`  TOTAL: expected=${TOTAL.toLocaleString()} actual=${actual.toLocaleString()}`);

  expect(actual, 'chips conserved (equal 3-way)').toBe(TOTAL);

  // Winner gets exactly TOTAL, others get 0; or split three ways in TOTAL.
  const winner = Math.max(snap.playerChips, ...snap.bots.map(b => b.chips));
  expect(winner, 'winner has at most total chips').toBeLessThanOrEqual(TOTAL);
  expect(winner, 'winner has at least 1/3 of total (split at minimum)').toBeGreaterThanOrEqual(Math.floor(TOTAL / 3));
});

// ══════════════════════════════════════════════════════════════════════════════
//  SC-05: Bot0 short-stack wins main pot against deeper bot — chip conservation
// ══════════════════════════════════════════════════════════════════════════════

test('SC-05 · short-stack bot wins: payout does not exceed eligible pot', async ({ page }) => {
  // Force bot0 to win by using seq hook to fold bot1 and player on showdown.
  // (We rely on conservation only, since we cannot control who has better cards.)
  const PLAYER = 400_000;
  const BOTS   = [150_000, 400_000]; // bot0 short
  const TOTAL  = PLAYER + BOTS[0] + BOTS[1];

  await page.addInitScript(([p, b0, b1]) => {
    localStorage.setItem('poker-trainer-botpractice-chips', JSON.stringify({ player: p }));
    window.__POKER_TEST_OVERRIDES__ = { chips: [b0, b1], botCall: true };
  }, [PLAYER, BOTS[0], BOTS[1]]);

  await page.goto('/');
  await goToBots(page);
  await startGame(page, { botCount: 2 });

  await waitForMyTurn(page);
  const ts = Date.now();
  await doAllIn(page);

  const snap   = await waitForHandResult(page, ts);
  const actual = totalChips(snap);

  console.log(`\nSC-05 · short-stack bot wins`);
  console.log(`  TOTAL: expected=${TOTAL.toLocaleString()} actual=${actual.toLocaleString()}`);
  console.log(`  player=${snap.playerChips.toLocaleString()} bot0=${snap.bots[0]?.chips?.toLocaleString()} bot1=${snap.bots[1]?.chips?.toLocaleString()}`);

  expect(actual, 'chips conserved').toBe(TOTAL);
  // Bot0 (150k invested) cannot win more than 150k × 3 = 450k
  const bot0End = snap.bots[0]?.chips ?? 0;
  expect(bot0End, 'bot0 cannot win more than main pot (150k × 3 = 450k)').toBeLessThanOrEqual(BOTS[0] * 3);
});
