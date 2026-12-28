/**
 * resume.spec.js — a reload puts you back where you were.
 *
 * Each screen keeps a note for this browser tab (sessionStorage, see
 * platform/storage.js loadResume). Automated browsers start fresh unless the
 * `resume` test override is on, so the rest of the suite is unchanged.
 *
 * RS-01 the tab you were on comes back (per browser tab)
 * RS-02 Trainer: the same spot (same cards) comes back at your decision; once
 *       played, its review comes back and the spot isn't counted twice
 * RS-03 Bots: back at the same table with the same bots and reserve, next hand dealt
 * RS-04 Review → Odds: the cards you picked come back
 * RS-05 Friends: a guest who reloads is put back at the table, in their seat, still dealt in
 * RS-06 without the override (the rest of the suite) a reload starts fresh
 * RS-07 Bots: a reload at your move brings back the exact hand (your cards, the
 *       board, every bot's cards and stack, the pot), and it plays on from there
 * RS-08 Bots: a move made just before the reload stands (the hand moves on)
 * RS-09 Trainer: a reload later in the hand (the turn, after your graded call)
 *       brings back that street, not the start of the spot
 * RS-10 Trainer multiway: the table comes back exactly, at the same player's turn
 * RS-11 the shop comes back open on its tab; closed stays closed
 * RS-12 Bots hand history: the open hand and the sitting summary come back
 * RS-13 Friends host alone with bots: the table and the hand in progress come back
 * RS-14 Bots: a hand's result shows again after a reload, then the next hand deals
 * RS-15 Bots: the hand in progress comes back at your turn on each street, even
 *       after two reloads in a row, and is saved to history once
 * RS-16 Bots: a reload while the bots answer your all-in keeps your all-in and
 *       their answers (nothing is asked again), and the hand plays out
 * RS-17 Sit & Go: the hand in progress comes back in the same tournament
 * RS-18 a fresh visit opens on Trainer, whatever tab was used last time
 */
import { test, expect } from '@playwright/test';

async function openWith(page, overrides = {}, url = '/') {
  await page.addInitScript((o) => { window.__POKER_TEST_OVERRIDES__ = { resume: true, ...o }; }, overrides);
  await page.goto(url, { waitUntil: 'networkidle' });
}

const trainerState = (page) => page.evaluate(() => window.__TRAINER_STATE__);
const botsState = (page) => page.evaluate(() => window.__POKER_STATE__);

test('RS-18 · a fresh visit opens on Trainer, and a reload keeps your tab', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('poker-trainer-tab', 'bots'));
  await openWith(page);
  await expect(page.getByText('Your next spot')).toBeVisible();
  await page.getByRole('button', { name: 'Bots', exact: true }).first().click();
  await expect(page.locator('button', { hasText: 'Start Playing' })).toBeVisible();
  await page.reload({ waitUntil: 'networkidle' });
  await expect(page.locator('button', { hasText: 'Start Playing' })).toBeVisible();
  const fresh = await page.context().newPage();
  await fresh.addInitScript(() => { window.__POKER_TEST_OVERRIDES__ = { resume: true }; });
  await fresh.goto('/', { waitUntil: 'networkidle' });
  await expect(fresh.getByText('Your next spot')).toBeVisible();
});

test('RS-01 · the tab you were on comes back after a reload', async ({ page }) => {
  await openWith(page);
  await page.getByRole('button', { name: 'Bots', exact: true }).first().click();
  await expect(page.locator('button', { hasText: 'Start Playing' })).toBeVisible();
  await page.reload({ waitUntil: 'networkidle' });
  await expect(page.locator('button', { hasText: 'Start Playing' })).toBeVisible();
  await page.getByRole('button', { name: 'Review', exact: true }).first().click();
  await page.reload({ waitUntil: 'networkidle' });
  await expect(page.getByTestId('evaluator-mode-spot')).toBeVisible();
});

