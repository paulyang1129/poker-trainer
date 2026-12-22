// Preflop decisions. Hand strength is a percentile (0 = aces, 1 = 7-2 offsuit);
// each spot sets a range width from position, the action so far, stack depth
// and the bot's dials, and hands near the edge of a range are played some of
// the time (mixed), not all-or-nothing.

import { handPercentile, cardId } from './cards.js';
import { sigmoid, clamp } from './rng.js';
import { baseOpenWidth, PREFLOP_ORDER } from './context.js';
import { estimateEquity } from './equity.js';
import { finalizeTarget } from './sizing.js';

const isSpeculative = (h1, h2) => {
  const a = h1.rank, b = h2.rank;
  const RV = { 2: 2, 3: 3, 4: 4, 5: 5, 6: 6, 7: 7, 8: 8, 9: 9, T: 10, J: 11, Q: 12, K: 13, A: 14 };
  const hi = Math.max(RV[a], RV[b]), lo = Math.min(RV[a], RV[b]);
  if (hi === lo) return hi <= 9;
  return h1.suit === h2.suit && hi - lo <= 2 && hi <= 11;
};
const isBluffCandidate = (h1, h2) => {
  if (h1.suit !== h2.suit) return false;
  const RV = { 2: 2, 3: 3, 4: 4, 5: 5, 6: 6, 7: 7, 8: 8, 9: 9, T: 10, J: 11, Q: 12, K: 13, A: 14 };
  const hi = Math.max(RV[h1.rank], RV[h2.rank]), lo = Math.min(RV[h1.rank], RV[h2.rank]);
  return (hi === 14 && lo <= 5) || (hi - lo === 1 && lo >= 4 && hi <= 10) || (hi === 13 && lo >= 9);
};

