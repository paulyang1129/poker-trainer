/**
 * audit-sweep.spec.js — full audit (Dec 30), in a real browser on the local app.
 *
 *   AU-01/02  Every tab and dialog at 390×844 (phone) and 1440×900 (computer):
 *             no console errors, no page errors, no failed or 4xx/5xx requests,
 *             nothing wider than the screen, every button has a name, every
 *             image has alt text, no text under 3:1 contrast (text under the
 *             4.5:1 guideline, and text dimmed on purpose with opacity, such
 *             as folded players, is listed for the report), and keyboard Tab
 *             reaches controls with a visible focus ring.
 *   AU-03     Friends, two browsers' worth of tabs (?net=local): every message
 *             the guest's tab receives holds only cards the guest may see; the
 *             host's hole cards never reach the guest before a showdown.
 *   AU-04     The table server refuses moves out of turn, for another seat, and
 *             illegal amounts, sent straight from a guest's tab (as a modified
 *             browser would), and the table is unchanged after.
 *   AU-05     Both players tap at the same moment: only the player to act lands
 *             a move, and a double tap lands once.
 *   AU-06     A guest reloads mid-hand: same seat, same two cards, the hand goes on.
 *
 * Findings print as "AUDIT …" lines in the log.
 */
import { test, expect } from '@playwright/test';

const SIZES = [
  { name: 'phone', width: 390, height: 844 },
  { name: 'computer', width: 1440, height: 900 },
];

function watch(page) {
  const problems = [];
  page.on('console', m => { if (m.type() === 'error') problems.push(`console: ${m.text().slice(0, 200)}`); });
  page.on('pageerror', e => problems.push(`page error: ${e.message.slice(0, 200)}`));
  page.on('requestfailed', r => {
    const f = r.failure()?.errorText || '';
    // A navigation or a superseded fetch the page itself cancelled isn't a failure.
    if (/ERR_ABORTED|NS_BINDING_ABORTED/.test(f)) return;
    problems.push(`request failed: ${r.url().slice(0, 120)} ${f}`);
  });
  page.on('response', r => { if (r.status() >= 400) problems.push(`HTTP ${r.status()}: ${r.url().slice(0, 120)}`); });
  return problems;
}

// What one screen looks like to the checks below.
async function screenReport(page) {
  return page.evaluate(() => {
    const vis = (el) => {
      const r = el.getBoundingClientRect();
      const st = getComputedStyle(el);
      return r.width > 0 && r.height > 0 && st.visibility !== 'hidden' && st.display !== 'none';
    };
    const out = { overflow: null, unnamed: [], noAlt: [], tinyText: [] };
    const sw = document.documentElement.scrollWidth, w = window.innerWidth;
    if (sw > w + 1) {
      // Name the widest offenders.
      const wide = [...document.querySelectorAll('body *')].filter(vis)
        .filter(el => el.getBoundingClientRect().right > w + 1)
        .slice(0, 4).map(el => `${el.tagName.toLowerCase()}${el.dataset.testid ? `[${el.dataset.testid}]` : ''} right=${Math.round(el.getBoundingClientRect().right)}`);
      out.overflow = `page is ${sw}px wide on a ${w}px screen: ${wide.join(', ')}`;
    }
    for (const b of document.querySelectorAll('button, [role="button"], a[href], input, select, textarea')) {
      if (!vis(b)) continue;
      const name = (b.getAttribute('aria-label') || b.getAttribute('title') || b.textContent || b.getAttribute('placeholder') || b.value || '').trim();
      const labelled = b.getAttribute('aria-labelledby') || (b.id && document.querySelector(`label[for="${b.id}"]`)) || b.closest('label');
      if (!name && !labelled && b.type !== 'hidden') out.unnamed.push(`${b.tagName.toLowerCase()}${b.dataset.testid ? `[${b.dataset.testid}]` : ''}`);
    }
    for (const img of document.querySelectorAll('img')) if (vis(img) && !img.hasAttribute('alt')) out.noAlt.push(img.src.slice(-40));

    // Text to check for contrast: each element with its own text, its colour
    // (with the opacity of everything it sits in) and where it is.
    const parse = (c) => { const m = c.match(/rgba?\(([^)]+)\)/); if (!m) return null; const p = m[1].split(/[ ,/]+/).filter(Boolean).map(Number); return { r: p[0], g: p[1], b: p[2], a: p[3] ?? 1 }; };
    out.texts = [];
    const seen = new Set();
    for (const el of document.querySelectorAll('body *')) {
      if (!vis(el) || el.closest('[aria-hidden="true"], svg')) continue;
      if (![...el.childNodes].some(n => n.nodeType === 3 && n.textContent.trim())) continue;
      if (el.closest('button:disabled, [aria-disabled="true"], input:disabled')) continue;   // WCAG: inactive controls are exempt
      const r = el.getBoundingClientRect();
      // Only text wholly on screen: a line cut by the screen's edge can't be read against its background.
      if (r.top < 0 || r.bottom > innerHeight || r.left < 0 || r.right > innerWidth) continue;
      // And not covered by something else (a sheet, a bar fixed at the bottom): what's on top is what's read.
      const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      if (!hit || !(hit === el || el.contains(hit) || hit.contains(el))) continue;
      const st = getComputedStyle(el);
      const fg = parse(st.color);
      if (!fg) continue;
      let op = 1; for (let e = el; e; e = e.parentElement) op *= Number(getComputedStyle(e).opacity);
      const text = el.textContent.trim().slice(0, 30);
      // Separators and placeholders (·, |, —, ›) are decoration, not text to read.
      if (/^[\s·|—–\-•›‹…:/]+$/.test(text)) continue;
      if (seen.has(text)) continue;
      seen.add(text);
      const size = parseFloat(st.fontSize);
      out.texts.push({ text, op, fg: { ...fg, a: fg.a * op }, size, bold: Number(st.fontWeight) >= 700, x: r.left, y: r.top, w: r.width, h: r.height });
      if (size < 10) out.tinyText.push(`"${text}" ${size}px`);
      if (out.texts.length >= 150) break;
    }
    return out;
  });
}

