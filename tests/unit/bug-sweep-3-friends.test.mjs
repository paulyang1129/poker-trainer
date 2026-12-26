/**
 * bug-sweep-3-friends.test.mjs — fixes from the third sweep of the server-run
 * Play with friends table (engine/friendServer.js, engine/friendTable.js,
 * components/friends/tableSession.js).
 *
 *  C2  A player id like "__proto__" or "constructor" is refused, and no id can
 *      read or write what every object inherits (banked chips, people).
 *  C3  A host button aimed at a sit-down that's gone does nothing to the newcomer.
 *  C4  Only a seated player can report seats as away; someone heard from lately
 *      (a heartbeat tick counts) is never sat out; a removed player gets nothing.
 *  C5  A stream of hellos from new ids can't grow the table's list of people,
 *      or the pushes each change sends, without end.
 *  C6  The host's powers move on: "Leave, keep it going" (handoff), or a host
 *      who's gone while someone else is there.
 *  C9  A closed table leaves a note, so a late visitor hears "closed".
 *  C10 A move picked on a turn that's over is refused.
 *  C13 Odd chips in a 3-way split go one each, from the first winner left of the button.
 *  C14 A clock step that throws can't wedge the table; close always works.
 *  C7, C8, C10, C11, C12 on the browser side (TableSession): presence only when the
 *      seat changes, a heartbeat, asking again for missed chat, the move's turn,
 *      meta.moving keeps legal, and meta.offline.
 *
 * Run: node tests/unit/bug-sweep-3-friends.test.mjs
 */
import assert from 'node:assert/strict';
import {
  handleRequest, cleanPlayerId, CLOSED_MSG, MAX_WATCHERS, AWAY_MS, SEEN_BUCKET_MS,
} from '../../src/engine/friendServer.js';
import {
  createFriendTable, sitDown, startHand, applyAction, legalActions, totalChips, isBanned, viewFor, REMOVED_MSG,
  actTurnKey,
} from '../../src/engine/friendTable.js';
import { TableSession, HEARTBEAT_MS } from '../../src/components/friends/tableSession.js';
import { NetError } from '../../src/platform/friendNet.js';

let passed = 0;
async function test(name, fn) {
  try { await fn(); passed++; console.log(`  ✓ ${name}`); }
  catch (e) { console.error(`  ✗ ${name}\n${e.stack}`); process.exit(1); }
}

// One table kept as JSON between requests, as the Edge Function keeps it.
function server(start = 1e6) {
  const srv = { stored: null, now: start };
  srv.call = (req) => {
    const rec = srv.stored ? JSON.parse(srv.stored) : null;
    const res = handleRequest(rec, { code: 'ABCDE', ...req }, { now: srv.now, rng: Math.random });
    if (res.changed) srv.stored = JSON.stringify(res.record);
    return res;
  };
  srv.rec = () => JSON.parse(srv.stored);
  return srv;
}
function table(ids = ['A', 'B']) {
  const srv = server();
  srv.call({ op: 'open', playerId: 'H', name: 'Hank' });
  ids.forEach((id, i) => {
    srv.call({ op: 'hello', playerId: id, name: id });
    const r = srv.call({ op: 'do', playerId: id, m: { t: 'sit', seat: i + 1 } });
    assert.equal(r.reply.t, 'state', r.reply.msg);
  });
  return srv;
}
const hostId = (srv) => srv.rec().hostId;

console.log('bug-sweep-3-friends');

// ── C2 ──
await test('C2 ids that every object has are refused; Object.prototype stays clean', () => {
  for (const bad of ['__proto__', 'constructor', 'toString', 'hasOwnProperty', 'a b', '', '-x', 'x'.repeat(65), 42, null, { id: 1 }]) {
    assert.equal(cleanPlayerId(bad), '', `refused: ${String(bad)}`);
  }
  assert.equal(cleanPlayerId('p-lx2-0af3'), 'p-lx2-0af3');
  assert.equal(cleanPlayerId('bot-1'), 'p-bot-1');
  const srv = table(['A']);
  srv.call({ op: 'do', playerId: 'A', m: { t: 'leave' } });          // makes a banked map
  for (const id of ['__proto__', 'constructor']) {
    const hi = srv.call({ op: 'hello', playerId: id, name: 'Evil' });
    assert.equal(hi.reply.t, 'error');
    const sit = srv.call({ op: 'do', playerId: id, m: { t: 'sit', seat: 3 } });
    assert.equal(sit.reply.t, 'error');
  }
  assert.equal(({}).seen, undefined);
  assert.equal(({}).name, undefined);
  assert.equal(srv.rec().state.seats[3], null);
});

