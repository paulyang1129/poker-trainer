/**
 * evaluator-spots.spec.js — "Set up a hand" in the Evaluator tab.
 *
 * ES-01 the Evaluator opens on Set up a hand; Hand strength is still one tap away
 * ES-02 a preflop spot: your cards, a raise, fold round to you; folding aces is
 *       graded a mistake, the right move is a 3-bet, every option and the chart show
 * ES-03 the table settings change the hand: players, stacks per seat, antes, and
 *       moves that no longer fit are taken off
 * ES-04 on to the flop: the board picker opens, the decision after the flop gets
 *       equity and scored bet sizes; Undo goes back; adding what they held shows
 *       your equity against it
 * ES-05 the hand you set up is still there after a reload
 * ES-06 phone width: nothing runs off the side
 */
import { test, expect } from '@playwright/test';

async function open(page) {
  await page.goto('/', { waitUntil: 'networkidle' });
  await page.locator('button').filter({ hasText: /^\s*Evaluator\s*$/ }).first().click();
  await expect(page.getByTestId('spot-builder')).toBeVisible();
}
const ev = page => page.locator('[data-mode="evaluator"]');
const pick = async (page, ...cards) => { for (const c of cards) await ev(page).getByTestId(`pick-${c}`).click(); };

// Your cards, then UTG raises to 2.5 and it folds round to you on the button.
async function utgRaiseToButton(page, hero = ['Ah', 'Ad']) {
  await pick(page, ...hero);
  await expect(page.getByTestId('spot-to-act')).toHaveText('UTG');
  await page.getByTestId('spot-move-amount').fill('2.5');
  await page.getByTestId('spot-move-raise').click();
  await expect(page.getByTestId('spot-to-act')).toHaveText('MP');
  await page.getByTestId('spot-fold-to-me').click();
  await expect(page.getByTestId('spot-hero-turn')).toBeVisible();
}

test('ES-01 · the Evaluator opens on Set up a hand, Hand strength is still there', async ({ page }) => {
  await open(page);
  await expect(page.getByTestId('evaluator-mode-spot')).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByTestId('spot-setup')).toBeVisible();
  await expect(page.getByTestId('spot-pot')).toHaveText('Pot 1.5 BB');
  await page.getByTestId('evaluator-mode-strength').click();
  await expect(page.getByText('Select cards to evaluate your hand')).toBeVisible();
  await expect(page.getByTestId('spot-builder')).toHaveCount(0);
  await page.getByTestId('evaluator-mode-spot').click();
  await expect(page.getByTestId('spot-builder')).toBeVisible();
});

test('ES-02 · preflop: folding aces to a raise is a mistake, the right move is a 3-bet', async ({ page }) => {
  await open(page);
  await utgRaiseToButton(page);
  await expect(page.getByTestId('spot-log')).toContainText('UTG raises to 2.5 BB, MP folds, CO folds');
  await expect(page.getByTestId('spot-hero-turn')).toContainText('2.5 BB to call');
  await page.getByTestId('spot-guess-fold').click();
  await expect(page.getByTestId('spot-best')).toContainText('Raise to', { timeout: 20_000 });
  await expect(page.getByTestId('spot-grade')).toHaveAttribute('data-tier', 'mistake');
  const options = page.getByTestId('spot-options');
  await expect(options).toContainText('Fold');
  await expect(options).toContainText('Call 2.5 BB');
  await expect(page.getByTestId('spot-reasons')).toContainText('UTG opened');
  const chart = page.getByTestId('spot-chart');
  await expect(chart.locator('[data-hand]')).toHaveCount(169);
  await expect(chart.locator('[data-hand="AA"]')).toHaveAttribute('data-move', 'raise');
  await expect(chart.locator('[data-hand="72o"]')).toHaveAttribute('data-move', 'fold');
  // Try again with the right move.
  await page.getByTestId('spot-retry').click();
  await page.getByTestId('spot-guess-raise').click();
  await expect(page.getByTestId('spot-grade')).toHaveAttribute('data-tier', /best|close/, { timeout: 20_000 });
});

