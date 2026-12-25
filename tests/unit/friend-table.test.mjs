/**
 * friend-table.test.mjs — the Play with friends table rules (src/engine/friendTable.js).
 *
 * Checks turn order, blinds, minimum raises, side pots, leaving mid-hand, what
 * each player is allowed to see, and that chips are never created or lost over
 * thousands of random hands with random seat counts and random actions.
 *
 * Run: node tests/unit/friend-table.test.mjs
 */
import assert from 'node:assert/strict';
import {
  createFriendTable, sitDown, standUp, startHand, act, viewFor, legalActions,
  totalChips, rebuy, canStartHand, setAway, sitOut, comeBack, addBot, removeBot, TableError, dealRunout, finishRunout,
  cleanStartingStack, blindsForStack, FRIEND_MAX_SEATS, FRIEND_DEFAULT_STACK,
  adjustChips, setChips, moveSeat, hostSitOut, kickPlayer, changeSettings, rebuyRange, FRIEND_MAX_STACK, REMOVED_MSG,
} from '../../src/engine/friendTable.js';

let passed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log(`  ✓ ${name}`); }
  catch (e) { console.error(`  ✗ ${name}\n${e.stack}`); process.exit(1); }
}

function seeded(seed) {
  let s = seed >>> 0;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 2 ** 32; };
}

function table(n, opts = {}) {
  let t = createFriendTable({ bigBlind: 100, startingStack: 10_000, ...opts });
  const seats = opts.seats || [...Array(n).keys()];
  seats.forEach((seat, i) => { t = sitDown(t, seat, { playerId: `p${i}`, name: `P${i}` }); });
  return t;
}
const idAt = (t, seat) => t.seats[seat].playerId;
const toActId = (t) => idAt(t, t.hand.toAct);

test('sitting down: one seat each, no taken seats', () => {
  let t = table(2);
  assert.throws(() => sitDown(t, 0, { playerId: 'x' }), TableError);
  assert.throws(() => sitDown(t, 3, { playerId: 'p0' }), TableError);
  t = sitDown(t, 3, { playerId: 'x', name: 'Xavier the very long named' });
  assert.equal(t.seats[3].name.length <= 16, true);
  assert.equal(t.seats[3].chips, 10_000);
});

test('a new table: 9 seats and 100,000 chips each unless the host picks a stack', () => {
  const t = createFriendTable({ bigBlind: 100 });
  assert.equal(FRIEND_MAX_SEATS, 9);
  assert.equal(t.seats.length, 9);
  assert.equal(t.settings.startingStack, FRIEND_DEFAULT_STACK);
  assert.equal(FRIEND_DEFAULT_STACK, 100_000);
  let custom = createFriendTable({ bigBlind: 100, startingStack: 37_500 });
  custom = sitDown(custom, 8, { playerId: 'a', name: 'A' });
  custom = sitDown(custom, 4, { playerId: 'b', name: 'B' });
  assert.equal(custom.seats[8].chips, 37_500);
  assert.equal(custom.seats[4].chips, 37_500);
  assert.equal(viewFor(custom, 'b').settings.startingStack, 37_500);
  assert.throws(() => sitDown(custom, 9, { playerId: 'c' }), TableError);
});

test('a host-typed stack is made safe: whole chips, at least 10 big blinds, at most 100 million', () => {
  assert.equal(cleanStartingStack('250000', 100), 250_000);
  assert.equal(cleanStartingStack(1234.9, 100), 1234);
  assert.equal(cleanStartingStack(50, 100), 1000);
  assert.equal(cleanStartingStack(5e9, 100), 100_000_000);
  assert.equal(cleanStartingStack('', 100), 100_000);
  assert.equal(cleanStartingStack('abc', 100), 100_000);
  assert.equal(cleanStartingStack(-5, 100), 100_000);
  // Blinds are 1/100 of the buy-in, rounded to a tidy number.
  assert.deepEqual(blindsForStack(100_000), { bigBlind: 1000, smallBlind: 500 });
  assert.deepEqual(blindsForStack(250_000), { bigBlind: 2500, smallBlind: 1250 });
  assert.deepEqual(blindsForStack(10_000), { bigBlind: 100, smallBlind: 50 });
  assert.deepEqual(blindsForStack(123_456), { bigBlind: 1200, smallBlind: 600 });
  assert.deepEqual(blindsForStack(1_000_000), { bigBlind: 10_000, smallBlind: 5000 });
});

