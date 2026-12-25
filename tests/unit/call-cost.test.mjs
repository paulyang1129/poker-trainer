// A call is capped at your stack: src/engine/callCost.js.
import { callCost, winnablePot } from '../../src/engine/callCost.js';

let fails = 0;
const eq = (name, got, want) => {
  const g = JSON.stringify(got), w = JSON.stringify(want);
  if (g === w) console.log(`  ok   ${name}`);
  else { fails++; console.log(`  FAIL ${name}: got ${g}, want ${w}`); }
};

console.log('call cost');
// Paul's report: the opponent raises more than you have; Call shows your stack.
eq('raise bigger than your stack: call is your stack, all in',
  callCost(300_000, 1_000, 80_000), { toCall: 80_000, owed: 299_000, allIn: true });
eq('raise you can cover: full amount, not all in',
  callCost(6_000, 1_000, 80_000), { toCall: 5_000, owed: 5_000, allIn: false });
eq('call that uses exactly your stack is all in',
  callCost(6_000, 1_000, 5_000), { toCall: 5_000, owed: 5_000, allIn: true });
eq('nothing to call', callCost(1_000, 1_000, 5_000), { toCall: 0, owed: 0, allIn: false });
eq('no chips left: nothing to put in', callCost(6_000, 1_000, 0), { toCall: 0, owed: 5_000, allIn: true });
eq('missing values count as zero', callCost(undefined, undefined, undefined), { toCall: 0, owed: 0, allIn: false });

console.log('winnable pot');
// 10,000 from earlier streets, a bot bets 300,000 on this one, you have 80,000 behind:
// you can win the 10,000 plus 80,000 of the bet; the other 220,000 goes back to the bot.
eq('excess above your all-in is not yours to win',
  winnablePot(310_000, 0, 80_000, [300_000]), 90_000);
eq('bets you can cover all count', winnablePot(16_000, 0, 80_000, [6_000]), 16_000);
eq('multiway: each bettor above you loses the excess',
  winnablePot(10_000 + 300_000 + 200_000, 0, 50_000, [300_000, 200_000]), 110_000);
eq('your blind counts toward what you can match',
  winnablePot(301_500, 1_000, 79_000, [300_000, 500]), 81_500);

if (fails) { console.log(`\n${fails} failed`); process.exit(1); }
console.log('\nall call-cost tests passed');
