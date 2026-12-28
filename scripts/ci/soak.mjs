/**
 * soak.mjs — plays many hands with random actions and reports anything wrong.
 *
 * Usage: node scripts/ci/soak.mjs [outDir]   (dev server must be running on :5173)
 *
 * Bot Practice (uses the dev-only window.__POKER_STATE__):
 *   - chips are conserved: player stack + bot stacks + pot never changes within a
 *     game, checked whenever the player is to act and on every result screen
 *   - no negative stacks, toCall never negative
 *   - the game never stalls: something changes, or it's the player's turn, within 15s
 *   - short, uneven stacks so all-ins and side pots happen often
 * Trainer (DOM only): stacks + bets + pot stay at the starting total, and the game
 *   never stalls. The Trainer deals practice situations only; each has its own
 *   stacks, so its total is checked within the hand.
 * Review (the old Evaluator): opens and is clicked through.
 * Every console error and uncaught page error is collected.
 *
 * Prints a summary, a few screenshots as "@@IMG name part/total base64" lines,
 * and exits 1 if anything was found.
 */
import { chromium } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';

const OUT  = process.argv[2] || 'soak-shots';
const BASE = process.env.BASE_URL || 'http://localhost:5173';
fs.mkdirSync(OUT, { recursive: true });

const problems = [];
const consoleIssues = new Map(); // message -> count
const note = (p) => { if (!problems.includes(p)) { problems.push(p); console.log('  ✗ ' + p); } };

let seed = 12345;
const rand = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };

async function shot(page, name) {
  await page.screenshot({ path: path.join(OUT, name + '.png'), fullPage: true });
  const jpg = await page.screenshot({ type: 'jpeg', quality: 55, fullPage: true });
  const b64 = jpg.toString('base64');
  const CH = 6000, n = Math.ceil(b64.length / CH);
  for (let i = 0; i < n; i++) console.log(`@@IMG ${name}.jpg ${i + 1}/${n} ${b64.slice(i * CH, (i + 1) * CH)}`);
}

async function newPage(browser, vp, overrides, playerChips) {
  const ctx = await browser.newContext({ viewport: vp });
  const page = await ctx.newPage();
  page.on('console', m => {
    if (m.type() === 'error' || m.type() === 'warning') {
      const t = `${m.type()}: ${m.text()}`.slice(0, 300);
      consoleIssues.set(t, (consoleIssues.get(t) || 0) + 1);
    }
  });
  page.on('pageerror', e => {
    const t = `pageerror: ${e.message}`.slice(0, 300);
    consoleIssues.set(t, (consoleIssues.get(t) || 0) + 1);
  });
  await page.addInitScript(([o, pc]) => {
    window.__POKER_TEST_OVERRIDES__ = o;
    localStorage.setItem('poker-trainer-botpractice-chips', JSON.stringify({ player: pc }));
  }, [overrides, playerChips]);
  await page.goto(BASE, { waitUntil: 'networkidle' });
  return { ctx, page };
}

const gs = (page) => page.evaluate(() => window.__POKER_STATE__ ?? null);
const STREETS = ['preflop', 'flop', 'turn', 'river'];
const total = (s) => s.playerChips + s.bots.reduce((a, b) => a + b.chips, 0) + s.pot;
const snapLine = (s) => !s ? '(none)' : `${s.phase} pot=${s.pot} table=${s.tableBet} you=${s.playerChips}/${s.playerStreetBet} ` +
  s.bots.map(b => `${b.name}=${b.chips}/${b.streetBet}${b.folded ? 'F' : ''}`).join(' ') +
  ` result=${s.result ? JSON.stringify(s.result.message) : '-'}`;

async function playerAct(page, s, label) {
  const main = page.locator('[data-testid="main-action-buttons"]');
  const r = rand();
  const btn = (re) => main.locator('button', { hasText: re }).first();
  try {
    if (r < 0.14 && s.toCall > 0) return await btn(/^Fold/).click({ timeout: 1500 });
    if (r < 0.70 || s.isRaiseLocked) {
      return await btn(s.toCall > 0 ? /^Call/ : /^Check/).click({ timeout: 1500 });
    }
    await btn(/^(Raise|Bet)/).click({ timeout: 1500 });
    const pop = page.locator('.raise-popup');
    await pop.waitFor({ state: 'visible', timeout: 1500 });
    const presets = pop.locator('button').filter({ hasText: /^(½ Pot|Pot|2×|3×|All In)/ });
    const n = await presets.count();
    const pick = r > 0.9 ? n - 1 : Math.floor(rand() * n);
    await presets.nth(pick).click({ timeout: 1500 });
  } catch (e) {
    note(`${label}: could not act (${e.message.split('\n')[0]})`);
  }
}

