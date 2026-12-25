/**
 * bug-sweep-dec25-friends.test.mjs — fixes from the December 25 sweep of the
 * Play with friends table (engine/friendTable.js, components/friends/friendSession.js,
 * platform/friendNet.js).
 *
 *  1. A pot only one live player can win still holds folded players' chips:
 *     those are won, not "returned".
 *  2. Heads-up, a big blind all-in for less than the small blind leaves the
 *     small blind nothing to decide (and folding can't cost chips).
 *  3. An uncalled bet goes back at the end of the street, so leaving during an
 *     all-in run-out doesn't hand it to the winner.
 *  4. Going heads-up, nobody posts the big blind twice in a row.
 *  5. Anyone with the code posing as the host (presence with a later epoch, a
 *     'host' left in presence, a cleartext "knock again") can't end the table.
 *  6. Host buttons name the sit-down (sid): one aimed at a player who left
 *     doesn't land on whoever took the seat.
 *  7. After a handoff, people who never rejoin aren't dealt in.
 *  Also: a handoff pack never carries a muted player's id unhashed, and a
 *  friend who knocks while a new host is still setting up still gets in.
 *
 * Run: node tests/unit/bug-sweep-dec25-friends.test.mjs
 */
import assert from 'node:assert/strict';
import {
  createFriendTable, sitDown, standUp, startHand, act, legalActions, totalChips, finishRunout, setChips,
  viewFor, tableForHandoff, cleanHandoffTable, awayUntilBack, moveSeat,
} from '../../src/engine/friendTable.js';
import { HostSession, GuestSession, handoffId } from '../../src/components/friends/friendSession.js';
import { supabaseTransport, useSupabaseClientForTests, useNetTimingsForTests } from '../../src/platform/friendNet.js';

let passed = 0;
async function test(name, fn) {
  try { await fn(); passed++; console.log(`  ✓ ${name}`); }
  catch (e) { console.error(`  ✗ ${name}\n${e.stack}`); process.exit(1); }
}
const tick = (ms = 30) => new Promise(r => setTimeout(r, ms));
async function until(ok, ms = 8_000, what = 'condition') {
  const end = Date.now() + ms;
  while (Date.now() < end) { if (ok()) return; await tick(25); }
  throw new Error(`timed out waiting for ${what}`);
}

const table = (chips) => {
  let t = createFriendTable({ bigBlind: 100, startingStack: 10_000 });
  chips.forEach((c, i) => { if (c != null) t = sitDown(t, i, { playerId: `p${i}`, name: `P${i}`, buyIn: c }); });
  return t;
};
const who = (t) => t.seats[t.hand.toAct].playerId;
const card = (s) => ({ rank: s.slice(0, -1), suit: s.slice(-1) });
const cards = (str) => str.split(' ').map(card);

// ── 1. Dead money in a one-player pot ─────────────────────────────────────────

await test('1: chips folded players left in a side pot are won, not returned', () => {
  // Seat 0 button, 1 small blind with only 100, 2 big blind, 3 under the gun.
  let t = table([10_000, 100, 10_000, 10_000]);
  t = startHand(t, () => 0.3);
  assert.deepEqual([t.hand.dealer, t.hand.sb, t.hand.bb], [0, 1, 2]);
  // Seat 1 wins the main pot with aces; seat 2 is left alone in the side pot.
  t.hand.board = cards('Kh 9s 5d 3c Jh');
  t.hand.players[1].hole = cards('As Ad');
  t.hand.players[2].hole = cards('8c 4d');
  t.hand.players[3].hole = cards('Qc Qd');
  t.hand.players[0].hole = cards('2s 2d');
  const total = totalChips(t);
  t = act(t, 'p3', { type: 'call' });
  t = act(t, 'p0', { type: 'fold' });
  t = act(t, 'p1', { type: 'call' });          // all-in for 100
  t = act(t, 'p2', { type: 'check' });
  t = act(t, who(t), { type: 'raise', amount: 400 }); t = act(t, who(t), { type: 'call' });   // flop: 2 bets, 3 calls
  t = act(t, who(t), { type: 'raise', amount: 1_000 }); t = act(t, who(t), { type: 'fold' }); // turn: 3 folds
  t = finishRunout(t);
  while (!t.hand.result) t = act(t, who(t), { type: 'check' });
  const r = t.hand.result;
  // Main pot 300 (100 each from seats 1-3) to the aces; the side pot, 400 from
  // seat 2 and 400 seat 3 left when it folded, only seat 2 can win: it's won.
  // (Before the fix it showed as seat 2's own chips "returned", with no win.)
  assert.deepEqual(r.winners.map(w => [w.seat, w.amount]), [[1, 300], [2, 800]]);
  assert.deepEqual(r.returned, [], 'nothing of seat 2 was unmatched: seat 3 put in as much');
  assert.equal(t.hand.players[2].invested, 500, "the turn bet nobody called went back to seat 2's stack");
  assert.equal(totalChips(t), total, 'no chips made or lost');
  // The banner's "up on the hand": won + returned − invested.
  const back = r.returned.filter(x => x.seat === 2).reduce((s, x) => s + x.amount, 0);
  assert.equal(r.winners.find(w => w.seat === 2).amount + back - t.hand.players[2].invested, 300);
});

