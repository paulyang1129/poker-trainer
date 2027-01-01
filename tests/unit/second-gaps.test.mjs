/**
 * second-gaps.test.mjs — the second gap review's features (poker-trainer-review/
 * second-audit/FEATURE_GAPS.md), the parts that are pure logic:
 *
 *   #3  your turn under sheets: the 5-second warning rule, the strip's words
 *   #4  due-spot reminders: once a day, 9 AM to 10 PM, only with spots due
 *   #5  flop textures and saved drills
 *   #6  results graph: all-in EV, the running totals
 *   #7  Friends replayer: a server hand replays to the pot it ended with
 *   #8  error reports: nothing personal, once each, five a load
 *   #11 invite links ask first (op 'peek')
 *   #12 run it twice runs once when a player still in picked Once
 *   #13 Friends Sit & Go: rising blinds, no rebuys, prizes, every chip kept
 *   #14 weekly challenges
 *   #15 mixed strategies: either good play counts in a close spot
 *   #16 rabbit hunt
 *
 * (#1 Back button: back-button.test.mjs. #2 watchers: watchers.test.mjs.)
 * Run: node tests/unit/second-gaps.test.mjs
 */
import assert from 'node:assert/strict';
import { crossedWarning, yourTurnText, setYourTurn, getYourTurn, subscribeYourTurn } from '../../src/ui/yourTurn.js';
import { reminderDue, dueSpotCount, reminderText } from '../../src/engine/reminders.js';
import { dayKey } from '../../src/engine/dailyPractice.js';
import {
  flopTexture, TEXTURE_FILTERS, resolveFilters, handsIn, pickSituation, dealSituation, SITUATION_BY_ID, gradeSituationDecision, SITUATIONS,
} from '../../src/engine/situations.js';
import { addDrill, removeDrill, normalizeDrills, MAX_DRILLS, cleanDrillName } from '../../src/engine/customDrills.js';
import { allInEv, resultPoint, resultSeries, addResult, normalizeResults, MAX_RESULTS } from '../../src/engine/results.js';
import { buildErrorReport, cleanStack, shouldSend, isNoise, MAX_REPORTS_PER_LOAD } from '../../src/engine/errorReport.js';
import { weekChallenges, challengeProgress, updateChallenges, normalizeChallenges, CHALLENGE_POOL } from '../../src/engine/challenges.js';
import { metAchievements } from '../../src/engine/achievements.js';
import { normalizeSettings, defaultSettings } from '../../src/engine/settings.js';
import { handleRequest } from '../../src/engine/friendServer.js';
import { totalChips, legalActions, viewFor } from '../../src/engine/friendTable.js';
import { sngBlinds } from '../../src/engine/friendSng.js';
import { friendHandRecord, friendToRecord } from '../../src/engine/friendHands.js';
import { buildReplay } from '../../src/engine/handReplay.js';
import { dealSpot } from '../../src/engine/multiwaySpots.js';
import { SYNCED_KEYS } from '../../src/engine/cloudSave.js';

let passed = 0, failed = 0;
const t = (name, fn) => {
  try { fn(); passed++; console.log(`  ok   ${name}`); }
  catch (e) { failed++; console.log(`  FAIL ${name}\n       ${e.stack?.split('\n').slice(0, 4).join('\n       ')}`); }
};
const section = (s) => console.log(`\n${s}`);
const c = (rank, suit) => ({ rank, suit });
function seeded(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6D2B79F5) >>> 0; let x = a; x = Math.imul(x ^ (x >>> 15), x | 1); x ^= x + Math.imul(x ^ (x >>> 7), x | 61); return ((x ^ (x >>> 14)) >>> 0) / 4294967296; };
}