test('RS-02 · Trainer: the same spot comes back, then its review, counted once', async ({ page }) => {
  await openWith(page, { trainerSituation: 'fl-face-cbet-draw#3' });
  await page.getByRole('button', { name: 'Trainer', exact: true }).first().click();
  await page.getByTestId('deal-situation').click();
  await expect(page.getByTestId('situation-street')).toHaveText('Flop');
  const before = await trainerState(page);
  expect(before.phase).toBe('flop');

  await page.reload({ waitUntil: 'networkidle' });
  await expect(page.getByTestId('situation-street')).toHaveText('Flop');
  const after = await trainerState(page);
  expect(after.phase).toBe('flop');
  expect(after.hole).toBe(before.hole);
  expect(after.board).toBe(before.board);
  expect(after.pot).toBe(before.pot);
  expect(after.playerChips).toBe(before.playerChips);

  const main = page.getByTestId('main-action-buttons');
  await main.locator('button', { hasText: 'Fold' }).click();
  await expect(page.getByTestId('spot-review')).toBeVisible({ timeout: 10_000 });
  const played = async () => page.evaluate(() => JSON.parse(localStorage.getItem('poker-trainer-situations') || '{}')['fl-face-cbet-draw']?.played ?? 0);
  expect(await played()).toBe(1);

  await page.reload({ waitUntil: 'networkidle' });
  await expect(page.getByTestId('spot-review')).toBeVisible();
  await expect(page.getByTestId('spot-verdict')).toHaveText('GTO / Optimal');
  expect(await played()).toBe(1);
  expect((await trainerState(page)).hole).toBe(before.hole);

  // Back to the picker: a reload then stays on the picker.
  await page.getByRole('button', { name: /Customize situations/ }).click();
  await expect(page.getByText('Your next spot')).toBeVisible();
  await page.reload({ waitUntil: 'networkidle' });
  await expect(page.getByText('Your next spot')).toBeVisible();
});

test('RS-03 · Bots: back at the same table with the same bots and reserve', async ({ page }) => {
  await openWith(page, { botActionDelay: 10 });
  await page.getByRole('button', { name: 'Bots', exact: true }).first().click();
  await page.locator('button', { hasText: 'Start Playing' }).click();
  await expect(page.getByTestId('table-level')).toBeVisible({ timeout: 8_000 });
  const before = await botsState(page);
  expect(before.phase).not.toBe('setup');

  await page.reload({ waitUntil: 'networkidle' });
  await expect(page.getByTestId('table-level')).toBeVisible({ timeout: 8_000 });
  const after = await botsState(page);
  expect(after.phase).not.toBe('setup');
  expect(after.bots.map(b => b.name)).toEqual(before.bots.map(b => b.name));
  expect(after.reserve).toBe(before.reserve);
  // The same hand; your chips behind are the bank beyond the reserve.
  expect(after.handNum).toBe(before.handNum);
  const bank = await page.evaluate(() => JSON.parse(localStorage.getItem('poker-trainer-botpractice-chips')).player);
  expect(after.playerChips).toBe(bank - after.reserve);

  // Standing up ends it: the next reload is the setup screen.
  await page.getByTestId('stand-up-btn').click();
  const confirm = page.getByTestId('leave-confirm');
  if (await confirm.isVisible().catch(() => false)) await confirm.getByRole('button', { name: 'Fold and leave' }).click();
  await expect(page.locator('button', { hasText: 'Start Playing' })).toBeVisible({ timeout: 8_000 });
  await page.reload({ waitUntil: 'networkidle' });
  await expect(page.locator('button', { hasText: 'Start Playing' })).toBeVisible();
});

