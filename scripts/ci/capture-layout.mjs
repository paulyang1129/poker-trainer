/**
 * capture-layout.mjs — screenshots + layout checks of every table (Trainer,
 * Bots, Friends) at phone sizes held upright and sideways, tablet and desktop,
 * for reviewing layout changes without a local browser.
 *
 * Needs the dev server on BASE_URL (default http://localhost:5173):
 *   npm run dev &  node scripts/ci/capture-layout.mjs [outDir] [viewportFilter]
 *
 * Tables: the Trainer with a hand dealt; Bots with 1, 3 and 5 bots (a hand where
 * bot 0 folds and the rest limp, so the felt has bets and a folded seat) and the
 * raise menu open; Friends with all 9 seats taken and a hand dealt.
 * For each it saves a screenshot of what the screen shows and logs:
 *   - any seat that overlaps the table's felt, another seat, the row above the
 *     table, the action buttons, or runs off the screen edge
 *   - any bet-chip pile that overlaps the pot or a seat
 *   - a table, seat, your cards or the action buttons that don't fit on the
 *     screen without scrolling, or that sit under the action bar or tab bar
 *   - a page that scrolls sideways
 * Exit code 1 if anything is wrong, so CI shows it.
 */
import { chromium } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';

const BASE = process.env.BASE_URL || 'http://localhost:5173';
const OUT  = process.argv[2] || 'layout-shots';
const ONLY = process.argv[3] ? new RegExp(process.argv[3]) : null;
const MODES = (process.env.LAYOUT_MODES || 'trainer,bots,friends,odds').split(',');
fs.mkdirSync(OUT, { recursive: true });

// Phone sizes are the part of the screen a web page gets: iPhone SE, iPhone 15
// and iPhone 15 Pro Max, upright (Safari's bars take ~190px) and sideways
// (Safari's bar takes ~30-50px; 844x360 is the tightest).
const VIEWPORTS = [
  { name: 'phone-se',        width: 375,  height: 667,  phone: true },
  { name: 'phone',           width: 393,  height: 660,  phone: true },
  { name: 'phone-max',       width: 430,  height: 740,  phone: true },
  { name: 'phone-se-land',   width: 667,  height: 375,  phone: true },
  { name: 'phone-land',      width: 844,  height: 360,  phone: true },
  { name: 'phone-max-land',  width: 932,  height: 430,  phone: true },
  { name: 'tablet',          width: 768,  height: 1024, phone: true },
  { name: 'tablet-land',     width: 1024, height: 768,  phone: true },
  { name: 'desktop',         width: 1280, height: 800 },
  { name: 'desktop-hd',      width: 1440, height: 900 },
  { name: 'desktop-fhd',     width: 1920, height: 1080 },
];

const problems = [];
const browser = await chromium.launch();

// Saves a PNG for the artifact, and also prints a small JPEG as base64 into
// the job log (lines starting "@@IMG name part/total"), so the screenshots can
// be read from the log when artifact downloads aren't reachable.
async function shot(page, name) {
  await page.screenshot({ path: path.join(OUT, name) });
  if (process.env.NO_LOG_IMAGES) return;
  const jpg = await page.screenshot({ type: 'jpeg', quality: 50 });
  const b64 = jpg.toString('base64');
  const CH = 6000;
  const n = Math.ceil(b64.length / CH);
  for (let i = 0; i < n; i++) console.log(`@@IMG ${name.replace(/\.png$/, '.jpg')} ${i + 1}/${n} ${b64.slice(i * CH, (i + 1) * CH)}`);
}

async function newContext(vp) {
  return browser.newContext({
    viewport: { width: vp.width, height: vp.height },
    hasTouch: !!vp.phone, isMobile: !!vp.phone && vp.width < 1000, deviceScaleFactor: 1,
  });
}

async function freshPage(vp, overrides = true) {
  const ctx  = await newContext(vp);
  const page = await ctx.newPage();
  watchErrors(page, vp.name);
  if (overrides) {
    await page.addInitScript(() => {
      window.__POKER_TEST_OVERRIDES__ = { botCall: true, preflopFoldIndices: [0], botActionDelay: 50, nextHandDelay: 600000 };
      localStorage.removeItem('poker-trainer-botpractice-chips');
    });
  }
  await page.goto(BASE, { waitUntil: 'networkidle' });
  return { ctx, page };
}

// Errors in the page fail the capture: a blank screenshot alone doesn't say why.
function watchErrors(page, label) {
  page.on('pageerror', e => problems.push(`${label}: page error: ${e.message.split('\n')[0]}`));
  page.on('console', m => { if (m.type() === 'error') console.log(`${label} console: ${m.text().slice(0, 300)}`); });
}

async function openTab(page, label) {
  await page.locator('button').filter({ hasText: new RegExp(`^\\s*${label}\\s*$`) }).first().click();
}

// The table is a rounded rectangle (border-radius 100), so a seat can sit beside
// a rounded corner without touching the felt even when it's inside the box.
// `inset` is the rail width: a seat may lie on the rail, never on the felt.
function hitsRoundedRect(s, t, radius = 100, gap = 2) {
  const r = Math.min(radius, t.height / 2, t.width / 2);
  const tcx = t.x + t.width / 2, tcy = t.y + t.height / 2;
  const scx = s.x + s.width / 2, scy = s.y + s.height / 2;
  const dx = Math.max(0, Math.abs(scx - tcx) - s.width / 2 - (t.width / 2 - r));
  const dy = Math.max(0, Math.abs(scy - tcy) - s.height / 2 - (t.height / 2 - r));
  return Math.hypot(dx, dy) < r + gap;
}

function overlap(a, b, pad = 0) {
  return !!a && !!b && a.x < b.x + b.width - pad && b.x < a.x + a.width - pad &&
         a.y < b.y + b.height - pad && b.y < a.y + a.height - pad;
}

