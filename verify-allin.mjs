/**
 * verify-allin.mjs — DealMeIn all-in shortfall E2E verification
 *
 * Injects player=$2M / opp=$500k, plays an all-in raise, and asserts
 * that chip totals are conserved across the hand.
 *
 * Run: node verify-allin.mjs
 */
import { chromium } from 'playwright';

const URL  = 'http://localhost:5174';
const fmt  = n => '$' + Number(Math.round(n)).toLocaleString('en-US');
const G    = s => `\x1b[32m${s}\x1b[0m`;
const R    = s => `\x1b[31m${s}\x1b[0m`;
const Y    = s => `\x1b[33m${s}\x1b[0m`;
const B    = s => `\x1b[1m${s}\x1b[0m`;
const D    = s => `\x1b[2m${s}\x1b[0m`;

let passed = 0, failed = 0;
function check(label, actual, expected) {
  if (actual === expected) { console.log(G(`  ✓ ${label}: ${fmt(actual)}`)); passed++; }
  else { console.log(R(`  ✗ ${label}: got ${fmt(actual)}, expected ${fmt(expected)}`)); failed++; }
}

/** Inject playerChips=2M, oppChips=500k, style=callingStation via React fiber */
async function injectChips(page) {
  return page.evaluate(() => {
    const dealBtn = Array.from(document.querySelectorAll('button')).find(b => b.textContent.includes('Deal Hand'));
    if (!dealBtn) return false;
    const fkey = Object.keys(dealBtn).find(k => k.startsWith('__reactFiber'));
    if (!fkey) return false;
    let f = dealBtn[fkey];
    while (f) {
      if (f.type && f.type.name === 'DealMeIn') {
        const hooks = []; let h = f.memoizedState;
        while (h) { hooks.push(h); h = h.next; }
        hooks[5].queue.dispatch('callingStation');
        hooks[8].queue.dispatch(2_000_000);
        hooks[9].queue.dispatch(500_000);
        return true;
      }
      f = f.return;
    }
    return false;
  });
}

/** Read playerChips + oppChips from DealMeIn React state */
async function readReactChips(page) {
  return page.evaluate(() => {
    for (const btn of document.querySelectorAll('button')) {
      const fkey = Object.keys(btn).find(k => k.startsWith('__reactFiber'));
      if (!fkey) continue;
      let f = btn[fkey];
      while (f) {
        if (f.type && f.type.name === 'DealMeIn') {
          const hooks = []; let h = f.memoizedState;
          while (h) { hooks.push(h); h = h.next; }
          return { player: hooks[8]?.memoizedState ?? -1, opp: hooks[9]?.memoizedState ?? -1 };
        }
        f = f.return;
      }
    }
    return null;
  });
}

async function navigateBack(page) {
  const dealAgain = page.locator('button').filter({ hasText: /DEAL AGAIN/i });
  await dealAgain.click().catch(() => {});
  await page.waitForTimeout(500);
  const rebuy = page.locator('button').filter({ hasText: /Rebuy/i });
  if (await rebuy.isVisible({ timeout: 2000 }).catch(() => false)) {
    await rebuy.click().catch(() => {});
    await page.waitForTimeout(500);
  }
  await page.waitForSelector('button:has-text("Deal Hand")', { timeout: 12_000 });
  await page.waitForTimeout(300);
}

