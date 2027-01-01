/**
 * second-gaps.spec.js — the second gap review's features on screens other
 * than Friends tables (their rules: tests/unit/second-gaps.test.mjs).
 *
 * SG-01 flop texture filter and "Save these filters as a drill": the drill
 *       shows first in Quick spots, deals, and can be removed
 * SG-02 results graph on the profile, with the all-in EV line
 * SG-03 weekly challenges on the Trainer lobby; Practise sets the filters
 * SG-04 reminders: off until turned on in Settings, then one notice for due spots
 * SG-05 Settings: mixed strategies and the run it twice choice are saved
 * SG-06 a script error sends a short report with nothing personal in it
 */
import { test, expect } from '@playwright/test';

async function open(page, overrides = {}, seed = null) {
  await page.addInitScript(([o, sd]) => {
    if (sd && !sessionStorage.getItem('sg-seeded')) {
      sessionStorage.setItem('sg-seeded', '1');
      for (const [k, v] of Object.entries(sd)) localStorage.setItem(k, typeof v === 'string' ? v : JSON.stringify(v));
    }
    window.__POKER_TEST_OVERRIDES__ = o;
  }, [overrides, seed]);
  await page.goto('/', { waitUntil: 'networkidle' });
}
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

test('SG-01 · flop texture and a saved drill', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await open(page);
  await page.getByTestId('situation-group-flop').click();
  await page.getByTestId('situation-texture-paired').click();
  await expect(page.getByTestId('situation-texture-paired')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('region', { name: 'Your next spot' })).toContainText('paired flops');
  // Preflop has no flop: the row goes away.
  await page.getByTestId('situation-group-preflop').click();
  await expect(page.getByTestId('situation-texture-paired')).toHaveCount(0);
  await page.getByTestId('situation-group-flop').click();

  await page.getByTestId('drill-save-open').click();
  await page.getByTestId('drill-name').fill('Paired flops');
  await page.getByTestId('drill-save').click();
  await expect(page.getByTestId('drill-saved')).toContainText('Paired flops');
  const drill = page.getByTestId('custom-drill').filter({ hasText: 'Paired flops' });
  await expect(drill).toBeVisible();
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('poker-trainer-custom-drills')));
  expect(saved[0]).toMatchObject({ name: 'Paired flops', group: 'flop', texture: 'paired' });

  // Deal from it: the hand is dealt on a paired flop.
  await page.getByTestId('situation-group-river').click();
  await drill.getByTestId('custom-drill-deal').click();
  await expect(page.locator('[data-testid="main-action-buttons"]')).toBeVisible();
  const board = await page.evaluate(() => window.__POKER_STATE__?.communityCards || window.__POKER_STATE__?.board || null);
  if (Array.isArray(board) && board.length >= 3) {
    const ranks = board.slice(0, 3).map(c => c.rank);
    expect(new Set(ranks).size).toBeLessThan(3);
  }
  expect(await page.evaluate(() => localStorage.getItem('poker-trainer-situation-texture'))).toContain('paired');
});

test('SG-01b · a saved drill can be removed', async ({ page }) => {
  await open(page, {}, { 'poker-trainer-custom-drills': [{ id: 'dabc1', name: 'My river calls', group: 'river', stack: 'any', players: 'any', kind: 'bet', pos: 'any', texture: 'any', at: 1 }] });
  const drill = page.getByTestId('custom-drill').filter({ hasText: 'My river calls' });
  await expect(drill).toBeVisible();
  await drill.getByTestId('custom-drill-remove').click();
  await expect(page.getByTestId('custom-drill')).toHaveCount(0);
});