export function decidePreflop(sit, ctx, traits, rng, opts = {}) {
  const bb = sit.bigBlind;
  const [h1, h2] = sit.hole;
  const pct = handPercentile(h1, h2);
  const toCall = Math.max(0, sit.tableBet - (sit.streetBet || 0));
  const stackTotal = sit.stack + (sit.streetBet || 0);
  const stackBB = stackTotal / bb;
  const posIdx = PREFLOP_ORDER.indexOf(sit.position);
  const behind = posIdx >= 0 ? PREFLOP_ORDER.length - 1 - posIdx : 2;
  const playersBehind = Math.min(behind, Math.max(0, (sit.numPlayers || 6) - 1));
  const looseScale = Math.pow(traits.vpip / 0.25, 0.9);
  const edge = 0.02 + traits.noise * 0.12;
  // Hands well inside a range are always played; only the edge is mixed.
  const play = (width) => pct <= width * 0.4 || rng() < sigmoid(width - pct, edge * Math.max(0.4, Math.min(1.5, width / 0.2)));
  const raiseTo = (target, why) => ({ action: 'raise', target: finalizeTarget(target, { ...sit, bigBlind: bb }), why });
  const fold = (why) => (toCall > 0 ? { action: 'fold', why } : { action: 'check', why });
  const call = (why) => (toCall > 0 ? { action: 'call', why } : { action: 'check', why });
  const allIn = (why) => ({ action: 'raise', target: stackTotal, why });
  const isBlind = sit.position === 'SB' || sit.position === 'BB';
  const ip = !isBlind;

  // ── Short stack: push or fold ─────────────────────────────────────────────
  if (traits.pushFold && ctx.raises <= 1) {
    if (ctx.raises === 0) {
      const w = clamp(baseOpenWidth(playersBehind, sit.numPlayers) * looseScale * (1 + (13 - stackBB) / 16), 0.04, 0.9);
      if (sit.position === 'BB' && toCall === 0) return play(w * 0.6) ? allIn('short stack shove from the big blind') : call('short stack checks');
      return play(w) ? allIn('short stack shove') : fold('short stack folds');
    }
    // Facing a raise: shove over it or call if it already commits us.
    const eq = callEquity(sit, ctx, rng, opts);
    const potOdds = toCall / (sit.pot + toCall);
    if (pct <= 0.1 * (0.7 + traits.threeBet) || eq > potOdds + 0.12) return allIn('short stack re-shove');
    return fold('short stack folds to a raise');
  }

  // ── Unopened pot ─────────────────────────────────────────────────────────
  if (ctx.raises === 0) {
    // Big blind with only limps (or a walk): check, or raise the limpers.
    if (toCall === 0) {
      const w = 0.07 * (0.6 + traits.aggression) * (ctx.limpers ? 1 : 0.6) * looseScale;
      if (ctx.limpers && play(w)) return raiseTo((3.5 + ctx.limpers) * bb, 'raises the limpers from the big blind');
      return call('checks the option');
    }
    let width = clamp(baseOpenWidth(playersBehind, sit.numPlayers) * looseScale, 0.03, 0.95);
    if (ctx.limpers) width *= 0.8;
    if (!play(width)) {
      // Passive players complete the small blind or limp behind with junk-ish hands.
      if (traits.pfr < 0.55 && rng() < (1 - traits.pfr) * 0.5 && pct < width * 1.6) return call('limps along');
      if (sit.position === 'SB' && traits.pfr < 0.6 && pct < 0.7 && rng() < 0.45) return call('completes the small blind');
      return fold('folds a hand outside its range');
    }
    // In range: raise or limp?
    const pRaise = clamp(traits.pfr + (pct < width * 0.4 ? 0.25 : 0) - (isSpeculative(h1, h2) ? 0.3 * (1 - traits.pfr) : 0), 0.05, 0.99);
    if (rng() >= pRaise) {
      if (traits.pfr >= 0.65 && !ctx.limpers && sit.position !== 'SB') return fold('folds rather than limp');
      return call(ctx.limpers ? 'limps behind' : 'limps in');
    }
    let size = (sit.numPlayers === 2 ? 2.5 : posIdx <= 1 ? 3 : sit.position === 'SB' ? 3 : rng() < 0.5 ? 2.5 : 3);
    size += ctx.limpers;
    size *= 1 + 0.25 * traits.sizing + 0.3 * traits.tilt;
    return raiseTo(size * bb, ctx.limpers ? 'raises to isolate the limpers' : 'opens');
  }

  // ── Facing a raise (or more) ─────────────────────────────────────────────
  const raiser = ctx.opponents.find(o => o.id === ctx.preflopAggressor) || ctx.opponents[0];
  const raiserWidth = raiser ? raiser.width : 0.2;
  const raiseBB = sit.tableBet / bb;
  const potOdds = toCall / (sit.pot + toCall);
  const callsAllIn = toCall >= sit.stack;
  const bigCommit = toCall >= 0.33 * sit.stack;

  // Big decisions (all-in or close) use equity against the raiser's range.
  if (callsAllIn || bigCommit) {
    const eq = callEquity(sit, ctx, rng, opts);
    const need = potOdds - 0.06 * (traits.sticky - 0.5) - 0.05 * traits.tilt;
    if (eq > need + 0.08 && pct <= raiserWidth * 0.45 && !callsAllIn) return allIn('moves all-in for value');
    if (eq > need) return call('calls, getting the right price');
    return fold('folds to a big bet');
  }

  if (ctx.raises === 1) {
    const callers = ctx.opponents.filter(o => o.preLine === 'call').length;
    const sizeAdj = clamp(3 / Math.max(2, raiseBB), 0.45, 1.15);
    const value3 = clamp(raiserWidth * 0.17 * (0.55 + traits.threeBet), 0.015, 0.13) * (callers ? 1.15 : 1);
    let callW = raiserWidth * (0.1 + 0.6 * looseScale) * sizeAdj + 0.1 * traits.sticky * looseScale * sizeAdj;
    if (sit.position === 'BB') callW += 0.1 * looseScale * sizeAdj; // already has a big blind in
    if (sit.position === 'SB') callW *= 0.7;                      // out of position, no discount
    if (stackBB > 80 && isSpeculative(h1, h2)) callW *= 1.25;     // set-mining / suited connectors
    callW = clamp(callW, 0.03, 0.85);

    if (play(value3)) return raiseTo(threeBetSize(sit.tableBet, ip, callers, traits), callers ? 'squeezes' : '3-bets for value');
    if (isBluffCandidate(h1, h2) && pct > value3 && rng() < traits.threeBet * traits.bluff * 0.4 * (callers ? 0.4 : 1)) {
      return raiseTo(threeBetSize(sit.tableBet, ip, callers, traits), '3-bets as a bluff');
    }
    // Aggressive players also 3-bet light with any decent hand now and then.
    if (traits.threeBet > 0.5 && pct < 0.45 && rng() < (traits.threeBet - 0.5) * traits.bluff * 0.4 * (callers ? 0.5 : 1)) {
      return raiseTo(threeBetSize(sit.tableBet, ip, callers, traits), '3-bets light');
    }
    if (play(callW)) return call(sit.position === 'BB' ? 'defends the big blind' : 'calls the raise');
    return fold('folds to the raise');
  }

  // Facing a 3-bet, 4-bet or more.
  const iRaised = ctx.myPre === 'open' || ctx.myPre === '3bet';
  const aggrWidth = raiserWidth;
  if (ctx.raises === 2) {
    const value4 = clamp(aggrWidth * 0.3 * (0.6 + traits.threeBet), 0.012, 0.06);
    const contW = iRaised ? aggrWidth * (0.5 + 0.4 * traits.sticky) : aggrWidth * 0.35;
    if (play(value4)) return raiseTo(Math.round(sit.tableBet * (2.2 + 0.2 * traits.sizing)), '4-bets');
    if (iRaised && isBluffCandidate(h1, h2) && rng() < traits.threeBet * traits.bluff * 0.1) return raiseTo(Math.round(sit.tableBet * 2.2), '4-bets as a bluff');
    if (play(clamp(contW, 0.015, 0.3))) return call('calls the 3-bet');
    return fold('folds to the 3-bet');
  }
  // 4-bet or more: only the very top continues.
  const jamW = clamp(0.018 * (0.7 + traits.threeBet) + 0.02 * traits.tilt, 0.01, 0.06);
  if (play(jamW)) return allIn('moves all-in over the 4-bet');
  if (play(jamW * 1.8)) return call('calls the 4-bet');
  return fold('folds to the 4-bet');
}

function threeBetSize(raise, ip, callers, traits) {
  return raise * ((ip ? 3 : 3.6) + callers + 0.4 * traits.sizing + 0.3 * traits.tilt);
}

function callEquity(sit, ctx, rng, opts) {
  const opponents = ctx.opponents.map(o => ({ width: o.preLine ? o.width : Math.min(1, o.width * 1.5) }));
  return estimateEquity({
    hole: sit.hole.map(cardId), board: [], opponents,
    iterations: opts.iterations ?? 220, rng: opts.equityRng ?? rng,
  });
}
