// Card helpers for the bot brain: a fast 7-card evaluator (used thousands of
// times per decision by the equity simulation) and a starting-hand ranking.
// Kept self-contained so the brain can be moved or tested on its own.

export const RANKS = ['2', '3', '4', '5', '6', '7', '8', '9', 'T', 'J', 'Q', 'K', 'A'];
export const SUITS = ['s', 'h', 'd', 'c'];
export const RV = { '2': 2, '3': 3, '4': 4, '5': 5, '6': 6, '7': 7, '8': 8, '9': 9, T: 10, J: 11, Q: 12, K: 13, A: 14 };

// Cards as small ints: value 2..14 and suit 0..3 → id = (v - 2) * 4 + s.
export const cardId = c => (RV[c.rank] - 2) * 4 + SUITS.indexOf(c.suit);
export const idVal  = id => (id >> 2) + 2;
export const idSuit = id => id & 3;
export const fullDeckIds = () => Array.from({ length: 52 }, (_, i) => i);

// Hand categories, same numbering as handEvaluator.js (royal folded into 8).
export const CAT = { HIGH: 0, PAIR: 1, TWO_PAIR: 2, TRIPS: 3, STRAIGHT: 4, FLUSH: 5, BOAT: 6, QUADS: 7, STRAIGHT_FLUSH: 8 };

// Highest straight in a 15-bit rank mask (bit v set for value v; ace also at 1).
function straightHigh(mask) {
  for (let hi = 14; hi >= 5; hi--) {
    const need = 0b11111 << (hi - 4);
    if ((mask & need) === need) return hi;
  }
  return 0;
}

// Score 5–7 card ids. Higher is better; equal means a split. Encoded as
// category * 15^5 + up to five tiebreak values in base 15.
export function scoreIds(ids) {
  const cnt = new Array(15).fill(0);
  const suitCnt = [0, 0, 0, 0];
  const suitMask = [0, 0, 0, 0];
  let mask = 0;
  for (const id of ids) {
    const v = idVal(id), s = idSuit(id);
    cnt[v]++; suitCnt[s]++;
    suitMask[s] |= 1 << v;
    mask |= 1 << v;
  }
  if (mask & (1 << 14)) mask |= 2;
  const enc = (cat, ks) => {
    let x = cat;
    for (let i = 0; i < 5; i++) x = x * 15 + (ks[i] || 0);
    return x;
  };
  // Flush / straight flush
  for (let s = 0; s < 4; s++) {
    if (suitCnt[s] >= 5) {
      let m = suitMask[s];
      if (m & (1 << 14)) m |= 2;
      const sf = straightHigh(m);
      if (sf) return enc(CAT.STRAIGHT_FLUSH, [sf]);
      const ks = [];
      for (let v = 14; v >= 2 && ks.length < 5; v--) if (suitMask[s] & (1 << v)) ks.push(v);
      // A flush beats quads/boats only if none present; check those first below.
      const flushScore = enc(CAT.FLUSH, ks);
      const other = scoreNoFlush(cnt, mask, enc);
      return Math.max(flushScore, other);
    }
  }
  return scoreNoFlush(cnt, mask, enc);
}

function scoreNoFlush(cnt, mask, enc) {
  const quads = [], trips = [], pairs = [], singles = [];
  for (let v = 14; v >= 2; v--) {
    if (cnt[v] === 4) quads.push(v);
    else if (cnt[v] === 3) trips.push(v);
    else if (cnt[v] === 2) pairs.push(v);
    else if (cnt[v] === 1) singles.push(v);
  }
  if (quads.length) {
    const kick = Math.max(trips[0] || 0, pairs[0] || 0, singles[0] || 0);
    return enc(CAT.QUADS, [quads[0], kick]);
  }
  if (trips.length && (trips.length > 1 || pairs.length)) {
    const pairPart = Math.max(trips[1] || 0, pairs[0] || 0);
    return enc(CAT.BOAT, [trips[0], pairPart]);
  }
  const st = straightHigh(mask);
  if (st) return enc(CAT.STRAIGHT, [st]);
  if (trips.length) return enc(CAT.TRIPS, [trips[0], ...singles.slice(0, 2)]);
  if (pairs.length >= 2) {
    const kick = Math.max(pairs[2] || 0, singles[0] || 0);
    return enc(CAT.TWO_PAIR, [pairs[0], pairs[1], kick]);
  }
  if (pairs.length) return enc(CAT.PAIR, [pairs[0], ...singles.slice(0, 3)]);
  return enc(CAT.HIGH, singles.slice(0, 5));
}

export const scoreCategory = score => Math.floor(score / 759375); // 15^5

// ── Starting hands ───────────────────────────────────────────────────────────
// 169 classes like 'AKs', 'T9o', '77'. Strength = Chen formula (a long-used
// rule of thumb that values high cards, pairs, suitedness and connectedness the
// way players do), lightly blended with raw high-card value to break ties.

export function handClass(c1, c2) {
  const a = typeof c1 === 'number' ? idVal(c1) : RV[c1.rank];
  const b = typeof c2 === 'number' ? idVal(c2) : RV[c2.rank];
  const s1 = typeof c1 === 'number' ? idSuit(c1) : c1.suit;
  const s2 = typeof c2 === 'number' ? idSuit(c2) : c2.suit;
  const hi = Math.max(a, b), lo = Math.min(a, b);
  const ch = v => RANKS[v - 2];
  if (hi === lo) return ch(hi) + ch(lo);
  return ch(hi) + ch(lo) + (s1 === s2 ? 's' : 'o');
}

function chen(hi, lo, suited) {
  const base = { 14: 10, 13: 8, 12: 7, 11: 6 }[hi] ?? hi / 2;
  // Pairs: Chen doubles the card value (min 5). Small pairs get a nudge up because
  // players value them for set-mining more than raw Chen suggests.
  if (hi === lo) return hi >= 11 ? base * 2 : Math.max(6.5, base * 2 + 1);
  let s = base;
  if (suited) s += 2;
  const gap = hi - lo - 1;
  s -= gap === 0 ? 0 : gap === 1 ? 1 : gap === 2 ? 2 : gap === 3 ? 4 : 5;
  if (gap <= 1 && hi < 12) s += 1;
  return s;
}

// Percentile of each class: 0 = best hand (AA), 1 = worst, weighted by combos,
// so "top 20%" means the best 20% of all 1,326 starting combos.
export const HAND_PERCENTILE = (() => {
  const list = [];
  for (let hi = 14; hi >= 2; hi--) {
    for (let lo = hi; lo >= 2; lo--) {
      const ch = v => RANKS[v - 2];
      if (hi === lo) list.push({ k: ch(hi) + ch(lo), s: chen(hi, lo, false), n: 6, hi, lo });
      else {
        list.push({ k: ch(hi) + ch(lo) + 's', s: chen(hi, lo, true), n: 4, hi, lo });
        list.push({ k: ch(hi) + ch(lo) + 'o', s: chen(hi, lo, false), n: 12, hi, lo });
      }
    }
  }
  list.sort((x, y) => (y.s - x.s) || (y.hi + y.lo * 0.5) - (x.hi + x.lo * 0.5) || (x.n - y.n));
  const out = {};
  let acc = 0;
  for (const h of list) { out[h.k] = (acc + h.n / 2) / 1326; acc += h.n; }
  return out;
})();

export const handPercentile = (c1, c2) => HAND_PERCENTILE[handClass(c1, c2)];
