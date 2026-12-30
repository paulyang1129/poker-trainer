/**
 * audit-rules.test.mjs — full audit (Dec 30): the poker rules, checked against
 * an independent reference written here from the rules themselves.
 *
 *   R1  Hand rankings, kickers, ties and the wheel: every evaluator the app has
 *       (handEvaluator.evaluateBestHand, gtoLogic.compareHands, botBrain scoreIds)
 *       orders 60,000 random seven-card hands the same as the reference.
 *   R2  Fixed cases: wheel < six-high straight, steel wheel, kicker plays,
 *       board plays (tie), counterfeited two pair, flush over straight, etc.
 *   R3  Side pots: random multi-way all-ins, folded money stays in, totals add up.
 *   R4  Split pots and odd chips: odd chips go one at a time from left of the button.
 *   R5  Uncalled bets come back.
 *
 * Run: node tests/unit/audit-rules.test.mjs
 */
import assert from 'node:assert/strict';
import { evaluateBestHand } from '../../src/engine/handEvaluator.js';
import { compareHands } from '../../src/engine/gtoLogic.js';
import { scoreIds, cardId } from '../../src/engine/botBrain/cards.js';
import { buildSidePots, splitPot, uncalledExcess, pickWinners } from '../../src/engine/sidePots.js';

let passed = 0, failed = 0;
const t = (name, fn) => {
  try { fn(); passed++; console.log(`  ok   ${name}`); }
  catch (e) { failed++; console.log(`  FAIL ${name}\n       ${e.message}`); }
};

// ── Reference evaluator, from the rules ──────────────────────────────────────
const RV = { 2: 2, 3: 3, 4: 4, 5: 5, 6: 6, 7: 7, 8: 8, 9: 9, T: 10, J: 11, Q: 12, K: 13, A: 14 };
const RANKS = Object.keys(RV), SUITS = ['s', 'h', 'd', 'c'];
const DECK = RANKS.flatMap(rank => SUITS.map(suit => ({ rank, suit })));
// A comparable key for exactly five cards: [category, ...tie-break values].
function key5(h) {
  const v = h.map(c => RV[c.rank]).sort((a, b) => b - a);
  const flush = h.every(c => c.suit === h[0].suit);
  const uniq = [...new Set(v)];
  let straightHigh = 0;
  if (uniq.length === 5 && v[0] - v[4] === 4) straightHigh = v[0];
  if (uniq.length === 5 && v.join() === '14,5,4,3,2') straightHigh = 5;   // the wheel
  const count = {}; v.forEach(x => { count[x] = (count[x] || 0) + 1; });
  const groups = Object.entries(count).map(([x, c]) => [c, +x]).sort((a, b) => b[0] - a[0] || b[1] - a[1]);
  const byGroup = groups.map(g => g[1]);
  const shape = groups.map(g => g[0]).join('');
  if (straightHigh && flush) return [8, straightHigh];
  if (shape === '41') return [7, ...byGroup];
  if (shape === '32') return [6, ...byGroup];
  if (flush) return [5, ...v];
  if (straightHigh) return [4, straightHigh];
  if (shape === '311') return [3, ...byGroup];
  if (shape === '221') return [2, ...byGroup];
  if (shape === '2111') return [1, ...byGroup];
  return [0, ...v];
}
const cmpKey = (a, b) => { for (let i = 0; i < Math.max(a.length, b.length); i++) { const d = (a[i] ?? 0) - (b[i] ?? 0); if (d) return Math.sign(d); } return 0; };
function best7(cards) {
  let best = null;
  for (let a = 0; a < 7; a++) for (let b = a + 1; b < 7; b++) {
    const k = key5(cards.filter((_, i) => i !== a && i !== b));
    if (!best || cmpKey(k, best) > 0) best = k;
  }
  return best;
}
// Seeded random numbers, so a failure can be replayed.
function rng(seed) { let s = seed >>> 0; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 2 ** 32; }; }
function deal(r, n) { const d = DECK.slice(); for (let i = 0; i < n; i++) { const j = i + Math.floor(r() * (d.length - i)); [d[i], d[j]] = [d[j], d[i]]; } return d.slice(0, n); }
const C = s => ({ rank: s[0], suit: s[1] });
const H = s => s.split(' ').map(C);
const evalKey = cards => { const e = evaluateBestHand(cards); return e.tiebreak; };
const sgnCompare = r => (r === 'win' ? 1 : r === 'lose' ? -1 : 0);

