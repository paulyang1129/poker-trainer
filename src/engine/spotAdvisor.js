// Spot advisor: the right move in a hand set up in the Evaluator.
//
// It asks the same brain the bots use (botBrain/), playing as the app's solid
// regular (the 'gto' archetype) with every random choice taken out:
//   • Before the flop, the regular's ranges decide: which hands open from each
//     seat, which call or 3-bet a raise of this size, which call an all-in at
//     this price. Hands are ranked by percentile (0 = aces, 1 = 7-2 offsuit),
//     and a hand plays when it is inside the range. Big calls (all-ins and
//     calls of a third of the stack or more) compare equity against the
//     raiser's likely range with the pot odds.
//   • After the flop, every option is scored: check, bets of a third, half,
//     three quarters and the whole pot (bigger on later streets, all in with a
//     short stack), fold, call, and raises. Each score is the chips the move is
//     expected to win, from equity against each opponent's likely range (what
//     they did narrows it), how often a bet makes them fold, and what's left
//     when they call. The best score is the right move.
//
// Opponents are typical players (the reads a bot starts with before it has
// seen anyone play). Stacks, the number of players, positions, the action and
// the cards all change the answer.
//
// Pure: no React, window or storage. Seeded randomness only, so the same spot
// always gets the same answer.

import { buildSpot, BOARD_COUNT, postflopOrder, fmtBB } from './spotBuilder.js';
import { ARCHETYPES, effectiveTraits } from './botBrain/profile.js';
import { buildContext } from './botBrain/context.js';
import { decidePreflop } from './botBrain/preflop.js';
import { decidePostflop } from './botBrain/postflop.js';
import { estimateEquity } from './botBrain/equity.js';
import { seededRng } from './botBrain/rng.js';
import { cardId, scoreIds, handClass, HAND_PERCENTILE, RANKS as BRAIN_RANKS } from './botBrain/cards.js';
import { startingHandName } from './handNames.js';
import { winnablePot } from './callCost.js';
import { allInRangeWidth } from './shoveRange.js';
const handName = (a, b) => startingHandName([a, b]);

// The brain works in chips; 100 chips to the big blind keeps its rounding
// (half big blinds for small bets, whole ones in the middle) exact.
const BB = 100;

// The brain knows six-handed seat names; longer tables map onto them.
const BRAIN_POS = { UTG: 'UTG', 'UTG+1': 'UTG', 'UTG+2': 'UTG', MP: 'MP', HJ: 'MP', CO: 'CO', BTN: 'BTN', SB: 'SB', BB: 'BB' };

const TRAITS = ARCHETYPES.gto;
const HALF = () => 0.5;   // every mixed choice falls on the side of its range edge

const key = c => (c ? `${c.rank}${c.suit}` : '');
// Only the board dealt by this decision's street counts: turn and river cards
// typed in later must not change the advice for a flop decision (Review grades
// each decision with the whole board entered, and the live grade saw less).
function seedOf(setup, spot) {
  const shown = (setup.board || []).slice(0, BOARD_COUNT[spot.street] ?? 0);
  const s = JSON.stringify([setup.players, setup.hero, spot.log.length, spot.pot, (setup.heroCards || []).map(key), shown.map(key), spot.log.map(m => m.pos + m.act + m.to)]);
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}

// Why the advisor can't answer yet, or null when it can.
export function adviceBlocker(setup, spot = buildSpot(setup)) {
  if (spot.done) return spot.done === 'folded' ? 'The hand is over: everyone else folded.' : 'No decisions are left: the rest of the board just runs out.';
  if (spot.toAct !== setup.hero) return `Enter ${spot.toAct}'s move first. Your turn comes after.`;
  const hole = (setup.heroCards || []).filter(Boolean);
  if (hole.length < 2) return 'Pick your two cards.';
  const need = BOARD_COUNT[spot.street];
  const board = (setup.board || []).slice(0, need).filter(Boolean);
  if (board.length < need) return `Pick the ${spot.street === 'flop' ? 'three flop cards' : spot.street === 'turn' ? 'turn card' : 'river card'}.`;
  return null;
}

