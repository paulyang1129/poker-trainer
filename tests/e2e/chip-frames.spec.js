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
 * in Bot Practice (5 bots on a phone, 3 bots on a desktop, all-fold hands) and in
 * the Trainer.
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

function installSampler() {
  const finds = [];
  window.__FRAME_FINDS__ = finds;
  const trace = [];
  const firstSeen = new Map();   // pile element -> time first seen
  const ghostLast = new Map();   // sweep ghost -> { age, dist, text }
  const takeoffChecked = new WeakSet();
  let lastPot = null;            // the pot pile's chips, last frame it showed
  const streak = new Map();
  let seen = new Set();

  const report = (rule, detail, now, state) => {
    const key = rule + '|' + detail;
    if (finds.some(f => f.key === key)) return;
    finds.push({ key, rule, detail, at: Math.round(now), phase: state?.phase, trace: trace.slice(-10) });
  };
  const flag = (rule, detail, now, state) => {
    const key = rule + '|' + detail;
    seen.add(key);
    const n = (streak.get(key) || 0) + 1;
    streak.set(key, n);
    if (n >= 3) report(rule, detail, now, state);
  };
  // Bounding box of the chips alone (a pile's amount label is left out).
  const chipBox = (stack) => {
    const rs = [...stack.querySelectorAll('svg')].map(s => s.getBoundingClientRect());
    if (!rs.length) return null;
    const l = Math.min(...rs.map(r => r.left)), r = Math.max(...rs.map(r => r.right));
    const t = Math.min(...rs.map(r => r.top)),  b = Math.max(...rs.map(r => r.bottom));
    return { cx: (l + r) / 2, top: t, cy: (t + b) / 2 };
  };

  const tick = () => {
    const now = performance.now();
    const mode = document.querySelector('[data-mode]:not([hidden])');
    const table = mode?.querySelector('[data-testid="poker-table"]');
    const onBots = mode?.dataset.mode === 'bots';
    const state = onBots ? window.__POKER_STATE__ : window.__TRAINER_STATE__;
    const decided = onBots ? !!(state?.handEnding || state?.phase === 'result') : !!state?.handOutcome;
    const onResult = onBots ? !!mode?.querySelector('[data-testid="hand-result"]') : state?.phase === 'showdown';
    if (table) {
      const tr = table.getBoundingClientRect();
      const pill = table.querySelector('[data-testid="pot-display"]');
      const potY = pill ? (() => { const r = pill.getBoundingClientRect(); return r.top + r.height / 2; })() : tr.top + 131;
      const piles = [];
      const stacks = new Set();
      table.querySelectorAll('svg').forEach(svg => {
        if (!svg.querySelector('circle[fill="#f2e8d4"]')) return; // not a chip
        const stack = svg.parentElement?.parentElement ?? svg.parentElement;
        if (stacks.has(stack)) return;
        stacks.add(stack);
        const r = stack.getBoundingClientRect();
        if (r.width === 0 || r.height === 0) return;
        // Drawn at all? (A flight's own opacity sits on an element above the pile.)
        let op = 1;
        for (let e = stack; e && e !== table; e = e.parentElement) {
          const cs = getComputedStyle(e);
          if (cs.visibility === 'hidden' || cs.display === 'none') { op = 0; break; }
          op *= Number(cs.opacity);
        }
        if (op < 0.05) return;
        let kind = 'unknown', seat = null, el;
        if ((el = svg.closest('[data-testid^="bet-chip-"]'))) { kind = 'bet-pile'; seat = el.dataset.testid.slice(9); }
        else if ((el = svg.closest('[data-testid^="collect-ghost-"]'))) { kind = 'sweep'; seat = el.dataset.testid.slice(14); }
        else if (svg.closest('[class*="chip-collect-"]')) kind = 'sweep';
        else if (svg.closest('[data-testid="player-bet-anim"]')) kind = 'bet-fly';
        else if (svg.closest('[data-testid="opp-bet-anim"]')) kind = 'bet-fly';
        else if (svg.closest('[data-testid="pot-win-anim"]')) kind = 'pot-flight';
        else if (svg.closest('[data-testid="pot-chips"]')) kind = 'pot';
        if (!firstSeen.has(stack)) firstSeen.set(stack, now);
        piles.push({ stack, kind, seat, age: now - firstSeen.get(stack), text: stack.textContent.trim().slice(0, 14) || '(pot)' });
      });
      for (const el of [...firstSeen.keys()]) if (!el.isConnected) firstSeen.delete(el);

      const sig = `${state?.phase}${decided ? '*' : ''} ` + piles.map(p => `${p.kind}${p.seat ? ':' + p.seat : ''}=${p.text}`).join(' ');
      if (trace[trace.length - 1]?.slice(8) !== sig) { trace.push(`${String(Math.round(now)).padStart(7)} ${sig}`); if (trace.length > 300) trace.splice(0, 100); }

      const kinds = new Set(piles.map(p => p.kind));
      for (const p of piles) {
        if (p.kind === 'unknown') flag('chips outside any known pile', p.text, now, state);
        if (decided && (p.kind === 'bet-pile' || p.kind === 'bet-fly'))
          flag('bet chips on the felt after the hand was decided', `${p.kind}:${p.seat ?? ''} ${p.text}`, now, state);
        if (onResult) flag('chips on the result screen', `${p.kind} ${p.text}`, now, state);
        const limit = { sweep: 700, 'bet-fly': 1000, 'pot-flight': 1500 }[p.kind];
        if (limit && p.age > limit) flag(`${p.kind} outlived its animation (${limit} ms)`, p.text, now, state);
        if (p.kind === 'sweep') {
          const r = p.stack.getBoundingClientRect();
          const d = Math.hypot(r.left + r.width / 2 - (tr.left + tr.width / 2), r.top + r.height / 2 - potY);
          ghostLast.set(p.stack, { age: p.age, dist: d, text: p.text });
        }
        if (p.kind === 'pot-flight' && !takeoffChecked.has(p.stack)) {
          takeoffChecked.add(p.stack);
          const b = chipBox(p.stack);
          if (b && lastPot && now - lastPot.at < 200) {
            const off = Math.hypot(b.cx - lastPot.cx, b.top - lastPot.top);
            if (off > 16) report('the pot jumps as it leaves for the winner', `${Math.round(off)} px`, now, state);
          }
        }
      }
      if (kinds.has('pot') && kinds.has('pot-flight')) flag('pot drawn twice: the pot pile and its flight to the winner', '', now, state);
      for (const p of piles) {
        if (p.kind === 'bet-pile' && piles.some(q => q.kind === 'sweep' && q.seat === p.seat))
          flag('a bet drawn twice: its pile and its sweep into the pot', `seat ${p.seat}`, now, state);
      }
      const pot = piles.find(p => p.kind === 'pot');
      if (pot) { const b = chipBox(pot.stack); if (b) lastPot = { ...b, at: now }; }
      for (const [el, l] of [...ghostLast]) {
        if (el.isConnected) continue;
        ghostLast.delete(el);
        if (l.age > 380 && l.dist > 45) report(`a sweep ended ${Math.round(l.dist)} px from the pot`, l.text, now, state);
      }
    }
    for (const k of [...streak.keys()]) if (!seen.has(k)) streak.delete(k);
    seen = new Set();
    if (!window.__FRAME_STOP__) requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}

let seed = 4242;
const rand = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };

async function findings(page) {
  return page.evaluate(() => { window.__FRAME_STOP__ = true; return (window.__FRAME_FINDS__ || []).map(({ key, ...f }) => f); });
}

function describe(finds) {
  return finds.map(f => `${f.rule} ${f.detail} (phase ${f.phase})\n    ${f.trace.join('\n    ')}`).join('\n');
}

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
      const deal = page.locator('button', { hasText: /Deal Hand|Deal Again/ }).first();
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
});