// Measures one table screen and records what doesn't fit. `mode` is the
// data-mode of the screen; `seatSel` finds the seats around the table.
async function check(page, label, mode, seatSel, chipSel) {
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForTimeout(150);
  const m = await page.evaluate(({ mode, seatSel, chipSel }) => {
    const r = el => { const b = el.getBoundingClientRect(); return { x: b.x, y: b.y, width: b.width, height: b.height }; };
    const root = document.querySelector(`[data-mode="${mode}"]`);
    const table = root.querySelector('[data-testid="poker-table"]');
    const seats = [...root.querySelectorAll(seatSel)].map(el => ({ id: el.dataset.testid, ...r(el.firstElementChild || el) }));
    const chips = chipSel ? [...root.querySelectorAll(chipSel)].map(el => ({ id: el.dataset.testid, ...r(el) })) : [];
    const pot   = root.querySelector('[data-testid="pot-display"]')?.parentElement?.parentElement;
    const topRow = root.querySelector('[data-testid="table-top-row"]');
    const actions = root.querySelector('[data-testid="main-action-buttons"]');
    const bar = root.querySelector('[data-testid="action-bar"]');
    const tabs = document.querySelector('[data-testid="bottom-tabs"]');
    const hero = root.querySelector('[data-testid="hero-seat"]');
    const fit = root.querySelector('[data-fit]')?.dataset.fit ?? '';
    const standUp = root.querySelector('[data-testid="stand-up-btn"]');
    // The felt: the table box less its 20px rail, with the table's own corner
    // radius less the rail (100 on phones; a computer screen's oval has round ends).
    const felt = table && (() => {
      const t = r(table);
      // A computer screen draws the scene larger (SceneScale): CSS sizes times k on screen.
      const k = table.offsetWidth ? t.width / table.offsetWidth : 1;
      const radius = Math.min((parseFloat(getComputedStyle(table).borderTopLeftRadius) || 100) * k, t.height / 2, t.width / 2);
      return { x: t.x + 20 * k, y: t.y + 20 * k, width: t.width - 40 * k, height: t.height - 40 * k, radius: radius - 20 * k };
    })();
    return {
      vw: innerWidth, vh: innerHeight,
      docW: document.documentElement.scrollWidth, docH: document.documentElement.scrollHeight,
      table: table ? r(table) : null, felt, seats, chips, pot: pot ? r(pot) : null,
      topRow: topRow ? r(topRow) : null, actions: actions ? r(actions) : null,
      bar: bar ? r(bar) : null, tabs: tabs ? r(tabs) : null, hero: hero ? r(hero) : null, fit,
      standUpH: standUp ? standUp.getBoundingClientRect().height : 0,
    };
  }, { mode, seatSel, chipSel });

  const p = [];
  const bottomLimit = Math.min(m.vh, m.tabs ? m.tabs.y : m.vh);
  if (m.docW > m.vw + 1) p.push(`the page scrolls sideways (${m.docW}px wide)`);
  if (!m.table) p.push('no table on screen');
  // The row above the table (street, level, History, Stand Up) stays on one line.
  if (m.standUpH > 44) p.push('the Stand Up button wraps onto two lines');
  const offScreen = (b) => b.y < -1 || b.y + b.height > bottomLimit + 1;
  for (const s of m.seats) {
    if (m.felt && hitsRoundedRect(s, m.felt, m.felt.radius)) p.push(`${s.id} overlaps the felt`);
    if (m.topRow && overlap(s, m.topRow, 1)) p.push(`${s.id} overlaps the row above the table`);
    if (m.actions && overlap(s, m.actions, 1)) p.push(`${s.id} overlaps the action buttons`);
    if (m.bar && overlap(s, m.bar, 1)) p.push(`${s.id} is under the action bar`);
    if (s.x < 0 || s.x + s.width > m.vw) p.push(`${s.id} runs off the screen edge`);
    if (offScreen(s)) p.push(`${s.id} is off the screen without scrolling`);
  }
  for (let i = 0; i < m.seats.length; i++)
    for (let j = i + 1; j < m.seats.length; j++)
      if (overlap(m.seats[i], m.seats[j], 2)) p.push(`${m.seats[i].id} overlaps ${m.seats[j].id}`);
  for (const c of m.chips) {
    if (m.pot && overlap(c, m.pot, 1)) p.push(`${c.id} overlaps the pot`);
    for (const s of m.seats) if (overlap(c, s, 1)) p.push(`${c.id} overlaps ${s.id}`);
  }
  if (m.table && offScreen(m.table)) p.push('the table is off the screen without scrolling');
  if (m.hero) {
    if (offScreen(m.hero)) p.push('your seat is off the screen without scrolling');
    if (m.bar && overlap(m.hero, m.bar, 1)) p.push('your seat is under the action bar');
    if (m.table && overlap(m.hero, m.felt, 1)) p.push('your seat overlaps the felt');
    for (const s of m.seats) if (overlap(m.hero, s, 1)) p.push(`your seat overlaps ${s.id}`);
  }
  if (m.actions && offScreen(m.actions)) p.push('the action buttons are off the screen');
  if (m.actions && m.tabs && overlap(m.actions, m.tabs)) p.push('the action buttons are under the tab bar');

  const fmtBox = b => b ? `${Math.round(b.width)}x${Math.round(b.height)}@${Math.round(b.x)},${Math.round(b.y)}` : '-';
  console.log(`${label}: screen ${m.vw}x${m.vh}, page ${m.docW}x${m.docH}, table ${fmtBox(m.table)}, you ${fmtBox(m.hero)}, buttons ${fmtBox(m.actions)}${m.fit ? `\n    fit: ${m.fit}` : ''}${p.length ? `\n    ${p.join('\n    ')}` : ''}`);
  for (const x of p) problems.push(`${label}: ${x}`);
}

async function bots(vp, n, withRaise) {
  const label = `${vp.name}-bots${n}`;
  const { ctx, page } = await freshPage(vp);
  try {
    await openTab(page, 'Bots');
    await page.locator('[data-mode="bots"] button').filter({ hasText: new RegExp(`^${n}$`) }).click();
    await page.locator('button', { hasText: 'Start Playing' }).click();
    const fold = page.locator('[data-testid="main-action-buttons"]').locator('button', { hasText: 'Fold' });
    await fold.waitFor({ state: 'visible', timeout: 20_000 });
    await page.waitForFunction(() => !window.__POKER_STATE__?.botActing, null, { timeout: 20_000 });
    await page.waitForTimeout(900); // let chip-post / deal animations settle
    await check(page, label, 'bots', '[data-testid^="bot-seat-"]', '[data-testid^="bet-chip-"]');
    await shot(page, `${label}.png`);
    if (withRaise) {
      await page.locator('[data-testid="main-action-buttons"]').locator('button', { hasText: 'Raise' }).click();
      await page.waitForTimeout(400);
      const confirm = page.locator('[data-testid="raise-confirm"]');
      if (await confirm.count() && !(await confirm.isVisible())) problems.push(`${label}: the raise menu's confirm button is off the screen`);
      await shot(page, `${label}-raise-menu.png`);
    } else if (vp.name.startsWith('desktop')) {
      // Computer screens: the flop on the felt, for the board cards' size beside the bets and the pot.
      await page.locator('[data-testid="main-action-buttons"]').locator('button', { hasText: /^(Call|Check)/ }).first().click();
      await page.waitForFunction(() => ['flop', 'turn', 'river'].includes(window.__POKER_STATE__?.phase) && !window.__POKER_STATE__?.botActing, null, { timeout: 20_000 });
      await page.waitForTimeout(1200);
      await check(page, `${label}-flop`, 'bots', '[data-testid^="bot-seat-"]', '[data-testid^="bet-chip-"]');
      await shot(page, `${label}-flop.png`);
    }
  } catch (e) {
    problems.push(`${label}: could not capture (${e.message.split('\n')[0]})`);
    await shot(page, `${label}-error.png`).catch(() => {});
  }
  await ctx.close();
}

