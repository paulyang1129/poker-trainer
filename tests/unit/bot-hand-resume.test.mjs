// Unit: the Bots hand note (src/engine/botHandResume.js) that brings the hand in
// progress back after a reload: what it keeps, and the notes it refuses (wrong
// hand, chips that don't add up, a card dealt twice), so a reload can't make or
// lose chips or deal a different hand.
import { makeHandNote, makeEndedNote, checkHandNote, roundFromNote, roundToNote } from '../../src/engine/botHandResume.js';
import { createDeck } from '../../src/engine/gtoLogic.js';

let pass = 0, fail = 0;
const ok = (cond, name) => { if (cond) { pass++; console.log(`  ok   ${name}`); } else { fail++; console.log(`  FAIL ${name}`); } };
const clone = (v) => JSON.parse(JSON.stringify(v));

// A flop at 500/1,000: you called 3,000 preflop and Ana bet 4,000 on the flop.
const deck = createDeck();
const bot = (id, start, chips, streetBet, folded = false) => ({
  id, name: `Bot ${id}`, avatar: 'x', brain: { traits: { aggression: 0.5 } },
  holeCards: [deck.pop(), deck.pop()], handStartChips: start, chips, streetBet, folded,
  ctx: { didRaisePreflop: false, flopCbetMade: true, turnHadDraw: false }, position: 'BTN',
});
const hole = [deck.pop(), deck.pop()];
const board = [deck.pop(), deck.pop(), deck.pop(), deck.pop(), deck.pop()];
const bots = [bot(0, 200_000, 193_000, 4_000), bot(1, 150_000, 149_000, 0, true)];
const table = {
  handNum: 7, mode: 'cash', phase: 'flop', fullBoard: board, playerHoleCards: hole,
  playerChips: 197_000, playerStreetBet: 0, pot: 11_000, streetPot: 7_000, tableBet: 4_000,
  bots, round: { pending: new Set([0]), raiseCount: 1, lastRaise: 4_000, callOnly: new Set() },
  raiseLocked: false, playerActedThisStreet: false, lastActions: { 0: 'Bet 4,000' },
  dealerIdx: 1, playerPosition: 'BB', handStartChips: 200_000,
  record: { handNum: 7, actions: [{ actor: 'player', action: 'call', amount: 2_000, street: 'preflop' }] },
  reads: { players: {} },
};
const ids = { handNum: 7, mode: 'cash', botIds: [0, 1] };

