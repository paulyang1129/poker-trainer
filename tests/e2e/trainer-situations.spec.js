/**
 * trainer-situations.spec.js — the Trainer's practice situations.
 *
 * Deal Hand drops the player into a set-up spot (cards, pot, stacks and the
 * action so far), they play it out, and the review opens with "The spot": the
 * key decision graded against the spot's own answer.
 *
 * window.__POKER_TEST_OVERRIDES__.trainerSituation = 'spot-id#variant' forces a spot.
 *
 * TS-01 picker: groups, spot list, choice kept after a reload
 * TS-02 facing a flop c-bet with nothing: pot, stacks, bet and banner set up; fold is graded right
 * TS-03 facing a check-raise: the call amount is the raise minus your bet
 * TS-04 river value bet missed: checking is graded a mistake, best play shows the bet size
 * TS-05 Done with situations brings back the regular practice chips; a regular hand still deals preflop
 */
import { test, expect } from '@playwright/test';

async function open(page, spot) {
  await page.addInitScript((s) => {
    localStorage.removeItem('poker-trainer-situations');
    localStorage.removeItem('poker-trainer-situation-group');
    if (s) window.__POKER_TEST_OVERRIDES__ = { trainerSituation: s };
  }, spot ?? null);
  await page.goto('/', { waitUntil: 'networkidle' });
  await page.locator('button', { hasText: 'Trainer' }).click();
}

const main = (page) => page.locator('[data-testid="main-action-buttons"]');

test('TS-01 · picker shows the groups and keeps the choice', async ({ page }) => {
  await open(page);
  await expect(page.getByText('Practice Situations')).toBeVisible();
  for (const g of ['mix', 'preflop', 'flop', 'turn', 'river']) {
    await expect(page.locator(`[data-testid="situation-group-${g}"]`)).toBeVisible();
  }
  await expect(page.locator('[data-testid="situation-group-mix"]')).toHaveAttribute('aria-pressed', 'true');
  await page.locator('[data-testid="situation-group-river"]').click();
  await expect(page.locator('[data-testid="situation-list"]')).toContainText('Bluff-catch when the draws miss');
  await expect(page.locator('[data-testid="situation-list"]')).not.toContainText('Open from the button');
  // The choice is a saved preference (the init script only clears it on a fresh page).
  const saved = await page.evaluate(() => localStorage.getItem('poker-trainer-situation-group'));
  expect(saved).toBe('river');
});

test('TS-02 · facing a c-bet with nothing: the spot is set up and folding is right', async ({ page }) => {
  await open(page, 'fl-face-cbet-draw#3');
  await page.locator('[data-testid="deal-situation"]').click();
  await expect(page.locator('[data-testid="situation-banner"]')).toContainText('Facing a c-bet with a draw');

  // Flop dealt, opponent's 1,700 bet in front of them, 1,700 to call.
  await expect(page.locator('[data-testid="board-slot-empty"]')).toHaveCount(2);
  await expect(page.locator('[data-testid="bet-chip-opp"]')).toContainText('1,700');
  await expect(main(page).locator('button', { hasText: 'Call' })).toContainText('$1,700');
  const st = await page.evaluate(() => window.__TRAINER_STATE__);
  expect(st.phase).toBe('flop');
  expect(st.position).toBe('BB');
  expect(st.playerChips).toBe(97_500);
  expect(st.oppChips).toBe(95_800);
  expect(st.pot).toBe(6_700);

  await main(page).locator('button', { hasText: 'Fold' }).click();
  const review = page.locator('[data-testid="spot-review"]');
  await expect(review).toBeVisible({ timeout: 10_000 });
  await expect(review).toContainText('Key decision');
  await expect(page.locator('[data-testid="spot-verdict"]')).toHaveText('GTO / Optimal');
  await expect(review.locator('[data-testid="advice-best"]')).toContainText('Fold');
  await expect(review.locator('[data-testid="advice-best"]')).toContainText('You did this');
  await expect(page.locator('[data-testid="spot-result"]')).toContainText('-2.5 BB');
  await expect(page.locator('button', { hasText: 'Next Situation' })).toBeVisible();
});

test('TS-03 · facing a check-raise: call the raise minus your bet', async ({ page }) => {
  await open(page, 'fl-face-xr#0');
  await page.locator('[data-testid="deal-situation"]').click();
  await expect(page.locator('[data-testid="situation-banner"]')).toContainText('Facing a check-raise');
  await expect(main(page).locator('button', { hasText: 'Call' })).toContainText('$4,300');
  const st = await page.evaluate(() => window.__TRAINER_STATE__);
  expect(st.playerSB).toBe(1_700);
  expect(st.oppSB).toBe(6_000);
  expect(st.pot).toBe(12_700);
  expect(st.playerChips + st.oppChips + st.pot).toBe(200_000);

  // Calling is the answer; the hand then plays on to the turn.
  await main(page).locator('button', { hasText: 'Call' }).click();
  await expect.poll(async () => (await page.evaluate(() => window.__TRAINER_STATE__)).phase, { timeout: 10_000 })
    .not.toBe('flop');
});

test('TS-04 · river: checking a value hand is a mistake, and the bet size is shown', async ({ page }) => {
  await open(page, 'rv-thin-value#0');
  await page.locator('[data-testid="deal-situation"]').click();
  await expect(page.locator('[data-testid="board-slot-empty"]')).toHaveCount(0);
  await main(page).locator('button', { hasText: 'Check' }).click();
  const review = page.locator('[data-testid="spot-review"]');
  await expect(review).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('[data-testid="spot-verdict"]')).toHaveText('Mistake');
  // Pot 8,400 before the river: half pot is 4,200.
  await expect(review.locator('[data-testid="advice-best"]')).toContainText('Bet $4,200 (½ pot)');
  await expect(review.locator('[data-testid="advice-why"]')).toContainText('Checking misses value');
});

test('TS-05 · done with situations brings the practice chips back', async ({ page }) => {
  await open(page, 'pf-btn-open#0');
  await page.locator('[data-testid="deal-situation"]').click();
  await expect(page.locator('[data-testid="situation-banner"]')).toContainText('Open from the button');
  await main(page).locator('button', { hasText: 'Fold' }).click();
  await expect(page.locator('[data-testid="spot-review"]')).toBeVisible({ timeout: 10_000 });
  await expect(page.locator('[data-testid="spot-verdict"]')).toHaveText('Mistake');
  await page.locator('[data-testid="situations-done"]').click();

  await expect(page.getByText('Practice Situations')).toBeVisible();
  await expect(page.locator('[data-testid="situation-group-preflop"]')).toContainText('0/1 right');
  await expect(page.getByText('$1,000,000').first()).toBeVisible();

  await page.locator('[data-testid="deal-regular"]').click();
  await expect(main(page)).toBeVisible();
  await expect(page.locator('[data-testid="situation-banner"]')).toHaveCount(0);
  await expect(page.locator('[data-testid="board-slot-empty"]')).toHaveCount(5);
  const st = await page.evaluate(() => window.__TRAINER_STATE__);
  expect(st.drill).toBeNull();
  expect(st.playerChips + st.oppChips + st.pot).toBe(2_000_000);
});
