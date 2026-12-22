/**
 * friend-reconnect.test.mjs — friends can still find and join a table after the
 * host's connection dropped and came back (a phone sent to the background), and
 * can take an open seat while a hand is being played.
 *
 * Each player gets their own stand-in Supabase client (one socket each) sharing
 * one in-memory Realtime, so one player's connection can drop on its own. Like
 * the real server, a dropped connection loses its presence, and coming back
 * rejoins the channel without re-announcing presence: the app has to do that.
 *
 * Run: node tests/unit/friend-reconnect.test.mjs
 */
import assert from 'node:assert/strict';
import { supabaseTransport, useSupabaseClientForTests, NO_TABLE_MSG } from '../../src/platform/friendNet.js';
import { HostSession, GuestSession } from '../../src/components/friends/friendSession.js';

function fakeRealtime() {
  const rooms = new Map();
  const room = (name) => { if (!rooms.has(name)) rooms.set(name, { members: new Set(), presence: new Map() }); return rooms.get(name); };
  const makeClient = () => {
    const chans = new Set();
    const realtime = {
      up: true,
      isConnected() { return this.up; },
      connect() {
        if (this.up || this.asleep) return;   // asleep: the phone is in the background, nothing runs
        this.up = true;
        // The client rejoins its channels by itself once connected; presence is not re-sent.
        chans.forEach(ch => setTimeout(() => ch._subCb?.('SUBSCRIBED'), 1));
      },
      // The connection drops: the server forgets this client's presence.
      drop() {
        this.up = false;
        chans.forEach(ch => { ch._forget(); ch._subCb?.('CHANNEL_ERROR'); });
      },
    };
    const client = {
      realtime,
      channel(name, { config }) {
        const r = room(name);
        const key = config.presence.key;
        const on = { broadcast: [], join: [], leave: [], sync: [] };
        const ch = {
          on(type, filter, cb) { (type === 'broadcast' ? on.broadcast : on[filter.event]).push(cb); return ch; },
          subscribe(cb) { ch._subCb = cb; r.members.add(ch); setTimeout(() => { cb('SUBSCRIBED'); on.sync.forEach(f => f()); }, 1); return ch; },
          presenceState() { return Object.fromEntries([...r.presence.keys()].map(k => [k, [{}]])); },
          get state() { return realtime.up ? 'joined' : 'errored'; },
          async track() {
            if (!realtime.up) return 'error';
            r.presence.set(key, ch); r.members.forEach(m => m !== ch && m._ev('join', key));
            return 'ok';
          },
          untrack() { ch._forget(); },
          async send({ payload }) {
            if (!realtime.up) return 'error';
            const copy = JSON.parse(JSON.stringify(payload));
            r.members.forEach(m => m !== ch && m._live() && setTimeout(() => m._on.broadcast.forEach(f => f({ payload: copy })), 1));
            return 'ok';
          },
          _on: on,
          _live: () => realtime.up,
          _ev(event, k) { if (realtime.up) on[event].forEach(f => f({ key: k })); },
          _forget() { if (r.presence.get(key) === ch) { r.presence.delete(key); r.members.forEach(m => m !== ch && m._ev('leave', key)); } },
        };
        ch._remove = () => { ch._forget(); r.members.delete(ch); chans.delete(ch); };
        chans.add(ch);
        return ch;
      },
      removeChannel(ch) { ch._remove(); },
    };
    return client;
  };
  return { makeClient, rooms };
}

const tick = (ms = 30) => new Promise(r => setTimeout(r, ms));
let passed = 0;
async function test(name, fn) {
  try { await fn(); passed++; console.log(`  ✓ ${name}`); }
  catch (e) { console.error(`  ✗ ${name}\n${e.stack}`); process.exit(1); }
}

const rt = fakeRealtime();
const seen = { host: [], a: [], b: [], c: [] };
const last = (k) => seen[k].filter(x => x.v).at(-1);

const hostClient = rt.makeClient();
useSupabaseClientForTests(hostClient);
const host = new HostSession({
  transport: supabaseTransport, me: { playerId: 'H', name: 'Host', avatar: 'fox' }, botDelay: 5,
  settings: { bigBlind: 100, smallBlind: 50, startingStack: 10_000 }, onView: (v, m) => seen.host.push({ v, m }),
});
const code = await host.start();
host.hostDo({ t: 'sit', seat: 0 });

// Each guest gets its own client (its own socket).
async function newGuest(id) {
  useSupabaseClientForTests(rt.makeClient());
  const k = id.toLowerCase();
  const g = new GuestSession({
    transport: supabaseTransport, code, me: { playerId: id, name: id, avatar: 'owl' },
    onView: (v, m) => seen[k].push({ v, m }), onError: (e) => seen[k].push({ error: e }),
    onClosed: (msg) => seen[k].push({ closed: msg }),
  });
  await g.start();
  return g;
}

await test('a friend joins and the hand starts with bots in the other seats', async () => {
  host.hostDo({ t: 'addBot', seat: 2 });
  const a = await newGuest('A');
  await tick();
  a.send({ t: 'sit', seat: 1 }); await tick(60);
  assert.equal(last('a').v.mySeat, 1);
  host.deal(); await tick(60);
  assert.ok(last('host').v.hand && !last('host').v.hand.result, 'a hand is being played');
});

await test('a second friend can take an open seat while the hand is being played', async () => {
  const b = await newGuest('B');
  await tick();
  assert.ok(last('b').v.hand && !last('b').v.hand.result, 'joined mid-hand');
  b.send({ t: 'sit', seat: 4 }); await tick(60);
  assert.equal(last('b').v.mySeat, 4);
  assert.equal(last('b').v.hand.players[4], undefined, 'not dealt into the hand already running');
});

await test("the host's connection drops: the table can't be found, and the host's screen says so", async () => {
  hostClient.realtime.asleep = true;
  hostClient.realtime.drop();
  await tick();
  assert.equal(last('host').m.offline, true);
  useSupabaseClientForTests(rt.makeClient());
  const t0 = Date.now();
  await assert.rejects(supabaseTransport.join(code), (e) => e.message === NO_TABLE_MSG);
  assert.ok(Date.now() - t0 < 9_000);
});

await test('the host comes back: presence is announced again and friends can join mid-game', async () => {
  // The page comes back to the front; the table reconnects the hung-up socket by itself.
  hostClient.realtime.asleep = false;
  await tick(4_500);   // at most one watch interval
  assert.equal(hostClient.realtime.up, true, 'reconnected');
  assert.ok(Object.keys(Object.fromEntries(rt.rooms.get(`pokertrainer-${code}`).presence)).includes('host'), 'host is in presence again');
  assert.equal(last('host').m.offline, false);
  const c = await newGuest('C');
  await tick();
  c.send({ t: 'sit', seat: 6 }); await tick(60);
  assert.equal(last('c').v.mySeat, 6);
});

await test('a friend still gets in when the host is connected but missing from presence', async () => {
  rt.rooms.get(`pokertrainer-${code}`).presence.delete('host');
  useSupabaseClientForTests(rt.makeClient());
  const conn = await supabaseTransport.join(code);
  assert.ok(conn.id);
  conn.close();
});

console.log(`\nfriend-reconnect: ${passed} passed`);
process.exit(0);
