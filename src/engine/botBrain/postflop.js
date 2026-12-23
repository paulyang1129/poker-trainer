// Decisions after the flop.
//
// The bot estimates its equity against each opponent's likely range (narrowed
// by what they've done), then scores its options the way a thinking player
// does: what checking is worth, what each bet size wins when they fold and
// when they call, what calling or raising a bet is worth against the pot odds.
// Its personality and mood then tilt those scores (aggressive bots like
// betting, sticky bots hate folding, trappy bots check monsters), and it picks
// with some randomness, so its play is mixed rather than scripted.

import { cardId } from './cards.js';
import { readHand } from './handRead.js';
import { estimateEquityDetailed } from './equity.js';
import { gauss, clamp, weightedPick } from './rng.js';
import { betOptions, sizeBias, finalizeTarget } from './sizing.js';

export function decidePostflop(sit, ctx, traits, rng, opts = {}) {
  const hole = sit.hole.map(cardId);
  const board = sit.board.map(cardId);
  const hr = readHand(hole, board);
  const opps = ctx.opponents;
  const n = Math.max(1, opps.length);
  const pot = Math.max(1, sit.pot);
  const streetBet = sit.streetBet || 0;
  const toCall = Math.max(0, sit.tableBet - streetBet);
  const bb = sit.bigBlind;
  const river = sit.street === 'river';

  const { equity, buckets } = estimateEquityDetailed({
    hole, board,
    opponents: opps.map(o => ({ width: o.width, line: o.line })),
    iterations: opts.iterations ?? 220, rng: opts.equityRng ?? rng,
  });

  const maxOpp = Math.max(0, ...opps.map(o => (o.stack || 0) + (o.streetBet || 0))) - streetBet;
  const eff = Math.max(0, Math.min(sit.stack, maxOpp));
  const spr = eff / pot;
  const realize = (ctx.inPosition ? 1 : 0.9) * (n > 1 ? 0.95 : 1);
  const dry = !hr.boardFlushThreat && !hr.boardStraightThreat;

  // Chance everyone folds to a bet (or raise) of `frac` × pot. Each opponent
  // folds the part of their likely range that can't stand the bet: air folds
  // to anything, weak pairs and draws to medium bets, medium hands to big ones.
  // Their own habits (folds a lot, or never folds) scale that.
  const foldOne = (o, i, frac, isRaise) => {
    const bk = buckets[i] && buckets[i].n ? buckets[i] : { monster: 0.08, strong: 0.17, medium: 0.25, weak: 0.15, draw: 0.1, air: 0.25 };
    const f = frac === 'allin' ? 2 : frac;
    const big = clamp((f - 0.33) / 0.9, 0, 1.2);          // 0 for 1/3 pot .. 1 for ~1.2× pot
    let fold = bk.air * (0.85 + 0.1 * big)
      + bk.weak * (0.3 + 0.55 * big)
      + bk.draw * (river ? 0.9 : 0.15 + 0.45 * big)
      + bk.medium * (isRaise ? 0.25 + 0.3 * big : 0.05 + 0.35 * big)
      + bk.strong * (isRaise ? 0.04 + 0.1 * big : 0.01 + 0.06 * big);
    fold *= clamp(o.read.foldToBet / 0.45, 0.5, 1.5);
    if (ctx.wasAggressor && !isRaise) fold *= 1.05;          // continuing as the aggressor is credible
    return clamp(fold, 0.01, 0.92);
  };
  const foldEq = (frac, isRaise = false) => opps.reduce((all, o, i) => all * foldOne(o, i, frac, isRaise), 1);
  // Our equity when called: the folds came from the bottom of their range.
  const eWhenCalled = (fe) => {
    if (fe >= 0.98) return equity;
    const eFold = Math.min(0.97, equity + 0.35);
    return clamp((equity - fe * eFold) / (1 - fe), 0, 1);
  };

  const bluffish = equity < 0.35;
  const T = 0.035 + traits.noise * 0.45;          // temperature: how "loose" the choice is
  const jitter = () => gauss(rng, traits.noise * 0.25);
  const options = [];

  // Slowplay: a trappy bot sometimes just checks or calls a monster, more on
  // dry boards and early streets where giving a free card costs little.
  if (hr.bucket === 'monster' && !river && equity > 0.75) {
    const pTrap = traits.trap * (dry ? 1.2 : 0.55) * (sit.street === 'flop' ? 1 : 0.6);
    if (rng() < pTrap) return { action: toCall > 0 ? 'call' : 'check', equity, why: 'slowplays a strong hand' };
  }

  if (toCall === 0) {
    // ── Check or bet ───────────────────────────────────────────────────────
    let checkU = (equity * pot * realize) / pot;
    if (!ctx.wasAggressor && sit.street !== 'flop' && hr.bucket === 'medium') checkU += 0.03; // pot control
    options.push({ kind: 'check', ev: equity * pot * realize, u: checkU + jitter() });

    for (const frac of betOptions(sit.street, spr)) {
      const b = frac === 'allin' ? eff : Math.min(eff, frac * pot);
      if (b <= 0) continue;
      const fe = foldEq(frac === 'allin' ? b / pot : frac);
      const ec = eWhenCalled(fe);
      let ev = fe * pot + (1 - fe) * (ec * (pot + 2 * b) * (river ? 1 : realize) - b);
      // Medium hands that bet can get raised off their equity.
      if (equity > 0.35 && equity < 0.65) ev -= 0.1 * b * avgAggr(opps);
      let u = ev / pot;
      u += (traits.aggression - 0.5) * 0.35;
      if (bluffish) u += (traits.bluff - 0.4) * 0.3 - (n - 1) * 0.06;
      if (ctx.wasAggressor && sit.street === 'flop') u += 0.04;              // c-bet habit
      if (hr.bucket === 'draw' && !river) u += 0.05 * traits.aggression;      // semi-bluff
      u += sizeBias(frac, traits, hr.strength);
      options.push({ kind: 'bet', frac, target: streetBet + b, ev, fe, u: u + jitter() });
    }
  } else {
    // ── Facing a bet: fold, call or raise ───────────────────────────────────
    const callAmt = Math.min(toCall, sit.stack);
    const allInCall = callAmt >= sit.stack;
    let implied = 0;
    if (!river && !allInCall && hr.outs >= 8) implied = (hr.outs / 46) * Math.min(eff - callAmt, pot) * 0.35;
    const callEv = equity * (pot + callAmt) * (allInCall || river ? 1 : realize) - callAmt + implied;
    const pressure = callAmt / pot;
    options.push({ kind: 'fold', ev: 0, u: (0.5 - traits.sticky) * 0.4 * Math.min(1.5, 0.4 + pressure) + jitter() });
    options.push({ kind: 'call', ev: callEv, u: callEv / pot + jitter() });

    if (!allInCall && (sit.raiseCount ?? 1) < 4) {
      const prevTop = sit.tableBet;
      for (const mult of [2.6, 3.4, 'allin']) {
        let target = mult === 'allin' ? streetBet + sit.stack : prevTop * mult;
        if (sit.minRaiseTo) target = Math.max(target, sit.minRaiseTo);
        target = Math.min(target, streetBet + sit.stack);
        if (target <= sit.tableBet) continue;
        const R = target - streetBet;
        const fe = foldEq(mult === 'allin' ? 'allin' : Math.max(0.5, (target - sit.tableBet) / pot), true);
        const ec = eWhenCalled(fe);
        let ev = fe * pot + (1 - fe) * (ec * (pot + R + (target - sit.tableBet)) - R);
        if (equity < 0.6) ev -= (1 - fe) * 0.2 * R * avgAggr(opps);   // may get re-raised off the hand
        let u = ev / pot;
        u += (traits.aggression - 0.5) * 0.3 - (traits.aggression < 0.35 ? 0.25 : 0); // passive players rarely raise
        if (bluffish) u += (traits.bluff - 0.45) * 0.25 - (n - 1) * 0.08;
        if (hr.bucket === 'draw' && !river) u += 0.06 * traits.aggression;     // semi-bluff raise
        // Raising with nothing to fall back on (no draw, no overcards) takes nerve.
        if (hr.bucket === 'air' && !river && !hr.backdoorFlush && !hr.overcards && !hr.gutshot) u -= 0.12;
        if ((sit.raiseCount ?? 1) >= 2 && equity < 0.75) u -= 0.15;            // re-re-raising light is rare
        if (mult === 'allin' && spr > 3) u -= 0.12;                             // big overshoves are rare
        options.push({ kind: 'raise', target, ev, fe, u: u + jitter() });
      }
    }
  }

  // Pick: softmax over utilities.
  const maxU = Math.max(...options.map(o => o.u));
  const weights = options.map(o => Math.exp((o.u - maxU) / T));
  const choice = options[weightedPick(rng, weights)];
  const why = describe(choice, hr, equity, ctx);
  if (opts.debug) opts.debug({ equity, bucket: hr.bucket, hand: hr, buckets, pot, realize, spr, options: options.map(o => ({ ...o, u: +o.u.toFixed(3) })) });

  if (choice.kind === 'check') return { action: 'check', equity, why };
  if (choice.kind === 'fold') return { action: 'fold', equity, why };
  if (choice.kind === 'call') return { action: 'call', equity, why };
  const target = finalizeTarget(choice.target, { streetBet, stack: sit.stack, minRaiseTo: sit.minRaiseTo, bigBlind: bb });
  if (target <= sit.tableBet) return { action: toCall > 0 ? 'call' : 'check', equity, why };
  return { action: 'raise', target, equity, why };
}

function avgAggr(opps) {
  if (!opps.length) return 0.4;
  return opps.reduce((s, o) => s + o.read.aggrFreq, 0) / opps.length;
}

function describe(choice, hr, equity, ctx) {
  const strong = equity >= 0.6;
  switch (choice.kind) {
    case 'check': return hr.bucket === 'monster' ? 'slowplays a strong hand' : strong ? 'checks to control the pot' : 'checks';
    case 'fold':  return 'folds, not getting the price';
    case 'call':  return hr.bucket === 'draw' ? 'calls with a draw' : strong ? 'calls with a good hand' : 'calls';
    case 'raise': return strong ? 'raises for value' : hr.bucket === 'draw' ? 'raises as a semi-bluff' : 'raises as a bluff';
    default:      return strong ? 'bets for value' : hr.bucket === 'draw' ? 'semi-bluffs' : ctx.wasAggressor ? 'continues as the aggressor' : 'bets as a bluff';
  }
}
