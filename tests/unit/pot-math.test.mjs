// Unit tests for the real side-pot helpers in src/engine/sidePots.js.
import { buildSidePots, uncalledExcess } from '../../src/engine/sidePots.js';

let fails = 0;
const eq = (name, got, want) => {
  if (got === want) console.log(`  ok   ${name}`);
  else { fails++; console.log(`  FAIL ${name}: got ${got}, want ${want}`); }
};
const total = pots => pots.reduce((s, p) => s + p.amount, 0);
const P = (id, investment, folded = false) => ({ id, investment, folded });

console.log('pot math');

// Soak find: you are the big blind (1,000), Blake is all-in for 887, Casey limps
// 1,000. You raise and Casey folds. Only the raise above Casey's 1,000 is uncalled.
eq('uncalled raise stops at a folded caller', uncalledExcess(5000, [887, 1000]), 4000);
eq('uncalled raise with no other bets', uncalledExcess(3000, [0, 0]), 3000);
eq('fully called bet has nothing uncalled', uncalledExcess(2000, [2000, 500]), 0);
{
  const pots = buildSidePots([P('you', 1000), P('blake', 887), P('casey', 1000, true)]);
  eq('soak hand: every chip is in a pot', total(pots), 2887);
  eq('soak hand: main pot', pots[0].amount, 2661);
  eq('soak hand: side pot goes to you', pots[1].eligible.map(p => p.id).join(), 'you');
}
// Dead money: a folded player put in more than every live player.
{
  const pots = buildSidePots([P('you', 500), P('bot', 500), P('folder', 2000, true)]);
  eq('folded overbet stays in the pot', total(pots), 3000);
  eq('dead money joins the pot below', pots.length, 1);
}
// Ordinary three-level side pots still add up.
{
  const pots = buildSidePots([P('a', 200), P('b', 500), P('c', 900), P('d', 900, true)]);
  eq('three levels add up', total(pots), 2500);
  eq('three levels: main pot', pots[0].amount, 800);
}
// Randomised: whatever the investments and folds, the pots hold every chip
// as long as someone is still in.
for (let n = 0; n < 2000; n++) {
  const k = 2 + Math.floor(Math.random() * 5);
  const ps = Array.from({ length: k }, (_, i) => P(`p${i}`, Math.floor(Math.random() * 5) * 250, Math.random() < 0.4));
  if (ps.every(p => p.folded)) ps[0].folded = false;
  const want = ps.reduce((s, p) => s + p.investment, 0);
  const got = total(buildSidePots(ps));
  if (got !== want) { fails++; console.log(`  FAIL random ${JSON.stringify(ps)}: ${got} vs ${want}`); break; }
}
console.log('  ok   2,000 random hands keep every chip');

if (fails) { console.log(`${fails} failed`); process.exit(1); }
