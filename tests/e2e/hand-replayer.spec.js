/**
 * hand-replayer.spec.js — stepping through a saved hand in Hand History
 *
 *   RP-01: Seeded 3-handed hand: steps street by street, pot and board follow,
 *          your decisions show what you faced and the saved advice, Escape exits
 *   RP-02: A hand played at the table replays with its grade (fold of aces)
 *   RP-03: Phone sizes upright and sideways: controls on screen, no sideways scroll
 */
import { test, expect } from '@playwright/test';

const HISTORY_KEY = '__POKER_HAND_HISTORY__';
const C = (rank, suit) => ({ rank, suit });

// A hand you lose on the river after calling a flop bet: two graded
// decisions of yours preflop and on the flop, one ungraded on the river.
function seededHand() {
  return {
    handNum: 4,
    timestamp: Date.now(),
    playerPosition: 'SB',
    blinds: { sb: 500, bb: 1000 },
    startingStacks: { player: 100000, bots: [
      { id: 0, name: 'Alex', chips: 100000, position: 'BB' },
      { id: 1, name: 'Blake', chips: 100000, position: 'BTN' },
    ] },
    playerHoleCards: [C('A', 'h'), C('Q', 'h')],
    botHoleCards: { 1: [C('K', 'c'), C('K', 'd')] },
    board: [C('K', 's'), C('8', 'h'), C('3', 'h'), C('2', 'c'), C('J', 's')],
    actions: [
      { actor: 'player', action: 'blind', amount: 500, street: 'preflop' },
      { actor: '0', action: 'blind', amount: 1000, street: 'preflop' },
      { actor: '1', action: 'raise', amount: 3000, street: 'preflop' },
      { actor: 'player', action: 'call', amount: 2500, street: 'preflop',
        grade: { verdict: 'optimal', evDelta: 0, correctActions: ['call'], isCorrect: true, why: 'Ace-queen suited plays well against a button raise.', sizing: null, facingBet: true } },
      { actor: '0', action: 'fold', amount: 0, street: 'preflop' },
      { actor: 'player', action: 'check', amount: 0, street: 'flop',
        grade: { verdict: 'optimal', evDelta: 0, correctActions: ['call'], isCorrect: true, why: 'Check your flush draw to the raiser.', sizing: null, facingBet: false } },
      { actor: '1', action: 'bet', amount: 4000, street: 'flop' },
      { actor: 'player', action: 'fold', amount: 0, street: 'flop',
        grade: { verdict: 'mistake', evDelta: -1.4, correctActions: ['call'], isCorrect: false, why: 'The nut flush draw gets the price to call.', sizing: null, facingBet: true } },
    ],
    result: { pot: 11000, won: false, message: 'Blake wins!', playerNet: -3000, handName: null },
    players: [
      { id: 'player', name: 'You', position: 'SB', start: 100000, put: {}, putIn: 3000, got: 0, end: 97000, net: -3000, foldedOn: 'flop', allIn: false },
      { id: '0', name: 'Alex', position: 'BB', start: 100000, put: {}, putIn: 1000, got: 0, end: 99000, net: -1000, foldedOn: 'preflop', allIn: false },
      { id: '1', name: 'Blake', position: 'BTN', start: 100000, put: {}, putIn: 7000, got: 11000, end: 104000, net: 4000, foldedOn: null, allIn: false },
    ],
  };
}

async function goToBots(page) {
  await page.locator('button', { hasText: 'Bots' }).click();
  await expect(page.locator('button', { hasText: 'Start Playing' })).toBeVisible({ timeout: 8_000 });
}

async function startGame(page) {
  await page.locator('button').filter({ hasText: /^1$/ }).click();
  await page.locator('button', { hasText: 'Start Playing' }).click();
  await page.waitForFunction(() => window.__POKER_STATE__?.phase !== 'setup', null, { timeout: 10_000 });
}

async function openReplay(page) {
  await page.locator('[data-testid="history-btn"]').click();
  await expect(page.locator('[data-testid="history-panel"]')).toBeVisible({ timeout: 5_000 });
  await page.locator('[data-testid="history-row"]').first().click();
  await expect(page.locator('[data-testid="history-detail"]')).toBeVisible({ timeout: 5_000 });
  await page.locator('[data-testid="history-replay-btn"]').click();
  await expect(page.locator('[data-testid="hand-replayer"]')).toBeVisible({ timeout: 5_000 });
}