// The part of the pot the hero can still win: chips other players have in on
// this street above the most the hero can match (streetBet + stack) go back to
// them or into a side pot without the hero, so they are not part of the price.
function heroPot(setup, spot) {
  const hero = spot.players.find(p => p.pos === setup.hero);
  return winnablePot(spot.pot, hero.streetBet, hero.stack, spot.players.filter(p => p.pos !== setup.hero).map(p => p.streetBet));
}

// The situation the brain sees, built from the replayed hand. A bet bigger
// than the hero's stack is seen at the hero's level (all a call can match),
// with the rest taken out of the pot.
function situationFor(setup, spot, hole = setup.heroCards) {
  const hero = spot.players.find(p => p.pos === setup.hero);
  const level = hero.streetBet + hero.stack;
  const need = BOARD_COUNT[spot.street];
  const history = [];
  if (spot.n === 2) history.push({ street: 'preflop', id: 'BTN', action: 'post', total: Math.round(spot.sb * BB) });
  else history.push({ street: 'preflop', id: 'SB', action: 'post', total: Math.round(spot.sb * BB) });
  history.push({ street: 'preflop', id: 'BB', action: 'post', total: BB });
  let top = 1;
  let street = 'preflop';
  for (const m of spot.log) {
    if (m.street !== street) { street = m.street; top = 0; }
    let action = m.act;
    if (m.act === 'raise') action = top === 0 && street !== 'preflop' ? 'bet' : 'raise';
    history.push({ street: m.street, id: m.pos, action, total: Math.round(m.to * BB) });
    if (m.to > top) top = m.to;
  }
  // Before the flop only players who've put chips in by choice (or checked
  // their option) are ranges to beat; the rest are still to act and are
  // covered by how wide the regular opens with players behind.
  const actedPre = new Set(spot.log.filter(m => m.street === 'preflop' && m.act !== 'fold').map(m => m.pos));
  const opponents = spot.players
    .filter(p => p.pos !== setup.hero && !p.folded && (spot.street !== 'preflop' || actedPre.has(p.pos)))
    .map(p => ({ id: p.pos, stack: Math.round(p.stack * BB), streetBet: Math.round(p.streetBet * BB), position: BRAIN_POS[p.pos], folded: false }));
  const order = postflopOrder(spot.n);
  const live = spot.players.filter(p => !p.folded && p.pos !== setup.hero);
  const inPosition = live.every(p => order.indexOf(p.pos) < order.indexOf(setup.hero));
  const raiseCount = spot.log.filter(m => m.street === spot.street && m.act === 'raise').length;
  return {
    street: spot.street, hole, board: (setup.board || []).slice(0, need),
    bigBlind: BB, pot: Math.round(heroPot(setup, spot) * BB), tableBet: Math.round(Math.min(spot.tableBet, level) * BB),
    streetBet: Math.round(hero.streetBet * BB), stack: Math.round(hero.stack * BB),
    minRaiseTo: Math.round(spot.options.minTo * BB), raiseCount,
    position: BRAIN_POS[setup.hero], numPlayers: spot.n, selfId: setup.hero,
    opponents, history, inPosition,
  };
}

