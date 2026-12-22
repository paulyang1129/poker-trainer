/**
 * friend-rules.test.mjs — finer Play with friends rules found in review
 * (src/engine/friendTable.js, src/components/friends/friendSession.js).
 *
 * A short all-in doesn't re-open the betting, hidden cards never reach whoever
 * takes a freed seat, a short big blind doesn't make calling cheaper, nobody
 * gets a pointless turn, someone else leaving doesn't restart your clock, bad
 * seat numbers are refused, Leave then I'm back keeps your seat, a queued fold
 * checks when checking is free, and Close table asks first mid-game.
 *
 * Run: node tests/unit/friend-rules.test.mjs
 */
import assert from 'node:assert/strict';
import {
  createFriendTable, sitDown, standUp, startHand, act, viewFor, legalActions, totalChips,
  setAway, comeBack, finishRunout, seatOf, TableError,
} from '../../src/engine/friendTable.js';
import { HostSession, preActionMove, closeNeedsConfirm, TURN_MS } from '../../src/components/friends/friendSession.js';

let passed = 0;
async function test(name, fn) {
  try { await fn(); passed++; console.log(`  ✓ ${name}`); }
  catch (e) { console.error(`  ✗ ${name}\n${e.stack}`); process.exit(1); }
}

const rng0 = () => 0.42;
// Seats p0..pN with the given stacks (null leaves a seat empty). Blinds 500/1,000.
// With every seat filled the first button is seat 0, then SB 1 and BB 2.
function table(stacks) {
  let t = createFriendTable({ bigBlind: 1000, startingStack: 100_000, maxSeats: stacks.length });
  stacks.forEach((c, i) => {
    if (c == null) return;
    t = sitDown(t, i, { playerId: `p${i}`, name: `P${i}` });
    t.seats[i].chips = c;
  });
  return t;
}
const chipsIn = (t) => totalChips(t);

// ── 1. Short all-ins don't re-open the betting ──────────────────────────────

await test('a short all-in raise: players who already acted may only call or fold', async () => {
  let t = table([100_000, 2_500, 100_000]);
  t = startHand(t, rng0);                       // button 0, SB 1, BB 2, UTG 0
  t = act(t, 'p0', { type: 'call' }); t = act(t, 'p1', { type: 'call' }); t = act(t, 'p2', { type: 'check' });
  assert.equal(t.hand.street, 'flop');
  t = act(t, 'p1', { type: 'check' });
  t = act(t, 'p2', { type: 'raise', amount: 1_000 });  // bet 1,000
  t = act(t, 'p0', { type: 'call' });
  t = act(t, 'p1', { type: 'raise', amount: 1_500 });  // all-in 1,500: only +500, not a full raise
  assert.equal(t.hand.toAct, 2);
  const legal = legalActions(t, 2);
  assert.equal(legal.canRaise, false, 'the bettor faced only a short all-in');
  assert.equal(legal.toCall, 500);
  assert.throws(() => act(t, 'p2', { type: 'raise', amount: 2_500 }), TableError);
  t = act(t, 'p2', { type: 'call' });
  assert.equal(legalActions(t, 0).canRaise, false, 'the caller too');
  t = act(t, 'p0', { type: 'call' });
  assert.equal(t.hand.street, 'turn');
  assert.equal(legalActions(t, t.hand.toAct).canRaise, true, 'a new street starts fresh');
});

await test('a short all-in: players who had not acted keep every option; a full raise re-opens for all', async () => {
  // Four-handed: button 0, SB 1, BB 2, UTG 3. Postflop order 1, 2, 3, 0.
  const flop = () => {
    let t = table([100_000, 100_000, 2_500, 100_000]);
    t = startHand(t, rng0);
    t = act(t, 'p3', { type: 'call' }); t = act(t, 'p0', { type: 'call' });
    t = act(t, 'p1', { type: 'call' }); t = act(t, 'p2', { type: 'check' });
    assert.equal(t.hand.street, 'flop');
    t = act(t, 'p1', { type: 'raise', amount: 1_000 });  // bet
    t = act(t, 'p2', { type: 'raise', amount: 1_500 });  // short all-in
    return t;
  };
  let t = flop();
  assert.equal(legalActions(t, 3).canRaise, true, 'seat 3 has not acted yet');
  assert.equal(legalActions(t, 3).minTarget, 2_500, 'a raise is still a full raise over 1,500');
  t = act(t, 'p3', { type: 'call' });
  assert.equal(legalActions(t, 0).canRaise, true, 'nor has the button');
  t = act(t, 'p0', { type: 'call' });
  assert.equal(legalActions(t, 1).canRaise, false, 'the bettor: call or fold');
  t = act(t, 'p1', { type: 'call' });
  assert.equal(t.hand.street, 'turn');

  // Same spot, but seat 3 makes a full raise: everyone may raise again.
  t = flop();
  t = act(t, 'p3', { type: 'raise', amount: 2_500 });
  assert.equal(legalActions(t, 0).canRaise, true);
  t = act(t, 'p0', { type: 'call' });
  assert.equal(legalActions(t, 1).canRaise, true, 'a full raise re-opens for the bettor');
  t = act(t, 'p1', { type: 'raise', amount: 6_000 });
  assert.equal(t.hand.tableBet, 6_000);
});

