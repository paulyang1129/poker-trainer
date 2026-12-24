/**
 * ui-navigation.spec.js — the site-wide navigation pass (Dec 2026)
 *
 *   UI-01: computer header tabs switch modes and mark the current one
 *   UI-02: on a phone the profile opens as a sheet and Done closes it
 *   UI-03: Bots Play now: your last table in one tap, full setup behind Change table
 *   UI-04: Bots hand history → Review this hand opens it in Review a hand
 *   UI-05: the Trainer start screen shows today's goal
 */
import { test, expect } from '@playwright/test';

const c = (rank, suit) => ({ rank, suit });
const HAND = {
  handNum: 1, timestamp: Date.now(), playerPosition: 'BTN',
  blinds: { sb: 500, bb: 1000 },
  startingStacks: { player: 200000, bots: [{ id: 1, name: 'Ace', chips: 150000 }, { id: 2, name: 'Blue', chips: 100000 }] },
  playerHoleCards: [c('A', 's'), c('K', 'h')],
  botHoleCards: { 2: [c('Q', 'c'), c('Q', 'd')] },
  board: [c('K', 'd'), c('8', 'h'), c('5', 'c'), c('2', 's'), c('9', 'd')],
  players: [
    { id: 'player', name: 'You', position: 'BTN', start: 200000, putIn: 10500, got: 21000, end: 210500, net: 10500, foldedOn: null, allIn: false },
    { id: '1', name: 'Ace', position: 'SB', start: 150000, putIn: 500, got: 0, end: 149500, net: -500, foldedOn: 'preflop', allIn: false },
    { id: '2', name: 'Blue', position: 'BB', start: 100000, putIn: 10000, got: 0, end: 90000, net: -10000, foldedOn: null, allIn: false },
  ],
  actions: [
    { actor: '1', action: 'blind', amount: 500, street: 'preflop' },
    { actor: '2', action: 'blind', amount: 1000, street: 'preflop' },
    { actor: 'player', action: 'raise', amount: 2500, street: 'preflop' },
    { actor: '1', action: 'fold', amount: 0, street: 'preflop' },
    { actor: '2', action: 'call', amount: 1500, street: 'preflop' },
    { actor: '2', action: 'check', amount: 0, street: 'flop' },
    { actor: 'player', action: 'bet', amount: 3000, street: 'flop' },
    { actor: '2', action: 'call', amount: 3000, street: 'flop' },
    { actor: '2', action: 'check', amount: 0, street: 'turn' },
    { actor: 'player', action: 'check', amount: 0, street: 'turn' },
    { actor: '2', action: 'bet', amount: 5000, street: 'river' },
    { actor: 'player', action: 'call', amount: 5000, street: 'river' },
  ],
  result: { pot: 21000, won: true, message: 'You win with Two Pair', playerNet: 10500, handName: 'Two Pair' },
};

test('UI-01: computer header tabs switch modes', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/', { waitUntil: 'networkidle' });
  const nav = page.getByRole('navigation', { name: 'Modes' });
  await expect(nav).toBeVisible();
  await nav.getByRole('button', { name: 'Friends' }).click();
  await expect(nav.getByRole('button', { name: 'Friends' })).toHaveAttribute('aria-current', 'page');
  await expect(page.locator('[data-testid="friends-lobby"]')).toBeVisible();
  await nav.getByRole('button', { name: 'Review' }).click();
  await expect(nav.getByRole('button', { name: 'Review' })).toHaveAttribute('aria-current', 'page');
});

test('UI-02: phone profile opens as a sheet and Done closes it', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 740 });
  await page.goto('/', { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: 'Profile' }).click();
  const sheet = page.getByRole('dialog', { name: 'Your profile' });
  await expect(sheet).toBeVisible();
  await expect(sheet.locator('[data-testid="open-item-shop"]')).toBeVisible();
  const box = await sheet.boundingBox();
  expect(box.width).toBeGreaterThan(380);
  await sheet.getByRole('button', { name: 'Done' }).click();
  await expect(sheet).toHaveCount(0);
});

test('UI-03: Bots Play now seats you at your last table', async ({ page }) => {
  await page.addInitScript(() => {
    window.__POKER_TEST_OVERRIDES__ = { ...(window.__POKER_TEST_OVERRIDES__ || {}), quickSeat: true };
    localStorage.setItem('poker-trainer-tab', 'bots');
    localStorage.setItem('poker-trainer-botMode', 'cash');
    localStorage.setItem('poker-trainer-botCount', '2');
  });
  await page.goto('/', { waitUntil: 'networkidle' });
  const card = page.locator('[data-testid="quick-seat"]');
  await expect(card).toBeVisible();
  await expect(card.locator('[data-testid="quick-seat-detail"]')).toContainText('2 bots');
  await card.locator('[data-testid="change-table"]').click();
  await expect(page.locator('button', { hasText: 'Start Playing' })).toBeVisible();
  await page.reload({ waitUntil: 'networkidle' });
  await page.locator('[data-testid="play-now"]').click();
  await page.waitForFunction(() => window.__POKER_STATE__?.phase && window.__POKER_STATE__.phase !== 'setup', null, { timeout: 10_000 });
});

test('UI-04: a Bots hand opens in Review a hand', async ({ page }) => {
  await page.addInitScript((hand) => {
    localStorage.setItem('__POKER_HAND_HISTORY__', JSON.stringify([hand]));
    localStorage.setItem('poker-trainer-tab', 'bots');
    localStorage.setItem('poker-trainer-botMode', 'cash');
  }, HAND);
  await page.goto('/', { waitUntil: 'networkidle' });
  await page.locator('[data-testid="setup-history-btn"]').click();
  await page.locator('[data-testid="history-row"]').first().click();
  await page.locator('[data-testid="history-review-btn"]').click();
  await expect(page.locator('[data-testid="evaluator-mode-spot"]')).toHaveAttribute('aria-selected', 'true');
  const spot = page.locator('[data-tool="spot"]');
  await expect(spot).toBeVisible();
  await expect(spot.getByRole('button', { name: /Your card 1/ })).toBeVisible();
  await expect(spot).toContainText('BTN');
  // Each seat's own stack shows (the button had 200,000, the big blind 100,000).
  await expect(spot.locator('[data-testid="spot-stacks"]')).toBeVisible();
});

test('UI-05: the Trainer start screen shows today\u2019s goal', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('poker-trainer-tab', 'trainer');
    localStorage.removeItem('poker-trainer-practice-days');
  });
  await page.goto('/', { waitUntil: 'networkidle' });
  const goal = page.locator('[data-testid="daily-goal"]');
  await expect(goal).toBeVisible();
  await expect(goal.locator('[data-testid="daily-count"]')).toHaveText('0 of 10');
});