// The answer for the hero's decision. Returns null when adviceBlocker says no.
// {
//   street, best: { act, to?, label }, options: [{ act, to?, label, value (BB), best, why? }],
//   equity, potOdds (or null), pot, toCall, effective (BB), spr, inPosition,
//   hand: { name, percentile } (preflop) | { read } (postflop),
//   opponents: [{ pos, range (share of hands), story }],
//   reasons: [sentences], chart? (preflop: move for every starting hand), method
// }
export function adviseSpot(setup, { iterations = 4000 } = {}) {
  const spot = buildSpot(setup);
  if (adviceBlocker(setup, spot)) return null;
  const sit = situationFor(setup, spot);
  const hero = spot.players.find(p => p.pos === setup.hero);
  const traits = effectiveTraits(TRAITS, {}, (sit.stack + sit.streetBet) / BB);
  const ctx = buildContext(sit, traits, null);
  // A re-raise all in before the flop is as wide as the stack is short: a 12 BB
  // re-shove is a third of hands, not the few percent of a deep 3-bet.
  if (spot.street === 'preflop') {
    for (const o of ctx.opponents) {
      const p = spot.players.find(q => q.pos === o.id);
      if (p?.allIn && (o.preLine === '3bet' || o.preLine === '4bet')) o.width = Math.max(o.width, allInRangeWidth(p.invested));
    }
  }
  const rng = seededRng(seedOf(setup, spot));
  const toCall = spot.options.toCall;
  const winPot = heroPot(setup, spot);      // the pot a call can win (no unmatched excess)
  const potOdds = toCall > 0 ? toCall / (winPot + toCall) : null;
  const effective = Math.min(hero.stack + hero.streetBet,
    Math.max(0, ...spot.players.filter(p => p.pos !== setup.hero && !p.folded).map(p => p.stack + p.streetBet)));
  const opponents = ctx.opponents.map(o => ({ pos: o.id, range: o.width, story: storyOf(o, spot) }));
  const base = {
    street: spot.street, pot: winPot, toCall, potOdds, effective,
    // The biggest raise (all in), or null when raising isn't allowed.
    maxRaiseTo: spot.options.canRaise ? spot.options.maxTo : null,
    spr: spot.street === 'preflop' ? null : effective / Math.max(0.5, winPot),
    inPosition: sit.inPosition, opponents, players: spot.n,
    // Who could have shown cards: everyone still in (before the flop, those who've acted).
    liveOpponents: spot.street === 'preflop' ? opponents.map(o => o.pos) : spot.players.filter(p => p.pos !== setup.hero && !p.folded).map(p => p.pos),
    method: 'The app’s solid regular, with no randomness, against typical players. Equity comes from '
      + `${iterations.toLocaleString('en-US')} simulated run-outs against the ranges their actions point to.`,
  };
  return spot.street === 'preflop'
    ? preflopAdvice(setup, spot, sit, ctx, traits, rng, base, iterations)
    : postflopAdvice(setup, spot, sit, ctx, traits, rng, base, iterations);
}

// ── Preflop ─────────────────────────────────────────────────────────────────

// Calling ends the betting when the call puts us all in, or when everyone
// still in the hand is already all in: then the move is pure pot odds.
function callIsFinal(spot, heroPos) {
  if (spot.options.canCheck) return false;
  if (spot.options.callAllIn) return true;
  return spot.players.filter(p => p.pos !== heroPos && !p.folded).every(p => p.allIn);
}

function facingRanges(ctx) {
  return ctx.opponents.filter(o => o.preLine && o.preLine !== 'check').map(o => ({ width: o.width }));
}

function preflopMove(sit, ctx, traits, rng, iterations, final) {
  if (final) {
    const eq = estimateEquity({ hole: sit.hole.map(cardId), board: [], opponents: facingRanges(ctx), iterations, rng });
    const toCall = (sit.tableBet - sit.streetBet);
    const need = toCall / (sit.pot + toCall);
    return eq > need
      ? { action: 'call', why: 'calls: the hand has the equity the price needs', equity: eq }
      : { action: 'fold', why: 'folds: the hand is short of the equity the price needs', equity: eq };
  }
  return decidePreflop(sit, ctx, traits, HALF, { equityRng: rng, iterations });
}

