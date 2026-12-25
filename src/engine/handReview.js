// Hand review: every decision you made in a hand you typed in, graded.
//
// A setup (engine/spotBuilder.js) holds the whole action, your own moves
// included. For each of your moves, the hand is cut back to the moment just
// before it and handed to the advisor (engine/spotAdvisor.js), which says what
// the right move was there; your move is then graded against it. The odds at
// that moment (your equity against their likely hands, the price of a call)
// come with each answer, and when you add the cards the others really showed,
// your equity against them street by street.
//
// Pure: no React, window or storage.

import { buildSpot, BOARD_COUNT, STREETS } from './spotBuilder.js';
import { adviseSpot, adviceBlocker, gradeMove, equityVsHands } from './spotAdvisor.js';
import { winnablePot } from './callCost.js';

// Your decisions in the hand, oldest first:
// [{ n (1, 2, …), index (place in setup.actions), street, move, before (the
//    setup cut back to just before the move), spot (the hand at that moment) }]
export function heroDecisions(setup) {
  const out = [];
  const actions = setup.actions || [];
  for (let i = 0; i < actions.length; i++) {
    if (actions[i].pos !== setup.hero) continue;
    const before = { ...setup, actions: actions.slice(0, i) };
    const spot = buildSpot(before);
    if (spot.toAct !== setup.hero) break;          // the rest no longer replays
    out.push({ n: out.length + 1, index: i, street: spot.street, move: actions[i], before, spot });
  }
  return out;
}

// A key that changes when anything the answer for this decision rests on changes.
export function decisionKey(d) {
  const b = d.before;
  const k = c => (c ? c.rank + c.suit : '');
  return JSON.stringify([b.players, b.hero, b.stackBB, b.stacks, b.ante, b.units, b.blinds,
    (b.heroCards || []).map(k), (b.board || []).slice(0, BOARD_COUNT[d.street]).map(k), b.actions, d.move]);
}

// One decision answered and graded. `advice` may be passed in (already worked out).
// { ...decision, advice | null, grade | null, blocker (why it can't be answered) }
export function reviewDecision(d, { advice, iterations } = {}) {
  const blocker = adviceBlocker(d.before, d.spot);
  if (blocker) return { ...d, advice: null, grade: null, blocker };
  const a = advice || adviseSpot(d.before, iterations ? { iterations } : undefined);
  return { ...d, advice: a, grade: a ? gradeMove(a, d.move) : null, blocker: null };
}

export function reviewHand(setup, opts) {
  return heroDecisions(setup).map(d => reviewDecision(d, opts));
}

// Totals for the hand: how many decisions, right / close / mistakes, and the
// big blinds the close calls and mistakes gave up (where the advisor scored them).
export function reviewSummary(reviews) {
  const s = { decisions: reviews.length, graded: 0, best: 0, close: 0, mistake: 0, lost: 0 };
  for (const r of reviews) {
    if (!r.grade) continue;
    s.graded++;
    s[r.grade.tier]++;
    if (r.grade.tier !== 'best' && r.grade.loss != null) s.lost += r.grade.loss;
  }
  s.lost = Math.round(s.lost * 10) / 10;
  return s;
}

// Who could have shown cards at the end: everyone who didn't fold.
export function showdownOpponents(setup, spot = buildSpot(setup)) {
  return spot.players.filter(p => p.pos !== setup.hero && !p.folded).map(p => p.pos);
}

// Your equity against the cards the others showed, on every street the hand
// reached (as far as the board is filled in). Each street counts the players
// still in at its start whose cards you've added; null when there are none.
// [{ street, equity, against: [pos] }]
export function equityByStreet(setup, spot = buildSpot(setup), { iterations = 6000 } = {}) {
  const hole = setup.heroCards || [];
  if (!hole[0] || !hole[1]) return [];
  const reached = spot.done === 'allin' || spot.done === 'showdown' ? STREETS : STREETS.slice(0, STREETS.indexOf(spot.street) + 1);
  const out = [];
  for (const street of reached) {
    const need = BOARD_COUNT[street];
    const board = (setup.board || []).slice(0, need);
    if (board.some(c => !c)) break;
    // Folded before this street: out of it.
    const firstOfStreet = spot.log.findIndex(m => STREETS.indexOf(m.street) >= STREETS.indexOf(street));
    const foldedBefore = new Set(spot.log.slice(0, firstOfStreet < 0 ? spot.log.length : firstOfStreet)
      .filter(m => m.act === 'fold').map(m => m.pos));
    const against = Object.entries(setup.oppCards || {})
      .filter(([pos, cs]) => pos !== setup.hero && !foldedBefore.has(pos) && cs?.[0] && cs?.[1])
      .map(([pos]) => pos);
    if (!against.length) break;
    const equity = equityVsHands(hole, board, against.map(p => setup.oppCards[p]), { iterations });
    out.push({ street, equity, against });
  }
  return out;
}

// What the Odds tool needs to look at one decision: your hand and the others'
// (real cards where you've added them, empty = any hand), the board on that
// street, and the pot and the call in big blinds. The pot is the part a call
// can win: chips the others bet above your stack aren't in it.
export function oddsHandoff(setup, spot, liveOpponents) {
  const hero = spot.players?.find(p => p.pos === setup.hero);
  const pot = hero
    ? winnablePot(spot.pot, hero.streetBet, hero.stack, spot.players.filter(p => p.pos !== setup.hero).map(p => p.streetBet))
    : spot.pot;
  const board = (setup.board || []).slice(0, BOARD_COUNT[spot.street]);
  const opps = (liveOpponents || []).slice(0, 5).map(pos => {
    const cs = setup.oppCards?.[pos];
    return cs && cs[0] && cs[1] ? [cs[0], cs[1]] : [null, null];
  });
  return {
    players: [[setup.heroCards[0] || null, setup.heroCards[1] || null], ...(opps.length ? opps : [[null, null]])],
    board: [...board, ...Array(5 - board.length).fill(null)],
    pot,
    toCall: spot.options?.toCall || 0,
  };
}

// A one-line name for a saved hand: "A♠K♦ on the BTN · 6 players".
const SUIT = { s: '♠', h: '♥', d: '♦', c: '♣' };
export function handTitle(setup) {
  const cards = (setup.heroCards || []).filter(Boolean).map(c => `${c.rank === 'T' ? '10' : c.rank}${SUIT[c.suit]}`).join('');
  return `${cards || 'No cards'} in the ${setup.hero} · ${setup.players} players`;
}