test('RS-04 · Odds: the cards you picked come back', async ({ page }) => {
  await openWith(page);
  await page.getByRole('button', { name: 'Review', exact: true }).first().click();
  await page.getByTestId('evaluator-mode-odds').click();
  const odds = page.locator('[data-mode="odds"]');
  for (const c of ['Ah', 'Kh', 'Qh']) await odds.getByTestId(`pick-${c}`).click();
  await page.reload({ waitUntil: 'networkidle' });
  await expect(page.getByTestId('odds-calculator')).toBeVisible();
  // Cards in use are dimmed in the picker; tap a card on the table to pick again.
  await odds.getByTestId('odds-slot-p0-0').click();
  for (const c of ['Kh', 'Qh']) await expect(odds.getByTestId(`pick-${c}`)).toBeDisabled();
  await expect(odds.getByTestId('pick-Jh')).toBeEnabled();
});

test('RS-05 · Friends: a guest who reloads is back in their seat', async ({ page }) => {
  await page.goto('/?net=local');
  await page.getByRole('button', { name: 'Friends', exact: true }).click();
  await page.getByTestId('friends-name').fill('Paul');
  await page.getByTestId('friends-host-btn').click();
  const code = (await page.getByTestId('friends-table-code').textContent()).trim();

  const sam = await page.context().newPage();
  await openWith(sam, {}, `/?net=local&table=${code}`);
  await sam.getByTestId('friends-name').fill('Sam');
  await sam.getByTestId('friends-join-btn').click();
  await expect(sam.getByTestId('friends-table-code')).toHaveText(code);
  await sam.getByTestId('friends-sit-2').click();
  const dialog = sam.getByTestId('friends-buyin-dialog');
  if (await dialog.isVisible().catch(() => false)) await sam.getByTestId('friends-buyin').click();
  await expect(sam.getByTestId('friends-seat-2')).toContainText('Sam (you)');

  await sam.reload({ waitUntil: 'networkidle' });
  await expect(sam.getByTestId('friends-table-code')).toHaveText(code, { timeout: 15_000 });
  await expect(sam.getByTestId('friends-seat-2')).toContainText('Sam (you)');
  // A reload isn't stepping away: Sam is dealt in, not left sitting out.
  await expect(sam.getByTestId('friends-back')).toHaveCount(0, { timeout: 10_000 });
});

test('RS-06 · without the override a reload starts fresh (the rest of the suite)', async ({ page }) => {
  await page.goto('/', { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: 'Bots', exact: true }).first().click();
  await page.locator('button', { hasText: 'Start Playing' }).click();
  await expect(page.getByTestId('table-level')).toBeVisible({ timeout: 8_000 });
  await page.reload({ waitUntil: 'networkidle' });
  await expect(page.locator('button', { hasText: 'Start Playing' })).toBeVisible();
});

const waitBots = (page, fn, timeout = 15_000) => page.waitForFunction(fn, null, { timeout });

// Paul plays on an iPhone: the Bots and Trainer hand tests run at its size too.
const PHONE = { width: 390, height: 844 };

for (const [label, size] of [['computer', null], ['phone', PHONE]]) test(`RS-07 · Bots: a reload at your move brings back the exact hand (${label})`, async ({ page }) => {
  if (size) await page.setViewportSize(size);
  await openWith(page, { botActionDelay: 10, botCall: true });
  await page.getByRole('button', { name: 'Bots', exact: true }).first().click();
  await page.locator('button', { hasText: 'Start Playing' }).click();
  await waitBots(page, () => window.__POKER_STATE__?.heroTurn === true);
  // Call to the flop so the board and pot have something in them.
  await page.getByTestId('main-action-buttons').locator('button', { hasText: /Call|Check/ }).first().click();
  await waitBots(page, () => { const s = window.__POKER_STATE__; return s?.heroTurn === true && s.phase !== 'preflop'; });
  const before = await botsState(page);

  await page.reload({ waitUntil: 'networkidle' });
  await waitBots(page, () => window.__POKER_STATE__?.heroTurn === true);
  const after = await botsState(page);
  for (const k of ['phase', 'hole', 'board', 'botHoles', 'pot', 'playerChips', 'tableBet', 'playerStreetBet', 'handNum', 'reserve']) {
    expect(after[k], k).toEqual(before[k]);
  }
  expect(after.bots.map(b => [b.name, b.chips, b.folded, b.streetBet])).toEqual(before.bots.map(b => [b.name, b.chips, b.folded, b.streetBet]));
  // The board on screen shows the street's cards.
  await expect(page.getByTestId('table-level')).toBeVisible();

  // It plays on: a move goes through and the hand moves to the next street or ends.
  await page.getByTestId('main-action-buttons').locator('button', { hasText: /Call|Check/ }).first().click();
  await page.waitForFunction((b) => {
    const s = window.__POKER_STATE__;
    return s && (s.phase !== b.phase || s.handNum !== b.handNum);
  }, before, { timeout: 15_000 });
  const moved = await botsState(page);
  expect(moved.phase === 'result' || moved.phase !== before.phase || moved.handNum !== before.handNum).toBeTruthy();
});