test('nine players: blinds after the button, everyone gets two cards, the hand plays out', () => {
  let t = table(9);
  t = startHand(t, seeded(9));
  assert.equal(Object.keys(t.hand.players).length, 9);
  const holes = Object.values(t.hand.players).flatMap(p => p.hole.map(c => c.rank + c.suit));
  assert.equal(new Set([...holes, ...t.hand.board.map(c => c.rank + c.suit)]).size, 23, 'no card dealt twice');
  const bank = totalChips(t);
  for (let steps = 0; !t.hand.result; steps++) {
    assert.ok(steps < 100);
    const legal = legalActions(t, t.hand.toAct);
    t = act(t, toActId(t), { type: legal.canCheck ? 'check' : 'call' });
  }
  assert.equal(totalChips(t), bank);
  assert.ok(t.hand.result.showdown);
});

test('three-handed preflop: blinds posted, UTG (the button) acts first, BB gets its option', () => {
  let t = startHand(table(3), seeded(1));
  const h = t.hand;
  // First hand: button is seat 0, SB seat 1, BB seat 2.
  assert.deepEqual([h.dealer, h.sb, h.bb], [0, 1, 2]);
  assert.equal(t.seats[1].chips, 9_950);
  assert.equal(t.seats[2].chips, 9_900);
  assert.equal(h.toAct, 0);
  t = act(t, 'p0', { type: 'call' });
  assert.equal(t.hand.toAct, 1);
  t = act(t, 'p1', { type: 'call' });
  assert.equal(t.hand.toAct, 2, 'big blind still has the option');
  assert.equal(t.hand.street, 'preflop');
  t = act(t, 'p2', { type: 'check' });
  assert.equal(t.hand.street, 'flop');
  assert.equal(t.hand.pot, 300);
  assert.equal(t.hand.toAct, 1, 'postflop the small blind acts first');
});

test('heads-up: the button posts the small blind and acts first preflop, last postflop', () => {
  let t = startHand(table(2), seeded(2));
  assert.equal(t.hand.dealer, t.hand.sb);
  assert.equal(t.hand.toAct, t.hand.dealer);
  t = act(t, toActId(t), { type: 'call' });
  t = act(t, toActId(t), { type: 'check' });
  assert.equal(t.hand.street, 'flop');
  assert.equal(t.hand.toAct, t.hand.bb);
});

test('it is only your turn when it is your turn; checks need nothing to call', () => {
  let t = startHand(table(3), seeded(3));
  assert.throws(() => act(t, 'p1', { type: 'call' }), /not your turn/);
  assert.throws(() => act(t, 'p0', { type: 'check' }), /to call/);
});

test('minimum raise: preflop at least 200, a re-raise at least the last raise size', () => {
  let t = startHand(table(3), seeded(4));
  assert.equal(legalActions(t, 0).minTarget, 200);
  assert.throws(() => act(t, 'p0', { type: 'raise', amount: 150 }), /smallest/);
  t = act(t, 'p0', { type: 'raise', amount: 400 });  // raise of 300
  assert.equal(legalActions(t, 1).minTarget, 700);
  t = act(t, 'p1', { type: 'raise', amount: 700 });
  assert.equal(t.hand.tableBet, 700);
  assert.equal(t.hand.toAct, 2);
  t = act(t, 'p2', { type: 'fold' });
  assert.equal(t.hand.toAct, 0, 'the first raiser must answer the re-raise');
  t = act(t, 'p0', { type: 'call' });
  assert.equal(t.hand.street, 'flop');
  assert.equal(t.hand.pot, 700 + 700 + 100);
});

test('everyone folds to a bet: the bettor takes the pot, nothing is shown', () => {
  let t = startHand(table(3), seeded(5));
  t = act(t, 'p0', { type: 'raise', amount: 300 });
  t = act(t, 'p1', { type: 'fold' });
  t = act(t, 'p2', { type: 'fold' });
  assert.equal(t.hand.result.showdown, false);
  // The 200 nobody called goes back first: the pot won is 50 + 100 + the 100 they matched.
  assert.deepEqual(t.hand.result.winners, [{ seat: 0, amount: 250, handName: null }]);
  assert.deepEqual(t.hand.result.returned, []);
  assert.equal(t.seats[0].chips, 10_150);
  assert.deepEqual(t.hand.result.shown, {});
  assert.equal(totalChips(t), 30_000);
});

