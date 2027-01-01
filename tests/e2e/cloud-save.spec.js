/**
 * cloud-save.spec.js — cloud save in the profile menu (components/profile/CloudSave.jsx,
 * platform/cloudSync.js) against the in-memory Supabase stand-in (platform/cloudFake.js,
 * cloudSave test override; the sign-in code is always 123456).
 *
 * CL-01 sign in with progress: it goes to the cloud; a cleared browser signs in and gets it back
 * CL-02 a device with its own progress signs in to an account with a save: the pop-up asks which to keep
 * CL-03 a wrong code shows an error; signing out keeps this device's chips
 * CL-04 a Google sign-in that came back with an error says so (and leaves the address clean);
 *       Google comes first, then "or use your email", and signing in with Google shows the account
 */
import { test, expect } from '@playwright/test';

const CHIPS = 'poker-trainer-botpractice-chips';
const SERVER = '__POKER_FAKE_CLOUD__';
const USER = 'user-paul-example-com';

// seed: chips to start with on the first load (null = a fresh device).
async function open(page, { seed = null, google = false, path = '/' } = {}) {
  await page.addInitScript(({ seed, chips, google }) => {
    if (!sessionStorage.getItem('cl-seeded')) {
      sessionStorage.setItem('cl-seeded', '1');
      if (seed != null) localStorage.setItem(chips, JSON.stringify({ player: seed }));
    }
    window.__POKER_TEST_OVERRIDES__ = { cloudSave: true, ...(google ? { cloudSaveGoogle: true } : {}) };
  }, { seed, chips: CHIPS, google });
  await page.goto(path, { waitUntil: 'networkidle' });
}

async function openProfile(page) {
  await page.getByRole('button', { name: 'Profile' }).click();
  await expect(page.getByTestId('cloud-save')).toBeVisible();
}

async function signIn(page, code = '123456') {
  await openProfile(page);
  await page.getByTestId('cloud-open-sign-in').click();
  await expect(page.getByTestId('sign-in-sheet')).toBeVisible();
  await page.getByTestId('cloud-email').fill('paul@example.com');
  await page.getByTestId('cloud-send-link').click();
  await expect(page.getByTestId('cloud-link-sent')).toContainText('paul@example.com');
  await page.getByTestId('cloud-code').fill(code);
  await page.getByTestId('cloud-verify').click();
}

// The sheet says you're signed in; Done, then the profile shows the save.
async function signedInThenProfile(page) {
  await expect(page.getByTestId('cloud-signed-in')).toBeVisible();
  await page.getByTestId('sign-in-sheet-close').click();
  await expect(page.getByTestId('sign-in-sheet')).toBeHidden();
  await openProfile(page);
}

const bank = (page) => page.evaluate((k) => JSON.parse(localStorage.getItem(k) || 'null')?.player ?? null, CHIPS);
const cloudBank = (page) => page.evaluate(({ k, s, u }) => {
  const row = JSON.parse(localStorage.getItem(s) || '{}').rows?.[u];
  return row ? JSON.parse(row.data.items[k]).player : null;
}, { k: CHIPS, s: SERVER, u: USER });

// A cleared browser: everything but the stand-in server is gone.
async function clearBrowser(page) {
  await page.evaluate((s) => {
    const server = localStorage.getItem(s);
    localStorage.clear();
    if (server) localStorage.setItem(s, server);
  }, SERVER);
  await page.reload({ waitUntil: 'networkidle' });
}

test('CL-01 · progress goes to the cloud, and a cleared browser gets it back after signing in', async ({ page }) => {
  await open(page, { seed: 1_234_000 });
  await signIn(page);
  await signedInThenProfile(page);
  await expect(page.getByTestId('cloud-status')).toHaveAttribute('data-status', 'synced');
  await expect(page.getByTestId('cloud-email-shown')).toHaveText('paul@example.com');
  expect(await cloudBank(page)).toBe(1_234_000);

  // A change reaches the cloud a couple of seconds later: claim the 100K package.
  await page.keyboard.press('Escape');
  await page.getByTestId('add-chips').click();
  await page.getByTestId('chip-package-beginner-claim').click();
  await page.getByTestId('chip-shop-close').click();
  await expect.poll(() => cloudBank(page), { timeout: 8_000 }).toBe(1_334_000);
  const saved = await cloudBank(page);

  await clearBrowser(page);
  expect(await bank(page)).toBeNull();
  await signIn(page);
  // The page restarts with the save: the header shows the saved bank.
  await expect.poll(() => bank(page), { timeout: 8_000 }).toBe(saved);
  await openProfile(page);
  await expect(page.getByTestId('cloud-status')).toHaveAttribute('data-status', 'synced');
});