function seed(page, records) {
  return page.addInitScript(({ key, records }) => {
    delete window.__POKER_TEST_OVERRIDES__;
    // Bots wait a long time so the table behind the panel stays put.
    window.__POKER_TEST_OVERRIDES__ = { botActionDelay: 60_000 };
    localStorage.setItem(key, JSON.stringify(records));
    localStorage.setItem('poker-trainer-botpractice-chips', JSON.stringify({ player: 500_000 }));
    localStorage.setItem('poker-trainer-tab', 'bots');
  }, { key: HISTORY_KEY, records });
}

const text = (page, id) => page.locator(`[data-testid="${id}"]`);

test('RP-01 · replay steps street by street with advice at each decision', async ({ page }, testInfo) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1280, height: 800 });
  await seed(page, [seededHand()]);
  await page.goto('/');
  await goToBots(page);
  await startGame(page);
  await openReplay(page);

  // Deal: blinds in, no board, your cards shown.
  await expect(text(page, 'replay-step')).toHaveText('Step 1 of 9');
  await expect(text(page, 'replay-text')).toContainText('Blinds: You $500, Alex $1,000');
  await expect(text(page, 'replay-pot')).toHaveText('$1,500');
  await expect(text(page, 'replay-board')).toHaveAttribute('data-cards', '0');
  await expect(text(page, 'replay-prev')).toBeDisabled();

  // Blake raises: the raise shows the total and Blake's seat is lit.
  await text(page, 'replay-next').click();
  await expect(text(page, 'replay-text')).toHaveText('Blake raises to $3,000');
  await expect(page.locator('[data-testid="replay-seat"][data-acting="true"]')).toHaveAttribute('data-seat', '1');

  // Your call: what you faced and the advice.
  await text(page, 'replay-next').click();
  await expect(text(page, 'replay-text')).toHaveText('You call $2,500');
  await expect(text(page, 'replay-faced')).toHaveText('You faced $2,500 to call into a $4,500 pot.');
  await expect(text(page, 'replay-advice')).toContainText('Ace-queen suited plays well');
  await expect(text(page, 'replay-advice')).toContainText('You did this');
  await testInfo.attach('replay-desktop-decision', { body: await page.screenshot(), contentType: 'image/png' });

  // The flop: three cards, bets cleared.
  await text(page, 'replay-next').click();
  await text(page, 'replay-next').click();
  await expect(text(page, 'replay-street')).toHaveText('Flop');
  await expect(text(page, 'replay-board')).toHaveAttribute('data-cards', '3');
  await expect(text(page, 'replay-pot')).toHaveText('$7,000');
  await expect(page.locator('[data-testid="replay-seat-bet"]')).toHaveCount(0);

  // Skip to the next decision: the flop check, then the flop fold (a mistake).
  await text(page, 'replay-next-decision').click();
  await expect(text(page, 'replay-text')).toHaveText('You check');
  await expect(text(page, 'replay-faced')).toHaveText('Nobody had bet. The pot was $7,000.');
  await text(page, 'replay-next-decision').click();
  await expect(text(page, 'replay-text')).toHaveText('You fold');
  await expect(text(page, 'replay-advice')).toHaveAttribute('data-verdict', 'mistake');
  await expect(text(page, 'replay-advice')).toContainText('nut flush draw');

  // Result: no showdown, board stays at the flop although five cards were saved.
  await text(page, 'replay-jump-result').click();
  await expect(text(page, 'replay-result')).toContainText('Blake wins!');
  await expect(text(page, 'replay-result')).toContainText('−$3,000');
  // The pot Blake won, without the flop bet nobody called (the record saved 11,000).
  await expect(text(page, 'replay-pot')).toHaveText('$7,000');
  await expect(text(page, 'replay-board')).toHaveAttribute('data-cards', '3');
  await expect(text(page, 'replay-next')).toBeDisabled();

  // Arrow keys step back; the preflop chip jumps to the start.
  await page.keyboard.press('ArrowLeft');
  await expect(text(page, 'replay-step')).toHaveText('Step 8 of 9');
  await text(page, 'replay-jump-preflop').click();
  await expect(text(page, 'replay-step')).toHaveText('Step 1 of 9');

  // Escape leaves the replay for the hand's review, then the list.
  await page.keyboard.press('Escape');
  await expect(page.locator('[data-testid="hand-replayer"]')).toHaveCount(0);
  await expect(page.locator('[data-testid="history-detail"]')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('[data-testid="history-row"]')).toBeVisible();
});

