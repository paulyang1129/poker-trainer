/**
 * Chip frames — plays many hands at real animation speed and checks every
 * animation frame that no chip pile is on the table when it shouldn't be, and
 * that no pile is drawn twice.
 *
 * Covers the hand ends that used to leave chips behind:
 *   - a fold before showdown (the bets sat on the felt, then vanished),
 *   - everyone folding to the player preflop (the blinds vanished),
 *   - showdowns, all-ins and side pots (the street bets came back on the felt
 *     while the pot flew to the winner, so the chips showed twice),
 * in Bot Practice (5 bots on a phone, 3 bots on a desktop, all-fold hands) and the
 * Trainer (the Friends table: friends-chip-frames.spec.js).
 *
 * Rules checked each frame (a rule counts once it holds 3 frames in a row, as the
 * state the page publishes can trail the screen by a frame):
 *   1. once the hand is decided, no bet pile or bet-fly is on the felt;
 *   2. the result screen has no chips on the table at all;
 *   3. the pot pile and the pot's flight to the winner never show together;
 *   4. a seat's bet pile and its sweep into the pot never show together;
 *   5. no flight outlives its animation;
 *   6. every sweep that flew its course ends on the pot;
 *   7. the pot's flight takes off from the pot pile (no jump at take-off).
 */
import { test, expect } from '@playwright/test';
import { installSampler, rand, findings, describe } from './lib/chip-frames.js';

async function playBots(page, { bots, hands, foldRate, allInRate = 0, overrides = {}, viewport }) {
  if (viewport) await page.setViewportSize(viewport);
  await page.addInitScript((o) => {
    localStorage.setItem('poker-trainer-botpractice-chips', JSON.stringify({ player: 5_000_000 }));
    localStorage.setItem('poker-trainer-tab', 'bots');
    window.__POKER_TEST_OVERRIDES__ = { botActionDelay: 200, ...o };
  }, overrides);
  await page.addInitScript(installSampler);
  await page.goto('/', { waitUntil: 'networkidle' });
  await page.locator('button', { hasText: 'Bots' }).click();
  const start = async () => {
    await page.locator('button').filter({ hasText: new RegExp(`^${bots}$`) }).click();
    await page.locator('button', { hasText: 'Start Playing' }).click();
  };
  await start();

  let played = 0, lastPhase = '';
  const kinds = new Set();
  const deadline = Date.now() + 150_000;
  while (played < hands && Date.now() < deadline) {
    const s = await page.evaluate(() => window.__POKER_STATE__);
    if (s?.phase === 'gameover') {
      await page.locator('button', { hasText: /Play Again/ }).first().click().catch(() => {});
      if (await page.locator('button', { hasText: 'Start Playing' }).isVisible().catch(() => false)) await start();
      continue;
    }
    if (s?.phase === 'setup') { await start().catch(() => {}); continue; }
    if (s?.phase === 'result' && lastPhase !== 'result') {
      played++;
      const active = s.bots.filter(b => !b.folded).length;
      kinds.add(s.revealed ? 'showdown' : active === 0 ? 'all folded to you' : 'fold');
    }
    lastPhase = s?.phase;
    const main = page.locator('[data-testid="main-action-buttons"]');
    const fold = main.locator('button', { hasText: 'Fold' });
    if (await fold.isEnabled({ timeout: 50 }).catch(() => false)) {
      const r = rand();
      try {
        if (r < foldRate) await fold.click({ timeout: 1500 });
        else if (r < foldRate + allInRate) {
          await main.locator('button', { hasText: /Raise|Bet/ }).last().click({ timeout: 1500 });
          const allIn = page.locator('.raise-popup button', { hasText: 'All In' }).first();
          if (await allIn.isVisible({ timeout: 800 }).catch(() => false)) await allIn.click({ timeout: 1500 });
          else await page.keyboard.press('Escape');
        } else await main.locator('button').filter({ hasText: /^(Call|Check)/ }).first().click({ timeout: 1500 });
      } catch {}
    }
    await page.waitForTimeout(80);
  }
  return { played, kinds: [...kinds] };
}

