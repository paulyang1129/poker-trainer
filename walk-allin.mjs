/**
 * walk-allin.mjs — step-by-step all-in hand walk for DealMeIn
 *
 * Injects player=$2M / opp=$500k, plays an all-in raise, and prints
 * detailed chip state at every stage: preflop, flop, turn, river, showdown.
 *
 * Run: node walk-allin.mjs
 */
import { chromium } from 'playwright';

const URL = 'http://localhost:5174';
const fmt = n => '$' + Number(Math.round(n)).toLocaleString('en-US');
const G   = s => `\x1b[32m${s}\x1b[0m`;
const R   = s => `\x1b[31m${s}\x1b[0m`;
const Y   = s => `\x1b[33m${s}\x1b[0m`;
const B   = s => `\x1b[1m${s}\x1b[0m`;
const D   = s => `\x1b[2m${s}\x1b[0m`;

function parseChips(str) {
  return parseInt((str || '0').replace(/[$,]/g, ''), 10) || 0;
}

async function readIdleChips(page) {
  return page.evaluate(() => {
    function parse(s) { return parseInt((s || '').replace(/[$,]/g, ''), 10) || 0; }
    let player = 0, opp = 0;
    for (const p of document.querySelectorAll('p')) {
      const txt = p.textContent.trim().toLowerCase();
      const container = p.closest('div');
      if (!container) continue;
      const bigSpan = () => {
        let best = 0;
        for (const s of container.querySelectorAll('span')) {
          const v = parse(s.textContent);
          if (v > best) best = v;
        }
        return best;
      };
      if (txt === 'your chips') player = bigSpan();
      if (txt === 'opponent')   opp    = bigSpan();
    }
    return { player, opp };
  });
}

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

async function readChipSpans(page) {
  return page.evaluate(() => {
    function parse(s) { return parseInt((s || '').replace(/[$,]/g, ''), 10) || 0; }
    return Array.from(document.querySelectorAll('span'))
      .filter(s => /^\$[\d,]+$/.test(s.textContent.trim()))
      .map(s => ({ val: parse(s.textContent), text: s.textContent.trim() }))
      .filter(x => x.val > 0)
      .sort((a, b) => b.val - a.val);
  });
}

