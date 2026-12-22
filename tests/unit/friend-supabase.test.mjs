/**
 * friend-supabase.test.mjs — the Supabase transport (src/platform/friendNet.js)
 * against an in-memory stand-in for Supabase Realtime (broadcast + presence).
 * Runs a host and two guests through HostSession/GuestSession and checks that
 * what travels over the shared channel is encrypted: a third client listening
 * on the channel never sees anyone's cards.
 *
 * Run: node tests/unit/friend-supabase.test.mjs
 */
import assert from 'node:assert/strict';
import { supabaseTransport, useSupabaseClientForTests } from '../../src/platform/friendNet.js';
import { HostSession, GuestSession } from '../../src/components/friends/friendSession.js';

// A tiny Realtime: channels by name; broadcast to everyone else; presence by key.
function fakeRealtime() {
  const rooms = new Map();
  const room = (name) => { if (!rooms.has(name)) rooms.set(name, { members: new Set(), presence: new Map() }); return rooms.get(name); };
  const wire = [];
  const client = {
    channel(name, { config }) {
      const r = room(name);
      const key = config.presence.key;
      const on = { broadcast: [], join: [], leave: [], sync: [] };
      const ch = {
        on(type, filter, cb) { (type === 'broadcast' ? on.broadcast : on[filter.event]).push(cb); return ch; },
        subscribe(cb) { r.members.add(ch); setTimeout(() => { cb('SUBSCRIBED'); on.sync.forEach(f => f()); }, 1); return ch; },
        presenceState() { return Object.fromEntries([...r.presence.keys()].map(k => [k, [{}]])); },
        async track() { r.presence.set(key, ch); r.members.forEach(m => m !== ch && m._ev('join', key)); },
        untrack() { if (r.presence.get(key) === ch) { r.presence.delete(key); r.members.forEach(m => m !== ch && m._ev('leave', key)); } },
        async send({ payload }) {
          wire.push(JSON.stringify(payload));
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
  return { client, wire, rooms };
}

const tick = (ms = 30) => new Promise(r => setTimeout(r, ms));
let passed = 0;
async function test(name, fn) {
  try { await fn(); passed++; console.log(`  ✓ ${name}`); }
  catch (e) { console.error(`  ✗ ${name}\n${e.stack}`); process.exit(1); }
}

const rt = fakeRealtime();
useSupabaseClientForTests(rt.client);

const seen = { host: [], a: [], b: [] };
const host = new HostSession({
  transport: supabaseTransport, me: { playerId: 'H', name: 'Host', avatar: 'fox' },
  settings: { bigBlind: 100, startingStack: 10_000 }, onView: (v, m) => seen.host.push({ v, m }),
});
let code;
const guest = (id) => new GuestSession({
  transport: supabaseTransport, code: undefined, me: { playerId: id, name: id, avatar: 'owl' },
  onView: (v, m) => seen[id.toLowerCase()].push({ v, m }), onError: (e) => seen[id.toLowerCase()].push({ error: e }),
  onClosed: (msg) => seen[id.toLowerCase()].push({ closed: msg }),
});
const last = (k) => seen[k].filter(x => x.v).at(-1);

await test('host opens a table; a second host cannot take the same code', async () => {
  code = await host.start();
  host.hostDo({ t: 'sit', seat: 0 });
  await assert.rejects(supabaseTransport.host(code), /taken/);
});

await test('a wrong code finds no table', async () => {
  await assert.rejects(supabaseTransport.join('ZZZZZ'), /No open table/);
});

const a = guest('A'), b = guest('B');
await test('guests join, sit and get views', async () => {
  a.code = code; b.code = code;
  await a.start(); await b.start(); await tick();
  a.send({ t: 'sit', seat: 1 }); b.send({ t: 'sit', seat: 3 }); await tick(80);
  assert.equal(last('a').v.mySeat, 1);
  assert.equal(last('b').v.mySeat, 3);
  assert.deepEqual(last('host').v.seats.map(s => s?.name ?? null), ['Host', 'A', null, 'B', null, null, null, null, null]);
});

await test('a hand plays through; nothing on the wire shows a card', async () => {
  host.deal(); await tick(80);
  const mine = last('a').v.hand.players[1].hole;
  assert.equal(mine.length, 2);
  assert.equal(last('a').v.hand.players[3].hole, null);
  for (let i = 0; i < 30 && !last('host').v.hand.result; i++) {
    const toAct = last('host').v.hand.toAct;
    const who = toAct === 0 ? null : toAct === 1 ? a : b;
    const view = toAct === 0 ? last('host').v : toAct === 1 ? last('a').v : last('b').v;
    const action = { type: view.legal.canCheck ? 'check' : 'call' };
    if (who) who.send({ t: 'act', action }); else host.hostDo({ t: 'act', action });
    await tick(60);
  }
  assert.ok(last('host').v.hand.result?.showdown, 'reached showdown');
  assert.ok(last('a').v.hand.result?.showdown);
  // Cards look like {"rank":"A","suit":"s"}; none may appear in plain text on the channel.
  assert.equal(rt.wire.some(w => /"rank"|"hole"/.test(w)), false);
  // Host batches: one broadcast carries every guest's update.
  assert.ok(rt.wire.some(w => w.includes('"batch"') && w.includes('"boxes"')));
});

await test('host closing the table tells guests', async () => {
  host.stop(); await tick(500);
  assert.equal(seen.a.at(-1).closed, 'The host closed the table.');
  assert.equal(seen.b.at(-1).closed, 'The host closed the table.');
});

console.log(`\nfriend-supabase: ${passed} passed`);
process.exit(0);
