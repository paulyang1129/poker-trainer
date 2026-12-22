/**
 * friendTable.js — the rules for a table of real people (Play with friends).
 *
 * Bot Practice runs its hand inside BotPractice.jsx, and every seat but one is a
 * bot that acts instantly. A friends table is different: anyone can be the one
 * to act, and actions arrive one at a time over the network. So this module is a
 * small state machine: every change is a pure function that takes the table
 * state and returns a new one. The host's browser holds the real state and
 * sends each player `viewFor(state, playerId)`, which hides the deck and
 * everyone else's hole cards.
 *
 * Pure JS: no React, window or storage, so it runs in Node unit tests.
 *
 * A person who leaves keeps their chips: state.banked[playerId] holds the stack
 * they had when their seat freed up, and they get it back when they sit down
 * again (after a refresh or rejoining the table), so leaving never resets a
 * stack, up or down. It lives as long as the host's table does.
 *
 * Seats are numbered 0..maxSeats-1 clockwise. A seat is null when empty, else
 *   { playerId, name, avatar, chips, away, sittingOut, leaving, bot? }
 * Nobody plays for a person. A player who loses their connection (away) keeps
 * their full turn clock; when it runs out the table checks or folds that one
 * turn, like for anyone who runs out of time. Losing the connection or running
 * out of time sits a player out (sittingOut): they aren't dealt in again until
 * they tap "I'm back" (comeBack), even if they reconnect.
 * A bot seat (bot: true) is filled by the host; the host's browser makes its
 * decisions (botBrain/friendBots.js). Bots are never away, take a fresh stack
 * when they bust, and a hand only deals while at least one person is in it.
 * state.hand, while a hand is on (or its result is showing):
 *   { num, dealer, sb, bb, street, deck, board (all 5, dealt up front), shown
 *     (how many board cards are face up), pot (chips collected from finished
 *     streets), tableBet, minRaise, toAct, runout (true while an all-in board
 *     is being dealt out street by street; toAct is -1 then),
 *     players: { [seat]: Player }, result }
 *   Player: { hole, folded, streetBet, invested, acted, lastAction }
 */

import { buildSidePots, findPotWinners } from './sidePots.js';
import { evaluateBestHand, RANKS, SUITS } from './handEvaluator.js';

export const FRIEND_MAX_SEATS = 9;
// Every player at a table starts with the same stack. The host can pick any
// whole number of chips in this range; 100,000 unless they change it.
export const FRIEND_DEFAULT_STACK = 100_000;
export const FRIEND_MIN_STACK_BB = 10;          // at least 10 big blinds
export const FRIEND_MAX_STACK = 100_000_000;
export const STREET_ORDER = ['preflop', 'flop', 'turn', 'river'];
const SHOWN_AT = { preflop: 0, flop: 3, turn: 4, river: 5 };

export class TableError extends Error {}

// The starting stack a host typed, made safe: a whole number of chips between
// FRIEND_MIN_STACK_BB big blinds and FRIEND_MAX_STACK. Anything that isn't a
// number gets the default.
export function cleanStartingStack(raw, bigBlind = 100) {
  const n = Math.floor(Number(raw));
  if (!Number.isFinite(n) || n <= 0) return FRIEND_DEFAULT_STACK;
  return Math.min(FRIEND_MAX_STACK, Math.max(FRIEND_MIN_STACK_BB * bigBlind, n));
}

// Blinds for a buy-in: a normal buy-in is 100 big blinds, so the big blind is a
// hundredth of the starting stack, rounded to two significant figures to stay a
// tidy number (100,000 → 500/1,000; 250,000 → 1,250/2,500; 123,456 → 600/1,200).
export function blindsForStack(stack) {
  const raw = Math.max(2, Number(stack) / 100 || 0);
  const mag = Math.max(1, 10 ** (Math.floor(Math.log10(raw)) - 1));
  let bigBlind = Math.max(2, Math.round(raw / mag) * mag);
  if (bigBlind % 2) bigBlind += 1; // keep the small blind a whole number
  return { bigBlind, smallBlind: bigBlind / 2 };
}

export function createFriendTable({ bigBlind = 100, smallBlind, startingStack = FRIEND_DEFAULT_STACK, maxSeats = FRIEND_MAX_SEATS } = {}) {
  return {
    settings: { bigBlind, smallBlind: smallBlind ?? Math.floor(bigBlind / 2), startingStack: cleanStartingStack(startingStack, bigBlind), maxSeats },
    seats: Array(maxSeats).fill(null),
    banked: {},
    dealer: -1,
    handNum: 0,
    hand: null,
  };
}

