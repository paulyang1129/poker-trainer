/**
 * Fold play-out: after the player folds with two or more bots still in, the bots
 * finish the hand (faster than a live hand), so the player sees the rest of the
 * board come out and who wins. With one bot left the hand ends at once.
 *
 * FP-01  Fold preflop, three bots limp and check down: flop, turn and river come
 *        out, the bots' cards are shown, a bot wins, and every chip is kept.
 * FP-02  Same at real speed: the play-out is quicker than a live hand but still
 *        shows each street.
 * FP-03  While the hand plays out there are no action buttons, and clicks can't
 *        act for the player.
 * FP-04  Standing up during the play-out goes to the setup screen and stays there,
 *        and the folded hand is still saved to the history and the session summary.
 * FP-05  Many folded hands in a row keep every chip (bots bet, raise and fold).
 */
import { test, expect } from '@playwright/test';

const STREETS = ['preflop', 'flop', 'turn', 'river'];

async function gs(page) {
  return page.evaluate(() => window.__POKER_STATE__);
}

async function goToBots(page) {
  await page.goto('/', { waitUntil: 'networkidle' });
  await page.locator('button', { hasText: 'Bots' }).click();
  await expect(page.locator('button', { hasText: 'Start Playing' })).toBeVisible({ timeout: 8_000 });
}

async function startGame(page, botCount) {
  await page.locator('button').filter({ hasText: new RegExp(`^${botCount}$`) }).click();
  await page.locator('button', { hasText: 'Start Playing' }).click();
  await page.waitForFunction(() => window.__POKER_STATE__?.phase !== 'setup', null, { timeout: 10_000 });
}

async function waitForMyTurn(page, timeout = 20_000) {
  const fold = page.locator('[data-testid="main-action-buttons"]').locator('button', { hasText: 'Fold' });
  await expect(fold).toBeEnabled({ timeout });
}

async function fold(page) {
  await page.locator('[data-testid="main-action-buttons"]').locator('button', { hasText: 'Fold' }).click();
}

function tableTotal(s) {
  return s.playerChips + s.pot + s.bots.reduce((t, b) => t + b.chips, 0);
}

// Records every phase the table passes through until the hand's result.
async function trackPhasesUntilResult(page, timeout = 30_000) {
  await page.evaluate(() => {
    window.__FP_LOG__ = [];
    window.__FP_TIMER__ = setInterval(() => {
      const s = window.__POKER_STATE__;
      if (!s) return;
      const last = window.__FP_LOG__[window.__FP_LOG__.length - 1];
      if (s.phase !== last) window.__FP_LOG__.push(s.phase);
    }, 15);
  });
  await page.waitForFunction(() => window.__POKER_STATE__?.phase === 'result', null, { timeout });
  return page.evaluate(() => {
    clearInterval(window.__FP_TIMER__);
    // The wait can see 'result' before the next 15 ms sample logs it.
    const log = window.__FP_LOG__;
    if (log[log.length - 1] !== 'result') log.push('result');
    return log;
  });
}

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('poker-trainer-botpractice-chips', JSON.stringify({ player: 5_000_000 }));
  });
});

test('FP-01 · fold preflop: the bots play the hand out to a showdown', async ({ page }) => {
  await page.addInitScript(() => {
    // Bots limp and never bet, so all three reach the river.
    window.__POKER_TEST_OVERRIDES__ = { botCall: true, botNeverBet: true, botActionDelay: 30, nextHandDelay: 60_000 };
  });
  await goToBots(page);
  await startGame(page, 3);
  await waitForMyTurn(page);

  const before = await gs(page);
  expect(before.phase).toBe('preflop');
  const total = tableTotal(before);
  const liveBots = before.bots.filter(b => !b.folded).length;
  test.skip(liveBots < 2, 'a bot raised preflop and the others folded');

  await fold(page);
  // At the showdown, before the result, the bots still in show their cards.
  await page.waitForFunction(() => {
    const s = window.__POKER_STATE__;
    return s?.phase === 'river' && s.revealed;
  }, null, { timeout: 20_000 });
  const shownBots = (await gs(page)).bots.filter(b => !b.folded).length;
  expect(shownBots).toBeGreaterThanOrEqual(2);
  const faceUp = await page.locator('[data-face-up="true"]').count();
  expect(faceUp, 'the five board cards and the hands of the bots still in').toBeGreaterThanOrEqual(5 + 2 * shownBots);

  await page.waitForFunction(() => window.__POKER_STATE__?.phase === 'result', null, { timeout: 10_000 });
  const after = await gs(page);
  expect(after.result.message).toMatch(/wins/);
  expect(after.result.sub).toMatch(/^You folded/);
  expect(after.revealed, 'bots that reached the showdown show their cards').toBe(true);
  expect(tableTotal(after), 'every chip is kept').toBe(total);
  expect(after.playerChips, 'a folded player wins nothing').toBe(before.playerChips);
});