test('ES-03 · players, stacks and antes change the hand', async ({ page }) => {
  await open(page);
  await page.getByTestId('spot-ante-0.5').click();
  await expect(page.getByTestId('spot-pot')).toHaveText('Pot 4.5 BB');        // 1.5 in blinds + 6 × 0.5
  await page.getByTestId('spot-ante-0').click();
  await page.getByTestId('spot-move-amount').fill('3');
  await page.getByTestId('spot-move-raise').click();                            // UTG raises to 3
  for (let i = 0; i < 4; i++) await page.getByTestId('spot-players-minus').click();
  await expect(page.getByTestId('spot-players')).toHaveText('2');
  await expect(page.getByTestId('spot-note')).toContainText('1 move no longer fit');
  await expect(page.getByTestId('spot-seats').locator('[data-testid^="spot-seatbox-"]')).toHaveCount(2);
  // Heads-up the button acts first, and you're on the button.
  await expect(page.getByTestId('spot-seatbox-BTN')).toContainText('to act');
  await expect(page.getByTestId('spot-hero-turn')).toBeVisible();
  await page.getByTestId('spot-per-seat').click();
  await page.getByTestId('spot-stack-BB').fill('20');
  await expect(page.getByTestId('spot-seatbox-BB')).toContainText('19 BB');      // 20 less the big blind
  await page.getByTestId('spot-seat-BB').click();
  await page.getByTestId('spot-move-raise').click();                             // BTN raises (default size)
  await expect(page.getByTestId('spot-hero-turn')).toBeVisible();
  await expect(page.getByTestId('spot-blocker')).toContainText('Pick your two cards');
});

test('ES-04 · after the flop: scored bet sizes, Undo, and what they really held', async ({ page }) => {
  await open(page);
  await utgRaiseToButton(page, ['As', 'Kd']);
  // You call; the blinds fold: the flop.
  await page.getByTestId('spot-guess-call').click();
  await expect(page.getByTestId('spot-best')).toBeVisible({ timeout: 20_000 });
  await page.getByTestId('spot-play-mine').click();
  await page.getByTestId('spot-move-fold').click();
  await page.getByTestId('spot-move-fold').click();
  await expect(page.getByTestId('spot-street')).toHaveText('Flop');
  await pick(page, 'Kc', '7d', '2h');
  await expect(page.getByTestId('spot-to-act')).toHaveText('UTG');
  await page.getByTestId('spot-move-check').click();
  await expect(page.getByTestId('spot-hero-turn')).toBeVisible();
  await page.getByTestId('spot-show').click();
  await expect(page.getByTestId('spot-best')).toBeVisible({ timeout: 20_000 });
  const eq = parseInt(await page.getByTestId('spot-equity').textContent(), 10);
  expect(eq).toBeGreaterThan(60);                                               // top pair, top kicker
  await expect(page.getByTestId('spot-options')).toContainText('Check');
  await expect(page.getByTestId('spot-options')).toContainText('Bet');
  await expect(page.getByTestId('spot-chart')).toHaveCount(0);                  // the chart is for preflop only
  // What UTG really had.
  await page.getByTestId('spot-opp-UTG-0').click();
  await pick(page, 'Ks', 'Kh');
  await expect(page.getByTestId('spot-real-equity')).toContainText('Against the cards they held you had');
  // Undo UTG's check: UTG is to act again.
  // Both of UTG's cards are in, so the picker has closed by itself.
  await expect(page.getByTestId('spot-picker-close')).toHaveCount(0);
  await page.getByTestId('spot-undo').click();
  await expect(page.getByTestId('spot-to-act')).toHaveText('UTG');
});

test('ES-05 · the hand you set up survives a reload', async ({ page }) => {
  await open(page);
  await utgRaiseToButton(page);
  await page.reload({ waitUntil: 'networkidle' });
  await page.locator('button').filter({ hasText: /^\s*Evaluator\s*$/ }).first().click();
  await expect(page.getByTestId('spot-log')).toContainText('UTG raises to 2.5 BB');
  await expect(page.getByTestId('spot-hero-turn')).toBeVisible();
});

test('ES-06 · phone width: nothing runs off the side', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 380, height: 740 }, isMobile: true, hasTouch: true });
  const page = await ctx.newPage();
  await open(page);
  await utgRaiseToButton(page);
  await page.getByTestId('spot-show').click();
  await expect(page.getByTestId('spot-best')).toBeVisible({ timeout: 20_000 });
  const m = await page.evaluate(() => {
    const r = el => el.getBoundingClientRect();
    const ids = ['spot-setup', 'spot-table', 'spot-log', 'spot-hero-turn', 'spot-advice', 'spot-chart'];
    return {
      wide: document.documentElement.scrollWidth > window.innerWidth + 1,
      boxes: ids.map(id => { const el = document.querySelector(`[data-testid="${id}"]`); const b = el && r(el); return { id, left: b?.left, right: b?.right }; }),
      width: window.innerWidth,
    };
  });
  expect(m.wide).toBe(false);
  for (const b of m.boxes) {
    expect(b.left, `${b.id} left edge`).toBeGreaterThanOrEqual(0);
    expect(b.right, `${b.id} right edge`).toBeLessThanOrEqual(m.width);
  }
  await ctx.close();
});