async function main() {
  console.log(`\n${B('═'.repeat(60))}`);
  console.log(B('  VERIFY-ALLIN — DealMeIn shortfall E2E'));
  console.log(B(`  ${URL}`));
  console.log(`${B('═'.repeat(60))}\n`);

  const browser = await chromium.launch({ headless: true });
  const page    = await browser.newPage();
  page.setDefaultTimeout(20_000);

  await page.goto(URL, { waitUntil: 'networkidle' });
  await page.waitForTimeout(600);
  await page.locator('button', { hasText: 'Trainer' }).click().catch(() => {});
  await page.waitForTimeout(300);
  await page.waitForSelector('button:has-text("Deal Hand")', { timeout: 10_000 });
  await injectChips(page);
  await page.waitForTimeout(300);

  for (let attempt = 1; attempt <= 8; attempt++) {
    console.log(`${D(`── attempt ${attempt} ──`)}`);
    await page.waitForSelector('button:has-text("Deal Hand")', { timeout: 12_000 });
    await injectChips(page);
    await page.waitForTimeout(300);

    const before = await readReactChips(page);
    console.log(D(`  Before: player=${fmt(before.player)}  opp=${fmt(before.opp)}  total=${fmt(before.player + before.opp)}`));

    await page.locator('button:has-text("Deal Hand")').click();
    await page.waitForTimeout(800);
    await page.waitForSelector('button:has-text("Fold")', { timeout: 12_000 });
    await page.waitForTimeout(300);

    const raiseBtn = page.locator('button').filter({ hasText: /Raise|Bet/ }).last();
    if (!await raiseBtn.isVisible()) {
      await page.locator('button:has-text("Fold")').click().catch(() => {});
      await page.locator('button').filter({ hasText: /DEAL AGAIN/i }).waitFor({ state: 'visible', timeout: 10_000 }).catch(() => {});
      await navigateBack(page);
      continue;
    }
    await raiseBtn.click();
    await page.waitForTimeout(400);

    const allInBtn = page.locator('button:has-text("All In")');
    if (await allInBtn.count() === 0) {
      await page.keyboard.press('Escape');
      await page.locator('button:has-text("Fold")').click().catch(() => {});
      await page.locator('button').filter({ hasText: /DEAL AGAIN/i }).waitFor({ state: 'visible', timeout: 10_000 }).catch(() => {});
      await navigateBack(page);
      continue;
    }
    await allInBtn.first().click();
    console.log(D('  All-in raised — waiting for resolution…'));

    const dealAgain = page.locator('button').filter({ hasText: /DEAL AGAIN/i });
    const rebuy     = page.locator('button').filter({ hasText: /Rebuy/i });
    try {
      await Promise.race([
        dealAgain.waitFor({ state: 'visible', timeout: 25_000 }),
        rebuy.waitFor({ state: 'visible', timeout: 25_000 }),
      ]);
    } catch {
      console.log(R('  Timed out waiting for hand result'));
      break;
    }
    await page.waitForTimeout(1500);

    // Read chip state from React fiber BEFORE navigating away
    const after = await readReactChips(page);
    console.log(D(`  After (React state): player=${fmt(after.player)}  opp=${fmt(after.opp)}`));

    // Detect shortfall hand: player had more chips than opp
    const isShortfall = before.player > before.opp + 10_000;
    if (!isShortfall) {
      console.log(Y('  Not a shortfall hand — skipping'));
      await navigateBack(page);
      continue;
    }

    const totalBefore = before.player + before.opp;
    const totalAfter  = after.player  + after.opp;
    const maxLoss     = before.opp;
    const playerLost  = before.player - after.player;

    console.log(Y(`  ★ SHORTFALL HAND: player ${fmt(before.player)} vs opp ${fmt(before.opp)}`));
    console.log(`  Max possible loss: ${fmt(maxLoss)}  Player delta: ${playerLost >= 0 ? '-' : '+'}${fmt(Math.abs(playerLost))}`);

    check('Chip conservation (player+opp total)', totalAfter, totalBefore);

    if (playerLost > maxLoss + 1) {
      console.log(R(`  ✗ Shortfall bug: player lost ${fmt(playerLost)}, max was ${fmt(maxLoss)}`));
      failed++;
    } else if (playerLost > 0) {
      console.log(G(`  ✓ Loss within bound: ${fmt(playerLost)} ≤ ${fmt(maxLoss)}`));
      passed++;
    } else {
      console.log(G(`  ✓ Player won or drew: delta=${fmt(-playerLost)}`));
      passed++;
    }
    console.log('');

    await navigateBack(page);
    break;
  }

  await browser.close();

  console.log(`\n${B('═'.repeat(60))}`);
  console.log(B('  RESULT'));
  console.log(`${B('═'.repeat(60))}`);
  if (failed === 0) console.log(G(`  ✓ All ${passed} assertions passed`));
  else              console.log(R(`  ✗ ${failed} failed, ${passed} passed`));
  console.log('');
  process.exit(failed > 0 ? 1 : 0);
}

main().catch(err => { console.error(R('Error:'), err.message); process.exit(1); });
