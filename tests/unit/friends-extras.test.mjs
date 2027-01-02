/**
 * friends-extras.test.mjs — the Friends table additions from docs/FEATURE_GAPS.md
 * that live on the table server (src/engine/friendServer.js) and the table rules
 * (src/engine/friendTable.js):
 *
 *   S16 Turn clock and time bank: the host picks 15/30/60 seconds and a bank of
 *       0/30/60; a turn that runs out goes on to the bank; time used comes off;
 *       an empty bank checks or folds and sits the player out as before.
 *   N25 Emotes: a seated player's reaction reaches the others and isn't kept;
 *       too many in a row are dropped; watchers and unknown ones are refused.
 *   N27 Watcher chat: someone without a seat can chat, marked as watching.
 *   N29 Run it twice: an all-in before the river deals two boards, each run wins
 *       half of every pot, and no chip is lost. Run 2 keeps the cards already
 *       seen; each run goes to the best hand on its own board (second audit).
 *
 * Run: node tests/unit/friends-extras.test.mjs
 */
import assert from 'node:assert/strict';
import { handleRequest, TURN_SECS, BANK_SECS } from '../../src/engine/friendServer.js';
import { createFriendTable, sitDown, startHand, act, viewFor, totalChips, setRunTwice, dealRunout, legalActions, secondBoard } from '../../src/engine/friendTable.js';
import { EMOTES, cleanChatLine, chatEntry, SEAT_TO_CHAT_MSG } from '../../src/engine/tableChat.js';
import { friendHandRecord, friendToRecord } from '../../src/engine/friendHands.js';
import { handText } from '../../src/engine/handText.js';
import { buildSidePots } from '../../src/engine/sidePots.js';
import { compareHands } from '../../src/engine/gtoLogic.js';