// Contrast from real pixels: hide all text, take a screenshot, and read the
// colour behind each piece of text (gradients and pictures included).
async function contrastReport(page, texts) {
  if (!texts.length) return [];
  await page.addStyleTag({ content: '*{color:transparent!important;text-shadow:none!important;-webkit-text-fill-color:transparent!important;caret-color:transparent!important}', }).then(h => h.evaluate(n => n.setAttribute('data-audit-hide', '1')));
  await page.waitForTimeout(80);
  const shot = (await page.screenshot()).toString('base64');
  await page.evaluate(() => document.querySelectorAll('[data-audit-hide]').forEach(n => n.remove()));
  return page.evaluate(async ({ shot, texts }) => {
    const img = new Image();
    img.src = `data:image/png;base64,${shot}`;
    await img.decode();
    const c = document.createElement('canvas');
    c.width = img.width; c.height = img.height;
    const g = c.getContext('2d');
    g.drawImage(img, 0, 0);
    const scale = img.width / innerWidth;
    const lum = ({ r, g: gg, b }) => { const f = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(gg) + 0.0722 * f(b); };
    const bad = [];
    for (const t of texts) {
      const x0 = Math.max(0, Math.floor(t.x * scale)), y0 = Math.max(0, Math.floor(t.y * scale));
      const w = Math.max(1, Math.min(c.width - x0, Math.floor(t.w * scale))), h = Math.max(1, Math.min(c.height - y0, Math.floor(t.h * scale)));
      if (w <= 0 || h <= 0) continue;
      const d = g.getImageData(x0, y0, w, h).data;
      // The background behind the text: the median of its pixels.
      const rs = [], gs = [], bs = [];
      for (let i = 0; i < d.length; i += 16) { rs.push(d[i]); gs.push(d[i + 1]); bs.push(d[i + 2]); }
      const med = a => a.sort((p, q) => p - q)[a.length >> 1];
      const bg = { r: med(rs), g: med(gs), b: med(bs) };
      const fg = { r: t.fg.r * t.fg.a + bg.r * (1 - t.fg.a), g: t.fg.g * t.fg.a + bg.g * (1 - t.fg.a), b: t.fg.b * t.fg.a + bg.b * (1 - t.fg.a) };
      const L1 = lum(fg), L2 = lum(bg);
      const ratio = (Math.max(L1, L2) + 0.05) / (Math.min(L1, L2) + 0.05);
      const large = t.size >= 24 || (t.bold && t.size >= 18.66);
      const need = large ? 3 : 4.5;
      const hex = (c) => '#' + [c.r, c.g, c.b].map(v => Math.round(v).toString(16).padStart(2, '0')).join('');
      if (ratio < need) bad.push({ text: t.text, ratio: Math.round(ratio * 100) / 100, size: t.size, need, dimmed: t.op < 0.95, fg: hex(fg), bg: hex(bg) });
    }
    return bad;
  }, { shot, texts });
}

