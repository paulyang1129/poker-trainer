// Unit: big hands are wins or losses of at least BIG_HAND_BB big blinds.
import { BIG_HAND_BB, bigHandKind, netInBigBlinds } from '../../src/engine/handHistory.js';

let pass = 0, fail = 0;
const ok = (cond, name) => { if (cond) { pass++; console.log(`  ok   ${name}`); } else { fail++; console.log(`  FAIL ${name}`); } };

const rec = (playerNet, bb = 1000) => ({ blinds: { sb: bb / 2, bb }, result: { playerNet } });

ok(BIG_HAND_BB === 20, 'threshold is 20 big blinds');
ok(bigHandKind(rec(20_000)) === 'win', 'won exactly 20 BB is a big win');
ok(bigHandKind(rec(-20_000)) === 'loss', 'lost exactly 20 BB is a big loss');
ok(bigHandKind(rec(19_999)) === null, 'just under 20 BB is not big');
ok(bigHandKind(rec(-500)) === null, 'lost small blind is not big');
ok(bigHandKind(rec(0)) === null, 'split / zero is not big');
ok(bigHandKind(rec(2_000, 100)) === 'win', 'uses the hand\'s own big blind');
ok(bigHandKind({ result: { playerNet: 25_000 } }) === 'win', 'falls back to 1000 when blinds are missing');
ok(bigHandKind(null) === null && bigHandKind({}) === null, 'missing records are not big');
ok(netInBigBlinds(rec(-32_500)) === -32.5, 'net in big blinds');

console.log(`${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
