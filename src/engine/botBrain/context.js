// Turns the raw table situation into what a player would think about: who
// raised, who's in position, how wide each opponent's range probably is, and
// what line they've taken since the flop.

import { classifyHistory, getRead } from './reads.js';

// Postflop acting order; later = more in position.
const POST_ORDER = { SB: 0, BB: 1, UTG: 2, MP: 3, CO: 4, BTN: 5 };

// Typical opening width by how many players are still to act behind the opener.
export function baseOpenWidth(playersBehind, numPlayers) {
  if (numPlayers === 2) return 0.72;                 // heads-up button
  return [0.5, 0.46, 0.44, 0.29, 0.21, 0.16][Math.min(5, Math.max(0, playersBehind))];
}

export const PREFLOP_ORDER = ['UTG', 'MP', 'CO', 'BTN', 'SB', 'BB'];

export function buildContext(sit, traits, reads) {
  const hist = classifyHistory(sit.history || []);
  const me = sit.selfId;
  const pre = hist.filter(h => h.street === 'preflop' && h.action !== 'post');

  // Preflop story.
  let raises = 0, limpers = 0, lastRaiser = null;
  const preLine = {};   // id → 'open'|'3bet'|'4bet'|'call'|'call3'|'limp'|'check'
  let myPre = null;
  for (const h of pre) {
    let line = null;
    if (h.action === 'raise') { raises++; line = raises === 1 ? 'open' : raises === 2 ? '3bet' : '4bet'; lastRaiser = h.id; }
    else if (h.action === 'call') line = raises === 0 ? 'limp' : raises === 1 ? 'call' : 'call3';
    else if (h.action === 'check') line = 'check';
    if (line) preLine[h.id] = line;
    if (h.action === 'call' && raises === 0) limpers++;
    if (h.id === me && line) myPre = line;
  }
  const preflopAggressor = lastRaiser;

  const opponents = (sit.opponents || []).filter(o => !o.folded).map(o => {
    const read = getRead(reads, o.id, traits.adapt);
    const width = estimateWidth(preLine[o.id], o.position, read, sit.numPlayers);
    const line = { bets: 0, calls: 0, checks: 0 };
    for (const h of hist) {
      if (h.id !== o.id || h.street === 'preflop') continue;
      if (h.action === 'bet' || h.action === 'raise') line.bets++;
      else if (h.action === 'call') line.calls++;
      else if (h.action === 'check') line.checks++;
    }
    // Sticky, low-adapt bots believe they're being bluffed more than they are.
    line.bluffiness = Math.min(0.95, Math.max(0, read.bluffiness + 0.35 * (traits.sticky - 0.5)));
    return { ...o, read, width, line, preLine: preLine[o.id] || null };
  });

  let inPosition = sit.inPosition;
  if (inPosition == null) {
    const mine = POST_ORDER[sit.position] ?? 3;
    inPosition = opponents.every(o => (POST_ORDER[o.position] ?? 3) < mine);
    if (sit.numPlayers === 2) inPosition = sit.position === 'BTN';
  }

  // Did we bet or raise last street (or preflop)? That's the "aggressor".
  const streets = ['preflop', 'flop', 'turn', 'river'];
  const prev = streets[streets.indexOf(sit.street) - 1];
  const lastAggr = prev ? [...hist].reverse().find(h => h.street === prev && (h.action === 'bet' || h.action === 'raise')) : null;
  const wasAggressor = !!lastAggr && lastAggr.id === me;

  const streetActs = hist.filter(h => h.street === sit.street);
  const facingRaiseFrom = sit.street !== 'preflop'
    ? [...streetActs].reverse().find(h => h.action === 'bet' || h.action === 'raise')?.id ?? null
    : lastRaiser;

  return { hist, raises, limpers, preflopAggressor, myPre, opponents, inPosition, wasAggressor, facingRaiseFrom, preLine };
}

// How wide an opponent's range is given what they did preflop.
export function estimateWidth(line, position, read, numPlayers) {
  const behind = Math.max(0, PREFLOP_ORDER.length - 1 - PREFLOP_ORDER.indexOf(position || 'BTN'));
  const openBase = baseOpenWidth(behind, numPlayers || 6) * (read.pfr / 0.18);
  switch (line) {
    case 'open':  return clampW(openBase, 0.05, 0.85);
    case '3bet':  return clampW(read.threeBet * 1.1, 0.025, 0.25);
    case '4bet':  return 0.03;
    case 'call':  return clampW(read.vpip * 0.85, 0.08, 0.75);
    case 'call3': return clampW(read.vpip * 0.3, 0.04, 0.25);
    case 'limp':  return clampW(read.vpip * 1.4, 0.25, 0.95);
    case 'check': return 1;
    default:      return clampW(read.vpip * 1.2, 0.2, 1);
  }
}
const clampW = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
