/**
 * account-data.spec.js — Profile → Your data, the privacy and terms pages, and 404.
 *
 * AD-01 Download my data saves a JSON file with every saved key there is
 * AD-02 signed out: Erase this device (after typing DELETE) starts the app over as a new player
 * AD-03 signed in: Delete account deletes the cloud save and the sign-in, then this device
 * AD-04 /privacy and /terms open as pages on a phone and a computer; an unknown path shows the 404; Back to the lobby
 */
import { test, expect } from '@playwright/test';

const CHIPS = 'poker-trainer-botpractice-chips';

async function openData(page) {
  await page.getByRole('button', { name: 'Profile' }).click();
  await page.getByTestId('profile-open-data').click();
  await expect(page.getByTestId('your-data')).toBeVisible();
}

test('AD-01 · Download my data', async ({ page }) => {
  await page.addInitScript((k) => { if (!sessionStorage.getItem('ad1')) { sessionStorage.setItem('ad1', '1'); localStorage.setItem(k, JSON.stringify({ player: 4_321_000 })); localStorage.setItem('playerName', 'Paul'); } }, CHIPS);
  await page.goto('/', { waitUntil: 'networkidle' });
  await openData(page);
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByTestId('data-download').click()]);
  expect(download.suggestedFilename()).toMatch(/^poker-trainer-data-\d{4}-\d{2}-\d{2}\.json$/);
  const body = JSON.parse(await (await download.createReadStream()).toArray().then(b => Buffer.concat(b).toString('utf8')));
  expect(body.app).toBe('Poker Trainer');
  expect(body.data[CHIPS].player).toBe(4_321_000);
  expect(body.data.playerName).toBe('Paul');
});

test('AD-02 · Erase this device', async ({ page }) => {
  await page.addInitScript((k) => { if (!sessionStorage.getItem('ad2')) { sessionStorage.setItem('ad2', '1'); localStorage.setItem(k, JSON.stringify({ player: 9_000_000 })); } }, CHIPS);
  await page.goto('/', { waitUntil: 'networkidle' });
  await openData(page);
  await page.getByTestId('data-delete').click();
  await expect(page.getByTestId('data-delete-confirm')).toBeDisabled();
  await page.getByTestId('data-confirm').fill('DELETE');
  await page.getByTestId('data-delete-confirm').click();
  await expect(page.getByTestId('data-erased')).toContainText('This device was erased');
  expect(await page.evaluate((k) => localStorage.getItem(k), CHIPS)).toBeNull();
  await page.getByTestId('data-restart').click();
  await page.waitForLoadState('networkidle');
  await expect.poll(() => page.evaluate((k) => JSON.parse(localStorage.getItem(k) || 'null')?.player ?? 1_000_000, CHIPS)).toBe(1_000_000);
});

test('AD-03 · Delete account (signed in)', async ({ page }) => {
  await page.addInitScript(() => { window.__POKER_TEST_OVERRIDES__ = { cloudSave: true }; });
  await page.goto('/', { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: 'Profile' }).click();
  await page.getByTestId('cloud-open-sign-in').click();
  await page.getByTestId('cloud-email').fill('paul@example.com');
  await page.getByTestId('cloud-send-link').click();
  await page.getByTestId('cloud-code').fill('123456');
  await page.getByTestId('cloud-verify').click();
  await expect.poll(() => page.evaluate(() => Object.keys(JSON.parse(localStorage.getItem('__POKER_FAKE_CLOUD__') || '{}').rows || {}).length), { timeout: 15_000 }).toBe(1);
  await page.getByTestId('sign-in-sheet-close').click();
  await openData(page);
  await expect(page.getByTestId('data-delete')).toHaveText('Delete account');
  await page.getByTestId('data-delete').click();
  await page.getByTestId('data-confirm').fill('delete');
  await page.getByTestId('data-delete-confirm').click();
  await expect(page.getByTestId('data-erased')).toContainText('Your account was deleted');
  const server = await page.evaluate(() => JSON.parse(localStorage.getItem('__POKER_FAKE_CLOUD__') || '{}'));
  expect(Object.keys(server.rows || {})).toHaveLength(0);
  expect(server.deletedUsers).toEqual(['user-paul-example-com']);
  expect(await page.evaluate(() => localStorage.getItem('poker-trainer-cloud'))).toBeNull();
});

test('AD-04 · privacy, terms and 404 pages', async ({ page }) => {
  for (const size of [{ width: 380, height: 760 }, { width: 1280, height: 860 }]) {
    await page.setViewportSize(size);
    await page.goto('/privacy', { waitUntil: 'networkidle' });
    await expect(page.getByTestId('page-privacy')).toContainText('Privacy policy');
    await expect(page.getByTestId('page-privacy')).toContainText('draft');
    await page.goto('/terms', { waitUntil: 'networkidle' });
    await expect(page.getByTestId('page-terms')).toContainText('Terms of use');
    await page.goto('/nope', { waitUntil: 'networkidle' });
    await expect(page.getByTestId('page-notfound')).toContainText('404');
    await page.getByTestId('back-to-lobby').click();
    await expect(page.getByTestId('page-notfound')).toHaveCount(0);
    await expect(page).toHaveURL(/\/$/);
  }
  // Help links to both pages.
  await page.getByTestId('open-help').click();
  await page.getByTestId('help-privacy').click();
  await expect(page.getByTestId('page-privacy')).toBeVisible();
});