async function soakBots({ label, vp, bots, stacks, buyIn, hands, fast = true, shotAt = [] }) {
  console.log(`\n== ${label}`);
  const overrides = fast
    ? { chips: stacks, botActionDelay: 15, nextHandDelay: 60, commitResultDelay: 0 }
    : { chips: stacks };
  const browser = await chromium.launch();
  const { ctx, page } = await newPage(browser, vp, overrides, buyIn);
  try {
    await page.locator('button', { hasText: 'Bots' }).click();
    await page.locator('button').filter({ hasText: new RegExp(`^${bots}$`) }).click();
    await page.locator('button', { hasText: 'Start Playing' }).click();
    await page.waitForFunction(() => window.__POKER_STATE__ && window.__POKER_STATE__.phase !== 'setup', null, { timeout: 15_000 });

    let games = 1;
    let expected = null, handsSeen = 0, lastSig = '', lastChange = Date.now(), lastPhase = '', prevStable = null;
    const shotsTaken = new Set();
    const deadline = Date.now() + (fast ? 240_000 : 300_000);
    while (handsSeen < hands && Date.now() < deadline) {
      const s = await gs(page);
      if (!s) { await page.waitForTimeout(50); continue; }
      if (['gameover', 'busted'].includes(s.phase)) {
        console.log(`  game over after ${handsSeen} hands — starting a new game`);
        games++;
        if (games > 12) break;
        if (s.phase === 'busted') await page.locator('[data-testid="buyback-leave"]').click({ timeout: 5000 });
        else await page.locator('button', { hasText: 'Play Again' }).click({ timeout: 5000 });
        // The shop has no free refill, so put the bank back to at least 1M directly
        // (same saved key and event as platform/storage.js saveBotChips).
        await page.evaluate(() => {
          const key = 'poker-trainer-botpractice-chips';
          const player = Math.max(JSON.parse(localStorage.getItem(key) || '{}').player ?? 0, 1_000_000);
          localStorage.setItem(key, JSON.stringify({ player }));
          window.dispatchEvent(new CustomEvent('poker-chips-changed', { detail: { player, source: 'soak' } }));
        });
        await page.locator('button').filter({ hasText: new RegExp(`^${bots}$`) }).click({ timeout: 5000 });
        await page.locator('button', { hasText: 'Start Playing' }).click({ timeout: 5000 });
        await page.waitForTimeout(300);
        expected = null; prevStable = null; lastChange = Date.now();
        continue;
      }
      if (s.phase === 'result' && lastPhase !== 'result') handsSeen++;
      lastPhase = s.phase;

      for (const b of s.bots) if (b.chips < 0) note(`${label}: ${b.name} has a negative stack (${b.chips})`);
      if (s.playerChips < 0) note(`${label}: player has a negative stack (${s.playerChips})`);
      if (s.toCall < 0) note(`${label}: toCall is negative (${s.toCall})`);

      const sig = JSON.stringify([s.phase, s.playerChips, s.pot, s.tableBet, s.botActing, s.bots.map(b => [b.chips, b.folded, b.streetBet])]);
      if (sig !== lastSig) { lastSig = sig; lastChange = Date.now(); }

      const fold = page.locator('[data-testid="main-action-buttons"]').locator('button', { hasText: 'Fold' });
      const myTurn = STREETS.includes(s.phase) && !s.botActing && !s.potWinAnim && !s.heroFolding && !s.handEnding &&
        await fold.isEnabled({ timeout: 50 }).catch(() => false);
      const stable = myTurn || (s.phase === 'result' && s.result);
      if (stable) {
        const t = total(s);
        if (expected === null) expected = t;
        else if (t !== expected) {
          note(`${label}: chips not conserved at ${s.phase} (hand ${handsSeen + 1}): ${t.toLocaleString()} vs ${expected.toLocaleString()}`);
          console.log('    before: ' + snapLine(prevStable));
          console.log('    now:    ' + snapLine(s));
          if (!shotsTaken.has('drift')) { shotsTaken.add('drift'); await shot(page, `${label}-drift`); }
          expected = t; // report each new drift once
        }
        prevStable = s;
      }
      if (myTurn) {
        for (const want of shotAt) {
          if (!shotsTaken.has(want) && s.phase === want) { shotsTaken.add(want); await shot(page, `${label}-${want}`); }
        }
        await playerAct(page, s, label);
        await page.waitForTimeout(fast ? 30 : 150);
        continue;
      }
      if (s.phase === 'result' && shotAt.includes('result') && !shotsTaken.has('result') && s.result && !s.result.message.startsWith('You folded')) {
        shotsTaken.add('result'); await shot(page, `${label}-result`);
      }
      if (Date.now() - lastChange > 15_000) {
        note(`${label}: stalled for 15s at ${s.phase} (botActing=${s.botActing}, toCall=${s.toCall}, pending=${JSON.stringify(s.pendingSeats)})`);
        await shot(page, `${label}-stalled`);
        break;
      }
      await page.waitForTimeout(fast ? 25 : 100);
    }
    console.log(`  played ${handsSeen} hands`);
  } catch (e) {
    note(`${label}: ${e.message.split('\n')[0]}`);
    await shot(page, `${label}-error`).catch(() => {});
  } finally {
    await ctx.close(); await browser.close();
  }
}