async function main() {
  console.log(`\n${B('═'.repeat(60))}`);
  console.log(B('  WALK-ALLIN — Step-by-step all-in hand walk'));
  console.log(B(`  Player=$2M  Opp=$500k  → shortfall scenario`));
  console.log(`${B('═'.repeat(60))}\n`);

  const browser = await chromium.launch({ headless: true });
  const page    = await browser.newPage();
  page.setDefaultTimeout(20_000);

  const stateLogs = [];
  page.on('console', msg => stateLogs.push({ t: Date.now(), txt: msg.text() }));

  await page.goto(URL, { waitUntil: 'networkidle' });
  await page.waitForTimeout(600);
  await page.locator('button', { hasText: 'Trainer' }).click().catch(() => {});
  await page.waitForTimeout(300);
  await page.waitForSelector('button:has-text("Deal Hand")', { timeout: 10_000 });
  await injectChips(page);
  await page.waitForTimeout(300);

  for (let attempt = 1; attempt <= 8; attempt++) {
    stateLogs.length = 0;
    await page.waitForSelector('button:has-text("Deal Hand")', { timeout: 12_000 });
    await injectChips(page);
    await page.waitForTimeout(300);

    console.log(`${B(`── Attempt ${attempt} ──`)}`);

    await page.locator('button:has-text("Deal Hand")').click();
    await page.waitForTimeout(800);
    await page.waitForSelector('button:has-text("Fold")', { timeout: 12_000 });
    await page.waitForTimeout(300);

    console.log(D('  Preflop dealt'));
    let spans = await readChipSpans(page);
    console.log(D(`  Chip spans: ${spans.map(x => x.text).join('  ')}`));

    const raiseBtn = page.locator('button').filter({ hasText: /Raise|Bet/ }).last();
    if (!await raiseBtn.isVisible()) {
      await page.locator('button:has-text("Fold")').click().catch(() => {});
      await page.locator('button').filter({ hasText: /DEAL AGAIN/i }).waitFor({ state: 'visible', timeout: 10_000 }).catch(() => {});
      await page.locator('button').filter({ hasText: /DEAL AGAIN/i }).click().catch(() => {});
      await page.waitForTimeout(500);
      continue;
    }
    await raiseBtn.click();
    await page.waitForTimeout(400);

    const allInBtn = page.locator('button:has-text("All In")');
    if (await allInBtn.count() === 0) {
      await page.keyboard.press('Escape');
      await page.locator('button:has-text("Fold")').click().catch(() => {});
      await page.locator('button').filter({ hasText: /DEAL AGAIN/i }).waitFor({ state: 'visible', timeout: 10_000 }).catch(() => {});
      await page.locator('button').filter({ hasText: /DEAL AGAIN/i }).click().catch(() => {});
      await page.waitForTimeout(500);
      continue;
    }
    await allInBtn.first().click();
    console.log(D('  → Raised all-in'));

    const tRaise = Date.now();
    await page.waitForTimeout(500);
    spans = await readChipSpans(page);
    console.log(D(`  After raise chips: ${spans.map(x => x.text).join('  ')}`));

    const dealAgain = page.locator('button').filter({ hasText: /DEAL AGAIN/i });
    const rebuy     = page.locator('button').filter({ hasText: /Rebuy/i });
    try {
      await Promise.race([
        dealAgain.waitFor({ state: 'visible', timeout: 25_000 }),
        rebuy.waitFor({ state: 'visible', timeout: 25_000 }),
      ]);
    } catch {
      console.log(R('  Timed out'));
      break;
    }
    await page.waitForTimeout(1500);

    // Read chip state from React fiber BEFORE navigating away
    const finalState = await page.evaluate(() => {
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

    spans = await readChipSpans(page);
    console.log(`\n${B('  SHOWDOWN CHIP SPANS:')}`);
    for (const s of spans) console.log(`    ${s.text}`);

    const btns = await page.evaluate(() =>
      Array.from(document.querySelectorAll('button')).map(b => b.innerText.trim().replace(/\n/g,' ')).filter(Boolean)
    );
    console.log(D(`  Buttons: ${btns.join(' | ')}`));

    console.log(`\n${B('  FINAL REACT STATE:')}`);
    const afterPlayer = finalState?.player ?? -1;
    const afterOpp    = finalState?.opp    ?? -1;
    console.log(`    Player: ${fmt(afterPlayer)}`);
    console.log(`    Opp:    ${fmt(afterOpp)}`);
    console.log(`    Total:  ${fmt(afterPlayer + afterOpp)}`);

    // Expected total: 2,000,000 + 500,000 = 2,500,000
    const expectedTotal = 2_500_000;
    const actualTotal   = afterPlayer + afterOpp;
    if (actualTotal === expectedTotal) {
      console.log(G(`\n  ✓ Chips conserved: ${fmt(actualTotal)} = ${fmt(expectedTotal)}`));
    } else {
      console.log(R(`\n  ✗ Chip leak: ${fmt(actualTotal)} ≠ ${fmt(expectedTotal)} (missing ${fmt(expectedTotal - actualTotal)})`));
    }

    // Shortfall check: player had $2M vs opp $500k; max loss = $500k
    const PLAYER_START = 2_000_000;
    const maxLoss      = 500_000;
    const playerLost   = PLAYER_START - afterPlayer;
    console.log(`\n  Max player loss: ${fmt(maxLoss)}`);
    if (playerLost > maxLoss + 1) {
      console.log(R(`  ✗ Shortfall bug: lost ${fmt(playerLost)} > max ${fmt(maxLoss)}`));
    } else if (playerLost > 0) {
      console.log(G(`  ✓ Player lost ${fmt(playerLost)} ≤ max ${fmt(maxLoss)}`));
    } else {
      console.log(G(`  ✓ Player won/split: gained ${fmt(-playerLost)}`));
    }
    console.log('');

    await dealAgain.click().catch(() => {});
    await page.waitForTimeout(500);
    const rebuy2 = page.locator('button').filter({ hasText: /Rebuy/i });
    if (await rebuy2.isVisible({ timeout: 2000 }).catch(() => false)) {
      await rebuy2.click().catch(() => {});
      await page.waitForTimeout(500);
    }
    break;
  }

  await browser.close();
  console.log(`${B('═'.repeat(60))}\n`);
}

main().catch(err => { console.error(R('Error:'), err.message); process.exit(1); });