// ── 2. Short big blind heads-up ──────────────────────────────────────────────

await test('2: heads-up, a big blind all-in for less than the small blind: no decision, the extra goes back', () => {
  let t = table([10_000, 10_000]);
  t = setChips(t, 1, 20);
  const total = totalChips(t);
  t = startHand(t, () => 0.4);
  assert.deepEqual([t.hand.dealer, t.hand.sb, t.hand.bb], [0, 0, 1]);
  assert.equal(t.hand.toAct, -1, 'nobody is asked to act');
  assert.equal(t.hand.runout, true);
  assert.equal(t.seats[0].chips, 9_980, 'the small blind only has 20 in');
  assert.equal(legalActions(t, 0), null);
  t = finishRunout(t);
  assert.ok(t.hand.result);
  assert.equal(totalChips(t), total);
  assert.equal([...t.hand.result.winners, ...t.hand.result.returned].reduce((s, w) => s + w.amount, 0), 40);
});

await test('2: heads-up, a big blind all-in for more than the small blind: the small blind still decides', () => {
  let t = table([10_000, 10_000]);
  t = setChips(t, 1, 80);
  t = startHand(t, () => 0.4);
  assert.equal(t.hand.toAct, 0);
  const legal = legalActions(t, 0);
  assert.equal(legal.canRaise, false, 'nobody left to raise against');
  t = act(t, 'p0', { type: 'call' });
  assert.equal(t.seats[0].chips, 10_000 - 80, 'only the 80 the big blind could match stays in');
  assert.equal(t.hand.players[0].invested, 80);
});

await test('2: three-handed, a short big blind still makes the others pay the full big blind', () => {
  let t = table([10_000, 10_000, 10_000]);
  t = setChips(t, 2, 20);
  t = startHand(t, () => 0.4);
  assert.deepEqual([t.hand.dealer, t.hand.sb, t.hand.bb, t.hand.toAct], [0, 1, 2, 0]);
  assert.equal(legalActions(t, 0).toCall, 100);
});

// ── 3. Uncalled bets go back at the end of the street ───────────────────────

await test('3: an uncalled raise comes back before the run-out, so leaving keeps it', () => {
  let t = table([10_000, 200, 200]);
  const total = totalChips(t);
  t = startHand(t, () => 0.3);
  t = act(t, 'p0', { type: 'raise', amount: 300 });
  t = act(t, 'p1', { type: 'call' });
  if (t.hand.toAct === 2) t = act(t, 'p2', { type: 'call' });
  assert.equal(t.hand.runout, true);
  assert.equal(t.seats[0].chips, 9_800, '100 nobody could call is back');
  assert.equal(t.hand.players[0].invested, 200);
  t = standUp(t, 'p0');
  t = finishRunout(t);
  assert.equal(t.seats[0].chips, 9_800, 'leaving mid run-out keeps it');
  assert.equal(totalChips(t), total);
  t = startHand(sitDown(t, 3, { playerId: 'p3', name: 'P3' }), () => 0.3);
  assert.equal(t.banked.p0, 9_800, 'banked when the seat freed up');
});

