/**
 * should-haves.spec.js — the Should-have and Nice-to-have features of
 * docs/FEATURE_GAPS.md that live on screens (their rules are unit-tested in
 * tests/unit/should-haves.test.mjs).
 *
 * SH-01 keyboard: C checks, R opens the raise menu, Esc closes it, 1 bets the
 *       first size; ? opens Help at the keys; keys do nothing while a panel is open
 * SH-02 progress over time: the weekly chart and the by-skill rows on the
 *       Trainer's start screen
 * SH-03 badges on the profile: earned ones lit with New, the rest with how
 * SH-04 copy a Trainer spot as text from its review
 * SH-05 more bet sizes: ⅓ and ¾ pot into an unbet pot, in a three-wide grid
 * SH-06 Call any in the pre-action strip, with the Trainer's queued fold
 *       checking when nobody bets
 */
import { test, expect } from '@playwright/test';

async function openTrainer(page, overrides = {}, seed = null) {
  await page.addInitScript(([o, sd]) => {
    if (sd && !sessionStorage.getItem('sh-seeded')) {
      sessionStorage.setItem('sh-seeded', '1');
      for (const [k, v] of Object.entries(sd)) localStorage.setItem(k, JSON.stringify(v));
    }
    window.__POKER_TEST_OVERRIDES__ = o;
  }, [overrides, seed]);
  await page.goto('/', { waitUntil: 'networkidle' });
  await page.locator('button', { hasText: 'Trainer' }).first().click();
}
const main = (page) => page.locator('[data-testid="main-action-buttons"]');

test('SH-01 · keyboard: C, R, Esc and 1 at the table; ? opens the keys', async ({ page }) => {
  await openTrainer(page, { trainerSituation: 'rv-thin-value#0' });
  await page.getByTestId('deal-situation').click();
  await expect(main(page).getByTestId('action-check')).toBeEnabled();
  await expect(main(page).getByTestId('action-fold')).toHaveAttribute('aria-keyshortcuts', 'F');

  // R opens the raise menu; while it's open the action keys do nothing; Esc closes it.
  await page.locator('body').press('r');
  await expect(page.locator('div.raise-popup')).toBeVisible();
  await page.locator('body').press('f');
  await expect(page.locator('div.raise-popup')).toBeVisible();
  await expect(page.getByTestId('spot-review')).toHaveCount(0);
  await page.locator('body').press('Escape');
  await expect(page.locator('div.raise-popup')).toHaveCount(0);

  // ? opens Help at the keys; with Help open, C does nothing.
  await page.locator('body').press('Shift+Slash');
  await expect(page.getByTestId('help-body-keys')).toBeVisible();
  await page.keyboard.press('c');
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('help-body-keys')).toHaveCount(0);
  await expect(main(page)).toBeVisible();

  // R then 1: the first size goes in, and the hand plays on to the review.
  await page.locator('body').press('r');
  await expect(page.getByTestId('raise-preset-1')).toBeVisible();
  await page.locator('body').press('1');
  await expect(page.getByTestId('spot-review')).toBeVisible({ timeout: 20_000 });
});

test('SH-01b · C checks from the keyboard', async ({ page }) => {
  await openTrainer(page, { trainerSituation: 'rv-thin-value#0' });
  await page.getByTestId('deal-situation').click();
  // The opponent acts first here; the keys work once your buttons do.
  await expect(main(page).getByTestId('action-check')).toBeEnabled();
  await page.locator('body').press('c');
  await expect(page.getByTestId('spot-review')).toBeVisible({ timeout: 20_000 });
});

test('SH-02 · progress: the weekly chart and accuracy by skill', async ({ page }) => {
  const now = Date.now();
  const day = 864e5;
  const grades = [];
  for (let i = 0; i < 12; i++) grades.push({ id: 'x', vi: 0, group: i < 6 ? 'river' : 'preflop', bb: i < 6 ? 100 : 20, facing: i % 2 === 0, did: 'call', best: ['call'], ok: [], correct: i % 3 !== 0, ts: now - (i % 4) * 7 * day });
  await openTrainer(page, {}, { 'poker-trainer-spot-grades': grades });
  const card = page.getByTestId('progress-card');
  await expect(card).toBeVisible();
  await expect(card.getByTestId('progress-week')).toHaveCount(8);
  // This week is the last bar and has spots.
  const last = card.getByTestId('progress-week').last();
  await expect(last).not.toHaveAttribute('data-played', '0');
  await card.getByTestId('progress-skills-toggle').click();
  await expect(card.getByTestId('progress-skills')).toBeVisible();
  await expect(card.locator('[data-testid="progress-skill"][data-id="river"]')).toContainText('of 6');
  await expect(card.locator('[data-testid="progress-skill"][data-id="preflop"]')).toContainText('of 6');
});

