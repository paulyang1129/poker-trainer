/**
 * Chip shop (header + Chips → components/shop/ChipShop.jsx).
 *
 * CS-01: + Chips opens the shop; claiming the 2M package adds it to the bank,
 *        the package then waits, and the Bots setup screen opens Regulars.
 * CS-02: a wrong code shows an error; the right code (a test code, swapped in
 *        with the chipCode override) opens an amount box that adds any amount.
 * CS-03: a busted bank gets no free refill: only packages and codes add chips.
 * CS-04: the profile has no Reset progress, so nothing puts the bank back to 1M.
 * CS-05: the items code (a test code, swapped in with the itemsCode override)
 *        makes every item yours with no chips taken, and stays after a reload.
 */
import { test, expect } from '@playwright/test';

// Test code "letmein" (salt and iterations as in tests/unit/chip-shop.test.mjs).
const TEST_CODE = {
  salt: '00112233445566778899aabbccddeeff',
  iterations: 1000,
  hash: 'df48451a9e309db7ec143b6e6e3c23a6854b0399c29acc8876cc5e28c13e6a48',
};
// Test items code "allitems" (same salt and iterations).
const TEST_ITEMS_CODE = {
  salt: '00112233445566778899aabbccddeeff',
  iterations: 1000,
  hash: 'e06af07e411ea118a1246e649b4c4644881e40e8d7eecd0ff9ef5e681214368a',
};

async function open(page, bank) {
  await page.addInitScript(({ bank, code, itemsCode }) => {
    if (!sessionStorage.getItem('cs-seeded')) {
      localStorage.setItem('poker-trainer-botpractice-chips', JSON.stringify({ player: bank }));
      localStorage.removeItem('poker-trainer-chip-shop');
      localStorage.removeItem('poker-trainer-botLevel');
      localStorage.removeItem('poker-trainer-items');
      sessionStorage.setItem('cs-seeded', '1');
    }
    localStorage.setItem('poker-trainer-tab', 'bots');
    window.__POKER_TEST_OVERRIDES__ = { defaultBuyInBB: 100, chipCode: code, itemsCode };
  }, { bank, code: TEST_CODE, itemsCode: TEST_ITEMS_CODE });
  await page.goto('/');
  await expect(page.getByTestId('add-chips')).toBeVisible({ timeout: 8_000 });
  await page.getByTestId('add-chips').click();
  await expect(page.getByTestId('chip-shop')).toBeVisible();
}

test('CS-01 · claiming a package adds it to the bank and starts its wait', async ({ page }) => {
  await open(page, 1_000_000);
  await expect(page.getByTestId('chip-shop-bank')).toHaveText('1,000,000');
  await expect(page.getByTestId('chip-shop-refill')).toHaveCount(0);
  await expect(page.getByTestId('level-regulars')).toBeDisabled();

  await page.getByTestId('chip-package-regulars-claim').click();
  await expect(page.getByTestId('chip-shop-bank')).toHaveText('3,000,000');
  await expect(page.getByTestId('chip-package-regulars-claim')).toBeDisabled();
  await expect(page.getByTestId('chip-package-regulars-claim')).toContainText(/In \d+h/);
  await expect(page.getByTestId('chip-package-beginner-claim')).toBeEnabled();

  await page.getByTestId('chip-shop-close').click();
  await expect(page.getByTestId('chip-shop')).toHaveCount(0);
  await expect(page.getByTestId('level-regulars')).toBeEnabled();

  // The wait survives a reload.
  await page.reload();
  await page.getByTestId('add-chips').click();
  await expect(page.getByTestId('chip-shop-bank')).toHaveText('3,000,000');
  await expect(page.getByTestId('chip-package-regulars-claim')).toBeDisabled();
});

test('CS-02 · a wrong code is refused; the right code adds any amount', async ({ page }) => {
  await open(page, 1_000_000);
  await page.getByTestId('chip-code').fill('nope');
  await page.getByTestId('chip-code-apply').click();
  await expect(page.getByTestId('chip-code-error')).toContainText('isn’t valid');
  await expect(page.getByTestId('chip-code-amount')).toHaveCount(0);

  await page.getByTestId('chip-code').fill(' LetMeIn ');
  await page.getByTestId('chip-code-apply').click();
  await expect(page.getByTestId('chip-code-amount')).toBeVisible();
  await page.getByTestId('chip-code-amount').fill('123456789');
  await page.getByTestId('chip-code-add').click();
  await expect(page.getByTestId('chip-code-added')).toContainText('123,456,789');
  await expect(page.getByTestId('chip-shop-bank')).toHaveText('124,456,789');

  await page.getByTestId('chip-shop-close').click();
  await expect(page.getByTestId('level-pros')).toBeEnabled();
});

test('CS-03 · a low bank gets no free refill', async ({ page }) => {
  await open(page, 0);
  await expect(page.getByTestId('chip-shop-bank')).toHaveText('0');
  await expect(page.getByTestId('chip-shop-refill')).toHaveCount(0);
  await expect(page.getByTestId('chip-shop')).not.toContainText('Refill');
  await page.getByTestId('chip-package-beginner-claim').click();
  await expect(page.getByTestId('chip-shop-bank')).toHaveText('100,000');
});

test('CS-04 · the profile has no Reset progress', async ({ page }) => {
  await open(page, 0);
  await page.getByTestId('chip-shop-close').click();
  await page.getByRole('button', { name: 'Profile' }).click();
  await expect(page.getByPlaceholder('Display name…')).toBeVisible();
  await expect(page.locator('button', { hasText: /Reset/i })).toHaveCount(0);
});

test('CS-05 · the items code makes every item yours for free', async ({ page }) => {
  await open(page, 1_000_000);
  await page.getByTestId('chip-code').fill(' AllItems ');
  await page.getByTestId('chip-code-apply').click();
  await expect(page.getByTestId('items-code-ok')).toContainText('Every item');
  await expect(page.getByTestId('chip-code-amount')).toHaveCount(0);
  await expect(page.getByTestId('chip-shop-bank')).toHaveText('1,000,000');

  await page.getByTestId('items-code-see').click();
  await expect(page.getByTestId('item-shop')).toBeVisible();
  await page.getByTestId('item-kind-felt').click();
  await expect(page.getByTestId('item-felt-galaxy')).toHaveAttribute('data-owned', 'true');
  await page.getByTestId('item-felt-galaxy-wear').click();
  await expect(page.getByTestId('item-felt-galaxy')).toHaveAttribute('data-worn', 'true');
  await expect(page.getByTestId('chip-shop-bank')).toHaveText('1,000,000');

  await page.reload();
  await page.getByTestId('add-chips').click();
  await page.getByTestId('shop-tab-items').click();
  await page.getByTestId('item-kind-frame').click();
  await expect(page.getByTestId('item-frame-cosmic')).toHaveAttribute('data-owned', 'true');
});
