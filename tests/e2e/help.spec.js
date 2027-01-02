/**
 * help.spec.js — Help, the first visit's welcome, and "What's this?" links.
 *
 * HP-01 Help opens from the header on a computer and a phone; every section opens; ten rankings drawn with cards
 * HP-02 #help/rankings opens Help at the rankings
 * HP-03 the welcome shows once on a first visit; "I know the rules" goes to the Trainer; a reload doesn't show it again
 * HP-04 "I'm new to poker" sets the Trainer to preflop, first-in spots on Basics and opens How a hand works
 * HP-05 an invite link never shows the welcome
 */
import { test, expect } from '@playwright/test';

test('HP-01 · Help from the header, every section, the rankings', async ({ page }) => {
  for (const size of [{ width: 1280, height: 860 }, { width: 380, height: 760 }]) {
    await page.setViewportSize(size);
    await page.goto('/', { waitUntil: 'networkidle' });
    await page.getByTestId('open-help').click();
    const sheet = page.getByTestId('help-sheet');
    await expect(sheet).toBeVisible();
    await expect(sheet).toHaveAttribute('role', 'dialog');
    for (const id of ['hand', 'rankings', 'positions', 'words', 'tabs', 'chips', 'keys', 'contact', 'feedback']) {
      const btn = page.getByTestId(`help-section-${id}`);
      if ((await btn.getAttribute('aria-expanded')) !== 'true') await btn.click();
      await expect(page.locator(`#help-body-${id}`)).toBeVisible();
    }
    await page.getByTestId('help-section-rankings').click();
    await expect(page.getByTestId('help-section-rankings')).toHaveAttribute('aria-expanded', 'true');
    await expect(page.locator('[data-ranking]')).toHaveCount(10);
    await expect(page.locator('[data-ranking]').first()).toContainText('Royal Flush');
    await expect(page.locator('[data-ranking="Royal Flush"] [data-card]')).toHaveCount(5);
    // Esc closes it.
    await page.keyboard.press('Escape');
    await expect(sheet).toHaveCount(0);
  }
});

test('HP-02 · a #help/rankings link opens the rankings', async ({ page }) => {
  await page.goto('/#help/rankings', { waitUntil: 'networkidle' });
  await expect(page.getByTestId('help-sheet')).toBeVisible();
  await expect(page.getByTestId('help-section-rankings')).toHaveAttribute('aria-expanded', 'true');
  await expect(page.getByTestId('help-rankings')).toBeVisible();
});

test('HP-03 · the welcome shows once', async ({ page }) => {
  await page.addInitScript(() => { window.__POKER_TEST_OVERRIDES__ = { welcome: true }; });
  await page.goto('/', { waitUntil: 'networkidle' });
  await expect(page.getByTestId('welcome-sheet')).toBeVisible();
  await page.getByTestId('welcome-rules').click();
  await expect(page.getByTestId('welcome-sheet')).toHaveCount(0);
  await expect(page.locator('[data-mode="trainer"]')).toBeVisible();
  await page.reload({ waitUntil: 'networkidle' });
  await expect(page.getByTestId('welcome-sheet')).toHaveCount(0);
});

test('HP-04 · "I\'m new to poker" sets easy spots and opens How a hand works', async ({ page }) => {
  await page.addInitScript(() => { window.__POKER_TEST_OVERRIDES__ = { welcome: true }; });
  await page.goto('/', { waitUntil: 'networkidle' });
  await page.getByTestId('welcome-new').click();
  await expect(page.getByTestId('help-sheet')).toBeVisible();
  await expect(page.getByTestId('help-section-hand')).toHaveAttribute('aria-expanded', 'true');
  const prefs = await page.evaluate(() => ({
    group: localStorage.getItem('poker-trainer-situation-group'),
    kind: localStorage.getItem('poker-trainer-situation-kind'),
    difficulty: JSON.parse(localStorage.getItem('poker-trainer-settings') || '{}').difficulty,
  }));
  expect(prefs).toEqual({ group: 'preflop', kind: 'first', difficulty: 'basics' });
  await page.getByTestId('help-sheet-close').click();
  await expect(page.locator('[data-testid="situation-group-preflop"]')).toHaveAttribute('aria-pressed', 'true');
});

test('HP-05 · an invite link skips the welcome', async ({ page }) => {
  await page.addInitScript(() => { window.__POKER_TEST_OVERRIDES__ = { welcome: true }; });
  await page.goto('/?net=local&table=QWXYZ', { waitUntil: 'networkidle' });
  await expect(page.getByTestId('friends-lobby')).toBeVisible();
  await expect(page.getByTestId('welcome-sheet')).toHaveCount(0);
});
