/**
 * Targeted side-pot tests — verify chip distribution correctness when players
 * have different stack sizes and some go all-in.
 *
 * SP-01: Equal stacks, 2-way all-in — no side pot needed, baseline conservation
 * SP-02: Short-stack bot, 3-way — player all-in, one bot short → side pot created
 * SP-03: Short-stack player, 3-way — player is the short stack going all-in
 * SP-04: 5-way mixed stacks — maximum side-pot complexity, conservation only
 */
import { test, expect } from '@playwright/test';

// ── Helpers ───────────────────────────────────────────────────────────────────

async function gs(page) {
  return page.evaluate(() => window.__POKER_STATE__);
}

async function waitFor(page, fn, timeout = 20_000) {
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

async function waitForMyTurn(page, timeout = 15_000) {
  const foldBtn = page.locator('[data-testid="main-action-buttons"]').locator('button', { hasText: 'Fold' });
  await expect(foldBtn).toBeEnabled({ timeout });
}

async function doAllIn(page) {
  await page.locator('[data-testid="main-action-buttons"]').locator('button', { hasText: /Raise|Bet/ }).last().click();
  const allInBtn = page.locator('button', { hasText: 'All In' });
  await expect(allInBtn).toBeVisible({ timeout: 5_000 });
  await allInBtn.click();
}

async function waitForHandResult(page, afterTs = 0, timeout = 25_000) {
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
    delete window.__POKER_TEST_CHIPS__;
    delete window.__POKER_LAST_RESULT__;
    delete window.__POKER_TEST_BOT_PREFLOP_RAISE__;
    delete window.__POKER_TEST_BOT_STYLE__;
    delete window.__POKER_TEST_BOT_FOLD__;
    delete window.__POKER_TEST_BOT_CALL__;
  });
  await page.addInitScript(() => {
    localStorage.removeItem('poker-trainer-botpractice-chips');
    localStorage.setItem('poker-trainer-tab', 'bots');
  });
});

// ══════════════════════════════════════════════════════════════════════════════
//  SP-01: Equal stacks, 2-way all-in — no side pot needed
// ══════════════════════════════════════════════════════════════════════════════

test('SP-01 · equal stacks all-in: chip conservation, no side pot', async ({ page }) => {
  const PLAYER_CHIPS = 200_000;
  const BOT_CHIPS    = [200_000];
  const TOTAL        = PLAYER_CHIPS + BOT_CHIPS[0];

  await page.addInitScript((chips) => {
    localStorage.setItem('poker-trainer-botpractice-chips', JSON.stringify({ player: chips }));
    window.__POKER_TEST_CHIPS__    = [200_000];
    window.__POKER_TEST_BOT_CALL__ = true;
  }, PLAYER_CHIPS);

  await page.goto('/');
  await goToBots(page);
  await startGame(page, { botCount: 1 });

  await waitForMyTurn(page);
  const ts = Date.now();
  await doAllIn(page);

  const snap   = await waitForHandResult(page, ts);
  const actual = totalChips(snap);

  console.log(`\nSP-01 · Equal stacks all-in`);
  console.log(`  EXPECTED total: $${TOTAL.toLocaleString()}`);
  console.log(`  ACTUAL   total: $${actual.toLocaleString()}`);
  console.log(`  ${actual === TOTAL ? 'PASS ✓' : 'FAIL ✗'}`);

  expect(actual, `chips must be conserved (expected ${TOTAL}, got ${actual})`).toBe(TOTAL);
});

// ══════════════════════════════════════════════════════════════════════════════
//  SP-02: Short-stack bot in 3-way — side pot created between deeper stacks
// ══════════════════════════════════════════════════════════════════════════════

test('SP-02 · short-stack bot: side pot created, chip conservation', async ({ page }) => {
  // Bot0 is very short — will go all-in on blind, creating a main pot + side pot.
  // Player and Bot1 contest the side pot between themselves.
  const PLAYER_CHIPS = 200_000;
  const BOT_CHIPS    = [3_000, 200_000]; // bot0=short, bot1=deep
  const TOTAL        = PLAYER_CHIPS + BOT_CHIPS[0] + BOT_CHIPS[1];

  await page.addInitScript((chips) => {
    localStorage.setItem('poker-trainer-botpractice-chips', JSON.stringify({ player: chips }));
    window.__POKER_TEST_CHIPS__    = [3_000, 200_000];
    window.__POKER_TEST_BOT_CALL__ = true;
  }, PLAYER_CHIPS);

  await page.goto('/');
  await goToBots(page);
  await startGame(page, { botCount: 2 });

  await waitForMyTurn(page);
  const ts = Date.now();
  await doAllIn(page);

  const snap   = await waitForHandResult(page, ts);
  const actual = totalChips(snap);

  console.log(`\nSP-02 · Short-stack bot (3-way)`);
  console.log(`  EXPECTED total: $${TOTAL.toLocaleString()}`);
  console.log(`  ACTUAL   total: $${actual.toLocaleString()}`);
  console.log(`  ${actual === TOTAL ? 'PASS ✓' : 'FAIL ✗'}`);

  expect(actual, `chips must be conserved (expected ${TOTAL}, got ${actual})`).toBe(TOTAL);

  // Short stack (bot0 = 3k) must not have gained more than 3 * numPlayers = 9k
  // i.e. their winnings are capped at their eligible main pot only.
  const shortBotIdx = 0;
  const shortBotEnd = snap.bots[shortBotIdx]?.chips ?? 0;
  const shortBotMax = BOT_CHIPS[0] * 3; // at most 3 × their investment (3-way main pot)
  console.log(`  short-bot end chips: ${shortBotEnd.toLocaleString()} (max eligible: ${shortBotMax.toLocaleString()})`);
  expect(shortBotEnd, `short stack must not win more than their eligible main pot (${shortBotMax})`).toBeLessThanOrEqual(shortBotMax);
});

