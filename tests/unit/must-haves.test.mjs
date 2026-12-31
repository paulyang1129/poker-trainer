/**
 * must-haves.test.mjs — the seven Must-have features of docs/FEATURE_GAPS.md:
 *
 *   M1 Coach mode: the hand grade can't read "good play" over a key-decision mistake;
 *      verdicts; the pot odds line.
 *   M2 Review queue: every box move, the cap, damaged saved data, due dates.
 *   M3 Help: the hand rankings match the hand evaluator, best first; #help links.
 *   M4 Charts: the chart cells match Review a hand's answers; quiz answers are the chart's.
 *   M5 Invite: link preview tags and the manifest in index.html; the QR code maker.
 *   M6 Settings: saved settings normalize; table amounts in big blinds; four-color inks.
 *   M7 Your data and pages: the export holds every synced key; /privacy, /terms, 404.
 *
 * Run: node tests/unit/must-haves.test.mjs
 */
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { handLetterGrade, keyMistake, verdictOf, potOddsLine } from '../../src/engine/trainerGrade.js';
import { recordResult, normalizeQueue, dueItems, mistakesList, dueText, spotKey, chartKey, BOX_DAYS, MAX_ITEMS } from '../../src/engine/reviewQueue.js';
import { dayKey } from '../../src/engine/dailyPractice.js';
import { HAND_RANKINGS, HELP_SECTIONS, GLOSSARY } from '../../src/components/help/helpContent.js';
import { evaluateBestHand } from '../../src/engine/handEvaluator.js';
import { buildChart, chartSetup, chartAnswer, normalizeParams, quizQuestion, GRID, FIRST_IN_SEATS, VS_OPEN_SEATS, openersFor, chartTitle, handWords } from '../../src/engine/charts.js';
import { adviseSpot } from '../../src/engine/spotAdvisor.js';
import { qrMatrix, rsDivisor, rsRemainder, formatBitsFor, dataCodewords } from '../../src/engine/qrCode.js';
import { normalizeSettings, defaultSettings, formatTableAmount, speedFactor } from '../../src/engine/settings.js';
import { CARD_DESIGNS, fourColorInk } from '../../src/ui/cardDesigns.js';
import { buildExport, exportFileName } from '../../src/engine/dataExport.js';
import { SYNCED_KEYS } from '../../src/engine/cloudSave.js';
import { pageOf } from '../../src/ui/route.js';
import { PRIVACY, TERMS, LEGAL_DRAFT } from '../../src/components/legal/legalText.js';

let passed = 0, failed = 0;
const t = (name, fn) => {
  try { fn(); passed++; console.log(`  ok   ${name}`); }
  catch (e) { failed++; console.log(`  FAIL ${name}\n       ${e.stack?.split('\n').slice(0, 3).join('\n       ')}`); }
};
const section = (s) => console.log(`\n${s}`);
const root = new URL('../../', import.meta.url);
const read = (p) => readFileSync(new URL(p, root), 'utf8');

// ── M1 ────────────────────────────────────────────────────────────────────────
section('M1 coach mode and the hand grade');
const key = (ok, ev) => ({ keySpot: true, isCorrect: ok, evDelta: ev });
const later = (ok, ev = 0) => ({ isCorrect: ok, evDelta: ev });
t('verdicts: best, close (0.3 BB), mistake', () => {
  assert.equal(verdictOf(key(true, 0)), 'best');
  assert.equal(verdictOf(key(false, -0.3)), 'close');
  assert.equal(verdictOf(key(false, -1.5)), 'mistake');
});
t('a key-decision mistake caps the grade at C, and says why', () => {
  // Was: one mistake and three right later decisions read "B, good play".
  const decs = [key(false, -0.6), later(true), later(true), later(true)];
  const g = handLetterGrade(decs);
  assert.equal(keyMistake(decs), true);
  assert.equal(g.letter, 'C');
  assert.ok(g.capped && /key decision/.test(g.desc), g.desc);
  assert.ok(!/Good play/.test(g.desc));
});
t('a close key decision is not capped; a right one can grade A', () => {
  assert.equal(handLetterGrade([key(false, -0.3), later(true), later(true), later(true)]).capped, false);
  assert.equal(handLetterGrade([key(true, 0), later(true)]).letter, 'A');
});
t('a worse grade than C is left alone', () => {
  assert.equal(handLetterGrade([key(false, -3), later(false, -2), later(false, -2)]).letter, 'D');
});
t('no decisions: a dash', () => assert.equal(handLetterGrade([]).letter, '—'));
t('pot odds line: call 3 BB into 9 BB needs 25%', () => {
  assert.equal(potOddsLine(3000, 9000, 1000), 'Pot odds: call 3 BB to win 9 BB, so you need 25% equity to call.');
  assert.equal(potOddsLine(0, 9000, 1000), null);
});