// ── Small helpers ─────────────────────────────────────────────────────────────

// State is plain data (it also travels as JSON), so a JSON round trip is a deep copy.
const clone = (s) => JSON.parse(JSON.stringify(s));

export function seatOf(state, playerId) {
  return state.seats.findIndex(s => s && s.playerId === playerId);
}

export function handInProgress(state) {
  return !!state.hand && !state.hand.result;
}

// Next seat clockwise after `from` that passes `ok`, or -1.
function nextSeat(n, from, ok) {
  for (let k = 1; k <= n; k++) {
    const i = (from + k + n) % n;
    if (ok(i)) return i;
  }
  return -1;
}

function shuffledDeck(rng) {
  const deck = SUITS.flatMap(suit => RANKS.map(rank => ({ rank, suit })));
  for (let i = deck.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }
  return deck;
}

export function fmtChips(n) { return Number(n || 0).toLocaleString('en-US'); }

// ── Seating ───────────────────────────────────────────────────────────────────

// buyIn: how many chips a newcomer brings, from one big blind up to the
// starting stack (none means the whole starting stack). Someone coming back
// gets the stack they left with instead, whatever they ask for.
export function sitDown(state, seatIdx, { playerId, name, avatar, buyIn }) {
  if (!playerId) throw new TableError('Missing player.');
  if (seatIdx < 0 || seatIdx >= state.seats.length) throw new TableError('No such seat.');
  if (state.seats[seatIdx]) throw new TableError('That seat is taken.');
  if (seatOf(state, playerId) >= 0) throw new TableError('You already have a seat.');
  const banked = state.banked?.[playerId];
  const chips = banked ?? checkBuyIn(state, buyIn);
  const next = clone(state);
  // Back at the table: the chips they left with, else what they bought in for.
  if (next.banked) delete next.banked[playerId];
  next.seats[seatIdx] = {
    playerId, name: (name || 'Player').slice(0, 16), avatar: avatar || 'fox',
    chips, away: false, sittingOut: false, leaving: false,
  };
  return next;
}

// A seat frees up: a person's chips are kept for when they come back.
function freeSeat(state, seatIdx) {
  const s = state.seats[seatIdx];
  if (s && !s.bot) state.banked = { ...(state.banked || {}), [s.playerId]: s.chips };
  state.seats[seatIdx] = null;
}

// Leaving mid-hand folds the player now and frees the seat when the hand ends.
export function standUp(state, playerId) {
  const seat = seatOf(state, playerId);
  if (seat < 0) return state;
  let next = clone(state);
  const p = next.hand?.players?.[seat];
  if (handInProgress(next) && p && !p.folded) {
    next = applyAction(next, seat, { type: 'fold' }, { forced: true });
  }
  if (handInProgress(next) && next.hand.players[seat]) {
    next.seats[seat].leaving = true;
  } else {
    freeSeat(next, seat);
  }
  return next;
}

// Losing the connection also sits the player out; coming back online doesn't
// deal them in again until they say they're back.
export function setAway(state, playerId, away) {
  const seat = seatOf(state, playerId);
  if (seat < 0 || state.seats[seat].away === away) return state;
  const next = clone(state);
  next.seats[seat].away = away;
  if (away) next.seats[seat].sittingOut = true;
  return next;
}

// Sat out of the next hands: the player chose to, or their turn clock ran out.
// A hand they're already in plays on as normal. Bots never sit out.
export function sitOut(state, playerId) {
  const seat = seatOf(state, playerId);
  if (seat < 0 || state.seats[seat].bot || state.seats[seat].sittingOut) return state;
  const next = clone(state);
  next.seats[seat].sittingOut = true;
  return next;
}

// The player taps "I'm back": dealt in again from the next hand.
export function comeBack(state, playerId) {
  const seat = seatOf(state, playerId);
  if (seat < 0) throw new TableError('You are not seated.');
  if (!state.seats[seat].sittingOut && !state.seats[seat].away) return state;
  const next = clone(state);
  next.seats[seat].sittingOut = false;
  next.seats[seat].away = false;
  return next;
}

