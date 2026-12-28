/**
 * chip-probe.mjs — plays Bot Practice and the Trainer at real speed and watches,
 * every animation frame, which chip piles are on the table and why.
 *
 * A chip pile is "unexplained" when it shows while nothing in the game state puts
 * chips there: any pile on the result screen, a bet-fly or collect ghost that
 * outlives its animation, or a pile outside every known chip container.
 *
 * Usage: node scripts/ci/chip-probe.mjs [outDir]   (dev server on :5173)
 * Prints each finding once with a screenshot (@@IMG lines) and exits 1 on any.
 */
import { chromium } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';

const OUT  = process.argv[2] || 'probe-shots';
const BASE = process.env.BASE_URL || 'http://localhost:5173';
fs.mkdirSync(OUT, { recursive: true });

let seed = 777;
const rand = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };

async function shot(page, name) {
  const jpg = await page.screenshot({ type: 'jpeg', quality: 55 });
  fs.writeFileSync(path.join(OUT, name + '.jpg'), jpg);
  const b64 = jpg.toString('base64');
  const CH = 6000, n = Math.ceil(b64.length / CH);
  for (let i = 0; i < n; i++) console.log(`@@IMG ${name}.jpg ${i + 1}/${n} ${b64.slice(i * CH, (i + 1) * CH)}`);
}