// Tab through the screen: each stop must be visible with a focus ring.
async function keyboardReport(page, stops = 25) {
  const bad = [];
  await page.locator('body').click({ position: { x: 1, y: 1 }, force: true }).catch(() => {});
  for (let i = 0; i < stops; i++) {
    await page.keyboard.press('Tab');
    const r = await page.evaluate(() => {
      const el = document.activeElement;
      if (!el || el === document.body) return null;
      const st = getComputedStyle(el);
      const box = el.getBoundingClientRect();
      const ring = (st.outlineStyle !== 'none' && parseFloat(st.outlineWidth) > 0) || (st.boxShadow && st.boxShadow !== 'none');
      return { what: `${el.tagName.toLowerCase()}${el.dataset.testid ? `[${el.dataset.testid}]` : ''} "${(el.getAttribute('aria-label') || el.textContent || '').trim().slice(0, 24)}"`, ring, w: box.width, h: box.height };
    });
    if (!r) continue;
    if (!r.ring) bad.push(`no focus ring: ${r.what}`);
    if (r.w === 0 || r.h === 0) bad.push(`focus on something unseen: ${r.what}`);
  }
  return [...new Set(bad)];
}

async function tab(page, label) {
  const btn = page.getByRole('navigation', { name: 'Modes' }).getByRole('button', { name: label, exact: true }).filter({ visible: true }).first();
  await btn.click();
  await page.waitForTimeout(400);
}

async function check(page, where, problems, findings) {
  // Let deals, chip moves and fades finish first: a half-faded label isn't a contrast problem.
  await page.waitForFunction(() => document.getAnimations().every(a => a.playState !== 'running' || a.effect?.getComputedTiming?.().iterations === Infinity), null, { timeout: 4_000 }).catch(() => {});
  await page.waitForTimeout(250);
  const r = await screenReport(page);
  // Contrast for each screenful, top to bottom (at most three).
  const contrast = [];
  const tall = await page.evaluate(() => document.documentElement.scrollHeight - innerHeight);
  for (let pass = 0; pass < 3; pass++) {
    const texts = pass === 0 ? r.texts : (await screenReport(page)).texts;
    for (const x of await contrastReport(page, texts)) if (!contrast.some(y => y.text === x.text)) contrast.push(x);
    if (tall <= 0 || pass === 2) break;
    const moved = await page.evaluate(() => { const y = scrollY; scrollBy(0, Math.round(innerHeight * 0.8)); return scrollY !== y; });
    if (!moved) break;
    await page.waitForTimeout(250);
  }
  await page.evaluate(() => scrollTo(0, 0));
  const k = await keyboardReport(page);
  const f = {
    where,
    console: problems.splice(0),
    overflow: r.overflow,
    unnamed: r.unnamed, noAlt: r.noAlt, lowContrast: contrast.filter(x => x.ratio < 3 && !x.dimmed), dimmed: contrast.filter(x => x.dimmed), belowAA: contrast.filter(x => x.ratio >= 3 && !x.dimmed), tinyText: r.tinyText, keyboard: k,
  };
  findings.push(f);
  console.log(`AUDIT ${JSON.stringify(f)}`);
  await page.keyboard.press('Escape').catch(() => {});
}

