/**
 * friend-bots.test.mjs — bots at a Play with friends table.
 *
 * Engine (src/engine/friendTable.js + botBrain/friendBots.js): the host adds and
 * removes bots, bots never deal a hand among themselves, busted bots take a new
 * stack, every bot move is legal and chips are conserved over many hands with
 * people and bots mixed. Session (src/components/friends/friendSession.js):
 * only the host can add bots, bots act on their own, guests see the bots' moves
 * and the same chip counts as the host.
 *
 * Run: node tests/unit/friend-bots.test.mjs
 */
import assert from 'node:assert/strict';
import {
  createFriendTable, sitDown, startHand, act, applyAction, viewFor, legalActions, totalChips,
  canStartHand, addBot, removeBot, standUp, TableError, dealRunout,
} from '../../src/engine/friendTable.js';
import {
  friendBotAction, friendBotSituation, friendHandFinished, nextBotIdentity, tablePositions, handHistory,
} from '../../src/engine/botBrain/friendBots.js';
import { createBrain, createReads, seededRng } from '../../src/engine/botBrain/index.js';
import { HostSession, GuestSession } from '../../src/components/friends/friendSession.js';

let passed = 0;
async function test(name, fn) {
  try { await fn(); passed++; console.log(`  ✓ ${name}`); }
  catch (e) { console.error(`  ✗ ${name}\n${e.stack}`); process.exit(1); }
}

const base = () => createFriendTable({ bigBlind: 100, startingStack: 10_000 });
const person = (id) => ({ playerId: id, name: id, avatar: 'fox' });
const withBot = (t, seat, rng) => addBot(t, seat, nextBotIdentity(t, rng));

await test('the host adds bots to empty seats; each gets its own name and look', () => {
  const rng = seededRng(3);
  let t = sitDown(base(), 0, person('H'));
  t = withBot(t, 1, rng); t = withBot(t, 2, rng); t = withBot(t, 5, rng);
  const bots = t.seats.filter(s => s && s.bot);
  assert.equal(bots.length, 3);
  assert.equal(new Set(bots.map(b => b.name)).size, 3);
  assert.equal(new Set(bots.map(b => b.avatar)).size, 3);
  bots.forEach(b => { assert.equal(b.chips, 10_000); assert.match(b.playerId, /^bot-/); });
  assert.equal(viewFor(t, 'H').seats[1].bot, true, 'views mark bot seats');
  assert.equal(viewFor(t, 'H').seats[0].bot, false);
  assert.throws(() => withBot(t, 1, rng), TableError, 'seat taken');
  assert.throws(() => addBot(t, 3, { playerId: 'p-x', name: 'x' }), TableError, 'bot ids only');
});

await test('bots alone never deal; one person and one bot can play', () => {
  const rng = seededRng(4);
  let t = withBot(withBot(base(), 0, rng), 1, rng);
  assert.equal(canStartHand(t), false, 'two bots, no person');
  t = sitDown(t, 4, person('H'));
  assert.equal(canStartHand(t), true);
  t = standUp(t, 'H');
  assert.equal(canStartHand(t), false, 'the person left');
  let u = withBot(sitDown(base(), 0, person('H')), 3, rng);
  assert.equal(canStartHand(u), true, 'heads-up with a bot');
});

await test('removing a bot mid-hand folds it and frees the seat after the hand', () => {
  const rng = seededRng(5);
  let t = sitDown(sitDown(base(), 0, person('H')), 2, person('A'));
  t = withBot(t, 4, rng);
  t = startHand(t, seededRng(1));
  t = removeBot(t, 4);
  assert.equal(t.hand.players[4].folded, true);
  assert.equal(t.seats[4].leaving, true);
  assert.throws(() => removeBot(t, 0), TableError, 'a person is not a bot');
  // Finish the hand by folding whoever is to act.
  while (t.hand && !t.hand.result) t = t.hand.runout ? dealRunout(t) : applyAction(t, t.hand.toAct, { type: 'fold' });
  t = startHand(t, seededRng(2));
  assert.equal(t.seats[4], null, 'seat freed at the next deal');
});

await test('a busted bot takes a new stack when the next hand is dealt', () => {
  const rng = seededRng(6);
  let t = withBot(sitDown(base(), 0, person('H')), 1, rng);
  t.seats[1].chips = 0;
  assert.equal(canStartHand(t), true);
  t = startHand(t, seededRng(1));
  assert.equal(t.seats[1].chips + t.hand.players[1].invested, 10_000);
});