await test('C2 the engine reads id-keyed maps for that id only', () => {
  let s = createFriendTable({ bigBlind: 100, startingStack: 10_000 });
  s.banked = { someone: 500 };
  s.banned = {};
  // Even if an odd id got this far, it brings a buy-in, not Object.prototype.
  s = sitDown(s, 2, { playerId: 'constructor', name: 'C', buyIn: 1_000 });
  assert.equal(s.seats[2].chips, 1_000);
  assert.equal(isBanned(s, 'constructor'), false);
  assert.equal(isBanned(s, 'toString'), false);
  const v = viewFor(s, 'constructor');
  assert.equal(v.myBanked, null);
  assert.equal(v.seats[2].pendingChips, 0);
  assert.equal(v.seats[2].movingTo, null);
});

// ── C3 ──
await test('C3 a kick aimed at a sit-down that has gone does nothing to the newcomer', () => {
  const srv = table(['A']);
  const sidA = srv.rec().state.seats[1].sid;
  srv.call({ op: 'do', playerId: 'A', m: { t: 'leave' } });
  srv.call({ op: 'hello', playerId: 'C', name: 'C' });
  srv.call({ op: 'do', playerId: 'C', m: { t: 'sit', seat: 1 } });
  const k = srv.call({ op: 'do', playerId: 'H', m: { t: 'kick', seat: 1, sid: sidA } });
  assert.equal(k.reply.t, 'error');
  assert.equal(srv.rec().state.seats[1].playerId, 'C');
  assert.equal(isBanned(srv.rec().state, 'C'), false);
});

// ── C4 ──
await test('C4 a stranger can\'t report anyone away; a seated reporter can\'t sit out someone heard from lately', () => {
  const srv = table(['A', 'B']);
  srv.call({ op: 'do', playerId: 'H', m: { t: 'deal' } });
  srv.now += 21_000;
  srv.call({ op: 'away', playerId: 'stranger', m: { seats: [0, 1, 2] } });
  assert.ok(srv.rec().state.seats.slice(0, 3).every(s => !s.away && !s.sittingOut), 'a stranger sat nobody out');
  assert.equal(srv.rec().people.stranger, undefined, 'and is not remembered');
  // Past AWAY_MS from the end of the 10s step A was last saved in (sweep 4 D3:
  // a request inside the same step isn't saved, so the server counts from there).
  srv.now += SEEN_BUCKET_MS;
  // A heartbeat from H and B (TableSession sends one every 8s); A's tab is gone.
  srv.call({ op: 'tick', playerId: 'H' });
  srv.call({ op: 'tick', playerId: 'B' });
  srv.call({ op: 'away', playerId: 'B', m: { seats: [0, 1] } });
  const st = srv.rec().state;
  assert.equal(st.seats[0].away, false, 'the host ticked: still here');
  assert.equal(st.seats[1].away, true, 'A really is gone');
});

await test('C4 a removed player gets nothing back from tick or away', () => {
  const srv = table(['A', 'B']);
  srv.call({ op: 'do', playerId: 'H', m: { t: 'kick', seat: 1 } });
  for (const op of ['tick', 'away', 'hello', 'do']) {
    const r = srv.call({ op, playerId: 'A', m: { seats: [0, 2] } });
    assert.equal(r.reply.t, 'closed', op);
    assert.equal(r.reply.msg, REMOVED_MSG, op);
    assert.equal(r.reply.view, undefined, `${op}: no view`);
  }
});

// ── C5 ──
await test('C5 hellos from many new ids keep the list of people and the pushes per change bounded', () => {
  const srv = table(['A', 'B']);
  for (let i = 0; i < 200; i++) { srv.now += 1; srv.call({ op: 'hello', playerId: `w${i}`, name: 'W' }); }
  const rec = srv.rec();
  assert.ok(Object.keys(rec.people).length <= MAX_WATCHERS + rec.state.seats.length + 1, `${Object.keys(rec.people).length} people kept`);
  const chat = srv.call({ op: 'do', playerId: 'A', m: { t: 'chat', text: 'hi' } });
  const states = chat.pushes.filter(p => p.msg.t === 'chat');
  assert.ok(states.length <= 2 + MAX_WATCHERS, `${states.length} pushes for one line`);
  assert.ok(states.some(p => p.to === 'B') && states.some(p => p.to === 'H'), 'everyone seated still hears');
  assert.ok(states.some(p => p.to === 'w199'), 'the newest watcher still hears');
  // Other requests from a stranger don't add them.
  srv.call({ op: 'tick', playerId: 'ghost' });
  srv.call({ op: 'do', playerId: 'ghost', m: { t: 'chat', text: 'x' } });
  assert.equal(srv.rec().people.ghost, undefined);
});

