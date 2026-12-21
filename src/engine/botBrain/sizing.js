// Bet sizes that look like a person chose them.

import { clamp } from './rng.js';

// Round to amounts people actually bet: half big blinds when small, whole big
// blinds in the middle, five big blinds when huge.
export function humanRound(amount, bb) {
  const unit = amount < 10 * bb ? bb / 2 : amount < 60 * bb ? bb : 5 * bb;
  return Math.max(unit, Math.round(amount / unit) * unit);
}

// Clamp a target street bet to what's legal and turn near-all-ins into all-ins.
export function finalizeTarget(target, { streetBet = 0, stack, minRaiseTo, bigBlind }) {
  const max = streetBet + stack;
  let t = humanRound(target, bigBlind);
  if (minRaiseTo) t = Math.max(t, minRaiseTo);
  if (t >= max * 0.88) t = max;          // don't leave a sliver behind
  return Math.min(t, max);
}

// Postflop bet size options as pot fractions for this spot. The caller scores
// each option; personality and hand type nudge the scores (sizeBias).
export function betOptions(street, spr) {
  const opts = [0.33, 0.5, 0.75, 1.0];
  if (street !== 'flop') opts.push(1.35);
  if (spr < 1.6) opts.push('allin');
  return opts;
}

// How much this bot likes a size, from its sizing habit and (for bots with a
// "tell") how strong it is: small with medium hands, big with monsters.
export function sizeBias(frac, traits, strength) {
  const f = frac === 'allin' ? 2 : frac;
  const big = clamp((f - 0.6) / 0.6, -1, 1.5);
  let bias = 0.05 * traits.sizing * big;
  if (traits.sizeTell > 0) {
    const want = strength >= 0.8 ? 1 : strength >= 0.5 ? -0.6 : 0;
    bias += 0.06 * traits.sizeTell * want * big;
  }
  return bias;
}
