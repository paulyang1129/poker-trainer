/**
 * Calling a raise bigger than your stack (Paul, Dec 25): the Call button shows
 * and puts in only what you have, and the raiser's uncalled extra goes back.
 *
 * CA-01: Bots cash table, 100,000 vs a bot with 1,000,000 that raises to 300,000
 *        preflop. Call reads 99,000 with "all in" under it, the status line "99,000 to call
 *        (all in)", calling commits 99,000, and every chip is still there at the end.
 */
import { test, expect } from '@playwright/test';

const gs = (page) => page.evaluate(() => window.__POKER_STATE__);

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    delete window.__POKER_TEST_OVERRIDES__;
    delete window.__POKER_LAST_RESULT__;
    localStorage.removeItem('poker-trainer-botpractice-chips');
    localStorage.setItem('poker-trainer-tab', 'bots');
  });
});

test('CA-01 · raise bigger than your stack: Call shows and puts in your stack', async ({ page }) => {
  const PLAYER = 100_000;
  const BOT    = 1_000_000;
  await page.addInitScript((chips) => {
    localStorage.setItem('poker-trainer-botpractice-chips', JSON.stringify({ player: chips }));
    window.__POKER_TEST_OVERRIDES__ = { chips: [1_000_000], botPreflopRaise: 300_000, botActionDelay: 50 };
  }, PLAYER);

  await page.goto('/');
  await page.locator('button', { hasText: 'Bots' }).click();
  await expect(page.locator('button', { hasText: 'Start Playing' })).toBeVisible({ timeout: 8_000 });
  await page.locator('button').filter({ hasText: /^1$/ }).click();
  await page.locator('button', { hasText: 'Start Playing' }).click();
  await page.waitForFunction(() => window.__POKER_STATE__?.phase !== 'setup', null, { timeout: 10_000 });

  const main = page.locator('[data-testid="main-action-buttons"]');
  const fold = main.locator('button', { hasText: 'Fold' });

  // Limp or check until the bot's 300,000 raise is in front of you.
  let s;
  const end = Date.now() + 20_000;
  for (;;) {
    if (Date.now() > end) throw new Error('the bot never raised past your stack');
    s = await gs(page);
    if (s && !s.botActing && s.owedToCall > s.playerChips && await fold.isEnabled().catch(() => false)) break;
    if (s && !s.botActing && s.owedToCall <= 1_000 && await fold.isEnabled().catch(() => false)) {
      await main.locator('button', { hasText: s.toCall > 0 ? 'Call' : 'Check' }).first().click({ timeout: 1_000 }).catch(() => {});
    }
    await page.waitForTimeout(30);
  }

  const stack = s.playerChips;
  console.log(`CA-01 · facing ${s.owedToCall} with ${stack} behind; toCall=${s.toCall}`);
  expect(s.toCall, 'toCall is capped at your stack').toBe(stack);
  const fmt = (n) => n.toLocaleString('en-US');
  const callBtn = main.locator('[data-testid="action-call"]');
  await expect(callBtn.locator('[data-testid="call-all-in"]')).toBeVisible();
  await expect(callBtn).toContainText(fmt(stack));
  await expect(callBtn).not.toContainText(fmt(s.owedToCall));
  await expect(page.locator('[data-testid="turn-status"]')).toContainText(`${fmt(stack)} to call (all in)`);

  const ts = Date.now();
  await callBtn.click();
  await page.waitForFunction(() => window.__POKER_STATE__?.playerChips === 0, null, { timeout: 5_000 });

  const res = await page.waitForFunction((t) => (window.__POKER_LAST_RESULT__?.timestamp ?? 0) > t ? window.__POKER_LAST_RESULT__ : null, ts, { timeout: 30_000 }).then(h => h.jsonValue());
  const total = res.playerChips + res.bots.reduce((a, b) => a + b.chips, 0);
  console.log(`CA-01 · end: you ${res.playerChips}, bot ${res.bots[0].chips}, total ${total}`);
  expect(total, 'every chip is still on the table').toBe(PLAYER + BOT);
  // Only 100,000 of the bot's chips could be won: you end with 0, half (a split) or double.
  expect([0, PLAYER, 2 * PLAYER]).toContain(res.playerChips);
});
