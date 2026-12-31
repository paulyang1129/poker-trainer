/**
 * Hand replay — turns a saved hand-history record (engine/handHistory.js) into
 * a list of frames that a replayer steps through one at a time.
 *
 * Frame kinds, in order:
 *   'deal'   — cards dealt and the blinds posted (always the first frame)
 *   'street' — a new street's cards come out (flop, turn, river); also the
 *              streets dealt with no betting after an all-in (the run-out)
 *   'action' — one seat acts (fold, check, call, bet, raise, all-in)
 *   'return' — a bet nobody called goes back to the seat that made it, when the
 *              betting on a street closes (records don't log this, so it's
 *              worked out from the bets: the top bet over the next biggest)
 *   'result' — the hand is over: who showed what, who won, every seat's net.
 *              `left` is true for a hand you left mid-hand (no showdown seen).
 *
 * Every frame is a full snapshot (board shown, pot, each seat's stack and bet
 * on this street), so stepping backwards is just showing an earlier frame.
 * A frame where you acted carries `decision`: what you faced (amount to call,
 * pot before you acted) and the grade saved with the action, if any.
 *
 * Amounts in records are chips added to the pot by that action, so a raise's
 * "raises to" size is the seat's total on the street after the action.
 * Pure: no React, window or storage.
 */

import { fmt as fmtChips } from './gtoLogic.js';

export const REPLAY_STREETS = ['preflop', 'flop', 'turn', 'river'];
const BOARD_SIZE = { preflop: 0, flop: 3, turn: 4, river: 5 };

// Cards on the table once a street has been dealt.
export function boardAt(board, street) {
  return (board || []).slice(0, BOARD_SIZE[street] ?? 0);
}


function makeSeats(record) {
  const ss = record?.startingStacks || {};
  const seats = [{
    id: 'player', name: 'You', isHero: true,
    position: record?.playerPosition ?? null,
    start: ss.player ?? 0,
  }];
  (ss.bots || []).forEach(b => seats.push({
    id: String(b.id), name: b.name || `Bot ${b.id}`, isHero: false,
    position: b.position ?? null, start: b.chips ?? 0,
  }));
  return seats.map(s => ({ ...s, stack: s.start, streetBet: 0, totalIn: 0, folded: false, allIn: false, last: null }));
}

function snapshot(seats) {
  return seats.map(s => ({ ...s }));
}

// "You call 2,000", "Alex raises to 6,000", "Blake goes all in for 40,000".
// `to` is the seat's total on this street after the action.
export function actionWords(name, isHero, action, amount, to) {
  const s = isHero ? '' : 's';
  switch (action) {
    case 'blind':  return `${name} post${s} ${fmtChips(amount)}`;
    case 'ante':   return `${name} post${s} an ante of ${fmtChips(amount)}`;
    case 'fold':   return `${name} fold${s}`;
    case 'check':  return `${name} check${s}`;
    case 'call':   return `${name} call${s} ${fmtChips(amount)}`;
    case 'bet':    return `${name} bet${s} ${fmtChips(amount)}`;
    case 'raise':  return `${name} raise${s} to ${fmtChips(to)}`;
    case 'all-in': return `${name} ${isHero ? 'go' : 'goes'} all in for ${fmtChips(to)}`;
    default:       return `${name} ${action}`;
  }
}

// Short word for a seat's last move on this street, shown beside the seat.
const LAST_WORD = { blind: 'Blind', fold: 'Fold', check: 'Check', call: 'Call', bet: 'Bet', raise: 'Raise', 'all-in': 'All in' };

const STREET_TITLE = { preflop: 'Preflop', flop: 'Flop', turn: 'Turn', river: 'River' };

