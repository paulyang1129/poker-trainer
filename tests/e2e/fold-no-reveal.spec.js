/**
 * Regression test: folding should never reveal undealt community cards or bot hole cards.
 * Heads-up, so the fold leaves one bot and the hand ends at once (with two or more
 * bots left the hand plays out; see fold-play-out.spec.js).
 *
 * Cards that should be face-up after a preflop fold: exactly the player's 2 hole cards.
 * Community cards (0 dealt preflop) and bot hole cards must remain hidden.
 */
import { test, expect } from '@playwright/test';

test('fold ends hand without revealing any cards', async ({ page }) => {
  await page.goto('/');

  // Navigate to Bot Practice
  await page.locator('button', { hasText: 'Bots' }).click();

  // Wait for the setup screen
  await expect(page.locator('button', { hasText: 'Start Playing' })).toBeVisible({ timeout: 10_000 });

  // Heads-up: after the player folds nobody is left to play the hand out.
  await page.locator('button').filter({ hasText: /^1$/ }).click();
  await page.locator('button', { hasText: 'Start Playing' }).click();

  // Wait for the Fold button to become enabled.
  // (Bots act preflop first; up to 5 × 420 ms ≈ 2100 ms animation.)
  const foldBtn = page.locator('[data-testid="main-action-buttons"]').locator('button', { hasText: 'Fold' });
  await expect(foldBtn).toBeEnabled({ timeout: 15_000 });

  // Fold immediately — before any community cards are dealt
  await foldBtn.click();

  // The hand ends via:
  //   100 ms  → pot-win animation starts
  //   800 ms  → commitResult() → setPhase('result')
  // Wait until we are squarely inside the result phase window
  await page.waitForTimeout(1_100);

  // Only the player's 2 hole cards should be face-up.
  // Community cards (none dealt preflop) and bot hole cards must stay hidden.
  const faceUpCount = await page.locator('[data-face-up="true"]').count();
  expect(faceUpCount, 'only the 2 player hole cards should be face-up after a preflop fold')
    .toBeLessThanOrEqual(2);
});