await test('3: an all-in call for less leaves the bettor with their unmatched chips', () => {
  let t = table([10_000, 10_000, 500]);
  t = startHand(t, () => 0.3);
  // Seat 0 (button) folds; seat 1 small blind raises to 3,000; seat 2 (big blind, 500) calls all-in.
  t = act(t, 'p0', { type: 'fold' });
  t = act(t, 'p1', { type: 'raise', amount: 3_000 });
  t = act(t, 'p2', { type: 'call' });
  assert.equal(t.hand.runout, true);
  assert.equal(t.hand.players[1].invested, 500);
  assert.equal(t.seats[1].chips, 9_500);
  t = finishRunout(t);
  assert.deepEqual(t.hand.result.returned, [], 'nothing left over to return at the showdown');
});

// ── 4. Going heads-up ────────────────────────────────────────────────────────

await test('4: when the table goes heads-up, the last big blind takes the button instead of posting again', () => {
  let t = table([10_000, 10_000, 10_000]);
  t = startHand(t, () => 0.1);
  assert.deepEqual([t.hand.dealer, t.hand.sb, t.hand.bb], [0, 1, 2]);
  t = standUp(t, 'p0');                       // the button leaves (folds)
  while (!t.hand.result) {
    const l = legalActions(t, t.hand.toAct);
    t = finishRunout(act(t, who(t), { type: l.canCheck ? 'check' : 'call' }));
  }
  t = startHand(t, () => 0.2);
  assert.equal(t.hand.bb, 1, 'seat 2 had the big blind, seat 1 posts it now');
  assert.equal(t.hand.dealer, 2); assert.equal(t.hand.sb, 2);
  // Heads-up from then on the blinds just alternate.
  t = finishRunout(act(t, who(t), { type: 'fold' }));
  t = startHand(t, () => 0.3);
  assert.deepEqual([t.hand.dealer, t.hand.bb], [1, 2]);
  t = finishRunout(act(t, who(t), { type: 'fold' }));
  t = startHand(t, () => 0.3);
  assert.deepEqual([t.hand.dealer, t.hand.bb], [2, 1]);
});

await test('4: when the small blind leaves, the button carries on as usual', () => {
  let t = table([10_000, 10_000, 10_000]);
  t = startHand(t, () => 0.1);
  t = standUp(t, 'p1');
  while (!t.hand.result) {
    const l = legalActions(t, t.hand.toAct);
    t = finishRunout(act(t, who(t), { type: l.canCheck ? 'check' : 'call' }));
  }
  t = startHand(t, () => 0.2);
  assert.deepEqual([t.hand.dealer, t.hand.sb, t.hand.bb], [2, 2, 0]);
});

// ── 6. Sit-down ids ──────────────────────────────────────────────────────────

function stubTransport() {
  const link = { cbs: [], onConnect(cb) { this.cbs.push(cb); }, close() {}, drop() {} };
  return { link, async host() { return link; } };
}
function fakeConn(id) {
  const c = { id, sent: [], msg: [], closeCbs: [] };
  c.send = (m) => c.sent.push(JSON.parse(JSON.stringify(m)));
  c.onMessage = (cb) => c.msg.push(cb);
  c.onClose = (cb) => c.closeCbs.push(cb);
  c.close = () => c.closeCbs.forEach(cb => cb());
  c.deliver = (m) => c.msg.forEach(cb => cb(m));
  return c;
}

await test('6: every sit-down gets its own sid, shown in the view, kept through a move and a handoff', () => {
  let t = table([10_000, 10_000]);
  const [a, b] = [t.seats[0].sid, t.seats[1].sid];
  assert.ok(a && b && a !== b);
  assert.equal(viewFor(t, 'p0').seats[1].sid, b);
  t = moveSeat(t, 1, 5);
  assert.equal(t.seats[5].sid, b, 'a move keeps the sit-down');
  t = standUp(t, 'p1');
  t = sitDown(t, 5, { playerId: 'p1', name: 'P1' });
  assert.ok(t.seats[5].sid > b, 'sitting down again is a new sit-down');
  const moved = cleanHandoffTable(JSON.parse(JSON.stringify(tableForHandoff(t, 'p0', (id) => `h-${id}`))));
  assert.equal(moved.seats[5].sid, t.seats[5].sid);
  const later = sitDown(moved, 3, { playerId: 'p9', name: 'P9' });
  assert.ok(later.seats[3].sid > t.seats[5].sid, 'the next host keeps counting up');
});