// players: the Trainer's table-size filter (an automated browser starts on heads-up).
async function soakTrainer({ label, vp, hands, players = 'hu' }) {
  console.log(`\n== ${label}`);
  const browser = await chromium.launch();
  const { ctx, page } = await newPage(browser, vp, { trainerPlayers: players, fastMultiway: players === 'multi' }, 1_000_000);
  try {
    await page.locator('button', { hasText: 'Trainer' }).click();
    let played = 0, expected = null, expectedKey = null, lastChange = Date.now(), lastSig = '', prevLine = '(none)';
    const trail = [];
    const deadline = Date.now() + 240_000;
    while (played < hands && Date.now() < deadline) {
      const deal = page.locator('button', { hasText: /Deal [Hh]and|Next Situation/ }).first();
      if (await deal.isVisible().catch(() => false)) {
        if (played === 3) await shot(page, `${label}-scorecard`);
        trail.push('click: ' + (await deal.innerText().catch(() => '?')).trim());
        await deal.click(); played++; lastChange = Date.now();
        await page.waitForTimeout(300);
        continue;
      }
      const rebuy = page.locator('button', { hasText: /Rebuy/ }).first();
      if (await rebuy.isVisible().catch(() => false)) { console.log('  game over'); await rebuy.click(); expected = null; continue; }

      const main = page.locator('[data-testid="main-action-buttons"]');
      const fold = main.locator('button', { hasText: 'Fold' });
      if (await fold.isEnabled({ timeout: 50 }).catch(() => false)) {
        const ts = await page.evaluate(() => window.__TRAINER_STATE__ ?? null);
        // A multiway spot runs on its own table: its chips are in __MULTIWAY_STATE__.
        const mw = ts?.multiway ? await page.evaluate(() => window.__MULTIWAY_STATE__ ?? null) : null;
        if (mw && mw.total !== mw.start) note(`${label}: multiway chips not conserved (hand ${played}): ${mw.total.toLocaleString()} vs ${mw.start.toLocaleString()}`);
        if (ts && !ts.multiway) {
          const t = ts.playerChips + ts.oppChips + ts.pot;
          // A situation's stacks are its own: start a new expectation each hand.
          const k = ts.drill ? `drill-${ts.hand}` : 'regular';
          if (k !== expectedKey) { expectedKey = k; expected = null; }
          const line = `${ts.phase} ${ts.position} you=${ts.playerChips}/${ts.playerSB} opp=${ts.oppChips}/${ts.oppSB} pot=${ts.pot}`;
          if (ts.playerChips < 0 || ts.oppChips < 0) note(`${label}: negative stack (${line})`);
          if (expected === null) expected = t;
          else if (t !== expected) {
            note(`${label}: chips not conserved (hand ${played}): ${t.toLocaleString()} vs ${expected.toLocaleString()}`);
            console.log('    before: ' + prevLine); console.log('    now:    ' + line);
            console.log('    recent states:'); for (const t of trail.slice(-25)) console.log('      ' + t);
            expected = t;
          }
          prevLine = line;
          trail.push('decide: ' + line);
        }
        const r = rand();
        const btn = (re) => main.locator('button', { hasText: re }).first();
        if (r < 0.15) await btn(/^Fold/).click().catch(() => {});
        else if (r < 0.8) await btn(/^(Call|Check)/).click().catch(() => {});
        else if (!(await btn(/^(Raise|Bet)/).isEnabled({ timeout: 50 }).catch(() => false))) {
          // Raising is locked (the opponent is all in): call instead.
          await btn(/^(Call|Check)/).click().catch(() => {});
        } else {
          await btn(/^(Raise|Bet)/).click().catch(() => {});
          const presets = page.locator('.raise-popup button').filter({ hasText: /^(½ Pot|Pot|2×|3×|All In)/ });
          if (await presets.count()) await presets.nth(Math.floor(rand() * (await presets.count()))).click().catch(() => {});
        }
        lastChange = Date.now();
        await page.waitForTimeout(200);
        continue;
      }
      const tsNow = await page.evaluate(() => window.__TRAINER_STATE__ ?? null);
      if (tsNow) {
        const l = `${tsNow.phase} ${tsNow.position} you=${tsNow.playerChips}/${tsNow.playerSB} opp=${tsNow.oppChips}/${tsNow.oppSB} pot=${tsNow.pot} sum=${tsNow.playerChips + tsNow.oppChips + tsNow.pot} out=${tsNow.handOutcome} showing=${tsNow.showingOutcome}`;
        if (l !== trail[trail.length - 1]) { trail.push(l); if (trail.length > 40) trail.shift(); }
      }
      const sig = await page.locator('main').innerText().catch(() => '');
      if (sig !== lastSig) { lastSig = sig; lastChange = Date.now(); }
      if (Date.now() - lastChange > 15_000) { note(`${label}: stalled for 15s`); await shot(page, `${label}-stalled`); break; }
      await page.waitForTimeout(100);
    }
    console.log(`  played ${played} hands`);
  } catch (e) {
    note(`${label}: ${e.message.split('\n')[0]}`);
    await shot(page, `${label}-error`).catch(() => {});
  } finally { await ctx.close(); await browser.close(); }
}