// ── C6 ──
await test('C6 "Leave, keep it going" hands the host\'s powers to the next person clockwise', () => {
  const srv = table(['A', 'B']);
  srv.call({ op: 'do', playerId: 'H', m: { t: 'mute', seat: 1, on: true } });
  const nope = srv.call({ op: 'do', playerId: 'B', m: { t: 'handoff' } });
  assert.equal(nope.reply.t, 'error');
  assert.equal(hostId(srv), 'H');
  const r = srv.call({ op: 'do', playerId: 'H', m: { t: 'handoff' } });
  assert.equal(hostId(srv), 'A');
  assert.ok(!srv.rec().muted.includes('A'), 'the new host is not left muted');
  assert.ok(srv.rec().chat.some(l => l.note && /^A is the host now/.test(l.text)));
  const aState = r.pushes.find(p => p.to === 'A' && p.msg.t === 'state');
  assert.equal(aState.msg.meta.isHost, true);
  assert.equal(r.reply.meta.isHost, false);
  assert.equal(srv.rec().state.seats[0].playerId, 'H', 'the old host keeps the seat as a player');
  // The new host can deal and close; the old one can't.
  assert.equal(srv.call({ op: 'do', playerId: 'H', m: { t: 'deal' } }).reply.t, 'error');
  assert.equal(srv.call({ op: 'do', playerId: 'A', m: { t: 'deal' } }).reply.t, 'state');
});

await test('C6 a host who is gone (sat out as away) hands the table to someone who is there', () => {
  const srv = table(['A', 'B']);
  // Past AWAY_MS from the end of the 10s step H was last saved in (sweep 4 D3).
  srv.now += AWAY_MS + SEEN_BUCKET_MS + 1_000;
  srv.call({ op: 'tick', playerId: 'B' });          // B is there; H and A have gone quiet
  srv.call({ op: 'away', playerId: 'B', m: { seats: [0, 1] } });
  assert.equal(hostId(srv), 'B');
  assert.equal(srv.rec().state.seats[0].away, true);
  // A paused table isn't stuck: the new host deals.
  srv.call({ op: 'do', playerId: 'A', m: { t: 'back' } });
  assert.equal(srv.call({ op: 'do', playerId: 'B', m: { t: 'deal' } }).reply.t, 'state');
});

await test('C6 a host whose own tick runs out a turn stays host', () => {
  const srv = table(['A']);
  srv.call({ op: 'do', playerId: 'H', m: { t: 'deal' } });
  srv.now += 31_000;
  srv.call({ op: 'tick', playerId: 'H' });
  assert.equal(hostId(srv), 'H');
});

// ── C9 ──
await test('C9 a closed table answers later visitors with "closed", not "no such table"', () => {
  const srv = table(['A']);
  const c = srv.call({ op: 'close', playerId: 'H' });
  assert.equal(c.closed, true);
  assert.deepEqual(Object.keys(c.record).sort(), ['closed', 'code', 'rev', 'updatedAt', 'v'], 'nothing of the table is kept');
  assert.ok(c.pushes.some(p => p.to === 'A' && p.msg.t === 'closed'));
  for (const op of ['hello', 'tick', 'do']) {
    const r = srv.call({ op, playerId: 'A' });
    assert.equal(r.reply.t, 'closed');
    assert.equal(r.reply.msg, CLOSED_MSG);
  }
  // Only the host closes.
  const srv2 = table(['A']);
  assert.equal(srv2.call({ op: 'close', playerId: 'A' }).reply.t, 'error');
  assert.equal(srv2.rec().closed, false);
});