// ── M2 ────────────────────────────────────────────────────────────────────────
section('M2 review queue');
const day0 = new Date(2026, 11, 31, 12).getTime();
const plus = (n) => { const d = new Date(day0); d.setDate(d.getDate() + n); return d.getTime(); };
const item = { key: spotKey('g-pf-1', 3), kind: 'spot', id: 'g-pf-1', vi: 3, bb: 40 };
t('a miss adds the spot, due tomorrow', () => {
  const q = recordResult([], item, false, day0);
  assert.equal(q.length, 1);
  assert.equal(q[0].box, 0);
  assert.equal(q[0].due, dayKey(plus(1)));
  assert.equal(dueItems(q, day0).length, 0, 'not due today');
  assert.equal(dueItems(q, plus(1)).length, 1, 'due tomorrow');
  assert.equal(dueText(q[0], day0), 'Due tomorrow');
});
t('right answers move it up: 3, 7 then 21 days, then off the queue', () => {
  let q = recordResult([], item, false, day0);
  q = recordResult(q, item, true, plus(1));
  assert.equal(q[0].box, 1); assert.equal(q[0].due, dayKey(plus(1 + BOX_DAYS[1])));
  q = recordResult(q, item, true, plus(4));
  assert.equal(q[0].box, 2); assert.equal(q[0].due, dayKey(plus(4 + 7)));
  q = recordResult(q, item, true, plus(11));
  assert.equal(q[0].box, 3); assert.equal(q[0].due, dayKey(plus(11 + 21)));
  q = recordResult(q, item, true, plus(32));
  assert.equal(q.length, 0, 'right in the last box: done');
});
t('a miss starts it over and counts the misses', () => {
  let q = recordResult([], item, false, day0);
  q = recordResult(q, item, true, plus(1));
  q = recordResult(q, item, false, plus(4));
  assert.equal(q[0].box, 0); assert.equal(q[0].misses, 2); assert.equal(q[0].due, dayKey(plus(5)));
});
t('right on a spot not in the queue changes nothing', () => {
  assert.deepEqual(recordResult([], item, true, day0), []);
});
t(`at most ${MAX_ITEMS} items, the oldest dropped`, () => {
  let q = [];
  for (let i = 0; i < MAX_ITEMS + 15; i++) q = recordResult(q, { ...item, key: spotKey('s', i), vi: i }, false, day0 + i);
  assert.equal(q.length, MAX_ITEMS);
  assert.ok(!q.some(x => x.key === spotKey('s', 0)));
  assert.ok(q.some(x => x.key === spotKey('s', MAX_ITEMS + 14)));
});
t('damaged saved data is cleaned: bad entries dropped, boxes clamped', () => {
  const q = normalizeQueue([null, 5, { key: 'x' }, { key: 'a', kind: 'spot', id: 'a', vi: 1, box: 99, due: '2026-12-31', lastTs: 1, misses: 1 },
    { key: 'a', kind: 'spot', id: 'a', vi: 1, box: 0, due: '2026-12-31' }, { key: 'b', kind: 'odd', id: 'b', due: '2026-12-31' }]);
  assert.equal(q.length, 1);
  assert.equal(q[0].box, BOX_DAYS.length - 1);
  assert.deepEqual(normalizeQueue('nope'), []);
});
t('due order: the most overdue first; the mistakes list newest first', () => {
  let q = recordResult([], { ...item, key: 'spot:a#0', id: 'a' }, false, day0);
  q = recordResult(q, { ...item, key: 'spot:b#0', id: 'b' }, false, plus(2));
  assert.deepEqual(dueItems(q, plus(10)).map(x => x.id), ['a', 'b']);
  assert.deepEqual(mistakesList(q).map(x => x.id), ['b', 'a']);
});
t('chart hands have their own keys', () => {
  assert.equal(chartKey({ mode: 'first', seat: 'BTN', opener: null, depth: 100, hand: 'K9o' }), 'chart:first:BTN:-:100:K9o');
});