test('RP-02 · a hand played at the table replays with its grade', async ({ page }) => {
  test.setTimeout(120_000);
  await page.addInitScript((key) => {
    localStorage.removeItem(key);
    localStorage.setItem('poker-trainer-botpractice-chips', JSON.stringify({ player: 500_000 }));
    window.__POKER_TEST_OVERRIDES__ = {
      chips: [500_000], botCall: true, botActionDelay: 10, commitResultDelay: 0, nextHandDelay: 10,
      playerHoleCards: [{ suit: 'h', rank: 'A' }, { suit: 's', rank: 'A' }],
    };
    localStorage.setItem('poker-trainer-tab', 'bots');
  }, HISTORY_KEY);
  await page.goto('/');
  await goToBots(page);
  await startGame(page);

  const fold = page.locator('[data-testid="main-action-buttons"]').locator('button', { hasText: 'Fold' });
  await expect(fold).toBeEnabled({ timeout: 30_000 });
  await fold.click();
  await page.waitForFunction((key) => JSON.parse(localStorage.getItem(key) || '[]').length >= 1, HISTORY_KEY, { timeout: 15_000 });

  await openReplay(page);
  await text(page, 'replay-next-decision').click();
  await expect(text(page, 'replay-text')).toHaveText('You fold');
  await expect(text(page, 'replay-advice')).toHaveAttribute('data-verdict', 'mistake');
  await text(page, 'replay-jump-result').click();
  await expect(text(page, 'replay-result')).toBeVisible();
});

for (const size of [{ name: 'phone upright', width: 380, height: 812 }, { name: 'phone sideways', width: 844, height: 390 }]) {
  test(`RP-03 · ${size.name}: controls on screen, no sideways scroll`, async ({ page }, testInfo) => {
    test.setTimeout(120_000);
    await page.setViewportSize({ width: size.width, height: size.height });
    await seed(page, [seededHand()]);
    await page.goto('/');
    await goToBots(page);
    await startGame(page);
    await openReplay(page);

    await text(page, 'replay-next-decision').click();
    await text(page, 'replay-next-decision').click();
    await text(page, 'replay-next-decision').click();
    await expect(text(page, 'replay-text')).toHaveText('You fold');

    for (const id of ['replay-prev', 'replay-play', 'replay-next', 'replay-next-decision', 'replay-exit']) {
      const box = await text(page, id).boundingBox();
      expect(box, `${id} is drawn`).not.toBeNull();
      expect(box.y, `${id} top on screen`).toBeGreaterThanOrEqual(0);
      expect(box.y + box.height, `${id} bottom on screen`).toBeLessThanOrEqual(size.height + 1);
      expect(box.x + box.width, `${id} inside the width`).toBeLessThanOrEqual(size.width + 1);
    }
    const replayer = page.locator('[data-testid="hand-replayer"]');
    const sideways = await replayer.evaluate(el => [...el.querySelectorAll('*')].some(n => n.scrollWidth > n.clientWidth + 1 && getComputedStyle(n).overflowX !== 'visible'));
    expect(sideways, 'nothing in the replayer scrolls sideways').toBe(false);
    const panelBox = await page.locator('[data-testid="history-panel"]').boundingBox();
    expect(panelBox.width).toBeLessThanOrEqual(size.width);

    // The advice can be scrolled to on a short screen.
    await text(page, 'replay-advice').scrollIntoViewIfNeeded();
    await expect(text(page, 'replay-advice')).toBeInViewport();
    await testInfo.attach(`replay-${size.width}x${size.height}`, { body: await page.screenshot(), contentType: 'image/png' });

    // Play steps on and stops at the end.
    await text(page, 'replay-play').click();
    await expect(text(page, 'replay-result')).toBeVisible({ timeout: 5_000 });
  });
}