async function soakEvaluator({ label, vp }) {
  console.log(`\n== ${label}`);
  const browser = await chromium.launch();
  const { ctx, page } = await newPage(browser, vp, {}, 1_000_000);
  try {
    await page.locator('button').filter({ hasText: /^\s*Review\s*$/ }).first().click();
    await page.waitForTimeout(500);
    await shot(page, `${label}-open`);
    // Click the first few clickable things inside main, to exercise the card picker.
    const clickables = page.locator('main button');
    const n = Math.min(await clickables.count(), 12);
    for (let i = 0; i < n; i++) await clickables.nth(i).click({ timeout: 1000 }).catch(() => {});
    await page.waitForTimeout(300);
    await shot(page, `${label}-clicked`);
  } catch (e) {
    note(`${label}: ${e.message.split('\n')[0]}`);
  } finally { await ctx.close(); await browser.close(); }
}

const desktop = { width: 1280, height: 900 };
const phone   = { width: 380, height: 820 };

await soakBots({ label: 'bots5-short-stacks', vp: desktop, bots: 5, stacks: [30_000, 60_000, 15_000, 120_000, 45_000], buyIn: 400_000, hands: 150 });
await soakBots({ label: 'bots3-mixed', vp: desktop, bots: 3, stacks: [250_000, 40_000, 90_000], buyIn: 300_000, hands: 120 });
await soakBots({ label: 'bots1-hu', vp: desktop, bots: 1, stacks: [60_000], buyIn: 200_000, hands: 120 });
await soakBots({ label: 'bots5-real-timing-phone', vp: phone, bots: 5, stacks: [200_000, 80_000, 150_000, 40_000, 300_000], buyIn: 200_000, hands: 12, fast: false, shotAt: ['flop', 'river', 'result'] });
await soakTrainer({ label: 'trainer-desktop', vp: desktop, hands: 120 });
await soakTrainer({ label: 'trainer-multiway-desktop', vp: desktop, hands: 40, players: 'multi' });
await soakTrainer({ label: 'trainer-phone', vp: phone, hands: 10 });
await soakEvaluator({ label: 'evaluator-phone', vp: phone });

console.log('\n== Console errors and warnings');
if (consoleIssues.size === 0) console.log('  none');
for (const [m, c] of consoleIssues) console.log(`  (${c}×) ${m}`);

console.log(`\n${problems.length} problem(s)`);
for (const p of problems) console.log('  ' + p);
if (problems.length || [...consoleIssues.keys()].some(k => !k.startsWith('warning'))) process.exit(1);