await test('6: a host button aimed at a player who left does nothing to whoever sits there now', async () => {
  const net = stubTransport();
  const errors = [];
  const host = new HostSession({ transport: net, me: { playerId: 'H', name: 'Host' }, settings: { bigBlind: 100, startingStack: 10_000 }, onView: () => {}, onError: (e) => errors.push(e) });
  await host.start();
  host.hostDo({ t: 'sit', seat: 0 });
  host.state = sitDown(host.state, 3, { playerId: 'X', name: 'Xan' });
  const oldSid = host.state.seats[3].sid;
  host.state = standUp(host.state, 'X');
  host.state = sitDown(host.state, 3, { playerId: 'Y', name: 'Yas' });
  for (const m of [{ t: 'kick', seat: 3, sid: oldSid }, { t: 'adjustChips', seat: 3, sid: oldSid, delta: -500 },
    { t: 'setChips', seat: 3, sid: oldSid, chips: 5 }, { t: 'hostSitOut', seat: 3, sid: oldSid },
    { t: 'move', seat: 3, sid: oldSid, to: 6 }, { t: 'mute', seat: 3, sid: oldSid, on: true }]) host.hostDo(m);
  assert.equal(errors.length, 6, 'each one refused');
  assert.equal(host.state.seats[3].playerId, 'Y');
  assert.equal(host.state.seats[3].chips, 10_000);
  assert.equal(host.state.seats[3].sittingOut, false);
  assert.equal(host.muted.size, 0);
  // With the sid of the player who's there it works.
  host.hostDo({ t: 'adjustChips', seat: 3, sid: host.state.seats[3].sid, delta: -500 });
  assert.equal(host.state.seats[3].chips, 9_500);
  host.hostDo({ t: 'kick', seat: 3, sid: host.state.seats[3].sid });
  assert.equal(host.state.seats[3], null);
  host.stop();
});

// ── 7. After a handoff ───────────────────────────────────────────────────────

await test('7: after a handoff, players who haven\'t rejoined are away until their hello', async () => {
  const code = 'QWERT', rounds = 50;
  const t = table([10_000, null, 10_000, null, 10_000]);   // p0 old host, p2 new host, p4 not back yet
  const ids = {};
  for (const id of ['p0', 'p2', 'p4']) ids[id] = await handoffId(code, id, rounds);
  const pack = { epoch: 0, running: true, order: [], muted: [], table: cleanHandoffTable(JSON.parse(JSON.stringify(tableForHandoff(t, 'p0', (id) => ids[id] || id)))) };
  const net = stubTransport();
  let view;
  const host = new HostSession({ transport: net, me: { playerId: 'p2', name: 'P2' }, settings: pack.table.settings, code, handoff: pack, hashRounds: rounds, resumeHoldMs: 0, onView: (v) => { view = v; } });
  await host.start();
  const s = host.state.seats;
  assert.equal(s[2].away, false, 'the new host is here');
  assert.equal(s[4].away, true, 'p4 is away until they rejoin');
  assert.equal(s[4].sittingOut, false, 'but not sat out: rejoining deals them straight back in');
  assert.equal(s[0].away, true);
  assert.equal(view.canStart, false, 'nobody to play with yet');
  // p4 rejoins.
  const conn = fakeConn('g-p4');
  net.link.cbs.forEach(cb => cb(conn));
  conn.deliver({ t: 'hello', playerId: 'p4', name: 'P4' });
  await until(() => host.state.seats[4].away === false, 2_000, 'p4 back');
  assert.equal(view.canStart, true);
  host.stop();
});

await test('7: awayUntilBack leaves bots and the new host alone', () => {
  let t = table([10_000, 10_000]);
  t = { ...t, seats: t.seats.map((s, i) => (i === 1 ? { ...s, bot: true, playerId: 'bot-x' } : s)) };
  const next = awayUntilBack(t, 'p0');
  assert.equal(next.seats[0].away, false);
  assert.equal(next.seats[1].away, false);
});