section('#3 Your turn under sheets');
t('the warning plays once, when the clock reaches 5 seconds', () => {
  assert.equal(crossedWarning(6, 5), true);
  assert.equal(crossedWarning(9, 4), true, 'a skipped second still counts');
  assert.equal(crossedWarning(5, 4), false, 'already under');
  assert.equal(crossedWarning(6, 0), false, 'out of time is not a warning');
  assert.equal(crossedWarning(null, 5), false, 'a turn that starts under 5s');
});
t('the strip says the seconds, and the bank when on it; listeners hear changes once', () => {
  assert.equal(yourTurnText({ secs: 12, inBank: false }), 'Your turn · 12s');
  assert.equal(yourTurnText({ secs: 25, inBank: true }), 'Your turn · time bank 25s');
  const seen = [];
  const off = subscribeYourTurn(v => seen.push(v && v.secs));
  setYourTurn({ secs: 9 }); setYourTurn({ secs: 9 }); setYourTurn({ secs: 8 }); setYourTurn(null);
  off();
  assert.deepEqual(seen, [9, 8, null]);
  assert.equal(getYourTurn(), null);
});

section('#4 Due-spot reminders');
t('only on, with spots due, between 9 AM and 10 PM, once a day', () => {
  const noon = new Date(2027, 0, 4, 12, 0).getTime();
  const queue = [{ key: 's:x#1', kind: 'spot', id: 'x', vi: 1, box: 0, due: dayKey(noon - 864e5), lastTs: 1 }, { key: 'c:y', kind: 'chart', id: 'y', box: 0, due: dayKey(noon), lastTs: 2 }];
  assert.equal(dueSpotCount(queue, noon), 1, 'chart misses aren\'t counted');
  assert.equal(reminderDue({ enabled: true, queue, now: noon, lastDay: '' }), true);
  assert.equal(reminderDue({ enabled: false, queue, now: noon, lastDay: '' }), false);
  assert.equal(reminderDue({ enabled: true, queue, now: noon, lastDay: dayKey(noon) }), false);
  assert.equal(reminderDue({ enabled: true, queue, now: new Date(2027, 0, 4, 7).getTime(), lastDay: '' }), false);
  assert.equal(reminderDue({ enabled: true, queue, now: new Date(2027, 0, 4, 22, 30).getTime(), lastDay: '' }), false);
  assert.equal(reminderDue({ enabled: true, queue: [], now: noon, lastDay: '' }), false);
  assert.equal(reminderText(5).title, '5 spots are due');
  assert.equal(reminderText(1).title, '1 spot is due');
});
t('reminders are off until turned on; settings keep the new choices', () => {
  assert.equal(defaultSettings().reminders, false);
  const s = normalizeSettings({ reminders: true, mixed: true, runItTwice: 'once' });
  assert.equal(s.reminders, true); assert.equal(s.mixed, true); assert.equal(s.runItTwice, 'once');
  assert.equal(normalizeSettings({ runItTwice: 'thrice' }).runItTwice, 'twice');
});