let passed = 0;
async function test(name, fn) {
  try { await fn(); passed++; console.log(`  ✓ ${name}`); }
  catch (e) { console.error(`  ✗ ${name}\n${e.stack}`); process.exit(1); }
}
function seeded(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
function server(seed = 7) {
  let stored = null;
  const rng = seeded(seed);
  let now = 1_000_000;
  const call = (req) => {
    const rec = stored ? JSON.parse(stored) : null;
    const res = handleRequest(rec, { code: 'ABCDE', ...req }, { now, rng, timing: { botDelay: () => 1000 } });
    if (res.changed) stored = JSON.stringify(res.record);
    return res;
  };
  return { call, record: () => JSON.parse(stored), later: (ms) => { now += ms; } };
}
const me = (id) => ({ playerId: id, name: id, avatar: 'owl' });
function table() {
  const s = server();
  s.call({ op: 'open', ...me('H'), settings: { startingStack: 10_000 } });
  s.call({ op: 'hello', ...me('A') });
  s.call({ op: 'do', ...me('A'), m: { t: 'sit', seat: 1 } });
  return s;
}
const toActId = (s) => { const st = s.record().state; return st.seats[st.hand.toAct].playerId; };

console.log('S16 · turn clock and time bank');
await test('only the host sets the clock; the choices are 15/30/60 and a bank of 0/30/60', async () => {
  const s = table();
  assert.deepEqual(TURN_SECS, [15, 30, 60]);
  assert.deepEqual(BANK_SECS, [0, 30, 60]);
  assert.equal(s.call({ op: 'do', ...me('A'), m: { t: 'settings', turnSecs: 15 } }).reply.t, 'error');
  assert.equal(s.call({ op: 'do', ...me('H'), m: { t: 'settings', turnSecs: 20 } }).reply.t, 'error');
  const r = s.call({ op: 'do', ...me('H'), m: { t: 'settings', turnSecs: 15, bankSecs: 30 } });
  assert.equal(r.reply.meta.turnSecs, 15);
  assert.equal(r.reply.meta.bankSecs, 30);
  assert.equal(r.reply.meta.myBankMs, 30_000);
  // The blinds didn't change (no blinds note for a clock change).
  assert.equal(s.record().state.lastSettings, undefined);
  // Everyone hears about it.
  assert.equal(r.pushes.find(p => p.to === 'A')?.msg.meta.turnSecs, 15);
});

await test('a turn that runs out goes on to the bank; the time used comes off it', async () => {
  const s = table();
  s.call({ op: 'do', ...me('H'), m: { t: 'settings', turnSecs: 15, bankSecs: 30 } });
  s.call({ op: 'do', ...me('H'), m: { t: 'deal' } });
  const who = toActId(s);
  assert.equal(s.call({ op: 'tick', ...me(who) }).reply.meta.turnMsLeft, 15_000);
  s.later(15_100);
  let r = s.call({ op: 'tick', ...me('H') });
  assert.equal(toActId(s), who, 'still their turn');
  assert.equal(r.reply.meta.inBank, true);
  assert.ok(Math.abs(r.reply.meta.turnMsLeft - 30_000) < 200, `bank time left ${r.reply.meta.turnMsLeft}`);
  s.later(10_000);
  r = s.call({ op: 'do', ...me(who), m: { t: 'act', action: { type: 'call' } } });
  assert.notEqual(r.reply.t, 'error');
  assert.equal(r.reply.meta.inBank, false);
  assert.ok(Math.abs(s.call({ op: 'tick', ...me(who) }).reply.meta.myBankMs - 20_000) < 200, 'ten seconds used');
  // Setting the bank again fills it back up.
  s.call({ op: 'do', ...me('H'), m: { t: 'settings', bankSecs: 60 } });
  assert.equal(s.call({ op: 'tick', ...me(who) }).reply.meta.myBankMs, 60_000);
});

await test('an empty bank checks or folds for them and sits them out, as before', async () => {
  const s = table();
  s.call({ op: 'do', ...me('H'), m: { t: 'settings', turnSecs: 15, bankSecs: 30 } });
  s.call({ op: 'do', ...me('H'), m: { t: 'deal' } });
  const who = toActId(s);
  s.later(15_100); s.call({ op: 'tick', ...me('H') });
  s.later(30_100); s.call({ op: 'tick', ...me('H') });
  const st = s.record().state;
  const seat = st.seats.findIndex(x => x?.playerId === who);
  assert.equal(st.seats[seat].sittingOut, true);
  assert.equal(s.call({ op: 'tick', ...me(who) }).reply.meta.myBankMs, 0);
});

await test('with no bank (the default) a turn runs out after the clock, as before', async () => {
  const s = table();
  s.call({ op: 'do', ...me('H'), m: { t: 'deal' } });
  const who = toActId(s);
  assert.equal(s.call({ op: 'tick', ...me(who) }).reply.meta.turnMsLeft, 30_000);
  s.later(30_100); s.call({ op: 'tick', ...me('H') });
  const st = s.record().state;
  assert.equal(st.seats[st.seats.findIndex(x => x?.playerId === who)].sittingOut, true);
});

console.log('N25 · emotes');
await test('a reaction reaches the others, is not kept, and floods are dropped', async () => {
  const s = table();
  s.call({ op: 'hello', ...me('W') });
  const r = s.call({ op: 'do', ...me('A'), m: { t: 'emote', e: 'nice' } });
  assert.deepEqual(r.reply.emotes.map(x => [x.seat, x.e]), [[1, 'nice']]);
  const to = r.pushes.filter(p => p.msg.t === 'emote').map(p => p.to).sort();
  assert.deepEqual(to, ['H', 'W']);
  assert.equal(r.pushes.some(p => p.msg.t === 'state'), false, 'no table update for a reaction');
  assert.equal(s.record().chat.length, 0, 'not in the chat');
  for (let i = 0; i < 3; i++) s.call({ op: 'do', ...me('A'), m: { t: 'emote', e: 'wow' } });
  const fifth = s.call({ op: 'do', ...me('A'), m: { t: 'emote', e: 'gg' } });
  assert.equal(fifth.pushes.filter(p => p.msg.t === 'emote').length, 0, 'the fifth in ten seconds is dropped');
  s.later(10_500);
  assert.equal(s.call({ op: 'do', ...me('A'), m: { t: 'emote', e: 'gg' } }).pushes.filter(p => p.msg.t === 'emote').length, 2);
  assert.equal(s.call({ op: 'do', ...me('W'), m: { t: 'emote', e: 'gg' } }).reply.t, 'error', 'a watcher has no seat to react from');
  assert.equal(s.call({ op: 'do', ...me('A'), m: { t: 'emote', e: 'nope' } }).reply.t, 'error');
  assert.ok(EMOTES.length >= 4);
});

console.log('N27 · watcher chat');
await test('someone watching can chat; the line says so', async () => {
  const s = table();
  s.call({ op: 'hello', ...me('W') });
  const r = s.call({ op: 'do', ...me('W'), m: { t: 'chat', text: 'nice table' } });
  assert.notEqual(r.reply.t, 'error');
  const line = r.reply.chat[0];
  assert.deepEqual([line.seat, line.name, line.watching, line.text], [-1, 'W', true, 'nice table']);
  // key: the sender's per-table hash (for Hide this player's messages, Jan 2 2027).
  assert.match(line.key, /^w[a-z0-9]+$/);
  assert.deepEqual(cleanChatLine(line), { id: line.id, text: 'nice table', at: line.at, seat: -1, name: 'W', watching: true, key: line.key });
  assert.equal(r.pushes.filter(p => p.msg.t === 'chat').length, 2);
  // A line that says seat -1 without watching is still refused, and a stranger
  // the table doesn't know can't chat.
  assert.equal(cleanChatLine({ id: 'x', text: 'hi', seat: -1 }), null);
  assert.throws(() => chatEntry({ text: 'hi' }, { seat: -1, name: 'W' }), { message: SEAT_TO_CHAT_MSG });
  assert.equal(s.call({ op: 'do', ...me('Z'), m: { t: 'chat', text: 'hi' } }).reply.t, 'error');
});

console.log('N29 · run it twice');
await test('the host turns it on; the setting reaches the table', async () => {
  const s = table();
  s.call({ op: 'do', ...me('H'), m: { t: 'settings', runTwice: true } });
  assert.equal(s.record().state.settings.runTwice, true);
  assert.equal(s.call({ op: 'do', ...me('A'), m: { t: 'settings', runTwice: false } }).reply.t, 'error');
});

await test('an all-in before the river: two boards, half of every pot each, no chip lost (300 hands)', async () => {
  let seed = 1;
  const rng = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 2 ** 32; };
  let twice = 0;
  for (let trial = 0; trial < 300; trial++) {
    let t = createFriendTable({ bigBlind: 100, startingStack: 10_000 });
    const n = 2 + (trial % 4);
    for (let i = 0; i < n; i++) t = sitDown(t, i, { playerId: `p${i}`, name: `P${i}`, buyIn: 2000 + (i * 1700) % 8000 });
    t = setRunTwice(t, true);
    const total = totalChips(t);
    t = startHand(t, rng);
    for (let g = 0; t.hand && !t.hand.result && g < 200; g++) {
      if (t.hand.runout) { t = dealRunout(t); continue; }
      const seat = t.hand.toAct;
      const l = legalActions(t, seat);
      const r = rng();
      const a = r < 0.15 && !l.canCheck ? { type: 'fold' } : r < 0.6 && l.canRaise ? { type: 'raise', amount: l.maxTarget } : { type: l.canCheck ? 'check' : 'call' };
      t = act(t, t.seats[seat].playerId, a);
    }
    assert.ok(t.hand.result, 'the hand finished');
    assert.equal(totalChips(t), total, 'no chip lost');
    const res = t.hand.result;
    if (!res.runs) continue;
    twice += 1;
    assert.equal(res.runs.length, 2);
    const b2 = secondBoard(t.hand);
    assert.deepEqual(b2.slice(0, t.hand.twiceFrom), t.hand.board.slice(0, t.hand.twiceFrom), 'the cards seen before the all-in are on both boards');
    assert.notDeepEqual(b2.slice(t.hand.twiceFrom), t.hand.board.slice(t.hand.twiceFrom), 'the rest is dealt again');
    const runSum = res.runs.flatMap(r => r.winners).reduce((a, w) => a + w.amount, 0);
    assert.equal(runSum, res.winners.reduce((a, w) => a + w.amount, 0));
    const v = viewFor(t, 'p0');
    assert.equal(v.hand.board2.length, 5, 'everyone sees the second board at the end');
  }
  assert.ok(twice > 100, `runs twice seen: ${twice}`);
});

