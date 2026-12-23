// Spot builder: a whole hand set up by hand in the Evaluator tab.
//
// A setup says how many players sit at the table, which seat is yours, every
// stack in big blinds, the ante, and the action so far as a list of moves.
// buildSpot replays those moves with the real betting rules (blinds, minimum
// raises, all-ins, who acts next, when a street ends) and returns where the
// hand stands: the pot, every stack, whose turn it is and what they may do.
// The Evaluator only offers legal moves, so the replay never has to guess;
// a setup edited after the fact (fewer players, shorter stacks) keeps the
// moves that still make sense and reports the first one that doesn't.
//
// All amounts are in big blinds (the small blind is 0.5). A move is
//   { pos, act: 'fold'|'check'|'call'|'raise', to }
// where `to` is the player's total bet on this street after a raise (or bet).
// An all-in is a raise (or call) for the player's whole stack.
//
// Pure: no React, window or storage.

export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 9;
export const STREETS = ['preflop', 'flop', 'turn', 'river'];
export const BOARD_COUNT = { preflop: 0, flop: 3, turn: 4, river: 5 };

// Seat order round the table, starting at the button. Heads-up the button
// posts the small blind.
export const POSITIONS = {
  2: ['BTN', 'BB'],
  3: ['BTN', 'SB', 'BB'],
  4: ['BTN', 'SB', 'BB', 'UTG'],
  5: ['BTN', 'SB', 'BB', 'UTG', 'CO'],
  6: ['BTN', 'SB', 'BB', 'UTG', 'MP', 'CO'],
  7: ['BTN', 'SB', 'BB', 'UTG', 'MP', 'HJ', 'CO'],
  8: ['BTN', 'SB', 'BB', 'UTG', 'UTG+1', 'MP', 'HJ', 'CO'],
  9: ['BTN', 'SB', 'BB', 'UTG', 'UTG+1', 'UTG+2', 'MP', 'HJ', 'CO'],
};

export const POSITION_NAME = {
  BTN: 'Button', SB: 'Small blind', BB: 'Big blind', UTG: 'Under the gun', 'UTG+1': 'UTG+1', 'UTG+2': 'UTG+2',
  MP: 'Middle position', HJ: 'Hijack', CO: 'Cutoff',
};

export const clampPlayers = n => Math.max(MIN_PLAYERS, Math.min(MAX_PLAYERS, Math.round(Number(n) || 6)));
export const positionsFor = n => POSITIONS[clampPlayers(n)];

// Preflop acting order: first seat after the big blind, round to the big blind.
export function preflopOrder(n) {
  const seats = positionsFor(n);
  if (seats.length === 2) return ['BTN', 'BB'];
  return [...seats.slice(3), 'BTN', 'SB', 'BB'];
}

// After the flop the small blind acts first and the button last (heads-up the
// big blind acts first).
export function postflopOrder(n) {
  const seats = positionsFor(n);
  if (seats.length === 2) return ['BB', 'BTN'];
  return ['SB', 'BB', ...seats.slice(3), 'BTN'];
}

// Round to a tenth of a big blind so sums like 0.1 + 0.2 stay clean.
const r1 = x => Math.round(x * 100) / 100;

export function defaultSetup(n = 6) {
  const players = clampPlayers(n);
  const positions = positionsFor(players);
  return {
    players,
    hero: positions.includes('BTN') ? 'BTN' : positions[0],
    stackBB: 100,
    stacks: {},          // per-seat stacks in big blinds; missing seats use stackBB
    ante: 0,             // per player, in big blinds
    heroCards: [null, null],
    board: [null, null, null, null, null],
    oppCards: {},        // optional: pos → [card, card] (only for "what they really had")
    actions: [],
  };
}

export const stackOf = (setup, pos) => {
  const v = Number(setup.stacks?.[pos]);
  return v > 0 ? v : (Number(setup.stackBB) > 0 ? Number(setup.stackBB) : 100);
};