test('CL-02 · both have progress: the pop-up asks which to keep', async ({ page }) => {
  await open(page, { seed: 2_000_000 });
  await signIn(page);
  await signedInThenProfile(page);
  await expect(page.getByTestId('cloud-status')).toHaveAttribute('data-status', 'synced');

  // Another device: cleared, then plays a little before signing in.
  await page.evaluate((s) => {
    const server = localStorage.getItem(s);
    localStorage.clear();
    localStorage.setItem(s, server);
    localStorage.setItem('poker-trainer-botpractice-chips', JSON.stringify({ player: 700_000 }));
  }, SERVER);
  await page.reload({ waitUntil: 'networkidle' });
  await signIn(page);
  const dialog = page.getByTestId('cloud-choice');
  await expect(dialog).toBeVisible();
  await expect(page.getByTestId('sign-in-sheet')).toBeHidden();
  await expect(page.getByTestId('cloud-choice-cloud')).toContainText('$2,000,000');
  await expect(page.getByTestId('cloud-choice-device')).toContainText('$700,000');
  await page.getByTestId('cloud-keep-device').click();
  await expect(dialog).toBeHidden();
  await expect.poll(() => cloudBank(page)).toBe(700_000);
  expect(await bank(page)).toBe(700_000);
});

test('CL-03 · a wrong code shows an error; signing out keeps the chips on this device', async ({ page }) => {
  await open(page, { seed: 900_000, google: true });
  await signIn(page, '000000');
  await expect(page.getByTestId('cloud-error')).toContainText("didn\u2019t work");
  // A new code waits a minute; the other email is one tap away.
  await expect(page.getByTestId('cloud-resend')).toBeDisabled();
  await expect(page.getByTestId('cloud-change-email')).toHaveText('Use Google or another email');
  await page.getByTestId('cloud-code').fill('123456');
  await page.getByTestId('cloud-verify').click();
  await signedInThenProfile(page);
  await expect(page.getByTestId('cloud-status')).toHaveAttribute('data-status', 'synced');
  await expect(page.getByTestId('cloud-ways')).toContainText('or with Google');
  await page.getByTestId('cloud-sign-out').click();
  await expect(page.getByTestId('cloud-open-sign-in')).toBeVisible();
  expect(await bank(page)).toBe(900_000);
  await page.reload({ waitUntil: 'networkidle' });
  await openProfile(page);
  await expect(page.getByTestId('cloud-open-sign-in')).toHaveText('Sign in or create an account');
});

test('CL-04 · a failed Google sign-in says so; Google comes first, then email; Google signs in', async ({ page }) => {
  await open(page, { seed: 500_000, google: true,
    path: '/#error=server_error&error_code=unexpected_failure&error_description=Unable+to+exchange+external+code' });
  // The error is taken out of the address, and the sign-in sheet opens with it.
  await expect.poll(() => page.evaluate(() => window.location.hash)).toBe('');
  const sheet = page.getByTestId('sign-in-sheet');
  await expect(sheet).toBeVisible();
  await expect(page.getByTestId('cloud-sign-in-error')).toContainText('Google sign-in didn\u2019t finish');
  await expect(sheet).toContainText('Sign in or create an account');
  await expect(sheet).toContainText('same account when they use the same email');
  const googleTop = (await page.getByTestId('cloud-google').boundingBox()).y;
  const emailTop = (await page.getByTestId('cloud-email').boundingBox()).y;
  expect(googleTop).toBeLessThan(emailTop);
  await page.getByTestId('cloud-google').click();
  await expect(page.getByTestId('cloud-signed-in')).toContainText('google.player@example.com');
  await expect(page.getByTestId('cloud-signed-in')).toContainText('signed in with Google');
  await page.getByTestId('sign-in-sheet-close').click();
  await openProfile(page);
  await expect(page.getByTestId('cloud-email-shown')).toHaveText('google.player@example.com');
  await expect(page.getByTestId('cloud-status')).toHaveAttribute('data-status', 'synced');
  await expect(page.getByTestId('cloud-sign-in-error')).toHaveCount(0);
});
