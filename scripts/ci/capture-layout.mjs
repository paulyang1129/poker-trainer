/**
 * capture-layout.mjs — screenshots + overlap measurements of the Bot Practice
 * table and the Trainer, for reviewing layout changes without a local browser.
 *
 * Needs the dev server on BASE_URL (default http://localhost:5173):
 *   npm run dev &  node scripts/ci/capture-layout.mjs [outDir]
 *
 * For 1, 3 and 5 bots at desktop (1280px) and phone (380px) widths it deals a
 * hand where bot 0 folds and the rest limp (so the felt has bets and a folded
 * seat), waits for the player's turn, saves a full-page screenshot, and logs:
 *   - any bot seat whose box overlaps the table (felt + rail)
 *   - any two bot seats that overlap each other
 *   - any seat or bet label that runs off the left/right edge of the viewport
 *   - any bet-chip pile that overlaps the pot or the community cards
 * Exit code 1 if anything overlaps, so CI shows it.
 */
import { chromium } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';

const BASE = process.env.BASE_URL || 'http://localhost:5173';
const OUT  = process.argv[2] || 'layout-shots';
fs.mkdirSync(OUT, { recursive: true });

const VIEWPORTS = [
  { name: 'desktop', width: 1280, height: 900 },
  { name: 'phone380', width: 380, height: 820 },
];
const BOT_COUNTS = [1, 3, 5];

const problems = [];
const browser = await chromium.launch();

// Saves a PNG for the artifact, and also prints a small JPEG as base64 into
// the job log (lines starting "@@IMG name part/total"), so the screenshots can
// be read from the log when artifact downloads aren't reachable.
async function shot(page, name) {
  await page.screenshot({ path: path.join(OUT, name), fullPage: true });
  const jpg = await page.screenshot({ type: 'jpeg', quality: 55, fullPage: true });
  const b64 = jpg.toString('base64');
  const CH = 6000;
  const n = Math.ceil(b64.length / CH);
  for (let i = 0; i < n; i++) console.log(`@@IMG ${name.replace(/\.png$/, '.jpg')} ${i + 1}/${n} ${b64.slice(i * CH, (i + 1) * CH)}`);
}

async function freshPage(vp) {
  const ctx  = await browser.newContext({ viewport: { width: vp.width, height: vp.height } });
  const page = await ctx.newPage();
  await page.addInitScript(() => {
    window.__POKER_TEST_OVERRIDES__ = { botCall: true, preflopFoldIndices: [0], botActionDelay: 50, nextHandDelay: 600000 };
    localStorage.removeItem('poker-trainer-botpractice-chips');
  });
  await page.goto(BASE, { waitUntil: 'networkidle' });
  return { ctx, page };
}

// The table is a rounded rectangle (border-radius 100), so a seat can sit beside
// a rounded corner without touching the felt even when it's inside the box.
function hitsRoundedRect(s, t, radius = 100, gap = 2) {
  const r = Math.min(radius, t.height / 2, t.width / 2);
  const tcx = t.x + t.width / 2, tcy = t.y + t.height / 2;
  const scx = s.x + s.width / 2, scy = s.y + s.height / 2;
  const dx = Math.max(0, Math.abs(scx - tcx) - s.width / 2 - (t.width / 2 - r));
  const dy = Math.max(0, Math.abs(scy - tcy) - s.height / 2 - (t.height / 2 - r));
  return Math.hypot(dx, dy) < r + gap;
}

function overlap(a, b, pad = 0) {
  return a.x < b.x + b.width - pad && b.x < a.x + a.width - pad &&
         a.y < b.y + b.height - pad && b.y < a.y + a.height - pad;
}

