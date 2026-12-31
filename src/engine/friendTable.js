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
 *   { playerId, name, avatar, look, chips, away, sittingOut, leaving, bot? }
 *   look: the items they wear from the item shop ({ frame, title, table }, engine/cosmetics.js)
 * Nobody plays for a person. A player who loses their connection (away) keeps
 * their full turn clock; when it runs out the table checks or folds that one
 * turn, like for anyone who runs out of time. Losing the connection or running
 * out of time sits a player out (sittingOut): they aren't dealt in again until
 * they tap "I'm back" (comeBack), even if they reconnect.
 * The host has a few admin powers (host-only messages in friendSession.js):
 * give or take chips (adjustChips), sit a player out, remove a player from
 * the table for good (kickPlayer: they can't sit down again at this table),
 * and change the blinds and starting stack (changeSettings). Chip changes and
 * new settings never touch a hand that's being played: for a player in the
 * hand the change waits until it ends (state.pendingChips), and new blinds
 * start with the next deal (state.nextSettings). Everyone sees every change
 * (state.lastAdjust / state.lastSettings). The host can also set a stack to an
 * exact amount between that player's hands (setChips) and move a player to an
 * empty seat between hands (moveSeat, state.lastMove).
 * A bot seat (bot: true) is filled by the host; the host's browser makes its
 * decisions (botBrain/friendBots.js). Bots are never away, take a fresh stack
 * when they bust, and a hand only deals while at least one person is in it.
 * state.hand, while a hand is on (or its result is showing):
 *   { num, dealer, sb, bb, street, deck, board (all 5, dealt up front), shown
 *     (how many board cards are face up), pot (chips collected from finished
 *     streets), tableBet, minRaise, toAct, runout (true while an all-in board
 *     is being dealt out street by street; toAct is -1 then),
 *     players: { [seat]: Player }, result }
 *   Player: { playerId, hole, folded, streetBet, invested, acted, lastAction, facedBet }
 *     playerId: who was dealt these cards (a freed seat can get a new player
 *     while the result still shows; only the one dealt in sees the cards).
 *     facedBet: the table bet right after this player's last own action this
 *     street (null before they act): decides whether they may raise again.
 */

import { buildSidePots, findPotWinners, splitPot } from './sidePots.js';
import { evaluateBestHand, RANKS, SUITS } from './handEvaluator.js';
import { cleanLook, sameLook } from './cosmetics.js';
import { sngView } from './friendSng.js';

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

// A map keyed by player id (banked, banned, pendingChips, pendingMoves), read
// for that id's own entry only: an id like "__proto__" or "constructor" must
// never read what every object inherits.
// (Object.prototype.hasOwnProperty, not Object.hasOwn: that is Safari 15.4+, and the iOS app runs from 15.0.)
const own = (map, id) => (map && id != null && Object.prototype.hasOwnProperty.call(map, id) ? map[id] : undefined);

/**
 * Which turn a move is for: the hand, street, seat to act and how many actions
 * the hand has had. The browser sends it with each move (from its view) and the
 * server refuses a move whose turn has moved on (friendServer.js), so a late
 * Call can't land on a bet it was never meant for.
 */
export function actTurnKey(hand) {
  return hand ? `${hand.num}:${hand.street}:${hand.toAct}:${(hand.log || []).length}` : '';
}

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
export function sitDown(state, seatIdx, { playerId, name, avatar, look, buyIn }) {
  if (!playerId) throw new TableError('Missing player.');
  // A whole seat number only: 1.5 or NaN would write a seat the next copy drops,
  // after the banked chips were already handed over (and so lost).
  if (!Number.isInteger(seatIdx) || seatIdx < 0 || seatIdx >= state.seats.length) throw new TableError('No such seat.');
  if (state.seats[seatIdx]) throw new TableError('That seat is taken.');
  if (savedSeat(state, seatIdx)) throw new TableError('That seat is saved for someone moving there after this hand.');
  if (isBanned(state, playerId)) throw new TableError(REMOVED_MSG);
  if (seatOf(state, playerId) >= 0) throw new TableError('You already have a seat.');
  const banked = own(state.banked, playerId);
  const chips = banked ?? checkBuyIn(state, buyIn);
  const next = clone(state);
  // Back at the table: the chips they left with, else what they bought in for.
  if (next.banked) delete next.banked[playerId];
  // sid: this sit-down's own number, so a host button aimed at the player who sat
  // here a moment ago can't land on someone who took the seat since (hostDo).
  next.sitSeq = (state.sitSeq || 0) + 1;
  next.seats[seatIdx] = {
    playerId, name: (name || 'Player').slice(0, 16), avatar: avatar || 'fox', look: cleanLook(look),
    chips, away: false, sittingOut: false, leaving: false, sid: next.sitSeq,
  };
  return next;
}

// A seated player put on or took off an item (item shop): everyone sees the
// new look with the next view. Not seated: nothing changes (same state back).
export function setLook(state, playerId, look) {
  const i = seatOf(state, playerId);
  if (i < 0 || state.seats[i].bot) return state;
  const clean = cleanLook(look);
  if (sameLook(state.seats[i].look, clean)) return state;
  const next = clone(state);
  next.seats[i].look = clean;
  return next;
}

// A seat frees up: a person's chips are kept for when they come back.
function freeSeat(state, seatIdx) {
  const s = state.seats[seatIdx];
  if (s && !s.bot) state.banked = { ...(state.banked || {}), [s.playerId]: s.chips };
  if (s && own(state.pendingMoves, s.playerId) != null) {
    state.pendingMoves = { ...state.pendingMoves };
    delete state.pendingMoves[s.playerId];
  }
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
  if (seat < 0) return state;
  const s = state.seats[seat];
  // Coming back online after tapping Leave (the seat is still held because the
  // hand is on) means they're back at the table: keep the seat.
  const rejoined = !away && s.leaving && !s.bot;
  if (s.away === away && !rejoined) return state;
  const next = clone(state);
  next.seats[seat].away = away;
  if (away) next.seats[seat].sittingOut = true;
  if (rejoined) next.seats[seat].leaving = false;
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
  if (!state.seats[seat].sittingOut && !state.seats[seat].away && !state.seats[seat].leaving) return state;
  const next = clone(state);
  next.seats[seat].sittingOut = false;
  next.seats[seat].away = false;
  // Tapped Leave earlier in this hand, then came back: they keep the seat.
  next.seats[seat].leaving = false;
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

// ── Host powers ───────────────────────────────────────────────────────────────
// Only the host's own screen can send these (HostSession.hostDo); a guest's
// message with the same name is ignored.

export const REMOVED_MSG = 'The host removed you from this table.';
export const isBanned = (state, playerId) => !!own(state.banned, playerId);

// Still in the hand being played (a folded player's stack is out of play already).
const inLiveHand = (state, seat) => handInProgress(state) && !!state.hand.players[seat] && !state.hand.players[seat].folded;

// Change one seat's stack by `delta` (whole chips, + to give, − to take), never
// below 0 or above FRIEND_MAX_STACK. Returns the change actually made.
function changeStack(state, seat, delta, later = false) {
  const s = state.seats[seat];
  const before = s.chips;
  s.chips = Math.min(FRIEND_MAX_STACK, Math.max(0, before + delta));
  const amount = s.chips - before;
  if (amount) state.lastAdjust = { seq: (state.lastAdjust?.seq || 0) + 1, seat, amount, later };
  return amount;
}

/**
 * The host gives (delta > 0) or takes (delta < 0) chips from the player in
 * `seatIdx`. Someone who isn't in the hand being played (or has folded) gets
 * the change now; for a player still in it, it waits until the hand is over (their chips are part
 * of the bets until then), and state.lastAdjust.later says so.
 */
export function adjustChips(state, seatIdx, delta) {
  const s = state.seats[seatIdx];
  if (!s) throw new TableError('Nobody is in that seat.');
  const d = Math.trunc(Number(delta));
  if (!Number.isFinite(d) || d === 0) throw new TableError('Pick an amount.');
  const next = clone(state);
  if (inLiveHand(state, seatIdx)) {
    const pending = { ...(next.pendingChips || {}) };
    const total = (own(pending, s.playerId) || 0) + d;
    if (total) pending[s.playerId] = total; else delete pending[s.playerId];
    next.pendingChips = pending;
    next.lastAdjust = { seq: (state.lastAdjust?.seq || 0) + 1, seat: seatIdx, amount: d, later: true };
    return next;
  }
  if (d < 0 && -d > s.chips) throw new TableError(`${s.name} only has ${fmtChips(s.chips)} chips.`);
  if (d > 0 && s.chips >= FRIEND_MAX_STACK) throw new TableError(`${s.name} already has the most chips a stack can hold.`);
  changeStack(next, seatIdx, d);
  return next;
}

/**
 * The host sets the stack in `seatIdx` to exactly `chips` (0 up to
 * FRIEND_MAX_STACK). Only for someone not still in the hand being played: their
 * stack is tied up in the bets until it ends, so the host gives or takes chips
 * then instead. A change still waiting for the hand to end is replaced by this.
 * state.lastAdjust carries `set` (the new stack) so everyone's note says so.
 */
export function setChips(state, seatIdx, chips) {
  const s = state.seats[seatIdx];
  if (!s) throw new TableError('Nobody is in that seat.');
  const target = Math.trunc(Number(chips));
  if (!Number.isFinite(target) || target < 0) throw new TableError('Pick a stack.');
  if (target > FRIEND_MAX_STACK) throw new TableError(`The largest stack is ${fmtChips(FRIEND_MAX_STACK)}.`);
  if (inLiveHand(state, seatIdx)) {
    throw new TableError(`${s.name} is in this hand. Set their stack when it ends, or give or take chips now.`);
  }
  const hadPending = !!own(state.pendingChips, s.playerId);
  if (target === s.chips && !hadPending) throw new TableError(`${s.name} already has ${fmtChips(target)} chips.`);
  const next = clone(state);
  if (hadPending) delete next.pendingChips[s.playerId];
  const before = s.chips;
  next.seats[seatIdx].chips = target;
  next.lastAdjust = { seq: (state.lastAdjust?.seq || 0) + 1, seat: seatIdx, amount: target - before, set: target, later: false };
  return next;
}

/**
 * The host moves the player in `from` to the empty seat `to`. With no hand
 * being played it happens now (the last hand's cards come off the felt, as
 * they were laid out by seat). During a hand it waits until just before the
 * next deal (state.pendingMoves, playerId → seat), so nobody changes places in
 * the middle of the betting; the seat is kept free for them until then. They
 * keep their stack and everything else, and the button stays where it was, so
 * the next deal carries on clockwise from there. state.lastMove tells everyone
 * (later: true while it waits).
 */
export function moveSeat(state, from, to) {
  const s = state.seats[from];
  if (!s) throw new TableError('Nobody is in that seat.');
  if (!Number.isInteger(to) || to < 0 || to >= state.seats.length) throw new TableError('There is no such seat.');
  if (to === from) {
    // Moving back to where they sit calls off a move that was waiting.
    if (own(state.pendingMoves, s.playerId) == null) throw new TableError(`${s.name} is already in that seat.`);
    const next = clone(state);
    delete next.pendingMoves[s.playerId];
    next.lastMove = { seq: (state.lastMove?.seq || 0) + 1, from, to, name: s.name, later: false, stay: true };
    return next;
  }
  if (state.seats[to]) throw new TableError('That seat is taken.');
  const holder = Object.entries(state.pendingMoves || {}).find(([id, seat]) => seat === to && id !== s.playerId);
  if (holder) throw new TableError('That seat is saved for someone moving there after this hand.');
  const next = clone(state);
  const seq = (state.lastMove?.seq || 0) + 1;
  if (handInProgress(state)) {
    next.pendingMoves = { ...(next.pendingMoves || {}), [s.playerId]: to };
    next.lastMove = { seq, from, to, name: s.name, later: true };
    return next;
  }
  if (next.pendingMoves) delete next.pendingMoves[s.playerId];
  next.seats[to] = next.seats[from];
  next.seats[from] = null;
  next.hand = null;
  next.lastMove = { seq, from, to, name: s.name, later: false };
  return next;
}

// A seat kept free for a player moving there after this hand.
const savedSeat = (state, seatIdx) => Object.values(state.pendingMoves || {}).includes(seatIdx);

// Just before a deal, players the host moved during the last hand take their
// new seats (if they're still at the table and the seat is still free).
function applyPendingMoves(state) {
  const moves = state.pendingMoves;
  if (!moves) return state;
  delete state.pendingMoves;
  Object.entries(moves).forEach(([playerId, to]) => {
    const from = seatOf(state, playerId);
    if (from < 0 || from === to || state.seats[to]) return;
    state.seats[to] = state.seats[from];
    state.seats[from] = null;
  });
  return state;
}

// At the end of a hand, chip changes the host made during it land.
function applyPendingChips(state) {
  const pending = state.pendingChips;
  if (!pending || !Object.keys(pending).length) return state;
  delete state.pendingChips;
  Object.entries(pending).forEach(([playerId, d]) => {
    const seat = seatOf(state, playerId);
    if (seat >= 0) changeStack(state, seat, d);
  });
  return state;
}

// The host sits a player out of the next hands (a hand they're in plays on).
// They're dealt in again once they tap "I'm back".
export function hostSitOut(state, seatIdx) {
  const s = state.seats[seatIdx];
  if (!s) throw new TableError('Nobody is in that seat.');
  if (s.bot) throw new TableError('Bots don’t sit out. Remove the bot instead.');
  return sitOut(state, s.playerId);
}

// The host removes a person from the table: they fold now if they're in a
// hand, their seat frees up, and they can't sit down at this table again.
export function kickPlayer(state, seatIdx) {
  const s = state.seats[seatIdx];
  if (!s) throw new TableError('Nobody is in that seat.');
  if (s.bot) return removeBot(state, seatIdx);
  const next = standUp(state, s.playerId);
  next.banned = { ...(next.banned || {}), [s.playerId]: true };
  if (next.pendingChips) delete next.pendingChips[s.playerId];
  return next;
}

/**
 * The host changes the big blind (small blind = half of it) and/or the starting
 * stack. The stack must be at least FRIEND_MIN_STACK_BB big blinds. With no hand
 * being played it applies now, otherwise from the next deal (state.nextSettings).
 * The starting stack is also the most anyone can buy back in for, and what a
 * new player or a busted bot gets.
 */
export function changeSettings(state, { bigBlind, startingStack } = {}) {
  const cur = { ...state.settings, ...(state.nextSettings || {}) };
  const bb = bigBlind == null ? cur.bigBlind : Math.floor(Number(bigBlind));
  const stack = startingStack == null ? cur.startingStack : Math.floor(Number(startingStack));
  if (!Number.isFinite(bb) || bb < 2) throw new TableError('The big blind must be at least 2.');
  if (!Number.isFinite(stack) || stack <= 0) throw new TableError('Pick a starting stack.');
  if (stack > FRIEND_MAX_STACK) throw new TableError(`The largest stack is ${fmtChips(FRIEND_MAX_STACK)}.`);
  if (stack < FRIEND_MIN_STACK_BB * bb) {
    throw new TableError(`The starting stack must be at least ${FRIEND_MIN_STACK_BB} big blinds (${fmtChips(FRIEND_MIN_STACK_BB * bb)}).`);
  }
  const settings = { bigBlind: bb, smallBlind: Math.floor(bb / 2), startingStack: stack };
  const next = clone(state);
  const later = handInProgress(state);
  if (later) next.nextSettings = settings;
  else { next.settings = { ...next.settings, ...settings }; delete next.nextSettings; }
  next.lastSettings = { seq: (state.lastSettings?.seq || 0) + 1, ...settings, later };
  return next;
}

// Run it twice (the host's choice): from the next hand dealt, an all-in before
// the river deals the rest of the board twice and each run wins half the pot.
export function setRunTwice(state, on) {
  const want = !!on;
  if (!!state.settings.runTwice === want) return state;
  const next = clone(state);
  next.settings = { ...next.settings, runTwice: want };
  if (next.nextSettings) next.nextSettings = { ...next.nextSettings, runTwice: want };
  return next;
}

// Run it twice, each player's own choice (second gap review #12): with the
// host's run it twice on, an all-in runs twice only when every player still in
// wants it (Settings: twice or once; bots always agree). Kept per player id,
// only "once" is stored.
export function setRunPref(state, playerId, twice) {
  if (!playerId) return state;
  const want = twice !== false;
  const has = own(state.runPrefs, playerId) === false;
  if (has === !want) return state;
  const next = clone(state);
  const prefs = { ...(next.runPrefs || {}) };
  if (want) delete prefs[playerId]; else prefs[playerId] = false;
  next.runPrefs = prefs;
  return next;
}
const wantsTwice = (state, seat) => {
  const st = state.seats[seat];
  return !st || !!st.bot || own(state.runPrefs, st.playerId) !== false;
};

// Rabbit hunt (second gap review #16, the host's choice): when a hand ends
// before the river, everyone sees the board cards that would have come.
export function setRabbitHunt(state, on) {
  const want = !!on;
  if (!!state.settings.rabbitHunt === want) return state;
  const next = clone(state);
  next.settings = { ...next.settings, rabbitHunt: want };
  if (next.nextSettings) next.nextSettings = { ...next.nextSettings, rabbitHunt: want };
  return next;
}

// Dealt into the next hand: seated, has chips, connected, not sitting out and
// not on the way out. A busted bot counts: it takes a fresh stack when the hand
// is dealt.
// In a Sit & Go (engine/friendSng.js) a busted bot is out, like everyone else.
const dealable = (s, sngOn = false) => !!s && (s.chips > 0 || (!!s.bot && !sngOn)) && !s.leaving && !s.away && !s.sittingOut;

// Two players to deal to, at least one of them a person (bots don't play on
// their own when everyone has gone).
export function canStartHand(state) {
  if (handInProgress(state)) return false;
  const live = state.seats.filter(s => dealable(s, !!state.sng?.active));
  return live.length >= 2 && live.some(s => !s.bot);
}

// ── A hand ────────────────────────────────────────────────────────────────────

export function startHand(state, rng = Math.random) {
  if (!canStartHand(state)) throw new TableError('Need two players with chips to deal.');
  const next = clone(state);
  // New blinds or starting stack the host picked during the last hand start now.
  if (next.nextSettings) { next.settings = { ...next.settings, ...next.nextSettings }; delete next.nextSettings; }
  // Seats that were leaving go now, busted bots take a fresh stack, then
  // everyone with chips is dealt in.
  next.seats.forEach((s, i) => { if (s && s.leaving) freeSeat(next, i); });
  applyPendingMoves(next);
  if (!next.sng?.active) next.seats.forEach(s => { if (s && s.bot && s.chips <= 0) s.chips = next.settings.startingStack; });
  const n = next.seats.length;
  const inHand = (i) => dealable(next.seats[i], !!next.sng?.active);
  const live = next.seats.map((_, i) => i).filter(inHand);

  let dealer = nextSeat(n, next.dealer < 0 ? n - 1 : next.dealer, inHand);
  const headsUp = live.length === 2;
  // Going heads-up (someone left): the button moves on as usual, but nobody
  // posts the big blind twice in a row, so the one who just had it takes the
  // button (heads-up the button is the small blind).
  const lastBB = state.hand?.players?.[state.hand.bb]?.playerId;
  if (headsUp && lastBB) {
    const other = nextSeat(n, dealer, inHand);
    if (next.seats[other]?.playerId === lastBB) dealer = other;
  }
  const sb = headsUp ? dealer : nextSeat(n, dealer, inHand);
  const bb = nextSeat(n, sb, inHand);

  const deck = shuffledDeck(rng);
  const players = {};
  // Deal one card at a time, starting left of the button, like a real dealer.
  const order = [];
  for (let i = nextSeat(n, dealer, inHand), k = 0; k < live.length; k++, i = nextSeat(n, i, inHand)) order.push(i);
  order.forEach(i => {
    players[i] = { playerId: next.seats[i].playerId, hole: [], folded: false, streetBet: 0, invested: 0, acted: false, lastAction: null, facedBet: null };
  });
  for (let r = 0; r < 2; r++) order.forEach(i => players[i].hole.push(deck.pop()));
  const board = [deck.pop(), deck.pop(), deck.pop(), deck.pop(), deck.pop()];
  // Cards for a second run, dealt now too (the deck isn't kept), seen only if
  // an all-in before the river is run twice.
  const board2 = next.settings.runTwice ? [deck.pop(), deck.pop(), deck.pop(), deck.pop(), deck.pop()] : null;

  next.dealer = dealer;
  next.handNum += 1;
  next.hand = {
    num: next.handNum, dealer, sb, bb, street: 'preflop', board, shown: 0,
    pot: 0, tableBet: 0, minRaise: next.settings.bigBlind, toAct: -1, players, result: null,
    log: [],
  };
  if (board2) next.hand.board2 = board2;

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
  // The price to come in is the full big blind even when the big blind is
  // all-in for less (a short stack can't make the game cheaper for everyone
  // else); chips beyond what the short blind can match come back via side pots.
  next.hand.tableBet = Math.max(next.settings.bigBlind, players[sb].streetBet, players[bb].streetBet);

  // Preflop the seat after the big blind acts first (heads-up that's the button).
  next.hand.toAct = bb;
  return advance(next, bb);
}

// What the player to act may do. null when it isn't their turn.
/**
 * What `seat` has to put in to call. Normally the table bet less their street
 * bet. When everyone else still in is all-in, only what they actually put in
 * needs matching: a big blind all-in for less leaves the table bet at the full
 * blind, and anything above their all-in would come straight back. Works on a
 * hand and seats as the state or a player's view has them.
 */
export function friendCallCost(hand, seats, seat) {
  const p = hand.players[seat];
  const chips = seats[seat]?.chips ?? 0;
  let target = hand.tableBet;
  const others = Object.keys(hand.players).map(Number).filter(s => s !== seat);
  const liveWithChips = others.some(s => !hand.players[s].folded && (seats[s]?.chips ?? 0) > 0);
  if (!liveWithChips) {
    target = Math.min(target, Math.max(0, ...others.map(s => hand.players[s].streetBet || 0)));
  }
  return Math.max(0, Math.min(chips, target - p.streetBet));
}

export function legalActions(state, seat) {
  const h = state.hand;
  // seat < 0: nobody's turn (toAct is -1 during a run-out and between hands).
  if (!h || h.result || seat < 0 || h.toAct !== seat) return null;
  const p = h.players[seat];
  const chips = state.seats[seat].chips;
  const toCall = friendCallCost(h, state.seats, seat);
  const maxTarget = p.streetBet + chips;
  const minTarget = Math.min(maxTarget, h.tableBet === 0 ? state.settings.bigBlind : h.tableBet + h.minRaise);
  // Raising is possible when you have chips beyond the call and someone else could still respond.
  const others = Object.keys(h.players).map(Number)
    .filter(s => s !== seat && !h.players[s].folded && state.seats[s].chips > 0);
  // A player who has already acted this street may only raise again if what was
  // added since their last action adds up to at least a full raise (TDA rule:
  // an all-in for less than a full raise, or several short all-ins that together
  // are less, doesn't reopen the betting). They can still call or fold. Someone
  // who hasn't acted yet (facedBet null) keeps every option, e.g. the BB option.
  const reopened = p.facedBet == null || h.tableBet - p.facedBet >= h.minRaise;
  const canRaise = maxTarget > h.tableBet && others.length > 0 && reopened;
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
  const toCall = friendCallCost(h, next.seats, seat);
  const pay = (amt) => { s.chips -= amt; p.streetBet += amt; p.invested += amt; };
  const record = (label, amount = 0) => {
    p.acted = true;
    // The bet this player has now answered (see legalActions: re-opening).
    p.facedBet = h.tableBet;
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
    // Everyone else still in with chips has to answer the new bet. Whether they
    // may raise again depends on facedBet (a short all-in leaves those who
    // already acted only call or fold).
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
  if (roundClosed(state) || nobodyToRespond(state)) return endStreet(state);
  return state;
}

// At most one player still in has chips, and they've matched the bet: there is
// nobody left to bet against, so giving them a turn would only run their clock.
function nobodyToRespond(state) {
  const h = state.hand;
  const canBet = Object.keys(h.players).map(Number)
    .filter(s => !h.players[s].folded && state.seats[s].chips > 0);
  if (canBet.length !== 1) return canBet.length === 0;
  // The one who can still bet only has to match what the others actually put
  // in: tableBet stays at the full big blind when the big blind is all-in for
  // less, and asking them to call or fold that would cost chips for nothing.
  const top = Math.max(0, ...Object.keys(h.players).map(Number)
    .filter(s => s !== canBet[0] && !h.players[s].folded).map(s => h.players[s].streetBet));
  return h.players[canBet[0]].streetBet >= top;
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
  if (roundClosed(state) || nobodyToRespond(state)) return endStreet(state);
  h.toAct = nextSeat(n, fromSeat, (i) => {
    const q = h.players[i];
    return !!q && !q.folded && state.seats[i].chips > 0 && (!q.acted || q.streetBet < h.tableBet);
  });
  return state;
}

function endStreet(state) {
  const h = state.hand;
  const n = state.seats.length;
  returnUncalled(state);
  Object.values(h.players).forEach(q => { h.pot += q.streetBet; q.streetBet = 0; q.acted = false; q.facedBet = null; });
  h.tableBet = 0;
  h.minRaise = state.settings.bigBlind;
  const live = Object.keys(h.players).map(Number).filter(s => !h.players[s].folded);
  const canBet = live.filter(s => state.seats[s].chips > 0);

  if (h.street === 'river') return showdown(state);
  const commonCards = SHOWN_AT[h.street];
  h.street = STREET_ORDER[STREET_ORDER.indexOf(h.street) + 1];
  h.shown = SHOWN_AT[h.street];
  if (canBet.length < 2) {
    // Run it twice: the cards still to come are dealt on two boards.
    if (h.board2 && live.length >= 2) {
      if (live.every(seat => wantsTwice(state, seat))) { h.twice = true; h.twiceFrom = commonCards; }
      else h.runOnce = true;   // someone still in chose to run it once
    }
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

// The part of the street's biggest bet that nobody matched (everyone else
// folded or is all-in for less) goes back to its owner before the street's
// chips go in the pot, as a dealer would hand it back. Folded players' bets
// count: their chips stay in the pot, so they matched up to their own level.
function returnUncalled(state) {
  const h = state.hand;
  const bets = Object.keys(h.players).map(Number).map(k => [k, h.players[k].streetBet]);
  const [top, topBet] = bets.reduce((a, b) => (b[1] > a[1] ? b : a));
  const second = Math.max(0, ...bets.filter(([k]) => k !== top).map(([, b]) => b));
  const back = topBet - second;
  const q = h.players[top];
  // A folded player's chips are dead, even the biggest bet (someone who left or ran
  // out of time with the big blind in): nothing goes back to them.
  if (back <= 0 || q.folded) return;
  q.streetBet -= back;
  q.invested -= back;
  state.seats[top].chips += back;
}

function collectAll(h) {
  Object.values(h.players).forEach(q => { h.pot += q.streetBet; q.streetBet = 0; });
}

function awardUncontested(state, winner) {
  const h = state.hand;
  // A bet nobody called goes back first, so the pot won is only what others put in
  // plus the winner's matched chips ("wins 12,000", not 16,000 with their own 4,000).
  returnUncalled(state);
  collectAll(h);
  state.seats[winner].chips += h.pot;
  h.toAct = -1;
  h.result = { winners: [{ seat: winner, amount: h.pot, handName: null }], returned: [], shown: {}, showdown: false };
  return applyPendingChips(state);
}

// The second run's board: the cards everyone saw before the all-in, then the
// second run's own cards.
export function secondBoard(h) {
  if (!h?.twice || !Array.isArray(h.board2)) return null;
  return [...h.board.slice(0, h.twiceFrom), ...h.board2.slice(h.twiceFrom)];
}

function showdown(state) {
  const h = state.hand;
  collectAll(h);
  if (h.twice) return showdownTwice(state);
  const board = h.board;
  const participants = Object.keys(h.players).map(Number).map(seat => ({
    id: seat, investment: h.players[seat].invested, folded: h.players[seat].folded, holeCards: h.players[seat].hole,
  }));
  const pots = buildSidePots(participants);
  const won = {};       // chips won
  const back = {};      // the top live player's own chips nobody else put in as much as: returned
  const n = state.seats.length;
  pots.forEach(pot => {
    if (pot.eligible.length === 1) {
      // Uncontested, but folded players' chips in it are won, not returned.
      const only = pot.eligible[0].id;
      won[only] = (won[only] || 0) + pot.amount;
      return;
    }
    const winners = findPotWinners(pot.eligible, board);
    // Odd chips one each, starting with the first winner clockwise from the button.
    splitPot(pot.amount, winners, w => (w.id - h.dealer - 1 + n) % n).forEach((amt, k) => {
      won[winners[k].id] = (won[winners[k].id] || 0) + amt;
    });
  });
  // Only a live player's chips that nobody else put in as much as are "returned"
  // (endStreet already hands an uncalled bet back, so this is a safety net).
  const top = participants.filter(p => !p.folded).reduce((a, b) => (b.investment > a.investment ? b : a));
  const unmatched = Math.min(won[top.id] || 0,
    top.investment - Math.max(0, ...participants.filter(p => p.id !== top.id).map(p => p.investment)));
  if (unmatched > 0) {
    won[top.id] -= unmatched;
    back[top.id] = unmatched;
    if (!won[top.id]) delete won[top.id];
  }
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
  return applyPendingChips(state);
}

// A showdown run twice: each pot is split in two (the odd chip goes to the
// first run), and each half goes to the best hand on its own board.
function showdownTwice(state) {
  const h = state.hand;
  const boards = [h.board, secondBoard(h)];
  const participants = Object.keys(h.players).map(Number).map(seat => ({
    id: seat, investment: h.players[seat].invested, folded: h.players[seat].folded, holeCards: h.players[seat].hole,
  }));
  const pots = buildSidePots(participants);
  const n = state.seats.length;
  const runWon = [{}, {}];
  const won = {};
  pots.forEach(pot => {
    if (pot.eligible.length === 1) {
      const only = pot.eligible[0].id;
      won[only] = (won[only] || 0) + pot.amount;
      runWon[0][only] = (runWon[0][only] || 0) + pot.amount;
      return;
    }
    const halves = [Math.ceil(pot.amount / 2), Math.floor(pot.amount / 2)];
    boards.forEach((board, r) => {
      const winners = findPotWinners(pot.eligible, board);
      splitPot(halves[r], winners, w => (w.id - h.dealer - 1 + n) % n).forEach((amt, k) => {
        won[winners[k].id] = (won[winners[k].id] || 0) + amt;
        runWon[r][winners[k].id] = (runWon[r][winners[k].id] || 0) + amt;
      });
    });
  });
  // The top live player's chips nobody else matched come back (as in showdown).
  const back = {};
  const top = participants.filter(p => !p.folded).reduce((a, b) => (b.investment > a.investment ? b : a));
  const unmatched = Math.min(won[top.id] || 0,
    top.investment - Math.max(0, ...participants.filter(p => p.id !== top.id).map(p => p.investment)));
  if (unmatched > 0) {
    won[top.id] -= unmatched;
    back[top.id] = unmatched;
    // Taken off the first run's share (where an uncontested side pot was counted).
    let left = unmatched;
    for (const r of [0, 1]) {
      const take = Math.min(left, runWon[r][top.id] || 0);
      runWon[r][top.id] = (runWon[r][top.id] || 0) - take;
      if (!runWon[r][top.id]) delete runWon[r][top.id];
      left -= take;
    }
    if (!won[top.id]) delete won[top.id];
  }
  const shown = {};
  Object.keys(h.players).map(Number).forEach(seat => {
    if (!h.players[seat].folded) shown[seat] = h.players[seat].hole;
  });
  Object.entries(back).forEach(([seat, amount]) => { state.seats[seat].chips += amount; });
  const returned = Object.entries(back).map(([seat, amount]) => ({ seat: Number(seat), amount }));
  const nameOn = (seat, board) => evaluateBestHand([...h.players[seat].hole, ...board])?.name ?? null;
  const runs = boards.map((board, r) => ({
    board,
    winners: Object.entries(runWon[r]).map(([seat, amount]) => ({ seat: Number(seat), amount, handName: nameOn(Number(seat), board) })),
  }));
  const winners = Object.entries(won).map(([seat, amount]) => {
    state.seats[seat].chips += amount;
    const firstRun = runs.find(run => run.winners.some(w => w.seat === Number(seat)));
    return { seat: Number(seat), amount, handName: firstRun ? nameOn(Number(seat), firstRun.board) : null };
  });
  h.toAct = -1;
  h.result = { winners, returned, shown, showdown: true, runs };
  return applyPendingChips(state);
}

// ── Handing the table to another player ──────────────────────────────────────

/**
 * The hand being played called off: every chip anyone put in goes back to them,
 * as if it had never been dealt (a result that's already showing has been paid,
 * so it just clears), and anyone who tapped Leave during it leaves now.
 */
export function callOffHand(state) {
  const next = clone(state);
  const h = next.hand;
  if (h && !h.result) {
    Object.entries(h.players).forEach(([k, q]) => {
      const seat = next.seats[Number(k)];
      if (seat && (q.playerId == null || seat.playerId === q.playerId)) seat.chips += q.invested;
      else if (q.playerId) next.banked = { ...(next.banked || {}), [q.playerId]: (own(next.banked, q.playerId) || 0) + q.invested };
    });
    applyPendingChips(next);
  }
  next.hand = null;
  next.seats.forEach((s, i) => { if (s && s.leaving) freeSeat(next, i); });
  return next;
}

/**
 * The table as the next host would carry it on if the host's browser went away
 * now. The deck and everyone's cards live only in the host's browser, so a hand
 * that's being played can't move: it's called off and every chip anyone put in
 * goes back to them, as if it had never been dealt (a result that's already
 * showing has been paid, so it just clears). The departing host stays seated
 * but away and sitting out, so their chips wait for them like anyone's.
 * `rename(playerId)` turns each person's id into the one the next host keys
 * them by (friendSession.js hashes them, so the next host never learns them).
 */
export function tableForHandoff(state, departingId, rename = (id) => id) {
  const next = callOffHand(state);
  const me = seatOf(next, departingId);
  if (me >= 0) { next.seats[me].away = true; next.seats[me].sittingOut = true; }
  delete next.lastRebuy; delete next.lastAdjust; delete next.lastSettings; delete next.lastMove; delete next.pendingMoves;
  const keyed = (obj) => obj && Object.fromEntries(Object.entries(obj).map(([id, v]) => [rename(id), v]));
  next.seats = next.seats.map(s => s && (s.bot ? s : { ...s, playerId: rename(s.playerId) }));
  if (next.banked) next.banked = keyed(next.banked);
  if (next.banned) next.banned = keyed(next.banned);
  if (next.pendingChips) next.pendingChips = keyed(next.pendingChips);
  return next;
}

// A handoff table someone sent: plain data in the shape createFriendTable
// makes, or null when it isn't one (it came over the network).
export function cleanHandoffTable(raw) {
  if (!raw || typeof raw !== 'object' || !Array.isArray(raw.seats) || !raw.settings) return null;
  const num = (n) => (Number.isFinite(Number(n)) && Number(n) >= 0 ? Math.floor(Number(n)) : 0);
  const base = createFriendTable({
    bigBlind: Math.max(2, num(raw.settings.bigBlind) || 100), smallBlind: num(raw.settings.smallBlind) || undefined,
    startingStack: raw.settings.startingStack,
  });
  if (raw.seats.length !== base.seats.length) return null;
  const str = (v, n) => String(v ?? '').slice(0, n);
  const seats = raw.seats.map(s => s && typeof s === 'object' && s.playerId ? {
    playerId: str(s.playerId, 80), name: str(s.name || 'Player', 16), avatar: str(s.avatar || 'fox', 24), look: cleanLook(s.look),
    chips: Math.min(FRIEND_MAX_STACK * 10, num(s.chips)), away: !!s.away, sittingOut: !!s.sittingOut, leaving: false,
    ...(s.bot ? { bot: true } : {}),
    ...(num(s.sid) ? { sid: num(s.sid) } : {}),
  } : null);
  const ids = (obj, val) => Object.fromEntries(Object.entries(obj && typeof obj === 'object' ? obj : {}).slice(0, 200).map(([k, v]) => [str(k, 80), val(v)]));
  const next = {
    ...base,
    seats,
    banked: ids(raw.banked, num),
    banned: ids(raw.banned, () => true),
    dealer: Number.isInteger(raw.dealer) && raw.dealer < seats.length ? raw.dealer : -1,
    handNum: num(raw.handNum),
    // Every sit-down from here on gets a number no seat has yet.
    sitSeq: Math.max(num(raw.sitSeq), ...seats.map(x => x?.sid || 0)),
  };
  if (raw.pendingChips) next.pendingChips = ids(raw.pendingChips, (v) => Math.trunc(Number(v)) || 0);
  if (raw.nextSettings && typeof raw.nextSettings === 'object') next.nextSettings = createFriendTable({ ...next.settings, ...raw.nextSettings }).settings;
  return next;
}

/**
 * A table just taken over from a handoff pack: every person but the new host
 * (`keepId`) counts as away until they rejoin (their hello sets them back), so
 * nobody who never comes back is dealt in and left to time out. Only `away`:
 * someone who rejoins plays on without having to tap "I'm back".
 */
export function awayUntilBack(state, keepId) {
  const next = clone(state);
  next.seats.forEach(s => { if (s && !s.bot && s.playerId !== keepId) s.away = true; });
  return next;
}

// ── What each player may see ─────────────────────────────────────────────────

/**
 * The table as `playerId` may see it: no deck, no face-down board cards, and
 * other players' hole cards only when they were shown at showdown.
 */
export function viewFor(state, playerId) {
  const mySeat = playerId ? seatOf(state, playerId) : -1;
  const h = state.hand;
  // Dealt into this hand in the seat this viewer holds now. Someone who took a
  // seat freed after the hand ended must not see (or count) the cards of the
  // person who sat there before. Hands from before playerId was kept: by seat.
  const dealtIn = !!h && mySeat >= 0 && !!h.players[mySeat]
    && (h.players[mySeat].playerId == null || h.players[mySeat].playerId === playerId);
  const view = {
    settings: state.settings,
    seats: state.seats.map(s => s && {
      name: s.name, avatar: s.avatar, look: s.look || {}, chips: s.chips, away: s.away, sittingOut: !!s.sittingOut, leaving: s.leaving, bot: !!s.bot,
      // Which sit-down this is (host buttons name it, so they can't hit a newcomer).
      sid: s.sid ?? null,
      // A chip change from the host that lands when the hand ends.
      pendingChips: own(state.pendingChips, s.playerId) || 0,
      // The seat the host is moving them to when this hand ends, if any.
      movingTo: own(state.pendingMoves, s.playerId) ?? null,
    }),
    dealer: state.dealer,
    handNum: state.handNum,
    mySeat,
    canStart: canStartHand(state),
    lastRebuy: state.lastRebuy || null,
    // Chips this viewer left the table with, if any: they come back on sitting down.
    myBanked: playerId ? own(state.banked, playerId) ?? null : null,
    lastAdjust: state.lastAdjust || null,
    lastSettings: state.lastSettings || null,
    lastMove: state.lastMove || null,
    nextSettings: state.nextSettings || null,
    // A Sit & Go at this table (engine/friendSng.js): level, blinds, who's out, the result.
    sng: sngView(state),
    // This viewer's own run it twice choice (setRunPref).
    myRunTwice: playerId ? own(state.runPrefs, playerId) !== false : true,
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
      hole: seat === mySeat && dealtIn ? q.hole : (revealed || null),
    };
  });
  view.hand = {
    num: h.num, dealer: h.dealer, sb: h.sb, bb: h.bb, street: h.street,
    board: h.board.slice(0, h.shown), pot: h.pot, tableBet: h.tableBet, minRaise: h.minRaise,
    toAct: h.toAct, runout: !!h.runout, players, result: h.result,
    // Run twice: the second board, turned up street by street with the first.
    board2: h.twice ? secondBoard(h).slice(0, h.shown) : null,
    // Run it twice was on, but a player still in chose once.
    runOnce: !!h.runOnce,
    // Rabbit hunt: once the hand is over, the cards that would have come.
    rabbit: h.result && state.settings.rabbitHunt && h.shown < 5 && !h.twice ? h.board.slice(h.shown, 5) : null,
    // players[mySeat] is this viewer's own record only when this is true.
    dealtIn,
    // Everyone's actions this hand (no cards): the same list every player watched play out.
    log: h.log || [],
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