test('all-in for less: side pot, board runs out, chips add up', () => {
  let t = createFriendTable({ bigBlind: 100, startingStack: 10_000 });
  t = sitDown(t, 0, { playerId: 'a' });
  t = sitDown(t, 1, { playerId: 'b' });
  t = sitDown(t, 2, { playerId: 'c' });
  t.seats[0].chips = 1_000;  // short stack on the button
  t = startHand(t, seeded(6));
  t = act(t, 'a', { type: 'raise', amount: 99_999 }); // all-in 1,000
  assert.equal(t.seats[0].chips, 0);
  t = act(t, 'b', { type: 'raise', amount: 3_000 });
  t = act(t, 'c', { type: 'call' });
  assert.equal(t.hand.street, 'flop');
  // b and c keep betting into a side pot a can't win.
  t = act(t, toActId(t), { type: 'raise', amount: 2_000 });
  t = act(t, toActId(t), { type: 'call' });
  t = act(t, toActId(t), { type: 'check' });
  t = act(t, toActId(t), { type: 'check' });
  t = act(t, toActId(t), { type: 'check' });
  t = act(t, toActId(t), { type: 'check' });
  assert.ok(t.hand.result?.showdown);
  assert.equal(totalChips(t), 21_000);
  const aWon = t.hand.result.winners.find(w => w.seat === 0)?.amount || 0;
  assert.ok(aWon <= 3_000, 'the short stack can only win the main pot');
  const won = t.hand.result.winners.reduce((x, w) => x + w.amount, 0) + t.hand.result.returned.reduce((x, w) => x + w.amount, 0);
  assert.equal(won, 1_000 + 3_000 * 2 + 2_000 * 2, 'every chip in the pot went somewhere');
  assert.equal(Object.keys(t.hand.result.shown).length, 3);
});

test('players who are all-in skip their turn; when nobody can bet the board runs out', () => {
  let t = table(2);
  t = startHand(t, seeded(7));
  t = act(t, toActId(t), { type: 'raise', amount: 10_000 });
  t = act(t, toActId(t), { type: 'call' });
  t = finishRunout(t);
  assert.ok(t.hand.result?.showdown);
  assert.equal(t.hand.board.length, 5);
  assert.equal(totalChips(t), 20_000);
});

test('an all-in board comes out one street at a time, then the showdown', () => {
  let t = table(3);
  t = startHand(t, seeded(11));
  t = act(t, toActId(t), { type: 'raise', amount: 10_000 });
  t = act(t, toActId(t), { type: 'call' });
  t = act(t, toActId(t), { type: 'call' });
  // Everyone is all-in: the flop is out, nobody is to act, no result yet.
  const seen = (tt) => viewFor(tt, 'p1').hand;
  assert.equal(t.hand.runout, true);
  assert.equal(t.hand.toAct, -1);
  assert.equal(t.hand.result, null);
  assert.deepEqual([seen(t).street, seen(t).board.length, seen(t).runout], ['flop', 3, true]);
  assert.equal(seen(t).pot, 30_000, 'the bets are in the pot');
  assert.equal(legalActions(t, 0), null);
  assert.throws(() => act(t, 'p0', { type: 'check' }), TableError, 'no actions during the run-out');
  assert.equal(seen(t).players[0].hole, null, 'other hands stay hidden until the showdown');
  t = dealRunout(t);
  assert.deepEqual([seen(t).street, seen(t).board.length, t.hand.result], ['turn', 4, null]);
  t = dealRunout(t);
  assert.deepEqual([seen(t).street, seen(t).board.length, t.hand.result], ['river', 5, null]);
  t = dealRunout(t);
  assert.ok(t.hand.result?.showdown);
  assert.equal(Object.keys(t.hand.result.shown).length, 3);
  assert.equal(totalChips(t), 30_000);
  assert.equal(dealRunout(t), t, 'nothing more to deal after the result');
});

test('all-in on the turn: the river comes out on its own, then the showdown', () => {
  let t = table(2);
  t = startHand(t, seeded(12));
  t = act(t, toActId(t), { type: 'call' });
  t = act(t, toActId(t), { type: 'check' });
  t = act(t, toActId(t), { type: 'check' });
  t = act(t, toActId(t), { type: 'check' });
  assert.equal(t.hand.street, 'turn');
  t = act(t, toActId(t), { type: 'raise', amount: 9_900 });
  t = act(t, toActId(t), { type: 'call' });
  assert.deepEqual([t.hand.street, t.hand.shown, t.hand.runout, t.hand.result], ['river', 5, true, null]);
  t = dealRunout(t);
  assert.ok(t.hand.result?.showdown);
  assert.equal(totalChips(t), 20_000);
});