test('SH-03 · badges: earned ones lit with New, the rest say how', async ({ page }) => {
  const today = new Date();
  const key = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
  await page.addInitScript((k) => {
    if (!sessionStorage.getItem('sh3')) {
      sessionStorage.setItem('sh3', '1');
      localStorage.setItem('poker-trainer-practice-days', JSON.stringify({ [k]: 3 }));
      localStorage.setItem('poker-trainer-sng-results', JSON.stringify([{ ts: Date.now(), levelId: 'beginner', players: 6, place: 1, entry: 100, prize: 390 }]));
    }
  }, key);
  await page.goto('/', { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: 'Profile' }).filter({ visible: true }).first().click();
  const badges = page.getByTestId('badges').filter({ visible: true }).first();
  await expect(badges).toBeVisible();
  await expect(badges.locator('[data-id="first-spot"]')).toHaveAttribute('data-earned', 'true');
  await expect(badges.locator('[data-id="sng-win"]')).toHaveAttribute('data-earned', 'true');
  await expect(badges.locator('[data-id="spots-100"]')).toHaveAttribute('data-earned', 'false');
  await expect(badges.locator('[data-id="spots-100"]')).toContainText('Get 100 Trainer spots graded');
  await expect(badges.getByTestId('badge-new')).toHaveCount(2);
  await expect(badges.getByTestId('badges-count')).toHaveText('2 of 7');
});

test('SH-04 · copy a Trainer spot as text from its review', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']).catch(() => {});
  await openTrainer(page, { trainerSituation: 'rv-thin-value#0' });
  await page.getByTestId('deal-situation').click();
  await main(page).locator('button', { hasText: 'Check' }).click();
  await expect(page.getByTestId('spot-review')).toBeVisible({ timeout: 20_000 });
  const copy = page.getByTestId('scorecard-copy');
  await copy.click();
  // The clipboard where the browser allows it, else the text to copy by hand.
  const box = page.getByTestId('scorecard-copy-text');
  await expect.poll(async () => (await copy.textContent()) === 'Copied' || (await box.count()) > 0).toBe(true);
  const copied = await copy.textContent();
  const text = copied === 'Copied'
    ? await page.evaluate(() => navigator.clipboard.readText())
    : await box.inputValue();
  expect(text).toMatch(/^Trainer spot: /);
  expect(text).toMatch(/River: you chose Check\. Better: (Bet|Raise)/);
  expect(text).toMatch(/Shared from Poker Trainer$/);
});

test('SH-05 · into an unbet pot: ⅓, ½, ⅔, ¾ and pot sizes', async ({ page }) => {
  await openTrainer(page, { trainerSituation: 'rv-thin-value#0' });
  await page.getByTestId('deal-situation').click();
  await main(page).locator('button', { hasText: /^Bet/ }).click();
  const popup = page.locator('div.raise-popup');
  await expect(popup).toBeVisible();
  const labels = await popup.locator('[data-testid^="raise-preset-"] span:first-child').allTextContents();
  expect(labels.slice(0, 2)).toEqual(['⅓ Pot', '½ Pot']);
  expect(labels).toContain('¾ Pot');
  expect(labels[labels.length - 1]).toBe('All In');
  await expect(popup.locator('.grid').first()).toHaveClass(/grid-cols-3/);
});

test('SH-06 · Call any is in the pre-action strip at the Bots table', async ({ page }) => {
  await page.addInitScript(() => { window.__POKER_TEST_OVERRIDES__ = { botActionDelay: 600 }; });
  await page.goto('/', { waitUntil: 'networkidle' });
  await page.locator('button', { hasText: 'Bots' }).click();
  await page.locator('button').filter({ hasText: /^2$/ }).click();
  await page.locator('button', { hasText: 'Start Playing' }).click();
  const strip = page.locator('[data-testid="pre-action-buttons"]');
  const fold = main(page).locator('button', { hasText: 'Fold' });
  const end = Date.now() + 30_000;
  while (Date.now() < end && !(await strip.isVisible())) {
    if (await fold.isEnabled().catch(() => false)) await fold.click().catch(() => {});
    await page.waitForTimeout(50);
  }
  await expect(strip).toBeVisible();
  const btn = strip.locator('button', { hasText: 'Call any' });
  await expect(btn).toBeVisible();
  await btn.click();
  await expect(btn).toHaveAttribute('aria-pressed', 'true');
  expect(await page.evaluate(() => window.__POKER_STATE__?.preAction)).toBe('callAny');
});
