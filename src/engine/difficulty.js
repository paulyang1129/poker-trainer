// Trainer difficulty (Settings → Difficulty): which hands of a spot to deal.
// Each graded variant knows what every mistake gives up (v.costs, big blinds);
// the smallest of those is how clear the spot is.
//   clear: every wrong move costs at least 2.5 BB and nothing else is "close"
//   close: some wrong move costs under 1 BB, or another move is close
//   mid:   the rest
// Hand-written spots (no costs) are clear-cut lessons. Basics deals clear
// variants (and, on Mix, mostly preflop spots); Advanced deals close ones;
// Standard deals everything. Pure JS.
import { STACK_FILTERS, textureFits } from './situations.js';

export function variantLevel(v) {
  if (!v) return 'mid';
  if (!v.costs) return 'clear';
  const c = Object.values(v.costs).filter(x => Number.isFinite(x) && x > 0);
  const gap = c.length ? Math.min(...c) : 0;
  const closeOk = Array.isArray(v.ok) && v.ok.length > 0;
  if (gap >= 2.5 && !closeOk) return 'clear';
  if (gap < 1 || closeOk) return 'close';
  return 'mid';
}

const WANT = { basics: ['clear'], advanced: ['close'], standard: null };

const stackFits = (d, stack) => {
  const f = STACK_FILTERS.find(x => x.id === stack);
  return !f?.test || f.test(d?.effBB ?? d?.stackBB ?? 100);
};
const kindFits = (d, kind) => !kind || kind === 'any' || d?.kind === kind;

// Indices of the variants of a spot that suit the difficulty and the filters.
export function variantsFor(sit, difficulty, { stack = 'any', kind = 'any', texture = 'any' } = {}) {
  const want = WANT[difficulty];
  if (!want || !sit?.variants) return [];
  return sit.variants.map((v, i) => i).filter(i => {
    const v = sit.variants[i];
    const d = sit.depths?.[v.depth ?? 0];
    return want.includes(variantLevel(v)) && stackFits(d, stack) && kindFits(d, kind) && textureFits(v, texture);
  });
}

// A variant index for the deal, or undefined to let the deal pick as usual.
export function pickVariantFor(sit, difficulty, rng = Math.random, filters = {}) {
  const list = variantsFor(sit, difficulty, filters);
  return list.length ? list[Math.floor(rng() * list.length)] : undefined;
}

// Basics on Mix leans on preflop spots, where beginners start.
export function groupFor(group, difficulty, rng = Math.random) {
  return difficulty === 'basics' && group === 'mix' && rng() < 0.7 ? 'preflop' : group;
}
