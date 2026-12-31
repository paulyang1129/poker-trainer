/**
 * trainer-coach.spec.js — coach mode in the Trainer (Settings → Coach mode).
 *
 * CO-01 on: a mistake at the key decision shows the coach before the hand plays on;
 *       Try again goes back to the same cards and board; the retry is marked practice;
 *       Continue plays the hand on and the review says the first try counted
 * CO-02 off (the automated-browser default): no coach, the review as before
 * CO-03 a reload while the coach is open brings it back
 * CO-04 a right play: "Best play", and Continue finishes the hand
 */
import { test, expect } from '@playwright/test';

async function open(page, spot, extra = {}) {
  await page.addInitScript(([s, x]) => {
    if (!sessionStorage.getItem('co-seeded')) {
      sessionStorage.setItem('co-seeded', '1');
      localStorage.removeItem('poker-trainer-review-queue');
    }
    window.__POKER_TEST_OVERRIDES__ = { trainerSituation: s, ...x };
  }, [spot, extra]);
  await page.goto('/', { waitUntil: 'networkidle' });
  await page.locator('button', { hasText: 'Trainer' }).first().click();
}
const main = (page) => page.locator('[data-testid="main-action-buttons"]');
const boardText = (page) => page.evaluate(() => JSON.stringify(window.__TRAINER_STATE__?.board ?? null));

test('CO-01 · a mistake shows the coach; Try again returns to the same spot; Continue plays on', async ({ page }) => {
  await open(page, 'rv-thin-value#0', { settings: { coach: true } });
  await page.getByTestId('deal-situation').click();
  await expect(page.locator('[data-testid="board-slot-empty"]')).toHaveCount(0);
  const before = await boardText(page);
  await main(page).locator('button', { hasText: 'Check' }).click();
  const coach = page.getByTestId('coach-panel');
  await expect(coach).toBeVisible();
  await expect(coach).toHaveAttribute('data-verdict', 'mistake');
  await expect(page.getByTestId('coach-verdict')).toHaveText('Mistake');
  await expect(coach.getByTestId('advice-best')).toContainText('Bet');
  await expect(page.getByTestId('coach-cost')).toContainText('BB');
  // The hand hasn't moved on: no review yet, the action buttons are away.
  await expect(page.getByTestId('spot-review')).toHaveCount(0);
  await expect(main(page)).toHaveCount(0);

  await page.getByTestId('coach-retry').click();
  await expect(coach).toHaveCount(0);
  await expect(main(page)).toBeVisible();
  expect(await boardText(page)).toBe(before);
  // The first try counted: the miss is in the review queue.
  const q = await page.evaluate(() => JSON.parse(localStorage.getItem('poker-trainer-review-queue') || '[]'));
  expect(q.length).toBe(1);

  await main(page).locator('button', { hasText: 'Check' }).click();
  await expect(page.getByTestId('coach-retry-note')).toBeVisible();
  await page.getByTestId('coach-continue').click();
  const review = page.getByTestId('spot-review');
  await expect(review).toBeVisible({ timeout: 15_000 });
  await expect(page.getByTestId('spot-retry')).toBeVisible();
  // The retry didn't add a second miss.
  const q2 = await page.evaluate(() => JSON.parse(localStorage.getItem('poker-trainer-review-queue') || '[]'));
  expect(q2.length).toBe(1);
  expect(q2[0].misses).toBe(1);
});

test('CO-02 · coach off: the hand plays straight on to the review', async ({ page }) => {
  await open(page, 'rv-thin-value#0');
  await page.getByTestId('deal-situation').click();
  await main(page).locator('button', { hasText: 'Check' }).click();
  await expect(page.getByTestId('spot-review')).toBeVisible({ timeout: 15_000 });
  await expect(page.getByTestId('coach-panel')).toHaveCount(0);
  // A key-decision mistake can't grade better than C.
  await expect(page.getByTestId('overall-grade')).not.toHaveText(/^[AB]$/);
});

test('CO-03 · a reload while the coach is open brings it back', async ({ page }) => {
  await open(page, 'rv-thin-value#0', { settings: { coach: true }, resume: true });
  await page.getByTestId('deal-situation').click();
  await expect(page.locator('[data-testid="board-slot-empty"]')).toHaveCount(0);
  await main(page).locator('button', { hasText: 'Check' }).click();
  await expect(page.getByTestId('coach-panel')).toBeVisible();
  await page.reload({ waitUntil: 'networkidle' });
  await expect(page.getByTestId('coach-panel')).toBeVisible({ timeout: 15_000 });
  await expect(page.getByTestId('coach-verdict')).toHaveText('Mistake');
});

test('CO-04 · a right play says so, and Continue finishes the hand', async ({ page }) => {
  await open(page, 'fl-face-cbet-draw#3', { settings: { coach: true } });
  await page.getByTestId('deal-situation').click();
  await main(page).locator('button', { hasText: 'Fold' }).click();
  await expect(page.getByTestId('coach-verdict')).toHaveText('Best play');
  await expect(page.getByTestId('coach-pot-odds')).toContainText('Pot odds');
  await page.getByTestId('coach-continue').click();
  await expect(page.getByTestId('spot-review')).toBeVisible({ timeout: 10_000 });
  await expect(page.getByTestId('spot-retry')).toHaveCount(0);
});