await test('several short all-ins that add up to a full raise re-open the betting', async () => {
  // Five-handed: button 0, SB 1, BB 2, UTG 3, then 4. Postflop order 1, 2, 3, 4, 0.
  let t = table([100_000, 100_000, 2_500, 3_100, 100_000]);
  t = startHand(t, rng0);
  ['p3', 'p4', 'p0', 'p1'].forEach(id => { t = act(t, id, { type: 'call' }); });
  t = act(t, 'p2', { type: 'check' });
  assert.equal(t.hand.street, 'flop');
  t = act(t, 'p1', { type: 'raise', amount: 1_000 });  // bet 1,000
  t = act(t, 'p2', { type: 'raise', amount: 1_500 });  // +500 all-in
  t = act(t, 'p3', { type: 'raise', amount: 2_100 });  // +600 all-in: 1,100 over the bet in all
  t = act(t, 'p4', { type: 'call' });
  t = act(t, 'p0', { type: 'call' });
  assert.equal(legalActions(t, 1).canRaise, true, '1,100 more since the bet is at least a full raise of 1,000');
});

await test('preflop: limpers facing a short all-in can only call; the blinds keep their options', async () => {
  // Four-handed: button 0 (short), SB 1, BB 2, UTG 3.
  let t = table([1_400, 100_000, 100_000, 100_000]);
  t = startHand(t, rng0);
  t = act(t, 'p3', { type: 'call' });                  // limp 1,000
  t = act(t, 'p0', { type: 'raise', amount: 1_400 });  // all-in 1,400: short
  assert.equal(legalActions(t, 1).canRaise, true, 'small blind has not acted');
  t = act(t, 'p1', { type: 'call' });
  assert.equal(legalActions(t, 2).canRaise, true, 'big blind option');
  t = act(t, 'p2', { type: 'call' });
  assert.equal(legalActions(t, 3).canRaise, false, 'the limper only faced a short all-in');
  const before = chipsIn(t);
  t = act(t, 'p3', { type: 'call' });
  assert.equal(t.hand.street, 'flop');
  assert.equal(chipsIn(t), before);
});

// ── 2. Hidden cards stay with the player who was dealt them ─────────────────

await test('whoever takes a freed seat during the result never sees the last player\'s cards', async () => {
  let t = table([100_000, 100_000, 100_000]);
  t = startHand(t, rng0);
  t = act(t, 'p0', { type: 'fold' });
  t = act(t, 'p1', { type: 'fold' });   // big blind wins, nothing shown
  assert.ok(t.hand.result);
  assert.equal(viewFor(t, 'p0').hand.players[0].hole.length, 2, 'the player sees their own cards');
  assert.equal(viewFor(t, 'p0').hand.dealtIn, true);
  t = standUp(t, 'p0');                 // leaves during the result: the seat frees now
  t = sitDown(t, 0, { playerId: 'snoop', name: 'Snoop' });
  const v = viewFor(t, 'snoop');
  assert.equal(v.mySeat, 0);
  assert.equal(v.hand.players[0].hole, null, 'no cards for the newcomer');
  assert.equal(v.hand.dealtIn, false, 'the hand at that seat isn\'t theirs (no stats, no hero cards)');
  assert.equal('playerId' in v.hand.players[0], false, 'no player ids in views');
  assert.equal(viewFor(t, 'p2').hand.dealtIn, true);
});

// ── 3. A short big blind ────────────────────────────────────────────────────

