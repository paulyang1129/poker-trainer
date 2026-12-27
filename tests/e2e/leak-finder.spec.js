/**
 * leak-finder.spec.js — the leak finder on the Trainer's start screen.
 *
 * LF-01 nothing played yet: the card says how many spots it needs
 * LF-02 a spot that keeps going wrong is listed; Practice deals only that spot,
 *       the banner and review say what's being worked on, the score counts, Stop goes back
 * LF-03 a graded spot is saved with what you did and what was right
 * LF-04 folding where calling was right, again and again, is "Folding too often"
 */
import { test, expect } from '@playwright/test';

async function open(page, seed = {}) {
  await page.addInitScript((s) => {
    if (sessionStorage.getItem('lf-seeded')) return; // seed once, keep what the test plays
    sessionStorage.setItem('lf-seeded', '1');
    for (const k of ['poker-trainer-situations', 'poker-trainer-spot-grades', 'poker-trainer-player-stats', 'poker-trainer-situation-group']) {
      localStorage.removeItem(k);
    }
    if (s.drill) localStorage.setItem('poker-trainer-situations', JSON.stringify(s.drill));
    if (s.grades) localStorage.setItem('poker-trainer-spot-grades', JSON.stringify(s.grades));
  }, seed);
  await page.goto('/', { waitUntil: 'networkidle' });
  await page.locator('button', { hasText: 'Trainer' }).click();
}

const main = (page) => page.locator('[data-testid="main-action-buttons"]');

test('LF-01 · no spots yet: the leak finder says what it needs', async ({ page }) => {
  await open(page);
  await expect(page.locator('[data-testid="leak-finder"]')).toBeVisible();
  await expect(page.locator('[data-testid="leak-finder-empty"]')).toContainText('After 8 more practice spots');
});

test('LF-02 · practising a spot that keeps going wrong', async ({ page }) => {
  await open(page, { drill: { 'pf-face-3bet': { played: 4, correct: 0 } } });
  const row = page.locator('[data-testid="leak-spot-pf-face-3bet"]');
  await expect(row).toContainText('Facing a 3-bet');
  await expect(row).toContainText('You got 0 of 4 right in this spot.');

  await page.locator('[data-testid="leak-practice-spot-pf-face-3bet"]').click();
  await expect(page.locator('[data-testid="leak-focus-title"]')).toHaveText('Facing a 3-bet');
  // The street picker gives way to the drill while it runs.
  await expect(page.locator('[data-testid="situation-group-mix"]')).toHaveCount(0);

  for (let i = 0; i < 2; i++) {
    await page.locator(i === 0 ? '[data-testid="deal-situation"]' : 'button:has-text("Next Situation")').click();
    await expect(page.locator('[data-testid="situation-leak"]')).toContainText('Working on: Facing a 3-bet');
    const st = await page.evaluate(() => window.__TRAINER_STATE__);
    expect(st.drill).toBe('pf-face-3bet');
    expect(st.leakFocus).toBe('spot-pf-face-3bet');
    await main(page).locator('button', { hasText: 'Fold' }).click();
    await expect(page.locator('[data-testid="spot-review"]')).toBeVisible({ timeout: 10_000 });
    await expect(page.locator('[data-testid="spot-leak"]')).toContainText(`of ${i + 1} right so far`);
  }

  await page.locator('[data-testid="situations-done"]').click();
  await expect(page.locator('[data-testid="leak-focus-score"]')).toContainText('of 2 right so far');
  await page.locator('[data-testid="leak-focus-stop"]').click();
  await expect(page.locator('[data-testid="situation-group-mix"]')).toBeVisible();
  await expect(page.locator('[data-testid="leak-finder"]')).toBeVisible();
});

test('LF-03 · a graded spot is saved for the leak finder', async ({ page }) => {
  await page.addInitScript(() => { window.__POKER_TEST_OVERRIDES__ = { trainerSituation: 'fl-face-cbet-draw#3' }; });
  await open(page);
  await page.locator('[data-testid="deal-situation"]').click();
  await main(page).locator('button', { hasText: 'Call' }).click();
  // Calling plays on: fold to a bet or check to the end of the hand.
  await expect.poll(async () => {
    if (await page.locator('[data-testid="spot-review"]').isVisible()) return 'review';
    const st = await page.evaluate(() => window.__TRAINER_STATE__);
    if (st.isOppThinking) return 'playing';
    const btn = main(page).locator('button', { hasText: st.oppSB > st.playerSB ? 'Fold' : 'Check' });
    if (await btn.isVisible()) await btn.click({ timeout: 1000 }).catch(() => {});
    return 'playing';
  }, { timeout: 40_000, intervals: [600] }).toBe('review');
  const grades = await page.evaluate(() => JSON.parse(localStorage.getItem('poker-trainer-spot-grades')));
  expect(grades).toHaveLength(1);
  expect(grades[0]).toMatchObject({ id: 'fl-face-cbet-draw', vi: 3, did: 'call', facing: true, correct: false });
  expect(grades[0].best).toContain('fold');
});

test('LF-04 · folding where calling was right is "Folding too often"', async ({ page }) => {
  const g = (id, vi, group, best) => ({ id, vi, group, bb: 100, facing: true, did: 'fold', best, ok: [], correct: false });
  await open(page, {
    grades: [
      g('pf-bb-defend', 0, 'preflop', ['call']), g('pf-bb-defend', 1, 'preflop', ['call']),
      g('fl-face-cbet-draw', 2, 'flop', ['call']), g('tn-face-bet', 0, 'turn', ['call']),
      { id: 'rv-bluff-catch', vi: 0, group: 'river', bb: 100, facing: true, did: 'call', best: ['call'], ok: [], correct: true },
    ],
  });
  const row = page.locator('[data-testid="leak-folds-too-much"]');
  await expect(row).toContainText('Folding too often');
  await expect(row).toContainText('You folded in 4 of 5 spots where calling or raising was right.');
  await page.locator('[data-testid="leak-practice-folds-too-much"]').click();
  await page.locator('[data-testid="deal-situation"]').click();
  await expect(page.locator('[data-testid="situation-leak"]')).toContainText('Folding too often');
  // Every spot in this drill faces a bet: Fold and Call are both offered.
  await expect(main(page).locator('button', { hasText: 'Fold' })).toBeVisible();
  await expect(main(page).locator('button', { hasText: 'Call' })).toBeVisible();
});