// The longest mid-hand spot (a river spot with action on every street): its
// "How the hand got here" box must leave the table and buttons on screen: phones
// start with its short version (the last street and your decision); a second
// shot shows every street after a tap on the pill.
async function trainerHistory(vp) {
  const label = `${vp.name}-trainer-history`;
  const { ctx, page } = await freshPage(vp);
  try {
    await page.evaluate(() => { window.__POKER_TEST_OVERRIDES__ = { ...(window.__POKER_TEST_OVERRIDES__ || {}), trainerSituation: 'rv-bluff-catch#0' }; });
    await openTab(page, 'Trainer');
    await page.locator('button', { hasText: 'Deal Hand' }).click();
    await page.locator('[data-mode="trainer"] [data-testid="main-action-buttons"]').waitFor({ state: 'visible', timeout: 20_000 });
    await page.waitForTimeout(1500);
    await check(page, label, 'trainer', '[data-testid="opp-seat"]', '[data-testid^="bet-chip-"]');
    await shot(page, `${label}.png`);
    const toggle = page.locator('[data-testid="spot-history-toggle"]');
    if (await toggle.isVisible()) {
      await toggle.click();
      await page.waitForTimeout(200);
      await shot(page, `${label}-full.png`);
    }
    // The review after a fold: the opponent's cards and the whole history.
    await page.locator('[data-testid="main-action-buttons"]').locator('button', { hasText: 'Fold' }).click();
    await page.locator('[data-testid="opp-hand"]').waitFor({ state: 'visible', timeout: 15_000 });
    await page.waitForTimeout(800);
    await page.locator('[data-testid="spot-review"]').screenshot({ path: path.join(OUT, `${label}-review.png`) });
    await page.locator('[data-testid="opp-hand"]').scrollIntoViewIfNeeded();
    await shot(page, `${label}-review-opp.png`);
  } catch (e) {
    problems.push(`${label}: could not capture (${e.message.split('\n')[0]})`);
    await shot(page, `${label}-error.png`).catch(() => {});
  }
  await ctx.close();
}

// A six-handed multiway spot (a bet and a call on the flop): every seat, the bet
// piles, the stacks strip and the history above the table must fit with the
// buttons; then the review with everyone's hands.
async function trainerMultiway(vp) {
  const label = `${vp.name}-trainer-multiway`;
  const { ctx, page } = await freshPage(vp);
  try {
    await page.evaluate(() => { window.__POKER_TEST_OVERRIDES__ = { ...(window.__POKER_TEST_OVERRIDES__ || {}), trainerSituation: 'mw-draw-bet-call#0', fastMultiway: true }; });
    await openTab(page, 'Trainer');
    await page.locator('button', { hasText: 'Deal Hand' }).click();
    await page.locator('[data-mode="trainer"] [data-testid="main-action-buttons"]').waitFor({ state: 'visible', timeout: 20_000 });
    await page.waitForTimeout(1500);
    await check(page, label, 'trainer', '[data-testid="poker-table"] [data-testid^="friends-seat-"]', '[data-testid^="friends-bet-"]');
    await shot(page, `${label}.png`);
    await page.locator('[data-mode="trainer"] [data-testid="main-action-buttons"]').locator('button', { hasText: 'Fold' }).click();
    await page.locator('[data-testid="others-hands"]').waitFor({ state: 'visible', timeout: 20_000 });
    await page.waitForTimeout(800);
    await shot(page, `${label}-review.png`);
    await page.locator('[data-testid="others-hands"]').scrollIntoViewIfNeeded();
    await shot(page, `${label}-review-hands.png`);
  } catch (e) {
    problems.push(`${label}: could not capture (${e.message.split('\n')[0]})`);
    await shot(page, `${label}-error.png`).catch(() => {});
  }
  await ctx.close();
}

async function trainer(vp) {
  const label = `${vp.name}-trainer`;
  const { ctx, page } = await freshPage(vp);
  try {
    await openTab(page, 'Trainer');
    await page.locator('button', { hasText: 'Deal Hand' }).click();
    await page.locator('[data-mode="trainer"] [data-testid="main-action-buttons"]').waitFor({ state: 'visible', timeout: 20_000 });
    await page.waitForTimeout(1500);
    await check(page, label, 'trainer', '[data-testid="opp-seat"]', '[data-testid^="bet-chip-"]');
    await shot(page, `${label}.png`);
  } catch (e) {
    problems.push(`${label}: could not capture (${e.message.split('\n')[0]})`);
    await shot(page, `${label}-error.png`).catch(() => {});
  }
  await ctx.close();
}