section('#5 Flop textures and saved drills');
t('textures: paired, monotone, wet (two-tone or connected), dry', () => {
  assert.equal(flopTexture(['K:x', 'K:y', '3:z']), 'paired');
  assert.equal(flopTexture(['K:x', '8:x', '3:x']), 'monotone');
  assert.equal(flopTexture(['K:x', '8:x', '3:y']), 'wet');
  assert.equal(flopTexture(['9:x', '8:y', '6:z']), 'wet');
  assert.equal(flopTexture(['A:x', '2:y', '4:z']), 'wet', 'the ace counts low too');
  assert.equal(flopTexture(['K:x', '8:y', '3:z']), 'dry');
  assert.equal(flopTexture([c('K', 'h'), c('8', 'd'), c('3', 'c')]), 'dry');
  assert.equal(flopTexture(['*:x', '8:y', '3:z']), null);
  assert.equal(flopTexture([]), null);
});
t('every texture has flop spots; preflop has none, so it deals every flop', () => {
  for (const f of TEXTURE_FILTERS.filter(x => x.id !== 'any')) {
    const r = resolveFilters('flop', { texture: f.id });
    assert.equal(r.texture, f.id, f.id);
    assert.ok(handsIn(r.spots, r.stack, r.kind, r.texture) > 50, `${f.id} has hands`);
  }
  assert.equal(resolveFilters('preflop', { texture: 'paired' }).texture, 'any');
});
t('a texture filter deals flops of that texture', () => {
  const rng = seeded(11);
  for (const tex of ['dry', 'wet', 'paired', 'monotone']) {
    for (let i = 0; i < 25; i++) {
      const sit = pickSituation('flop', [], rng, 'any', 'any', 'any', 'any', tex);
      const d = dealSpot(sit, { rng, texture: tex });
      assert.equal(flopTexture(d.board), tex, `${sit.id} dealt ${d.board.slice(0, 3).map(x => x.rank + x.suit)}`);
    }
  }
});
t('saved drills: named, cleaned, one per set of filters, at most 8, removable', () => {
  assert.equal(cleanDrillName('  My <river>  calls '), 'My river calls');
  let { list, error } = addDrill([], '   ', {});
  assert.ok(error); assert.equal(list.length, 0);
  ({ list } = addDrill([], 'Wet flops', { group: 'flop', texture: 'wet', kind: 'bet' }, 1000));
  assert.equal(list[0].texture, 'wet'); assert.equal(list[0].kind, 'bet'); assert.equal(list[0].stack, 'any');
  ({ list } = addDrill(list, 'Renamed', { group: 'flop', texture: 'wet', kind: 'bet' }, 2000));
  assert.equal(list.length, 1); assert.equal(list[0].name, 'Renamed');
  for (let i = 0; i < 12; i++) ({ list } = addDrill(list, `D${i}`, { group: 'river', stack: i % 2 ? 'short' : 'deep', pos: ['any', 'early', 'late', 'blinds'][i % 4], kind: ['any', 'bet', 'raise'][i % 3] }, 3000 + i, () => i / 12));
  assert.ok(list.length <= MAX_DRILLS);
  const id = list[0].id;
  assert.equal(removeDrill(list, id).some(d => d.id === id), false);
  assert.deepEqual(normalizeDrills('not json'), []);
  assert.deepEqual(normalizeDrills([{ id: 'x', name: 'bad id' }, null, 3]), []);
});

section('#6 Results graph');
const allInRecord = (street, board) => ({
  timestamp: 5, handNum: 1, blinds: { sb: 5, bb: 10 },
  playerHoleCards: [c('A', 's'), c('A', 'h')], botHoleCards: { 1: [c('K', 's'), c('K', 'h')] },
  board, players: [{ id: 'player', start: 1000 }, { id: '1', start: 1000 }],
  actions: [{ actor: 'player', action: 'raise', amount: 1000, street }, { actor: '1', action: 'call', amount: 1000, street }],
});
t('a preflop all-in: EV from equity (aces over kings about 82%)', () => {
  const ev = allInEv(allInRecord('preflop', [c('2', 'd'), c('7', 'c'), c('9', 'h'), c('J', 'd'), c('K', 'd')]));
  assert.ok(ev > 600 && ev < 680, `ev ${ev}`);
  const p = resultPoint(allInRecord('preflop', [c('2', 'd'), c('7', 'c'), c('9', 'h'), c('J', 'd'), c('K', 'd')]), 'bots', -1000);
  assert.equal(p.bb, -100); assert.ok(p.ev > 60);
});
t('no EV for a river all-in, a fold, unknown cards or a Sit & Go', () => {
  const b = [c('2', 'd'), c('7', 'c'), c('9', 'h'), c('J', 'd'), c('K', 'd')];
  assert.equal(allInEv(allInRecord('river', b)), null);
  const folded = { ...allInRecord('preflop', b), actions: [{ actor: 'player', action: 'raise', amount: 1000, street: 'preflop' }, { actor: '1', action: 'fold', amount: 0, street: 'preflop' }] };
  assert.equal(allInEv(folded), null);
  assert.equal(allInEv({ ...allInRecord('preflop', b), botHoleCards: {} }), null);
  assert.equal(resultPoint({ ...allInRecord('preflop', b), mode: 'sng' }, 'bots', 10), null);
});
t('the two lines are running totals from 0; the list keeps the newest 500', () => {
  const s = resultSeries([{ t: 1, m: 'bots', bb: -100, ev: 65 }, { t: 2, m: 'friends', bb: 3 }, { t: 3, m: 'bots', bb: 2 }]);
  assert.deepEqual(s.won, [0, -100, -97, -95]);
  assert.deepEqual(s.ev, [0, 65, 68, 70]);
  assert.equal(s.allIns, 1);
  assert.equal(resultSeries([{ t: 2, m: 'friends', bb: 3 }, { t: 3, m: 'bots', bb: 2 }], 'friends').hands, 1);
  let list = [];
  for (let i = 0; i < MAX_RESULTS + 20; i++) list = addResult(list, { t: i, m: 'bots', bb: 1 });
  assert.equal(list.length, MAX_RESULTS); assert.equal(list[0].t, 20);
  assert.deepEqual(normalizeResults('{bad'), []);
});