function moveOf(d, spot, heroPos) {
  const hero = spot.players.find(p => p.pos === heroPos);
  if (d.action === 'fold') return { act: 'fold' };
  if (d.action === 'check') return { act: 'check' };
  if (d.action === 'call') return { act: 'call' };
  let to = Math.round((d.target / BB) * 10) / 10;
  to = Math.max(spot.options.minTo, Math.min(spot.options.maxTo, to));
  if (!spot.options.canRaise) return { act: spot.options.canCheck ? 'check' : 'call' };
  return { act: 'raise', to, allIn: to >= hero.stack + hero.streetBet - 1e-9 };
}

export function moveLabel(m, spot) {
  if (m.act === 'fold') return 'Fold';
  if (m.act === 'check') return 'Check';
  if (m.act === 'call') return spot.options.callAllIn ? `Call all in (${fmtBB(spot.options.toCall)} BB)` : `Call ${fmtBB(spot.options.toCall)} BB`;
  if (m.allIn) return `All in (${fmtBB(m.to)} BB)`;
  return `${spot.tableBet === 0 ? 'Bet' : 'Raise to'} ${fmtBB(m.to)} BB`;
}

function preflopAdvice(setup, spot, sit, ctx, traits, rng, base, iterations) {
  const [h1, h2] = setup.heroCards;
  const final = callIsFinal(spot, setup.hero);
  const d = preflopMove(sit, ctx, traits, rng, iterations, final);
  const best = moveOf(d, spot, setup.hero);
  best.label = moveLabel(best, spot);
  const pct = HAND_PERCENTILE[handClass(h1, h2)];
  const facing = facingRanges(ctx);
  const equity = d.equity ?? (facing.length
    ? estimateEquity({ hole: [cardId(h1), cardId(h2)], board: [], opponents: facing, iterations, rng })
    : null);
  const chart = preflopChart(sit, ctx, traits, spot, setup.hero, Math.min(400, iterations), final);
  const cls = handClass(h1, h2);
  const reasons = [];
  reasons.push(`${handName(h1, h2)} is in the top ${pctText(pct)} of starting hands.`);
  for (const o of base.opponents) reasons.push(`${o.pos} ${o.story}.`);
  if (potOddsLine(base)) reasons.push(potOddsLine(base, equity));
  const mix = chart.counts;
  const actWord = { raise: 'raises', call: 'calls', fold: 'folds', check: 'checks' };
  const parts = ['raise', 'call', 'check', 'fold'].filter(a => mix[a] >= 0.005).map(a => `${actWord[a]} ${Math.round(mix[a] * 100)}%`);
  reasons.push(`Across every starting hand, a solid player in your seat ${joinWords(parts)} of them here.`);
  if (final && equity != null) {
    reasons.push(`Calling ends the betting, so only the price matters: ${equity > base.potOdds ? 'your equity is enough, so calling wins chips in the long run' : 'your equity falls short, so calling loses chips in the long run'}.`);
  } else if (d.why) reasons.push(`With this hand the regular ${d.why}.`);
  const options = preflopOptions(spot, best, chart, cls);
  if (final && equity != null) {
    // Pure pot odds: the call's value is exact (share of the final pot minus the call).
    const call = spot.options.toCall;
    for (const o of options) {
      if (o.act === 'fold') o.value = 0;
      if (o.act === 'call') o.value = equity * (base.pot + call) - call;
    }
    const b = options.find(o => o.best), f = options.find(o => o.act === 'fold'), cl = options.find(o => o.act === 'call');
    if (b && f && cl) { const other = b === f ? cl : f; other.loss = Math.abs(cl.value); other.close = other.loss <= closeLoss(base.pot); }
  }
  return { ...base, equity, best, options, hand: { name: handName(h1, h2), percentile: pct, cls }, chart, reasons };
}