// The host fills an empty seat with a bot. id must start with BOT_ID_PREFIX.
export const BOT_ID_PREFIX = 'bot-';
export function addBot(state, seatIdx, { playerId, name, avatar }) {
  if (!String(playerId || '').startsWith(BOT_ID_PREFIX)) throw new TableError('Not a bot.');
  const next = sitDown(state, seatIdx, { playerId, name, avatar });
  next.seats[seatIdx].bot = true;
  return next;
}

// The host takes a bot off the table: like a person leaving, it folds now if
// it's in a hand and the seat frees up when the hand ends.
export function removeBot(state, seatIdx) {
  const s = state.seats[seatIdx];
  if (!s || !s.bot) throw new TableError('There’s no bot in that seat.');
  return standUp(state, s.playerId);
}

export const isBot = (seat) => !!seat && !!seat.bot;

// Play money: a busted player buys back in with any amount from one big blind
// up to the table's starting stack (no amount means the whole starting stack).
// They sit out until they do; it works between hands, or during a hand they
// aren't in, and they're dealt in from the next hand. Everyone sees the stack
// appear, and state.lastRebuy lets the screens say who added how much.
export function rebuyRange(state) {
  const max = state.settings.startingStack;
  return { min: Math.min(max, state.settings.bigBlind), max };
}

// A buy-in or rebuy amount, checked: whole chips, one big blind to the starting stack.
function checkBuyIn(state, amount) {
  const { min, max } = rebuyRange(state);
  const n = amount == null ? max : Math.floor(Number(amount));
  if (!Number.isFinite(n)) throw new TableError('Pick an amount.');
  if (n > max) throw new TableError(`The most you can bring is ${fmtChips(max)}.`);
  if (n < min) throw new TableError(`The least you can bring is ${fmtChips(min)}.`);
  return n;
}

export function rebuy(state, playerId, amount) {
  const seat = seatOf(state, playerId);
  if (seat < 0) throw new TableError('You are not seated.');
  if (handInProgress(state) && state.hand.players[seat]) throw new TableError('Wait for this hand to finish.');
  if (state.seats[seat].chips > 0) throw new TableError('You still have chips.');
  const n = checkBuyIn(state, amount);
  const next = clone(state);
  next.seats[seat].chips = n;
  next.lastRebuy = { seq: (state.lastRebuy?.seq || 0) + 1, seat, amount: n };
  return next;
}

// Dealt into the next hand: seated, has chips, connected, not sitting out and
// not on the way out. A busted bot counts: it takes a fresh stack when the hand
// is dealt.
const dealable = (s) => !!s && (s.chips > 0 || !!s.bot) && !s.leaving && !s.away && !s.sittingOut;

// Two players to deal to, at least one of them a person (bots don't play on
// their own when everyone has gone).
export function canStartHand(state) {
  if (handInProgress(state)) return false;
  const live = state.seats.filter(dealable);
  return live.length >= 2 && live.some(s => !s.bot);
}

// ── A hand ────────────────────────────────────────────────────────────────────

export function startHand(state, rng = Math.random) {
  if (!canStartHand(state)) throw new TableError('Need two players with chips to deal.');
  const next = clone(state);
  // Seats that were leaving go now, busted bots take a fresh stack, then
  // everyone with chips is dealt in.
  next.seats.forEach((s, i) => { if (s && s.leaving) freeSeat(next, i); });
  next.seats.forEach(s => { if (s && s.bot && s.chips <= 0) s.chips = next.settings.startingStack; });
  const n = next.seats.length;
  const inHand = (i) => dealable(next.seats[i]);
  const live = next.seats.map((_, i) => i).filter(inHand);

  const dealer = nextSeat(n, next.dealer < 0 ? n - 1 : next.dealer, inHand);
  const headsUp = live.length === 2;
  const sb = headsUp ? dealer : nextSeat(n, dealer, inHand);
  const bb = nextSeat(n, sb, inHand);

  const deck = shuffledDeck(rng);
  const players = {};
  // Deal one card at a time, starting left of the button, like a real dealer.
  const order = [];
  for (let i = nextSeat(n, dealer, inHand), k = 0; k < live.length; k++, i = nextSeat(n, i, inHand)) order.push(i);
  order.forEach(i => { players[i] = { hole: [], folded: false, streetBet: 0, invested: 0, acted: false, lastAction: null }; });
  for (let r = 0; r < 2; r++) order.forEach(i => players[i].hole.push(deck.pop()));
  const board = [deck.pop(), deck.pop(), deck.pop(), deck.pop(), deck.pop()];

  next.dealer = dealer;
  next.handNum += 1;
  next.hand = {
    num: next.handNum, dealer, sb, bb, street: 'preflop', board, shown: 0,
    pot: 0, tableBet: 0, minRaise: next.settings.bigBlind, toAct: -1, players, result: null,
    log: [],
  };

  const post = (seat, amt, label) => {
    const pay = Math.min(amt, next.seats[seat].chips);
    next.seats[seat].chips -= pay;
    players[seat].streetBet += pay;
    players[seat].invested += pay;
    players[seat].lastAction = `${label} ${fmtChips(pay)}`;
    next.hand.log.push({ seat, street: 'preflop', action: label, amount: pay, total: players[seat].streetBet });
  };
  post(sb, next.settings.smallBlind, 'SB');
  post(bb, next.settings.bigBlind, 'BB');
  next.hand.tableBet = Math.max(players[sb].streetBet, players[bb].streetBet);

  // Preflop the seat after the big blind acts first (heads-up that's the button).
  next.hand.toAct = bb;
  return advance(next, bb);
}