// Replay the setup's moves. Returns the hand as it stands:
// {
//   positions, players: [{ pos, start, stack, invested, streetBet, folded, allIn, acted }],
//   street, pot (everything in the middle, this street's bets included), tableBet,
//   toAct (position or null), options (for toAct: { toCall, canCheck, canRaise, minTo, maxTo }),
//   log: [{ street, pos, act, to, add, label, allIn, potAfter }],
//   streets: [{ street, potStart, moves: [log entries] }],
//   done: null | 'folded' (one player left) | 'allin' (no more betting) | 'showdown',
//   winner (pos, when done === 'folded'), valid (moves accepted), error (first rejected move, if any)
// }
export function buildSpot(setup) {
  const n = clampPlayers(setup.players);
  const positions = positionsFor(n);
  const ante = Math.max(0, Number(setup.ante) || 0);
  const P = {};
  for (const pos of positions) {
    const start = stackOf(setup, pos);
    P[pos] = { pos, start, stack: start, invested: 0, streetBet: 0, folded: false, allIn: false, acted: false };
  }
  const log = [];
  const streets = [];
  let pot = 0;

  const put = (p, amt) => {
    const a = r1(Math.min(amt, p.stack));
    p.stack = r1(p.stack - a);
    p.invested = r1(p.invested + a);
    pot = r1(pot + a);
    if (p.stack <= 0) p.allIn = true;
    return a;
  };

  // Antes are dead money (not part of anyone's street bet).
  if (ante > 0) for (const pos of positions) put(P[pos], ante);
  const sbPos = n === 2 ? 'BTN' : 'SB';
  const sb = put(P[sbPos], 0.5); P[sbPos].streetBet = sb;
  const bb = put(P.BB, 1); P.BB.streetBet = bb;

  let street = 'preflop';
  let tableBet = Math.max(sb, bb, 1);
  let lastRaise = 1;                 // size of the last full raise (the big blind preflop)
  let order = preflopOrder(n);
  let turnIdx = 0;                   // index in `order` of the next player to look at
  let done = null;
  streets.push({ street, potStart: pot, moves: [] });

  const live = () => positions.filter(pos => !P[pos].folded);
  const canAct = p => !p.folded && !p.allIn;

  // Next player due to act, or null when the betting round is over.
  const nextToAct = () => {
    for (let k = 0; k < order.length; k++) {
      const pos = order[(turnIdx + k) % order.length];
      const p = P[pos];
      if (!canAct(p)) continue;
      if (!p.acted || p.streetBet < tableBet) { turnIdx = (turnIdx + k) % order.length; return pos; }
    }
    return null;
  };

  const startStreet = (s) => {
    street = s;
    for (const pos of positions) { P[pos].streetBet = 0; P[pos].acted = false; }
    tableBet = 0; lastRaise = 1;
    order = postflopOrder(n);
    turnIdx = 0;
    streets.push({ street, potStart: pot, moves: [] });
  };

  // After each move: is the hand or the street over?
  const settle = () => {
    for (;;) {
      if (live().length === 1) { done = 'folded'; return null; }
      const next = nextToAct();
      if (next) {
        // Everyone else is all in and this player already matches the bet: nothing to decide.
        const others = live().filter(pos => pos !== next && canAct(P[pos]));
        if (!others.length && P[next].streetBet >= tableBet) { done = 'allin'; return null; }
        return next;
      }
      // Round over. With at most one player able to bet, the rest is a run-out.
      const bettors = live().filter(pos => canAct(P[pos]));
      if (street === 'river') { done = 'showdown'; return null; }
      if (bettors.length <= 1) { done = 'allin'; return null; }
      startStreet(STREETS[STREETS.indexOf(street) + 1]);
    }
  };

  let toAct = settle();
  let valid = 0;
  let error = null;

  for (const mv of setup.actions || []) {
    if (done || !toAct) { error = { move: mv, index: valid, reason: 'The hand was already over before this move.' }; break; }
    if (mv.pos !== toAct) { error = { move: mv, index: valid, reason: `It was ${toAct}'s turn, not ${mv.pos}'s.` }; break; }
    const p = P[toAct];
    const opt = optionsFor(p, tableBet, lastRaise);
    let act = mv.act;
    const before = p.streetBet;
    let label;
    if (act === 'fold') {
      if (opt.canCheck) act = 'check';          // folding for free is the same as checking
      else { p.folded = true; label = 'folds'; }
    }
    if (act === 'check') {
      if (!opt.canCheck) { error = { move: mv, index: valid, reason: `${toAct} can't check facing a bet.` }; break; }
      label = 'checks';
    }
    if (act === 'call') {
      if (opt.canCheck) { act = 'check'; label = 'checks'; }
      else { const add = put(p, tableBet - p.streetBet); p.streetBet = r1(before + add); label = 'calls'; }
    }
    if (act === 'raise') {
      if (!opt.canRaise) { error = { move: mv, index: valid, reason: `${toAct} can't raise here.` }; break; }
      const to = r1(Math.min(Number(mv.to) || 0, opt.maxTo));
      if (to < opt.minTo && to < opt.maxTo) { error = { move: mv, index: valid, reason: `The smallest raise is to ${opt.minTo} BB.` }; break; }
      const raiseBy = to - tableBet;
      put(p, to - before);
      p.streetBet = to;
      if (raiseBy >= lastRaise) {
        lastRaise = raiseBy;
        // A full raise reopens the betting for everyone else.
        for (const pos of positions) if (pos !== toAct) P[pos].acted = false;
      }
      tableBet = Math.max(tableBet, to);
      label = before === 0 && opt.toCall === 0 && street !== 'preflop' ? 'bets' : 'raises to';
    }
    p.acted = true;
    const entry = {
      street, pos: toAct, act, to: p.streetBet, add: r1(p.streetBet - before), label,
      allIn: p.allIn && act !== 'fold' && act !== 'check', potAfter: pot,
    };
    log.push(entry);
    streets[streets.length - 1].moves.push(entry);
    valid++;
    turnIdx = (order.indexOf(toAct) + 1) % order.length;
    toAct = settle();
  }

  if (done === 'folded') toAct = null;
  const players = positions.map(pos => ({ ...P[pos] }));
  return {
    n, positions, players, street, pot, tableBet, toAct, done,
    winner: done === 'folded' ? live()[0] : null,
    options: toAct ? optionsFor(P[toAct], tableBet, lastRaise) : null,
    log, streets, valid, error, ante,
    order: street === 'preflop' ? preflopOrder(n) : postflopOrder(n),
  };
}

