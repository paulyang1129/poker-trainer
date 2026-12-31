/**
 * settings.spec.js — the Settings sheet (profile → Settings).
 *
 * ST-01 four-color suits: every card on screen switches at once, and stays after a reload
 * ST-02 amounts in big blinds: the Trainer table's pot and buttons read in BB, and back
 * ST-03 animation speed Off marks the page so nothing animates; coach and difficulty are saved
 * ST-04 the chat pop-ups switch is the same setting as the chat's own
 */
import { test, expect } from '@playwright/test';

async function openSettings(page) {
  await page.getByRole('button', { name: 'Profile' }).click();
  await page.getByTestId('profile-open-settings').click();
  await expect(page.getByTestId('settings-sheet')).toBeVisible();
}

test('ST-01 · four-color suits switch at once and stay', async ({ page }) => {
  await page.goto('/', { waitUntil: 'networkidle' });
  await openSettings(page);
  const sample = page.getByTestId('settings-card-sample').locator('[data-card]');
  await expect(sample.first()).not.toHaveAttribute('data-four-color', 'on');
  await page.getByTestId('setting-four-color').click();
  await expect(page.getByTestId('setting-four-color')).toHaveAttribute('aria-checked', 'true');
  await expect(sample).toHaveCount(4);
  for (const c of await sample.all()) await expect(c).toHaveAttribute('data-four-color', 'on');
  await page.reload({ waitUntil: 'networkidle' });
  await openSettings(page);
  await expect(page.getByTestId('setting-four-color')).toHaveAttribute('aria-checked', 'true');
  await expect(page.locator('html')).toHaveAttribute('data-four-color', 'on');
});

test('ST-02 · amounts in big blinds at the Trainer table', async ({ page }) => {
  await page.addInitScript(() => { window.__POKER_TEST_OVERRIDES__ = { trainerSituation: 'fl-face-cbet-draw#3' }; });
  await page.goto('/', { waitUntil: 'networkidle' });
  await page.locator('button', { hasText: 'Trainer' }).first().click();
  await page.getByTestId('deal-situation').click();
  const call = page.locator('[data-testid="main-action-buttons"] button', { hasText: 'Call' });
  await expect(call).toContainText('$1,700');
  await openSettings(page);
  await page.getByTestId('setting-bb-amounts').click();
  await page.getByTestId('settings-sheet-close').click();
  await expect(call).toContainText('1.7 BB');
  await expect(page.getByTestId('pot-display')).toContainText('BB');
  await openSettings(page);
  await page.getByTestId('setting-bb-amounts').click();
  await page.getByTestId('settings-sheet-close').click();
  await expect(call).toContainText('$1,700');
});

test('ST-03 · animations off, coach and difficulty are saved', async ({ page }) => {
  await page.goto('/', { waitUntil: 'networkidle' });
  await openSettings(page);
  await page.getByTestId('setting-anim-speed').locator('[data-value="off"]').click();
  await expect(page.locator('html')).toHaveAttribute('data-motion', 'off');
  await page.getByTestId('setting-coach').click();
  await page.getByTestId('setting-difficulty').locator('[data-value="advanced"]').click();
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('poker-trainer-settings')));
  expect(saved.animSpeed).toBe('off');
  expect(saved.coach).toBe(true); // off by default in automated browsers, switched on here
  expect(saved.difficulty).toBe('advanced');
  await page.reload({ waitUntil: 'networkidle' });
  await expect(page.locator('html')).toHaveAttribute('data-motion', 'off');
});

test('ST-04 · chat pop-ups: one setting', async ({ page }) => {
  await page.goto('/', { waitUntil: 'networkidle' });
  await openSettings(page);
  await expect(page.getByTestId('setting-chat-popups')).toHaveAttribute('aria-checked', 'true');
  await page.getByTestId('setting-chat-popups').click();
  expect(await page.evaluate(() => localStorage.getItem('poker-trainer-chat-popups'))).toBe('off');
});
