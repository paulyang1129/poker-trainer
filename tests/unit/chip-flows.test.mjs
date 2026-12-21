// Unit: chipFlows records every seat's chip movement and the nets add to zero.
import { initHandRecord, recordAction, finalizeHandRecord } from '../../src/engine/handHistory.js';

let pass = 0, fail = 0;
const ok = (cond, name) => { if (cond) { pass++; console.log(`  ok   ${name}`); } else { fail++; console.log(`  FAIL ${name}`); } };

const r = initHandRecord({
  handNum: 1, timestamp: 0, playerPosition: 'SB', blinds: { sb: 500, bb: 1000 },
  startingStacks: { player: 100000, bots: [{ id: 0, name: 'Alex', chips: 100000, position: 'BB' }, { id: 1, name: 'Blake', chips: 100000, position: 'BTN' }] },
  playerHoleCards: [],
});
recordAction(r, { actor: 'player', action: 'blind', amount: 500, street: 'preflop' });
recordAction(r, { actor: '0', action: 'blind', amount: 1000, street: 'preflop' });
recordAction(r, { actor: '1', action: 'raise', amount: 3000, street: 'preflop' });
recordAction(r, { actor: 'player', action: 'fold', amount: 0, street: 'preflop' });
recordAction(r, { actor: '0', action: 'call', amount: 2000, street: 'preflop' });
recordAction(r, { actor: '0', action: 'check', amount: 0, street: 'flop' });
recordAction(r, { actor: '1', action: 'bet', amount: 4000, street: 'flop' });
recordAction(r, { actor: '0', action: 'fold', amount: 0, street: 'flop' });
finalizeHandRecord(r, { pot: 10500, won: false, message: 'Blake wins!', playerNet: -500, board: [],
  endStacks: { player: 99500, bots: [{ id: 0, chips: 97000 }, { id: 1, chips: 103500 }] } });

const by = Object.fromEntries(r.players.map(p => [p.name, p]));
ok(r.players.length === 3, 'one entry per seat, bots included');
ok(by.You.putIn === 500 && by.You.net === -500 && by.You.foldedOn === 'preflop', 'you: blind lost, folded preflop');
ok(by.Alex.put.preflop === 3000 && by.Alex.put.flop === 0 && by.Alex.net === -3000 && by.Alex.foldedOn === 'flop', 'Alex: per-street amounts and fold street');
ok(by.Blake.putIn === 7000 && by.Blake.got === 10500 && by.Blake.net === 3500, 'Blake: pot and uncalled bet come back');
ok(r.players.reduce((n, p) => n + p.net, 0) === 0, 'nets add up to zero');
ok(by.Alex.position === 'BB' && by.You.position === 'SB', 'positions kept');

console.log(`${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