{
  const note = clone(makeHandNote(table)); // as it comes back out of sessionStorage
  const back = checkHandNote(note, ids);
  ok(!!back, 'a hand at your turn comes back');
  ok(back.phase === 'flop' && back.pot === 11_000 && back.tableBet === 4_000, 'street, pot and bet to call kept');
  ok(back.playerHoleCards[0].rank === hole[0].rank && back.fullBoard.length === 5, 'your cards and the board (all five, dealt in advance) kept');
  ok(back.bots[0].holeCards[1].suit === bots[0].holeCards[1].suit && back.bots[1].folded, 'bot cards and folds kept');
  ok(back.then === null && back.ended === null, 'nothing to carry on: you are to act');
  const r = roundFromNote(back.round);
  ok(r.pending.has(0) && r.raiseCount === 1 && r.lastRaise === 4_000 && r.callOnly.size === 0, 'betting round comes back with its sets');
  ok(JSON.stringify(roundToNote(r)) === JSON.stringify(back.round), 'betting round round-trips');
  ok(back.record.actions.length === 1 && back.lastActions['0'] === 'Bet 4,000', 'hand record and seat labels kept');
}
{
  ok(!checkHandNote(clone(makeHandNote(table)), { ...ids, handNum: 8 }), 'a note from another hand is refused');
  ok(!checkHandNote(clone(makeHandNote(table)), { ...ids, mode: 'sng' }), 'a cash hand is not brought back at a Sit & Go');
  ok(!checkHandNote(clone(makeHandNote(table)), { ...ids, botIds: [0, 2] }), 'a note for other bots is refused');
  ok(!checkHandNote(clone(makeHandNote({ ...table, playerChips: 198_000 })), ids), 'chips that appear from nowhere are refused');
  ok(!checkHandNote(clone(makeHandNote({ ...table, pot: 10_000 })), ids), 'chips that vanish are refused');
  ok(!checkHandNote(clone(makeHandNote({ ...table, playerHoleCards: [board[0], hole[1]] })), ids), 'a card dealt twice is refused');
  ok(!checkHandNote(clone(makeHandNote({ ...table, phase: 'result' })), ids), 'only a street in progress comes back');
  ok(!checkHandNote({ ...clone(makeHandNote(table)), v: 99 }, ids), 'an unknown note version is refused');
  ok(!checkHandNote(null, ids) && !checkHandNote('x', ids), 'no note, nothing back');
}
{
  // You called the 4,000: the street is over and the turn is next.
  const after = { ...table, playerChips: 193_000, pot: 15_000, playerActedThisStreet: true };
  const then = { kind: 'advance', streetIdx: 2, pot: 15_000, playerChips: 193_000, bots: clone(bots), playerBet: 4_000 };
  const back = checkHandNote(clone(makeHandNote(after, then)), ids);
  ok(!!back && back.then.kind === 'advance' && back.then.streetIdx === 2, 'a closed street comes back with the next street to deal');
  ok(!checkHandNote(clone(makeHandNote(after, { ...then, pot: 16_000 })), ids), 'a carry-on whose chips do not add up is refused');
  ok(!checkHandNote(clone(makeHandNote(after, { ...then, kind: 'redeal' })), ids), 'an unknown carry-on is refused');
  ok(!checkHandNote(clone(makeHandNote(after, { ...then, streetIdx: 4 })), ids), 'no street after the river');
  const end = { kind: 'end', pot: 15_000, playerChips: 193_000, bots: clone(bots), playerBet: 4_000 };
  ok(!!checkHandNote(clone(makeHandNote(after, end)), ids), 'a finished last street comes back to be settled');
}
{
  // You folded the flop: the bots play the hand out from there.
  const folded = { ...table, folded: true, playerActedThisStreet: true };
  const watch = { kind: 'watch', streetIdx: 1, pot: 11_000, playerChips: 197_000, bots: clone(bots), playerBet: 0 };
  const back = checkHandNote(clone(makeHandNote(folded, watch)), ids);
  ok(!!back && back.folded && back.then.kind === 'watch', 'after your fold the play-out comes back, your chips still in the pot');
  ok(!checkHandNote(clone(makeHandNote(folded, null)), ids), 'after your fold, a note that waits on you is refused');
  ok(!checkHandNote(clone(makeHandNote(folded, { ...watch, pot: 10_000 })), ids), 'a play-out whose chips do not add up is refused');
}
{
  // The hand is settled: you won the 15,000 pot.
  const won = clone(bots).map(b => ({ ...b, streetBet: 0 }));
  const ended = {
    handNum: 7, mode: 'cash', heroChips: 208_000, startChips: 200_000, bots: won,
    result: { message: 'You win! +8,000', sub: 'Two Pair', won: true }, revealed: true, resultBoardStreet: 'river',
    board, playerHoleCards: hole, record: { handNum: 7, actions: [], result: { pot: 15_000 } },
  };
  const back = checkHandNote(clone(makeEndedNote(ended)), ids);
  ok(!!back && back.ended.heroChips === 208_000 && back.ended.result.won === true, 'a settled hand comes back as its result');
  ok(!checkHandNote(clone(makeEndedNote({ ...ended, heroChips: 215_000 })), ids), 'a result that pays chips twice is refused');
  ok(!checkHandNote(clone(makeEndedNote({ ...ended, handNum: 6 })), ids), 'a result from another hand is refused');
}

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
