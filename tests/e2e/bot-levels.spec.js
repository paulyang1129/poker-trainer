/**
 * Bots table difficulty levels (src/engine/botLevels.js).
 *
 * BL-01: the setup screen lists five levels; with the starting bank of 1,000,000
 *        Beginner and Casual are open, and the higher levels are locked and
 *        show how much of their buy-in the bank holds.
 * BL-02: picking a level sets its blinds and minimum buy-in, and the table
 *        it starts shows the level.
 * BL-03: the buy-in is capped at 500 big blinds (the cap is on with the
 *        buyInCap override; automated browsers otherwise sit with the whole bank).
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
  await expect(page.getByTestId('buyin-pick-200')).toBeEnabled();   // 1,000,000, the whole bank
  await page.locator('button', { hasText: 'Start Playing' }).click();
  await expect(page.getByTestId('table-level')).toHaveText('Casual', { timeout: 8_000 });
});

test.describe('with the table maximum on', () => {
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => { window.__POKER_TEST_OVERRIDES__ = { defaultBuyInBB: 100, buyInCap: true }; });
    await page.reload();
    await page.locator('button', { hasText: 'Bots' }).first().click();
    await expect(page.locator('button', { hasText: 'Start Playing' })).toBeVisible({ timeout: 8_000 });
  });

  test('BL-03 · Beginner buy-ins run from 100,000 to 500,000', async ({ page }) => {
    await expect(page.getByTestId('buyin-range')).toContainText('100,000 to 500,000');
    await expect(page.getByTestId('level-beginner')).toContainText('to 500K');
    // Max is the table maximum, not the 1,000,000 bank.
    await page.getByTestId('buyin-pick-max').click();
    await expect(page.getByText('Bringing to table: 500,000')).toBeVisible();
    // Typing more than the maximum snaps back to it.
    const input = page.locator('input[inputmode="numeric"]');
    await input.fill('900000');
    await input.blur();
    await expect(input).toHaveValue('500,000');
    await page.locator('button', { hasText: 'Start Playing' }).click();
    const stack = Number((await page.getByTestId('chip-player').textContent()).replace(/[^0-9]/g, ''));
    expect(stack).toBeLessThanOrEqual(500_000);
    expect(stack).toBeGreaterThanOrEqual(499_000);   // less any blind just posted
  });
});