// Runs in the page: samples the table every frame and records findings.
function installSampler() {
  const finds = [];
  window.__CHIP_FINDS__ = finds;
  window.__CHIP_TRACE__ = [];
  const firstSeen = new Map(); // element -> time it appeared
  const startDist = new Map(); // element -> its distance from the pot when it appeared
  const lastSeen  = new Map(); // collect ghost -> where it was last seen, to judge where it landed
  const KNOWN = [
    ['bet-chip', el => el.closest('[data-testid^="bet-chip-"]')],
    ['player-bet-anim', el => el.closest('[data-testid="player-bet-anim"]')],
    ['opp-bet-anim', el => el.closest('[data-testid="opp-bet-anim"]')],
    ['pot-win-anim', el => el.closest('[data-testid="pot-win-anim"]')],
    ['collect-ghost', el => el.closest('[class*="chip-collect-"]')],
    ['pot', el => { const box = el.closest('div.absolute'); return box && box.querySelector('[data-testid="pot-display"]') ? box : null; }],
  ];
  const LIMIT = { 'player-bet-anim': 900, 'opp-bet-anim': 1200, 'collect-ghost': 900, 'pot-win-anim': 1500 };
  // A finding counts once it holds for 3 frames in a row: the state the page
  // publishes can trail the screen by a frame at a phase change.
  const streak = new Map();
  let seenThisTick = new Set();
  const add = (kind, detail) => {
    const key = kind + '|' + detail;
    seenThisTick.add(key);
    const n = (streak.get(key) || 0) + 1;
    streak.set(key, n);
    if (n < 3) return;
    if (finds.some(f => f.key === key)) return;
    const s = window.__POKER_STATE__ ?? window.__TRAINER_STATE__ ?? {};
    finds.push({ key, kind, detail, at: performance.now(), phase: s.phase, trace: window.__CHIP_TRACE__.slice(-12) });
  };
  let lastSig = '';
  const tick = () => {
    const now = performance.now();
    // Each mode stays mounted once visited (App.jsx), so look only in the one shown.
    const mode = document.querySelector('[data-mode]:not([hidden])');
    const table = mode?.querySelector('[data-testid="poker-table"]');
    const bp = window.__POKER_STATE__;
    const tr = window.__TRAINER_STATE__;
    const onBots = mode?.dataset.mode === 'bots';
    const phase = onBots ? bp?.phase : tr?.phase;
    const piles = [];
    if (table) {
      // ChipStack renders one svg per chip; group them by their stack wrapper.
      const seen = new Set();
      table.querySelectorAll('svg').forEach(svg => {
        if (!svg.querySelector('circle[fill="#f2e8d4"]')) return; // not a chip
        const stack = svg.parentElement?.parentElement ?? svg.parentElement;
        if (seen.has(stack)) return;
        seen.add(stack);
        const r = stack.getBoundingClientRect();
        if (r.width === 0 || r.height === 0) return;
        const style = getComputedStyle(stack);
        if (style.visibility === 'hidden' || Number(style.opacity) === 0) return;
        let kind = 'unknown';
        for (const [k, f] of KNOWN) { if (f(svg)) { kind = k; break; } }
        if (!firstSeen.has(stack)) firstSeen.set(stack, now);
        // How far a collect ghost is from the pot pill, to catch one flying away from it.
        let potDist = null;
        // The pot row sits at the table's data-pot-top (118px on a 220px table, lower on a taller one); its height is the pill's.
        const potEl = table.querySelector('[data-testid="pot-display"]');
        const tr = table.getBoundingClientRect();
        const potY = potEl ? (() => { const pr = potEl.getBoundingClientRect(); return pr.y + pr.height / 2; })() : tr.y + (Number(table.dataset.potTop ?? 118) + 13) * (table.offsetHeight ? tr.height / table.offsetHeight : 1); // a computer screen draws the scene larger (SceneScale)
        potDist = Math.hypot(r.x + r.width / 2 - (tr.x + tr.width / 2), r.y + r.height / 2 - potY);
        if (!startDist.has(stack)) startDist.set(stack, potDist);
        if (kind === 'collect-ghost') lastSeen.set(stack, { dist: potDist, age: now - firstSeen.get(stack), text: stack.textContent.trim().slice(0, 12) });
        piles.push({ kind, age: now - firstSeen.get(stack), x: Math.round(r.x), y: Math.round(r.y), text: stack.textContent.trim().slice(0, 12), away: potDist - startDist.get(stack) });
      });
      for (const el of [...firstSeen.keys()]) if (!el.isConnected) { firstSeen.delete(el); startDist.delete(el); }
      // A collect ghost that flew most of its course must end on the pot.
      for (const [el, l] of [...lastSeen]) {
        if (el.isConnected) continue;
        lastSeen.delete(el);
        if (l.age > 380 && l.dist > 45) {
          const key = 'collect ghost landed off the pot|' + l.text;
          if (!finds.some(f => f.key === key)) {
            const st = window.__POKER_STATE__ ?? window.__TRAINER_STATE__ ?? {};
            finds.push({ key, kind: `collect ghost landed ${Math.round(l.dist)} px from the pot`, detail: l.text, at: now, phase: st.phase, trace: window.__CHIP_TRACE__.slice(-12) });
          }
        }
      }
    }
    const sig = `${phase}|` + piles.map(p => `${p.kind}@${p.x},${p.y}:${p.text}`).join(' ');
    if (sig !== lastSig) {
      lastSig = sig;
      const s = onBots ? bp : tr;
      window.__CHIP_TRACE__.push(`${Math.round(now)} ${sig}  [pot=${s?.pot} botActing=${s?.botActing ?? '-'} watching=${s?.watching ?? '-'} ending=${s?.handEnding ?? '-'}]`);
      if (window.__CHIP_TRACE__.length > 400) window.__CHIP_TRACE__.splice(0, 100);
    }
    for (const p of piles) {
      if (p.kind === 'unknown') add('pile outside any chip container', `${p.text} at ${p.x},${p.y}`);
      if (LIMIT[p.kind] && p.age > LIMIT[p.kind]) add(`${p.kind} stayed past ${LIMIT[p.kind]} ms`, p.text);
      if (p.kind === 'collect-ghost' && p.away > 40) add('collect ghost flying away from the pot', p.text);
      if ((phase === 'result' || phase === 'showdown' || phase === 'idle') && p.kind !== 'pot-win-anim')
        add(`${p.kind} on the ${phase} screen`, p.text);
      if (onBots && bp && p.kind === 'bet-chip' && phase && !['preflop', 'flop', 'turn', 'river'].includes(phase))
        add(`bet chip outside a street (${phase})`, p.text);
    }
    for (const k of [...streak.keys()]) if (!seenThisTick.has(k)) streak.delete(k);
    seenThisTick = new Set();
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}

const findings = [];
async function collect(page, label) {
  const finds = await page.evaluate(() => {
    const f = window.__CHIP_FINDS__ || [];
    const fresh = f.filter(x => !x.reported);
    fresh.forEach(x => { x.reported = true; });
    return fresh.map(({ reported, ...x }) => x);
  });
  for (const f of finds) {
    findings.push(`${label}: ${f.kind} — ${f.detail} (phase ${f.phase})`);
    console.log(`  ✗ ${label}: ${f.kind} — ${f.detail} (phase ${f.phase})`);
    for (const t of f.trace) console.log('      ' + t);
    if (findings.length <= 6) await shot(page, `${label}-${findings.length}`);
  }
}

async function newPage(browser, vp, chips) {
  const ctx = await browser.newContext({ viewport: vp });
  const page = await ctx.newPage();
  await page.addInitScript((pc) => {
    localStorage.setItem('poker-trainer-botpractice-chips', JSON.stringify({ player: pc }));
  }, chips);
  await page.addInitScript(installSampler);
  await page.goto(BASE, { waitUntil: 'networkidle' });
  return { ctx, page };
}

async function probeBots(browser, { label, vp, bots, hands, foldRate }) {
  console.log(`\n== ${label}`);
  const { ctx, page } = await newPage(browser, vp, 3_000_000);
  await page.locator('button', { hasText: 'Bots' }).click();
  await page.locator('button').filter({ hasText: new RegExp(`^${bots}$`) }).click();
  await page.locator('button', { hasText: 'Start Playing' }).click();
  let played = 0, lastPhase = '';
  const deadline = Date.now() + 200_000;
  while (played < hands && Date.now() < deadline) {
    const s = await page.evaluate(() => window.__POKER_STATE__);
    if (['gameover', 'busted'].includes(s?.phase)) { await (s.phase === 'busted' ? page.locator('[data-testid="buyback-leave"]') : page.locator('button', { hasText: /Play Again/ }).first()).click().catch(() => {}); continue; }
    if (s?.phase === 'result' && lastPhase !== 'result') played++;
    lastPhase = s?.phase;
    const main = page.locator('[data-testid="main-action-buttons"]');
    const fold = main.locator('button', { hasText: 'Fold' });
    if (await fold.isEnabled({ timeout: 50 }).catch(() => false)) {
      const r = rand();
      try {
        if (r < foldRate) await fold.click({ timeout: 1500 });
        else if (r < 0.85) await main.locator('button').filter({ hasText: /^(Call|Check)/ }).first().click({ timeout: 1500 });
        else {
          await main.locator('button', { hasText: /Raise|Bet/ }).last().click({ timeout: 1500 });
          const b = page.locator('.raise-popup button').filter({ hasText: /Pot|×/ }).first();
          if (await b.isVisible({ timeout: 800 }).catch(() => false)) await b.click({ timeout: 1500 });
          else await page.keyboard.press('Escape');
        }
      } catch {}
    }
    await collect(page, label);
    await page.waitForTimeout(120);
  }
  await collect(page, label);
  console.log(`  played ${played} hands`);
  await ctx.close();
}

async function probeTrainer(browser, { label, vp, hands }) {
  console.log(`\n== ${label}`);
  const { ctx, page } = await newPage(browser, vp, 3_000_000);
  await page.locator('button', { hasText: 'Trainer' }).click();
  let played = 0;
  const deadline = Date.now() + 150_000;
  while (played < hands && Date.now() < deadline) {
    const deal = page.locator('button', { hasText: /Deal [Hh]and|Deal Again|Next Situation/ }).first();
    if (await deal.isVisible().catch(() => false)) { await deal.click().catch(() => {}); played++; await page.waitForTimeout(200); continue; }
    const rebuy = page.locator('button', { hasText: /Rebuy/ }).first();
    if (await rebuy.isVisible().catch(() => false)) { await rebuy.click(); continue; }
    const main = page.locator('[data-testid="main-action-buttons"]');
    const fold = main.locator('button', { hasText: 'Fold' });
    if (await fold.isEnabled({ timeout: 50 }).catch(() => false)) {
      const r = rand();
      try {
        if (r < 0.2) await fold.click({ timeout: 1500 });
        else await main.locator('button').filter({ hasText: /^(Call|Check)/ }).first().click({ timeout: 1500 });
      } catch {}
    }
    await collect(page, label);
    await page.waitForTimeout(120);
  }
  await collect(page, label);
  console.log(`  played ${played} hands`);
  await ctx.close();
}

const browser = await chromium.launch();
try {
  await probeBots(browser, { label: 'bots5-phone', vp: { width: 390, height: 844 }, bots: 5, hands: 30, foldRate: 0.5 });
  await probeBots(browser, { label: 'bots3-desktop', vp: { width: 1280, height: 900 }, bots: 3, hands: 25, foldRate: 0.35 });
  await probeTrainer(browser, { label: 'trainer-phone', vp: { width: 390, height: 844 }, hands: 15 });
} finally {
  await browser.close();
}
console.log(`\n${findings.length} chip finding(s)`);
process.exit(findings.length ? 1 : 0);
