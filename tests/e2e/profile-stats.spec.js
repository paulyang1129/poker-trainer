/**
 * profile-stats.spec.js — lifetime stats in the profile menu.
 *
 * Every hand played at the Trainer, the Bots table or a Friends table adds to
 * the player's stats (engine/playerStats.js, saved by platform/storage.js).
 *
 * PS-01 Trainer spot: one hand counted, set-up action not counted as yours, kept after a reload
 * PS-02 Bots hand to showdown: hands won, plays hands and showdowns won, shown under Bots and All
 */
import { test, expect } from '@playwright/test';

const STATS_KEY = 'poker-trainer-player-stats';
const main = (page) => page.locator('[data-testid="main-action-buttons"]');
const value = (page, id) => page.locator(`[data-testid="stat-${id}-value"]`);

async function openProfile(page) {
  await page.getByRole('button', { name: 'Profile' }).click();
  await expect(page.locator('[data-testid="profile-stats"]')).toBeVisible();
}

test('PS-01 · a Trainer spot adds one hand, and the stats survive a reload', async ({ page }) => {
  await page.addInitScript((key) => {
    if (!sessionStorage.getItem('ps01-started')) {
      sessionStorage.setItem('ps01-started', '1');
      localStorage.removeItem(key);
    }
    window.__POKER_TEST_OVERRIDES__ = { trainerSituation: 'fl-face-cbet-draw#3' };
  }, STATS_KEY);
  await page.goto('/', { waitUntil: 'networkidle' });

  await openProfile(page);
  await expect(page.locator('[data-testid="profile-stats-empty"]')).toBeVisible();
  await page.keyboard.press('Escape');

  await page.locator('button', { hasText: 'Trainer' }).click();
  await page.locator('[data-testid="deal-situation"]').click();
  await main(page).locator('button', { hasText: 'Fold' }).click();
  await expect(page.locator('[data-testid="spot-review"]')).toBeVisible({ timeout: 10_000 });

  await openProfile(page);
  await expect(value(page, 'hands')).toHaveText('1');
  await expect(value(page, 'win-rate')).toHaveText('0%');
  await expect(value(page, 'net')).toHaveText('-2.5 BB');
  // The spot started on the flop: its preflop call was set up, not your choice.
  await expect(value(page, 'vpip')).toHaveText('—');
  await expect(value(page, 'saw-flop')).toHaveText('100%');
  await expect(value(page, 'accuracy')).toHaveText('100%');
  await expect(page.locator('[data-testid="profile-stats"]')).not.toContainText(/reset/i);

  await page.locator('[data-testid="profile-stats-mode-bots"]').click();
  await expect(page.locator('[data-testid="profile-stats-empty"]')).toContainText('No Bots hands yet');
  await page.locator('[data-testid="profile-stats-mode-trainer"]').click();
  await expect(value(page, 'hands')).toHaveText('1');

  await page.reload({ waitUntil: 'networkidle' });
  await openProfile(page);
  await expect(value(page, 'hands')).toHaveText('1');
  const saved = await page.evaluate((key) => JSON.parse(localStorage.getItem(key)), STATS_KEY);
  expect(saved.modes.trainer.hands).toBe(1);
  expect(saved.modes.trainer.folds).toBe(1);
});

test('PS-02 · a Bots hand won at showdown shows under Bots and All', async ({ page }) => {
  test.setTimeout(60_000);
  await page.addInitScript((key) => {
    localStorage.removeItem(key);
    localStorage.setItem('poker-trainer-botpractice-chips', JSON.stringify({ player: 500_000 }));
    localStorage.setItem('poker-trainer-tab', 'bots');
    window.__POKER_TEST_OVERRIDES__ = {
      chips: [500_000], botCall: true, botActionDelay: 10, commitResultDelay: 0, nextHandDelay: 60_000,
      // Player: A♥ K♠  Bot: 2♣ 3♦  Board: A♦ K♣ A♠ T♥ 7♦ → player full house
      playerHoleCards: [{ suit: 'H', rank: 'A' }, { suit: 'S', rank: 'K' }],
      botHoleCards: { 0: [{ suit: 'C', rank: '2' }, { suit: 'D', rank: '3' }] },
      communityCards: [
        { suit: 'D', rank: 'A' }, { suit: 'C', rank: 'K' }, { suit: 'S', rank: 'A' },
        { suit: 'H', rank: 'T' }, { suit: 'D', rank: '7' },
      ],
    };
  }, STATS_KEY);
  await page.goto('/');
  await expect(page.locator('button', { hasText: 'Start Playing' })).toBeVisible({ timeout: 8_000 });
  await page.locator('button').filter({ hasText: /^1$/ }).click();
  await page.locator('button', { hasText: 'Start Playing' }).click();

  // Call preflop, then check every street to the showdown.
  for (let i = 0; i < 4; i++) {
    await expect(main(page).locator('button', { hasText: 'Fold' })).toBeEnabled({ timeout: 30_000 });
    const call = main(page).locator('button', { hasText: 'Call' });
    if (await call.isVisible()) await call.click();
    else await main(page).locator('button', { hasText: 'Check' }).click();
    if (i < 3) {
      await page.waitForFunction((n) => {
        const ph = window.__POKER_STATE__?.phase;
        return ph === ['flop', 'turn', 'river'][n] || ph === 'result';
      }, i, { timeout: 20_000 });
    }
  }
  await page.waitForFunction((key) => {
    try { return JSON.parse(localStorage.getItem(key))?.modes?.bots?.hands === 1; } catch { return false; }
  }, STATS_KEY, { timeout: 20_000 });

  await openProfile(page);
  await expect(value(page, 'hands')).toHaveText('1');
  await expect(value(page, 'win-rate')).toHaveText('100%');
  await expect(value(page, 'vpip')).toHaveText('100%');
  await expect(value(page, 'showdown')).toHaveText('100%');
  await expect(page.locator('[data-testid="stat-accuracy"]')).toHaveCount(0);
  await page.locator('[data-testid="profile-stats-mode-bots"]').click();
  await expect(value(page, 'hands')).toHaveText('1');
  await page.locator('[data-testid="profile-stats-mode-friends"]').click();
  await expect(page.locator('[data-testid="profile-stats-empty"]')).toBeVisible();
});
