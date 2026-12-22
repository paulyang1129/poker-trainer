/**
 * Bots table difficulty levels (src/engine/botLevels.js).
 *
 * BL-01: the setup screen lists five levels; with the starting bank of 1,000,000
 *        the first four are open and Pros (min buy-in 2,000,000) is locked.
 * BL-02: picking a level sets its blinds and minimum buy-in, and the table
 *        it starts shows the level.
 */
import { test, expect } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.removeItem('poker-trainer-botpractice-chips');
    localStorage.removeItem('poker-trainer-botLevel');
    localStorage.setItem('poker-trainer-tab', 'bots');
    window.__POKER_TEST_OVERRIDES__ = { defaultBuyInBB: 100 };
  });
  await page.goto('/');
  await page.locator('button', { hasText: 'Bots' }).first().click();
  await expect(page.locator('button', { hasText: 'Start Playing' })).toBeVisible({ timeout: 8_000 });
});

test('BL-01 · five levels; Pros is locked with a 1,000,000 bank', async ({ page }) => {
  for (const id of ['beginner', 'casual', 'regulars', 'sharks']) {
    await expect(page.getByTestId(`level-${id}`)).toBeEnabled();
  }
  await expect(page.getByTestId('level-pros')).toBeDisabled();
  await expect(page.getByTestId('level-pros')).toContainText('need 2M');
  // Automated browsers start at Beginner, with the old 500/1,000 blinds.
  await expect(page.getByTestId('level-beginner')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('buyin-bb')).toContainText('blinds 500/1,000');
});

test('BL-02 · picking Sharks sets its blinds and buy-in, and the table shows the level', async ({ page }) => {
  await page.getByTestId('level-sharks').click();
  await expect(page.getByTestId('level-sharks')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('buyin-bb')).toContainText('100 big blinds · blinds 5,000/10,000');
  // The 200 BB pick (2,000,000) is more than the bank.
  await expect(page.getByTestId('buyin-pick-200')).toBeDisabled();
  await page.locator('button', { hasText: 'Start Playing' }).click();
  await expect(page.getByTestId('table-level')).toHaveText('Sharks', { timeout: 8_000 });
});