// ── Over the (fake) network ──────────────────────────────────────────────────

// Realtime with presence metas (as in friend-handoff.test.mjs): broadcast to
// everyone else; presence by key, several clients may share a key.
function fakeRealtime() {
  const rooms = new Map();
  const room = (name) => { if (!rooms.has(name)) rooms.set(name, { members: new Set(), presence: new Map() }); return rooms.get(name); };
  const client = {
    channel(name, { config }) {
      const r = room(name);
      const key = config.presence.key;
      const on = { broadcast: [], join: [], leave: [], sync: [] };
      const syncAll = () => r.members.forEach(m => setTimeout(() => m._on.sync.forEach(f => f()), 1));
      const ch = {
        on(type, filter, cb) { (type === 'broadcast' ? on.broadcast : on[filter.event]).push(cb); return ch; },
        subscribe(cb) { r.members.add(ch); setTimeout(() => { cb('SUBSCRIBED'); on.sync.forEach(f => f()); }, 1); return ch; },
        presenceState() {
          const out = {};
          r.presence.forEach((byCh, k) => { if (byCh.size) out[k] = [...byCh.values()]; });
          return out;
        },
        async track(meta) {
          if (!r.presence.has(key)) r.presence.set(key, new Map());
          r.presence.get(key).set(ch, { ...meta });
          r.members.forEach(m => m !== ch && m._ev('join', key));
          syncAll();
        },
        untrack() {
          const byCh = r.presence.get(key);
          if (byCh?.delete(ch)) { r.members.forEach(m => m !== ch && m._ev('leave', key)); syncAll(); }
        },
        async send({ payload }) {
          const copy = JSON.parse(JSON.stringify(payload));
          r.members.forEach(m => m !== ch && setTimeout(() => m._on.broadcast.forEach(f => f({ payload: copy })), 1));
          return 'ok';
        },
        _on: on,
        _ev(event, k) { on[event].forEach(f => f({ key: k })); },
      };
      ch._remove = () => { ch.untrack(); r.members.delete(ch); };
      return ch;
    },
    removeChannel(ch) { ch._remove(); },
  };
  return { client, rooms };
}

const rt = fakeRealtime();
useSupabaseClientForTests(rt.client);
const NET = { HOST_GONE_GRACE_MS: 400, PRESENCE_GRACE_MS: 300, FIND_HOST_MS: 600, ANSWER_MS: 2_000, KNOCK_EVERY_MS: 100, WELCOME_WAIT_MS: 150, PING_MS: 300, RIVAL_WINDOW_MS: 500 };
useNetTimingsForTests(NET);
const ROUNDS = 200;
const FAST = { hashRounds: ROUNDS, stagger: 4_000, carryOnMs: 2_500, resumeHoldMs: 200 };

function person(name, playerId) {
  const p = { name, playerId, views: [], notes: [], closed: null, session: null, switched: 0 };
  p.hooks = {
    onView: (v, m) => p.views.push({ v, m }),
    onError: (e) => p.views.push({ error: e }),
    onNote: (n) => p.notes.push(n),
    onClosed: (msg) => { p.closed = msg; },
    onSwitch: (s) => { p.session = s; p.switched++; },
  };
  p.me = { playerId, name, avatar: 'owl' };
  p.last = () => p.views.filter(x => x.v).at(-1);
  p.isHost = () => p.session instanceof HostSession;
  p.join = async (code) => {
    p.session = new GuestSession({ transport: supabaseTransport, code, me: p.me, ...p.hooks, ...FAST });
    await p.session.start();
  };
  return p;
}
const spyOn = async (code, key, meta) => {
  const ch = rt.client.channel(`pokertrainer-${code}`, { config: { presence: { key } } });
  ch.subscribe(() => {});
  await tick(20);
  if (meta) await ch.track(meta);
  return ch;
};

const H = person('Host', 'pid-host-aaaa'), A = person('Ann', 'pid-ann-bbbb'), B = person('Ben', 'pid-ben-cccc');
let code;