// What the player to act may do. null when it isn't their turn.
export function legalActions(state, seat) {
  const h = state.hand;
  if (!h || h.result || h.toAct !== seat) return null;
  const p = h.players[seat];
  const chips = state.seats[seat].chips;
  const toCall = Math.min(chips, h.tableBet - p.streetBet);
  const maxTarget = p.streetBet + chips;
  const minTarget = Math.min(maxTarget, h.tableBet === 0 ? state.settings.bigBlind : h.tableBet + h.minRaise);
  // Raising is possible when you have chips beyond the call and someone else could still respond.
  const others = Object.keys(h.players).map(Number)
    .filter(s => s !== seat && !h.players[s].folded && state.seats[s].chips > 0);
  const canRaise = maxTarget > h.tableBet && others.length > 0;
  return { toCall, canCheck: toCall === 0, canRaise, minTarget, maxTarget, betLabel: h.tableBet === 0 ? 'Bet' : 'Raise' };
}

/**
 * The player in `seat` acts. action: { type: 'fold'|'check'|'call'|'raise', amount }
 * where amount is the new TOTAL street bet for a bet or raise (an amount at or above
 * all your chips means all-in). Throws TableError for anything not allowed.
 */
export function act(state, playerId, action) {
  const seat = seatOf(state, playerId);
  if (seat < 0) throw new TableError('You are not seated.');
  return applyAction(state, seat, action);
}

export function applyAction(state, seat, action, { forced = false } = {}) {
  const h0 = state.hand;
  if (!h0 || h0.result) throw new TableError('No hand in progress.');
  if (!h0.players[seat] || h0.players[seat].folded) throw new TableError('You are not in this hand.');
  if (!forced && h0.toAct !== seat) throw new TableError('It is not your turn.');

  const next = clone(state);
  const h = next.hand;
  const p = h.players[seat];
  const s = next.seats[seat];
  const toCall = Math.min(s.chips, h.tableBet - p.streetBet);
  const pay = (amt) => { s.chips -= amt; p.streetBet += amt; p.invested += amt; };
  const record = (label, amount = 0) => {
    p.acted = true;
    p.lastAction = amount ? `${label} ${fmtChips(amount)}` : label;
    h.log.push({ seat, street: h.street, action: label.toLowerCase(), amount, total: p.streetBet });
  };

  let type = action?.type;
  if (type === 'check' && toCall > 0) throw new TableError(`You need ${fmtChips(toCall)} to call.`);
  if (type === 'bet') type = 'raise';

  if (type === 'fold') {
    p.folded = true;
    record('Fold');
  } else if (type === 'check') {
    record('Check');
  } else if (type === 'call') {
    if (toCall === 0) { record('Check'); }
    else { pay(toCall); record(s.chips === 0 ? 'All-in' : 'Call', toCall); }
  } else if (type === 'raise') {
    const legal = legalActions(state, seat);
    if (!legal?.canRaise) throw new TableError('You can’t raise here.');
    let target = Math.floor(Number(action.amount));
    if (!Number.isFinite(target)) throw new TableError('Pick an amount.');
    target = Math.min(target, legal.maxTarget);
    if (target < legal.minTarget) throw new TableError(`The smallest ${legal.betLabel.toLowerCase()} is ${fmtChips(legal.minTarget)}.`);
    const increment = target - h.tableBet;
    const wasBet = h.tableBet === 0;
    pay(target - p.streetBet);
    // A full raise sets the new minimum raise size; a short all-in doesn't.
    if (increment >= h.minRaise) h.minRaise = increment;
    h.tableBet = target;
    // Everyone else still in with chips has to answer the new bet.
    Object.entries(h.players).forEach(([k, q]) => { if (Number(k) !== seat && !q.folded) q.acted = false; });
    record(s.chips === 0 ? 'All-in' : wasBet ? 'Bet' : 'Raise', target);
  } else {
    throw new TableError('Unknown action.');
  }

  // A forced fold (someone left) only moves the turn on if it was their turn.
  if (forced && h0.toAct !== seat) return settleIfOver(next);
  return advance(next, seat);
}