// ── M3 ────────────────────────────────────────────────────────────────────────
section('M3 help');
t('ten hand rankings, best first, each example is that hand', () => {
  assert.equal(HAND_RANKINGS.length, 10);
  let last = Infinity;
  for (const h of HAND_RANKINGS) {
    const r = evaluateBestHand(h.cards);
    assert.equal(r.name, h.name, `${h.name} example evaluates as ${r.name}`);
    assert.ok(r.score < last, `${h.name} ranks below the one before`);
    last = r.score;
  }
});
t('help sections include rankings, positions, words and feedback; the glossary has the app\'s terms', () => {
  for (const id of ['hand', 'rankings', 'positions', 'words', 'tabs', 'chips', 'feedback']) assert.ok(HELP_SECTIONS.some(s => s.id === id), id);
  for (const term of ['BB', 'Effective stack', 'Pot odds', 'Equity', 'VPIP', 'PFR', 'Aggression', 'C-bet', '3-bet', 'All-in', 'Side pot']) {
    assert.ok(GLOSSARY.some(g => g.term.startsWith(term)), term);
  }
});

// ── M4 ────────────────────────────────────────────────────────────────────────
section('M4 preflop charts');
t('BTN first in at 100 BB: every sampled cell matches Review a hand for that hand', () => {
  const params = { mode: 'first', seat: 'BTN', depth: 100 };
  const chart = buildChart(params);
  for (const cls of ['AA', 'AKs', 'K9o', 'T8s', '72o', '55', 'Q4s', 'J9o']) {
    const setup = chartSetup(params);
    const [a, b] = [cls[0], cls[1]];
    setup.heroCards = [{ rank: a, suit: 's' }, { rank: b, suit: cls[2] === 's' ? 's' : cls.length === 2 ? 'h' : 'h' }];
    const adv = adviseSpot(setup, { iterations: 400 });
    assert.equal(chart.cells[cls], adv.best.act, `${cls}: chart ${chart.cells[cls]}, review ${adv.best.act}`);
  }
});
t('vs an open: cells match too (BB vs a cutoff open, 40 BB)', () => {
  const params = { mode: 'vsOpen', seat: 'BB', opener: 'CO', depth: 40 };
  const chart = buildChart(params);
  for (const cls of ['QQ', 'AJo', '98s', 'K5o']) {
    const setup = chartSetup(params);
    setup.heroCards = [{ rank: cls[0], suit: 's' }, { rank: cls[1], suit: cls[2] === 's' ? 's' : 'h' }];
    assert.equal(chart.cells[cls], adviseSpot(setup, { iterations: 400 }).best.act, cls);
  }
});
t('every seat and opener makes a chart of 169 hands', () => {
  for (const seat of FIRST_IN_SEATS) assert.equal(Object.keys(buildChart({ mode: 'first', seat, depth: 20 }).cells).length, 169, seat);
  for (const seat of VS_OPEN_SEATS) for (const opener of openersFor(seat)) assert.ok(buildChart({ mode: 'vsOpen', seat, opener, depth: 100 }), `${opener}→${seat}`);
  assert.equal(GRID.length, 169);
});
t('a quiz question\'s answer is the chart\'s answer; jam only when the raise is all in', () => {
  let r = 0; const rng = () => ((r = (r * 9301 + 49297) % 233280) / 233280);
  for (let i = 0; i < 20; i++) {
    const q = quizQuestion(rng);
    const a = chartAnswer(buildChart(q.params), q.hand);
    assert.ok(['fold', 'call', 'raise', 'jam'].includes(a));
    if (a === 'jam') assert.ok(buildChart(q.params).jams[q.hand]);
  }
});
t('names: titles and hand words', () => {
  assert.equal(chartTitle({ mode: 'vsOpen', seat: 'BB', opener: 'UTG', depth: 40 }), 'Big blind vs an under the gun open, 40 BB');
  assert.equal(handWords('AKs'), 'Ace-king suited');
  assert.equal(handWords('66'), 'Pair of sixes');
  assert.deepEqual(normalizeParams({ mode: 'first', seat: 'BB' }).seat, 'BTN', 'the big blind is never first in');
});