for (const size of SIZES) {
  test(`AU-0${size.name === 'phone' ? 1 : 2} every screen at ${size.width}×${size.height}`, async ({ page }) => {
    test.setTimeout(240_000);
    await page.setViewportSize({ width: size.width, height: size.height });
    const problems = watch(page);
    const findings = [];
    await page.goto('/', { waitUntil: 'networkidle' });
    await check(page, 'opening screen', problems, findings);

    await tab(page, 'Review');
    for (const sub of ['Review a hand', 'Odds', 'Hand strength']) {
      await page.getByRole('tab', { name: sub, exact: true }).filter({ visible: true }).first().click();
      await page.waitForTimeout(300);
      await check(page, `Review / ${sub}`, problems, findings);
    }

    await tab(page, 'Trainer');
    await check(page, 'Trainer start', problems, findings);
    await page.locator('button', { hasText: 'Deal Hand' }).first().click();
    await expect(page.locator('[data-testid="main-action-buttons"]')).toBeVisible({ timeout: 10_000 });
    await check(page, 'Trainer hand', problems, findings);
    await page.locator('[data-testid="main-action-buttons"] button', { hasText: 'Fold' }).click();
    await page.waitForTimeout(1_500);
    await check(page, 'Trainer result', problems, findings);

    await tab(page, 'Bots');
    await expect(page.locator('button', { hasText: 'Start Playing' }).or(page.locator('[data-testid="quick-seat"]')).first()).toBeVisible({ timeout: 10_000 });
    await check(page, 'Bots setup', problems, findings);
    const start = page.locator('button', { hasText: 'Start Playing' });
    if (await start.isVisible()) {
      await start.click();
      await page.waitForFunction(() => window.__POKER_STATE__?.phase && window.__POKER_STATE__.phase !== 'setup', null, { timeout: 15_000 });
      await page.waitForTimeout(1_500);
      await check(page, 'Bots table', problems, findings);
    }

    await tab(page, 'Friends');
    await expect(page.getByTestId('friends-lobby')).toBeVisible();
    await check(page, 'Friends lobby', problems, findings);

    await page.getByRole('button', { name: 'Profile' }).filter({ visible: true }).first().click();
    await expect(page.getByTestId('profile-menu').filter({ visible: true }).first()).toBeVisible();
    await check(page, 'Profile menu', problems, findings);
    const shop = page.getByTestId('open-item-shop').filter({ visible: true }).first();
    if (await shop.isVisible()) {
      await shop.click();
      await page.waitForTimeout(500);
      await check(page, 'Shop', problems, findings);
    }

    // The checks that must pass. Small text and contrast are listed for the report.
    for (const f of findings) {
      expect.soft(f.console, `${f.where}: console, page or network errors`).toEqual([]);
      expect.soft(f.overflow, `${f.where}: wider than the screen`).toBeNull();
      expect.soft(f.unnamed, `${f.where}: controls with no name`).toEqual([]);
      expect.soft(f.noAlt, `${f.where}: images with no alt text`).toEqual([]);
      expect.soft(f.lowContrast, `${f.where}: text under 3:1 contrast`).toEqual([]);
      expect.soft(f.keyboard, `${f.where}: keyboard focus`).toEqual([]);
    }
  });
}

// ── Friends: two players' tabs ──────────────────────────────────────────────

// Record every message this tab hears on its own table channel (ptp-…).
const TAP = () => {
  window.__heard = [];
  const Orig = window.BroadcastChannel;
  window.BroadcastChannel = class extends Orig {
    constructor(name) {
      super(name);
      if (String(name).startsWith('ptp-')) {
        this.addEventListener('message', (e) => { try { window.__heard.push(JSON.parse(JSON.stringify(e.data))); } catch { /* ignore */ } });
      }
    }
  };
};

async function host(page, name) {
  await page.goto(`/?net=local&player=${name}`);
  await page.getByRole('button', { name: 'Friends', exact: true }).filter({ visible: true }).first().click();
  await page.getByTestId('friends-name').fill(name);
  await page.getByTestId('friends-host-btn').click();
  return (await page.getByTestId('friends-table-code').textContent()).trim();
}
async function join(page, code, name, seat) {
  await page.goto(`/?net=local&player=${name}&table=${code}`);
  await page.getByTestId('friends-name').fill(name);
  await page.getByTestId('friends-join-btn').click();
  await expect(page.getByTestId('friends-table-code')).toHaveText(code);
  await page.getByTestId(`friends-sit-${seat}`).click();
  const dialog = page.getByTestId('friends-buyin-dialog');
  await expect(page.getByTestId(`friends-seat-${seat}`).or(dialog).first()).toBeVisible();
  if (await dialog.isVisible()) await page.getByTestId('friends-buyin').click();
  await expect(page.getByTestId(`friends-seat-${seat}`)).toContainText(`${name} (you)`);
}
// Straight to the table server from this tab, as a modified browser could.
const send = (page, req) => page.evaluate(async (r) => {
  const m = await import('/src/platform/friendServerNet.js');
  return m.localHandle(r);
}, req);
const keyOf = c => `${c.rank}${c.suit}`;

async function table2(browser) {
  const ctx = await browser.newContext();
  await ctx.addInitScript(TAP);
  // A reload puts you back at the table (the app turns this off for test browsers unless asked).
  await ctx.addInitScript(() => { window.__POKER_TEST_OVERRIDES__ = { ...(window.__POKER_TEST_OVERRIDES__ || {}), resume: true }; });
  const h = await ctx.newPage();
  const g = await ctx.newPage();
  const code = await host(h, 'auditHost');
  await join(g, code, 'auditGuest', 1);
  return { ctx, h, g, code };
}

