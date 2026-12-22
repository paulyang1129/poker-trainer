// Unit: the chip shop (src/engine/chipShop.js) and chip codes
// (src/platform/chipCode.js): packages match level buy-ins, each comes back
// after its wait, the refill tops the bank up to 1M, and a code is checked
// against its salted hash (a test code here; the real one isn't in the repo).
import {
  CHIP_PACKAGES, REFILL_TO, claimPackage, canClaim, nextClaimAt, refillAmount, fmtWait, shortAmount,
} from '../../src/engine/chipShop.js';
import { BOT_LEVELS, minBuyIn } from '../../src/engine/botLevels.js';
import { checkChipCode, hashCode } from '../../src/platform/chipCode.js';

let pass = 0, fail = 0;
const ok = (cond, name) => { if (cond) { pass++; console.log(`  ok   ${name}`); } else { fail++; console.log(`  FAIL ${name}`); } };
const HOUR = 3_600_000;

ok(CHIP_PACKAGES.map(p => p.chips).join() === '100000,500000,2000000', 'packages are 100K, 500K and 2M');
ok(CHIP_PACKAGES.every((p, i) => p.chips === minBuyIn(BOT_LEVELS[i])), 'each package is one level\'s buy-in');
ok(CHIP_PACKAGES.map(p => p.waitMs / HOUR).join() === '1,4,24', 'waits are 1h, 4h and 24h');

const [small, , large] = CHIP_PACKAGES;
const t0 = 1_700_000_000_000;
ok(canClaim(small, {}, t0), 'a package never claimed is ready');
const c1 = claimPackage(1_000_000, small, {}, t0);
ok(c1.bank === 1_100_000 && c1.claims.beginner === t0, 'claiming adds its chips and remembers when');
ok(claimPackage(c1.bank, small, c1.claims, t0 + HOUR - 1) === null, 'not again before the wait ends');
ok(claimPackage(c1.bank, small, c1.claims, t0 + HOUR)?.bank === 1_200_000, 'again once the wait ends');
ok(canClaim(large, c1.claims, t0), 'packages wait separately');
ok(nextClaimAt(small, c1.claims) === t0 + HOUR, 'next claim time');

ok(refillAmount(250_000) === 750_000, 'refill tops a 250K bank up to 1M');
ok(refillAmount(REFILL_TO) === 0 && refillAmount(5_000_000) === 0, 'no refill at or above 1M');

ok(fmtWait(30_000) === '30s' && fmtWait(45 * 60_000) === '45m' && fmtWait(3 * HOUR + 12 * 60_000) === '3h 12m' && fmtWait(24 * HOUR) === '24h', 'wait labels');
ok(shortAmount(100_000) === '100K' && shortAmount(2_000_000) === '2M' && shortAmount(1e12) === '1T', 'short amounts');

// Codes: checked against a salted PBKDF2 hash, trimmed and case-insensitive.
const testCode = { salt: '00112233445566778899aabbccddeeff', iterations: 1000 };
testCode.hash = await hashCode('letmein', testCode.salt, testCode.iterations);
ok(testCode.hash === 'df48451a9e309db7ec143b6e6e3c23a6854b0399c29acc8876cc5e28c13e6a48', 'hash matches Node\'s PBKDF2');
ok(await checkChipCode('letmein', testCode), 'the right code is accepted');
ok(await checkChipCode('  LetMeIn ', testCode), 'spaces and capitals don\'t matter');
ok(!(await checkChipCode('letmeout', testCode)), 'a wrong code is refused');
ok(!(await checkChipCode('', testCode)), 'an empty code is refused');
ok(!(await checkChipCode('letmein')), 'the test code is not the app\'s code');

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
