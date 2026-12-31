/**
 * second-audit.spec.js — fixes from the second bug audit (Dec 31, 2026).
 *
 * SA-01 Trainer coach: after Try again, the review says how the first try (the
 *       one that counted) went, not only the practice moves
 * SA-02 Trainer lobby: "Your next spot" names the street picked (it always said
 *       "Any street")
 * SA-03 Privacy page: no tab is marked open; a tab still takes you back
 * SA-04 The first-visit welcome doesn't show to someone who has already played
 */
import { test, expect } from '@playwright/test';

test('SA-01 · after Try again the review names the first try and its grade', async ({ page }) => {
  await page.addInitScript(() => {
    window.__POKER_TEST_OVERRIDES__ = { trainerSituation: 'rv-thin-value#0', settings: { coach: true } };
  });
  await page.goto('/', { waitUntil: 'networkidle' });
  await page.locator('button', { hasText: 'Trainer' }).first().click();
  await page.getByTestId('deal-situation').click();
  const main = page.locator('[data-testid="main-action-buttons"]');
  await main.locator('button', { hasText: 'Check' }).click();
  await expect(page.getByTestId('coach-verdict')).toHaveText('Mistake');
  await page.getByTestId('coach-retry').click();
  await main.locator('button', { hasText: 'Check' }).click();
  await page.getByTestId('coach-continue').click();
  await expect(page.getByTestId('spot-review')).toBeVisible({ timeout: 15_000 });
  await expect(page.getByTestId('spot-first-try')).toHaveText('Check, Mistake');
});

test('SA-02 · "Your next spot" names the street you picked', async ({ page }) => {
  await page.goto('/', { waitUntil: 'networkidle' });
  await page.locator('button', { hasText: 'Trainer' }).first().click();
  const next = page.getByRole('region', { name: 'Your next spot' }).locator('h2');
  await page.getByRole('group', { name: 'Situation type' }).getByRole('button', { name: /^River/ }).click();
  await expect(next).toContainText('River');
  await page.getByRole('group', { name: 'Situation type' }).getByRole('button', { name: /^Flop/ }).click();
  await expect(next).toContainText('Flop');
  await page.getByRole('group', { name: 'Situation type' }).getByRole('button', { name: /^Mix/ }).click();
  await expect(next).toContainText('Any street');
});

test('SA-03 · on the privacy page no tab is marked open, and a tab goes back to the lobby', async ({ page }) => {
  await page.goto('/privacy', { waitUntil: 'networkidle' });
  await expect(page.getByRole('heading', { name: 'Privacy policy' })).toBeVisible();
  await expect(page.locator('nav[aria-label="Modes"] [aria-current="page"]')).toHaveCount(0);
  await page.locator('nav[aria-label="Modes"] button', { hasText: 'Bots' }).first().click();
  await expect(page).toHaveURL(/\/$/);
  await expect(page.locator('nav[aria-label="Modes"] [aria-current="page"]').first()).toHaveText(/Bots/);
});

test('SA-04 · the welcome is for new players only', async ({ page }) => {
  await page.addInitScript(() => {
    window.__POKER_TEST_OVERRIDES__ = { welcome: true };
    localStorage.setItem('poker-trainer-player-stats', JSON.stringify({ version: 1, modes: { trainer: { hands: 3 } } }));
  });
  await page.goto('/', { waitUntil: 'networkidle' });
  await expect(page.locator('main')).toBeVisible();
  await expect(page.getByTestId('welcome-sheet')).toHaveCount(0);
});