// ── R1 ──────────────────────────────────────────────────────────────────────
t('R1 every evaluator orders 60,000 random hand pairs like the reference', () => {
  const r = rng(20261230);
  let bad = [];
  for (let i = 0; i < 60_000 && bad.length < 3; i++) {
    const d = deal(r, 9);
    const board = d.slice(4), a = [...d.slice(0, 2), ...board], b = [...d.slice(2, 4), ...board];
    const want = cmpKey(best7(a), best7(b));
    const viaEval = cmpKey(evalKey(a), evalKey(b));
    const viaGto = sgnCompare(compareHands(a, b));
    const viaIds = Math.sign(scoreIds(a.map(cardId)) - scoreIds(b.map(cardId)));
    if (viaEval !== want || viaGto !== want || viaIds !== want) bad.push({ a: a.map(c => c.rank + c.suit).join(' '), b: b.map(c => c.rank + c.suit).join(' '), want, viaEval, viaGto, viaIds });
  }
  assert.deepEqual(bad, []);
});
t('R1 the category name matches the reference for 20,000 random hands', () => {
  const r = rng(7);
  const NAMES = ['High Card', 'One Pair', 'Two Pair', 'Three of a Kind', 'Straight', 'Flush', 'Full House', 'Four of a Kind', 'Straight Flush'];
  for (let i = 0; i < 20_000; i++) {
    const h = deal(r, 7);
    const k = best7(h), e = evaluateBestHand(h);
    const name = k[0] === 8 && k[1] === 14 ? 'Royal Flush' : NAMES[k[0]];
    assert.equal(e.name, name, h.map(c => c.rank + c.suit).join(' '));
  }
});

// ── R2 ──────────────────────────────────────────────────────────────────────
const vs = (a, b, board) => compareHands([...H(a), ...H(board)], [...H(b), ...H(board)]);
t('R2 the wheel is the lowest straight; a six-high straight beats it', () => {
  assert.equal(vs('Ah 2c', '6d 2s', '3h 4d 5c Kd 9s'), 'lose');
  assert.equal(evaluateBestHand(H('Ah 2c 3h 4d 5c Kd 9s')).desc, '5-high straight');
});
t('R2 a steel wheel is a straight flush, under a six-high straight flush', () => {
  assert.equal(evaluateBestHand(H('Ah 2h 3h 4h 5h Kd 9s')).name, 'Straight Flush');
  assert.equal(vs('Ah 2c', '6h 2s', '2h 3h 4h 5h Kd'), 'lose');
});
t('R2 kickers decide, and the board can play for both (a tie)', () => {
  assert.equal(vs('Ah Kc', 'As Qd', 'Ad 7c 5h 3s 2d'), 'win');            // ace, king kicker
  assert.equal(vs('Ah 2c', 'As 3d', 'Ad Kc Qh Js 9d'), 'split');          // A A K Q J for both
  assert.equal(vs('2h 3c', '4s 5d', 'Ad Kc Qh Js 9d'), 'split');          // board plays
});
t('R2 a counterfeited two pair loses to the board\'s higher pair + kicker', () => {
  // 3s3? board pairs 9s and 8s: 33 has 9-9-8-8-A? no: board A gives the kicker to both.
  assert.equal(vs('3h 3c', 'Ks 2d', '9h 9c 8h 8s Qd'), 'lose');           // 99 88 K beats 99 88 Q
});
t('R2 flush over straight, full house over flush, quads over full house', () => {
  assert.equal(vs('2h 3h', 'Ts Jd', '7h 8h 9c Qh Kd'), 'win');
  assert.equal(vs('Qs Qd', 'Ah 2h', 'Qh 7h 7c 3h Kd'), 'win');
  assert.equal(vs('7s 7d', 'Qs Qd', 'Qh 7h 7c 3h Kd'), 'win');
});
t('R2 two players with the same flush ranks split; higher fifth flush card wins', () => {
  assert.equal(vs('2c 3d', '4c 5d', 'Ah Kh 9h 7h 3h'), 'split');
  assert.equal(vs('Th 2c', '8h 2d', 'Ah Kh 9h 7h 3s'), 'win');
});