// ══════════════════════════════════════════════════════════════════════════════
//  SP-03: Player is the shorter stack in a 3-way pot
// ══════════════════════════════════════════════════════════════════════════════

test('SP-03 · player is shorter stack: chip conservation', async ({ page }) => {
  // Player has exactly TABLE_MIN (100k); bots have 10×.
  // All go all-in — player's all-in creates a side pot for the two bots.
  const PLAYER_CHIPS = 100_000;
  const BOT_CHIPS    = [1_000_000, 1_000_000];
  const TOTAL        = PLAYER_CHIPS + BOT_CHIPS[0] + BOT_CHIPS[1];

  await page.addInitScript((chips) => {
    localStorage.setItem('poker-trainer-botpractice-chips', JSON.stringify({ player: chips }));
    window.__POKER_TEST_CHIPS__    = [1_000_000, 1_000_000];
    window.__POKER_TEST_BOT_CALL__ = true;
  }, PLAYER_CHIPS);

  await page.goto('/');
  await goToBots(page);
  await startGame(page, { botCount: 2 });

  await waitForMyTurn(page);
  const ts = Date.now();
  await doAllIn(page);

  const snap   = await waitForHandResult(page, ts);
  const actual = totalChips(snap);

  console.log(`\nSP-03 · Player is shorter stack (3-way)`);
  console.log(`  EXPECTED total: $${TOTAL.toLocaleString()}`);
  console.log(`  ACTUAL   total: $${actual.toLocaleString()}`);
  console.log(`  ${actual === TOTAL ? 'PASS ✓' : 'FAIL ✗'}`);

  // Player invested ~100k → they can only win at most 100k × 3 from the main pot.
  const playerEnd = snap.playerChips;
  const playerMax = PLAYER_CHIPS * 3;
  console.log(`  player end chips: ${playerEnd.toLocaleString()} (max eligible: ${playerMax.toLocaleString()})`);

  expect(actual, `chips must be conserved (expected ${TOTAL}, got ${actual})`).toBe(TOTAL);
  expect(playerEnd, `player must not win more than their eligible main pot (${playerMax})`).toBeLessThanOrEqual(playerMax);
});

// ══════════════════════════════════════════════════════════════════════════════
//  SP-04: 5-way game — maximum side-pot complexity
// ══════════════════════════════════════════════════════════════════════════════

test('SP-04 · 5-way mixed stacks: chip conservation across multiple side pots', async ({ page }) => {
  const PLAYER_CHIPS = 150_000;
  const BOT_CHIPS    = [50_000, 200_000, 100_000, 300_000]; // 4 bots, all different
  const TOTAL        = PLAYER_CHIPS + BOT_CHIPS.reduce((s, c) => s + c, 0);

  await page.addInitScript((chips) => {
    localStorage.setItem('poker-trainer-botpractice-chips', JSON.stringify({ player: chips }));
    window.__POKER_TEST_CHIPS__    = [50_000, 200_000, 100_000, 300_000];
    window.__POKER_TEST_BOT_CALL__ = true;
  }, PLAYER_CHIPS);

  await page.goto('/');
  await goToBots(page);
  await startGame(page, { botCount: 4 });

  await waitForMyTurn(page);
  const ts = Date.now();
  await doAllIn(page);

  const snap   = await waitForHandResult(page, ts);
  const actual = totalChips(snap);

  console.log(`\nSP-04 · 5-way mixed stacks`);
  console.log(`  EXPECTED total: $${TOTAL.toLocaleString()}`);
  console.log(`  ACTUAL   total: $${actual.toLocaleString()}`);
  console.log(`  ${actual === TOTAL ? 'PASS ✓' : 'FAIL ✗'}`);

  expect(actual, `chips must be conserved (expected ${TOTAL}, got ${actual})`).toBe(TOTAL);
});
