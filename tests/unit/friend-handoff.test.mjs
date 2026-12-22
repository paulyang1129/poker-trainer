/**
 * friend-handoff.test.mjs — a friends table that outlives its host
 * (friendSession.js handoff + friendNet.js Supabase transport), against an
 * in-memory stand-in for Supabase Realtime with presence metadata.
 *
 * Checks: the host leaving mid-hand hands the table to the next guest, the hand
 * is called off with every chip back where it was, seats and chips carry over,
 * the old host comes back as a player; a host that just vanishes is replaced
 * after the grace time; an old host that comes back to a moved table steps
 * down; the handoff pack never holds anyone's real id; and forged messages on
 * the channel (a fake "player left", a fake host answering) do nothing.
 *
 * Run: node tests/unit/friend-handoff.test.mjs
 */
import assert from 'node:assert/strict';
import { supabaseTransport, useSupabaseClientForTests, useNetTimingsForTests } from '../../src/platform/friendNet.js';
import { HostSession, GuestSession, handoffId } from '../../src/components/friends/friendSession.js';
import {
  createFriendTable, sitDown, startHand, act, tableForHandoff, cleanHandoffTable, totalChips,
} from '../../src/engine/friendTable.js';

// Realtime with presence metas: broadcast to everyone else; presence by key,
// several clients may share a key; every change syncs everyone.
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
useNetTimingsForTests({ HOST_GONE_GRACE_MS: 400, PRESENCE_GRACE_MS: 300, FIND_HOST_MS: 600, ANSWER_MS: 2_000, KNOCK_EVERY_MS: 100, WELCOME_WAIT_MS: 150 });

const tick = (ms = 60) => new Promise(r => setTimeout(r, ms));
async function until(ok, ms = 8_000, what = 'condition') {
  const end = Date.now() + ms;
  while (Date.now() < end) { if (ok()) return; await tick(25); }
  throw new Error(`timed out waiting for ${what}`);
}
let passed = 0;
async function test(name, fn) {
  try { await fn(); passed++; console.log(`  ✓ ${name}`); }
  catch (e) { console.error(`  ✗ ${name}\n${e.stack}`); process.exit(1); }
}

const ROUNDS = 500;  // a quick hash for tests; the app uses HANDOFF_ID_ROUNDS
const FAST = { hashRounds: ROUNDS, stagger: 4_000, carryOnMs: 15_000, resumeHoldMs: 300 };

// One person at the table: whichever session they're in now (guest or host).
function person(name, playerId) {
  const p = { name, playerId, views: [], notes: [], closed: null, session: null };
  p.hooks = {
    onView: (v, m) => p.views.push({ v, m }),
    onError: (e) => p.views.push({ error: e }),
    onNote: (n) => p.notes.push(n),
    onClosed: (msg) => { p.closed = msg; },
    onSwitch: (s) => { p.session = s; },
  };
  p.me = { playerId, name, avatar: 'owl' };
  p.last = () => p.views.filter(x => x.v).at(-1);
  p.isHost = () => p.session instanceof HostSession;
  p.join = async (code) => {
    p.session = new GuestSession({ transport: supabaseTransport, code, me: p.me, ...p.hooks, ...FAST });
    await p.session.start();
  };
  p.do = (m) => (p.isHost() ? p.session.hostDo(m) : p.session.send(m));
  return p;
}

// The seat to act plays a free check or a call.
function playOne(people) {
  const any = people.find(p => p.last()?.v?.hand)?.last().v;
  const toAct = any?.hand?.toAct;
  const p = people.find(x => x.last()?.v?.mySeat === toAct);
  if (!p) return false;
  const legal = p.last().v.legal;
  if (!legal) return false;
  p.do({ t: 'act', action: { type: legal.canCheck ? 'check' : 'call' } });
  return true;
}

// ── Engine ───────────────────────────────────────────────────────────────────

await test('engine: a hand called off in a handoff gives every chip back', () => {
  let t = createFriendTable({ bigBlind: 100, startingStack: 10_000 });
  t = sitDown(t, 0, { playerId: 'H', name: 'H' });
  t = sitDown(t, 2, { playerId: 'A', name: 'A' });
  t = sitDown(t, 4, { playerId: 'B', name: 'B', buyIn: 6_000 });
  const before = t.seats.map(s => s?.chips ?? null);
  t = startHand(t, () => 0.3);
  t = act(t, t.seats[t.hand.toAct].playerId, { type: 'raise', amount: 600 });
  t = act(t, t.seats[t.hand.toAct].playerId, { type: 'call' });
  const total = totalChips(t);
  const next = tableForHandoff(t, 'H', (id) => `h-${id}`);
  assert.equal(next.hand, null);
  assert.deepEqual(next.seats.map(s => s?.chips ?? null), before, 'stacks as before the deal');
  assert.equal(totalChips(next), total, 'no chips made or lost');
  assert.equal(next.seats[0].away, true); assert.equal(next.seats[0].sittingOut, true);
  assert.deepEqual(next.seats.filter(Boolean).map(s => s.playerId), ['h-H', 'h-A', 'h-B']);
  assert.equal(t.seats[0].playerId, 'H', 'the live table is untouched');
});