await test('net: a table with friends at it opens; packs go out', async () => {
  H.session = new HostSession({ transport: supabaseTransport, me: H.me, settings: { bigBlind: 100, startingStack: 10_000 }, ...H.hooks, hashRounds: ROUNDS });
  code = await H.session.start();
  H.session.hostDo({ t: 'sit', seat: 0 });
  await A.join(code); await B.join(code);
  A.session.send({ t: 'sit', seat: 2 }); B.session.send({ t: 'sit', seat: 5 });
  await until(() => A.session.pack?.order?.length === 2 && B.session.pack, 4_000, 'packs');
});

await test('5: a fake "host" in presence with a later epoch doesn\'t end a table whose friends are at it', async () => {
  await tick(NET.RIVAL_WINDOW_MS + 100);   // the table has been open a while
  const fake = await spyOn(code, 'host', { epoch: 99, inst: '0' });
  await tick(300);
  assert.equal(H.isHost() || H.session instanceof HostSession, true);
  assert.equal(H.switched, 0, 'the host did not step down');
  assert.equal(H.session.stopped, undefined);
  // The table still works for Ann.
  const before = A.views.length;
  H.session.hostDo({ t: 'adjustChips', seat: 2, sid: H.last().v.seats[2].sid, delta: 100 });
  await until(() => A.views.length > before && A.last().v.seats[2].chips === 10_100, 2_000, 'Ann sees the change');
  // The fake leaves presence: guests ping the real host, which answers, so they stay.
  const annConn = A.session.conn;
  rt.client.removeChannel(fake);
  await tick(NET.HOST_GONE_GRACE_MS + NET.PING_MS + 300);
  assert.equal(A.session.conn, annConn, 'Ann kept her connection');
  assert.equal(A.session.carrying, undefined);
  assert.equal(A.notes.length, 0);
});

await test('5: a forged "knock again" in the clear doesn\'t make a guest reconnect', async () => {
  const spy = await spyOn(code, 'g-spy');
  const conn = B.session.conn;
  await spy.send({ payload: { kind: 'stale', from: 'host', to: conn.id } });
  await tick(NET.PING_MS + 300);
  assert.equal(B.session.conn, conn, 'same connection');
  assert.equal(B.session.carrying, undefined);
  rt.client.removeChannel(spy);
});

await test('5: a real "knock again" (the host dropped the guest) still reconnects them to their seat', async () => {
  const old = B.session.conn;
  // The host gave up on Ben (as after he was offline too long) without Ben knowing.
  const entry = [...H.session.conns.values()].find(e => e.conn.id === old.id);
  entry.conn.fireClose();
  await until(() => H.last().m.connected[5] === false, 2_000, 'host marks Ben gone');
  B.session.send({ t: 'back' });   // Ben taps something: the host doesn't know this connection
  await until(() => B.session.conn && B.session.conn !== old && !B.session.carrying, 4_000, 'Ben reconnected');
  await until(() => H.last().m.connected[5] === true && B.last().v.mySeat === 5, 3_000, 'Ben back in his seat');
});

await test('5: a host that just opened (or just came back) still steps down for a later epoch', async () => {
  // A fresh host for the same code at an older epoch, its guests long gone: the real table outranks it.
  const X = person('Ann', A.playerId);
  X.session = new HostSession({ transport: supabaseTransport, me: X.me, settings: { bigBlind: 100, startingStack: 10_000 }, ...X.hooks, hashRounds: ROUNDS, code, handoff: { ...A.session.pack, epoch: 0 } });
  // H runs epoch 0; give it a later one so it outranks X (epoch 1).
  const r = rt.rooms.get(`pokertrainer-${code}`);
  const hidden = r.presence.get('host');
  r.presence.delete('host');
  await X.session.start();
  r.presence.get('host').forEach((meta, ch) => hidden.set(ch, meta));
  hidden.forEach((meta, ch) => { if (meta.inst && meta.epoch === 0) hidden.set(ch, { ...meta, epoch: 5 }); });
  r.presence.set('host', hidden);
  r.members.forEach(m => m._on.sync.forEach(f => f()));
  await until(() => X.session instanceof GuestSession, 3_000, 'the fresh host steps down');
  assert.equal(H.switched, 0, 'the playing table keeps its host');
  await until(() => X.last()?.v?.mySeat === 2, 4_000, 'back in her seat as a player');
  X.session.stop();
  await tick(400);
});

