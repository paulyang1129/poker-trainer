/**
 * Buying back in after busting at a Bots cash table (BuyBackDialog.jsx).
 *
 * BB-01: busting keeps the table and opens the dialog (bank 1,000,000, buy-in
 *        100,000). It starts on the first buy-in; picking 200 BB and buying
 *        deals the next hand with the same bots, 200,000 brought, and 700,000
 *        left in reserve.
 * BB-02: Leave table from the dialog goes to setup with the bank kept and the
 *        session summary shown.
 * BB-03: a bank that can't cover the 100,000 minimum is offered only the
 *        100K free package (not the shop): claiming it turns the dialog into a
 *        buy-in, and buying deals the next hand.
 * BB-04: with the 100K package already claimed this hour, the offer waits
 *        ("Free $100,000 in …") and nothing bigger is offered.
 *
 * Three bots with 10,000,000 each call every bet (botCall), so the player's
 * all-in busts them within a few hands and never clears the table.
 */
import { test, expect } from '@playwright/test';

const gs = (page) => page.evaluate(() => window.__POKER_STATE__);

async function open(page, bank, claims = null) {
  await page.addInitScript(({ bank, claims }) => {
    if (!sessionStorage.getItem('bb-seeded')) {
      localStorage.setItem('poker-trainer-botpractice-chips', JSON.stringify({ player: bank }));
      localStorage.removeItem('poker-trainer-chip-shop');
      if (claims) localStorage.setItem('poker-trainer-chip-shop', JSON.stringify({ claims: claims === 'now' ? { beginner: Date.now() } : claims }));
      localStorage.removeItem('poker-trainer-botLevel');
      sessionStorage.setItem('bb-seeded', '1');
    }
    localStorage.setItem('poker-trainer-tab', 'bots');
    window.__POKER_TEST_OVERRIDES__ = {
      defaultBuyInBB: 100,
      chips: [10_000_000, 10_000_000, 10_000_000],
      botCall: true,
      nextHandDelay: 300,
    };
  }, { bank, claims });
  await page.goto('/');
  await expect(page.locator('button', { hasText: 'Start Playing' })).toBeVisible({ timeout: 10_000 });
  await page.locator('button').filter({ hasText: /^3$/ }).click();
  await page.locator('button', { hasText: 'Start Playing' }).click();
  await page.waitForFunction(() => window.__POKER_STATE__?.phase && window.__POKER_STATE__.phase !== 'setup', null, { timeout: 10_000 });
}

// Shove every hand until the player busts.
async function bust(page) {
  for (let h = 0; h < 30; h++) {
    const s = await gs(page);
    if (s?.phase === 'busted') return s;
    expect(s?.phase, 'the table is never cleared by 10M-stack bots').not.toBe('gameover');
    const main = page.locator('[data-testid="main-action-buttons"]');
    const ready = await main.locator('button', { hasText: 'Fold' }).isEnabled({ timeout: 300 }).catch(() => false);
    if (ready) {
      await main.locator('button', { hasText: /Raise|Bet/ }).last().click().catch(() => {});
      await page.locator('button', { hasText: 'All In' }).first().click({ timeout: 3_000 }).catch(() => {});
    }
    await page.waitForFunction(() => ['preflop', 'busted', 'gameover'].includes(window.__POKER_STATE__?.phase)
      && !window.__POKER_STATE__?.handEnding, null, { timeout: 20_000 }).catch(() => {});
    await page.waitForTimeout(200);
  }
  const s = await gs(page);
  expect(s?.phase, 'player busted within 30 all-ins').toBe('busted');
  return s;
}

test('BB-01 · busting opens buy back in; buying keeps the table', async ({ page }) => {
  test.setTimeout(180_000);
  await open(page, 1_000_000);
  const busted = await bust(page);
  expect(busted.playerChips).toBe(0);
  const dialog = page.getByTestId('buyback-dialog');
  await expect(dialog).toBeVisible();
  await expect(page.getByTestId('buyback-text')).toContainText('$900,000');
  await expect(page.getByTestId('buyback-amount')).toHaveValue('100,000');
  // Still at the table: the bots and the hand's result stay behind the dialog.
  await expect(page.getByTestId('hand-result')).toBeVisible();

  const botsBefore = busted.bots.filter(b => b.chips > 0).map(b => b.name);
  await page.getByTestId('buyback-pick-200').click();
  await expect(page.getByTestId('buyback-amount')).toHaveValue('200,000');
  await expect(page.getByTestId('buyback-buy')).toHaveText('Buy in $200,000');
  await page.getByTestId('buyback-buy').click();

  await expect(dialog).toHaveCount(0);
  await page.waitForFunction(() => window.__POKER_STATE__?.phase === 'preflop', null, { timeout: 10_000 });
  const s = await gs(page);
  expect(s.reserve).toBe(700_000);
  expect(s.playerChips + s.playerStreetBet, '200,000 brought to the table').toBe(200_000);
  expect(s.bots.map(b => b.name), 'same bots in their seats').toEqual(botsBefore);
  await expect.poll(async () => {
    const now = await gs(page);
    const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('poker-trainer-botpractice-chips')).player);
    return saved - now.playerChips;
  }, { message: 'bank = reserve + stack' }).toBe(700_000);
});

test('BB-02 · leave table from the dialog keeps the bank', async ({ page }) => {
  test.setTimeout(180_000);
  await open(page, 1_000_000);
  await bust(page);
  await page.getByTestId('buyback-leave').click();
  await expect(page.locator('button', { hasText: 'Start Playing' })).toBeVisible({ timeout: 5_000 });
  await expect(page.getByTestId('session-summary')).toBeVisible();
  await expect(page.getByTestId('session-summary')).toContainText('100,000');
  const s = await gs(page);
  expect(s.phase).toBe('setup');
  expect(s.playerChips, 'bank back at setup').toBe(900_000);
});

test('BB-03 · short bank: free chips, then buy back in', async ({ page }) => {
  test.setTimeout(180_000);
  await open(page, 100_000);
  await bust(page);
  await expect(page.getByTestId('buyback-text')).toContainText('needs at least $100,000');
  await expect(page.getByTestId('buyback-buy')).toHaveCount(0);
  await expect(page.getByTestId('buyback-get-chips')).toHaveText('Get $100,000 free');
  await page.getByTestId('buyback-get-chips').click();
  await expect(page.getByTestId('chip-shop'), 'the shop is not opened').toHaveCount(0);
  await expect(page.getByTestId('buyback-buy')).toHaveText('Buy in $100,000');
  await page.getByTestId('buyback-buy').click();
  await page.waitForFunction(() => window.__POKER_STATE__?.phase === 'preflop', null, { timeout: 10_000 });
  const s = await gs(page);
  expect(s.reserve).toBe(0);
  expect(s.playerChips + s.playerStreetBet).toBe(100_000);
});

test('BB-04 · free chips already claimed this hour: the offer waits', async ({ page }) => {
  test.setTimeout(180_000);
  await open(page, 100_000, 'now');
  await bust(page);
  const btn = page.getByTestId('buyback-get-chips');
  await expect(btn).toBeDisabled();
  await expect(btn).toContainText(/Free \$100,000 in \d+[hm]/);
  await expect(page.getByTestId('buyback-dialog')).not.toContainText('500,000');
  await page.getByTestId('buyback-leave').click();
  await expect(page.locator('button', { hasText: 'Start Playing' })).toBeVisible({ timeout: 5_000 });
});