// What a player may do: check or call, and the raise range (to-amounts).
function optionsFor(p, tableBet, lastRaise) {
  const toCall = r1(Math.max(0, tableBet - p.streetBet));
  const maxTo = r1(p.streetBet + p.stack);
  // A player who has acted and wasn't re-opened by a full raise can only call.
  const reopened = !p.acted;
  const canRaise = reopened && maxTo > tableBet;
  const minTo = r1(Math.min(maxTo, tableBet === 0 ? Math.max(1, lastRaise) : tableBet + lastRaise));
  return { toCall: Math.min(toCall, p.stack), canCheck: toCall === 0, canRaise, minTo, maxTo, callAllIn: toCall >= p.stack };
}

// Moves that are still valid after the setup changed (players, stacks, seats).
export function validMoves(setup) {
  const s = buildSpot(setup);
  return s.error ? (setup.actions || []).slice(0, s.valid) : (setup.actions || []);
}

// Cards the board needs for the street the hand has reached.
export function boardNeeded(spot) {
  return BOARD_COUNT[spot.street] || 0;
}

// "UTG raises to 2.5 BB", "BB calls 1.5 BB", "BTN goes all in for 20 BB".
export function describeMove(m) {
  const bbs = x => `${fmtBB(x)} BB`;
  if (m.act === 'fold') return `${m.pos} folds`;
  if (m.act === 'check') return `${m.pos} checks`;
  if (m.act === 'call') return m.allIn ? `${m.pos} calls all in (${bbs(m.add)})` : `${m.pos} calls ${bbs(m.add)}`;
  if (m.allIn) return `${m.pos} goes all in for ${bbs(m.to)}`;
  return `${m.pos} ${m.label === 'bets' ? 'bets' : 'raises to'} ${bbs(m.to)}`;
}

export function fmtBB(x) {
  const v = Math.round(x * 10) / 10;
  return Number.isInteger(v) ? String(v) : v.toFixed(1);
}