// ── C10 ──
await test('C10 a move picked on a turn that is over is refused; one for this turn plays', () => {
  const srv = table(['A']);
  srv.call({ op: 'do', playerId: 'H', m: { t: 'deal' } });
  let st = srv.rec().state;
  const first = st.seats[st.hand.toAct].playerId;
  const oldTurn = actTurnKey(viewFor(st, first).hand);
  const ok = srv.call({ op: 'do', playerId: first, m: { t: 'act', action: { type: 'call' }, turn: oldTurn } });
  assert.equal(ok.reply.t, 'state', ok.reply.msg);
  st = srv.rec().state;
  const second = st.seats[st.hand.toAct].playerId;
  // A move sent with a turn that's already over (it arrived late) is refused, whoever is to act now.
  const late = srv.call({ op: 'do', playerId: second, m: { t: 'act', action: { type: 'check' }, turn: oldTurn } });
  assert.equal(late.reply.t, 'error');
  assert.match(late.reply.msg, /turn moved on/);
  assert.equal(srv.rec().state.hand.toAct, st.hand.toAct, 'nothing played');
});

// ── C13 ──
await test('C13 odd chips in a 3-way split go one each, from the first winner left of the button', () => {
  let s = createFriendTable({ bigBlind: 100, startingStack: 10_000 });
  ['a', 'b', 'c', 'd'].forEach((id, i) => { s = sitDown(s, i, { playerId: id, name: id, buyIn: 10_000 }); });
  s = startHand(s, () => 0.42);
  const h = s.hand;
  const c = (x) => ({ rank: x[0], suit: x[1] });
  h.board = ['As', 'Kd', 'Qc', 'Jh', 'Ts'].map(c);
  const holes = [['2s', '3h'], ['2h', '3d'], ['2d', '3c'], ['4s', '5h']];
  Object.keys(h.players).forEach((k, i) => { h.players[k].hole = holes[i].map(c); });
  const before = totalChips(s);
  for (let i = 0; i < 40 && !s.hand.result; i++) {
    const seat = s.hand.toAct;
    const L = legalActions(s, seat);
    const type = seat === s.hand.sb && s.hand.street === 'preflop' ? 'fold' : (L.canCheck ? 'check' : 'call');
    s = applyAction(s, seat, { type });
  }
  assert.ok(s.hand.result?.showdown, 'went to showdown');
  assert.equal(totalChips(s), before);
  const n = s.seats.length;
  const won = s.hand.result.winners.map(w => ({ ...w, order: (w.seat - s.hand.dealer - 1 + n) % n })).sort((x, y) => x.order - y.order);
  assert.equal(won.length, 3);
  assert.deepEqual(won.map(w => w.amount), [117, 117, 116], JSON.stringify(won));
});

// ── C14 ──
await test('C14 a clock step that throws is logged, the hand is called off and the table goes on', () => {
  const srv = table(['A']);
  srv.call({ op: 'do', playerId: 'H', m: { t: 'deal' } });
  const rec = srv.rec();
  const chips = totalChips(rec.state);
  rec.state.hand.runout = true; rec.state.hand.street = 'river'; rec.state.hand.board = null;   // the showdown will throw
  rec.event = { kind: 'runout', key: rec.turnKey, at: 0 };
  srv.stored = JSON.stringify(rec);
  const err = console.error; console.error = () => {};
  let r;
  try { r = srv.call({ op: 'tick', playerId: 'A' }); } finally { console.error = err; }
  assert.equal(r.reply.t, 'state');
  const after = srv.rec();
  assert.equal(after.state.hand, null, 'called off');
  assert.equal(totalChips(after.state), chips, 'everyone got their chips back');
  assert.ok(after.chat.some(l => l.note && /called off/.test(l.text)));
  assert.ok(after.nextDeadline > 0, 'the next hand is on its way');
});

await test('C14 close works even when a due clock would throw', () => {
  const srv = table(['A']);
  srv.call({ op: 'do', playerId: 'H', m: { t: 'deal' } });
  const rec = srv.rec();
  rec.state.hand.runout = true; rec.state.hand.street = 'river'; rec.state.hand.board = null;
  rec.event = { kind: 'runout', key: rec.turnKey, at: 0 };
  srv.stored = JSON.stringify(rec);
  const c = srv.call({ op: 'close', playerId: 'H' });
  assert.equal(c.closed, true);
});