test('one player left with chips: the board still runs out without asking them to act', () => {
  let t = table(2);
  t.seats[0].chips = 2_000;
  t = startHand(t, seeded(13));
  t = act(t, toActId(t), { type: 'raise', amount: 2_000 });
  t = act(t, toActId(t), { type: 'call' });
  assert.equal(t.hand.runout, true);
  assert.equal(t.hand.toAct, -1);
  assert.ok(t.seats[1].chips > 0);
  t = finishRunout(t);
  assert.ok(t.hand.result?.showdown);
  assert.equal(totalChips(t), 12_000);
});

test('leaving during the run-out folds that player; the rest still see the board come out', () => {
  let t = table(3);
  t = startHand(t, seeded(14));
  t = act(t, toActId(t), { type: 'raise', amount: 10_000 });
  t = act(t, toActId(t), { type: 'call' });
  t = act(t, toActId(t), { type: 'call' });
  t = standUp(t, 'p2');
  assert.equal(t.hand.players[2].folded, true);
  assert.equal(t.hand.result, null);
  assert.equal(t.hand.street, 'flop', 'no street dealt early');
  t = finishRunout(t);
  assert.ok(t.hand.result?.showdown);
  assert.equal(totalChips(t), 30_000);
  // Two leave: the one left wins without a showdown.
  let u = table(3);
  u = startHand(u, seeded(14));
  u = act(u, toActId(u), { type: 'raise', amount: 10_000 });
  u = act(u, toActId(u), { type: 'call' });
  u = act(u, toActId(u), { type: 'call' });
  u = standUp(standUp(u, 'p2'), 'p1');
  assert.equal(u.hand.result?.showdown, false);
  assert.equal(totalChips(u), 30_000);
});

test('views hide the deck and other players\' cards until showdown', () => {
  let t = startHand(table(3), seeded(8));
  const v1 = viewFor(t, 'p1');
  assert.equal(v1.mySeat, 1);
  assert.equal(v1.hand.players[1].hole.length, 2);
  assert.equal(v1.hand.players[0].hole, null);
  assert.equal(v1.hand.players[2].hole, null);
  assert.equal(v1.hand.board.length, 0);
  assert.equal(JSON.stringify(v1).includes('deck'), false);
  assert.equal(v1.legal, null, 'not p1\'s turn');
  assert.ok(viewFor(t, 'p0').legal, 'p0 to act');
  const spectator = viewFor(t, 'nobody');
  assert.equal(spectator.mySeat, -1);
  assert.ok(Object.values(spectator.hand.players).every(p => p.hole === null));
  // Play to showdown with checks and calls: every live hand is shown.
  for (let k = 0; k < 20 && !t.hand.result; k++) {
    const legal = legalActions(t, t.hand.toAct);
    t = act(t, toActId(t), { type: legal.canCheck ? 'check' : 'call' });
  }
  const v2 = viewFor(t, 'nobody');
  assert.equal(v2.hand.board.length, 5);
  assert.ok(Object.values(v2.hand.players).every(p => p.hole?.length === 2));
});

test('leaving mid-hand folds you now and frees the seat after the hand', () => {
  let t = startHand(table(3), seeded(9));
  t = standUp(t, 'p1');           // not p1's turn
  assert.equal(t.hand.players[1].folded, true);
  assert.equal(t.seats[1].leaving, true);
  assert.equal(t.hand.toAct, 0);
  t = standUp(t, 'p0');           // p0's turn: the BB wins uncontested
  assert.equal(t.hand.result.winners[0].seat, 2);
  assert.equal(t.seats[0], null, 'the hand is over, so the seat is free at once');
  t = sitDown(t, 4, { playerId: 'p9' });
  t = startHand(t, seeded(10));
  assert.equal(t.seats[0], null);
  assert.equal(t.seats[1], null);
  assert.deepEqual(Object.keys(t.hand.players).map(Number).sort(), [2, 4]);
});

test('the button moves to the next player with chips; busted players rebuy between hands', () => {
  let t = table(3, { seats: [0, 2, 4] });
  t = startHand(t, seeded(11));
  assert.equal(t.hand.dealer, 0);
  t = act(t, toActId(t), { type: 'fold' });
  t = act(t, toActId(t), { type: 'fold' });
  t = startHand(t, seeded(12));
  assert.equal(t.hand.dealer, 2);
  t.seats[4].chips = 0; t.hand.result = { winners: [], shown: {}, showdown: false };
  t = rebuy(t, 'p2');
  assert.equal(t.seats[4].chips, 10_000);
  assert.throws(() => rebuy(t, 'p0'), /still have chips/);
});