// Friends: a host and eight friends fill all nine seats (in tabs of one browser,
// over ?net=local), the host deals, and two players call.
async function friends(vp) {
  const label = `${vp.name}-friends9`;
  const ctx = await newContext(vp);
  const host = await ctx.newPage();
  watchErrors(host, label);
  try {
    await host.goto(`${BASE}/?net=local`, { waitUntil: 'networkidle' });
    await openTab(host, 'Friends');
    await host.getByTestId('friends-name').fill('Paul');
    await host.getByTestId('friends-host-btn').click();
    const code = (await host.getByTestId('friends-table-code').textContent()).trim();
    const names = ['Samantha', 'Jo', 'Alexander', 'Kim', 'Lee', 'Robin', 'Max', 'Chris'];
    const guests = [];
    for (const name of names) {
      const g = await ctx.newPage();
      await g.goto(`${BASE}/?net=local&table=${code}`);
      await g.getByTestId('friends-name').fill(name);
      await g.getByTestId('friends-join-btn').click();
      await g.getByTestId('friends-table-code').waitFor();
      // Seat buttons only (friends-sit-out is the sit-out link), then the buy-in if asked.
      await g.locator('[data-testid^="friends-sit-"]:not([data-testid="friends-sit-out"])').first().click();
      const dialog = g.getByTestId('friends-buyin-dialog');
      await g.getByTestId('friends-my-cards').or(dialog).first().waitFor();
      if (await dialog.isVisible()) await g.getByTestId('friends-buyin').click();
      await g.getByTestId('friends-my-cards').waitFor();
      guests.push(g);
    }
    await host.bringToFront();
    await host.getByTestId('friends-deal').click();
    await host.getByTestId('friends-my-cards').and(host.locator('[data-cards="2"]')).waitFor({ timeout: 10_000 });
    for (let calls = 0, step = 0; calls < 2 && step < 30; step++) {
      for (const p of [host, ...guests]) {
        const call = p.getByTestId('friends-screen').getByTestId('action-call');
        if (await call.isVisible()) { if (await call.click({ timeout: 1500 }).then(() => true, () => false)) calls++; break; }
      }
      await host.waitForTimeout(250);
    }
    await host.waitForTimeout(900);
    await check(host, label, 'friends', '[data-testid="poker-table"] [data-testid^="friends-seat-"]', '[data-testid^="friends-bet-"]');
    await shot(host, `${label}.png`);
    // The chat: a quick message and a long typed one from friends, then the
    // host's chat open. It must leave the host's cards and action bar clear.
    await guests[0].getByTestId('friends-chat-open').click();
    await guests[0].getByTestId('friends-chat-quick-nh').click();
    await guests[1].getByTestId('friends-chat-open').click();
    await guests[1].getByTestId('friends-chat-input').fill('That river was brutal, I really thought my flush was good there. Next one is mine though!');
    await guests[1].getByTestId('friends-chat-send').click();
    await host.bringToFront();
    // Each message pops up from its sender's avatar (and one from the host's own):
    // no bubble may cover a card, the action bar or another bubble.
    await host.getByTestId('friends-chat-open').click();
    await host.getByTestId('friends-chat-quick-gl').click();
    await host.getByTestId('friends-chat-close').click();
    await host.locator('[data-testid="friends-seat-bubble"][data-placed="true"]').nth(2).waitFor({ timeout: 5_000 }).catch(() => {});
    await host.waitForTimeout(450);
    const clash = await host.evaluate(() => {
      const box = (n) => n.getBoundingClientRect();
      const hit = (a, b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
      const bubbles = [...document.querySelectorAll('[data-testid="friends-seat-bubble"][data-placed="true"]')];
      const things = [...document.querySelectorAll('[data-card], [data-testid="action-bar"]')];
      const out = [`${bubbles.length} bubbles`];
      bubbles.forEach((b, i) => {
        const r = box(b);
        if (r.left < 0 || r.top < 0 || r.right > innerWidth || r.bottom > innerHeight) out.push(`bubble ${b.dataset.seat} runs off the screen`);
        things.forEach(t => { if (hit(r, box(t))) out.push(`bubble ${b.dataset.seat} covers ${t.dataset.testid || 'a card'}`); });
        bubbles.slice(i + 1).forEach(o => { if (hit(r, box(o))) out.push(`bubbles ${b.dataset.seat} and ${o.dataset.seat} overlap`); });
      });
      return out;
    });
    console.log(`${label} chat bubbles: ${clash.join('; ')}`);
    // A bubble with nowhere clear to go isn't shown (the message stays in the chat), so fewer than 3 is allowed.
    if (clash[0] === '0 bubbles') problems.push(`${label}: no chat bubbles showed`);
    clash.slice(1).forEach(c => problems.push(`${label}: ${c}`));
    await shot(host, `${label}-chat-bubble.png`);
    await host.getByTestId('friends-chat-open').click();
    await host.getByTestId('friends-chat-panel').waitFor();
    const box = (sel) => host.locator(sel).first().boundingBox();
    const panel = await box('[data-testid="friends-chat-panel"]');
    const vpH = host.viewportSize().height, vpW = host.viewportSize().width;
    for (const [what, sel] of [['your cards', '[data-testid="friends-my-cards"]'], ['the action bar', '[data-testid="action-bar"]']]) {
      const b = await box(sel);
      if (b && panel && panel.x < b.x + b.width && b.x < panel.x + panel.width && panel.y < b.y + b.height && b.y < panel.y + panel.height) {
        problems.push(`${label}: the open chat covers ${what}`);
      }
    }
    if (panel && (panel.y + panel.height > vpH + 1 || panel.x + panel.width > vpW + 1)) problems.push(`${label}: the open chat runs off the screen`);
    await shot(host, `${label}-chat.png`);
  } catch (e) {
    problems.push(`${label}: could not capture (${e.message.split('\n')[0]})`);
    await shot(host, `${label}-error.png`).catch(() => {});
  }
  await ctx.close();
}

// Host controls: the host taps a player's seat (just that player shows), then
// moves them (the empty seats say Move here). Panel and banner must fit the screen.
async function friendsHost(vp) {
  const label = `${vp.name}-friends-host`;
  const { ctx, page } = await freshPage(vp);
  const inView = async (sel, what) => {
    const b = await page.locator(sel).first().boundingBox();
    const { width, height } = page.viewportSize();
    if (!b) problems.push(`${label}: ${what} not on screen`);
    else if (b.x < -1 || b.y < -1 || b.x + b.width > width + 1 || b.y + b.height > height + 1) problems.push(`${label}: ${what} runs off the screen`);
  };
  try {
    await page.goto(`${BASE}/?net=local`, { waitUntil: 'networkidle' });
    await openTab(page, 'Friends');
    await page.getByTestId('friends-name').fill('Paul');
    await page.getByTestId('friends-host-btn').click();
    await page.getByTestId('friends-add-bot').click();
    await page.getByTestId('friends-add-bot').click();
    const seat = page.locator('[data-testid="poker-table"] [data-testid^="friends-seat-"][data-bot="true"]').first();
    await seat.waitFor();
    // Low on the seat (the stack), clear of the BOT ✕ tag at its top.
    const sb = await seat.boundingBox();
    await seat.click({ position: { x: sb.width / 2, y: sb.height - 6 } });
    await page.getByTestId('friends-host-panel').waitFor();
    await page.waitForTimeout(300);
    await inView('[data-testid="friends-host-set"]', 'the Set stack button');
    await inView('[data-testid="friends-host-move"]', 'the Move button');
    await shot(page, `${label}-player.png`);
    await page.getByTestId('friends-host-move').click();
    await page.getByTestId('friends-move-banner').waitFor();
    await inView('[data-testid="friends-move-banner"]', 'the move banner');
    if (!(await page.locator('[data-testid^="friends-move-to-"]').count())) problems.push(`${label}: no Move here seats`);
    await page.waitForTimeout(200);
    await shot(page, `${label}-move.png`);
  } catch (e) {
    problems.push(`${label}: could not capture (${e.message.split('\n')[0]})`);
    await shot(page, `${label}-error.png`).catch(() => {});
  }
  await ctx.close();
}

// The screens around the tables (Trainer start, Bots setup, Friends lobby,
// Review, Odds) on computer screens, where they sit in two columns.
async function screens(vp) {
  const label = `${vp.name}-screens`;
  const { ctx, page } = await freshPage(vp);
  try {
    for (const tab of ['Trainer', 'Bots', 'Friends', 'Review', 'Odds']) {
      // Odds lives in the Review tab.
      if (tab === 'Odds') await page.getByTestId('evaluator-mode-odds').click();
      else await openTab(page, tab);
      await page.waitForTimeout(400);
      await shot(page, `${label}-${tab.toLowerCase()}.png`);
    }
    const wide = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
    if (wide) problems.push(`${label}: the page scrolls sideways`);
  } catch (e) {
    problems.push(`${label}: could not capture (${e.message.split('\n')[0]})`);
    await shot(page, `${label}-error.png`).catch(() => {});
  }
  await ctx.close();
}

// Odds tab: your hand, a flop and an opponent's hand picked, a pot and a call
// typed in. Checks the page doesn't scroll sideways, the header's tabs clear the
// chip balance, and every player's box is on the screen; saves the screen at
// the pot odds and at the top of the page.
async function oddsTab(vp) {
  const label = `${vp.name}-odds`;
  const { ctx, page } = await freshPage(vp, false);
  try {
    await openTab(page, 'Review');
    await page.getByTestId('evaluator-mode-odds').click();
    const screen = page.locator('[data-mode="odds"]');
    for (const card of ['Ah', 'Kh', 'Qh', 'Jh', '2c']) await screen.getByTestId(`pick-${card}`).click();
    await screen.getByTestId('odds-slot-p1-0').click();
    for (const card of ['9c', '9d']) await screen.getByTestId(`pick-${card}`).click();
    await page.getByTestId('odds-pot').fill('150');
    await page.getByTestId('odds-call').fill('50');
    await page.getByTestId('odds-verdict').waitFor({ timeout: 10_000 });
    const m = await page.evaluate(() => {
      const box = el => { if (!el) return null; const r = el.getBoundingClientRect(); return r.width ? { x: r.x, y: r.y, w: r.width, h: r.height } : null; };
      const tabs = [...document.querySelectorAll('header button[aria-current], header button')].filter(b => /^(Review|Trainer|Bots|Friends)$/.test(b.textContent.trim()));
      const balance = [...document.querySelectorAll('header span')].find(s => /^\$[\d,.KMBT]+$/.test(s.textContent.trim()) && s.getBoundingClientRect().width);
      return {
        wide: document.documentElement.scrollWidth > window.innerWidth + 1,
        lastTab: box(tabs[tabs.length - 1]),
        balance: box(balance),
        players: [...document.querySelectorAll('[data-testid^="odds-player-"]')].map(box),
        width: window.innerWidth,
      };
    });
    if (m.wide) problems.push(`${label}: the page scrolls sideways`);
    if (m.lastTab && m.balance && m.lastTab.x + m.lastTab.w > m.balance.x) problems.push(`${label}: the header tabs run into the chip balance`);
    for (const [i, b] of m.players.entries()) {
      if (!b) problems.push(`${label}: player ${i} has no box`);
      else if (b.x < 0 || b.x + b.w > m.width) problems.push(`${label}: player ${i} runs off the screen`);
    }
    await shot(page, `${label}.png`);
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.waitForTimeout(200);
    await shot(page, `${label}-top.png`);
  } catch (e) {
    problems.push(`${label}: could not capture (${e.message.split('\n')[0]})`);
    await shot(page, `${label}-error.png`).catch(() => {});
  }
  await ctx.close();
}

for (const vp of VIEWPORTS) {
  if (ONLY && !ONLY.test(vp.name)) continue;
  if (vp.name.startsWith('desktop')) await screens(vp);
  if (MODES.includes('odds')) await oddsTab(vp);
  if (MODES.includes('trainer')) await trainer(vp);
  if (MODES.includes('trainer')) await trainerHistory(vp);
  if (MODES.includes('trainer')) await trainerMultiway(vp);
  if (MODES.includes('bots')) for (const n of (vp.name.startsWith('desktop') || vp.name === 'phone' ? [1, 3, 5] : [5])) await bots(vp, n, n === 5);
  if (MODES.includes('friends')) await friends(vp);
  if (MODES.includes('friends')) await friendsHost(vp);
}

// Level picker and a high-stakes table: a 12,000,000 bank opens the first four
// levels (Pros stays locked with its progress bar); then a 5-bot Sharks table
// on a 380px phone, where bots sit with 100,000,000 (the widest stack amounts).
async function sharks() {
  const vp = { name: 'phone380', width: 380, height: 740, phone: true };
  const label = 'phone380-sharks-bots5';
  const ctx = await newContext(vp);
  const page = await ctx.newPage();
  watchErrors(page, label);
  await page.addInitScript(() => {
    window.__POKER_TEST_OVERRIDES__ = { botCall: true, preflopFoldIndices: [0], botActionDelay: 50, nextHandDelay: 600000, botLevel: 'sharks', defaultBuyInBB: 100 };
    localStorage.setItem('poker-trainer-botpractice-chips', JSON.stringify({ player: 12_000_000 }));
  });
  try {
    await page.goto(BASE, { waitUntil: 'networkidle' });
    await openTab(page, 'Bots');
    await page.getByTestId('level-sharks').waitFor({ state: 'visible', timeout: 10_000 });
    await shot(page, 'phone380-level-picker.png');
    await page.locator('[data-mode="bots"] button').filter({ hasText: /^5$/ }).click();
    await page.locator('button', { hasText: 'Start Playing' }).click();
    await page.locator('[data-testid="main-action-buttons"]').locator('button', { hasText: 'Fold' }).waitFor({ state: 'visible', timeout: 20_000 });
    await page.waitForFunction(() => !window.__POKER_STATE__?.botActing, null, { timeout: 20_000 });
    await page.waitForTimeout(900);
    await check(page, label, 'bots', '[data-testid^="bot-seat-"]', '[data-testid^="bet-chip-"]');
    await shot(page, `${label}.png`);
  } catch (e) {
    problems.push(`${label}: could not capture (${e.message.split('\n')[0]})`);
    await shot(page, `${label}-error.png`).catch(() => {});
  }
  await ctx.close();
}
if (MODES.includes('bots') && (!ONLY || ONLY.test('phone380'))) await sharks();

// Sit & Go: the setup screen (entry, prizes, speed), a 5-bot tournament table
// (blinds and players left in the row above the table), and the finish screen
// after leaving, on a 380px phone, a phone held sideways and the desktop.
async function sitAndGo(vp) {
  const label = `${vp.name}-sng5`;
  const { ctx, page } = await freshPage(vp);
  try {
    await openTab(page, 'Bots');
    await page.getByTestId('mode-sng').click();
    await page.getByTestId('sng-bots-5').click();
    await page.getByTestId('sng-start').waitFor({ state: 'visible', timeout: 10_000 });
    await shot(page, `${label}-setup.png`);
    await page.getByTestId('sng-start').click();
    await page.locator('[data-testid="main-action-buttons"]').locator('button', { hasText: 'Fold' }).waitFor({ state: 'visible', timeout: 20_000 });
    await page.waitForFunction(() => !window.__POKER_STATE__?.botActing, null, { timeout: 20_000 });
    await page.waitForTimeout(900);
    await check(page, label, 'bots', '[data-testid^="bot-seat-"]', '[data-testid^="bet-chip-"]');
    await shot(page, `${label}.png`);
    await page.getByTestId('stand-up-btn').click();
    await page.getByTestId('leave-confirm').locator('button', { hasText: 'Leave the tournament' }).click();
    await page.getByTestId('sng-result').waitFor({ state: 'visible', timeout: 10_000 });
    await shot(page, `${label}-result.png`);
  } catch (e) {
    problems.push(`${label}: could not capture (${e.message.split('\n')[0]})`);
    await shot(page, `${label}-error.png`).catch(() => {});
  }
  await ctx.close();
}
if (MODES.includes('bots')) {
  for (const vp of [{ name: 'phone380', width: 380, height: 740, phone: true }, VIEWPORTS.find(v => v.name === 'phone-land'), VIEWPORTS.find(v => v.name === 'desktop')]) {
    if (!ONLY || ONLY.test(vp.name)) await sitAndGo(vp);
  }
}

// Evaluator, Set up a hand: a preflop decision with the answer shown, then the
// same hand on the flop. Checks nothing runs off the side of the screen.
async function evaluatorSpots(vp) {
  const label = `${vp.name}-evaluator-spot`;
  const { ctx, page } = await freshPage(vp, false);
  try {
    await openTab(page, 'Review');
    const ev = page.locator('[data-tool="spot"]');
    for (const c of ['As', 'Kd']) await ev.getByTestId(`pick-${c}`).click();
    await page.getByTestId('spot-move-amount').fill('2.5');
    await page.getByTestId('spot-move-raise').click();
    await page.getByTestId('spot-fold-to-me').click();
    await page.getByTestId('spot-show').click();
    await page.getByTestId('spot-best').waitFor({ timeout: 20_000 });
    const wide = () => page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
    if (await wide()) problems.push(`${label}: the page scrolls sideways (preflop)`);
    await page.getByTestId('spot-hero-turn').scrollIntoViewIfNeeded();
    await shot(page, `${label}-preflop.png`);
    await page.getByTestId('spot-chart').scrollIntoViewIfNeeded();
    await shot(page, `${label}-chart.png`);
    await page.getByTestId('spot-retry').click();
    await page.getByTestId('spot-guess-call').click();
    await page.getByTestId('spot-play-mine').click();
    for (const id of ['spot-move-fold', 'spot-move-fold']) await page.getByTestId(id).click();
    for (const c of ['Kc', '7d', '2h']) await ev.getByTestId(`pick-${c}`).click();
    await page.getByTestId('spot-move-check').click();
    await page.getByTestId('spot-show').click();
    await page.getByTestId('spot-best').waitFor({ timeout: 20_000 });
    if (await wide()) problems.push(`${label}: the page scrolls sideways (flop)`);
    await page.getByTestId('spot-advice').scrollIntoViewIfNeeded();
    await shot(page, `${label}-flop.png`);
    // The review of the hand: the preflop decision opened, with its odds.
    await page.getByTestId('review-decision-1').waitFor({ timeout: 20_000 });
    await page.locator('[data-testid="review-decision-1"]:not([data-tier=""])').waitFor({ timeout: 20_000 });
    await page.getByTestId('review-decision-1').click();
    await page.getByTestId('review-advice-1').scrollIntoViewIfNeeded();
    if (await wide()) problems.push(`${label}: the page scrolls sideways (review)`);
    await shot(page, `${label}-review.png`);
    await page.getByTestId('review-panel').scrollIntoViewIfNeeded();
    await page.evaluate(() => window.scrollBy(0, -80));
    await shot(page, `${label}-review-list.png`);
    // The same decision in Odds.
    await page.getByTestId('review-advice-1').getByTestId('spot-open-odds').click();
    await page.getByTestId('odds-verdict').waitFor({ timeout: 15_000 });
    if (await wide()) problems.push(`${label}: the page scrolls sideways (odds from review)`);
    await shot(page, `${label}-odds-from-review.png`);
    await page.getByTestId('evaluator-mode-spot').click();
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.waitForTimeout(200);
    await shot(page, `${label}-top.png`);
  } catch (e) {
    problems.push(`${label}: could not capture (${e.message.split('\n')[0]})`);
    await shot(page, `${label}-error.png`).catch(() => {});
  }
  await ctx.close();
}
if (!process.env.LAYOUT_MODES || MODES.includes('evaluator')) {
  for (const vp of [{ name: 'phone380', width: 380, height: 740, phone: true }, VIEWPORTS.find(v => v.name === 'phone-land'), VIEWPORTS.find(v => v.name === 'desktop')]) {
    if (!ONLY || ONLY.test(vp.name)) await evaluatorSpots(vp);
  }
}

// Item shop: a player who owns and wears a frame, a title, a table item and a
// card design. Shots of the profile menu, the shop (frames and cards) and a
// 5-bot table with your seat wearing them; checks the sheet fits the screen.
async function itemShop(vp) {
  const label = `${vp.name}-item-shop`;
  const ctx = await newContext(vp);
  const page = await ctx.newPage();
  watchErrors(page, label);
  await page.addInitScript(() => {
    window.__POKER_TEST_OVERRIDES__ = { botCall: true, preflopFoldIndices: [0], botActionDelay: 50, nextHandDelay: 600000 };
    localStorage.setItem('poker-trainer-botpractice-chips', JSON.stringify({ player: 100_000_000 }));
    localStorage.setItem('poker-trainer-botLevel', 'beginner');
    localStorage.setItem('poker-trainer-items', JSON.stringify({
      owned: ['frame-gold', 'frame-neon', 'title-shark', 'table-cocktail', 'cards-neon', 'cards-emerald', 'felt-blue'],
      equipped: { frame: 'frame-neon', title: 'title-shark', table: 'table-cocktail', cards: 'cards-neon', felt: 'felt-blue' },
    }));
  });
  try {
    await page.goto(BASE, { waitUntil: 'networkidle' });
    const wide = () => page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
    await page.getByRole('button', { name: 'Profile' }).click();
    await page.getByTestId('open-item-shop').waitFor();
    await shot(page, `${label}-profile.png`);
    await page.getByTestId('open-item-shop').click();
    await page.getByTestId('item-shop').waitFor();
    for (const kind of ['frame', 'title', 'table', 'cards', 'felt']) {
      await page.getByTestId(`item-kind-${kind}`).click();
      await page.waitForTimeout(150);
      const box = await page.getByTestId('chip-shop').locator('> div').boundingBox();
      if (box && (box.x < 0 || box.x + box.width > vp.width + 1)) problems.push(`${label}: the shop runs off the side of the screen`);
      if (await wide()) problems.push(`${label}: the page scrolls sideways (shop ${kind})`);
      await shot(page, `${label}-${kind}.png`);
      // The kind tabs fit on one row (five of them on a phone).
      const tabs = await page.locator('[data-testid^="item-kind-"]').evaluateAll(els => els.map(e => ({ top: e.getBoundingClientRect().top, over: e.scrollWidth > e.clientWidth + 1 })));
      if (new Set(tabs.map(t => Math.round(t.top))).size > 1 || tabs.some(t => t.over)) problems.push(`${label}: the shop's kind tabs don't fit on one row`);
    }
    // Scrolled to the bottom of the list, Done must still be on screen.
    await page.getByTestId('chip-shop-body').evaluate((el) => { el.scrollTop = el.scrollHeight; });
    await page.waitForTimeout(150);
    const done = await page.getByTestId('chip-shop-close').boundingBox();
    if (!done || done.y < 0 || done.y + done.height > vp.height) problems.push(`${label}: the shop's Done button is off the screen`);
    await shot(page, `${label}-scrolled.png`);
    await page.getByTestId('chip-shop-close').click();
    // The SE with both of Safari's bars is only here for the shop sheet: the
    // tables are checked at the standard sizes above.
    if (vp.name === 'phone-se-bars') { await ctx.close(); return; }
    await openTab(page, 'Bots');
    await page.locator('[data-mode="bots"] button').filter({ hasText: /^5$/ }).click();
    await page.locator('button', { hasText: 'Start Playing' }).click();
    const fold = page.locator('[data-testid="main-action-buttons"]').locator('button', { hasText: 'Fold' });
    await fold.waitFor({ state: 'visible', timeout: 20_000 });
    await page.waitForFunction(() => !window.__POKER_STATE__?.botActing, null, { timeout: 20_000 });
    await page.waitForTimeout(900);
    await check(page, `${label}-bots5`, 'bots', '[data-testid^="bot-seat-"]', '[data-testid^="bet-chip-"]');
    if (await page.locator('[data-mode="bots"] [data-testid="poker-table"][data-felt="felt-blue"]').count() !== 1) problems.push(`${label}: the Bots table isn't on the blue felt`);
    await shot(page, `${label}-bots5.png`);
  } catch (e) {
    problems.push(`${label}: could not capture (${e.message.split('\n')[0]})`);
    await shot(page, `${label}-error.png`).catch(() => {});
  }
  await ctx.close();
}
// Every card design on the Review tab (its card picker shows the whole deck,
// your hand and a board), to check each design's faces read well.
async function cardDesigns(vp) {
  const designs = ['cards-classic-blue', 'cards-crimson', 'cards-mint', 'cards-rose', 'cards-emerald', 'cards-coral', 'cards-four-color', 'cards-lavender', 'cards-midnight', 'cards-sunset', 'cards-forest', 'cards-royal', 'cards-arctic', 'cards-cosmos', 'cards-ocean', 'cards-aurora', 'cards-obsidian', 'cards-ember', 'cards-gold', 'cards-deep-sea', 'cards-platinum', 'cards-neon'];
  const ctx = await newContext(vp);
  const page = await ctx.newPage();
  watchErrors(page, `${vp.name}-card-designs`);
  try {
    for (const id of designs) {
      await page.addInitScript((id) => {
        window.__POKER_TEST_OVERRIDES__ = { botCall: true, botActionDelay: 50, nextHandDelay: 600000 };
        localStorage.setItem('poker-trainer-botpractice-chips', JSON.stringify({ player: 1_000_000 }));
        localStorage.setItem('poker-trainer-botLevel', 'beginner');
        localStorage.setItem('poker-trainer-tab', 'evaluator');
        localStorage.setItem('poker-trainer-items', JSON.stringify({ owned: [id], equipped: { cards: id } }));
      }, id);
      await page.goto(BASE, { waitUntil: 'networkidle' });
      // Hand strength: your two cards and a five-card board, every suit.
      await page.getByTestId('evaluator-mode-strength').click();
      const ev = page.locator('[data-mode="evaluator"]');
      for (const c of ['As', 'Kh', 'Qd', 'Jc', 'Th', '9s', '2d']) await ev.locator(`[data-tool="strength"] [data-testid="pick-${c}"]`).click();
      await page.locator('[data-face-up="true"]').nth(6).waitFor({ timeout: 10_000 });
      const plain = await page.locator('[data-mode="evaluator"]:not([hidden]) [data-face-up="true"]:not([data-design])').count();
      if (plain) problems.push(`${vp.name}-card-designs: ${plain} card(s) without the ${id} design`);
      await shot(page, `${vp.name}-card-design-${id.slice(6)}.png`);
      // Dealt at a 5-bot table: your cards, the bots' backs, then the flop.
      await openTab(page, 'Bots');
      await page.locator('[data-mode="bots"] button').filter({ hasText: /^5$/ }).click();
      await page.locator('button', { hasText: 'Start Playing' }).click();
      const call = page.locator('[data-testid="main-action-buttons"]').locator('button', { hasText: /Call|Check/ }).first();
      await call.waitFor({ state: 'visible', timeout: 20_000 });
      await page.waitForFunction(() => !window.__POKER_STATE__?.botActing, null, { timeout: 20_000 });
      await page.waitForTimeout(600);
      await call.click();
      await page.waitForFunction(() => window.__POKER_STATE__?.phase && !['preflop', 'setup'].includes(window.__POKER_STATE__.phase), null, { timeout: 20_000 }).catch(() => {});
      await page.waitForTimeout(1500);
      const plainAtTable = await page.locator('[data-mode="bots"] [data-face-up="true"]:not([data-design])').count();
      if (plainAtTable) problems.push(`${vp.name}-card-designs: ${plainAtTable} card(s) at the table without the ${id} design`);
      await shot(page, `${vp.name}-card-design-${id.slice(6)}-table.png`);
    }
  } catch (e) {
    problems.push(`${vp.name}-card-designs: could not capture (${e.message.split('\n')[0]})`);
  }
  await ctx.close();
}
if (!process.env.LAYOUT_MODES || MODES.includes('shop')) {
  for (const vp of [{ name: 'phone380', width: 380, height: 740, phone: true }, VIEWPORTS.find(v => v.name === 'desktop')]) {
    if (!ONLY || ONLY.test(vp.name)) await cardDesigns(vp);
  }
}
// Every felt with a design, at a 5-bot table after the flop: the cards, chips
// and bets must still read cleanly on the pattern.
async function feltDesigns(vp) {
  const felts = ['felt-pinstripe', 'felt-argyle', 'felt-tartan', 'felt-ripple', 'felt-sunburst', 'felt-galaxy', 'felt-northern-lights', 'felt-deep-sea', 'felt-lava', 'felt-rose-nebula', 'felt-fireflies', 'felt-frost', 'felt-twilight'];
  const ctx = await newContext(vp);
  const page = await ctx.newPage();
  watchErrors(page, `${vp.name}-felt-designs`);
  try {
    for (const id of felts) {
      await page.addInitScript((id) => {
        window.__POKER_TEST_OVERRIDES__ = { botCall: true, botActionDelay: 50, nextHandDelay: 600000 };
        localStorage.setItem('poker-trainer-botpractice-chips', JSON.stringify({ player: 1_000_000 }));
        localStorage.setItem('poker-trainer-botLevel', 'beginner');
        localStorage.setItem('poker-trainer-tab', 'bots');
        localStorage.setItem('poker-trainer-items', JSON.stringify({ owned: [id], equipped: { felt: id } }));
      }, id);
      await page.goto(BASE, { waitUntil: 'networkidle' });
      await page.locator('[data-mode="bots"] button').filter({ hasText: /^5$/ }).click();
      await page.locator('button', { hasText: 'Start Playing' }).click();
      const call = page.locator('[data-testid="main-action-buttons"]').locator('button', { hasText: /Call|Check/ }).first();
      await call.waitFor({ state: 'visible', timeout: 20_000 });
      await page.waitForFunction(() => !window.__POKER_STATE__?.botActing, null, { timeout: 20_000 });
      await call.click();
      await page.waitForFunction(() => window.__POKER_STATE__?.phase && !['preflop', 'setup'].includes(window.__POKER_STATE__.phase), null, { timeout: 20_000 }).catch(() => {});
      await page.waitForTimeout(1500);
      if (await page.locator(`[data-mode="bots"] [data-testid="poker-table"][data-felt="${id}"]`).count() !== 1) problems.push(`${vp.name}-felt-designs: the table isn't on ${id}`);
      await shot(page, `${vp.name}-felt-${id.slice(5)}-table.png`);
    }
  } catch (e) {
    problems.push(`${vp.name}-felt-designs: could not capture (${e.message.split('\n')[0]})`);
  }
  await ctx.close();
}
if (!process.env.LAYOUT_MODES || MODES.includes('shop')) {
  for (const vp of [{ name: 'phone380', width: 380, height: 740, phone: true }, VIEWPORTS.find(v => v.name === 'desktop')]) {
    if (!ONLY || ONLY.test(vp.name)) await feltDesigns(vp);
  }
}
if (!process.env.LAYOUT_MODES || MODES.includes('shop')) {
  // phone-se-bars: an iPhone SE with Safari's address and tool bars both showing.
  for (const vp of [{ name: 'phone380', width: 380, height: 740, phone: true }, VIEWPORTS.find(v => v.name === 'phone-se'), { name: 'phone-se-bars', width: 375, height: 553, phone: true }, VIEWPORTS.find(v => v.name === 'phone-land'), VIEWPORTS.find(v => v.name === 'desktop')]) {
    if (!ONLY || ONLY.test(vp.name)) await itemShop(vp);
  }
}

// New screens from the feature build: the welcome, Help, Settings, Your data,
// Review → Charts and the invite arrival screen. Each sheet must fit the
// screen with its Done button showing, and no page may scroll sideways.
async function newScreens(vp) {
  const label = `${vp.name}-screens`;
  const ctx = await newContext(vp);
  const page = await ctx.newPage();
  watchErrors(page, label);
  const wide = () => page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
  const fits = async (testId, name) => {
    const el = page.getByTestId(testId);
    await el.waitFor({ state: 'visible', timeout: 10_000 });
    const box = await el.boundingBox();
    if (!box || box.y < -1 || box.y + box.height > vp.height + 1 || box.x < -1 || box.x + box.width > vp.width + 1) problems.push(`${label}: ${name} doesn't fit the screen`);
    const done = await page.getByTestId(`${testId}-close`).boundingBox().catch(() => null);
    if (done && (done.y < 0 || done.y + done.height > vp.height)) problems.push(`${label}: ${name}'s Done button is off the screen`);
    if (await wide()) problems.push(`${label}: the page scrolls sideways (${name})`);
    await shot(page, `${label}-${name}.png`);
  };
  try {
    await page.addInitScript(() => { window.__POKER_TEST_OVERRIDES__ = { welcome: true }; });
    await page.goto(BASE, { waitUntil: 'networkidle' });
    await fits('welcome-sheet', 'welcome');
    await page.getByTestId('welcome-rules').click();
    await page.getByTestId('open-help').click();
    await fits('help-sheet', 'help');
    await page.getByTestId('help-section-rankings').click();
    await fits('help-sheet', 'help-rankings');
    await page.getByTestId('help-sheet-close').click();
    await page.getByRole('button', { name: 'Profile' }).click();
    await page.getByTestId('profile-open-settings').click();
    await fits('settings-sheet', 'settings');
    await page.getByTestId('settings-sheet-close').click();
    await page.getByRole('button', { name: 'Profile' }).click();
    await page.getByTestId('profile-open-data').click();
    await fits('your-data', 'your-data');
    await page.getByTestId('your-data-close').click();
    await openTab(page, 'Review');
    await page.getByTestId('evaluator-mode-charts').click();
    await page.getByTestId('chart-grid').waitFor();
    if (await wide()) problems.push(`${label}: the page scrolls sideways (charts)`);
    await shot(page, `${label}-charts.png`);
    await page.goto(`${BASE}/?net=local&table=QWXYZ`, { waitUntil: 'networkidle' });
    await page.getByTestId('friends-invite-card').waitFor();
    // No table QWXYZ is open, so the card says so in place of Join (the invite
    // asks the server first); that note must be on the screen.
    const gone = page.getByTestId('friends-invite-gone');
    await gone.waitFor({ timeout: 10_000 });
    const note = await gone.boundingBox();
    if (!note || note.y + note.height > vp.height) problems.push(`${label}: the invite's closed-table note is below the fold`);
    if (await wide()) problems.push(`${label}: the page scrolls sideways (invite)`);
    await shot(page, `${label}-invite.png`);
    await page.goto(`${BASE}/privacy`, { waitUntil: 'networkidle' });
    await shot(page, `${label}-privacy.png`);
    await page.goto(`${BASE}/nope`, { waitUntil: 'networkidle' });
    await shot(page, `${label}-404.png`);
  } catch (e) {
    problems.push(`${label}: could not capture (${e.message.split('\n')[0]})`);
  }
  await ctx.close();
}
if (!process.env.LAYOUT_MODES || MODES.includes('screens')) {
  for (const vp of [{ name: 'phone380', width: 380, height: 740, phone: true }, { name: 'phone-se-bars', width: 375, height: 553, phone: true }, VIEWPORTS.find(v => v.name === 'phone-land'), VIEWPORTS.find(v => v.name === 'desktop')]) {
    if (!ONLY || ONLY.test(vp.name)) await newScreens(vp);
  }
}

await browser.close();
if (problems.length) {
  console.log(`\n${problems.length} layout problem(s):\n  ` + problems.join('\n  '));
  process.exit(1);
}
console.log('\nNo layout problems found.');