// After a forced fold out of turn: the hand may be over, or the round may now be closed.
function settleIfOver(state) {
  const h = state.hand;
  const live = Object.keys(h.players).map(Number).filter(s => !h.players[s].folded);
  if (live.length === 1) return awardUncontested(state, live[0]);
  if (h.runout) return state; // the board is already running out
  if (roundClosed(state)) return endStreet(state);
  return state;
}

function roundClosed(state) {
  const h = state.hand;
  return Object.keys(h.players).map(Number).every(s => {
    const q = h.players[s];
    if (q.folded || state.seats[s].chips === 0) return true;
    return q.acted && q.streetBet === h.tableBet;
  });
}

// Move the action on from `fromSeat`, closing the street when nobody owes an action.
function advance(state, fromSeat) {
  const h = state.hand;
  const n = state.seats.length;
  const live = Object.keys(h.players).map(Number).filter(s => !h.players[s].folded);
  if (live.length === 1) return awardUncontested(state, live[0]);
  if (roundClosed(state)) return endStreet(state);
  h.toAct = nextSeat(n, fromSeat, (i) => {
    const q = h.players[i];
    return !!q && !q.folded && state.seats[i].chips > 0 && (!q.acted || q.streetBet < h.tableBet);
  });
  return state;
}

function endStreet(state) {
  const h = state.hand;
  const n = state.seats.length;
  Object.values(h.players).forEach(q => { h.pot += q.streetBet; q.streetBet = 0; q.acted = false; });
  h.tableBet = 0;
  h.minRaise = state.settings.bigBlind;
  const live = Object.keys(h.players).map(Number).filter(s => !h.players[s].folded);
  const canBet = live.filter(s => state.seats[s].chips > 0);

  if (h.street === 'river') return showdown(state);
  h.street = STREET_ORDER[STREET_ORDER.indexOf(h.street) + 1];
  h.shown = SHOWN_AT[h.street];
  if (canBet.length < 2) {
    // Everyone (but at most one) is all-in: nobody acts any more, and the rest
    // of the board comes out one street at a time (dealRunout), like a dealer
    // would, instead of all at once. "All-in" stays on the seats meanwhile.
    h.runout = true;
    h.toAct = -1;
    return state;
  }
  Object.values(h.players).forEach(q => { if (!q.folded) q.lastAction = null; });
  h.toAct = nextSeat(n, h.dealer, (i) => !!h.players[i] && !h.players[i].folded && state.seats[i].chips > 0);
  return state;
}

/**
 * During an all-in run-out (state.hand.runout): turn the next street face up,
 * or, once the river is out, go to the showdown. The host calls this on a timer
 * so every player sees the board come out at the same pace.
 */
export function dealRunout(state) {
  const h0 = state.hand;
  if (!h0 || h0.result || !h0.runout) return state;
  const next = clone(state);
  const h = next.hand;
  if (h.street === 'river') return showdown(next);
  h.street = STREET_ORDER[STREET_ORDER.indexOf(h.street) + 1];
  h.shown = SHOWN_AT[h.street];
  return next;
}

// The whole run-out at once, for code that doesn't show it (tests, simulations).
export function finishRunout(state) {
  let t = state;
  while (t.hand?.runout && !t.hand.result) t = dealRunout(t);
  return t;
}

function collectAll(h) {
  Object.values(h.players).forEach(q => { h.pot += q.streetBet; q.streetBet = 0; });
}