test.describe('chip frames', () => {
  test.describe.configure({ timeout: 200_000 });

  test('CF-01 · 5 bots on a phone: folds, all-ins and side pots leave no stray or doubled chips', async ({ page }) => {
    // Two short-stacked bots make all-ins and side pots common.
    const { played, kinds } = await playBots(page, {
      bots: 5, hands: 12, foldRate: 0.35, allInRate: 0.12,
      overrides: { botChips: { 0: 2500, 1: 7000 } },
      viewport: { width: 390, height: 844 },
    });
    const finds = await findings(page);
    console.log(`CF-01: ${played} hands (${kinds.join(', ')})`);
    expect(played, 'CF-01 played enough hands').toBeGreaterThanOrEqual(8);
    expect(finds, describe(finds)).toEqual([]);
  });

  test('CF-02 · 3 bots on a desktop: showdowns and folds leave no stray or doubled chips', async ({ page }) => {
    const { played, kinds } = await playBots(page, {
      bots: 3, hands: 12, foldRate: 0.3, allInRate: 0.05,
      viewport: { width: 1280, height: 900 },
    });
    const finds = await findings(page);
    console.log(`CF-02: ${played} hands (${kinds.join(', ')})`);
    expect(played, 'CF-02 played enough hands').toBeGreaterThanOrEqual(8);
    expect(finds, describe(finds)).toEqual([]);
  });

  test('CF-03 · everyone folds to you, and you fold heads-up: the bets reach the pot and the pot reaches the winner', async ({ page }) => {
    const { played, kinds } = await playBots(page, {
      bots: 1, hands: 8, foldRate: 0.5,
      overrides: { botFold: true },
      viewport: { width: 390, height: 844 },
    });
    const finds = await findings(page);
    console.log(`CF-03: ${played} hands (${kinds.join(', ')})`);
    expect(played, 'CF-03 played enough hands').toBeGreaterThanOrEqual(6);
    expect(finds, describe(finds)).toEqual([]);
  });

  test('CF-04 · Trainer: folds and showdowns leave no stray or doubled chips', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.addInitScript(() => localStorage.setItem('poker-trainer-tab', 'trainer'));
    await page.addInitScript(installSampler);
    await page.goto('/', { waitUntil: 'networkidle' });
    await page.locator('button', { hasText: 'Trainer' }).click();
    let played = 0;
    const deadline = Date.now() + 140_000;
    while (played < 10 && Date.now() < deadline) {
      const deal = page.locator('button', { hasText: /Deal Hand|Deal Again|Next Situation/ }).first();
      if (await deal.isVisible().catch(() => false)) { await deal.click().catch(() => {}); played++; await page.waitForTimeout(150); continue; }
      const rebuy = page.locator('button', { hasText: /Rebuy/ }).first();
      if (await rebuy.isVisible().catch(() => false)) { await rebuy.click().catch(() => {}); continue; }
      const main = page.locator('[data-testid="main-action-buttons"]');
      const fold = main.locator('button', { hasText: 'Fold' });
      if (await fold.isEnabled({ timeout: 50 }).catch(() => false)) {
        try {
          if (rand() < 0.3) await fold.click({ timeout: 1500 });
          else await main.locator('button').filter({ hasText: /^(Call|Check)/ }).first().click({ timeout: 1500 });
        } catch {}
      }
      await page.waitForTimeout(80);
    }
    const finds = await findings(page);
    expect(played, 'CF-04 played enough hands').toBeGreaterThanOrEqual(6);
    expect(finds, describe(finds)).toEqual([]);
  });

  // Since Deal Hand deals practice situations (CF-04), regular hands come from
  // "Play a regular hand instead" and then "Deal Again".
  test('CF-04b · Trainer regular hands: folds and showdowns leave no stray or doubled chips', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.addInitScript(() => localStorage.setItem('poker-trainer-tab', 'trainer'));
    await page.addInitScript(installSampler);
    await page.goto('/', { waitUntil: 'networkidle' });
    await page.locator('button', { hasText: 'Trainer' }).click();
    let played = 0;
    const deadline = Date.now() + 140_000;
    while (played < 10 && Date.now() < deadline) {
      const regular = page.locator('[data-testid="deal-regular"]');
      if (await regular.isVisible().catch(() => false)) { await regular.click().catch(() => {}); played++; await page.waitForTimeout(150); continue; }
      const again = page.locator('button', { hasText: /Deal Again/ }).first();
      if (await again.isVisible().catch(() => false)) { await again.click().catch(() => {}); played++; await page.waitForTimeout(150); continue; }
      const rebuy = page.locator('button', { hasText: /Rebuy/ }).first();
      if (await rebuy.isVisible().catch(() => false)) { await rebuy.click().catch(() => {}); continue; }
      const main = page.locator('[data-testid="main-action-buttons"]');
      const fold = main.locator('button', { hasText: 'Fold' });
      if (await fold.isEnabled({ timeout: 50 }).catch(() => false)) {
        try {
          if (rand() < 0.3) await fold.click({ timeout: 1500 });
          else await main.locator('button').filter({ hasText: /^(Call|Check)/ }).first().click({ timeout: 1500 });
        } catch {}
      }
      await page.waitForTimeout(80);
    }
    const finds = await findings(page);
    expect(played, 'CF-04b played enough hands').toBeGreaterThanOrEqual(6);
    expect(finds, describe(finds)).toEqual([]);
  });
});