test('RS-08 · Bots: a move made just before the reload is played again', async ({ page }) => {
  // Slow bots: the reload lands while they are still answering your call.
  await openWith(page, { botActionDelay: 1500, botCall: true });
  await page.getByRole('button', { name: 'Bots', exact: true }).first().click();
  await page.locator('button', { hasText: 'Start Playing' }).click();
  await waitBots(page, () => window.__POKER_STATE__?.heroTurn === true, 30_000);
  const before = await botsState(page);
  await page.getByTestId('main-action-buttons').locator('button', { hasText: /Call|Check/ }).first().click();
  await page.reload({ waitUntil: 'networkidle' });
  // Same hand, and your call is in: you're never asked the same question twice.
  await page.waitForFunction((b) => {
    const s = window.__POKER_STATE__;
    return s && s.handNum === b.handNum && (s.phase !== b.phase || s.pot > b.pot);
  }, before, { timeout: 30_000 });
  const after = await botsState(page);
  expect(after.handNum).toBe(before.handNum);
  expect(after.hole).toBe(before.hole);
  expect(after.phase !== before.phase || after.pot > before.pot).toBeTruthy();
});

for (const [label, size] of [['computer', null], ['phone', PHONE]]) test(`RS-09 · Trainer: a reload later in the hand brings back that street (${label})`, async ({ page }) => {
  if (size) await page.setViewportSize(size);
  await openWith(page, { trainerSituation: 'fl-face-cbet-draw#3' });
  await page.getByRole('button', { name: 'Trainer', exact: true }).first().click();
  await page.getByTestId('deal-situation').click();
  await expect(page.getByTestId('situation-street')).toHaveText('Flop');
  // Call the c-bet: you're the big blind, so the turn comes with you to act first.
  await page.getByTestId('main-action-buttons').locator('button', { hasText: 'Call' }).click();
  await page.waitForFunction(() => window.__TRAINER_STATE__?.phase === 'turn' && !window.__TRAINER_STATE__.isOppThinking, null, { timeout: 10_000 });
  const before = await trainerState(page);

  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForFunction(() => window.__TRAINER_STATE__?.phase === 'turn', null, { timeout: 10_000 });
  const after = await trainerState(page);
  for (const k of ['phase', 'hole', 'board', 'pot', 'playerChips', 'oppChips', 'playerSB', 'oppSB']) expect(after[k], k).toEqual(before[k]);
  await expect(page.getByTestId('main-action-buttons')).toBeVisible();
});