await test('a big blind all-in for less still makes the price a full big blind', async () => {
  let t = table([100_000, 100_000, 300]);   // BB (seat 2) can post only 300
  t = startHand(t, rng0);
  assert.equal(t.hand.players[2].streetBet, 300);
  assert.equal(t.hand.tableBet, 1_000);
  const legal = legalActions(t, 0);
  assert.equal(legal.toCall, 1_000);
  assert.equal(legal.minTarget, 2_000, 'min raise is still one big blind over');
  const total = chipsIn(t);
  t = act(t, 'p0', { type: 'call' });
  assert.equal(t.hand.players[0].streetBet, 1_000);
  t = act(t, 'p1', { type: 'call' });
  assert.equal(t.hand.street, 'flop', 'the all-in big blind gets no option');
  while (!t.hand.result) {
    t = t.hand.runout ? finishRunout(t) : act(t, t.seats[t.hand.toAct].playerId, { type: 'check' });
  }
  assert.equal(chipsIn(t), total, 'chips add up');
});

// ── 4. No turn when nobody can respond ──────────────────────────────────────

await test('heads-up, the small blind all-in for less: the big blind gets no pointless turn', async () => {
  let t = table([200, 100_000]);            // seat 0: button and small blind, 200 chips
  t = startHand(t, rng0);
  assert.equal(t.hand.toAct, -1);
  assert.equal(t.hand.runout, true, 'straight to the run-out');
  t = finishRunout(t);
  assert.ok(t.hand.result);
  assert.equal(totalChips(t), 100_200);
});

await test('the last player with chips has matched the bet: no turn, the board runs out', async () => {
  // Button 0 (1,000 chips) is UTG: calls all-in. SB 1 calls. BB 2 would have the
  // option, but when SB 1 leaves there's nobody left to bet against.
  let t = table([1_000, 100_000, 100_000]);
  t = startHand(t, rng0);
  t = act(t, 'p0', { type: 'call' });
  t = act(t, 'p1', { type: 'call' });
  assert.equal(t.hand.toAct, 2, 'the big blind option while someone can still answer a raise');
  t = standUp(t, 'p1');                      // folds out of turn
  assert.equal(t.hand.toAct, -1);
  assert.equal(t.hand.runout, true);

  // Same through the turn order: SB leaves on their own turn.
  t = startHand(table([1_000, 100_000, 100_000]), rng0);
  t = act(t, 'p0', { type: 'call' });
  t = act(t, 'p1', { type: 'fold' });
  assert.equal(t.hand.runout, true);
  assert.equal(legalActions(t, -1), null);
});

// ── 5. Queued moves ─────────────────────────────────────────────────────────

await test('a queued fold checks when checking is free; a fold you tap yourself still folds', async () => {
  const free = { toCall: 0, canCheck: true, canRaise: true };
  const bet = { toCall: 1_000, canCheck: false, canRaise: true };
  assert.deepEqual(preActionMove({ id: 'fold', callCost: 0 }, free), { type: 'check' });
  assert.deepEqual(preActionMove({ id: 'fold', callCost: 0 }, bet), { type: 'fold' });
  assert.deepEqual(preActionMove({ id: 'checkCall', callCost: 0 }, free), { type: 'call' });
  assert.equal(preActionMove({ id: 'checkCall', callCost: 0 }, bet), null, 'a queued check is dropped when someone bets');
  assert.deepEqual(preActionMove({ id: 'checkCall', callCost: 1_000 }, bet), { type: 'call' });
  assert.equal(preActionMove({ id: 'checkCall', callCost: 500 }, bet), null, 'dropped when the call got bigger');
  assert.deepEqual(preActionMove({ id: 'raise' }, bet), { openRaise: true });
  assert.equal(preActionMove({ id: 'raise' }, { ...bet, canRaise: false }), null);
  // The engine itself still takes a fold with nothing to call.
  let t = startHand(table([100_000, 100_000, 100_000]), rng0);
  ['p0', 'p1'].forEach(id => { t = act(t, id, { type: 'call' }); });
  t = act(t, 'p2', { type: 'check' });
  assert.equal(legalActions(t, 1).canCheck, true);
  t = act(t, 'p1', { type: 'fold' });
  assert.equal(t.hand.players[1].folded, true);
});

// ── 6. The turn clock ───────────────────────────────────────────────────────

