// Unit: bet-sizing advice in hand reviews — suggested sizes per spot and how a
// player's own size is judged.
import { suggestBetSize, judgeBetSize } from '../../src/engine/betSizing.js';
import { evaluateDecision } from '../../src/engine/decisionAnalyzer.js';

let pass = 0, fail = 0;
const ok = (cond, name) => { if (cond) { pass++; console.log(`  ok   ${name}`); } else { fail++; console.log(`  FAIL ${name}`); } };
const c = (rank, suit) => ({ rank, suit });

// Preflop opens and re-raises
ok(suggestBetSize({ street: 'preflop', tableBet: 1000, inPosition: false }).to === 3000, 'open: 3 big blinds out of position');
ok(suggestBetSize({ street: 'preflop', tableBet: 1000, inPosition: true }).to === 2500, 'open: 2.5 big blinds on the button');
ok(suggestBetSize({ street: 'preflop', tableBet: 3000, inPosition: true }).to === 9000, '3-bet: 3x in position');
ok(suggestBetSize({ street: 'preflop', tableBet: 3000, inPosition: false }).to === 10500, '3-bet: 3.5x out of position');

// Postflop bets by hand strength and board
ok(suggestBetSize({ street: 'flop', pot: 6000, score: 3, isWet: true }).label === '¾ pot', 'strong hand on wet board: 3/4 pot');
ok(suggestBetSize({ street: 'flop', pot: 6000, score: 3, isWet: false }).label === '⅔ pot', 'strong hand on dry board: 2/3 pot');
ok(suggestBetSize({ street: 'turn', pot: 6000, score: 1 }).to === 3000, 'one pair: half pot');
ok(suggestBetSize({ street: 'flop', pot: 6000, score: 0, drawEq: 0.3 }).label === '⅔ pot', 'semi-bluff draw: 2/3 pot');
ok(suggestBetSize({ street: 'flop', pot: 6000, tableBet: 2000, isWet: true }).to === 6000, 'raise vs bet on wet board: 3x');

// Short stack: commit means all in
const short = suggestBetSize({ street: 'flop', pot: 20000, score: 3, isWet: true, stack: 18000 });
ok(short.allIn && short.to === 18000, 'size that commits most of the stack becomes all in');

// Judging the player's size
const s = { to: 3000, label: '3 big blinds' };
ok(judgeBetSize(3000, s).verdict === 'good', 'same size: good');
ok(judgeBetSize(2000, s).verdict === 'small', 'min-raise: small');
ok(judgeBetSize(9000, s).verdict === 'big', 'triple: big');

// Wired into the decision analyzer
const aa = [c('A', 's'), c('A', 'h')];
const pre = evaluateDecision('preflop', 'raise', aa, [], 'SB', { pot: 1500, toCall: 500, tableBet: 1000, raiseTo: 2000, stack: 100000 });
ok(pre.sizing && pre.sizing.to === 3000 && pre.sizing.yours.verdict === 'small', 'AA min-raise preflop: suggests 3BB, says the size was small');
const called = evaluateDecision('preflop', 'call', aa, [], 'SB', { pot: 1500, toCall: 500, tableBet: 1000, stack: 100000 });
ok(called.sizing && !called.sizing.yours, 'calling AA: still shows the raise size to use');
const trash = evaluateDecision('preflop', 'fold', [c('7', 's'), c('2', 'h')], [], 'SB', { pot: 1500, toCall: 500 });
ok(trash.sizing === null, 'no sizing when raising is not right');

// Folding where calling or raising were both fine still says what to raise to.
{
  const fold = evaluateDecision('flop', 'fold', [c('J', 'S'), c('K', 'C')], [c('4', 'D'), c('Q', 'H'), c('Q', 'D')], 'BTN', { pot: 2000, toCall: 1000, tableBet: 1000, stack: 99000 });
  ok(!fold.correctActions.includes('raise') || (fold.sizing && fold.sizing.verb === 'Raise'), 'fold where raise was one right play: raise size shown');
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