test('a busted player picks how much to add, up to the starting stack, and sits out until they do', () => {
  let t = table(3);
  t.seats[1].chips = 0;
  assert.equal(canStartHand(t), true);
  t = startHand(t, seeded(21));
  assert.equal(t.hand.players[1], undefined, 'no chips, not dealt in');
  // They can add chips while the others play, since they aren't in this hand.
  assert.throws(() => rebuy(t, 'p1', 10_001), /most you can bring is 10,000/);
  assert.throws(() => rebuy(t, 'p1', 99), /least you can bring is 100/);
  assert.throws(() => rebuy(t, 'p1', 'lots'), /Pick an amount/);
  t = rebuy(t, 'p1', 2_500.7);
  assert.equal(t.seats[1].chips, 2_500);
  assert.deepEqual(t.lastRebuy, { seq: 1, seat: 1, amount: 2_500 });
  assert.deepEqual(viewFor(t, 'p0').lastRebuy, { seq: 1, seat: 1, amount: 2_500 });
  assert.throws(() => rebuy(t, 'p1', 100), /still have chips/, 'only a busted player buys back in');
  while (t.hand && !t.hand.result) t = act(t, toActId(t), { type: 'fold' });
  t = startHand(t, seeded(22));
  assert.ok(t.hand.players[1], 'dealt in from the next hand');
  // A person who busts is never topped up by the deal; only bots are.
  while (t.hand && !t.hand.result) t = act(t, toActId(t), { type: 'fold' });
  t.seats[2].chips = 0;
  t = startHand(t, seeded(23));
  assert.equal(t.seats[2].chips, 0);
  assert.equal(t.hand.players[2], undefined);
});

test('one player alone cannot start a hand', () => {
  let t = table(1);
  assert.equal(canStartHand(t), false);
  assert.throws(() => startHand(t), /two players/);
});

test('away players sit out the next hand', () => {
  let t = table(3);
  t = setAway(t, 'p1', true);
  assert.equal(viewFor(t, 'p0').seats[1].away, true);
  t = startHand(t, seeded(13));
  assert.deepEqual(Object.keys(t.hand.players).map(Number), [0, 2]);
  t = setAway(t, 'p2', true);
  t = act(t, toActId(t), { type: 'fold' });
  assert.equal(canStartHand(t), false, 'only one player left who is here');
});

test('sitting out: losing the connection or the clock sits you out until you say you are back', () => {
  let t = table(3);
  t = setAway(t, 'p1', true);
  t = setAway(t, 'p1', false);
  assert.equal(t.seats[1].sittingOut, true, 'reconnecting alone does not deal you in');
  t = sitOut(t, 'p2');
  assert.equal(viewFor(t, 'p0').seats[2].sittingOut, true);
  assert.equal(canStartHand(t), false, 'only one player is not sitting out');
  t = comeBack(t, 'p1');
  assert.equal(t.seats[1].sittingOut, false);
  t = startHand(t, seeded(30));
  assert.deepEqual(Object.keys(t.hand.players).map(Number).sort(), [0, 1]);
  assert.throws(() => comeBack(t, 'nobody'), /not seated/);
});

test('a person who leaves and comes back gets the same stack, busted or not; bots do not', () => {
  let t = table(3);
  t.seats[1].chips = 7_300;
  t = standUp(t, 'p1');
  assert.equal(t.seats[1], null);
  t = sitDown(t, 5, { playerId: 'p1', name: 'P1' });
  assert.equal(t.seats[5].chips, 7_300, 'same chips in a new seat');
  // Leaving mid-hand: the stack after the hand is what's kept.
  t = startHand(t, seeded(40));
  const left = t.seats[5].chips;
  t = standUp(t, 'p1');
  while (t.hand && !t.hand.result) t = act(t, toActId(t), { type: 'fold' });
  t = startHand(t, seeded(41));
  assert.equal(t.seats[5], null);
  t = sitDown(t, 5, { playerId: 'p1' });
  assert.equal(t.seats[5].chips, left);
  // Leaving broke doesn't buy a fresh stack.
  t = standUp(t, 'p1');
  t.banked.p1 = 0;
  t = sitDown(t, 6, { playerId: 'p1' });
  assert.equal(t.seats[6].chips, 0);
  // A newcomer still gets the starting stack.
  t = sitDown(t, 7, { playerId: 'new' });
  assert.equal(t.seats[7].chips, 10_000);
  // A bot taken off isn't remembered.
  t = addBot(t, 8, { playerId: 'bot-x', name: 'X' });
  t = removeBot(t, 8);
  assert.equal('bot-x' in t.banked, false);
});

