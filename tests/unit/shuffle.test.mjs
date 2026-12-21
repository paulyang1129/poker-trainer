// Shuffle check — run with: node tests/unit/shuffle.test.mjs
// Deals 100,000 decks with createDeck() and checks that every card lands in each
// of the first 9 positions (2 hole cards for the player, 2 for one opponent,
// 5 board cards) about 1/52 of the time, and that no card shows up twice.
import { createDeck } from '../../src/engine/gtoLogic.js';

const N = 100_000, POS = 9;
const counts = Array.from({ length: POS }, () => new Map());
let dupes = 0;
for (let n = 0; n < N; n++) {
  const deck = createDeck();
  if (new Set(deck.map(c => c.rank + c.suit)).size !== 52) dupes++;
  for (let p = 0; p < POS; p++) {
    const k = deck[p].rank + deck[p].suit;
    counts[p].set(k, (counts[p].get(k) || 0) + 1);
  }
}
const expected = N / 52;
// Binomial sd ≈ sqrt(N p (1-p)) ≈ 43.4. 468 cells are checked, so allow 6 sd
// (a fair shuffle trips that about once in a million runs).
const tol = 6 * Math.sqrt(N * (1 / 52) * (51 / 52));
let worst = 0, failed = 0;
for (let p = 0; p < POS; p++) {
  if (counts[p].size !== 52) { console.log(`  ✗ position ${p}: only ${counts[p].size} different cards`); failed++; }
  for (const [k, c] of counts[p]) {
    const d = Math.abs(c - expected);
    worst = Math.max(worst, d);
    if (d > tol) { console.log(`  ✗ position ${p}: ${k} seen ${c} times (expected ~${expected.toFixed(0)})`); failed++; }
  }
}
if (dupes) { console.log(`  ✗ ${dupes} decks had a repeated card`); failed++; }
console.log(`Shuffle: ${N.toLocaleString()} decks, worst deviation ${worst.toFixed(0)} (allowed ${tol.toFixed(0)}) — ${failed ? 'FAIL' : 'ok'}`);
if (failed) process.exit(1);
