/**
 * trainer-mode.spec.js — regression coverage for the Trainer (1v1, DealMeIn.jsx) tab.
 *
 * DealMeIn.jsx has no __POKER_TEST_OVERRIDES__ hooks and exposes no
 * window.__POKER_STATE__ (unlike BotPractice.jsx), so these tests drive the UI
 * directly and assert via DOM state / page errors rather than internal state.
 *
 * TM-01: DealMeIn.jsx passed potWinAnim as a single object, but PokerTable.jsx's
 * shared render does `potWinAnim?.map(...)`, which throws and crashes the table
 * on every single win/loss (any non-tie outcome with pot > 0). A player fold
 * hits the exact same code path deterministically and immediately (0ms
 * collectDelay), without depending on card RNG to reach a real showdown.
 */
import { test, expect } from '@playwright/test';

async function goToTrainer(page) {
  await page.goto('/', { waitUntil: 'networkidle' });
  await page.locator('button', { hasText: 'Trainer' }).click();
  await page.locator('button', { hasText: 'Deal Hand' }).click();
  await expect(page.locator('[data-testid="main-action-buttons"]')).toBeVisible({ timeout: 8_000 });
}

test('TM-01 · a 1v1 fold (any non-tie outcome) must not crash PokerTable', async ({ page }) => {
  const pageErrors = [];
  page.on('pageerror', (e) => pageErrors.push(e.message));

  await goToTrainer(page);

  const main = page.locator('[data-testid="main-action-buttons"]');
  const foldBtn = main.locator('button', { hasText: 'Fold' });
  await expect(foldBtn).toBeEnabled({ timeout: 8_000 });
  await foldBtn.click();

  // Fold skips the collect wait (collectDelay=0) and fires potWinAnim immediately,
  // then commits ~800ms later. Give it comfortable margin past the whole sequence.
  await page.waitForTimeout(1_500);

  expect(pageErrors, `TM-01: no page errors after a 1v1 fold; got: ${JSON.stringify(pageErrors)}`).toEqual([]);
  // A crash with no error boundary would unmount the whole component tree —
  // the post-hand scorecard (not the table itself, which DealMeIn swaps out
  // for the result view) must still have rendered.
  await expect(page.locator('text=You Folded')).toBeVisible();
});