section('#8 Error reports');
t('a report keeps the message and the app\'s file lines, without addresses, emails or long numbers', () => {
  const err = new Error('Cannot read x of undefined for paul@example.com 12345678');
  err.stack = 'TypeError: boom\n    at foo (https://poker-trainer-opal.vercel.app/assets/index-abc.js?v=2:12:34)\n    at bar (https://x.app/assets/vendor.js:1:2)';
  const r = buildErrorReport({ error: err, kind: 'render', screen: 'bots', version: 'd93e593', visitor: 'v1234abcd!' });
  assert.equal(r.kind, 'render');
  assert.ok(!r.message.includes('@') && r.message.includes('[email]') && r.message.includes('[number]'));
  assert.ok(r.stack.includes('index-abc.js:12:34') && !r.stack.includes('https://') && !r.stack.includes('?v='));
  assert.equal(r.visitor, 'v1234abcd');
  assert.equal(cleanStack(''), '');
  assert.equal(buildErrorReport({ message: '' }).message, 'Unknown error');
});
t('each message once per load, five at most; extension and network noise is skipped', () => {
  const sent = new Set();
  const rep = (m) => buildErrorReport({ message: m });
  assert.equal(shouldSend(sent, rep('a')), true);
  assert.equal(shouldSend(sent, rep('a')), false);
  for (const m of ['b', 'c', 'd', 'e', 'f', 'g']) shouldSend(sent, rep(m));
  assert.equal(sent.size, MAX_REPORTS_PER_LOAD);
  assert.equal(isNoise('Script error.'), true);
  assert.equal(isNoise('ResizeObserver loop completed with undelivered notifications.'), true);
  assert.equal(isNoise('Failed to fetch'), true);
  assert.equal(isNoise('x is not a function'), false);
});