test('RS-10 · Trainer multiway: the table comes back exactly', async ({ page }) => {
  await openWith(page, { trainerSituation: 'mw-squeeze#3', trainerPlayers: 'multi' });
  await page.getByRole('button', { name: 'Trainer', exact: true }).first().click();
  await page.getByTestId('deal-situation').click();
  await expect(page.locator('[data-testid="multiway-spot"]')).toBeVisible();
  await page.waitForFunction(() => window.__MULTIWAY_STATE__?.toAct === window.__MULTIWAY_STATE__?.heroSeat, null, { timeout: 10_000 });
  const before = await page.evaluate(() => window.__MULTIWAY_STATE__);

  await page.reload({ waitUntil: 'networkidle' });
  await expect(page.locator('[data-testid="multiway-spot"]')).toBeVisible();
  const after = await page.evaluate(() => window.__MULTIWAY_STATE__);
  for (const k of ['total', 'street', 'toAct', 'heroSeat', 'hole', 'board', 'players']) expect(after[k], k).toEqual(before[k]);
  await expect(page.locator('[data-testid="multiway-status"]')).toContainText('Your turn');
});

test('RS-11 · the shop comes back open on the tab you were on', async ({ page }) => {
  await openWith(page);
  await page.getByTestId('add-chips').click();
  await page.getByTestId('shop-tab-items').click();
  await page.getByTestId('item-kind-title').click();
  await page.reload({ waitUntil: 'networkidle' });
  await expect(page.getByTestId('item-kind-title')).toHaveAttribute('aria-selected', 'true');
  await page.getByTestId('chip-shop-close').click();
  await page.reload({ waitUntil: 'networkidle' });
  await expect(page.getByTestId('chip-shop')).toHaveCount(0);
});

test('RS-12 · Bots hand history: the hand you had open comes back', async ({ page }) => {
  await openWith(page, { botActionDelay: 10, commitResultDelay: 0 });
  await page.getByRole('button', { name: 'Bots', exact: true }).first().click();
  await page.locator('button', { hasText: 'Start Playing' }).click();
  await waitBots(page, () => window.__POKER_STATE__?.heroTurn === true);
  await page.getByTestId('main-action-buttons').locator('button', { hasText: 'Fold' }).click();
  await waitBots(page, () => ['result', 'preflop'].includes(window.__POKER_STATE__?.phase) && window.__POKER_STATE__.handNum >= 1);
  await page.getByTestId('stand-up-btn').click();
  const confirm = page.getByTestId('leave-confirm');
  if (await confirm.isVisible().catch(() => false)) await confirm.getByRole('button', { name: 'Fold and leave' }).click();
  await page.getByTestId('session-review-btn').click();
  await page.getByTestId('history-row').first().click();
  await expect(page.getByTestId('history-detail')).toBeVisible();
  await page.reload({ waitUntil: 'networkidle' });
  await expect(page.getByTestId('history-detail')).toBeVisible();
  // The sitting's summary is still under it.
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('session-summary')).toBeVisible();
});

test('RS-13 · Friends host alone with bots: the table and the hand come back', async ({ page }) => {
  await openWith(page, { friendBotDelay: 600_000 }, '/?net=local');
  await page.getByRole('button', { name: 'Friends', exact: true }).first().click();
  await page.getByTestId('friends-name').fill('Paul');
  await page.getByTestId('friends-host-btn').click();
  const code = (await page.getByTestId('friends-table-code').textContent()).trim();
  await page.getByTestId('friends-add-bot').click();
  await page.getByTestId('friends-deal').click();
  await expect(page.getByTestId('friends-my-cards')).toHaveAttribute('data-cards', '2');
  const cards = await page.getByTestId('friends-my-cards').textContent();

  await page.reload({ waitUntil: 'networkidle' });
  await expect(page.getByTestId('friends-table-code')).toHaveText(code, { timeout: 15_000 });
  await expect(page.getByTestId('friends-my-cards')).toHaveAttribute('data-cards', '2');
  expect(await page.getByTestId('friends-my-cards').textContent()).toBe(cards);
});