for (const vp of VIEWPORTS) {
  for (const n of BOT_COUNTS) {
    const label = `${vp.name}-${n}bot`;
    const { ctx, page } = await freshPage(vp);
    try {
      await page.locator('button', { hasText: 'Bots' }).click();
      await page.locator('button').filter({ hasText: new RegExp(`^${n}$`) }).click();
      await page.locator('button', { hasText: 'Start Playing' }).click();
      const fold = page.locator('[data-testid="main-action-buttons"]').locator('button', { hasText: 'Fold' });
      await fold.waitFor({ state: 'visible', timeout: 20_000 });
      await page.waitForFunction(() => !window.__POKER_STATE__?.botActing, null, { timeout: 20_000 });
      await page.waitForTimeout(900); // let chip-post / deal animations settle
      await shot(page, `${label}.png`);

      const m = await page.evaluate(() => {
        const r = el => { const b = el.getBoundingClientRect(); return { x: b.x, y: b.y, width: b.width, height: b.height }; };
        const table = document.querySelector('[data-testid="poker-table"]');
        const seats = [...document.querySelectorAll('[data-testid^="bot-seat-"]')].map(el => ({ id: el.dataset.testid, ...r(el.firstElementChild || el) }));
        const chips = [...document.querySelectorAll('[data-testid^="bet-chip-"]')].map(el => ({ id: el.dataset.testid, ...r(el) }));
        const pot   = document.querySelector('[data-testid="pot-display"]')?.parentElement?.parentElement;
        const standUp = [...document.querySelectorAll('button')].find(b => /Stand Up/.test(b.textContent));
        const topRow  = standUp?.parentElement?.parentElement;
        const actions = document.querySelector('[data-testid="main-action-buttons"]');
        return {
          table: table ? r(table) : null, seats, chips, pot: pot ? r(pot) : null, vw: window.innerWidth,
          topRow: topRow ? r(topRow) : null, actions: actions ? r(actions) : null,
          standUpH: standUp ? standUp.getBoundingClientRect().height : 0,
        };
      });
      // The row above the table (street, level, History, Stand Up) stays on one line.
      if (m.standUpH > 44) problems.push(`${label}: the Stand Up button wraps onto two lines`);
      for (const s of m.seats) {
        if (m.table && hitsRoundedRect(s, m.table)) problems.push(`${label}: ${s.id} overlaps the table`);
        if (m.topRow && overlap(s, m.topRow, 1)) problems.push(`${label}: ${s.id} overlaps the row above the table`);
        if (m.actions && overlap(s, m.actions, 1)) problems.push(`${label}: ${s.id} overlaps the action buttons`);
        if (s.x < 0 || s.x + s.width > m.vw) problems.push(`${label}: ${s.id} runs off the screen edge`);
      }
      for (let i = 0; i < m.seats.length; i++)
        for (let j = i + 1; j < m.seats.length; j++)
          if (overlap(m.seats[i], m.seats[j], 2)) problems.push(`${label}: ${m.seats[i].id} overlaps ${m.seats[j].id}`);
      for (const c of m.chips) {
        if (m.pot && overlap(c, m.pot, 1)) problems.push(`${label}: ${c.id} overlaps the pot`);
        for (const s of m.seats) if (overlap(c, s, 1)) problems.push(`${label}: ${c.id} overlaps ${s.id}`);
      }
      console.log(`${label}: table ${Math.round(m.table?.width)}x${Math.round(m.table?.height)}, seats ${m.seats.map(s => `${Math.round(s.width)}x${Math.round(s.height)}@${Math.round(s.x)},${Math.round(s.y)}`).join(' ')}`);

      if (vp.name === 'desktop' && n === 5) {
        await page.locator('[data-testid="main-action-buttons"]').locator('button', { hasText: 'Raise' }).click();
        await page.waitForTimeout(400);
        await shot(page, `${label}-raise-menu.png`);
      }
    } catch (e) {
      problems.push(`${label}: could not capture (${e.message.split('\n')[0]})`);
      await shot(page, `${label}-error.png`).catch(() => {});
    }
    await ctx.close();
  }

  // Trainer: one hand dealt, then the header
  const { ctx, page } = await freshPage(vp);
  try {
    await page.locator('button', { hasText: 'Trainer' }).click();
    await page.locator('button', { hasText: 'Deal Hand' }).click();
    await page.waitForTimeout(1500);
    await shot(page, `${vp.name}-trainer.png`);
  } catch (e) {
    problems.push(`${vp.name}-trainer: could not capture (${e.message.split('\n')[0]})`);
  }
  await ctx.close();
}

// Level picker and a high-stakes table: a 12,000,000 bank opens the first four
// levels (Pros stays locked with its progress bar); then a 5-bot Sharks table
// at phone width, where bots sit with 100,000,000 (the widest stack amounts).
{
  const vp = VIEWPORTS.find(v => v.name === 'phone380');
  const ctx  = await browser.newContext({ viewport: { width: vp.width, height: vp.height } });
  const page = await ctx.newPage();
  await page.addInitScript(() => {
    window.__POKER_TEST_OVERRIDES__ = { botCall: true, preflopFoldIndices: [0], botActionDelay: 50, nextHandDelay: 600000, botLevel: 'sharks', defaultBuyInBB: 100 };
    localStorage.setItem('poker-trainer-botpractice-chips', JSON.stringify({ player: 12_000_000 }));
  });
  const label = 'phone380-sharks-5bot';
  try {
    await page.goto(BASE, { waitUntil: 'networkidle' });
    await page.locator('button', { hasText: 'Bots' }).click();
    await page.getByTestId('level-sharks').waitFor({ state: 'visible', timeout: 10_000 });
    await shot(page, 'phone380-level-picker.png');
    await page.locator('button').filter({ hasText: /^5$/ }).click();
    await page.locator('button', { hasText: 'Start Playing' }).click();
    await page.locator('[data-testid="main-action-buttons"]').locator('button', { hasText: 'Fold' }).waitFor({ state: 'visible', timeout: 20_000 });
    await page.waitForTimeout(900);
    await shot(page, `${label}.png`);
    const m = await page.evaluate(() => {
      const r = el => { const b = el.getBoundingClientRect(); return { x: b.x, y: b.y, width: b.width, height: b.height }; };
      const standUp = [...document.querySelectorAll('button')].find(b => /Stand Up/.test(b.textContent));
      return { seats: [...document.querySelectorAll('[data-testid^="bot-seat-"]')].map(el => ({ id: el.dataset.testid, ...r(el.firstElementChild || el) })), vw: window.innerWidth,
        standUpH: standUp ? standUp.getBoundingClientRect().height : 0 };
    });
    if (m.standUpH > 44) problems.push(`${label}: the Stand Up button wraps onto two lines`);
    for (const s of m.seats) if (s.x < 0 || s.x + s.width > m.vw) problems.push(`${label}: ${s.id} runs off the screen edge`);
    for (let i = 0; i < m.seats.length; i++)
      for (let j = i + 1; j < m.seats.length; j++)
        if (overlap(m.seats[i], m.seats[j], 2)) problems.push(`${label}: ${m.seats[i].id} overlaps ${m.seats[j].id}`);
    console.log(`${label}: seats ${m.seats.map(s => `${Math.round(s.width)}x${Math.round(s.height)}@${Math.round(s.x)},${Math.round(s.y)}`).join(' ')}`);
  } catch (e) {
    problems.push(`${label}: could not capture (${e.message.split('\n')[0]})`);
    await shot(page, `${label}-error.png`).catch(() => {});
  }
  await ctx.close();
}

await browser.close();
if (problems.length) {
  console.log(`\n${problems.length} layout problem(s):\n  ` + problems.join('\n  '));
  process.exit(1);
}
console.log('\nNo layout overlaps found.');
