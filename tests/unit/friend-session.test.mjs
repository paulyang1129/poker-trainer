/**
 * friend-session.test.mjs — host and guests talking through an in-memory
 * transport (src/components/friends/friendSession.js). Checks that guests only
 * ever receive their own hole cards, that actions travel both ways, that a
 * dropped player gets their full turn clock and then sits out until they say
 * they're back, and that the next hand deals by itself.
 *
 * Run: node tests/unit/friend-session.test.mjs
 */
import assert from 'node:assert/strict';
import { HostSession, GuestSession } from '../../src/components/friends/friendSession.js';

// One fake "network" with a single host and any number of guests.
function memoryTransport() {
  let hostLink = null;
  let n = 0;
  const pair = () => {
    const a = { msg: [], close: [] }, b = { msg: [], close: [] };
    let closed = false;
    const close = () => { if (closed) return; closed = true; a.close.forEach(f => f()); b.close.forEach(f => f()); };
    const end = (mine, theirs, id) => ({
      id, send: (m) => { if (!closed) queueMicrotask(() => theirs.msg.forEach(f => f(JSON.parse(JSON.stringify(m))))); },
      onMessage: (f) => mine.msg.push(f), onClose: (f) => mine.close.push(f), close,
    });
    const id = `c${n++}`;
    return [end(a, b, id), end(b, a, id)];
  };
  return {
    async host() { hostLink = { cbs: [] }; return { onConnect: (f) => hostLink.cbs.push(f), close() {} }; },
    async join() {
      if (!hostLink) throw new Error('no table');
      const [hostEnd, guestEnd] = pair();
      hostLink.cbs.forEach(f => f(hostEnd));
      return guestEnd;
    },
  };
}

const tick = (ms = 5) => new Promise(r => setTimeout(r, ms));
let passed = 0;
async function test(name, fn) {
  try { await fn(); passed++; console.log(`  ✓ ${name}`); }
  catch (e) { console.error(`  ✗ ${name}\n${e.stack}`); process.exit(1); }
}

async function setup({ turnMs } = {}) {
  const net = memoryTransport();
  const seen = { host: [], a: [], b: [] };
  const host = new HostSession({
    transport: net, me: { playerId: 'H', name: 'Host', avatar: 'fox' },
    settings: { bigBlind: 100, startingStack: 10_000 },
    onView: (v, m) => seen.host.push({ v, m }),
    ...(turnMs ? { turnMs } : {}),
  });
  const code = await host.start();
  host.hostDo({ t: 'sit', seat: 0 });
  const guest = (id, key) => new GuestSession({
    transport: net, code, me: { playerId: id, name: id, avatar: 'owl' },
    onView: (v, m) => seen[key].push({ v, m }), onError: (msg) => seen[key].push({ error: msg }), onClosed: (msg) => seen[key].push({ closed: msg }),
  });
  const a = guest('A', 'a'), b = guest('B', 'b');
  await a.start(); await b.start(); await tick();
  a.send({ t: 'sit', seat: 2 }); b.send({ t: 'sit', seat: 4 }); await tick();
  const last = (k) => seen[k].filter(x => x.v).at(-1);
  return { host, a, b, seen, last, code };
}

await test('guests see the table, take seats, and see each other', async () => {
  const { host, last } = await setup();
  assert.match(last('a').m.code, /^[A-Z2-9]{5}$/);
  assert.equal(last('a').v.mySeat, 2);
  assert.equal(last('b').v.mySeat, 4);
  assert.deepEqual(last('host').v.seats.map(s => s?.name ?? null), ['Host', null, 'A', null, 'B', null, null, null, null]);
  assert.equal(last('host').m.isHost, true);
  assert.equal(last('a').m.isHost, false);
  host.stop();
});

await test('a hand: each guest gets only their own cards; actions go through the host', async () => {
  const { host, a, b, seen, last } = await setup();
  host.deal(); await tick();
  const va = last('a').v, vb = last('b').v;
  assert.equal(va.hand.players[2].hole.length, 2);
  assert.equal(va.hand.players[4].hole, null);
  assert.equal(va.hand.players[0].hole, null);
  assert.equal(vb.hand.players[2].hole, null);
  // Nobody ever received another player's cards before showdown.
  for (const k of ['a', 'b']) for (const { v } of seen[k].filter(x => x.v)) {
    if (!v.hand || v.hand.result) continue;
    Object.entries(v.hand.players).forEach(([seat, p]) => { if (Number(seat) !== v.mySeat) assert.equal(p.hole, null); });
  }
  // First hand: button seat 0 (host), SB seat 2 (A), BB seat 4 (B). Host acts first.
  assert.equal(last('host').v.hand.toAct, 0);
  b.send({ t: 'act', action: { type: 'call' } }); await tick();
  assert.equal(seen.b.at(-1).error, 'It is not your turn.');
  host.hostDo({ t: 'act', action: { type: 'raise', amount: 300 } }); await tick();
  a.send({ t: 'act', action: { type: 'fold' } }); await tick();
  b.send({ t: 'act', action: { type: 'fold' } }); await tick();
  const r = last('a').v.hand.result;
  assert.deepEqual(r.winners.map(w => w.seat), [0]);
  assert.equal(last('host').m.nextHandMsLeft > 0, true, 'next hand is counting down');
  host.stop();
});

