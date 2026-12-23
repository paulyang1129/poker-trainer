/**
 * odds-calculator.spec.js — Odds in the Review tab (pot odds and equity calculator).
 *
 * OC-01 Desktop: known hands on the turn give the exact equity, and the pot
 *       odds panel says whether calling pays at two prices
 * OC-02 Phone: the bottom tab bar has Review (Odds lives in it); aces against a
 *       random hand are about 85%, opponents can be added and removed
 * OC-03 Desktop header: the four tabs don't run into the chip balance
 * OC-04 Someone who left the app on the old Odds tab comes back to Review, on Odds
 */
import { test, expect } from '@playwright/test';

const odds = (page) => page.locator('[data-mode="odds"]');
const pick = (page, card) => odds(page).getByTestId(`pick-${card}`).click();
const pctOf = async (loc) => parseFloat((await loc.textContent()).replace('%', ''));

async function openOdds(page) {
  await page.goto('/', { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: 'Review', exact: true }).click();
  await page.getByTestId('evaluator-mode-odds').click();
  await expect(page.getByTestId('odds-calculator')).toBeVisible();
}

test('OC-01 · exact equity on the turn, and the pot odds verdict', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await openOdds(page);

  // Your hand first, then the picker moves on to the board.
  await pick(page, 'Ah'); await pick(page, 'Kh');
  await pick(page, 'Qh'); await pick(page, 'Jh'); await pick(page, '2c'); await pick(page, '3s');
  // The opponent's slots are filled only when tapped.
  await odds(page).getByTestId('odds-slot-p1-0').click();
  await pick(page, '9c'); await pick(page, '9d');

  // 18 of the 44 rivers win for you: 40.9%; nines win the other 26: 59.1%.
  await expect(page.getByTestId('odds-equity-0')).toHaveText('40.9%');
  await expect(page.getByTestId('odds-equity-1')).toHaveText('59.1%');
  await expect(page.getByTestId('odds-method')).toContainText('Exact');
  await expect(page.getByTestId('odds-player-0')).toContainText('High Card');

  // 100 in the pot plus a 50 bet: calling 50 needs 25%.
  await page.getByTestId('odds-pot').fill('150');
  await page.getByTestId('odds-call').fill('50');
  await expect(page.getByTestId('odds-need')).toContainText('25.0%');
  await expect(page.getByTestId('odds-need')).toContainText('3 : 1');
  await expect(page.getByTestId('odds-verdict')).toHaveAttribute('data-tone', 'call');

  // A bigger bet: calling 120 into 150 needs 44.4%, more than 40.9%.
  await page.getByTestId('odds-call').fill('120');
  await expect(page.getByTestId('odds-need')).toContainText('44.4%');
  await expect(page.getByTestId('odds-verdict')).toHaveAttribute('data-tone', 'fold');

  // Taking the turn card off goes back to the flop and counts again.
  await odds(page).getByTestId('odds-slot-b-3').click();
  await expect(page.getByTestId('odds-method')).toContainText('Exact');
  await expect(page.getByTestId('odds-equity-0')).not.toHaveText('40.9%');

  // Clear cards empties the hands and the board but keeps the pot odds.
  await page.getByTestId('odds-clear').click();
  await expect(page.getByTestId('odds-equity-0')).toHaveText('—');
  await expect(page.getByTestId('odds-need')).toContainText('44.4%');
});

test('OC-02 · phone: aces against any hand, adding and removing opponents', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 667 });
  await openOdds(page);
  await expect(page.getByTestId('bottom-tabs')).toContainText('Review');
  await expect(page.getByTestId('bottom-tabs')).not.toContainText('Odds');
  await expect(page.getByTestId('bottom-tabs').locator('button')).toHaveCount(4);

  await pick(page, 'As'); await pick(page, 'Ad');
  // Sampled, so allow a little room around the true 85.2%.
  await expect(page.getByTestId('odds-method')).toContainText('Estimated');
  const one = await pctOf(page.getByTestId('odds-equity-0'));
  expect(one).toBeGreaterThan(83);
  expect(one).toBeLessThan(87.5);
  await expect(page.getByTestId('odds-player-1')).toContainText('Any hand');

  // A second opponent: aces drop to about 73%.
  await page.getByTestId('odds-add-opponent').click();
  await expect(page.getByTestId('odds-player-2')).toBeVisible();
  await expect.poll(async () => pctOf(page.getByTestId('odds-equity-0'))).toBeLessThan(77);
  // Remove it again.
  await page.getByTestId('odds-remove-2').click();
  await expect(page.getByTestId('odds-player-2')).toHaveCount(0);
  await expect.poll(async () => pctOf(page.getByTestId('odds-equity-0'))).toBeGreaterThan(83);

  // Nothing on the page scrolls sideways.
  const wide = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
  expect(wide).toBe(false);
});

test('OC-03 · desktop header: four tabs fit beside the chip balance', async ({ page }) => {
  for (const width of [640, 800, 1024, 1280]) {
    await page.setViewportSize({ width, height: 800 });
    await page.goto('/', { waitUntil: 'networkidle' });
    await expect(page.getByRole('button', { name: 'Odds', exact: true })).toHaveCount(0);
    const tab = await page.getByRole('button', { name: 'Friends', exact: true }).boundingBox();
    const chips = await page.getByTestId('add-chips').boundingBox();
    const balance = await page.locator('header').getByText(/^\$[\d,]+$/).first().boundingBox();
    expect(tab, `Friends tab shows at ${width}px`).not.toBeNull();
    expect(tab.x + tab.width, `the last tab clears the chip balance at ${width}px`).toBeLessThanOrEqual(balance.x);
    expect(chips.x + chips.width).toBeLessThanOrEqual(width);
  }
});

test('OC-04 · the old Odds tab opens Review on its Odds tool', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/', { waitUntil: 'networkidle' });
  await page.evaluate(() => localStorage.setItem('poker-trainer-tab', 'odds'));
  await page.reload({ waitUntil: 'networkidle' });
  await expect(page.getByRole('button', { name: 'Review', exact: true })).toHaveAttribute('aria-current', 'page');
  await expect(page.getByTestId('odds-calculator')).toBeVisible();
  await expect(page.getByTestId('evaluator-mode-odds')).toHaveAttribute('aria-selected', 'true');
});