// ── M5 ────────────────────────────────────────────────────────────────────────
section('M5 invite link');
t('index.html has a description, Open Graph and Twitter tags, the icon and the manifest', () => {
  const html = read('index.html');
  for (const tag of ['name="description"', 'property="og:title"', 'property="og:image"', 'property="og:description"', 'name="twitter:card"', 'rel="manifest"', 'rel="icon"', 'name="theme-color"']) {
    assert.ok(html.includes(tag), tag);
  }
  for (const f of ['public/favicon.svg', 'public/og-image.png', 'public/manifest.webmanifest', 'public/icon-192.png', 'public/icon-512.png']) assert.ok(existsSync(new URL(f, root)), f);
  const m = JSON.parse(read('public/manifest.webmanifest'));
  assert.equal(m.name, 'Poker Trainer'); assert.equal(m.theme_color, '#141416'); assert.ok(m.icons.length >= 2);
});
t('QR: Reed-Solomon matches the standard\'s worked example (HELLO WORLD, 1-M)', () => {
  const data = [32, 91, 11, 120, 209, 114, 220, 77, 67, 64, 236, 17, 236, 17, 236, 17];
  assert.deepEqual(rsRemainder(data, rsDivisor(10)), [196, 35, 39, 119, 235, 215, 231, 226, 93, 23]);
});
t('QR: format bits for level M match the standard\'s table', () => {
  const table = ['101010000010010', '101000100100101', '101111001111100', '101101101001011', '100010111111001', '100000011001110', '100111110010111', '100101010100000'];
  table.forEach((bits, mask) => assert.equal(formatBitsFor(mask).toString(2).padStart(15, '0'), bits, `mask ${mask}`));
});
t('QR: an invite link fits in version 4 (33 modules) with finder patterns in three corners', () => {
  const m = qrMatrix('https://poker-trainer-opal.vercel.app/?table=QWXYZ');
  assert.equal(m.length, 33);
  const finder = (x0, y0) => [0, 6].every(k => m[y0][x0 + k] && m[y0 + k][x0] && m[y0 + 6][x0 + k] && m[y0 + k][x0 + 6]) && m[y0 + 3][x0 + 3] && !m[y0 + 1][x0 + 1];
  assert.ok(finder(0, 0) && finder(26, 0) && finder(0, 26));
  assert.ok(m[33 - 8][8], 'the dark module');
  assert.equal(qrMatrix('x'.repeat(dataCodewords(10))), null, 'too long for version 10');
});