section('#14 Weekly challenges');
t('three a week, the same on every device, a different set the next week (mostly)', () => {
  const now = new Date(2027, 0, 6, 12).getTime();
  const a = weekChallenges(now).map(x => x.id);
  assert.equal(a.length, 3); assert.equal(new Set(a).size, 3);
  assert.deepEqual(weekChallenges(now + 2 * 864e5).map(x => x.id), a, 'same week');
  let changed = 0;
  for (let w = 1; w <= 8; w++) if (weekChallenges(now + w * 7 * 864e5).map(x => x.id).join() !== a.join()) changed++;
  assert.ok(changed >= 6);
});
t('progress counts this week\'s fitting grades; met is kept for good and earns the badge', () => {
  const now = new Date(2027, 0, 6, 12).getTime();
  const ch = weekChallenges(now)[0];
  const pool = CHALLENGE_POOL.find(x => x.id === ch.id);
  const sample = { group: 'river', bb: 50, facing: true, ...(ch.id === 'preflop-30' ? { group: 'preflop' } : {}), ...(ch.id === 'flop-15' ? { group: 'flop' } : {}),
    ...(ch.id === 'turn-15' ? { group: 'turn' } : {}), ...(ch.id === 'short-15' ? { bb: 15 } : {}), ...(ch.id === 'deep-15' ? { bb: 150 } : {}) };
  assert.ok(pool.fits(sample));
  const grades = Array.from({ length: ch.count }, (_, i) => ({ ...sample, ts: now - i * 1000, correct: true }));
  const old = { ...sample, ts: now - 30 * 864e5, correct: false };
  const p = challengeProgress([old, ...grades], null, now).find(x => x.id === ch.id);
  assert.equal(p.played, ch.count); assert.equal(p.pct, 100); assert.equal(p.met, true);
  const { saved, newIds } = updateChallenges(null, grades, now);
  assert.ok(newIds.includes(ch.id));
  // Met stays met even when later grades pull the rate down.
  const worse = [...grades, ...Array.from({ length: 40 }, (_, i) => ({ ...sample, ts: now + i, correct: false }))];
  assert.equal(challengeProgress(worse, saved, now).find(x => x.id === ch.id).met, true);
  assert.deepEqual(updateChallenges(saved, grades, now).newIds, []);
  assert.ok(metAchievements({ challenges: saved }).includes('challenge-1'));
  assert.ok(!metAchievements({ challenges: normalizeChallenges('{}') }).includes('challenge-1'));
});

section('#15 Mixed strategies');
t('in a close spot either good play counts, with how often each is played', () => {
  const sit = SITUATIONS.find(s => s.variants.some(v => v.ok?.length && !v.ok.some(a => v.best.includes(a))));
  const vi = sit.variants.findIndex(v => v.ok?.length && !v.ok.some(a => v.best.includes(a)));
  const deal = dealSituation(sit, { rng: seeded(3), variantIndex: vi });
  const okMove = deal.variant.ok[0];
  const plain = gradeSituationDecision(deal, okMove);
  const mixed = gradeSituationDecision(deal, okMove, 0, { mixed: true });
  assert.equal(plain.isCorrect, false);
  assert.equal(mixed.isCorrect, true);
  assert.equal(mixed.mix.reduce((n, x) => n + x.pct, 0), 100);
  assert.match(mixed.feedback, /mixed spot/i);
  // A spot with one answer grades the same either way.
  const one = SITUATIONS.find(s => s.variants.some(v => !v.ok?.length));
  const d1 = dealSituation(one, { rng: seeded(4), variantIndex: one.variants.findIndex(v => !v.ok?.length) });
  const wrong = ['fold', 'call', 'raise', 'check'].find(a => !d1.variant.best.includes(a));
  assert.equal(gradeSituationDecision(d1, wrong, 0, { mixed: true }).isCorrect, gradeSituationDecision(d1, wrong).isCorrect);
});

section('Friends server: invite check, run it twice choice, rabbit hunt, Sit & Go, replayer');
function server(seed = 9) {
  let stored = null; const rng = seeded(seed); let now = 3_000_000;
  const call = (req) => {
    const rec = stored ? JSON.parse(stored) : null;
    const res = handleRequest(rec, { code: 'GAPSX', ...req }, { now, rng, timing: { botDelay: () => 500 } });
    if (res.changed) stored = JSON.stringify(res.record);
    return res;
  };
  return { call, record: () => JSON.parse(stored), later: (ms) => { now += ms; } };
}
const me = (id) => ({ playerId: id, name: id, avatar: 'owl' });
function headsUp(stack = 10_000) {
  const s = server();
  s.call({ op: 'open', ...me('H'), settings: { startingStack: stack } });
  s.call({ op: 'hello', ...me('A') });
  s.call({ op: 'do', ...me('A'), m: { t: 'sit', seat: 1 } });
  return s;
}
const toAct = (s) => { const st = s.record().state; return st.hand && !st.hand.result && st.hand.toAct >= 0 ? st.seats[st.hand.toAct]?.playerId ?? null : null; };
function playOut(s, steps = 400) {
  for (let i = 0; i < steps; i++) {
    const st = s.record().state;
    if (st.hand?.result) return;
    const who = toAct(s);
    if (who && !who.startsWith('bot-')) {
      const l = legalActions(st, st.hand.toAct);
      s.call({ op: 'do', ...me(who), m: { t: 'act', action: { type: l.canCheck ? 'check' : 'call' } } });
    } else { s.later(1700); s.call({ op: 'tick', ...me('H') }); }
  }
}