// ── R3 ──────────────────────────────────────────────────────────────────────
t('R3 side pots: 5,000 random multi-way all-ins add up and go to the right players', () => {
  const r = rng(99);
  for (let i = 0; i < 5_000; i++) {
    const n = 2 + Math.floor(r() * 7);
    const ps = Array.from({ length: n }, (_, k) => ({ id: k, investment: Math.floor(r() * 6) * 1000 + Math.floor(r() * 3) * 7, folded: r() < 0.3 }));
    if (ps.every(p => p.folded)) ps[0].folded = false;
    const pots = buildSidePots(ps);
    const total = ps.reduce((s, p) => s + p.investment, 0);
    const inPots = pots.reduce((s, p) => s + p.amount, 0);
    assert.equal(inPots, total, `pot total ${inPots} vs invested ${total}: ${JSON.stringify(ps)}`);
    for (const p of pots) {
      assert.ok(p.eligible.length > 0);
      assert.ok(p.eligible.every(q => !q.folded), 'a folded player can\'t win a pot');
    }
    // A pot a player can win holds at most what each player put in up to that
    // player's own level (plus dead money from folds), never more.
    for (const q of ps.filter(p => !p.folded)) {
      const reach = pots.filter(p => p.eligible.includes(q)).reduce((s, p) => s + p.amount, 0);
      const matched = ps.reduce((s, o) => s + Math.min(o.investment, q.investment), 0);
      const deadAbove = ps.filter(o => o.folded && o.investment > q.investment)
        .reduce((s, o) => s + (o.investment - q.investment), 0);
      assert.ok(reach <= matched + deadAbove, `player ${q.id} could win ${reach}, matched ${matched}`);
    }
  }
});
t('R3 a short all-in can\'t win more than it matched', () => {
  const ps = [{ id: 'short', investment: 500, folded: false }, { id: 'a', investment: 2000, folded: false }, { id: 'b', investment: 2000, folded: false }];
  const pots = buildSidePots(ps);
  assert.equal(pots[0].amount, 1500);
  assert.deepEqual(pots[0].eligible.map(p => p.id), ['short', 'a', 'b']);
  assert.equal(pots[1].amount, 3000);
  assert.deepEqual(pots[1].eligible.map(p => p.id), ['a', 'b']);
});
t('R3 folded money above every live player stays in the pot', () => {
  const ps = [{ id: 'x', investment: 3000, folded: true }, { id: 'a', investment: 1000, folded: false }, { id: 'b', investment: 1000, folded: false }];
  const pots = buildSidePots(ps);
  assert.equal(pots.reduce((s, p) => s + p.amount, 0), 5000);
});

// ── R4 ──────────────────────────────────────────────────────────────────────
t('R4 odd chips go one at a time from the first seat left of the button', () => {
  assert.deepEqual(splitPot(101, ['a', 'b']), [51, 50]);
  // order: b sits first left of the button, then c, then a
  const order = w => ({ b: 0, c: 1, a: 2 })[w];
  assert.deepEqual(splitPot(1001, ['a', 'b', 'c'], order), [333, 334, 334]);
  assert.deepEqual(splitPot(1000, ['a', 'b', 'c'], order), [333, 334, 333]);
  for (let amt = 0; amt < 200; amt++) for (let n = 1; n <= 6; n++) {
    const s = splitPot(amt, Array.from({ length: n }, (_, i) => i));
    assert.equal(s.reduce((x, y) => x + y, 0), amt);
    assert.ok(Math.max(...s) - Math.min(...s) <= 1);
  }
});
t('R4 three-way tie: everyone tied shares', () => {
  const eligible = ['a', 'b', 'c'];
  assert.deepEqual(pickWinners(eligible, () => 'split'), ['a', 'b', 'c']);
});

// ── R5 ──────────────────────────────────────────────────────────────────────
t('R5 the uncalled part of a bet comes back', () => {
  assert.equal(uncalledExcess(10_000, [2_500, 0]), 7_500);
  assert.equal(uncalledExcess(2_500, [10_000]), 0);
  assert.equal(uncalledExcess(5_000, [5_000, 1_000]), 0);
});

console.log(`\naudit-rules: ${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