// Every legal move, marked best / close (a neighbouring hand plays it) / not.
function preflopOptions(spot, best, chart, cls) {
  const o = spot.options;
  const moves = [];
  moves.push(o.canCheck ? { act: 'check' } : { act: 'fold' });
  if (!o.canCheck) moves.push({ act: 'call' });
  if (o.canRaise) {
    const raiseMove = best.act === 'raise' ? best : { act: 'raise', to: defaultRaise(spot) };
    raiseMove.allIn = raiseMove.to >= o.maxTo - 1e-9;
    moves.push(raiseMove);
  }
  const near = chart.near(cls);
  return moves.map(m => ({
    ...m, label: moveLabel(m, spot),
    best: m.act === best.act,
    close: m.act !== best.act && near.has(m.act === 'check' ? 'check' : m.act),
  }));
}

function defaultRaise(spot) {
  const o = spot.options;
  const to = spot.tableBet <= 1 ? 3 : spot.tableBet * 3;
  return Math.max(o.minTo, Math.min(o.maxTo, Math.round(to * 2) / 2));
}

// The regular's move with every starting hand in this spot (169 classes).
function preflopChart(sit, ctx, traits, spot, heroPos, iterations, final) {
  const RV = BRAIN_RANKS;
  const cells = {};
  const jams = {};    // hands whose raise is all in (the Charts tool calls it Jam)
  const counts = { raise: 0, call: 0, check: 0, fold: 0 };
  const rng = seededRng(7);
  for (let i = RV.length - 1; i >= 0; i--) {
    for (let j = RV.length - 1; j >= 0; j--) {
      const hi = RV[Math.max(i, j)], lo = RV[Math.min(i, j)];
      const suited = i < j;          // above the diagonal (row lower than column index) = suited
      const pair = i === j;
      const c1 = { rank: hi, suit: 's' };
      const c2 = { rank: lo, suit: pair ? 'h' : suited ? 's' : 'h' };
      const cls = handClass(c1, c2);
      if (cells[cls]) continue;
      const d = preflopMove({ ...sit, hole: [c1, c2] }, ctx, traits, rng, iterations, final);
      const m = moveOf(d, spot, heroPos);
      cells[cls] = m.act;
      if (m.allIn) jams[cls] = true;
      const combos = pair ? 6 : suited ? 4 : 12;
      counts[m.act] += combos / 1326;
    }
  }
  const sorted = Object.keys(cells).sort((a, b) => HAND_PERCENTILE[a] - HAND_PERCENTILE[b]);
  return {
    cells, counts, jams,
    // Moves played by the hands just above and below this one in strength.
    near(cls) {
      const i = sorted.indexOf(cls);
      const out = new Set();
      for (let k = Math.max(0, i - 3); k <= Math.min(sorted.length - 1, i + 3); k++) out.add(cells[sorted[k]]);
      return out;
    },
  };
}

// ── After the flop ──────────────────────────────────────────────────────────

const READ_WORDS = { monster: 'a very strong hand', strong: 'a strong hand', medium: 'a medium-strength hand', weak: 'a weak made hand', draw: 'a draw', air: 'nothing yet' };