await test('nobody plays for a dropped player: they get the full clock, then sit out until they tap I\'m back', async () => {
  const TURN = 300;
  const { host, a, b, code, last, seen } = await setup({ turnMs: TURN });
  host.deal(); await tick();
  host.hostDo({ t: 'act', action: { type: 'call' } }); await tick();
  assert.equal(last('host').v.hand.toAct, 2);
  a.conn.close(); await tick();
  assert.equal(last('host').v.seats[2].away, true);
  assert.equal(last('host').v.seats[2].sittingOut, true);
  assert.equal(last('host').m.connected[2], false);
  // Not skipped early: the clock is the same as for anyone else.
  assert.ok(last('host').m.turnMsLeft > TURN - 100, 'full turn clock');
  await tick(TURN / 2);
  assert.equal(last('host').v.hand.players[2].folded, false, 'still their turn halfway through the clock');
  await tick(TURN / 2 + 150);
  let h = last('host').v.hand;
  assert.equal(h.players[2].folded, true, 'folded to the call when the clock ran out');
  assert.equal(h.toAct, 4);
  // Finish the hand; A isn't dealt the next one, even after reconnecting.
  b.send({ t: 'act', action: { type: 'fold' } }); await tick();
  const again = new GuestSession({
    transport: { join: () => host.transport.join(code) }, code, me: { playerId: 'A', name: 'A', avatar: 'owl' },
    onView: (v, m) => seen.a.push({ v, m }),
  });
  await again.start(); await tick();
  assert.equal(last('host').v.seats[2].away, false);
  assert.equal(last('host').v.seats[2].sittingOut, true, 'back online but still sitting out');
  host.dealNow(); await tick();
  assert.equal(last('host').v.hand.players[2], undefined, 'not dealt in');
  // They tap I'm back and are dealt in from the next hand.
  again.send({ t: 'back' }); await tick();
  assert.equal(last('host').v.seats[2].sittingOut, false);
  while (last('host').v.hand && !last('host').v.hand.result) {
    const turn = last('host').v.hand.toAct;
    if (turn === 0) host.hostDo({ t: 'act', action: { type: 'fold' } });
    else b.send({ t: 'act', action: { type: 'fold' } });
    await tick();
  }
  host.dealNow(); await tick();
  assert.ok(last('host').v.hand.players[2], 'dealt in again');
  host.stop();
});

await test('a connected player who runs out of time sits out too', async () => {
  const TURN = 200;
  const { host, last } = await setup({ turnMs: TURN });
  host.deal(); await tick();
  assert.equal(last('host').v.hand.toAct, 0);
  await tick(TURN + 150);
  assert.equal(last('host').v.seats[0].sittingOut, true);
  assert.equal(last('host').v.seats[2].sittingOut, false);
  host.stop();
});

await test('a player can sit out on purpose and come back', async () => {
  const { host, a, b, last } = await setup();
  a.send({ t: 'sitOut' }); await tick();
  assert.equal(last('a').v.seats[2].sittingOut, true);
  host.dealNow(); await tick();
  assert.deepEqual(Object.keys(last('host').v.hand.players).map(Number).sort(), [0, 4]);
  a.send({ t: 'back' }); await tick();
  assert.equal(last('a').v.seats[2].sittingOut, false);
  host.stop();
});

await test('a player who reconnects gets their seat back', async () => {
  const { host, a, code, last, seen } = await setup();
  a.conn.close(); await tick();
  const again = new GuestSession({
    transport: { join: () => host.transport.join(code) }, code, me: { playerId: 'A', name: 'A', avatar: 'owl' },
    onView: (v, m) => seen.a.push({ v, m }),
  });
  await again.start(); await tick();
  assert.equal(last('a').v.mySeat, 2);
  assert.equal(last('host').v.seats[2].away, false);
  host.stop();
});

await test('a guest who leaves hears nothing more from the table', async () => {
  const { host, a, seen } = await setup();
  a.stop(); await tick();
  const before = seen.a.length;
  host.deal(); await tick(250);
  assert.equal(seen.a.length, before);
  assert.equal(seen.host.filter(x => x.v).at(-1).v.seats[2], null, 'seat freed');
  host.stop();
});

await test('closing the table tells every guest', async () => {
  const { host, seen } = await setup();
  host.stop(); await tick(50);
  assert.equal(seen.a.at(-1).closed, 'The host closed the table.');
  assert.equal(seen.b.at(-1).closed, 'The host closed the table.');
});

console.log(`\nfriend-session: ${passed} passed`);
process.exit(0);
