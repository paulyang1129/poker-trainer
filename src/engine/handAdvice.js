// Grading a decision with the spot advisor (engine/spotAdvisor.js), the same
// solid regular that answers the Review tab and that the generated Trainer
// spots were graded with. The Trainer used to grade every decision after a
// spot's key one with decisionAnalyzer's rules of thumb (a rough equity per hand
// type, heads-up only); in played-out hands those disagreed with the advisor
// about a third of the time. Now a later decision is set up as a hand the
// advisor can read (the table, the stacks, your cards, the board and every move
// so far) and graded like a hand typed into Review.
//
// The result has the shape evaluateDecision returns, so the review shows it the
// same way: { isCorrect, correctActions, evDelta (BB), rating, shortFeedback,
// feedback, sizing, equity, potOdds, advisor: true }.
//
// Pure: no React, window or storage.
import { adviseSpot, gradeMove } from './spotAdvisor.js';
import { buildSpot, positionsFor, fmtBB } from './spotBuilder.js';
import { getRating } from './decisionAnalyzer.js';
import { judgeBetSize } from './betSizing.js';
import { BIG_BLIND } from './gtoLogic.js';

const r4 = x => Math.round(x * 10000) / 10000;
const lower = s => s.charAt(0).toLowerCase() + s.slice(1);

// A loss smaller than this (big blinds) is as good as the best move.
const SAME = 0.1;

// The setup for a hand on a friends-table state (the Trainer's multiway spots).
// t: the table; heroSeat: your seat; seats: [{ pos }] by seat index.
// Returns null when the advisor can't hold the table (positions it doesn't know).
export function setupFromTable(t, heroSeat, seats) {
  const h = t?.hand;
  if (!h || !h.players?.[heroSeat]) return null;
  const n = t.seats.length;
  const positions = positionsFor(n);
  if (seats.length !== n || seats.some(s => !positions.includes(s.pos))) return null;
  const bb = t.settings?.bigBlind || BIG_BLIND;
  const sbRatio = (t.settings?.smallBlind || bb / 2) / bb;
  const stacks = {};
  for (let i = 0; i < n; i++) {
    const p = h.players[i];
    stacks[seats[i].pos] = r4((t.seats[i].chips + (p ? p.invested : 0)) / bb);
  }
  const actions = [];
  let street = 'preflop', tableBet = 0;
  for (const e of h.log || []) {
    if (e.street !== street) { street = e.street; tableBet = 0; }
    const pos = seats[e.seat]?.pos;
    if (!pos) return null;
    const a = String(e.action).toLowerCase();
    if (a === 'sb' || a === 'bb') { tableBet = Math.max(tableBet, e.total); continue; }
    if (a === 'fold') actions.push({ pos, act: 'fold' });
    else if (e.total > tableBet) { actions.push({ pos, act: 'raise', to: r4(e.total / bb) }); tableBet = e.total; }
    else if (e.amount > 0) actions.push({ pos, act: 'call' });
    else actions.push({ pos, act: 'check' });
  }
  const board = [0, 1, 2, 3, 4].map(i => (i < h.shown ? h.board[i] : null));
  return {
    players: n, hero: seats[heroSeat].pos, stackBB: stacks[seats[heroSeat].pos], stacks, ante: 0,
    ...(sbRatio !== 0.5 ? { units: 'chips', blinds: { sb: sbRatio * bb, bb } } : {}),
    heroCards: h.players[heroSeat].hole.map(c => ({ rank: c.rank, suit: c.suit })),
    board, oppCards: {}, actions,
  };
}

// The setup for a heads-up Trainer hand from the opponent's action log
// ({ street, id: 'player' | 'opp', action, total }, totals in chips, blinds
// included as 'post'). heroPos 'BTN' | 'BB'; stacks are the chips each had when
// the hand began.
export function setupFromHeadsUp({ heroPos, heroCards, board = [], history = [], heroStart, oppStart, bigBlind = BIG_BLIND }) {
  if (heroPos !== 'BTN' && heroPos !== 'BB') return null;
  const bb = bigBlind;
  const oppPos = heroPos === 'BTN' ? 'BB' : 'BTN';
  const posOf = id => (id === 'player' ? heroPos : oppPos);
  const actions = [];
  let street = 'preflop', tableBet = 0;
  for (const e of history) {
    if (e.street !== street) { street = e.street; tableBet = 0; }
    const pos = posOf(e.id);
    if (e.action === 'post') { tableBet = Math.max(tableBet, e.total); continue; }
    if (e.action === 'fold') actions.push({ pos, act: 'fold' });
    else if (e.total > tableBet) { actions.push({ pos, act: 'raise', to: r4(e.total / bb) }); tableBet = e.total; }
    else if (e.action === 'check' || e.total === 0) actions.push({ pos, act: 'check' });
    else actions.push({ pos, act: 'call' });
  }
  return {
    players: 2, hero: heroPos, stackBB: r4(heroStart / bb),
    stacks: { [heroPos]: r4(heroStart / bb), [oppPos]: r4(oppStart / bb) }, ante: 0,
    heroCards: heroCards.map(c => ({ rank: c.rank, suit: c.suit })),
    board: [0, 1, 2, 3, 4].map(i => (board[i] ? { rank: board[i].rank, suit: board[i].suit } : null)),
    oppCards: {}, actions,
  };
}