await test('engine: a handoff table from the network is checked', () => {
  assert.equal(cleanHandoffTable(null), null);
  assert.equal(cleanHandoffTable({ seats: [1, 2], settings: {} }), null, 'wrong seat count');
  const t = cleanHandoffTable({
    settings: { bigBlind: 'x', startingStack: -5 }, seats: [{ playerId: 'h-a', name: 'A'.repeat(50), chips: -3, leaving: true }, ...Array(8).fill(null)],
    dealer: 99, handNum: 'nope', banked: { 'h-b': 'NaN' },
  });
  assert.equal(t.seats[0].name.length, 16);
  assert.equal(t.seats[0].chips, 0);
  assert.equal(t.seats[0].leaving, false);
  assert.equal(t.dealer, -1);
  assert.equal(t.handNum, 0);
  assert.equal(t.settings.bigBlind, 100);
  assert.equal(t.banked['h-b'], 0);
});

// ── Over the (fake) network ─────────────────────────────────────────────────

const H = person('Host', 'pid-host-1a2b3c'), A = person('Ann', 'pid-ann-4d5e6f'), B = person('Ben', 'pid-ben-7g8h9i');
let code;

await test('host opens; guests sit; every seated guest gets a pack with no real ids in it', async () => {
  H.session = new HostSession({ transport: supabaseTransport, me: H.me, settings: { bigBlind: 100, startingStack: 10_000 }, ...H.hooks, hashRounds: ROUNDS, botDelay: 30 });
  code = await H.session.start();
  H.do({ t: 'sit', seat: 0 });
  await A.join(code); await B.join(code);
  A.do({ t: 'sit', seat: 2 }); B.do({ t: 'sit', seat: 5 });
  H.do({ t: 'addBot', seat: 7 });
  await until(() => A.session.pack?.order?.length === 2 && B.session.pack?.table.seats[7]?.bot, 4_000, 'packs');
  const json = JSON.stringify(A.session.pack);
  for (const id of [H.playerId, A.playerId, B.playerId]) assert.equal(json.includes(id), false, `pack hides ${id}`);
  assert.equal(A.session.pack.table.seats[2].playerId, await handoffId(code, A.playerId, ROUNDS));
  assert.deepEqual(A.session.pack.order, [A.session.conn.id, B.session.conn.id], 'clockwise from the host');
  assert.equal(JSON.stringify(A.session.pack).includes('"hole"'), false, 'no cards in the pack');
});

await test('a forged "player left" on the channel does nothing', async () => {
  const spy = rt.client.channel(`pokertrainer-${code}`, { config: { presence: { key: 'spy' } } });
  spy.subscribe(() => {});
  await tick(20);
  await spy.send({ payload: { kind: 'bye', from: A.session.conn.id, to: 'host' } });
  await spy.send({ payload: { kind: 'bye', from: 'host', to: B.session.conn.id } });
  await tick(500);
  assert.equal(H.last().m.connected[2], true, 'host still has Ann');
  assert.equal(B.closed, null, 'Ben still at the table');
  assert.equal(B.notes.length, 0);
  rt.client.removeChannel(spy);
});

let handStacks;
await test('the host leaves mid-hand: Ann runs the table, the hand is called off, chips go back', async () => {
  H.session.deal();
  await until(() => A.last()?.v?.hand && !A.last().v.hand.result, 3_000, 'a hand');
  handStacks = Object.fromEntries(Object.entries(A.last().v.hand.players).map(([seat, q]) => [seat, A.last().v.seats[seat].chips + q.invested]));
  // A few moves so chips are in the middle.
  for (let i = 0; i < 2; i++) { playOne([H, A, B]); await tick(150); }
  const pot = A.last().v.hand.potTotal;
  assert.ok(pot > 0);
  H.session.handOff();
  await until(() => A.isHost(), 8_000, 'Ann hosting');
  await until(() => B.last()?.m?.connected?.[5] && !B.session.carrying && A.last()?.m?.connected?.[5], 8_000, 'Ben back');
  assert.ok(A.notes.includes("You're running the table now."));
  assert.equal(A.session.code, code, 'same code');
  assert.equal(A.session.epoch, 1);
  const v = A.last().v;
  assert.deepEqual(v.seats.map(s => s?.name ?? null), ['Host', null, 'Ann', null, null, 'Ben', null, v.seats[7].name, null]);
  assert.equal(v.seats[7].bot, true, 'the bot stays');
  // The table Ann took over: every stack as it was before the called-off deal.
  const took = A.session.handoff.table;
  for (const [seat, chips] of Object.entries(handStacks)) assert.equal(took.seats[seat].chips, chips, `seat ${seat} got its chips back`);
  assert.equal(took.hand, null);
  assert.equal(v.seats[0].away, true); assert.equal(v.seats[0].sittingOut, true);
});

