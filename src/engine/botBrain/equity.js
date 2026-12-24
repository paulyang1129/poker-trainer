// Equity by simulation: deal the opponents hands that fit what they've done
// (their likely ranges), run out the board, and count how often we win.
//
// opponents: [{ width, line }]
//   width — share of starting hands they'd have played this way preflop
//           (0.05 = only the best 5%, 1 = any two cards)
//   line  — what they've done after the flop this hand:
//           { bets, calls, checks, bluffiness } (bluffiness 0..1 from reads)

import { idVal, scoreIds, handClass, HAND_PERCENTILE } from './cards.js';
import { readHand } from './handRead.js';

// Percentile lookup for every pair of card ids (filled once).
const PCT = (() => {
  const t = new Float32Array(52 * 52);
  for (let a = 0; a < 52; a++) for (let b = 0; b < 52; b++) {
    if (a !== b) t[a * 52 + b] = HAND_PERCENTILE[handClass(a, b)];
  }
  return t;
})();
export const pctOf = (a, b) => PCT[a * 52 + b];

// All 1,326 starting combos, best first, so a narrow range can be sampled
// directly instead of by rejecting random hands.
const COMBOS = (() => {
  const list = [];
  for (let a = 0; a < 52; a++) for (let b = a + 1; b < 52; b++) list.push([a, b, PCT[a * 52 + b]]);
  list.sort((x, y) => x[2] - y[2]);
  return list;
})();
const edgeOf = width => Math.max(0.006, width * 0.12);
function comboLimit(width) {
  if (width >= 1) return COMBOS.length;
  const top = Math.min(1, width + 3 * edgeOf(width));
  let lo = 0, hi = COMBOS.length;
  while (lo < hi) { const m = (lo + hi) >> 1; if (COMBOS[m][2] <= top) lo = m + 1; else hi = m; }
  return Math.max(1, lo);
}

// How likely a hand in this bucket is to take the line the opponent took.
export function lineWeight(bucket, line) {
  if (!line) return 1;
  const b = line.bluffiness ?? 0.3;
  if (line.bets >= 1) {
    const w = { monster: 1, strong: 0.9, medium: 0.5, draw: 0.6, weak: 0.15 + 0.4 * b, air: 0.08 + 0.45 * b }[bucket];
    if (line.bets >= 2) {
      const k = { monster: 1, strong: 0.85, medium: 0.55, draw: 0.6, weak: 0.4 + 0.5 * b, air: 0.4 + 0.5 * b }[bucket];
      return w * k;
    }
    return w;
  }
  if (line.calls >= 1) return { monster: 0.55, strong: 0.9, medium: 1, draw: 0.9, weak: 0.55, air: 0.15 }[bucket];
  if (line.checks >= 1) return { monster: 0.4, strong: 0.65, medium: 0.9, draw: 0.85, weak: 1, air: 1 }[bucket];
  return 1;
}

function preflopWeight(pct, width) {
  if (width >= 1) return 1;
  // Soft edge so ranges aren't hard walls; narrower ranges get a sharper edge.
  const x = (width - pct) / edgeOf(width);
  return 1 / (1 + Math.exp(-x));
}

// One hand for an opponent, drawn the way the equity sampler draws them: from
// the top `width` of starting hands with a soft edge, weighted toward hands
// that would take their line on this board. used: Uint8Array(52) of dealt ids.
// Returns [id, id] or null.
export function sampleRangeHand({ width = 1, line = null } = {}, used, board, rng, tries = 400) {
  const limit = comboLimit(width);
  let fallback = null;
  for (let t = 0; t < tries; t++) {
    const [a, b, pct] = COMBOS[Math.floor(rng() * limit)];
    if (used[a] || used[b]) continue;
    fallback = fallback || [a, b];
    let w = preflopWeight(pct, width);
    if (w > 0.02 && board.length && line) w *= lineWeight(readHand([a, b], board).bucket, line);
    if (rng() < w) return [a, b];
  }
  return fallback;
}

export function estimateEquity(args) {
  return estimateEquityDetailed(args).equity;
}

// Same, plus how each opponent's likely holdings split into hand types
// (monster/strong/medium/weak/draw/air), which drives how often they'd fold.
export function estimateEquityDetailed({ hole, board, opponents, iterations = 220, rng = Math.random }) {
  const buckets = opponents.map(() => ({ monster: 0, strong: 0, medium: 0, weak: 0, draw: 0, air: 0, n: 0 }));
  if (!opponents.length) return { equity: 1, buckets };
  const used = new Uint8Array(52);
  hole.forEach(id => { used[id] = 1; });
  board.forEach(id => { used[id] = 1; });
  const free = [];
  for (let i = 0; i < 52; i++) if (!used[i]) free.push(i);
  const need = 5 - board.length;
  let total = 0;
  const live = new Uint8Array(52);
  const limits = opponents.map(op => comboLimit(op.width ?? 1));

  for (let it = 0; it < iterations; it++) {
    live.fill(0);
    const take = () => {
      for (;;) {
        const id = free[Math.floor(rng() * free.length)];
        if (!live[id]) { live[id] = 1; return id; }
      }
    };
    const oppHands = [];
    for (let oi = 0; oi < opponents.length; oi++) {
      const op = opponents[oi];
      const limit = limits[oi];
      let pick = null, fallback = null;
      for (let tries = 0; tries < 120; tries++) {
        const [a, b, pct] = COMBOS[Math.floor(rng() * limit)];
        if (used[a] || used[b] || live[a] || live[b]) continue;
        fallback = fallback || [a, b];
        let w = preflopWeight(pct, op.width ?? 1);
        let bucket = null;
        if (w > 0.02 && board.length) {
          bucket = readHand([a, b], board).bucket;
          if (op.line) w *= lineWeight(bucket, op.line);
        }
        if (rng() < w) { pick = [a, b]; if (bucket) { buckets[oi][bucket]++; buckets[oi].n++; } break; }
      }
      pick = pick || fallback;
      if (!pick) { pick = [take(), take()]; } else { live[pick[0]] = 1; live[pick[1]] = 1; }
      oppHands.push(pick);
    }
    const runout = [...board];
    for (let i = 0; i < need; i++) runout.push(take());
    const mine = scoreIds([...hole, ...runout]);
    let best = -1, ties = 0, iWin = true;
    for (const h of oppHands) {
      const s = scoreIds([...h, ...runout]);
      if (s > mine) { iWin = false; break; }
      if (s === mine) ties++;
      if (s > best) best = s;
    }
    if (iWin) total += 1 / (1 + ties);
  }
  for (const b of buckets) {
    if (!b.n) continue;
    for (const k of ['monster', 'strong', 'medium', 'weak', 'draw', 'air']) b[k] /= b.n;
  }
  return { equity: total / iterations, buckets };
}

export { idVal };