// ── M6 ────────────────────────────────────────────────────────────────────────
section('M6 settings');
t('defaults: coach and sound on for people, off in automated browsers', () => {
  assert.equal(defaultSettings().coach, true); assert.equal(defaultSettings().sound, true);
  assert.equal(defaultSettings({ automated: true }).coach, false); assert.equal(defaultSettings({ automated: true }).sound, false);
});
t('damaged settings fall back field by field', () => {
  const s = normalizeSettings({ fourColor: 'yes', bbAmounts: true, animSpeed: 'warp', volume: 7, difficulty: 'basics' });
  assert.equal(s.fourColor, false); assert.equal(s.bbAmounts, true); assert.equal(s.animSpeed, 'normal');
  assert.equal(s.volume, 1); assert.equal(s.difficulty, 'basics');
  assert.deepEqual(normalizeSettings(null), defaultSettings());
  assert.deepEqual(normalizeSettings([1, 2]), defaultSettings());
});
t('table amounts: money by default, big blinds when asked', () => {
  assert.equal(formatTableAmount(1500), '$1,500');
  assert.equal(formatTableAmount(-500), '−$500');
  assert.equal(formatTableAmount(1500, { bb: 1000, inBB: true }), '1.5 BB');
  assert.equal(formatTableAmount(12_500, { bb: 1000, inBB: true }), '12.5 BB');
  assert.equal(formatTableAmount(150_000, { bb: 1000, inBB: true }), '150 BB');
  assert.equal(formatTableAmount(333, { bb: 1000, inBB: true }), '0.33 BB');
  assert.equal(formatTableAmount(1500, { bb: 0, inBB: true }), '$1,500', 'no big blind known: money');
});
t('speed: fast halves the pauses, off shortens them more', () => {
  assert.equal(speedFactor({ animSpeed: 'normal' }), 1); assert.equal(speedFactor({ animSpeed: 'fast' }), 0.5);
  assert.ok(speedFactor({ animSpeed: 'off' }) < 0.5);
});
function contrast(a, b) {
  const lum = (hex) => { const [r, g, b2] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255).map(c => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)); return 0.2126 * r + 0.7152 * g + 0.0722 * b2; };
  const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05);
}
t('four-color suits read at 4.5:1 or better on the standard face and every card design', () => {
  const faces = [[null, '#fffef8 #fdf8ec'], ...Object.entries(CARD_DESIGNS).map(([id, d]) => [d, d.face.bg])];
  for (const [design, bg] of faces) {
    const ink = fourColorInk(design);
    assert.equal(new Set(Object.values(ink)).size, 4, 'four different inks');
    for (const c of bg.match(/#[0-9a-f]{6}/gi)) for (const [suit, col] of Object.entries(ink)) {
      assert.ok(contrast(col, c) >= 4.5, `${suit} ${col} on ${c}: ${contrast(col, c).toFixed(2)}`);
    }
  }
});
t('settings and the review queue are cloud-synced', () => {
  assert.ok(SYNCED_KEYS.includes('poker-trainer-settings'));
  assert.ok(SYNCED_KEYS.includes('poker-trainer-review-queue'));
});

// ── M7 ────────────────────────────────────────────────────────────────────────
section('M7 your data, privacy, terms and 404');
t('the export holds every synced key that has data, JSON parsed where it can be', () => {
  const items = Object.fromEntries(SYNCED_KEYS.map((k, i) => [k, i % 2 ? JSON.stringify({ n: i }) : `plain-${i}`]));
  const out = buildExport(items, { now: 0 });
  assert.deepEqual(out.keys, SYNCED_KEYS);
  SYNCED_KEYS.forEach((k, i) => assert.deepEqual(out.data[k], i % 2 ? { n: i } : `plain-${i}`));
  assert.equal(buildExport({ junk: 'x' }).keys.length, 0, 'unknown keys are left out');
  assert.match(exportFileName(new Date(2026, 11, 31).getTime()), /^poker-trainer-data-2026-12-31\.json$/);
});
t('pages: / and /index.html are the lobby; /privacy and /terms; anything else is not found', () => {
  assert.equal(pageOf('/'), 'lobby'); assert.equal(pageOf('/index.html'), 'lobby');
  assert.equal(pageOf('/privacy'), 'privacy'); assert.equal(pageOf('/terms/'), 'terms'); assert.equal(pageOf('/Privacy'), 'privacy');
  assert.equal(pageOf('/nope'), 'notfound'); assert.equal(pageOf('/privacy/x'), 'notfound');
});
t('the privacy policy and terms are marked as drafts and cover play chips, cloud save and deleting', () => {
  assert.equal(LEGAL_DRAFT, true);
  const p = JSON.stringify(PRIVACY), tm = JSON.stringify(TERMS);
  assert.ok(/play chips/i.test(p) && /Supabase/.test(p) && /Delete account/.test(p) && /2 days/.test(p));
  assert.ok(/no value/i.test(tm) && /gambling/i.test(tm));
});
t('the delete-account function deletes only the calling user, and the feedback table is insert-only', () => {
  const fn = read('supabase/functions/delete-account/index.ts');
  assert.ok(/auth\/v1\/user/.test(fn) && /auth\/v1\/admin\/users\/\$\{encodeURIComponent\(user\.id\)\}/.test(fn));
  const sql = read('supabase/migrations/20261231120000_feedback.sql');
  assert.ok(/for insert/.test(sql) && !/for select/.test(sql));
});

console.log(`\n${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