test('RS-14 · Bots: a reload on a hand\'s result shows it again, then deals on', async ({ page }) => {
  await openWith(page, { botActionDelay: 10, commitResultDelay: 0, nextHandDelay: 4000 });
  await page.getByRole('button', { name: 'Bots', exact: true }).first().click();
  await page.locator('button', { hasText: 'Start Playing' }).click();
  await waitBots(page, () => window.__POKER_STATE__?.heroTurn === true);
  await page.getByTestId('main-action-buttons').locator('button', { hasText: 'Fold' }).click();
  await waitBots(page, () => window.__POKER_STATE__?.phase === 'result');
  const before = await botsState(page);
  await page.reload({ waitUntil: 'networkidle' });
  await waitBots(page, () => window.__POKER_STATE__?.phase === 'result');
  const after = await botsState(page);
  expect(after.handNum).toBe(before.handNum);
  expect(after.hole).toBe(before.hole);
  expect(after.result?.message).toBe(before.result?.message);
  expect(after.playerChips).toBe(before.playerChips);
  // Then the next hand deals by itself.
  await page.waitForFunction((n) => window.__POKER_STATE__?.handNum === n + 1, before.handNum, { timeout: 15_000 });
});

// ── The hand in progress ───────────────────────────────────────────────────────

const STREETS = ['preflop', 'flop', 'turn', 'river'];
const bankOf = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('poker-trainer-botpractice-chips')).player);
const historyCount = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('__POKER_HAND_HISTORY__') || '[]').length);
// What must be the same after a reload.
const handOf = (s) => ({
  handNum: s.handNum, phase: s.phase, hole: s.hole, board: s.board, pot: s.pot, tableBet: s.tableBet,
  playerChips: s.playerChips, playerStreetBet: s.playerStreetBet, handStartChips: s.handStartChips,
  bots: s.bots.map(b => ({ id: b.id, chips: b.chips, folded: b.folded, streetBet: b.streetBet })),
});

async function yourTurn(page) {
  await page.waitForFunction((streets) => {
    const s = window.__POKER_STATE__;
    return s && streets.includes(s.phase) && !s.botActing && !s.handEnding && !s.heroFolding && s.pendingSeats.includes(0);
  }, STREETS, { timeout: 15_000 });
  const fold = page.getByTestId('main-action-buttons').locator('button', { hasText: 'Fold' });
  await expect(fold).toBeEnabled({ timeout: 5_000 });
  return botsState(page);
}

async function sitDown(page, extra = {}) {
  await openWith(page, { botActionDelay: 10, botCall: true, nextHandDelay: 60_000, ...extra });
  await page.getByRole('button', { name: 'Bots', exact: true }).first().click();
  await page.locator('button', { hasText: 'Start Playing' }).click();
}

test('RS-15 · Bots: the hand in progress comes back at each turn, saved to history once', async ({ page }) => {
  await sitDown(page);
  const before = await yourTurn(page);
  const bank = await bankOf(page);
  const hist = await historyCount(page);
  expect(before.hole).not.toBe('[]');

  await page.reload({ waitUntil: 'networkidle' });
  const after = await yourTurn(page);
  expect(handOf(after)).toEqual(handOf(before));
  expect(after.reserve).toBe(before.reserve);
  expect(await bankOf(page)).toBe(bank);
  expect(await historyCount(page)).toBe(hist);
  // A second reload in a row still finds the same hand.
  await page.reload({ waitUntil: 'networkidle' });
  expect(handOf(await yourTurn(page))).toEqual(handOf(before));

  // Check or call, then reload at the next decision: still the same hand.
  const main = page.getByTestId('main-action-buttons');
  await main.locator('button', { hasText: /^(Check|Call)/ }).first().click();
  await page.waitForFunction(([h, was]) => {
    const s = window.__POKER_STATE__;
    if (`${s.phase}|${s.pot}|${s.playerChips}` === was) return false; // your move hasn't landed yet
    return s.handNum !== h || s.phase === 'result' || (!s.botActing && !s.handEnding && s.pendingSeats.includes(0));
  }, [before.handNum, `${before.phase}|${before.pot}|${before.playerChips}`], { timeout: 15_000 });
  const mid = await botsState(page);
  if (mid.handNum === before.handNum && STREETS.includes(mid.phase)) {
    const turn = await yourTurn(page);
    await page.reload({ waitUntil: 'networkidle' });
    const back = await yourTurn(page);
    expect(handOf(back)).toEqual(handOf(turn));
    await page.getByTestId('main-action-buttons').locator('button', { hasText: 'Fold' }).click();
  }
  // The hand finishes once and is saved once.
  await page.waitForFunction(() => window.__POKER_STATE__?.phase === 'result', null, { timeout: 20_000 });
  await expect.poll(() => historyCount(page), { timeout: 5_000 }).toBe(hist + 1);
  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForFunction(() => window.__POKER_STATE__?.phase && window.__POKER_STATE__.phase !== 'setup', null, { timeout: 10_000 });
  await page.waitForTimeout(500);
  // The result shows again (RS-14) and is not saved a second time.
  expect(await historyCount(page)).toBe(hist + 1);
  const shown = await botsState(page);
  expect(shown.handNum).toBe(before.handNum);
  expect(shown.phase).toBe('result');
});

