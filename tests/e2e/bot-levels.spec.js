/**
 * Bots table difficulty levels (src/engine/botLevels.js).
 *
 * BL-01: the setup screen lists five levels; with the starting bank of 1,000,000
 *        Beginner and Casual are open, and the higher levels are locked and
 *        show how much of their buy-in the bank holds.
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

test('BL-01 · five levels; Regulars and up are locked with a 1,000,000 bank', async ({ page }) => {
  for (const id of ['beginner', 'casual']) await expect(page.getByTestId(`level-${id}`)).toBeEnabled();
  for (const id of ['regulars', 'sharks', 'pros']) await expect(page.getByTestId(`level-${id}`)).toBeDisabled();
  await expect(page.getByTestId('level-pros')).toContainText('50M');
  await expect(page.getByTestId('level-progress-regulars')).toContainText('You have 1M of 2M');
  // Automated browsers start at Beginner, with the old 500/1,000 blinds.
  await expect(page.getByTestId('level-beginner')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('buyin-bb')).toContainText('blinds 500/1,000');
});

test('BL-02 · picking Casual sets its blinds and buy-in, and the table shows the level', async ({ page }) => {
  await page.getByTestId('level-casual').click();
  await expect(page.getByTestId('level-casual')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('buyin-bb')).toContainText('100 big blinds · blinds 2,500/5,000');
  await expect(page.getByTestId('buyin-pick-200')).toBeEnabled();   // 1,000,000
  await expect(page.getByTestId('buyin-pick-500')).toBeDisabled();  // 2,500,000 is more than the bank
  await page.locator('button', { hasText: 'Start Playing' }).click();
  await expect(page.getByTestId('table-level')).toHaveText('Casual', { timeout: 8_000 });
});