function postflopAdvice(setup, spot, sit, ctx, traits, rng, base, iterations) {
  let info = null;
  decidePostflop(sit, ctx, traits, HALF, { equityRng: rng, iterations, debug: x => { info = x; } });
  const potChips = info.pot;
  const hero = spot.players.find(p => p.pos === setup.hero);
  const seen = new Set();
  const options = [];
  for (const o of info.options) {
    let m;
    if (o.kind === 'fold') m = { act: 'fold' };
    else if (o.kind === 'check') m = { act: 'check' };
    else if (o.kind === 'call') m = { act: 'call' };
    else {
      // After a short all-in that doesn't reopen the betting, raising isn't legal.
      if (!spot.options.canRaise) continue;
      let to = Math.round((o.target / BB) * 2) / 2;
      to = Math.max(spot.options.minTo, Math.min(spot.options.maxTo, to));
      if (to >= hero.stack + hero.streetBet - 0.25) to = hero.stack + hero.streetBet;
      m = { act: 'raise', to, allIn: to >= hero.stack + hero.streetBet - 1e-9, frac: o.frac };
    }
    const k = m.act + (m.to ?? '');
    if (seen.has(k)) { const prev = options.find(x => x.key === k); if (prev && o.u * potChips / BB > prev.value) prev.value = o.u * potChips / BB; continue; }
    seen.add(k);
    options.push({ ...m, key: k, value: (o.u * potChips) / BB, fe: o.fe ?? null, label: moveLabel(m, spot) });
  }
  options.sort((a, b) => b.value - a.value);
  const bestV = options[0].value;
  for (const o of options) { o.best = o === options[0]; o.loss = Math.max(0, bestV - o.value); }
  for (const o of options) if (!o.best) o.close = o.loss <= closeLoss(base.pot);
  const best = options[0];
  const hr = info.hand;
  const reasons = [];
  reasons.push(`You have ${READ_WORDS[hr.bucket]}${hr.outs >= 4 && spot.street !== 'river' ? ` with about ${hr.outs} outs` : ''}, and about ${Math.round(info.equity * 100)}% equity against the hands your opponents are likely to have.`);
  for (const o of base.opponents) reasons.push(`${o.pos} ${o.story}.`);
  if (potOddsLine(base)) reasons.push(potOddsLine(base, info.equity));
  if (base.spr != null) reasons.push(`The stack-to-pot ratio is ${fmtBB(base.spr)}: ${base.spr < 2 ? 'stacks are short next to the pot, so getting all in is on the table' : base.spr > 6 ? 'deep stacks, so big pots need big hands' : 'a medium depth'}.`);
  if (best.act === 'raise' && best.fe != null) reasons.push(`${best.label} makes everyone fold about ${Math.round(best.fe * 100)}% of the time.`);
  const next = options[1];
  const gap = next ? best.value - next.value : 0;
  reasons.push(`${best.label} scores best, about ${signed(best.value)} BB${!next ? '.' : gap < 0.1 ? `, almost the same as ${lower(next.label)}.` : `, ${fmtBB(gap)} BB more than ${lower(next.label)}.`}`);
  return { ...base, equity: info.equity, best, options, hand: { read: READ_WORDS[hr.bucket], bucket: hr.bucket }, reasons };
}

// A loss this small next to the pot is a close call, not a mistake.
const closeLoss = pot => Math.max(0.15, pot * 0.03);

// ── Grading the player's own move ───────────────────────────────────────────