// The size the advisor suggests, as the review's sizing row reads it.
function sizingOf(best, spot, bb, raiseToChips) {
  if (!best || best.act !== 'raise' || !Number.isFinite(best.to)) return null;
  const to = Math.round(best.to * bb);
  const facing = spot.tableBet > 0 && spot.street !== 'preflop';
  const label = best.allIn ? 'all in'
    : spot.street === 'preflop' ? `${fmtBB(best.to)} big blinds`
    : facing ? `${fmtBB(best.to / spot.tableBet)}× their bet`
    : `${Math.round((best.to / Math.max(0.5, spot.pot)) * 100)}% of the pot`;
  const s = {
    to, label, allIn: !!best.allIn,
    verb: spot.tableBet > 0 || spot.street === 'preflop' ? 'Raise' : 'Bet',
    why: best.allIn ? 'All in is the size a solid player uses here.' : `About ${label} is the size a solid player uses here.`,
  };
  return { ...s, yours: raiseToChips > 0 ? judgeBetSize(raiseToChips, s) : null };
}

function freeFold(advice) {
  const check = advice.options.find(o => o.act === 'check');
  const loss = Math.max(0.3, check ? check.value ?? 0 : 0);
  return { tier: 'mistake', title: 'Mistake', loss, text: `Never fold when you can check for free: ${lower(advice.best.label)} is the move here.` };
}

// Grade one move with the advisor.
//   setup   a spotBuilder setup with the hero to act (setupFromTable / setupFromHeadsUp)
//   action  'fold' | 'check' | 'call' | 'raise' as the Trainer records it
//   raiseToChips  your raise-to total in chips, for a raise
// Returns null when the advisor can't answer (the setup doesn't replay, or it
// isn't the hero's turn); the caller then falls back to evaluateDecision.
export function adviseMove(setup, action, { raiseToChips = 0, bigBlind = BIG_BLIND, iterations = 4000 } = {}) {
  if (!setup) return null;
  const spot = buildSpot(setup);
  if (spot.error || spot.done || spot.toAct !== setup.hero) return null;
  let advice;
  try { advice = adviseSpot(setup, { iterations }); } catch { return null; }
  if (!advice?.best) return null;
  const bb = bigBlind;
  const free = spot.options.canCheck;
  const act = action === 'call' && free ? 'check' : action === 'fold' && free ? 'fold' : action;
  const move = act === 'raise' ? { act, to: r4(raiseToChips / bb) } : { act };
  // Folding when a check is free: the advisor reads a fold there as a check
  // (the Review tab offers no such fold), but in a hand it gives the pot away.
  const g = act === 'fold' && free ? freeFold(advice) : gradeMove(advice, move);
  if (!g) return null;

  // The right moves: the best one, and any scored within a tenth of a big blind
  // of it (two sizes of the same raise count as one raise).
  const near = advice.options.filter(o => o.best || (o.loss != null && o.loss < SAME));
  const correctActions = [...new Set(near.map(o => o.act))];
  const loss = g.loss != null ? g.loss : null;
  const isCorrect = g.tier === 'best' || (g.tier === 'close' && loss != null && loss < SAME && !g.oversized);
  const evDelta = isCorrect ? 0
    : g.tier === 'close' ? -Math.min(0.5, Math.max(0.15, Math.round((loss ?? 0.3) * 10) / 10))
    : -Math.max(0.6, Math.round((loss ?? 1) * 10) / 10);

  const bestLabel = advice.best.label;
  const verdict = isCorrect && g.tier !== 'best'
    ? `${g.text.split(' is close to')[0]} is as good as ${lower(bestLabel)} here.`
    : g.text;
  // The one reason that decides most spots: the price against your equity, or
  // else what your hand is.
  const reasons = advice.reasons || [];
  const key = reasons.find(r => /needs \d+% equity/.test(r)) ?? reasons[0] ?? '';
  const shortFeedback = key ? `${verdict} ${key}` : verdict;
  const feedback = reasons.join(' ');
  return {
    isCorrect, correctActions, evDelta, rating: getRating(evDelta),
    shortFeedback, feedback: feedback || shortFeedback,
    sizing: correctActions.includes('raise') ? sizingOf(advice.best.act === 'raise' ? advice.best : near.find(o => o.act === 'raise'), spot, bb, act === 'raise' ? raiseToChips : 0) : null,
    equity: advice.equity, potOdds: advice.potOdds,
    handInfo: { name: advice.hand?.name ?? advice.hand?.read ?? '' },
    advisor: true,
  };
}