function awardUncontested(state, winner) {
  const h = state.hand;
  collectAll(h);
  state.seats[winner].chips += h.pot;
  h.toAct = -1;
  h.result = { winners: [{ seat: winner, amount: h.pot, handName: null }], returned: [], shown: {}, showdown: false };
  return state;
}

function showdown(state) {
  const h = state.hand;
  collectAll(h);
  const board = h.board;
  const participants = Object.keys(h.players).map(Number).map(seat => ({
    id: seat, investment: h.players[seat].invested, folded: h.players[seat].folded, holeCards: h.players[seat].hole,
  }));
  const pots = buildSidePots(participants);
  const won = {};       // chips won from pots two or more players could win
  const back = {};      // a pot only one player could win: their own uncalled chips coming back
  const n = state.seats.length;
  pots.forEach(pot => {
    if (pot.eligible.length === 1) {
      const only = pot.eligible[0].id;
      back[only] = (back[only] || 0) + pot.amount;
      return;
    }
    const winners = findPotWinners(pot.eligible, board)
      // Odd chips go to the first winner clockwise from the button.
      .sort((a, b) => ((a.id - h.dealer - 1 + n) % n) - ((b.id - h.dealer - 1 + n) % n));
    const share = Math.floor(pot.amount / winners.length);
    winners.forEach((w, k) => {
      won[w.id] = (won[w.id] || 0) + share + (k === 0 ? pot.amount - share * winners.length : 0);
    });
  });
  const shown = {};
  Object.keys(h.players).map(Number).forEach(seat => {
    if (!h.players[seat].folded) shown[seat] = h.players[seat].hole;
  });
  Object.entries(back).forEach(([seat, amount]) => { state.seats[seat].chips += amount; });
  const returned = Object.entries(back).map(([seat, amount]) => ({ seat: Number(seat), amount }));
  const winners = Object.entries(won).map(([seat, amount]) => {
    state.seats[seat].chips += amount;
    return { seat: Number(seat), amount, handName: evaluateBestHand([...h.players[seat].hole, ...board])?.name ?? null };
  });
  h.toAct = -1;
  h.result = { winners, returned, shown, showdown: true };
  return state;
}

// ── What each player may see ─────────────────────────────────────────────────

/**
 * The table as `playerId` may see it: no deck, no face-down board cards, and
 * other players' hole cards only when they were shown at showdown.
 */
export function viewFor(state, playerId) {
  const mySeat = playerId ? seatOf(state, playerId) : -1;
  const h = state.hand;
  const view = {
    settings: state.settings,
    seats: state.seats.map(s => s && { name: s.name, avatar: s.avatar, chips: s.chips, away: s.away, sittingOut: !!s.sittingOut, leaving: s.leaving, bot: !!s.bot }),
    dealer: state.dealer,
    handNum: state.handNum,
    mySeat,
    canStart: canStartHand(state),
    lastRebuy: state.lastRebuy || null,
    // Chips this viewer left the table with, if any: they come back on sitting down.
    myBanked: playerId && state.banked && playerId in state.banked ? state.banked[playerId] : null,
    hand: null,
    legal: null,
  };
  if (!h) return view;
  const players = {};
  Object.entries(h.players).forEach(([k, q]) => {
    const seat = Number(k);
    const revealed = h.result?.shown?.[seat];
    players[seat] = {
      folded: q.folded, streetBet: q.streetBet, invested: q.invested, acted: q.acted, lastAction: q.lastAction,
      hole: seat === mySeat ? q.hole : (revealed || null),
    };
  });
  view.hand = {
    num: h.num, dealer: h.dealer, sb: h.sb, bb: h.bb, street: h.street,
    board: h.board.slice(0, h.shown), pot: h.pot, tableBet: h.tableBet, minRaise: h.minRaise,
    toAct: h.toAct, runout: !!h.runout, players, result: h.result,
    potTotal: h.pot + Object.values(h.players).reduce((t, q) => t + q.streetBet, 0),
  };
  view.legal = mySeat >= 0 ? legalActions(state, mySeat) : null;
  return view;
}

export function totalChips(state) {
  const onTable = state.seats.reduce((t, s) => t + (s ? s.chips : 0), 0);
  const h = state.hand;
  if (!h || h.result) return onTable;
  return onTable + h.pot + Object.values(h.players).reduce((t, q) => t + q.streetBet, 0);
}