test('FP-02 · the play-out runs faster than a live hand at real speed', async ({ page }) => {
  test.setTimeout(60_000);
  await page.addInitScript(() => {
    window.__POKER_TEST_OVERRIDES__ = { botCall: true, botNeverBet: true, nextHandDelay: 60_000 };
  });
  await goToBots(page);
  await startGame(page, 3);
  await waitForMyTurn(page);
  const before = await gs(page);
  test.skip(before.bots.filter(b => !b.folded).length < 2, 'not enough bots still in');

  const t0 = Date.now();
  await fold(page);
  const phases = await trackPhasesUntilResult(page);
  const took = Date.now() - t0;

  expect(phases).toEqual(expect.arrayContaining(['flop', 'turn', 'river', 'result']));
  // Three streets with a pause each, a few quick checks and the pot going to the winner.
  expect(took, `play-out took ${took} ms`).toBeLessThan(9_000);
  expect(took, `play-out took ${took} ms`).toBeGreaterThan(1_000);
});

test('FP-03 · no action buttons while the hand plays out', async ({ page }) => {
  await page.addInitScript(() => {
    window.__POKER_TEST_OVERRIDES__ = { botCall: true, botNeverBet: true, botActionDelay: 200, watchStreetDelay: 600, nextHandDelay: 60_000 };
  });
  await goToBots(page);
  await startGame(page, 3);
  await waitForMyTurn(page);
  const before = await gs(page);
  test.skip(before.bots.filter(b => !b.folded).length < 2, 'not enough bots still in');

  await fold(page);
  await expect(page.locator('[data-testid="watching-pill"]')).toBeVisible({ timeout: 3_000 });
  await expect(page.locator('[data-testid="main-action-buttons"]')).toHaveCount(0);

  const mid = await gs(page);
  expect(mid.watching).toBe(true);
  expect(STREETS).toContain(mid.phase);

  await page.waitForFunction(() => window.__POKER_STATE__?.phase === 'result', null, { timeout: 20_000 });
  const after = await gs(page);
  expect(after.playerChips).toBe(before.playerChips);
});

test('FP-04 · standing up during the play-out goes to setup and stays there', async ({ page }) => {
  await page.addInitScript(() => {
    window.__POKER_TEST_OVERRIDES__ = { botCall: true, botNeverBet: true, botActionDelay: 300, watchStreetDelay: 800, nextHandDelay: 60_000 };
  });
  await goToBots(page);
  await startGame(page, 3);
  await waitForMyTurn(page);
  const before = await gs(page);
  test.skip(before.bots.filter(b => !b.folded).length < 2, 'not enough bots still in');

  await fold(page);
  await expect(page.locator('[data-testid="watching-pill"]')).toBeVisible({ timeout: 3_000 });
  await page.locator('[data-testid="stand-up-btn"]').click();
  await page.waitForFunction(() => window.__POKER_STATE__?.phase === 'setup', null, { timeout: 5_000 });

  // The play-out's timers must not pull the table back into a hand.
  await page.waitForTimeout(4_000);
  expect((await gs(page)).phase).toBe('setup');
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('poker-trainer-botpractice-chips')).player);
  expect(saved, 'the bank is what was left after the fold').toBe(5_000_000 - (before.handStartChips - before.playerChips));

  // The folded hand is kept: in the hand history, and in the sitting's summary.
  const history = await page.evaluate(() => JSON.parse(localStorage.getItem('__POKER_HAND_HISTORY__') || '[]'));
  expect(history.length, 'the hand left during its play-out is in the history').toBe(1);
  expect(history[0].result.won).toBe(false);
  // (written this way round so a fold that cost nothing compares 0 with 0, not -0)
  expect(history[0].result.playerNet).toBe(before.playerChips - before.handStartChips);
  await expect(page.locator('[data-testid="session-summary"]')).toContainText('1hands');
});

test('FP-05 · many folded hands keep every chip', async ({ page }) => {
  test.setTimeout(120_000);
  await page.addInitScript(() => {
    window.__POKER_TEST_OVERRIDES__ = { botActionDelay: 10, watchStreetDelay: 30, nextHandDelay: 50, commitResultDelay: 20 };
  });
  await goToBots(page);
  await startGame(page, 5);

  let playedOut = 0;
  for (let i = 0; i < 25; i++) {
    await waitForMyTurn(page);
    const before = await gs(page);
    const total = tableTotal(before);
    const live = before.bots.filter(b => !b.folded).length;
    const ts = await page.evaluate(() => window.__POKER_LAST_RESULT__?.timestamp ?? 0);
    await fold(page);
    await page.waitForFunction((t) => (window.__POKER_LAST_RESULT__?.timestamp ?? 0) > t, ts, { timeout: 20_000 });
    const after = await page.evaluate(() => window.__POKER_LAST_RESULT__);
    expect(tableTotal(after), `hand ${i}: every chip is kept`).toBe(total);
    expect(after.playerChips, `hand ${i}: a folded player wins nothing`).toBe(before.playerChips);
    if (live >= 2) playedOut++;
    await page.waitForFunction(() => ['preflop', 'gameover', 'busted'].includes(window.__POKER_STATE__?.phase) && !window.__POKER_STATE__?.watching, null, { timeout: 10_000 });
    if (['gameover', 'busted'].includes((await gs(page)).phase)) break;
  }
  expect(playedOut, 'some hands were played out after the fold').toBeGreaterThan(5);
});