// ── Browser side ──
const sessions = [];
function session(srv, playerId) {
  const sets = [];
  const views = [];
  const calls = [];
  let fail = null;
  const net = {
    name: 'fake',
    async call(req) { calls.push(req); if (fail) throw fail; return srv.call(req).reply; },
    listen: () => () => {},
    presence: () => ({ set: (m) => sets.push(m), list: () => [], close() {} }),
  };
  const s = new TableSession({ net, me: { playerId, name: playerId }, onView: (v, m) => views.push({ v, m }), onError() {}, onClosed() {}, onChat() {} });
  s.code = 'ABCDE';
  s.pres = net.presence();
  sessions.push(s);
  return { s, sets, views, calls, failWith: (e) => { fail = e; } };
}

await test('C7 presence is tracked again only when the seat changes', async () => {
  const srv = table(['A']);
  const a = session(srv, 'A');
  await a.s.request({ op: 'hello', name: 'A' });
  await a.s.request({ op: 'tick' });
  await a.s.request({ op: 'tick' });
  assert.deepEqual(a.sets, [{ seat: 1 }]);
  await a.s.request({ op: 'do', m: { t: 'leave' } });
  assert.deepEqual(a.sets, [{ seat: 1 }, { seat: -1 }]);
});

await test('C4/C8 a seated tab sends a heartbeat when it has sent nothing for a while; a quiet table is asked again', async () => {
  const srv = table(['A']);
  const a = session(srv, 'A');
  await a.s.request({ op: 'hello', name: 'A' });
  a.calls.length = 0;
  a.s.checkQuiet();
  assert.equal(a.calls.length, 0, 'just sent something');
  a.s.sentAt -= HEARTBEAT_MS;
  a.s.checkQuiet();
  await new Promise(r => setTimeout(r, 0));
  assert.deepEqual(a.calls.map(c => c.op), ['tick']);
  // Between hands, nothing heard for 30s: hello again (brings the chat back too).
  a.calls.length = 0;
  a.s.heardAt -= 30_000;
  a.s.checkQuiet();
  await new Promise(r => setTimeout(r, 0));
  assert.deepEqual(a.calls.map(c => c.op), ['hello']);
});

await test('C8 a chat line the table has but this screen never got is fetched again', async () => {
  const srv = table(['A', 'B']);
  const a = session(srv, 'A');
  await a.s.request({ op: 'hello', name: 'A' });
  srv.call({ op: 'do', playerId: 'B', m: { t: 'chat', text: 'missed me' } });   // its push never reached A
  a.calls.length = 0;
  await a.s.request({ op: 'tick' });
  assert.equal(a.s.meta.chatSeq, 1);
  assert.ok(a.s.chatTimer, 'waiting a moment for the push');
  await new Promise(r => setTimeout(r, 1_700));
  assert.ok(a.calls.some(c => c.op === 'hello'), 'asked again');
  assert.equal(a.s.chatSeq, 1);
  a.s.finish();
});

await test('C10/C11 a move carries its turn; while it is on its way meta.moving greys the buttons and legal stays', async () => {
  const srv = table(['A']);
  srv.call({ op: 'do', playerId: 'H', m: { t: 'deal' } });
  const st = srv.rec().state;
  const id = st.seats[st.hand.toAct].playerId;
  const p = session(srv, id);
  await p.s.request({ op: 'hello', name: id });
  const sending = p.s.send({ t: 'act', action: { type: 'call' } });
  const during = p.views.at(-1);
  assert.equal(during.m.moving, true);
  assert.ok(during.v.legal, 'legal kept: the pre-action row does not show meanwhile');
  await sending;
  const sent = p.calls.find(c => c.op === 'do');
  assert.equal(sent.m.turn, actTurnKey(st.hand));
  assert.equal(p.views.at(-1).m.moving, false);
});

await test('C12 no answer from the table shows "offline" until a reply comes', async () => {
  const srv = table(['A']);
  const a = session(srv, 'A');
  await a.s.request({ op: 'hello', name: 'A' });
  a.failWith(new NetError('Could not reach the table service.', 'offline'));
  await a.s.request({ op: 'tick' }, true);
  assert.equal(a.views.at(-1).m.offline, true);
  a.failWith(null);
  await a.s.request({ op: 'tick' }, true);
  assert.equal(a.views.at(-1).m.offline, false);
  // A refusal from the server is an answer, not "offline".
  a.failWith(new NetError('The table is busy. Try again.', 'server'));
  await a.s.request({ op: 'tick' }, true);
  assert.equal(a.views.at(-1).m.offline, false);
});

sessions.forEach(s => s.finish());   // their tick timers
console.log(`bug-sweep-3-friends: ${passed} passed`);
