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
 * RS-05 Friends: a guest who reloads is put back at the table, in their seat
 * RS-06 without the override (the rest of the suite) a reload starts fresh
 */
import { test, expect } from '@playwright/test';

async function openWith(page, overrides = {}, url = '/') {
  await page.addInitScript((o) => { window.__POKER_TEST_OVERRIDES__ = { resume: true, ...o }; }, overrides);
  await page.goto(url, { waitUntil: 'networkidle' });
}

const trainerState = (page) => page.evaluate(() => window.__TRAINER_STATE__);
const botsState = (page) => page.evaluate(() => window.__POKER_STATE__);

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
  await expect(page.getByText('Practice Situations')).toBeVisible();
  await page.reload({ waitUntil: 'networkidle' });
  await expect(page.getByText('Practice Situations')).toBeVisible();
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
  // Your stack is the bank beyond the reserve (less any blind just posted).
  const bank = await page.evaluate(() => JSON.parse(localStorage.getItem('poker-trainer-botpractice-chips')).player);
  expect(after.handStartChips).toBe(bank - after.reserve);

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
});

test('RS-06 · without the override a reload starts fresh (the rest of the suite)', async ({ page }) => {
  await page.goto('/', { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: 'Bots', exact: true }).first().click();
  await page.locator('button', { hasText: 'Start Playing' }).click();
  await expect(page.getByTestId('table-level')).toBeVisible({ timeout: 8_000 });
  await page.reload({ waitUntil: 'networkidle' });
  await expect(page.locator('button', { hasText: 'Start Playing' })).toBeVisible();
});