await test('positions follow the button: BTN, SB, BB, then UTG … CO', () => {
  const rng = seededRng(7);
  let t = sitDown(base(), 0, person('H'));
  for (const s of [1, 2, 3, 4, 5, 6, 7, 8]) t = withBot(t, s, rng);
  t = startHand(t, seededRng(1));
  const pos = tablePositions(t);
  const d = t.hand.dealer;
  assert.equal(pos[d], 'BTN'); assert.equal(pos[t.hand.sb], 'SB'); assert.equal(pos[t.hand.bb], 'BB');
  assert.equal(Object.values(pos).filter(p => p === 'CO').length, 1);
  assert.equal(Object.keys(pos).length, 9);
  const hist = handHistory(t);
  assert.deepEqual(hist.slice(0, 2).map(e => [e.action, e.total]), [['post', 50], ['post', 100]]);
});

await test('a bot sees its own cards, the pot and who it plays against', () => {
  const rng = seededRng(8);
  let t = withBot(sitDown(sitDown(base(), 0, person('H')), 1, person('A')), 2, rng);
  t = startHand(t, seededRng(9));
  // Play until it's the bot's turn.
  while (t.hand.toAct !== 2) t = act(t, t.seats[t.hand.toAct].playerId, { type: 'call' });
  const sit = friendBotSituation(t, 2);
  assert.equal(sit.hole.length, 2);
  assert.equal(sit.opponents.length, 2);
  assert.equal(sit.pot, 300);
  assert.equal(sit.numPlayers, 3);
  const a = friendBotAction(t, 2, createBrain(undefined, rng), createReads(), rng);
  assert.ok(['fold', 'check', 'call', 'raise'].includes(a.type));
  assert.equal(friendBotAction(t, 0, createBrain(undefined, rng), createReads(), rng), null, 'not its turn');
});

await test('2,000 hands of people and bots: every bot move is legal, chips are conserved', () => {
  const rng = seededRng(11);
  const reads = createReads();
  let brains = {};
  let hands = 0, botMoves = 0, botRaises = 0, botFolds = 0;
  for (let round = 0; round < 40; round++) {
    const seatsN = 2 + Math.floor(rng() * 8);
    let t = base();
    const humans = 1 + Math.floor(rng() * Math.min(3, seatsN - 1));
    for (let s = 0; s < seatsN; s++) {
      if (s < humans) t = sitDown(t, s, person(`P${s}`));
      else { const who = nextBotIdentity(t, rng); t = addBot(t, s, who); brains[who.playerId] = createBrain(undefined, rng); }
    }
    for (let k = 0; k < 50; k++) {
      // People rebuy when busted so the table keeps going.
      t.seats.forEach(s => { if (s && !s.bot && s.chips === 0) s.chips = 10_000; });
      if (!canStartHand(t)) break;
      const before = t.seats.reduce((x, s) => x + (s && (s.chips > 0 || !s.bot) ? s.chips : (s ? 10_000 : 0)), 0);
      t = startHand(t, rng);
      assert.equal(totalChips(t), before, 'chips at the deal');
      let guard = 0;
      while (!t.hand.result) {
        assert.ok(guard++ < 400, 'hand ends');
        if (t.hand.runout) { t = dealRunout(t); assert.equal(totalChips(t), before, 'chips conserved in the run-out'); continue; }
        const seat = t.hand.toAct;
        const s = t.seats[seat];
        if (s.bot) {
          const a = friendBotAction(t, seat, brains[s.playerId], reads, rng, { iterations: 40 });
          assert.ok(a, 'bot has a move on its turn');
          const legal = legalActions(t, seat);
          if (a.type === 'check') assert.ok(legal.canCheck);
          if (a.type === 'raise') { assert.ok(legal.canRaise); assert.ok(a.amount >= legal.minTarget && a.amount <= legal.maxTarget); botRaises++; }
          if (a.type === 'fold') botFolds++;
          t = applyAction(t, seat, a); // throws if illegal
          botMoves++;
        } else {
          const legal = legalActions(t, seat);
          const r = rng();
          const action = r < 0.15 && !legal.canCheck ? { type: 'fold' }
            : r < 0.3 && legal.canRaise ? { type: 'raise', amount: legal.minTarget + Math.floor(rng() * (legal.maxTarget - legal.minTarget)) }
              : { type: 'call' };
          t = applyAction(t, seat, action);
        }
        assert.equal(totalChips(t), before, 'chips conserved mid-hand');
      }
      assert.equal(totalChips(t), before, 'chips conserved after the hand');
      brains = friendHandFinished(t, brains, reads);
      hands++;
    }
  }
  assert.ok(hands > 1000, `played ${hands} hands`);
  assert.ok(botRaises > 50 && botFolds > 50, `bots mix it up (raises ${botRaises}, folds ${botFolds}, moves ${botMoves})`);
  assert.ok(Object.keys(reads.players).some(id => id.startsWith('P')), 'bots keep reads on people');
});

