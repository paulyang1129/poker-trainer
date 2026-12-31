// Results over time (second gap review #6): every Bots and Friends hand you play
// adds a point (big blinds won or lost), and the profile draws the running total
// with an all-in EV line beside it: when a hand ends in a heads-up all-in before
// the river with both hands shown, the EV line counts what your equity at the
// all-in was worth instead of how the cards fell. Pure: the list is kept by
// platform/storage.js (key 'poker-trainer-results', the newest MAX_RESULTS).
import { calcEquity } from './oddsCalculator.js';

export const RESULTS_KEY = 'poker-trainer-results';
export const MAX_RESULTS = 500;
export const RESULT_MODES = ['bots', 'friends'];
const BOARD_AT = { preflop: 0, flop: 3, turn: 4, river: 5 };
const round2 = (x) => Math.round(x * 100) / 100;

// A small seeded generator, so the same hand always gets the same EV.
function rngFrom(seed) {
  let a = (seed >>> 0) || 1;
  return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const cardOk = (c) => c && typeof c.rank === 'string' && typeof c.suit === 'string';

/**
 * The all-in EV of a hand record (Bots hand history, or a Friends hand through
 * friendHands.friendToRecord), in chips, or null when it doesn't apply: the
 * hand must end with you and one other player in, someone all in, the last
 * action before the river, and both your cards and theirs known.
 * EV = your equity at the all-in × the pot you were playing for − what you risked
 * (anything more than the other player could match comes back to you).
 */
export function allInEv(record, { samples = 3000 } = {}) {
  if (!record || !Array.isArray(record.actions) || !record.actions.length) return null;
  const put = {};
  const folded = new Set();
  let allIn = false;
  for (const a of record.actions) {
    put[a.actor] = (put[a.actor] || 0) + (Number(a.amount) || 0);
    if (a.action === 'fold') folded.add(a.actor);
    if (a.action === 'all-in' || a.allIn) allIn = true;
  }
  const players = record.players || [];
  for (const p of players) {
    if (p.allIn) allIn = true;
    if (p.foldedOn != null) folded.add(String(p.id));
    // Everything in: the stack at the start went in.
    if (Number.isFinite(p.start) && p.start > 0 && (put[String(p.id)] || 0) >= p.start) allIn = true;
  }
  if (!allIn) return null;
  const live = Object.keys(put).filter(id => !folded.has(id));
  if (live.length !== 2 || !live.includes('player')) return null;
  const opp = live.find(id => id !== 'player');
  const last = record.actions[record.actions.length - 1]?.street;
  if (!(last in BOARD_AT) || last === 'river') return null;
  const mine = record.playerHoleCards;
  const theirs = record.botHoleCards?.[opp] ?? record.botHoleCards?.[Number(opp)];
  if (!Array.isArray(mine) || mine.length !== 2 || !mine.every(cardOk)) return null;
  if (!Array.isArray(theirs) || theirs.length !== 2 || !theirs.every(cardOk)) return null;
  const board = (record.board || []).slice(0, BOARD_AT[last]);
  if (board.length !== BOARD_AT[last] || !board.every(cardOk)) return null;
  const seed = (record.timestamp || 0) ^ ((record.handNum || 0) * 2654435761);
  const eq = calcEquity({ players: [mine, theirs], board, samples, rng: rngFrom(seed) });
  if (!eq || eq.error) return null;
  const matched = Math.min(put.player || 0, put[opp] || 0);
  const dead = Object.entries(put).filter(([id]) => folded.has(id)).reduce((n, [, v]) => n + v, 0);
  return eq.players[0].equity * (dead + 2 * matched) - matched;
}

// The point a finished hand adds: big blinds won (net) and the all-in EV in big
// blinds when there is one. netChips: what the hand won or lost you.
export function resultPoint(record, mode, netChips, now = Date.now()) {
  const bb = record?.blinds?.bb || 0;
  if (!RESULT_MODES.includes(mode) || !(bb > 0) || !Number.isFinite(netChips)) return null;
  // Sit & Go hands are tournament chips: not part of the graph.
  if (record.mode === 'sng') return null;
  const ev = allInEv(record);
  return { t: Math.floor(record.timestamp || now), m: mode, bb: round2(netChips / bb), ...(ev != null ? { ev: round2(ev / bb) } : {}) };
}

export function normalizeResults(raw) {
  let list = raw;
  if (typeof raw === 'string') { try { list = JSON.parse(raw); } catch { list = []; } }
  if (!Array.isArray(list)) return [];
  return list
    .filter(p => p && RESULT_MODES.includes(p.m) && Number.isFinite(p.bb) && Number.isFinite(p.t))
    .map(p => ({ t: p.t, m: p.m, bb: round2(p.bb), ...(Number.isFinite(p.ev) ? { ev: round2(p.ev) } : {}) }))
    .slice(-MAX_RESULTS);
}

export function addResult(list, point) {
  if (!point) return normalizeResults(list);
  return [...normalizeResults(list), point].slice(-MAX_RESULTS);
}

// The graph's two lines for a mode ('all' | 'bots' | 'friends'): running totals
// of big blinds won and of the EV-adjusted result, starting at 0.
export function resultSeries(list, mode = 'all') {
  const pts = normalizeResults(list).filter(p => mode === 'all' || p.m === mode);
  const won = [0], ev = [0];
  let w = 0, e = 0, allIns = 0;
  for (const p of pts) {
    w += p.bb;
    if (p.ev != null) { e += p.ev; allIns++; } else e += p.bb;
    won.push(round2(w)); ev.push(round2(e));
  }
  return { hands: pts.length, won, ev, allIns, net: round2(w), evNet: round2(e) };
}
