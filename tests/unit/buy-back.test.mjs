// Unit: buying back in after busting at a Bots cash table (buyBackRange in
// src/engine/botLevels.js) — the amount comes from the bank's reserve, between
// the table minimum (100 BB) and the table maximum (500 BB) or the reserve.
import { buyBackRange, BOT_LEVELS, minBuyIn, maxBuyIn } from '../../src/engine/botLevels.js';

let pass = 0, fail = 0;
const ok = (cond, name) => { if (cond) { pass++; console.log(`  ok   ${name}`); } else { fail++; console.log(`  FAIL ${name}`); } };

const beginner = BOT_LEVELS[0]; // 500/1,000: min 100,000, max 500,000

{
  const r = buyBackRange(900_000, beginner.bb, maxBuyIn(beginner), 200_000);
  ok(r.canBuy, 'a 900,000 reserve can buy back in at Beginner');
  ok(r.min === 100_000 && r.top === 500_000, 'range is 100,000 to the 500,000 table maximum');
  ok(r.start === 200_000, 'starts on the first buy-in (200,000)');
}
{
  const r = buyBackRange(250_000, beginner.bb, maxBuyIn(beginner), 500_000);
  ok(r.top === 250_000, 'top is the reserve when it is under the table maximum');
  ok(r.start === 250_000, 'a first buy-in above the reserve starts on the reserve');
}
{
  const r = buyBackRange(900_000, beginner.bb, maxBuyIn(beginner), 5_000);
  ok(r.start === 100_000, 'a wanted amount under the minimum starts on the minimum');
}
{
  const r = buyBackRange(100_000, beginner.bb, maxBuyIn(beginner));
  ok(r.canBuy && r.start === 100_000, 'exactly the minimum in the bank still buys back in');
}
{
  const r = buyBackRange(99_999, beginner.bb, maxBuyIn(beginner));
  ok(!r.canBuy, 'one chip short of the minimum cannot buy back in');
  ok(r.short === 1 && r.start === 0, 'says how far short the bank is');
}
{
  const r = buyBackRange(0, beginner.bb, Infinity);
  ok(!r.canBuy && r.short === 100_000, 'an empty reserve cannot buy back in');
}
{
  const r = buyBackRange(3_000_000, beginner.bb, Infinity, 3_000_000);
  ok(r.canBuy && r.top === 3_000_000 && r.start === 3_000_000, 'no table cap (automated browsers): the whole reserve');
}
{
  const r = buyBackRange(-50, beginner.bb, maxBuyIn(beginner));
  ok(!r.canBuy && r.top === 0, 'a negative reserve counts as empty');
}
for (const L of BOT_LEVELS) {
  const r = buyBackRange(minBuyIn(L) * 10, L.bb, maxBuyIn(L), minBuyIn(L));
  ok(r.min === minBuyIn(L) && r.top === maxBuyIn(L) && r.start === minBuyIn(L), `${L.id}: range follows the level's buy-ins`);
}

console.log(`${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