export function buildReplay(record) {
  const seats = makeSeats(record);
  const byId = Object.fromEntries(seats.map(s => [s.id, s]));
  const board = record?.board || [];
  const actions = Array.isArray(record?.actions) ? record.actions : [];
  const frames = [];
  let pot = 0;
  let street = 'preflop';

  const seatFor = (actor) => {
    const id = String(actor);
    if (!byId[id]) {
      const s = { id, name: `Bot ${id}`, isHero: false, position: null, start: 0, stack: 0, streetBet: 0, totalIn: 0, folded: false, allIn: false, last: null };
      seats.push(s); byId[id] = s;
    }
    return byId[id];
  };

  const apply = (seat, entry) => {
    const amount = Math.max(0, entry.amount || 0);
    seat.stack -= amount;
    // An ante goes into the pot, not toward this street's bet.
    if (entry.action !== 'ante') seat.streetBet += amount;
    seat.totalIn += amount;
    pot += amount;
    if (entry.action === 'fold') seat.folded = true;
    if (entry.action === 'all-in' || (amount > 0 && seat.stack <= 0)) seat.allIn = true;
    seat.last = LAST_WORD[entry.action] ?? entry.action;
  };

  const push = (frame) => frames.push({
    ...frame, street, board: boardAt(board, street), pot, seats: snapshot(seats),
  });

  // When a street's betting closes, the part of the top bet that nobody matched
  // goes back to the seat that bet it (a raise over a short all-in, a bet over
  // your all-in call). Folded seats' bets count as matched chips: they stay in
  // the pot. The table does this (uncalledExcess / refundBotUncalled), but the
  // record only logs the chips put in, so without this the replay's pot and
  // stacks were off by the returned amount until the result.
  const returnUncalled = () => {
    let top = null, second = 0;
    seats.forEach(s => {
      if (!top || s.streetBet > top.streetBet) { if (top) second = Math.max(second, top.streetBet); top = s; }
      else second = Math.max(second, s.streetBet);
    });
    const back = top ? top.streetBet - second : 0;
    if (!top || back <= 0 || top.folded) return 0;
    top.stack += back;
    top.streetBet -= back;
    top.totalIn -= back;
    pot -= back;
    if (top.allIn && top.stack > 0) top.allIn = false;
    push({
      kind: 'return', actor: top.id, amount: back,
      text: `Nobody called the last ${fmtChips(back)}, so it goes back to ${top.isHero ? 'you' : top.name}.`,
    });
    returned += back;
    return back;
  };
  let returned = 0;

  // Deal: the blinds that open the hand.
  let i = 0;
  const blinds = [];
  let antes = 0;
  let anteEach = 0;
  while (i < actions.length && (actions[i]?.action === 'blind' || actions[i]?.action === 'ante')) {
    const e = actions[i];
    const seat = seatFor(e.actor);
    apply(seat, e);
    if (e.action === 'ante') { antes += Math.max(0, e.amount || 0); anteEach = Math.max(anteEach, e.amount || 0); }
    else blinds.push(`${seat.name} ${fmtChips(e.amount)}`);
    i++;
  }
  const anteWords = antes ? ` Antes: ${fmtChips(anteEach)} each (${fmtChips(antes)}).` : '';
  push({ kind: 'deal', actor: null, text: (blinds.length ? `Cards dealt. Blinds: ${blinds.join(', ')}.` : 'Cards dealt.') + anteWords });

  // Move to a later street: bets go into the pot (already counted), the new
  // cards come out. Streets skipped with no betting each get their own frame.
  const dealTo = (target) => {
    const from = REPLAY_STREETS.indexOf(street);
    const to = REPLAY_STREETS.indexOf(target);
    if (to > from) returnUncalled();
    for (let k = from + 1; k <= to; k++) {
      street = REPLAY_STREETS[k];
      seats.forEach(s => { s.streetBet = 0; s.last = null; });
      if (boardAt(board, street).length < BOARD_SIZE[street]) continue; // card missing from an old record
      push({ kind: 'street', actor: null, text: `${STREET_TITLE[street]} dealt.` });
    }
  };

  for (; i < actions.length; i++) {
    const e = actions[i];
    if (!e || typeof e !== 'object') continue;
    const st = REPLAY_STREETS.includes(e.street) ? e.street : street;
    if (REPLAY_STREETS.indexOf(st) > REPLAY_STREETS.indexOf(street)) dealTo(st);

    const seat = seatFor(e.actor);
    const tableBet = Math.max(0, ...seats.filter(s => !s.folded).map(s => s.streetBet));
    // What a call cost you then: never more than your stack (a bigger bet was a call all in).
    const toCall = Math.min(Math.max(0, tableBet - seat.streetBet), Math.max(0, seat.stack));
    const potBefore = pot;
    apply(seat, e);
    const text = actionWords(seat.name, seat.isHero, e.action, e.amount, seat.streetBet);
    const isDecision = seat.isHero && e.action !== 'blind' && e.action !== 'ante';
    push({
      kind: 'action', actor: seat.id, action: e.action, text,
      decision: isDecision ? { toCall, potBefore, action: e.action, amount: e.amount || 0, to: seat.streetBet, grade: e.grade || null, entry: e } : null,
    });
  }

  // Showdown when two or more seats are still in. Streets with no betting
  // (an all-in before the river) are dealt out first.
  // A hand you left (Stand Up mid-hand) ended for you there: the others may
  // still have played on, but no showdown was seen.
  const left = record?.result?.left === true
    || /^You (left|folded and left)\b/i.test(record?.result?.message || '');
  const live = seats.filter(s => !s.folded);
  const showdown = live.length >= 2 && !left;
  if (showdown && board.length >= 5) dealTo('river');
  // The last street's uncalled bet, when two or more live seats put chips in (a
  // no-op once the board is dealt out). When everyone else folded, the winner's
  // own bet just comes back with the pot (no step of its own), but the result
  // shows the pot without it: the record's pot counts it ("Pot $107,000" for a
  // 14,000 pot won by an uncalled 93,000 shove).
  if (showdown && live.filter(s => s.totalIn > 0).length >= 2) returnUncalled();
  let foldWinPot = null;
  if (!showdown && live.length === 1) {
    const top = live[0];
    const second = Math.max(0, ...seats.filter(s => s !== top).map(s => s.streetBet));
    if (top.streetBet > second) foldWinPot = pot - (top.streetBet - second);
  }

  // Result: hands turned face up, the pot paid out, each seat's end stack.
  const flows = Object.fromEntries((record?.players || []).map(p => [String(p.id), p]));
  const shown = {};
  if (showdown) {
    live.forEach(s => {
      if (s.isHero) { if (record?.playerHoleCards?.length) shown.player = record.playerHoleCards; }
      else if (record?.botHoleCards?.[s.id]) shown[s.id] = record.botHoleCards[s.id];
    });
  }
  seats.forEach(s => {
    const f = flows[s.id];
    s.streetBet = 0;
    s.last = null;
    s.end = f?.end ?? null;
    s.net = f?.net ?? null;
    if (f?.end != null) s.stack = f.end;
  });
  if (seats[0].net == null && record?.result?.playerNet != null) seats[0].net = record.result.playerNet;
  frames.push({
    kind: 'result', actor: null, street, board: boardAt(board, street), pot: foldWinPot ?? (returned > 0 ? pot : (record?.result?.pot ?? pot)),
    seats: snapshot(seats), showdown, shown, left,
    text: record?.result?.message || 'Hand over.',
    handName: record?.result?.handName || null,
    playerNet: record?.result?.playerNet ?? seats[0].net ?? 0,
  });

  frames.forEach((f, n) => { f.index = n; });
  return frames;
}

// Indexes of the frames where you made a decision (blinds don't count).
export function decisionIndexes(frames) {
  return frames.filter(f => f.decision).map(f => f.index);
}

// The first frame of each street, for the street jump buttons.
export function streetStarts(frames) {
  const starts = {};
  frames.forEach(f => { if (f.kind !== 'result' && starts[f.street] == null) starts[f.street] = f.index; });
  return starts;
}
