// Unit: a Bots-table hand opened in Review a hand (src/engine/handToSpot.js).
import { handToSpot } from '../../src/engine/handToSpot.js';
import { buildSpot } from '../../src/engine/spotBuilder.js';

let pass = 0, fail = 0;
const ok = (cond, name) => { if (cond) { pass++; console.log(`  ok   ${name}`); } else { fail++; console.log(`  FAIL ${name}`); } };
const c = (rank, suit) => ({ rank, suit });

const record = {
  playerPosition: 'BTN',
  blinds: { sb: 500, bb: 1000 },
  playerHoleCards: [c('A', 's'), c('K', 'h')],
  botHoleCards: { 2: [c('Q', 'c'), c('Q', 'd')] },
  board: [c('K', 'd'), c('8', 'h'), c('5', 'c'), c('2', 's'), c('9', 'd')],
  players: [
    { id: 'player', position: 'BTN', start: 200000 },
    { id: 1, position: 'SB', start: 150000 },
    { id: 2, position: 'BB', start: 100000 },
  ],
  actions: [
    { actor: '1', action: 'blind', amount: 500, street: 'preflop' },
    { actor: '2', action: 'blind', amount: 1000, street: 'preflop' },
    { actor: 'player', action: 'raise', amount: 2500, street: 'preflop' },
    { actor: '1', action: 'fold', amount: 0, street: 'preflop' },
    { actor: '2', action: 'call', amount: 1500, street: 'preflop' },
    { actor: '2', action: 'check', amount: 0, street: 'flop' },
    { actor: 'player', action: 'bet', amount: 3000, street: 'flop' },
    { actor: '2', action: 'call', amount: 3000, street: 'flop' },
    { actor: '2', action: 'check', amount: 0, street: 'turn' },
    { actor: 'player', action: 'check', amount: 0, street: 'turn' },
    { actor: '2', action: 'bet', amount: 5000, street: 'river' },
    { actor: 'player', action: 'call', amount: 5000, street: 'river' },
  ],
};

const s = handToSpot(record);
ok(s && s.players === 3 && s.hero === 'BTN', 'three players, you on the button');
ok(s.units === 'chips' && s.blinds.bb === 1000 && s.blinds.sb === 500, 'counted in the table\u2019s chips');
ok(s.stacks.BTN === 200 && s.stacks.SB === 150 && s.stacks.BB === 100, 'stacks in big blinds');
ok(s.actions.length === 10, `every move but the blinds (${s?.actions.length})`);
ok(s.actions[0].act === 'raise' && s.actions[0].to === 2.5, 'your open is a raise to 2.5 BB');
ok(s.actions[4].act === 'raise' && s.actions[4].to === 3, 'a flop bet is a raise to 3 BB');
ok(s.board.filter(Boolean).length === 5, 'the whole board, since the hand reached the river');
ok(s.oppCards.BB?.[0]?.rank === 'Q', 'the big blind\u2019s shown cards');
const spot = buildSpot(s);
ok(!spot.error && spot.done === 'showdown', 'replays cleanly to a showdown');

// A hand that ended before the turn shows only the flop.
const early = handToSpot({ ...record, actions: record.actions.slice(0, 7).concat([{ actor: '2', action: 'fold', amount: 0, street: 'flop' }]) });
ok(early.board.filter(Boolean).length === 3, 'a hand over on the flop shows three board cards');
ok(buildSpot(early).done === 'folded', 'and ends with the fold');

ok(handToSpot({ ...record, players: [{ id: 'player', position: 'HJ', start: 1 }, { id: 1, position: 'BB', start: 1 }] }) === null, 'an unknown seat layout is left out');
ok(handToSpot(null) === null, 'no record, no setup');

// Everyone on the same stack: one stack for all, no per-seat list.
const even = handToSpot({ ...record, players: record.players.map(p => ({ ...p, start: 100000 })) });
ok(even.stackBB === 100 && Object.keys(even.stacks).length === 0, 'equal stacks read as one stack for everyone');

// Different stacks: "Others" shows what most of the other seats had, not your stack.
const deep = handToSpot({ ...record, players: [
  { id: 'player', position: 'BTN', start: 100000 }, { id: 1, position: 'SB', start: 1000000 }, { id: 2, position: 'BB', start: 1000000 }] });
ok(deep.stackBB === 1000 && deep.stacks.BTN === 100, 'others\u2019 common stack is the shared one; yours stays per seat');

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