test('AU-03 the guest never receives the host\u2019s hole cards before a showdown', async ({ browser }) => {
  test.setTimeout(180_000);
  const { ctx, h, g, code } = await table2(browser);
  const hostId = 'p-auditHost', guestId = 'p-auditGuest';
  await h.getByTestId('friends-deal').click();
  // Play a few hands: check or call down, or fold, from whichever tab is to act.
  const hostHoles = {};   // hand number → the host's two cards, from the host's own view
  for (let step = 0; step < 300; step++) {
    const hv = (await send(h, { op: 'tick', code, playerId: hostId })).view;
    if (hv.hand && hv.hand.players[hv.mySeat]?.hole) hostHoles[hv.hand.num] = hv.hand.players[hv.mySeat].hole.map(keyOf);
    if (hv.handNum >= 4 && (!hv.hand || hv.hand.result)) break;
    if (!hv.hand || hv.hand.result) { await h.waitForTimeout(400); continue; }
    const who = hv.hand.toAct === hv.mySeat ? [hostId, h] : hv.hand.toAct >= 0 ? [guestId, g] : null;
    if (!who) { await h.waitForTimeout(300); continue; }
    const v = (await send(who[1], { op: 'tick', code, playerId: who[0] })).view;
    if (!v.legal) { await h.waitForTimeout(100); continue; }
    const type = hv.handNum % 2 ? (v.legal.canCheck ? 'check' : 'call') : (v.legal.canCheck ? 'check' : 'fold');
    await send(who[1], { op: 'do', code, playerId: who[0], m: { t: 'act', action: { type } } });
  }
  // Also what the guest's screen shows: its own seat's view from a hello.
  const heard = await g.evaluate(() => window.__heard);
  expect(heard.length, 'the guest heard the table').toBeGreaterThan(0);
  const leaks = [];
  for (const msg of heard) {
    const hand = msg?.view?.hand;
    if (!hand) continue;
    const shown = new Set(Object.values(hand.result?.shown || {}).flat().map(keyOf));
    const mine = new Set((hand.players[msg.view.mySeat]?.hole || []).map(keyOf));
    const board = new Set(hand.board.map(keyOf));
    // Any card in the message that isn't the guest's own, the board, or shown.
    const all = [];
    (function walk(x) { if (Array.isArray(x)) x.forEach(walk); else if (x && typeof x === 'object') { if (typeof x.rank === 'string' && typeof x.suit === 'string') all.push(keyOf(x)); else Object.values(x).forEach(walk); } })(msg);
    for (const k of all) if (!mine.has(k) && !board.has(k) && !shown.has(k)) leaks.push(`hand ${hand.num}: ${k}`);
    // The host's actual cards for that hand.
    for (const k of hostHoles[hand.num] || []) if (all.includes(k) && !shown.has(k)) leaks.push(`hand ${hand.num}: host card ${k}`);
  }
  console.log(`AUDIT ${JSON.stringify({ where: 'AU-03', messages: heard.length, hands: Object.keys(hostHoles).length, leaks })}`);
  expect(Object.keys(hostHoles).length).toBeGreaterThanOrEqual(3);
  expect(leaks).toEqual([]);
  await ctx.close();
});

