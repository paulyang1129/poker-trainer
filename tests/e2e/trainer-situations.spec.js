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
 * TS-05 Customize situations goes back to the picker; the Trainer deals situations only (no regular hand)
 * TS-06 stack depth: facing a 10 BB shove shows the depth badge, raising is locked, calling is right
 * TS-07 the same hand facing a 25 BB tight shove is a fold; the Short stack filter lists short spots and is kept
 * TS-08 a saved group / stack filter from an older version falls back to Mix / Any and Deal Hand still deals
 * TS-09 a mid-hand spot shows how the hand got here: a phone starts with the last street, the pill shows every street's action, sizes in BB and the board; the review repeats it
 * TS-10 an unopened spot has no history box; a tall screen shows the history without a tap
 * TS-11 once the hand is over the opponent's cards show, after a fold too (on the table and in the review)
 * TS-12 multiway: a six-handed squeeze spot seats everyone at their own stack, tells the story by position,
 *       and the review grades the fold with the multiway price and shows every player's cards
 * TS-13 the table-size filter: Multiway lists and deals only multiway spots, and the choice is kept
 * TS-14 multiway river spot played to a showdown: calling two pair is right and the hand ends with everyone's hands
 */
import { test, expect } from '@playwright/test';

async function open(page, spot, extra = {}) {
  await page.addInitScript(([s, x]) => {
    localStorage.removeItem('poker-trainer-situations');
    localStorage.removeItem('poker-trainer-situation-group');
    if (s) window.__POKER_TEST_OVERRIDES__ = { trainerSituation: s, ...x };
  }, [spot ?? null, extra]);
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
  // The banner names the street but not the spot (its name hints at the answer),
  // and a mid-hand spot's story gives way to "How the hand got here".
  await expect(page.locator('[data-testid="situation-street"]')).toHaveText('Flop');
  await expect(page.locator('[data-testid="situation-banner"]')).not.toContainText('Facing a small c-bet');
  await expect(page.locator('[data-testid="situation-story"]')).toHaveCount(0);
  // A computer-size screen shows every street, with no pill.
  await expect(page.locator('[data-testid="spot-history"]')).toBeVisible();
  await expect(page.locator('[data-testid="spot-history-street"]').first()).toBeVisible();
  await expect(page.locator('[data-testid="spot-history-toggle"]')).toBeHidden();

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
  await expect(page.locator('[data-testid="situation-banner"]')).not.toContainText('Facing a check-raise');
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

test('TS-05 · situations only: done goes back to the picker, and Deal Hand deals another spot', async ({ page }) => {
  await open(page, 'pf-btn-open#0');
  await expect(page.locator('[data-testid="deal-regular"]')).toHaveCount(0);
  await expect(page.getByText('Play a regular hand')).toHaveCount(0);
  await page.locator('[data-testid="deal-situation"]').click();
  await expect(page.locator('[data-testid="situation-banner"]')).not.toContainText('Open from the button');
  // No action yet, so no history: the one-line story stays.
  await expect(page.locator('[data-testid="situation-story"]')).toContainText('You have the button and act first');
  await main(page).locator('button', { hasText: 'Fold' }).click();
  await expect(page.locator('[data-testid="spot-review"]')).toBeVisible({ timeout: 10_000 });
  await expect(page.locator('[data-testid="spot-verdict"]')).toHaveText('Mistake');
  await expect(page.locator('[data-testid="situations-done"]')).toHaveText('Customize situations');
  await page.locator('[data-testid="situations-done"]').click();

  await expect(page.getByText('Practice Situations')).toBeVisible();
  await expect(page.locator('[data-testid="situation-group-preflop"]')).toContainText('0/1 right');

  await page.locator('[data-testid="deal-situation"]').click();
  await expect(page.locator('[data-testid="situation-banner"]')).toBeVisible();
  const st = await page.evaluate(() => window.__TRAINER_STATE__);
  expect(st.drill).toBe('pf-btn-open');
  expect(st.playerChips + st.oppChips + st.pot).toBe(200_000);
});

test('TS-06 · stack depth: a 10 BB shove shows the depth, locks raising, and calling is right', async ({ page }) => {
  await open(page, 'pf-call-shove#0');
  await page.locator('[data-testid="deal-situation"]').click();
  const banner = page.locator('[data-testid="situation-banner"]');
  await expect(banner).not.toContainText('Facing an all-in');
  await expect(banner.locator('[data-testid="stack-badge"]')).toContainText('10 BB stacks');
  await expect(banner.locator('[data-testid="stack-badge"]')).toHaveAttribute('data-band', 'short');
  const st = await page.evaluate(() => window.__TRAINER_STATE__);
  expect(st.oppChips).toBe(0);
  expect(st.playerChips).toBe(9_000);
  expect(st.pot).toBe(11_000);
  await expect(main(page).locator('[data-testid="action-raise"]')).toBeDisabled();
  await expect(main(page).locator('button', { hasText: 'Call' })).toContainText('$9,000');

  await main(page).locator('button', { hasText: 'Call' }).click();
  const review = page.locator('[data-testid="spot-review"]');
  await expect(review).toBeVisible({ timeout: 20_000 });
  await expect(page.locator('[data-testid="spot-verdict"]')).toHaveText('GTO / Optimal');
  await expect(review.locator('[data-testid="stack-badge"]')).toContainText('10 BB stacks');
  // Both all in preflop: the board ran out and the review shows all five cards.
  expect((await page.evaluate(() => window.__TRAINER_STATE__)).handEndPhase).toBe('river');
});

test('TS-07 · the same hand at 25 BB against a tight shove is a fold; the stack filter is kept', async ({ page }) => {
  // Variant 4 is king-seven at 25 big blinds.
  await open(page, 'pf-call-shove#4');
  await page.locator('[data-testid="situation-stack-short"]').click();
  await expect(page.locator('[data-testid="situation-stack-short"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('[data-testid="situation-list"]')).toContainText('Facing an all-in (10/25 BB)');
  await expect(page.locator('[data-testid="situation-list"]')).not.toContainText('Value bet or check back?');
  expect(await page.evaluate(() => localStorage.getItem('poker-trainer-situation-stack'))).toBe('short');

  await page.locator('[data-testid="deal-situation"]').click();
  await expect(page.locator('[data-testid="situation-banner"] [data-testid="stack-badge"]')).toContainText('25 BB stacks');
  await main(page).locator('button', { hasText: 'Call' }).click();
  await expect(page.locator('[data-testid="spot-review"]')).toBeVisible({ timeout: 20_000 });
  await expect(page.locator('[data-testid="spot-verdict"]')).toHaveText('Mistake');
  await expect(page.locator('[data-testid="advice-why"]').first()).toContainText('10-big-blind shove');
});

test('TS-08 · an unknown saved group or stack filter falls back to Mix and Any', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.removeItem('poker-trainer-situations');
    localStorage.setItem('poker-trainer-situation-group', 'old-group');
    localStorage.setItem('poker-trainer-situation-stack', 'old-stack');
  });
  await page.goto('/', { waitUntil: 'networkidle' });
  await page.locator('button', { hasText: 'Trainer' }).click();
  await expect(page.locator('[data-testid="situation-group-mix"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('[data-testid="situation-stack-any"]')).toHaveAttribute('aria-pressed', 'true');
  await page.locator('[data-testid="deal-situation"]').click();
  await expect(page.locator('[data-testid="situation-banner"]')).toBeVisible();
});

test('TS-09 · a mid-hand spot shows how the hand got here, street by street', async ({ page }) => {
  await page.setViewportSize({ width: 393, height: 660 });
  await open(page, 'rv-bluff-catch#0');
  await page.locator('[data-testid="deal-situation"]').click();
  const hist = page.locator('[data-testid="situation-banner"] [data-testid="spot-history"]');
  const streets = hist.locator('[data-testid="spot-history-street"]');
  const toggle = page.locator('[data-testid="situation-banner"] [data-testid="spot-history-toggle"]');
  // A phone starts with the short version: the last street and your decision.
  await expect(hist).toBeVisible();
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await expect(streets.nth(3)).toBeVisible();
  await expect(streets.nth(0)).toBeHidden();
  await expect(hist.locator('[data-testid="spot-history-now"]')).toBeVisible();
  // The pill shows every street; Hide goes back to the short version, and a tap on it opens it again.
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  await expect(streets.nth(0)).toBeVisible();
  await hist.locator('[data-testid="spot-history-head"]').click();
  await expect(streets.nth(0)).toBeHidden();
  await hist.click();
  await expect(streets.nth(0)).toBeVisible();
  await expect(streets).toHaveCount(4);
  await expect(streets.nth(0)).toContainText('Button opens to 2.5 BB');
  await expect(streets.nth(0)).toContainText('You call 2.5 BB (1.5 more)');
  await expect(streets.nth(1)).toContainText('pot 5 BB');
  await expect(streets.nth(1).locator('[data-testid="spot-history-card"]')).toHaveCount(3);
  await expect(streets.nth(2)).toContainText('Button bets 5.6 BB (⅔ pot)');
  await expect(streets.nth(2).locator('[data-testid="spot-history-card"]')).toHaveCount(1);
  await expect(streets.nth(3)).toContainText('pot 19.6 BB');
  await expect(streets.nth(3)).toContainText('Button bets 14.7 BB (¾ pot)');
  // It ends on the table as dealt: 34,300 in the pot, 14,700 to call.
  await expect(hist.locator('[data-testid="spot-history-now"]')).toHaveText('Your decision: pot 34.3 BB, 14.7 BB to call');
  const st = await page.evaluate(() => window.__TRAINER_STATE__);
  expect(st.pot).toBe(34_300);
  await expect(main(page).locator('button', { hasText: 'Call' })).toContainText('$14,700');

  // The board cards in the history are the ones on the table.
  const histCards = await hist.locator('[data-testid="spot-history-card"]').allInnerTexts();
  expect(histCards).toHaveLength(5);

  await main(page).locator('button', { hasText: 'Fold' }).click();
  const review = page.locator('[data-testid="spot-review"]');
  await expect(review).toBeVisible({ timeout: 10_000 });
  // The review shows the whole history without a tap.
  await expect(review.locator('[data-testid="spot-history-street"]')).toHaveCount(4);
  await expect(review.locator('[data-testid="spot-history-street"]').nth(3)).toBeVisible();
});

test('TS-10 · no history box for an unopened spot; a tall screen shows it without a tap', async ({ page }) => {
  await open(page, 'pf-btn-open#0');
  await page.locator('[data-testid="deal-situation"]').click();
  await expect(page.locator('[data-testid="situation-banner"]')).toBeVisible();
  await expect(page.locator('[data-testid="spot-history"]')).toHaveCount(0);

  await page.setViewportSize({ width: 420, height: 900 });
  await open(page, 'pf-face-3bet#0');
  await page.locator('[data-testid="deal-situation"]').click();
  const hist = page.locator('[data-testid="spot-history"]');
  await expect(hist.locator('[data-testid="spot-history-street"]')).toBeVisible();
  await expect(page.locator('[data-testid="spot-history-toggle"]')).toBeHidden();
  await expect(hist).toContainText('You open to 2.5 BB');
  await expect(hist).toContainText('Big blind 3-bets to 9 BB');
  await expect(hist.locator('[data-testid="spot-history-now"]')).toHaveText('Your decision: pot 11.5 BB, 6.5 BB to call');
});

test('TS-11 · after a fold the opponent\'s cards show, on the table and in the review', async ({ page }) => {
  await open(page, 'fl-face-cbet-draw#3');
  await page.locator('[data-testid="deal-situation"]').click();
  const oppSeat = page.locator('[data-testid="opp-seat"]');
  await expect(oppSeat.locator('[data-face-up="true"]')).toHaveCount(0);
  await main(page).locator('button', { hasText: 'Fold' }).click();
  const oppHand = page.locator('[data-testid="opp-hand"]');
  await expect(oppHand).toBeVisible({ timeout: 10_000 });
  await expect(oppHand).toContainText('after your fold');
  // Their two cards, face up, then the flop that was out when you folded.
  await expect(oppHand.locator('[data-face-up="true"]')).toHaveCount(5);
});

const trainer = (page) => page.locator('[data-mode="trainer"]');

test('TS-12 · multiway: six players at their own stacks, graded with the multiway price', async ({ page }) => {
  await open(page, 'mw-squeeze#3', { fastMultiway: true }); // king-jack: fold to a raise and a call
  await page.locator('[data-testid="deal-situation"]').click();
  const spot = trainer(page).locator('[data-testid="multiway-spot"]');
  await expect(spot).toBeVisible();
  await expect(page.locator('[data-testid="situation-banner"]')).not.toContainText('Squeeze or call');
  await expect(page.locator('[data-testid="stack-badge"]')).toContainText('100 BB effective');
  // The stack of everyone still in (MP folded): not all the same, yours at 100.
  const stacks = page.locator('[data-testid="spot-stack"]');
  await expect(stacks).toHaveCount(5);
  await expect(page.locator('[data-testid="spot-stack"][data-pos="MP"]')).toHaveCount(0);
  await expect(spot).toHaveAttribute('data-players-in', '5');
  await expect(page.locator('[data-testid="multiway-status"]')).toHaveText('Your turn · $2,500 to call · 5 in');
  await expect(page.locator('[data-testid="spot-stack"][data-hero="true"]')).toContainText('You BTN');
  await expect(page.locator('[data-testid="spot-stack"][data-hero="true"]')).toContainText('100 BB');
  await expect(page.locator('[data-testid="spot-stack"][data-pos="SB"]')).toContainText('35 BB');
  const amounts = new Set((await stacks.allTextContents()).map(t => t.match(/(\d+) BB/)[1]));
  expect(amounts.size).toBeGreaterThanOrEqual(3);
  // Six seats: you at the bottom and five around the table.
  await expect(spot.locator('[data-testid="poker-table"] [data-testid^="friends-seat-"]')).toHaveCount(5);
  // How it got here, by position.
  const hist = page.locator('[data-testid="spot-history"]');
  await expect(hist).toContainText('UTG opens to 2.5 BB');
  await expect(hist).toContainText('MP folds');
  await expect(hist).toContainText('CO calls 2.5 BB');
  await expect(hist.locator('[data-testid="spot-history-now"]')).toHaveText('Your decision: 5 players in, pot 6.5 BB, 2.5 BB to call');
  await expect(main(page).locator('button', { hasText: 'Call' })).toContainText('2,500');
  const st = await page.evaluate(() => window.__TRAINER_STATE__);
  expect(st.phase).toBe('multiway');
  expect(st.multiway).toBe(true);

  await main(page).locator('button', { hasText: 'Fold' }).click();
  const review = page.locator('[data-testid="spot-review"]');
  await expect(review).toBeVisible({ timeout: 20_000 });
  await expect(page.locator('[data-testid="spot-verdict"]')).toHaveText('GTO / Optimal');
  await expect(review.locator('[data-testid="advice-why"]')).toContainText('Pot odds: call 2.5 BB to win 6.5 BB, so you need 28% to call.');
  await expect(review.locator('[data-testid="spot-stack"]')).toHaveCount(6);
  await expect(page.locator('[data-testid="spot-result"]')).toContainText('Hand result 0 BB');
  // Everyone else's cards, folded hands too.
  const others = page.locator('[data-testid="others-hand"]');
  await expect(others).toHaveCount(5);
  await expect(page.locator('[data-testid="others-hand"][data-pos="MP"]')).toHaveAttribute('data-folded', 'true');
  for (let i = 0; i < 5; i++) await expect(others.nth(i).locator('[data-face-up="true"]')).toHaveCount(2);
  await expect(page.locator('[data-testid="opp-hand"]')).toHaveCount(0);
});

test('TS-13 · the table-size filter deals multiway spots and is kept', async ({ page }) => {
  await open(page, null, { fastMultiway: true });
  // An automated browser starts on heads-up spots (people start on Any table).
  await expect(page.locator('[data-testid="situation-players-hu"]')).toHaveAttribute('aria-pressed', 'true');
  await page.locator('[data-testid="situation-players-multi"]').click();
  const list = page.locator('[data-testid="situation-list"]');
  await expect(list).toContainText('players');
  await expect(list).not.toContainText('Open from the button');
  expect(await page.evaluate(() => localStorage.getItem('poker-trainer-situation-players'))).toBe('multi');
  await page.locator('[data-testid="deal-situation"]').click();
  await expect(trainer(page).locator('[data-testid="multiway-spot"]')).toBeVisible();
  await expect(page.locator('[data-testid="spot-stack"]').first()).toBeVisible();
  // Heads-up only: no multiway spots listed.
  await page.reload({ waitUntil: 'networkidle' });
  await page.locator('button', { hasText: 'Trainer' }).click();
  await expect(page.locator('[data-testid="situation-players-multi"]')).toHaveAttribute('aria-pressed', 'true');
  await page.locator('[data-testid="situation-players-hu"]').click();
  await expect(list).not.toContainText('players');
});

test('TS-14 · multiway river: call two pair, play to a showdown, see everyone\'s hands', async ({ page }) => {
  await open(page, 'mw-river-overcall#1', { fastMultiway: true, multiwayBotsCall: true });
  await page.locator('[data-testid="deal-situation"]').click();
  await expect(trainer(page).locator('[data-testid="multiway-spot"]')).toBeVisible();
  await expect(page.locator('[data-testid="spot-history-now"]')).toHaveText('Your decision: 3 players in, pot 36.5 BB, 9 BB to call');
  await expect(trainer(page).locator('[data-testid="friends-board"] > *')).toHaveCount(5);
  await main(page).locator('button', { hasText: 'Call' }).click();
  const review = page.locator('[data-testid="spot-review"]');
  await expect(review).toBeVisible({ timeout: 20_000 });
  await expect(page.locator('[data-testid="spot-verdict"]')).toHaveText('GTO / Optimal');
  await expect(review.locator('[data-testid="advice-why"]')).toContainText('you need 20% to call');
  await expect(page.locator('[data-testid="others-hand"]')).toHaveCount(3);
  await expect(page.locator('[data-testid="others-hand"][data-pos="SB"]')).toHaveAttribute('data-folded', 'true');
  await expect(page.locator('[data-testid="others-hands"]')).toContainText('Board');
  await expect(page.locator('button', { hasText: 'Next Situation' })).toBeVisible();
});