// move: { act, to? } as the player would make it. Returns
// { tier: 'best'|'close'|'mistake', title, text, loss? (BB, after the flop) }.
export function gradeMove(advice, move) {
  if (!advice) return null;
  let opt;
  if (move.act === 'raise') {
    const raises = advice.options.filter(o => o.act === 'raise');
    opt = raises.reduce((b, o) => (!b || Math.abs(o.to - move.to) < Math.abs(b.to - move.to) ? o : b), null);
  } else {
    opt = advice.options.find(o => o.act === move.act) || advice.options.find(o => (move.act === 'fold' && o.act === 'check'));
  }
  if (!opt) return { tier: 'mistake', title: 'Not the move', text: `The best move is ${lower(advice.best.label)}.` };
  // After the flop a bet between two scored sizes (⅔ pot, between ½ and ¾) is
  // scored between them, not as the nearer size: "Bet 4,000 loses 894" was the
  // ¾-pot bet's score under the player's own size.
  if (move.act === 'raise' && advice.street !== 'preflop' && Number.isFinite(move.to) && opt.to !== move.to) {
    const raises = advice.options.filter(o => o.act === 'raise' && Number.isFinite(o.to)).sort((a, b) => a.to - b.to);
    const lo = [...raises].reverse().find(o => o.to < move.to);
    const hi = raises.find(o => o.to > move.to);
    // Far above every scored size (an all-in with deep stacks): it can only be
    // compared with the biggest size scored, so say that rather than grade it
    // with that size's number as if it were the player's own.
    const biggest = raises[raises.length - 1];
    if (!hi && biggest && biggest.to < move.to && move.to > biggest.to * 1.5) {
      const mine = move.to >= (advice.maxRaiseTo ?? Infinity) - 1e-9 ? `All in (${fmtBB(move.to)} BB)` : `${/^Bet/.test(biggest.label) ? 'Bet' : 'Raise to'} ${fmtBB(move.to)} BB`;
      return {
        tier: 'mistake', title: 'Mistake', beyond: { to: biggest.to, label: biggest.label }, loss: biggest.loss,
        text: `${mine} risks far more than it needs to: even ${lower(biggest.label)}, the biggest size scored here, is about ${fmtBB(biggest.loss)} BB behind ${lower(advice.best.label)}.`,
      };
    }
    // (A size near the best one counts as the best, as before; near any other,
    // within a twentieth, as that size.)
    const nearOne = Math.abs(opt.to - move.to) <= (opt.best ? Math.max(0.5, opt.to * 0.25) : Math.max(0.25, opt.to * 0.05));
    if (lo && hi && !nearOne) {
      const t = (move.to - lo.to) / (hi.to - lo.to);
      const value = lo.value + (hi.value - lo.value) * t;
      const loss = Math.max(0, advice.best.value - value);
      const label = `${/^Bet/.test(lo.label) ? 'Bet' : 'Raise to'} ${fmtBB(move.to)} BB`;
      if (loss <= 1e-9) return { tier: 'best', title: 'Right move', text: `${advice.best.label} is what a solid player does here.` };
      if (loss <= closeLoss(advice.pot)) return { tier: 'close', title: 'Close call', text: `${label} is close to the best move (${lower(advice.best.label)}), about ${fmtBB(loss)} BB behind it.`, loss };
      return { tier: 'mistake', title: 'Mistake', text: `${label} loses about ${fmtBB(loss)} BB next to ${lower(advice.best.label)}.`, loss };
    }
  }
  if (opt.best) {
    // Before the flop every raise size maps onto the one best raise, so a raise
    // far bigger than it (or an all-in with deep stacks when the best raise
    // isn't one) risks much more for the same pot: close, not right.
    if (move.act === 'raise' && advice.street === 'preflop' && advice.best.act === 'raise' && advice.best.to) {
      const b = advice.best;
      const allInMove = advice.maxRaiseTo != null && move.to >= advice.maxRaiseTo - 1e-9;
      const oversized = !b.allIn && (allInMove ? advice.effective > 25 : move.to > b.to * 2.5);
      if (oversized) {
        const mine = allInMove ? `All in (${fmtBB(move.to)} BB)` : `Raise to ${fmtBB(move.to)} BB`;
        const note = `The size to aim for is ${fmtBB(b.to)} BB.`;
        return {
          tier: 'close', title: 'Close call', oversized: true, note,
          text: `Raising is right, but ${lower(mine)} is far bigger than a solid player goes here: it risks much more to win the same pot. ${note}`,
        };
      }
    }
    const note = move.act === 'raise' && advice.best.to && Math.abs(move.to - advice.best.to) > Math.max(0.5, advice.best.to * 0.25)
      ? `The size to aim for is ${fmtBB(advice.best.to)} BB.` : '';
    return { tier: 'best', title: 'Right move', text: `${advice.best.label} is what a solid player does here.${note ? ` ${note}` : ''}`, ...(note ? { note } : {}) };
  }
  if (opt.close) {
    return { tier: 'close', title: 'Close call', text: `${opt.label} is close to the best move (${lower(advice.best.label)})${opt.loss != null ? `, about ${fmtBB(opt.loss)} BB behind it` : ', since hands just like yours play it'}.`, loss: opt.loss };
  }
  return {
    tier: 'mistake', title: 'Mistake',
    text: `${opt.label} loses${opt.loss != null ? ` about ${fmtBB(opt.loss)} BB` : ''} next to ${lower(advice.best.label)}.`, loss: opt.loss,
  };
}