await test('someone else leaving keeps the player to act on the same clock', async () => {
  let now = 0;
  const hs = new HostSession({
    transport: {}, me: { playerId: 'p0', name: 'H' }, settings: { bigBlind: 1_000, startingStack: 100_000 },
    onView() {}, now: () => now, rng: rng0,
  });
  let s = hs.state;
  for (const i of [0, 1, 2, 3]) s = sitDown(s, i, { playerId: `p${i}`, name: `P${i}` });
  try {
    hs.update(startHand(s, rng0));             // four-handed: UTG is seat 3
    assert.equal(hs.state.hand.toAct, 3);
    assert.equal(hs.meta().turnMsLeft, TURN_MS);
    now = 25_000;
    hs.perform('p1', { t: 'leave' });          // folds out of turn
    assert.equal(hs.state.hand.toAct, 3);
    assert.equal(hs.meta().turnMsLeft, TURN_MS - 25_000, 'clock not restarted');
    hs.perform('p3', { t: 'act', action: { type: 'call' } });
    assert.equal(hs.state.hand.toAct, 0);
    assert.equal(hs.meta().turnMsLeft, TURN_MS, 'the next player gets a full clock');
  } finally {
    hs.stopped = true; clearTimeout(hs.turnTimer); clearTimeout(hs.nextTimer);
  }
});

// ── 7. Seat numbers ─────────────────────────────────────────────────────────

await test('a seat that isn\'t a whole number is refused and banked chips stay banked', async () => {
  let t = table([100_000, 50_000, null]);
  t = standUp(t, 'p1');
  assert.deepEqual(t.banked, { p1: 50_000 });
  for (const bad of [1.5, NaN, Infinity, '2', null]) {
    assert.throws(() => sitDown(t, bad, { playerId: 'p1', name: 'P1' }), TableError, String(bad));
  }
  assert.deepEqual(t.banked, { p1: 50_000 });
  t = sitDown(t, 2, { playerId: 'p1', name: 'P1' });
  assert.equal(t.seats[2].chips, 50_000);
  assert.equal(seatOf(t, 'p1'), 2);
});

// ── 8. Leave, then come back in the same hand ───────────────────────────────

await test('Leave then I\'m back in the same hand keeps the seat at the next deal', async () => {
  let t = table([100_000, 100_000, 100_000]);
  t = startHand(t, rng0);
  t = standUp(t, 'p0');                 // folds, seat held until the hand ends
  assert.equal(t.seats[0].leaving, true);
  t = setAway(t, 'p0', true);           // the connection closes
  t = setAway(t, 'p0', false);          // rejoins the same table
  assert.equal(t.seats[0].leaving, false, 'back online: the seat is theirs again');
  t = comeBack(t, 'p0');
  t = act(t, 'p1', { type: 'fold' });
  t = startHand(t, rng0);
  assert.equal(t.seats[0]?.playerId, 'p0');
  assert.ok(t.hand.players[0], 'dealt in');

  // Tapping I'm back alone (connection never dropped) clears leaving too.
  t = startHand(table([100_000, 100_000, 100_000]), rng0);
  t = standUp(t, 'p0');
  t = comeBack(t, 'p0');
  assert.equal(t.seats[0].leaving, false);
  // And someone who left and stays gone still frees the seat.
  t = standUp(t, 'p0');
  t = act(t, 'p1', { type: 'fold' });
  t = startHand(t, rng0);
  assert.equal(t.seats[0], null);
  assert.ok(t.banked.p0 > 0);
});

// ── 9. Close table asks first while it would end a game ─────────────────────

await test('Close table confirms only mid-hand or with other people seated', async () => {
  let t = table([100_000, null, null]);
  assert.equal(closeNeedsConfirm(viewFor(t, 'p0'), true), false, 'alone: closes at once');
  t = sitDown(t, 1, { playerId: 'bot-1', name: 'Bot' }); t.seats[1].bot = true;
  assert.equal(closeNeedsConfirm(viewFor(t, 'p0'), true), false, 'only bots: closes at once');
  t = startHand(t, rng0);
  assert.equal(closeNeedsConfirm(viewFor(t, 'p0'), true), true, 'a hand is on');
  let u = sitDown(table([100_000, null, null]), 2, { playerId: 'sam', name: 'Sam' });
  assert.equal(closeNeedsConfirm(viewFor(u, 'p0'), true), true, 'a friend is seated');
  assert.equal(closeNeedsConfirm(viewFor(u, 'sam'), false), false, 'a guest\'s Leave never asks here');
});

console.log(`\nfriend-rules: ${passed} passed`);