// Second audit (Dec 31): the test above passed with the second board replacing
// cards everyone had already seen, and with both halves judged on the first
// board. These check what each run actually is and who wins it.
await test('run twice: run 2 keeps the cards seen before the all-in, each run goes to the best hand on its own board, odd chip to run 1 (odd stacks, 2-6 players, 400 hands)', async () => {
  const rng = seeded(31);
  const SHOWN = { preflop: 0, flop: 3, turn: 4 };
  let checked = 0, fromFlop = 0, threeWay = 0;
  for (let trial = 0; trial < 400; trial++) {
    let t = createFriendTable({ bigBlind: 100, startingStack: 10_000 });
    const n = 2 + (trial % 5);
    for (let i = 0; i < n; i++) t = sitDown(t, i, { playerId: `p${i}`, name: `P${i}`, buyIn: 101 + Math.floor(rng() * 9899) });
    t = setRunTwice(t, true);
    const total = totalChips(t);
    t = startHand(t, rng);
    for (let g = 0; t.hand && !t.hand.result && g < 300; g++) {
      if (t.hand.runout) { t = dealRunout(t); continue; }
      const seat = t.hand.toAct;
      const l = legalActions(t, seat);
      const r = rng();
      // Check or call most of the time early, so all-ins also come on the flop and turn.
      const a = r < 0.1 && !l.canCheck ? { type: 'fold' }
        : r < 0.35 && l.canRaise ? { type: 'raise', amount: l.maxTarget }
        : { type: l.canCheck ? 'check' : 'call' };
      t = act(t, t.seats[seat].playerId, a);
    }
    assert.equal(totalChips(t), total, 'no chip lost');
    const h = t.hand, res = h.result;
    if (!res?.runs) continue;
    checked++;
    // The street the betting closed on: the last action in the log.
    const lastStreet = h.log.filter(e => e.action !== 'post').at(-1)?.street ?? 'preflop';
    assert.equal(h.twiceFrom, SHOWN[lastStreet], `twiceFrom matches the cards out when the betting closed (${lastStreet})`);
    if (h.twiceFrom > 0) fromFlop++;
    const b2 = res.runs[1].board;
    assert.deepEqual(b2.slice(0, h.twiceFrom), h.board.slice(0, h.twiceFrom), 'run 2 shares the cards already seen');
    assert.equal(new Set([...h.board, ...b2.slice(h.twiceFrom)].map(c => JSON.stringify(c))).size, 5 + (5 - h.twiceFrom), 'run 2 cards are new cards');
    // Expected chips per run, worked out here pot by pot.
    const parts = Object.keys(h.players).map(Number).map(seat => ({ id: seat, investment: h.players[seat].invested, folded: h.players[seat].folded, holeCards: h.players[seat].hole }));
    const live = parts.filter(p => !p.folded);
    if (live.length >= 3) threeWay++;
    const want = [{}, {}];
    let odd = 0;
    for (const pot of buildSidePots(parts)) {
      if (pot.eligible.length === 1) continue;
      if (pot.amount % 2) odd++;
      [h.board, b2].forEach((board, r) => {
        let best = [];
        for (const p of pot.eligible) {
          if (!best.length) { best = [p]; continue; }
          const c = compareHands([...p.holeCards, ...board], [...best[0].holeCards, ...board]);
          if (c === 'win') best = [p]; else if (c === 'split') best.push(p);
        }
        best.forEach(p => { want[r][p.id] = true; });
      });
    }
    [0, 1].forEach(r => {
      const got = res.runs[r].winners.filter(w => w.amount > 0).map(w => w.seat);
      Object.keys(want[r]).map(Number).forEach(seat => assert.ok(got.includes(seat), `run ${r + 1}: seat ${seat} has a best hand on its board and gets chips`));
    });
    if (!res.returned.length) {
      const sum = r => res.runs[r].winners.reduce((a, w) => a + w.amount, 0);
      const contested = buildSidePots(parts).filter(p => p.eligible.length > 1).reduce((a, p) => a + p.amount, 0);
      const uncontested = buildSidePots(parts).filter(p => p.eligible.length === 1).reduce((a, p) => a + p.amount, 0);
      assert.equal(sum(0) - uncontested - sum(1), odd, 'each contested pot split in half, the odd chip to run 1');
      assert.equal(sum(0) + sum(1), contested + uncontested);
    }
  }
  assert.ok(checked > 100, `hands run twice: ${checked}`);
  assert.ok(fromFlop > 10, `run twice from the flop or turn: ${fromFlop}`);
  assert.ok(threeWay > 10, `three or more players at the showdown: ${threeWay}`);
});