// ── Session ─────────────────────────────────────────────────────────────────

function memoryTransport() {
  let hostLink = null, n = 0;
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
    async join() { const [h, g] = pair(); hostLink.cbs.forEach(f => f(h)); return g; },
  };
}
const tick = (ms = 5) => new Promise(r => setTimeout(r, ms));

await test('session: the host adds bots, guests can\'t; bots play and every screen shows the same chips', async () => {
  const net = memoryTransport();
  const seen = { host: [], a: [] };
  const host = new HostSession({
    transport: net, me: { playerId: 'H', name: 'Host', avatar: 'fox' },
    settings: { bigBlind: 100, startingStack: 10_000 }, botDelay: 1, runoutDelay: 1, rng: seededRng(21),
    onView: (v, m) => seen.host.push({ v, m }), onError: (msg) => seen.host.push({ error: msg }),
  });
  const code = await host.start();
  host.hostDo({ t: 'sit', seat: 0 });
  const a = new GuestSession({ transport: net, code, me: { playerId: 'A', name: 'A', avatar: 'owl' },
    onView: (v, m) => seen.a.push({ v, m }), onError: (msg) => seen.a.push({ error: msg }) });
  await a.start(); await tick();
  a.send({ t: 'sit', seat: 3 }); await tick();
  host.hostDo({ t: 'addBot', seat: 1 });
  host.hostDo({ t: 'addBot', seat: 5 });
  a.send({ t: 'addBot', seat: 7 }); await tick();
  const last = (k) => seen[k].filter(x => x.v).at(-1);
  assert.equal(last('host').v.seats[7], null, 'a guest cannot add a bot');
  assert.equal(last('a').v.seats[1].bot, true, 'guests see the bot');
  assert.equal(last('a').m.connected[1], true, 'bots are never shown away');

  // A guest pretending to be a bot gets a different id.
  const fake = new GuestSession({ transport: net, code, me: { playerId: host.state.seats[1].playerId, name: 'X', avatar: 'owl' }, onView: () => {} });
  await fake.start(); await tick();
  fake.send({ t: 'act', action: { type: 'fold' } }); await tick();
  assert.ok([...host.conns.values()].every(e => !e.playerId || !e.playerId.startsWith('bot-')), 'no guest holds a bot id');

  // Play some hands: people always call/check, bots decide for themselves.
  host.deal(); await tick();
  let handsDone = 0, lastNum = 0, guard = 0, liveNum = 0, atDeal = 0;
  while (handsDone < 6 && guard++ < 4000) {
    const s = host.state;
    const h = s.hand;
    if (h && !h.result && h.num !== liveNum) { liveNum = h.num; atDeal = totalChips(s); }
    if (h && !h.result && h.toAct >= 0 && !s.seats[h.toAct].bot) {
      const pid = s.seats[h.toAct].playerId;
      if (pid === 'H') host.hostDo({ t: 'act', action: { type: 'call' } });
      else a.send({ t: 'act', action: { type: 'call' } });
    }
    if (h?.result && h.num !== lastNum) {
      lastNum = h.num; handsDone++;
      await tick(10);
      assert.equal(totalChips(host.state), atDeal, 'chips conserved through the hand');
      // Same chip counts on the host's and the guest's screen.
      assert.deepEqual(last('a').v.seats.map(x => x?.chips ?? null), last('host').v.seats.map(x => x?.chips ?? null));
      if (host.state.seats[0].chips === 0) host.hostDo({ t: 'rebuy' });
      if (host.state.seats[3].chips === 0) { a.send({ t: 'rebuy' }); await tick(); }
      host.dealNow();
    }
    await tick(3);
  }
  assert.equal(handsDone, 6, 'six hands finished with bots acting on their own');
  assert.ok(host.state.seats.filter(x => x?.bot).every(x => host.brains[x.playerId]), 'each bot has a brain');
  assert.ok(Object.keys(host.reads.players).includes('A'), 'bots read the guest');

  host.hostDo({ t: 'removeBot', seat: 5 });
  await tick();
  const after = last('host').v;
  assert.ok(after.seats[5] === null || after.seats[5].leaving, 'bot removed (or leaving after this hand)');
  host.stop();
});

console.log(`\nfriend-bots: ${passed} passed`);
