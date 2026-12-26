/**
 * friend-server.test.mjs — the server that runs a friends table
 * (src/engine/friendServer.js): a table opened, joined and played through
 * requests alone, with the clocks run by ticks. Checks that each player is only
 * ever sent their own hole cards, that the record survives a JSON round trip
 * between every request (as it does in the database), that only the host can
 * use host buttons, that clocks (bots, turn timeouts, run-outs, next deal) only
 * run when due, and that the Edge Function's bundle is current.
 *
 * Run: node tests/unit/friend-server.test.mjs
 */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { handleRequest, playerTopic, NO_TABLE_MSG, CLOSED_MSG } from '../../src/engine/friendServer.js';
import { REMOVED_MSG } from '../../src/engine/friendTable.js';

let passed = 0;
async function test(name, fn) {
  try { await fn(); passed++; console.log(`  ✓ ${name}`); }
  catch (e) { console.error(`  ✗ ${name}\n${e.stack}`); process.exit(1); }
}

// A tiny "database": one stored record, written as JSON like the real one.
// Seeded, so a run deals the same cards every time (a random deal could, now and
// then, bust two of three players and leave no next hand to deal).
function seeded(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
function server(start = 1_000_000, seed = 7) {
  let stored = null;
  const rng = seeded(seed);
  let now = start;
  const fixedTiming = { botDelay: () => 1000 };
  const call = (req) => {
    const rec = stored ? JSON.parse(stored) : null;
    const res = handleRequest(rec, { code: 'ABCDE', ...req }, { now, rng, timing: fixedTiming });
    if (res.closed) stored = null;
    else if (res.changed) stored = JSON.stringify(res.record);
    return res;
  };
  return {
    call, record: () => (stored ? JSON.parse(stored) : null),
    later: (ms) => { now += ms; }, get now() { return now; },
  };
}
const me = (id) => ({ playerId: id, name: id, avatar: 'owl' });

async function table() {
  const s = server();
  const open = s.call({ op: 'open', ...me('H'), settings: { startingStack: 10_000 } });
  assert.equal(open.reply.t, 'state');
  assert.equal(open.reply.meta.isHost, true);
  assert.equal(open.reply.view.mySeat, 0);
  s.call({ op: 'hello', ...me('A') });
  s.call({ op: 'do', ...me('A'), m: { t: 'sit', seat: 1 } });
  s.call({ op: 'hello', ...me('B') });
  s.call({ op: 'do', ...me('B'), m: { t: 'sit', seat: 2 } });
  return s;
}

await test('a table opens with the host in seat 0; friends join and sit', async () => {
  const s = await table();
  const st = s.record().state;
  assert.deepEqual(st.seats.slice(0, 3).map(x => x?.name), ['H', 'A', 'B']);
  assert.equal(s.record().hostId, 'H');
});

await test('every view only holds its own hole cards; pushes go to the others', async () => {
  const s = await table();
  const res = s.call({ op: 'do', ...me('H'), m: { t: 'deal' } });
  assert.ok(s.record().state.hand, 'a hand is dealt');
  const toOthers = res.pushes.filter(p => p.msg.t === 'state').map(p => p.to).sort();
  assert.deepEqual(toOthers, ['A', 'B']);
  for (const [id, view] of [['H', res.reply.view], ...res.pushes.map(p => [p.to, p.msg.view])]) {
    const mine = view.mySeat;
    Object.entries(view.hand.players).forEach(([seat, pl]) => {
      if (Number(seat) === mine) assert.equal(pl.hole?.length, 2, `${id} sees own cards`);
      else assert.ok(!pl.hole || pl.hole.every(c => c == null), `${id} can't see seat ${seat}`);
    });
    assert.ok(!('deck' in view.hand), 'no deck in a view');
    assert.ok(!JSON.stringify(view).includes('"playerId"'), 'no player ids in a view');
  }
});

await test('only the host can use host buttons', async () => {
  const s = await table();
  const res = s.call({ op: 'do', ...me('A'), m: { t: 'adjustChips', seat: 2, delta: 5000 } });
  assert.equal(res.reply.t, 'error');
  assert.equal(res.changed, false);
  const kick = s.call({ op: 'do', ...me('A'), m: { t: 'deal' } });
  assert.equal(kick.reply.t, 'error');
});

await test('a host button for a player who has since left does nothing to whoever sits there now', async () => {
  const s = await table();
  const oldSid = s.record().state.seats[1].sid;
  s.call({ op: 'do', ...me('A'), m: { t: 'leave' } });
  s.call({ op: 'hello', ...me('C') });
  s.call({ op: 'do', ...me('C'), m: { t: 'sit', seat: 1 } });
  const chips = s.record().state.seats[1].chips;
  const res = s.call({ op: 'do', ...me('H'), m: { t: 'adjustChips', seat: 1, sid: oldSid, delta: 5000 } });
  assert.equal(res.reply.t, 'error');
  assert.equal(s.record().state.seats[1].chips, chips);
  const ok = s.call({ op: 'do', ...me('H'), m: { t: 'adjustChips', seat: 1, sid: s.record().state.seats[1].sid, delta: 5000 } });
  assert.equal(ok.reply.t, 'state');
  assert.equal(s.record().state.seats[1].chips, chips + 5000);
});

await test('facing a big blind all-in for less, Call asks only for the rest of their all-in', async () => {
  const s = server();
  s.call({ op: 'open', ...me('H'), settings: { startingStack: 100_000 } });
  s.call({ op: 'hello', ...me('A') });
  s.call({ op: 'do', ...me('A'), m: { t: 'sit', seat: 1 } });
  // Heads-up the dealer posts the small blind; the next hand makes A the big blind.
  let h;
  for (let i = 0; i < 3; i++) {
    s.call({ op: 'do', ...me('H'), m: { t: 'setChips', seat: 1, chips: 600 } });
    s.call({ op: 'do', ...me('H'), m: { t: 'deal' } });
    h = s.record().state.hand;
    if (h.players[h.bb].playerId === 'A' && !h.result) break;
    s.call({ op: 'do', ...me(h.toAct === 0 ? 'H' : 'A'), m: { t: 'act', action: { type: 'fold' } } });
    s.later(6_000); s.call({ op: 'tick', ...me('H') });
  }
  h = s.record().state.hand;
  assert.equal(h.players[h.bb].playerId, 'A');
  assert.equal(h.players[1].streetBet, 600);
  const sb = h.players[0].streetBet;
  const legal = s.call({ op: 'hello', ...me('H') }).reply.view.legal;
  assert.equal(legal.toCall, 600 - sb, 'only the rest of the all-in');
  const before = s.record().state.seats[0].chips;
  s.call({ op: 'do', ...me('H'), m: { t: 'act', action: { type: 'call' } } });
  const after = s.record().state;
  assert.equal(before - after.seats[0].chips, 600 - sb, 'the call puts in only that');
});

await test('a move from the player to act changes the table; out of turn it is refused', async () => {
  const s = await table();
  s.call({ op: 'do', ...me('H'), m: { t: 'deal' } });
  const h = s.record().state.hand;
  const ids = ['H', 'A', 'B'];
  const toAct = ids[h.toAct];
  const other = ids.find((x, i) => i !== h.toAct);
  assert.equal(s.call({ op: 'do', ...me(other), m: { t: 'act', action: { type: 'fold' } } }).reply.t, 'error');
  const ok = s.call({ op: 'do', ...me(toAct), m: { t: 'act', action: { type: 'call' } } });
  assert.equal(ok.reply.t, 'state');
  assert.notEqual(s.record().state.hand.toAct, h.toAct);
});

await test('the turn clock only runs out when a tick comes after its deadline', async () => {
  const s = await table();
  s.call({ op: 'do', ...me('H'), m: { t: 'deal' } });
  const before = s.record().state.hand.toAct;
  assert.equal(s.call({ op: 'tick', ...me('A') }).changed, false, 'nothing due yet');
  const r = s.call({ op: 'tick', ...me('A') });
  assert.ok(r.reply.meta.turnMsLeft > 29_000 && r.reply.meta.dueMs > 29_000);
  s.later(30_001);
  const t = s.call({ op: 'tick', ...me('A') });
  assert.equal(t.changed, true);
  const st = s.record().state;
  assert.notEqual(st.hand.toAct, before);
  assert.equal(st.seats[before].sittingOut, true, 'ran out of time: sat out');
});

await test('a bot acts after its pause, one move per due tick', async () => {
  const s = server();
  s.call({ op: 'open', ...me('H'), settings: { startingStack: 10_000 } });
  s.call({ op: 'do', ...me('H'), m: { t: 'addBot', seat: 1 } });
  s.call({ op: 'do', ...me('H'), m: { t: 'addBot', seat: 2 } });
  s.call({ op: 'do', ...me('H'), m: { t: 'deal' } });
  let guard = 0;
  // Act for the host when it's their turn, tick for the bots otherwise, until the hand ends.
  while (!s.record().state.hand.result && guard++ < 200) {
    const st = s.record().state;
    if (st.hand.toAct === 0) s.call({ op: 'do', ...me('H'), m: { t: 'act', action: { type: 'call' } } });
    else {
      const due = s.call({ op: 'tick', ...me('H') }).reply.meta.dueMs;
      s.later(Math.max(1, due));
      s.call({ op: 'tick', ...me('H') });
    }
  }
  assert.ok(s.record().state.hand.result, 'hand finished');
  // The next hand deals by itself once its countdown is up.
  const num = s.record().state.hand.num;
  s.later(5_001);
  s.call({ op: 'tick', ...me('H') });
  assert.equal(s.record().state.hand.num, num + 1);
});

await test('pause stops the next deal; deal starts it again', async () => {
  const s = await table();
  s.call({ op: 'do', ...me('H'), m: { t: 'deal' } });
  s.call({ op: 'do', ...me('H'), m: { t: 'pause' } });
  assert.equal(s.record().running, false);
  s.call({ op: 'do', ...me('H'), m: { t: 'deal' } });
  assert.equal(s.record().running, true);
});

await test('chat goes to everyone; mute and slow-down work', async () => {
  const s = await table();
  const r = s.call({ op: 'do', ...me('A'), m: { t: 'chat', text: 'hi all' } });
  assert.equal(r.reply.chat[0].text, 'hi all');
  assert.deepEqual(r.pushes.filter(p => p.msg.t === 'chat').map(p => p.to).sort(), ['B', 'H']);
  s.call({ op: 'do', ...me('H'), m: { t: 'mute', seat: 1, on: true } });
  const muted = s.call({ op: 'do', ...me('A'), m: { t: 'chat', text: 'still here' } });
  assert.equal(muted.reply.t, 'error');
  for (let i = 0; i < 5; i++) s.call({ op: 'do', ...me('B'), m: { t: 'chat', text: `x${i}` } });
  assert.equal(s.call({ op: 'do', ...me('B'), m: { t: 'chat', text: 'too many' } }).reply.t, 'error');
  const back = s.call({ op: 'hello', ...me('A') });
  assert.ok(back.reply.chatLog.length >= 6, 'a joining player gets the chat so far');
});

await test('a removed player is told and can\'t come back', async () => {
  const s = await table();
  const r = s.call({ op: 'do', ...me('H'), m: { t: 'kick', seat: 1 } });
  assert.ok(r.pushes.some(p => p.to === 'A' && p.msg.t === 'closed' && p.msg.msg === REMOVED_MSG));
  assert.equal(s.call({ op: 'hello', ...me('A') }).reply.t, 'closed');
});

await test('a refresh is just hello again: same seat, same cards, the hand carries on', async () => {
  const s = await table();
  s.call({ op: 'do', ...me('H'), m: { t: 'deal' } });
  const first = s.call({ op: 'hello', ...me('H') }).reply.view;
  const again = s.call({ op: 'hello', ...me('H') }).reply.view;
  assert.deepEqual(again.hand.players[0].hole, first.hand.players[0].hole);
  assert.equal(again.mySeat, 0);
  assert.equal(s.call({ op: 'hello', ...me('H') }).reply.meta.isHost, true);
});

await test('away: only someone the server hasn\'t heard from for a while is sat out', async () => {
  const s = await table();
  s.call({ op: 'away', ...me('A'), m: { seats: [2] } });
  assert.equal(s.record().state.seats[2].sittingOut, false, 'B was just here');
  // 31s: past AWAY_MS (20s) from the end of the 10s step B's last request was
  // saved in (sweep 4 D3: requests inside the same step aren't saved).
  s.later(31_000);
  s.call({ op: 'away', ...me('A'), m: { seats: [2, 0] } });
  assert.equal(s.record().state.seats[2].sittingOut, true);
  assert.equal(s.record().state.seats[2].away, true);
  s.call({ op: 'hello', ...me('B') });
  assert.equal(s.record().state.seats[2].away, false, 'back online');
});

await test('the host closes the table; everyone is told; the code is gone', async () => {
  const s = await table();
  assert.equal(s.call({ op: 'close', ...me('A') }).reply.t, 'error', 'only the host closes');
  const r = s.call({ op: 'close', ...me('H') });
  assert.deepEqual(r.pushes.map(p => [p.to, p.msg.msg]).sort(), [['A', CLOSED_MSG], ['B', CLOSED_MSG]]);
  const gone = s.call({ op: 'hello', ...me('A') });
  assert.equal(gone.reply.t, 'closed');
  assert.equal(gone.reply.msg, NO_TABLE_MSG);
});

await test('nobody can claim a bot\'s id', async () => {
  const s = await table();
  s.call({ op: 'do', ...me('H'), m: { t: 'addBot', seat: 3 } });
  const botId = s.record().state.seats[3].playerId;
  const r = s.call({ op: 'do', playerId: botId, name: 'x', m: { t: 'leave' } });
  assert.equal(s.record().state.seats[3]?.bot, true, 'bot still seated');
  assert.ok(r.reply.t === 'error' || r.reply.view.mySeat === -1);
});

await test('player channels differ per player and per table, and hide the id', async () => {
  const a = await playerTopic('ABCDE', 'p-1'), b = await playerTopic('ABCDE', 'p-2'), c = await playerTopic('FGHJK', 'p-1');
  assert.notEqual(a, b); assert.notEqual(a, c);
  assert.ok(!a.includes('p-1'));
  assert.match(a, /^ptp-ABCDE-[0-9a-f]{32}$/);
});

await test('the Edge Function bundle matches src/engine', async () => {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
  const r = spawnSync(process.execPath, [path.join(root, 'scripts/build-friend-server.mjs'), '--check'], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr || r.stdout);
});

console.log(`\n${passed} friend-server tests passed`);
process.exit(0);