await test('5: a fake "host" left in presence doesn\'t keep guests waiting on a host that vanished', async () => {
  const fake = await spyOn(code, 'host', { epoch: 0, inst: 'zzz' });
  await tick(100);
  // The real host's tab dies without a word.
  H.session.stopped = true;
  clearTimeout(H.session.turnTimer); clearTimeout(H.session.nextTimer);
  H.session.link.drop();
  // Guests notice: the 'host' still in presence doesn't answer on their key.
  await until(() => A.session.carrying || A.closed || A.notes.length, NET.HOST_GONE_GRACE_MS + NET.PING_MS + 2_000, 'Ann notices the host is gone');
  assert.ok(A.notes.includes('The host left. Keeping the table going…') || A.closed);
  rt.client.removeChannel(fake);
  // With the fake gone the next in line can open the table again.
  await until(() => A.isHost() || B.isHost(), 8_000, 'someone runs the table');
  await tick(300);
  (A.isHost() ? A : B).session.stop();
  await tick(400);
});

// ── Handoff pack and set-up races ────────────────────────────────────────────

await test('a mute made while the pack is being worked out never goes out unhashed', async () => {
  const net = stubTransport();
  // A slow hash, so the pack for the host's own sit-down is still being worked out below.
  const host = new HostSession({ transport: net, me: { playerId: 'H', name: 'Host' }, settings: { bigBlind: 100, startingStack: 10_000 }, onView: () => {}, hashRounds: 300_000 });
  await host.start();
  await tick(5);
  host.hostDo({ t: 'sit', seat: 0 });   // the pack for this is still being worked out while Ben sits and is muted
  const conn = fakeConn('g-b');
  net.link.cbs.forEach(cb => cb(conn));
  conn.deliver({ t: 'hello', playerId: 'pid-ben-xyz', name: 'Ben' });
  conn.deliver({ t: 'sit', seat: 4 });
  await until(() => host.state.seats[4], 1_000, 'Ben seated');
  host.hostDo({ t: 'mute', seat: 4, on: true });
  await until(() => conn.sent.some(m => m.t === 'succ' && m.pack.muted.length), 10_000, 'a pack with the mute');
  for (const m of conn.sent.filter(x => x.t === 'succ')) {
    assert.equal(JSON.stringify(m.pack).includes('pid-ben-xyz'), false, 'no pack holds Ben\'s id');
  }
  host.stop();
});

await test('a friend who knocks while a new host is still setting up still gets in', async () => {
  const code2 = 'ZXCVB', rounds = 30_000;   // a slow hash: set-up takes a moment
  const t = table([10_000, null, 10_000]);
  const ids = { p0: await handoffId(code2, 'p0', rounds), p2: await handoffId(code2, 'p2', rounds) };
  const pack = { epoch: 0, running: false, order: [], muted: [], table: cleanHandoffTable(JSON.parse(JSON.stringify(tableForHandoff(t, 'p2', (id) => ids[id])))) };
  const link = { cbs: [], onConnect(cb) { this.cbs.push(cb); }, close() {}, drop() {} };
  const conn = fakeConn('g-early');
  // The transport hands over a connection the moment the table opens.
  const net = { async host() { setTimeout(() => link.cbs.forEach(cb => cb(conn)), 0); return link; } };
  const host = new HostSession({ transport: net, me: { playerId: 'p0', name: 'P0' }, settings: pack.table.settings, code: code2, handoff: pack, hashRounds: rounds, onView: () => {} });
  const started = host.start();
  await tick(1);
  conn.deliver({ t: 'hello', playerId: 'p2', name: 'P2' });
  await started;
  await until(() => conn.sent.some(m => m.t === 'state' && m.view.mySeat === 2), 4_000, 'the early friend gets their seat back');
  host.stop();
});

console.log(`\nbug-sweep-dec25-friends: ${passed} passed`);
process.exit(0);
