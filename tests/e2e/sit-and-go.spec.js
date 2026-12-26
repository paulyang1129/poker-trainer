/**
 * Sit & Go tournaments on the Bots tab (engine/sitAndGo.js, SitAndGoSetup.jsx,
 * SitAndGoResult.jsx, BotPractice.jsx).
 *
 * SNG-01: the setup shows the entry and prizes; Start takes the entry from the
 *         bank, deals 3,000-chip stacks at 25/50, and the bank doesn't follow
 *         the tournament stack
 * SNG-02: a heads-up win (tiny stacks, fixed cards) ends the tournament in 1st
 *         and pays the 200K prize into the bank; the setup then shows the record
 * SNG-03: Turbo blinds go up after 4 hands (25/50 → 50/100)
 * SNG-04: leaving mid-tournament asks first, then finishes you with no prize
 */
import { test, expect } from '@playwright/test';

const BANK_KEY = 'poker-trainer-botpractice-chips';
const bank = page => page.evaluate(k => JSON.parse(localStorage.getItem(k) || '{}').player, BANK_KEY);
const gs = page => page.evaluate(() => window.__POKER_STATE__);

async function openSng(page, bots = 1) {
  await page.goto('/');
  await page.getByTestId('mode-sng').click();
  await page.getByTestId(`sng-bots-${bots}`).click();
  await expect(page.getByTestId('sng-start')).toBeVisible();
}

function overrides(extra = {}) {
  return { botActionDelay: 10, commitResultDelay: 0, nextHandDelay: 10, ...extra };
}

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('poker-trainer-tab', 'bots');
  });
});

test('SNG-01 · entry, prizes and the first hand', async ({ page }) => {
  await page.addInitScript((o) => {
    window.__POKER_TEST_OVERRIDES__ = o;
    localStorage.setItem('poker-trainer-botpractice-chips', JSON.stringify({ player: 1_000_000 }));
  }, overrides({ botCall: true, nextHandDelay: 600000 }));
  await openSng(page, 1);
  await expect(page.getByTestId('sng-entry')).toHaveText('100K');
  await expect(page.getByTestId('sng-prize-1')).toHaveText('200K');
  await page.getByTestId('sng-bots-5').click();
  await expect(page.getByTestId('sng-prize-1')).toHaveText('390K');
  await expect(page.getByTestId('sng-prize-2')).toHaveText('210K');
  await page.getByTestId('sng-bots-1').click();

  await page.getByTestId('sng-start').click();
  await page.waitForFunction(() => window.__POKER_STATE__?.phase && window.__POKER_STATE__.phase !== 'setup');
  expect(await bank(page)).toBe(900_000);
  await expect(page.getByTestId('sng-blinds')).toContainText('25/50');
  await expect(page.getByTestId('sng-left')).toHaveText('2 of 2 left');
  const s = await gs(page);
  expect(s.bigBlind).toBe(50);
  expect(s.playerChips + s.playerStreetBet + s.bots[0].chips + s.bots[0].streetBet).toBe(6000);
  // The tournament stack is not the bank: the bank stays at 900,000 while playing.
  await page.waitForTimeout(300);
  expect(await bank(page)).toBe(900_000);
});

test('SNG-02 · a heads-up win pays the prize', async ({ page }) => {
  await page.addInitScript((o) => {
    window.__POKER_TEST_OVERRIDES__ = o;
    localStorage.setItem('poker-trainer-botpractice-chips', JSON.stringify({ player: 1_000_000 }));
  }, overrides({
    botCall: true, sngStack: 50,
    playerHoleCards: [{ rank: 'A', suit: 's' }, { rank: 'A', suit: 'h' }],
    botHoleCards: [[{ rank: '7', suit: 'c' }, { rank: '2', suit: 'd' }]],
    communityCards: [{ rank: 'K', suit: 's' }, { rank: '9', suit: 'h' }, { rank: '5', suit: 'd' }, { rank: '4', suit: 'c' }, { rank: 'J', suit: 'h' }],
  }));
  await openSng(page, 1);
  await page.getByTestId('sng-start').click();
  // You're the button (small blind) heads-up: call the rest of your 50 chips.
  const call = page.locator('[data-testid="main-action-buttons"]').locator('button', { hasText: /Call|All/ });
  if (await call.first().waitFor({ state: 'visible', timeout: 10_000 }).then(() => true).catch(() => false)) await call.first().click().catch(() => {});
  await expect(page.getByTestId('sng-result')).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId('sng-place')).toContainText('You won');
  expect(await bank(page)).toBe(1_100_000);
  await page.getByTestId('sng-done').click();
  await page.getByTestId('mode-sng').click();
  await expect(page.getByTestId('sng-record')).toContainText('1 played · 1 won');
});

test('SNG-03 · turbo blinds go up after 4 hands', async ({ page }) => {
  await page.addInitScript((o) => {
    window.__POKER_TEST_OVERRIDES__ = o;
    localStorage.setItem('poker-trainer-botpractice-chips', JSON.stringify({ player: 1_000_000 }));
  }, overrides({ botFold: true, preflopFoldIndices: [0] }));
  await openSng(page, 1);
  await page.getByTestId('sng-speed-turbo').click();
  await page.getByTestId('sng-start').click();
  // (The table seats once this tab holds the Bots seat: a moment after the click.)
  await page.waitForFunction(() => !!window.__POKER_STATE__?.sng, null, { timeout: 10_000 });
  // The bot folds to any bet preflop and you fold when it's your turn, so each
  // hand ends at once.
  const fold = page.locator('[data-testid="main-action-buttons"]').locator('button', { hasText: 'Fold' });
  const deadline = Date.now() + 45_000;
  while (((await gs(page))?.sng?.handsPlayed ?? 0) < 4 && Date.now() < deadline) {
    const s = await gs(page);
    if (s && (s.sng?.handsPlayed ?? 0) < 4) expect(s.bigBlind).toBe(50);
    if (await fold.isEnabled().catch(() => false)) await fold.click().catch(() => {});
    await page.waitForTimeout(150);
  }
  expect((await gs(page)).sng.handsPlayed).toBeGreaterThanOrEqual(4);
  expect((await gs(page)).sng.finish).toBeNull();
  await page.waitForFunction(() => window.__POKER_STATE__?.bigBlind === 100, null, { timeout: 15_000 });
  await expect(page.getByTestId('sng-blinds')).toContainText('50/100');
});

test('SNG-04 · leaving asks first and finishes you', async ({ page }) => {
  await page.addInitScript((o) => {
    window.__POKER_TEST_OVERRIDES__ = o;
    localStorage.setItem('poker-trainer-botpractice-chips', JSON.stringify({ player: 1_000_000 }));
  }, overrides({ botCall: true, nextHandDelay: 600000 }));
  await openSng(page, 1);
  await page.getByTestId('sng-start').click();
  await page.waitForFunction(() => window.__POKER_STATE__?.phase === 'preflop');
  await page.getByTestId('stand-up-btn').click();
  const dialog = page.getByTestId('leave-confirm');
  await expect(dialog).toContainText('2nd of 2');
  await dialog.locator('button', { hasText: 'Leave the tournament' }).click();
  await expect(page.getByTestId('sng-place')).toContainText('2nd of 2');
  await expect(page.getByTestId('sng-net')).toContainText('100,000');
  expect(await bank(page)).toBe(900_000);
});