test('a newcomer picks a buy-in from one big blind to the starting stack; someone coming back gets their old stack', () => {
  let t = table(1);
  assert.throws(() => sitDown(t, 1, { playerId: 'a', buyIn: 10_001 }), /most you can bring is 10,000/);
  assert.throws(() => sitDown(t, 1, { playerId: 'a', buyIn: 50 }), /least you can bring is 100/);
  t = sitDown(t, 1, { playerId: 'a', buyIn: 3_000 });
  assert.equal(t.seats[1].chips, 3_000);
  assert.equal(viewFor(t, 'a').myBanked, null);
  t = standUp(t, 'a');
  assert.equal(viewFor(t, 'a').myBanked, 3_000);
  t = sitDown(t, 2, { playerId: 'a', buyIn: 10_000 });
  assert.equal(t.seats[2].chips, 3_000, 'the old stack, not a new buy-in');
});

test('5,000 random hands: chips conserved, every hand ends, turns are always legal', () => {
  const rng = seeded(42);
  for (let game = 0; game < 50; game++) {
    const n = 2 + Math.floor(rng() * (FRIEND_MAX_SEATS - 1));
    let t = table(n, { seats: [...Array(FRIEND_MAX_SEATS).keys()].sort(() => rng() - 0.5).slice(0, n) });
    t.seats.forEach(s => { if (s) s.chips = 200 + Math.floor(rng() * 20_000); });
    let bank = totalChips(t);
    for (let hand = 0; hand < 100; hand++) {
      if (!canStartHand(t)) {
        t.seats.forEach(s => { if (s && s.chips === 0) { s.chips = 10_000; bank += 10_000; } });
      }
      t = startHand(t, rng);
      for (let steps = 0; !t.hand.result; steps++) {
        assert.ok(steps < 200, 'hand never ended');
        if (t.hand.runout) { t = dealRunout(t); assert.equal(totalChips(t), bank, 'chips changed in the run-out'); continue; }
        const seat = t.hand.toAct;
        const legal = legalActions(t, seat);
        assert.ok(legal, `no legal actions for seat ${seat}`);
        const r = rng();
        let action;
        if (r < 0.15 && !legal.canCheck) action = { type: 'fold' };
        else if (r < 0.35 && legal.canRaise) action = { type: 'raise', amount: legal.minTarget + Math.floor(rng() * (legal.maxTarget - legal.minTarget + 1)) };
        else if (r < 0.4 && legal.canRaise) action = { type: 'raise', amount: legal.maxTarget };
        else action = { type: legal.canCheck ? 'check' : 'call' };
        t = act(t, idAt(t, seat), action);
        assert.equal(totalChips(t), bank, 'chips changed mid-hand');
      }
      assert.equal(totalChips(t), bank, 'chips changed at the result');
      assert.ok(t.seats.every(s => !s || s.chips >= 0));
    }
  }
});

// ── Host powers ──────────────────────────────────────────────────────────────

test('host sets an exact stack between hands; not for someone still in the hand', () => {
  let t = table(3);
  t = setChips(t, 1, 25_000);
  assert.equal(t.seats[1].chips, 25_000);
  assert.deepEqual(viewFor(t, 'p2').lastAdjust, { seq: 1, seat: 1, amount: 15_000, set: 25_000, later: false });
  t = setChips(t, 1, 0);
  assert.equal(t.seats[1].chips, 0);
  assert.throws(() => setChips(t, 1, 0), /already has 0/);
  assert.throws(() => setChips(t, 1, -5), TableError);
  assert.throws(() => setChips(t, 1, FRIEND_MAX_STACK + 1), /largest stack/);
  assert.throws(() => setChips(t, 6, 100), /Nobody/);
  // In a hand: refused for a live player, fine once they fold (and it replaces a change waiting for the hand to end).
  t = startHand(table(3), seeded(11));
  const seat = t.hand.toAct;
  assert.throws(() => setChips(t, seat, 1_000), /in this hand/);
  t = adjustChips(t, seat, 3_000);
  t = act(t, idAt(t, seat), { type: 'fold' });
  t = setChips(t, seat, 1_000);
  assert.equal(t.seats[seat].chips, 1_000);
  assert.equal(t.pendingChips[idAt(t, seat)], undefined);
  while (!t.hand.result) {
    const legal = legalActions(t, t.hand.toAct);
    t = act(t, toActId(t), { type: legal.canCheck ? 'check' : 'fold' });
  }
  assert.equal(t.seats[seat].chips, 1_000, 'the queued 3,000 did not land on top');
});