await test('the new host deals on, and everyone keeps playing', async () => {
  await until(() => A.last()?.v?.hand && !A.last().v.hand.result, 5_000, 'next hand');
  const h = A.last().v.hand;
  assert.equal(h.players[0], undefined, 'the host who left is not dealt in');
  for (let i = 0; i < 150 && !A.last().v.hand.result; i++) { playOne([A, B]); await tick(80); }
  assert.ok(A.last().v.hand.result, 'hand finished');
  await until(() => B.last().v.hand?.result, 2_000, 'Ben sees the result');
  const sum = A.last().v.seats.reduce((t, s) => t + (s?.bot ? 0 : (s?.chips || 0)), 0);
  assert.ok(sum > 0);
});

await test('the old host comes back as a player and gets their seat and chips', async () => {
  H.views.length = 0;
  await H.join(code);
  await until(() => H.last()?.v?.mySeat === 0, 4_000, 'host back in seat 0');
  assert.equal(H.last().v.seats[0].away, false);
  assert.equal(H.last().v.seats[0].chips, handStacks[0]);
  assert.equal(H.isHost(), false);
});

await test('a guest can\'t take a seat by sending a hashed id from the pack', async () => {
  const C = person('Cat', A.session.state.seats[5].playerId);   // Ben's hashed id
  await C.join(code);
  await until(() => C.last()?.v, 2_000, 'Cat view');
  assert.equal(C.last().v.mySeat, -1);
  C.session.stop();
});

await test('a fake host answering a joining guest is caught', async () => {
  // Someone on the channel answers every knock with their own key.
  const fake = rt.client.channel(`pokertrainer-${code}`, { config: { presence: { key: 'g-fake' } } });
  fake.on('broadcast', { event: 'm' }, ({ payload: m }) => {
    if (m?.kind === 'knock') fake.send({ payload: { kind: 'welcome', from: 'host', to: m.from, pub: { kty: 'EC', crv: 'P-256', x: 'AAAA', y: 'BBBB' } } });
  });
  fake.subscribe(() => {});
  await tick(20);
  await assert.rejects(supabaseTransport.join(code), /Two tables answered/);
  rt.client.removeChannel(fake);
});

await test('a host that just vanishes: after the grace time the next in line takes over', async () => {
  await until(() => B.session.pack?.order?.[0] === B.session.conn?.id, 4_000, 'Ben first in line');
  // Ann's tab dies: no goodbye, her browser just stops.
  const annHost = A.session;
  annHost.stopped = true;
  clearTimeout(annHost.turnTimer); clearTimeout(annHost.nextTimer);
  annHost.link.drop();
  await until(() => B.isHost(), 10_000, 'Ben hosting');
  assert.equal(B.session.epoch, 2);
  await until(() => H.last()?.m?.connected?.[0] && !H.session.carrying, 8_000, 'Host rejoined Ben');
  const v = B.last().v;
  assert.equal(v.seats[2].name, 'Ann'); assert.equal(v.seats[2].away, true);
});

let annAgain;
await test('an old host that comes back to a moved table steps down and rejoins', async () => {
  // Ann's browser wakes up still thinking it hosts epoch 1: it announces itself again.
  const X = person('Ann', A.playerId);
  X.session = new HostSession({ transport: supabaseTransport, me: X.me, settings: { bigBlind: 100, startingStack: 10_000 }, ...X.hooks, hashRounds: ROUNDS, code, handoff: { ...B.session.handoff, epoch: 0 } });
  // Open it while Ben's presence is hidden, as if the two never saw each other.
  const r = rt.rooms.get(`pokertrainer-${code}`);
  const hidden = r.presence.get('host');
  r.presence.delete('host');
  await X.session.start();
  r.presence.get('host').forEach((meta, ch) => hidden.set(ch, meta));
  r.presence.set('host', hidden);
  r.members.forEach(m => m._on.sync.forEach(f => f()));
  await until(() => X.session instanceof GuestSession, 3_000, 'Ann steps down');
  await until(() => X.last()?.v?.mySeat === 2 && B.last().m.connected[2], 5_000, 'Ann back in her seat under Ben');
  assert.equal(B.isHost(), true, 'Ben still hosts');
  annAgain = X;
});

await test('Close table still ends it for everyone', async () => {
  B.session.stop();
  await until(() => H.closed && annAgain.closed, 3_000, 'closed');
  assert.equal(H.closed, 'The host closed the table.');
});

console.log(`\nfriend-handoff: ${passed} passed`);
process.exit(0);
