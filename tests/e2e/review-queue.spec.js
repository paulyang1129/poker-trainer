/**
 * review-queue.spec.js — the Trainer's review queue (spaced repetition).
 *
 * RQ-01 a key-decision mistake goes into the queue, due tomorrow; the mistakes list shows it
 * RQ-02 a day later it's due: Deal due spots deals it; a right answer moves it on (not due today)
 * RQ-03 Retry from the mistakes list deals that spot
 */
import { test, expect } from '@playwright/test';

const main = (page) => page.locator('[data-testid="main-action-buttons"]');
async function open(page, overrides = {}, queue = null) {
  await page.addInitScript(([o, q]) => {
    if (!sessionStorage.getItem('rq-seeded')) {
      sessionStorage.setItem('rq-seeded', '1');
      localStorage.removeItem('poker-trainer-review-queue');
      if (q) localStorage.setItem('poker-trainer-review-queue', JSON.stringify(q));
    }
    window.__POKER_TEST_OVERRIDES__ = o;
  }, [overrides, queue]);
  await page.goto('/', { waitUntil: 'networkidle' });
  await page.locator('button', { hasText: 'Trainer' }).first().click();
}

test('RQ-01 · a mistake is added, due tomorrow', async ({ page }) => {
  await open(page, { trainerSituation: 'rv-thin-value#0' });
  await page.getByTestId('deal-situation').click();
  await main(page).locator('button', { hasText: 'Check' }).click();
  await expect(page.getByTestId('spot-review')).toBeVisible({ timeout: 15_000 });
  const q = await page.evaluate(() => JSON.parse(localStorage.getItem('poker-trainer-review-queue')));
  expect(q).toHaveLength(1);
  expect(q[0].id).toBe('rv-thin-value');
  expect(q[0].box).toBe(0);
  await page.locator('button', { hasText: /Customize situations|Back/ }).first().click();
  const panel = page.getByTestId('review-queue');
  await expect(panel).toBeVisible();
  await expect(page.getByTestId('review-due-count')).toHaveText('0 due today');
  await page.getByTestId('review-mistakes-toggle').click();
  await expect(page.getByTestId('review-mistakes')).toContainText('Due tomorrow');
});

test('RQ-02 · due spots are dealt in order and a right answer moves the spot on', async ({ page }) => {
  // fl-face-cbet-draw #3: folding is right. Overdue since long ago.
  const queue = [{ key: 'spot:fl-face-cbet-draw#3', kind: 'spot', id: 'fl-face-cbet-draw', vi: 3, box: 0, due: '2000-01-01', lastTs: 1, misses: 1 }];
  await open(page, {}, queue);
  await expect(page.getByTestId('review-due-count')).toHaveText('1 due today');
  await page.getByTestId('review-deal-due').click();
  await expect(page.locator('[data-testid="situation-street"]')).toHaveText('Flop');
  await main(page).locator('button', { hasText: 'Fold' }).click();
  await expect(page.getByTestId('spot-review')).toBeVisible({ timeout: 15_000 });
  const q = await page.evaluate(() => JSON.parse(localStorage.getItem('poker-trainer-review-queue')));
  expect(q[0].box).toBe(1);
  expect(q[0].due > '2000-01-01').toBe(true);
  // Next: nothing else is due, so the run ends with the score.
  await page.locator('button', { hasText: 'Next Situation' }).click();
  await expect(page.getByTestId('review-done')).toContainText('1 of 1 right');
  await expect(page.getByTestId('review-due-count')).toHaveText('0 due today');
});

test('RQ-03 · the clock override makes tomorrow\'s spot due; Retry deals it', async ({ page }) => {
  const queue = [{ key: 'spot:rv-thin-value#0', kind: 'spot', id: 'rv-thin-value', vi: 0, box: 0, due: '2099-01-01', lastTs: 1, misses: 1 }];
  await open(page, { now: Date.UTC(2099, 0, 2) }, queue);
  await expect(page.getByTestId('review-due-count')).toHaveText('1 due today');
  await page.getByTestId('review-mistakes-toggle').click();
  await page.getByTestId('review-retry').first().click();
  await expect(page.locator('[data-testid="situation-street"]')).toHaveText('River');
});