test('host moves a player to an empty seat: now between hands, after the hand during one', () => {
  let t = table(3);
  t = moveSeat(t, 1, 5);
  assert.equal(t.seats[1], null);
  assert.equal(t.seats[5].playerId, 'p1');
  assert.equal(t.seats[5].chips, 10_000);
  assert.deepEqual(viewFor(t, 'p0').lastMove, { seq: 1, from: 1, to: 5, name: 'P1', later: false });
  assert.equal(viewFor(t, 'p1').mySeat, 5);
  assert.throws(() => moveSeat(t, 5, 0), /taken/);
  assert.throws(() => moveSeat(t, 5, 9), /no such seat/);
  assert.throws(() => moveSeat(t, 5, 5), /already in that seat/);
  assert.throws(() => moveSeat(t, 4, 3), /Nobody/);

  // During a hand: the seat is saved, the move happens before the next deal.
  t = startHand(t, seeded(12));
  const bank = totalChips(t);
  t = moveSeat(t, 2, 7);
  assert.equal(t.seats[2].playerId, 'p2', 'still in the old seat during the hand');
  assert.equal(viewFor(t, 'p0').seats[2].movingTo, 7);
  assert.equal(viewFor(t, 'p0').lastMove.later, true);
  assert.throws(() => sitDown(t, 7, { playerId: 'new', name: 'New' }), /saved/);
  assert.throws(() => moveSeat(t, 0, 7), /saved/);
  while (!t.hand.result) {
    const legal = legalActions(t, t.hand.toAct);
    t = act(t, toActId(t), { type: legal.canCheck ? 'check' : 'fold' });
  }
  assert.equal(t.seats[2].playerId, 'p2', 'still there while the result shows');
  t = startHand(t, seeded(13));
  assert.equal(t.seats[2], null);
  assert.equal(t.seats[7].playerId, 'p2');
  assert.equal(t.pendingMoves, undefined);
  assert.ok(t.hand.players[7], 'dealt in from the new seat');
  assert.equal(totalChips(t), bank);

  // Moving back to their own seat calls off a waiting move; leaving frees the saved seat.
  t = moveSeat(t, 7, 8);
  t = moveSeat(t, 7, 7);
  assert.equal(t.pendingMoves.p2, undefined);
  t = moveSeat(t, 7, 8);
  t = standUp(t, 'p2');
  while (!t.hand.result) {
    const legal = legalActions(t, t.hand.toAct);
    t = act(t, toActId(t), { type: legal.canCheck ? 'check' : 'fold' });
  }
  t = startHand(t, seeded(14));
  assert.equal(t.seats[8], null);
  assert.equal(t.seats[7], null);
});

test('host gives and takes chips between hands; everyone sees it', () => {
  let t = table(3);
  t = adjustChips(t, 1, 2_500);
  assert.equal(t.seats[1].chips, 12_500);
  assert.deepEqual(viewFor(t, 'p2').lastAdjust, { seq: 1, seat: 1, amount: 2_500, later: false });
  t = adjustChips(t, 1, -12_500);
  assert.equal(t.seats[1].chips, 0);
  assert.equal(viewFor(t, 'p0').lastAdjust.amount, -12_500);
  assert.throws(() => adjustChips(t, 1, -1), /only has 0 chips/);
  assert.throws(() => adjustChips(t, 5, 100), TableError, 'empty seat');
  assert.throws(() => adjustChips(t, 0, 0), TableError);
  assert.throws(() => adjustChips(t, 0, 'lots'), TableError);
  // A stack never goes past the largest stack.
  t = adjustChips(t, 0, FRIEND_MAX_STACK * 2);
  assert.equal(t.seats[0].chips, FRIEND_MAX_STACK);
  assert.throws(() => adjustChips(t, 0, 1), /most chips/);
});