await test('a hand run twice keeps both runs in the table history and the copied text', async () => {
  let t = createFriendTable({ bigBlind: 100, startingStack: 10_000 });
  t = sitDown(t, 0, { playerId: 'a', name: 'Ann' }); t = sitDown(t, 1, { playerId: 'b', name: 'Bo' });
  t = setRunTwice(t, true);
  t = startHand(t, seeded(5));
  for (let g = 0; !t.hand.result && g < 20; g++) {
    if (t.hand.runout) { t = dealRunout(t); continue; }
    const seat = t.hand.toAct;
    const l = legalActions(t, seat);
    t = act(t, t.seats[seat].playerId, l.canRaise ? { type: 'raise', amount: l.maxTarget } : { type: 'call' });
  }
  const rec = friendHandRecord(viewFor(t, 'a'), 0, 1);
  assert.equal(rec.runs.length, 2);
  const text = handText(friendToRecord(rec));
  assert.match(text, /\nRun 1: \S+ \S+ \S+ \S+ \S+/);
  assert.match(text, /\nRun 2: \S+ \S+ \S+ \S+ \S+/);
});

await test('off (the default): one board, no second run, nothing changes', async () => {
  let t = createFriendTable({ bigBlind: 100, startingStack: 10_000 });
  t = sitDown(t, 0, { playerId: 'a', name: 'A' }); t = sitDown(t, 1, { playerId: 'b', name: 'B' });
  t = startHand(t, seeded(3));
  assert.equal(t.hand.board2, undefined);
  for (let g = 0; !t.hand.result && g < 20; g++) {
    if (t.hand.runout) { t = dealRunout(t); continue; }
    const seat = t.hand.toAct;
    const l = legalActions(t, seat);
    t = act(t, t.seats[seat].playerId, l.canRaise ? { type: 'raise', amount: l.maxTarget } : { type: 'call' });
  }
  assert.equal(t.hand.result.runs, undefined);
  assert.equal(viewFor(t, 'a').hand.board2, null);
});

console.log(`\n${passed} friends extras tests passed`);