test('RS-16 · Bots: a reload while the bots answer your all-in keeps their answers', async ({ page }) => {
  await sitDown(page);
  const before = await yourTurn(page);
  const hist = await historyCount(page);
  // Slow bots: the reload lands while they are still answering.
  await page.evaluate(() => { window.__POKER_TEST_OVERRIDES__.botActionDelay = 2_500; });
  const main = page.getByTestId('main-action-buttons');
  await main.locator('button', { hasText: /Raise|Bet/ }).last().click();
  await page.locator('button', { hasText: 'All In' }).first().click();
  await page.waitForFunction(() => window.__POKER_STATE__?.botActing, null, { timeout: 5_000 }).catch(() => {});
  const shoved = await botsState(page);
  expect(shoved.playerChips).toBe(0);

  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForFunction(() => window.__POKER_STATE__?.phase && window.__POKER_STATE__.phase !== 'setup', null, { timeout: 10_000 });
  const back = await botsState(page);
  expect(back.handNum).toBe(before.handNum);
  expect(back.hole).toBe(before.hole);
  expect(back.board).toBe(before.board);
  // Your all-in stands: no decision to make again on this hand.
  expect(back.playerChips === 0 || back.phase === 'result').toBe(true);

  // The board runs out and the hand is settled and saved once.
  await page.waitForFunction(() => window.__POKER_STATE__?.phase === 'result' || window.__POKER_STATE__?.phase === 'busted', null, { timeout: 30_000 });
  await expect.poll(() => historyCount(page), { timeout: 5_000 }).toBe(hist + 1);
  const done = await botsState(page);
  // No chips made or lost: every chip at the table is still at the table.
  const total = (s) => s.playerChips + s.bots.reduce((n, b) => n + b.chips, 0);
  expect(total(done)).toBe(before.playerChips + before.bots.reduce((n, b) => n + b.chips, 0) + before.pot);
});

test('RS-17 · Sit & Go: the hand in progress comes back in the same tournament', async ({ page }) => {
  await openWith(page, { botActionDelay: 10, botCall: true, nextHandDelay: 60_000 });
  await page.getByRole('button', { name: 'Bots', exact: true }).first().click();
  await page.getByTestId('mode-sng').click();
  await page.getByTestId('sng-bots-2').click();
  await page.getByTestId('sng-start').click();
  const before = await yourTurn(page);
  expect(before.sng).not.toBeNull();
  const bank = await bankOf(page);

  await page.reload({ waitUntil: 'networkidle' });
  const after = await yourTurn(page);
  expect(handOf(after)).toEqual(handOf(before));
  expect(after.sng.handsPlayed).toBe(before.sng.handsPlayed);
  expect(after.bigBlind).toBe(before.bigBlind);
  expect(await bankOf(page)).toBe(bank);
});
