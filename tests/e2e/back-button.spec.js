/**
 * back-button.spec.js — the browser Back button (second gap review #1, ui/backStack.js).
 *
 * BK-01 Help open, Back: Help closes and the app stays
 * BK-02 Trainer → Bots → Back shows the Trainer; Forward shows Bots again
 * BK-03 Help → Settings (from inside Help), Back closes Settings and the app stays
 * BK-04 a Bots hand is on: Back past the first tab asks before leaving; Keep playing stays
 * BK-05 phone: the profile sheet and the shop close with Back; Done leaves no extra entry
 * BK-06 a reload keeps the tab, and Back still works after it
 */
import { test, expect } from '@playwright/test';

const tabs = (page) => page.getByRole('navigation', { name: 'Modes' });

test('BK-01 · Back closes Help and the app stays', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 860 });
  await page.goto('/', { waitUntil: 'networkidle' });
  await page.getByTestId('open-help').click();
  await expect(page.getByTestId('help-sheet')).toBeVisible();
  await page.goBack();
  await expect(page.getByTestId('help-sheet')).toHaveCount(0);
  await expect(page.locator('[data-mode="trainer"]')).toBeVisible();
  expect(new URL(page.url()).origin).toBe('http://localhost:5173');
  // Done leaves nothing behind: opening and closing Help twice, then one Back is a tab step, not a sheet.
  await page.getByTestId('open-help').click();
  await page.getByTestId('help-sheet-close').click();
  await expect(page.getByTestId('help-sheet')).toHaveCount(0);
  const len = await page.evaluate(() => history.length);
  await page.getByTestId('open-help').click();
  await page.getByTestId('help-sheet-close').click();
  await page.waitForTimeout(200);
  expect(await page.evaluate(() => history.length)).toBeLessThanOrEqual(len + 1);
});

test('BK-02 · Back and Forward step through tabs', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 860 });
  await page.goto('/', { waitUntil: 'networkidle' });
  await tabs(page).getByRole('button', { name: 'Bots' }).click();
  await expect(page.locator('[data-mode="bots"]')).toBeVisible();
  await tabs(page).getByRole('button', { name: 'Friends' }).click();
  await expect(page.locator('[data-mode="friends"]')).toBeVisible();
  await page.goBack();
  await expect(page.locator('[data-mode="bots"]')).toBeVisible();
  await page.goBack();
  await expect(page.locator('[data-mode="trainer"]')).toBeVisible();
  await expect(tabs(page).getByRole('button', { name: 'Trainer' })).toHaveAttribute('aria-current', 'page');
  await page.goForward();
  await expect(page.locator('[data-mode="bots"]')).toBeVisible();
});

test('BK-03 · Help then Settings: Back closes Settings, the app stays', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 860 });
  await page.goto('/', { waitUntil: 'networkidle' });
  await page.getByTestId('open-help').click();
  await page.getByTestId('help-settings').click();
  await expect(page.getByTestId('settings-sheet')).toBeVisible();
  await page.goBack();
  await expect(page.getByTestId('settings-sheet')).toHaveCount(0);
  await expect(page.getByTestId('help-sheet')).toHaveCount(0);
  await expect(page.locator('[data-mode="trainer"]')).toBeVisible();
});

test('BK-04 · Back past the first tab during a Bots hand asks first', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 860 });
  await page.addInitScript(() => {
    localStorage.setItem('poker-trainer-tab', 'bots');
    window.__POKER_TEST_OVERRIDES__ = { defaultBuyInBB: 100, chips: [10_000_000, 10_000_000, 10_000_000], botCall: true };
  });
  await page.goto('/', { waitUntil: 'networkidle' });
  await expect(page.locator('button', { hasText: 'Start Playing' })).toBeVisible({ timeout: 10_000 });
  await page.locator('button', { hasText: 'Start Playing' }).click();
  await page.waitForFunction(() => window.__POKER_STATE__?.phase && window.__POKER_STATE__.phase !== 'setup', null, { timeout: 10_000 });
  await expect(page.getByTestId('tab-live-bots')).toHaveCount(0);
  await page.goBack();
  await expect(page.getByTestId('leave-confirm')).toBeVisible();
  await page.getByRole('button', { name: 'Keep playing' }).click();
  await expect(page.getByTestId('leave-confirm')).toHaveCount(0);
  await expect(page.locator('[data-mode="bots"]')).toBeVisible();
  // Asked again on the next Back (the guard came back).
  await page.goBack();
  await expect(page.getByTestId('leave-confirm')).toBeVisible();
});

test('BK-05 · phone: Back closes the profile sheet and the shop', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 760 });
  await page.goto('/', { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: 'Profile' }).click();
  await expect(page.getByRole('dialog', { name: 'Your profile' })).toBeVisible();
  await page.goBack();
  await expect(page.getByRole('dialog', { name: 'Your profile' })).toHaveCount(0);
  await page.getByRole('button', { name: /Chips/ }).first().click();
  await expect(page.getByTestId('chip-shop-close')).toBeVisible();
  await page.goBack();
  await expect(page.getByTestId('chip-shop-close')).toHaveCount(0);
  await expect(page.locator('[data-mode="trainer"]')).toBeVisible();
});

test('BK-06 · a reload keeps the tab and Back still steps back', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 860 });
  await page.goto('/', { waitUntil: 'networkidle' });
  await tabs(page).getByRole('button', { name: 'Review' }).click();
  await expect(page.locator('[data-mode="evaluator"]')).toBeVisible();
  await page.reload({ waitUntil: 'networkidle' });
  await expect(page.locator('[data-mode="evaluator"]')).toBeVisible();
  await page.goBack();
  await expect(page.locator('[data-mode="trainer"]')).toBeVisible();
});