// ── Against the cards they really held (optional) ───────────────────────────

// Hero's share of the pot against known hands, by run-outs (exact enough at
// 20,000 samples; every run-out when only the river is left).
export function equityVsHands(hole, board, hands, { iterations = 20000, seed = 11 } = {}) {
  const used = new Set([...hole, ...board, ...hands.flat()].map(key));
  const deck = [];
  for (const r of BRAIN_RANKS) for (const s of ['s', 'h', 'd', 'c']) if (!used.has(r + s)) deck.push({ rank: r, suit: s });
  const need = 5 - board.length;
  const ids = cs => cs.map(cardId);
  const heroIds = ids(hole), boardIds = ids(board), handIds = hands.map(ids);
  const deckIds = ids(deck);
  let share = 0, n = 0;
  const tally = (run) => {
    const mine = scoreIds([...heroIds, ...run]);
    let best = mine, ties = 1, lost = false;
    for (const h of handIds) {
      const s = scoreIds([...h, ...run]);
      if (s > best) { lost = true; break; }
      if (s === mine) ties++;
    }
    if (!lost) share += 1 / ties;
    n++;
  };
  if (need === 0) tally(boardIds);
  else if (need === 1) for (const c of deckIds) tally([...boardIds, c]);
  else {
    const rng = seededRng(seed);
    for (let it = 0; it < iterations; it++) {
      const pick = [];
      while (pick.length < need) { const c = deckIds[Math.floor(rng() * deckIds.length)]; if (!pick.includes(c)) pick.push(c); }
      tally([...boardIds, ...pick]);
    }
  }
  return n ? share / n : 0;
}

// ── Words ───────────────────────────────────────────────────────────────────

const LINE_WORDS = { open: 'opened', '3bet': '3-bet', '4bet': '4-bet or more', call: 'called a raise', call3: 'called a 3-bet', limp: 'limped', check: 'checked the big blind' };

function storyOf(o, spot) {
  const shoved = spot.log.some(m => m.pos === o.id && m.street === 'preflop' && m.allIn && m.act === 'raise');
  const pre = shoved ? 'went all in before the flop' : (LINE_WORDS[o.preLine] || 'is in the hand');
  const post = [];
  if (o.line.bets) post.push(o.line.bets > 1 ? `bet or raised ${o.line.bets} times` : 'bet or raised');
  if (o.line.calls) post.push(o.line.calls > 1 ? `called ${o.line.calls} times` : 'called');
  if (o.line.checks) post.push(o.line.checks > 1 ? `checked ${o.line.checks} times` : 'checked');
  const range = o.width >= 0.99 ? 'any two cards' : `about the top ${pctText(o.width)} of hands`;
  // "called a raise, and since the flop called and checked" (it read "since the flop called, checked").
  return `${pre}${post.length ? `, and since the flop ${joinWords(post)}` : ''}: ${range}`;
}

function potOddsLine(base, equity) {
  if (base.potOdds == null) return null;
  const need = Math.round(base.potOdds * 100);
  const eq = equity != null ? `, and you have about ${Math.round(equity * 100)}%` : '';
  return `Calling ${fmtBB(base.toCall)} BB into ${fmtBB(base.pot + base.toCall)} BB needs ${need}% equity${eq}.`;
}

const lower = t => t.charAt(0).toLowerCase() + t.slice(1);
const joinWords = a => (a.length <= 1 ? a.join('') : `${a.slice(0, -1).join(', ')} and ${a[a.length - 1]}`);
const pctText = x => (x < 0.1 ? `${Math.max(1, Math.round(x * 1000) / 10)}%` : `${Math.round(x * 100)}%`);
const signed = v => (v >= 0 ? `+${fmtBB(v)}` : `−${fmtBB(-v)}`);