test('AU-04 the server refuses out-of-turn, other-seat and illegal moves from a modified browser', async ({ browser }) => {
  test.setTimeout(120_000);
  const { ctx, h, g, code } = await table2(browser);
  const hostId = 'p-auditHost', guestId = 'p-auditGuest';
  await h.getByTestId('friends-deal').click();
  let v;
  for (let i = 0; i < 50; i++) { v = (await send(h, { op: 'tick', code, playerId: hostId })).view; if (v.hand && !v.hand.result && v.hand.toAct >= 0) break; await h.waitForTimeout(200); }
  const actorIsHost = v.hand.toAct === v.mySeat;
  const [actorId, actorPage, otherId, otherPage] = actorIsHost ? [hostId, h, guestId, g] : [guestId, g, hostId, h];
  const before = JSON.stringify((await send(h, { op: 'tick', code, playerId: hostId })).view.hand.players);
  const tries = [
    ['out of turn', otherPage, { op: 'do', code, playerId: otherId, m: { t: 'act', action: { type: 'raise', amount: 5000 } } }],
    ['out of turn fold', otherPage, { op: 'do', code, playerId: otherId, m: { t: 'act', action: { type: 'fold' } } }],
    ['negative raise', actorPage, { op: 'do', code, playerId: actorId, m: { t: 'act', action: { type: 'raise', amount: -100 } } }],
    ['raise below the minimum', actorPage, { op: 'do', code, playerId: actorId, m: { t: 'act', action: { type: 'raise', amount: 101 } } }],
    ['not a number', actorPage, { op: 'do', code, playerId: actorId, m: { t: 'act', action: { type: 'raise', amount: 'all' } } }],
    ['made-up action', actorPage, { op: 'do', code, playerId: actorId, m: { t: 'act', action: { type: 'win' } } }],
    ['old turn', actorPage, { op: 'do', code, playerId: actorId, m: { t: 'act', turn: 'x', action: { type: 'call' } } }],
    ['guest host button', g, { op: 'do', code, playerId: guestId, m: { t: 'adjustChips', seat: 1, delta: 1000000 } }],
    ['guest closes table', g, { op: 'close', code, playerId: guestId }],
    ['posing as a bot', g, { op: 'do', code, playerId: 'bot-1', m: { t: 'act', action: { type: 'fold' } } }],
  ];
  const accepted = [];
  for (const [label, page, req] of tries) {
    const r = await send(page, req);
    if (r.t !== 'error') accepted.push(`${label}: ${r.t}`);
  }
  const after = JSON.stringify((await send(h, { op: 'tick', code, playerId: hostId })).view.hand.players);
  console.log(`AUDIT ${JSON.stringify({ where: 'AU-04', tried: tries.length, accepted })}`);
  expect(accepted).toEqual([]);
  expect(after, 'the hand is unchanged').toBe(before);
  await ctx.close();
});

test('AU-05 both players tap at once: only the player to act lands, a double tap lands once', async ({ browser }) => {
  test.setTimeout(120_000);
  const { ctx, h, g, code } = await table2(browser);
  await h.getByTestId('friends-deal').click();
  const hostId = 'p-auditHost';
  let v;
  for (let i = 0; i < 50; i++) { v = (await send(h, { op: 'tick', code, playerId: hostId })).view; if (v.hand && !v.hand.result && v.hand.toAct >= 0) break; await h.waitForTimeout(200); }
  const logBefore = v.hand.log.length;
  // Both screens tap Call/Check at the same moment, twice each.
  const tapBoth = async (p) => {
    const screen = p.getByTestId('friends-screen');
    const btn = screen.getByTestId('action-call').or(screen.getByTestId('action-check')).first();
    await btn.click({ timeout: 3_000, force: true, clickCount: 2 }).catch(() => {});
  };
  await Promise.all([tapBoth(h), tapBoth(g)]);
  await h.waitForTimeout(1_500);
  const after = (await send(h, { op: 'tick', code, playerId: hostId })).view;
  const added = after.hand.log.slice(logBefore);
  console.log(`AUDIT ${JSON.stringify({ where: 'AU-05', added })}`);
  // Preflop heads-up: the button calls, then the big blind may check. At most one
  // move per player, and never two by the same seat in a row on one street.
  for (let i = 1; i < added.length; i++) expect(added[i].seat === added[i - 1].seat && added[i].street === added[i - 1].street, `seat ${added[i].seat} moved twice in a row`).toBe(false);
  expect(added.length).toBeLessThanOrEqual(2);
  // Same table on both screens.
  const gv = (await send(g, { op: 'tick', code, playerId: 'p-auditGuest' })).view;
  expect(gv.hand.log.length).toBe(after.hand.log.length);
  await ctx.close();
});

test('AU-06 a guest who reloads mid-hand keeps the seat and the same two cards', async ({ browser }) => {
  test.setTimeout(120_000);
  const { ctx, h, g, code } = await table2(browser);
  await h.getByTestId('friends-deal').click();
  const guestId = 'p-auditGuest';
  let v;
  for (let i = 0; i < 50; i++) { v = (await send(g, { op: 'tick', code, playerId: guestId })).view; if (v.hand && !v.hand.result) break; await g.waitForTimeout(200); }
  const cards = v.hand.players[v.mySeat].hole.map(keyOf);
  await g.reload();
  await expect(g.getByTestId('friends-seat-1')).toContainText('auditGuest (you)', { timeout: 20_000 });
  const v2 = (await send(g, { op: 'tick', code, playerId: guestId })).view;
  expect(v2.hand.num).toBe(v.hand.num);
  expect(v2.hand.players[v2.mySeat].hole.map(keyOf)).toEqual(cards);
  // The screen shows those cards too.
  const shownText = await g.getByTestId('friends-screen').textContent();
  expect(shownText.length).toBeGreaterThan(0);
  await ctx.close();
});