test('SG-02 · results graph on the profile', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 800 });
  const pts = [{ t: 1, m: 'bots', bb: 12 }, { t: 2, m: 'bots', bb: -100, ev: 64 }, { t: 3, m: 'friends', bb: 5 }];
  const stats = { modes: { bots: { hands: 2, handsWon: 1, netBB: -88 }, friends: { hands: 1, handsWon: 1, netBB: 5 } } };
  await open(page, {}, { 'poker-trainer-results': pts, 'poker-trainer-player-stats': stats });
  await page.getByRole('button', { name: 'Profile' }).click();
  const g = page.getByTestId('results-graph');
  await expect(g).toBeVisible();
  await expect(g).toContainText('Results over 3 hands');
  await expect(page.getByTestId('results-graph-readout')).toContainText('won −83 BB');
  await expect(page.getByTestId('results-graph-readout')).toContainText('all-in EV +81 BB');
  await expect(page.getByTestId('results-graph-ev')).toHaveAttribute('stroke-dasharray', /\d/);
  await page.getByTestId('profile-stats-mode-friends').click();
  await expect(page.getByTestId('results-graph-empty')).toBeVisible();
});

test('SG-03 · weekly challenges and Practise', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await open(page);
  const list = page.getByTestId('weekly-challenge');
  await expect(list).toHaveCount(3);
  await expect(page.getByTestId('weekly-challenges')).toContainText('new ones every Monday');
  await list.first().getByTestId('weekly-challenge-practise').click();
  await expect(page.locator('[data-testid="main-action-buttons"]')).toBeVisible();
});

test('SG-04 · reminders: off until turned on, then one notice for due spots', async ({ page }) => {
  const queue = [{ key: 'spot:rv-thin-value#0', kind: 'spot', id: 'rv-thin-value', vi: 0, box: 0, due: today(), lastTs: 1, misses: 1 }];
  await open(page, { reminders: true }, { 'poker-trainer-review-queue': queue });
  await page.waitForTimeout(600);
  expect(await page.evaluate(() => (window.__reminders || []).length)).toBe(0);
  await page.getByTestId('open-help').click();
  await page.getByTestId('help-settings').click();
  const toggle = page.getByTestId('setting-reminders');
  await expect(toggle).toHaveAttribute('aria-checked', 'false');
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-checked', 'true');
  await expect.poll(() => page.evaluate(() => (window.__reminders || []).map(r => r.title))).toEqual(['1 spot is due']);
  // Once a day: a reload doesn't show it again.
  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForTimeout(800);
  expect(await page.evaluate(() => (window.__reminders || []).length)).toBe(0);
});

test('SG-05 · mixed strategies and the run it twice choice are saved', async ({ page }) => {
  await open(page);
  await page.getByTestId('open-help').click();
  await page.getByTestId('help-settings').click();
  await page.getByTestId('setting-mixed').click();
  await page.getByTestId('setting-run-twice').locator('[data-value="once"]').click();
  const s = await page.evaluate(() => JSON.parse(localStorage.getItem('poker-trainer-settings')));
  expect(s.mixed).toBe(true);
  expect(s.runItTwice).toBe('once');
});

test('SG-06 · a script error sends a short report', async ({ page }) => {
  await open(page, { errorReports: true });
  await page.evaluate(() => { setTimeout(() => { throw new Error('Test boom for someone@example.com 123456789'); }, 0); });
  await expect.poll(() => page.evaluate(() => (window.__clientErrors || []).length)).toBe(1);
  const r = await page.evaluate(() => window.__clientErrors[0]);
  expect(r.kind).toBe('error');
  expect(r.message).toContain('Test boom');
  expect(r.message).not.toContain('@');
  expect(r.message).not.toContain('123456789');
  expect(r.screen).toBe('trainer');
  expect(r.visitor).toMatch(/^v[0-9a-f]{24}$/);
  // The same error again isn't sent twice.
  await page.evaluate(() => { setTimeout(() => { throw new Error('Test boom for someone@example.com 123456789'); }, 0); });
  await page.waitForTimeout(300);
  expect(await page.evaluate(() => window.__clientErrors.length)).toBe(1);
});
