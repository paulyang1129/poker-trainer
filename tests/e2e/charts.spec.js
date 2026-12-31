/**
 * charts.spec.js — Review → Charts and Drills.
 *
 * CH-01 browse: the button's first-in chart at 100 BB, 169 hands; tapping a hand says its move; changing seat changes the title
 * CH-02 quiz: answering shows right or wrong with the chart; a miss goes into the review queue
 * CH-03 push/fold: a 10 BB chart has hands to jam
 * CH-04 drills: a pot-odds question answered shows the working and the score
 */
import { test, expect } from '@playwright/test';

async function openCharts(page) {
  await page.addInitScript(() => { if (!sessionStorage.getItem('ch')) { sessionStorage.setItem('ch', '1'); localStorage.removeItem('poker-trainer-review-queue'); } });
  await page.goto('/', { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: 'Review', exact: true }).first().click();
  await page.getByTestId('evaluator-mode-charts').click();
}

test('CH-01 · browse a chart and tap a hand', async ({ page }) => {
  await openCharts(page);
  await expect(page.getByTestId('chart-title')).toHaveText('Button, first in, 100 BB');
  const grid = page.getByTestId('chart-grid');
  await expect(grid.locator('[data-hand]')).toHaveCount(169);
  await expect(grid.locator('[data-hand="AA"]')).toHaveAttribute('data-move', 'raise');
  await expect(grid.locator('[data-hand="72o"]')).toHaveAttribute('data-move', 'fold');
  await grid.locator('[data-hand="AKs"]').click();
  await expect(page.getByTestId('chart-cell-detail')).toContainText('Ace-king suited');
  await expect(page.getByTestId('chart-cell-detail')).toContainText('Raise');
  await page.getByTestId('chart-seat').selectOption('UTG');
  await expect(page.getByTestId('chart-title')).toHaveText('Under the gun, first in, 100 BB');
  await page.getByTestId('chart-mode').selectOption('vsOpen');
  await expect(page.getByTestId('chart-title')).toContainText('open');
});

test('CH-02 · the quiz grades an answer against the chart', async ({ page }) => {
  await openCharts(page);
  await page.getByTestId('charts-view').locator('[data-value="quiz"]').click();
  const quiz = page.getByTestId('chart-quiz');
  await expect(quiz).toBeVisible();
  await page.getByTestId('quiz-fold').click();
  const result = page.getByTestId('quiz-result');
  await expect(result).toBeVisible();
  await expect(page.getByTestId('quiz-chart')).toBeVisible();
  await expect(page.getByTestId('quiz-score')).toContainText('of 1 right');
  if ((await result.getAttribute('data-right')) === 'false') {
    const q = await page.evaluate(() => JSON.parse(localStorage.getItem('poker-trainer-review-queue') || '[]'));
    expect(q.some(x => x.kind === 'chart')).toBe(true);
  }
  await page.getByTestId('quiz-next').click();
  await expect(page.getByTestId('quiz-result')).toHaveCount(0);
});

test('CH-03 · push/fold charts at 10 BB have hands to jam', async ({ page }) => {
  await openCharts(page);
  await page.getByTestId('charts-view').locator('[data-value="pushfold"]').click();
  await expect(page.getByTestId('chart-title')).toHaveText('Button, first in, 10 BB');
  await expect(page.getByTestId('chart-grid').locator('[data-move="jam"]').first()).toBeVisible();
});

test('CH-04 · a pot-odds drill shows the working', async ({ page }) => {
  await page.goto('/', { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: 'Review', exact: true }).first().click();
  await page.getByTestId('evaluator-mode-drills').click();
  await expect(page.getByTestId('drill-question')).toHaveAttribute('data-kind', 'price');
  await page.locator('[data-testid^="drill-option-"]').first().click();
  await expect(page.getByTestId('drill-result')).toContainText('you need');
  await expect(page.getByTestId('drill-score')).toContainText('of 1 right');
  await page.getByTestId('drill-next').click();
  await expect(page.getByTestId('drill-result')).toHaveCount(0);
});