t('peek: an open table says so and saves nothing; closed and removed say why', () => {
  const s = headsUp();
  const before = JSON.stringify(s.record());
  const r = s.call({ op: 'peek', ...me('Z') });
  assert.equal(r.reply.t, 'peek'); assert.equal(r.changed, false);
  assert.equal(JSON.stringify(s.record()), before);
  assert.equal(handleRequest(null, { op: 'peek', code: 'NOPEX', ...me('Z') }).reply.t, 'closed');
  s.call({ op: 'do', ...me('H'), m: { t: 'kick', seat: 1 } });
  assert.equal(s.call({ op: 'peek', ...me('A') }).reply.t, 'closed');
});
t('run it twice on: a player who picked Once makes an all-in run once', () => {
  for (const pref of [true, false]) {
    const s = headsUp();
    s.call({ op: 'do', ...me('H'), m: { t: 'settings', runTwice: true } });
    s.call({ op: 'do', ...me('A'), m: { t: 'runPref', twice: pref } });
    assert.equal(s.call({ op: 'tick', ...me('A') }).reply.view.myRunTwice, pref);
    s.call({ op: 'do', ...me('H'), m: { t: 'deal' } });
    const first = toAct(s);
    s.call({ op: 'do', ...me(first), m: { t: 'act', action: { type: 'raise', amount: 1e9 } } });
    const second = toAct(s);
    s.call({ op: 'do', ...me(second), m: { t: 'act', action: { type: 'call' } } });
    const h = s.record().state.hand;
    assert.equal(!!h.twice, pref, `pref ${pref}`);
    assert.equal(!!h.runOnce, !pref);
  }
  // A watcher can't set one.
  const s = headsUp();
  s.call({ op: 'hello', ...me('W') });
  assert.equal(s.call({ op: 'do', ...me('W'), m: { t: 'runPref', twice: false } }).reply.t, 'error');
});
t('rabbit hunt: after a fold before the river everyone sees the rest of the board; never during the hand', () => {
  const s = headsUp();
  s.call({ op: 'do', ...me('H'), m: { t: 'settings', rabbitHunt: true } });
  s.call({ op: 'do', ...me('H'), m: { t: 'deal' } });
  const first = toAct(s);
  const during = s.call({ op: 'tick', ...me('H') }).reply.view.hand;
  assert.equal(during.rabbit, null);
  s.call({ op: 'do', ...me(first), m: { t: 'act', action: { type: 'fold' } } });
  const st = s.record().state;
  const v = viewFor(st, 'A');
  assert.equal(v.hand.rabbit.length, 5);
  assert.deepEqual(v.hand.rabbit, st.hand.board.slice(0, 5));
  // Off: none.
  const s2 = headsUp();
  s2.call({ op: 'do', ...me('H'), m: { t: 'deal' } });
  s2.call({ op: 'do', ...me(toAct(s2)), m: { t: 'act', action: { type: 'fold' } } });
  assert.equal(viewFor(s2.record().state, 'A').hand.rabbit, null);
});
t('Sit & Go blinds follow the Bots schedule scaled to the stack', () => {
  assert.deepEqual(sngBlinds(3000, 0, 'regular'), { level: 1, sb: 25, bb: 50, handsLeft: 8 });
  assert.equal(sngBlinds(3000, 8, 'regular').bb, 100);
  assert.equal(sngBlinds(3000, 4, 'turbo').bb, 100);
  assert.equal(sngBlinds(30_000, 0, 'regular').bb, 500);
});
t('Sit & Go: only between hands; no rebuys, newcomers or chip changes; ends with prizes and every chip kept', () => {
  for (const seed of [1, 2, 3]) {
    const s = server(seed);
    s.call({ op: 'open', ...me('H'), settings: { startingStack: 3000 } });
    for (const seat of [1, 2, 3]) s.call({ op: 'do', ...me('H'), m: { t: 'addBot', seat } });
    assert.equal(s.call({ op: 'do', ...me('A'), m: { t: 'startSng' } }).reply.t, 'error', 'host only');
    const r = s.call({ op: 'do', ...me('H'), m: { t: 'startSng', speed: 'turbo' } });
    assert.equal(r.reply.t, 'state');
    assert.equal(r.reply.view.sng.entrants, 4);
    assert.equal(r.reply.view.settings.bigBlind, 50);
    assert.equal(s.call({ op: 'do', ...me('H'), m: { t: 'addBot', seat: 4 } }).reply.t, 'error');
    assert.equal(s.call({ op: 'do', ...me('H'), m: { t: 'adjustChips', seat: 1, delta: 500 } }).reply.t, 'error');
    s.call({ op: 'hello', ...me('N') });
    assert.equal(s.call({ op: 'do', ...me('N'), m: { t: 'sit', seat: 5 } }).reply.t, 'error');
    s.call({ op: 'do', ...me('H'), m: { t: 'deal' } });
    let maxLevel = 0;
    for (let hand = 0; hand < 200 && s.record().state.sng?.active; hand++) {
      playOut(s);
      assert.equal(totalChips(s.record().state), 12_000, 'every chip kept');
      maxLevel = Math.max(maxLevel, s.record().state.sng?.active ? sngBlinds(3000, s.record().state.sng.handsPlayed, 'turbo').level : 0);
      if (s.record().state.seats[0]?.chips === 0 && s.record().state.sng?.active) {
        assert.equal(s.call({ op: 'do', ...me('H'), m: { t: 'rebuy', amount: 3000 } }).reply.t, 'error', 'no rebuys');
      }
      s.later(6000); s.call({ op: 'tick', ...me('H') });
    }
    const st = s.record().state;
    assert.equal(st.sng.active, false, 'it finished');
    const res = st.sng.result;
    assert.equal(res.length, 4);
    assert.deepEqual(res.map(p => p.place), [1, 2, 3, 4]);
    assert.equal(res.reduce((n, p) => n + p.prize, 0), 12_000);
    assert.equal(res[0].prize, 7800); assert.equal(res[1].prize, 4200);
    assert.equal(st.settings.bigBlind, 30, 'the table\'s own blinds come back');
    assert.equal(totalChips(st), 12_000);
    const v = viewFor(st, 'H');
    assert.ok(!JSON.stringify(v.sng).includes('bot-'), 'no ids in the view');
    assert.equal(s.call({ op: 'do', ...me('H'), m: { t: 'clearSng' } }).reply.view.sng, null);
  }
});
t('Friends replayer: a server hand replays to the chips it ended with', () => {
  const s = headsUp();
  s.call({ op: 'do', ...me('H'), m: { t: 'deal' } });
  playOut(s);
  const v = viewFor(s.record().state, 'H');
  const rec = friendToRecord(friendHandRecord(v, v.mySeat, 1234));
  const frames = buildReplay(rec);
  assert.ok(frames.length >= 3);
  const last = frames[frames.length - 1];
  const potIn = rec.actions.reduce((n, a) => n + (a.amount || 0), 0);
  assert.ok(last.pot <= potIn && last.pot > 0, `pot ${last.pot} of ${potIn}`);
  assert.equal(last.board.length, 5);
});

section('Saved data');
t('the new keys follow cloud save', () => {
  for (const k of ['poker-trainer-situation-texture', 'poker-trainer-custom-drills', 'poker-trainer-challenges', 'poker-trainer-results']) assert.ok(SYNCED_KEYS.includes(k), k);
});

console.log(`\n${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