test('host chip changes for a player in the hand land when it ends', () => {
  let t = startHand(table(3), seeded(3));
  const seat = t.hand.toAct;
  const before = t.seats[seat].chips;
  const bank = totalChips(t);
  t = adjustChips(t, seat, 5_000);
  t = adjustChips(t, seat, -1_000);
  assert.equal(t.seats[seat].chips, before, 'nothing moves mid-hand');
  assert.equal(totalChips(t), bank);
  assert.equal(viewFor(t, 'p0').seats[seat].pendingChips, 4_000);
  assert.equal(viewFor(t, 'p0').lastAdjust.later, true);
  // Everyone folds to the big blind.
  while (!t.hand.result) {
    const legal = legalActions(t, t.hand.toAct);
    t = act(t, toActId(t), { type: legal.canCheck ? 'check' : 'fold' });
  }
  assert.equal(totalChips(t), bank + 4_000);
  assert.equal(t.pendingChips, undefined);
  assert.equal(viewFor(t, 'p0').seats[seat].pendingChips, 0);
  assert.equal(t.lastAdjust.later, false);
  assert.equal(t.lastAdjust.amount, 4_000);
});

test('a folded player gets the host’s change at once; a take never goes below 0', () => {
  let t = startHand(table(3), seeded(5));
  const seat = t.hand.toAct;
  t = act(t, idAt(t, seat), { type: 'fold' });
  const chips = t.seats[seat].chips;
  t = adjustChips(t, seat, 1_000);
  assert.equal(t.seats[seat].chips, chips + 1_000);
  // Queued take bigger than the stack: the stack ends at 0, not below.
  t = startHand(table(2), seeded(6));
  const bb = t.hand.bb;
  t = adjustChips(t, bb, -50_000);
  while (!t.hand.result) {
    const legal = legalActions(t, t.hand.toAct);
    t = act(t, toActId(t), { type: legal.canCheck ? 'check' : 'call' });
    if (t.hand.runout) t = finishRunout(t);
  }
  assert.equal(t.seats[bb].chips, 0);
});

test('host sits a player out; a bot can’t be sat out', () => {
  let t = table(3);
  t = hostSitOut(t, 2);
  assert.equal(t.seats[2].sittingOut, true);
  t = addBot(t, 5, { playerId: 'bot-1', name: 'Bot' });
  assert.throws(() => hostSitOut(t, 5), /Remove the bot/);
  t = comeBack(t, 'p2');
  assert.equal(t.seats[2].sittingOut, false);
});

test('host removes a player: folds them, frees the seat, and they can’t sit again', () => {
  let t = startHand(table(3), seeded(8));
  const seat = [0, 1, 2].find(i => i !== t.hand.toAct);
  const id = idAt(t, seat);
  t = kickPlayer(t, seat);
  assert.equal(t.hand.players[seat].folded, true);
  assert.equal(t.seats[seat].leaving, true);
  assert.throws(() => sitDown(t, 7, { playerId: id }), new RegExp(REMOVED_MSG));
  // Between hands the seat is simply freed.
  let u = kickPlayer(table(3), 1);
  assert.equal(u.seats[1], null);
  assert.throws(() => sitDown(u, 1, { playerId: 'p1' }), TableError);
  // A bot is just taken off.
  u = addBot(u, 4, { playerId: 'bot-9', name: 'Bot' });
  u = kickPlayer(u, 4);
  assert.equal(u.seats[4], null);
  assert.ok(!u.banned['bot-9']);
});

test('host changes blinds and starting stack: now between hands, next deal mid-hand', () => {
  let t = table(3);
  t = changeSettings(t, { bigBlind: 200, startingStack: 20_000 });
  assert.deepEqual([t.settings.smallBlind, t.settings.bigBlind, t.settings.startingStack], [100, 200, 20_000]);
  assert.deepEqual(rebuyRange(t), { min: 200, max: 20_000 });
  assert.throws(() => changeSettings(t, { bigBlind: 1 }), TableError);
  assert.throws(() => changeSettings(t, { bigBlind: 5_000 }), /at least 10 big blinds/);
  assert.throws(() => changeSettings(t, { startingStack: FRIEND_MAX_STACK + 1 }), TableError);
  t = startHand(t, seeded(2));
  t = changeSettings(t, { bigBlind: 400 });
  assert.equal(t.settings.bigBlind, 200, 'not mid-hand');
  assert.equal(viewFor(t, 'p1').nextSettings.bigBlind, 400);
  assert.equal(viewFor(t, 'p1').lastSettings.later, true);
  while (!t.hand.result) {
    const legal = legalActions(t, t.hand.toAct);
    t = act(t, toActId(t), { type: legal.canCheck ? 'check' : 'fold' });
  }
  t = startHand(t, seeded(4));
  assert.equal(t.settings.bigBlind, 400);
  assert.equal(t.settings.smallBlind, 200);
  assert.equal(t.nextSettings, undefined);
  assert.equal(t.hand.players[t.hand.bb].invested, 400, 'new big blind posted');
});

console.log(`\nfriend-table: ${passed} passed`);
