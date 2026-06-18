/**
 * Position-aware preflop logic tests.
 * Functions are exposed via window.__POKER_GTO__ in DEV mode by BotPractice.
 *
 * PL-01: UTG range is tighter than MP < CO < BTN (strict ordering)
 * PL-02: A bot holding AA facing a raise produces a raise (3-bet) from every position
 * PL-03: SB defends fewer hands than BB facing the same raise
 */
import { test, expect } from '@playwright/test';

async function goToBots(page) {
  await page.locator('button', { hasText: 'Bots' }).click();
  await expect(page.locator('button', { hasText: 'Start Playing' })).toBeVisible({ timeout: 8_000 });
}

// Wait until __POKER_GTO__ is available (set on mount of BotPractice).
async function waitForGTO(page) {
  await page.waitForFunction(() => !!window.__POKER_GTO__, null, { timeout: 10_000 });
}

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.removeItem('poker-trainer-botpractice-chips');
    localStorage.setItem('poker-trainer-tab', 'bots');
  });
  await page.goto('/');
  await goToBots(page);
  await waitForGTO(page);
});

// ── PL-01: Range ordering UTG < MP < CO < BTN ────────────────────────────────

test('PL-01 · opening range strict ordering: UTG < MP < CO < BTN', async ({ page }) => {
  const counts = await page.evaluate(() => {
    const { isInPositionRange } = window.__POKER_GTO__;
    const ranks = ['2','3','4','5','6','7','8','9','T','J','Q','K','A'];
    const c = (rank, suit = 's') => ({ rank, suit });
    const positions = ['UTG', 'MP', 'CO', 'BTN'];
    const result = {};
    for (const pos of positions) {
      let count = 0;
      for (let i = 0; i < ranks.length; i++) {
        for (let j = i; j < ranks.length; j++) {
          if (i === j) {
            if (isInPositionRange(pos, c(ranks[j]), c(ranks[i], 'h'))) count++;
          } else {
            if (isInPositionRange(pos, c(ranks[j]), c(ranks[i])))       count++; // suited
            if (isInPositionRange(pos, c(ranks[j]), c(ranks[i], 'h')))  count++; // offsuit
          }
        }
      }
      result[pos] = count;
    }
    return result;
  });

  console.log('\nPL-01 · Opening range sizes (canonical hand types out of 169):');
  console.log(`  BTN: ${counts.BTN}`);
  console.log(`  CO:  ${counts.CO}`);
  console.log(`  MP:  ${counts.MP}`);
  console.log(`  UTG: ${counts.UTG}`);

  expect(counts.UTG, 'UTG < MP').toBeLessThan(counts.MP);
  expect(counts.MP,  'MP < CO').toBeLessThan(counts.CO);
  expect(counts.CO,  'CO < BTN').toBeLessThan(counts.BTN);
  // UTG must be at least 30% tighter than BTN
  expect(counts.UTG, 'UTG at least 30% tighter than BTN').toBeLessThan(counts.BTN * 0.70);

  console.log(`  Strict ordering UTG < MP < CO < BTN: PASS ✓`);
});

// ── PL-02: AA always 3-bets from every position ──────────────────────────────

test('PL-02 · AA facing a raise always produces raise (3-bet) from every position', async ({ page }) => {
  const results = await page.evaluate(() => {
    const { getOppRaiseResponse, BOT_STYLES } = window.__POKER_GTO__;
    const gto = BOT_STYLES.gto;
    const AA  = [{ rank: 'A', suit: 's' }, { rank: 'A', suit: 'h' }];
    const positions = ['UTG', 'MP', 'CO', 'BTN', 'SB', 'BB'];
    const out = {};
    for (const pos of positions) {
      const actions = new Set();
      for (let i = 0; i < 20; i++) {
        const r = getOppRaiseResponse('preflop', AA, [], 3000, 0, 2500, {}, gto, pos);
        actions.add(r.action);
      }
      // Grab one response to check sizing
      const sample = getOppRaiseResponse('preflop', AA, [], 3000, 0, 2500, {}, gto, pos);
      out[pos] = { actions: [...actions], amount: sample.amount };
    }
    return out;
  });

  console.log('\nPL-02 · AA vs 3BB raise — action/sizing by position:');
  for (const [pos, { actions, amount }] of Object.entries(results)) {
    console.log(`  ${pos.padEnd(5)}: ${actions.join(', ')} (amount=${amount})`);
  }

  for (const [pos, { actions }] of Object.entries(results)) {
    expect(actions, `${pos}: AA must always 3-bet`).toEqual(['raise']);
    expect(results[pos].amount, `${pos}: 3-bet must exceed open raise`).toBeGreaterThan(3000);
  }
  console.log('  All positions 3-bet AA: PASS ✓');
});

// ── PL-03: SB defends fewer hands than BB ────────────────────────────────────

test('PL-03 · SB defends fewer hands than BB facing the same raise', async ({ page }) => {
  const { bbContinue, sbContinue, total } = await page.evaluate(() => {
    const { getOppRaiseResponse, BOT_STYLES } = window.__POKER_GTO__;
    const gto   = BOT_STYLES.gto;
    const ranks = ['2','3','4','5','6','7','8','9','T','J','Q','K','A'];
    const c = (rank, suit = 's') => ({ rank, suit });
    let bbContinue = 0, sbContinue = 0, total = 0;

    for (let i = 0; i < ranks.length; i++) {
      for (let j = i; j < ranks.length; j++) {
        const combos = i === j
          ? [[c(ranks[j]), c(ranks[i], 'h')]]
          : [[c(ranks[j]), c(ranks[i])], [c(ranks[j]), c(ranks[i], 'h')]];

        for (const [a, b] of combos) {
          total++;
          const bbR = getOppRaiseResponse('preflop', [a, b], [], 3000, 0,   2500, {}, gto, 'BB');
          const sbR = getOppRaiseResponse('preflop', [a, b], [], 3000, 500, 2500, {}, gto, 'SB');
          if (bbR.action !== 'fold') bbContinue++;
          if (sbR.action !== 'fold') sbContinue++;
        }
      }
    }
    return { bbContinue, sbContinue, total };
  });

  const bbPct = ((bbContinue / total) * 100).toFixed(1);
  const sbPct = ((sbContinue / total) * 100).toFixed(1);

  console.log('\nPL-03 · Defense frequency vs 3BB raise:');
  console.log(`  BB: ${bbContinue}/${total} (${bbPct}%)`);
  console.log(`  SB: ${sbContinue}/${total} (${sbPct}%)`);
  expect(sbContinue, 'SB must continue with fewer hands than BB').toBeLessThan(bbContinue);
  console.log('  SB < BB: PASS ✓');
});
