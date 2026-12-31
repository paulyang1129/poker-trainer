// Multiway practice situations: dealing them onto a real table, grading the key
// decision, the story of how the hand got there, and the hand's summary.
//
// A multiway spot (situationsMultiway.js) is played on the friends table's state
// machine (friendTable.js): it already handles any number of players, turns,
// raises that do or don't re-open the betting, side pots and the showdown, and
// its bots (botBrain/friendBots.js) play the rest of the hand. Dealing a spot:
//   1. picks a variant and a stack for every player (ranges in steps of 5 BB),
//   2. deals the cards (situations.js tryDeal: the player's hand and the board
//      from the variant, a hand from each live opponent's range),
//   3. seats everyone in position order (BTN, SB, BB, UTG, MP, CO), starts the
//      hand with those cards and plays the script's action on the table,
//   4. checks the action has come round to the player on the spot's street.
//
// Pure JS: no React, window or localStorage.

import {
  createFriendTable, startHand, applyAction, seatOf, viewFor, legalActions, totalChips,
} from './friendTable.js';
import { tablePositions } from './botBrain/friendBots.js';
import { BIG_BLIND, SMALL_BLIND } from './gtoLogic.js';
import { RANKS, SUITS } from './handEvaluator.js';
import { pickVariantIndex, spotOf, tryDeal, gradeSituationDecision, depthBand, dealSituation } from './situations.js';
import { summarizeHand } from './playerStats.js';
import { winnablePot } from './callCost.js';
import { buildSidePots, findPotWinners } from './sidePots.js';

export const HERO_ID = 'hero';
export const SEAT_ORDER = ['BTN', 'SB', 'BB', 'UTG', 'MP', 'CO'];
const POS_LONG = { BTN: 'Button', SB: 'Small blind', BB: 'Big blind', UTG: 'UTG', MP: 'Middle position', CO: 'Cutoff' };
export const posName = pos => POS_LONG[pos] ?? pos;
const toBB = chips => Math.round((chips / BIG_BLIND) * 10) / 10;
const chips = bb => Math.round(bb * BIG_BLIND);
const key = c => c.rank + c.suit;

// The players in seat order (clockwise from the button) for this many players.
export function seatOrder(players) {
  const order = SEAT_ORDER.filter(p => players.some(x => x.pos === p));
  if (order.length !== players.length) throw new Error(`Unknown or repeated position in ${players.map(p => p.pos).join(',')}`);
  return order.map(p => players.find(x => x.pos === p));
}

// A stack from a template: a number, or [lo, hi] dealt in steps of 5 big blinds.
export function pickStackBB(st, rng = Math.random) {
  if (!Array.isArray(st)) return st;
  const [lo, hi] = st;
  const steps = Math.floor((hi - lo) / 5);
  return lo + 5 * Math.floor(rng() * (steps + 1));
}

// Deals any practice situation: a multiway spot on a full table, a heads-up one
// as situations.dealSituation does.
export function dealSpot(sit, opts = {}) {
  return sit.multiway ? dealMultiway(sit, opts) : dealSituation(sit, opts);
}

const foldedInScript = spot => new Set((spot.script ?? []).filter(a => a[2] === 'fold').map(a => a[1]));

/**
 * Deals a multiway spot. Options as situations.dealSituation (rng, variantIndex,
 * depthBB, stack). Returns null if no valid deal was found.
 *
 * The deal: {
 *   multiway: true, situation (the spot at its depth), variant, variantIndex,
 *   table (friendTable state, the player to act), heroSeat, seats: [{ pos, name,
 *   stackBB (at the start), hero }], holeCards, board, startLog (log entries of
 *   the set-up action), stackStart (the player's chips at the start),
 *   and the fields gradeSituationDecision / leakFinder read: street, position,
 *   pot (all chips in the middle), playerChips, playerStreetBet, oppStreetBet
 *   (the bet to match), stackBB, oppStackBB, effBB,
 * }
 */
export function dealMultiway(sit, { rng = Math.random, variantIndex, depthBB, stack = 'any', kind = 'any', texture = 'any' } = {}) {
  const vi = pickVariantIndex(sit, { rng, variantIndex, depthBB, stack, kind, texture });
  const v = sit.variants[vi];
  const spot = spotOf(sit, v);
  const players = seatOrder(spot.players);
  const folded = foldedInScript(spot);
  const live = players.filter(p => !p.hero && !folded.has(p.pos));
  const anyRange = ['AKo', 'A9s', 'KTo', 'Q9o', 'J8o', 'T7o', '96s', '85o', '74s', '63o', '52s', '99', '66', '33'];
  const dealSpot = { ...spot, oppRanges: live.map(p => spot.ranges?.[p.pos] ?? anyRange) };
  for (let attempt = 0; attempt < 200; attempt++) {
    const cards = tryDeal(dealSpot, v, rng);
    if (!cards) continue;
    const stacks = players.map(p => pickStackBB(p.stackBB, rng));
    const built = buildTable(spot, players, stacks, cards, live, rng);
    if (built) return { ...built, situation: spot, variant: v, variantIndex: vi };
  }
  return null;
}

// Seats the players, deals the cards and plays the script. Returns null if the
// script doesn't fit the table (a template error: the tests catch it).
function buildTable(spot, players, stacks, cards, live, rng) {
  const n = players.length;
  let t = createFriendTable({ bigBlind: BIG_BLIND, smallBlind: SMALL_BLIND, startingStack: chips(Math.max(...stacks)), maxSeats: n });
  t.seats = players.map((p, i) => ({
    playerId: p.hero ? HERO_ID : `bot-${p.pos.toLowerCase()}`, name: p.hero ? 'You' : p.pos,
    avatar: p.hero ? null : `bot-${i % 8}`, chips: chips(stacks[i]),
    away: false, sittingOut: false, leaving: false, ...(p.hero ? {} : { bot: true }),
  }));
  t.dealer = n - 1; // the next deal puts the button on seat 0
  t = startHand(t, rng);
  const h = t.hand;

  // The dealt cards: the player's, each live opponent's, random ones for players
  // who fold in the script, then the board.
  const heroSeat = players.findIndex(p => p.hero);
  const used = new Set([...cards.holeCards, ...cards.board, ...cards.oppHoles.flat()].map(key));
  const rest = RANKS.flatMap(r => SUITS.map(s => ({ rank: r, suit: s }))).filter(c => !used.has(key(c)));
  const draw = () => rest.splice(Math.floor(rng() * rest.length), 1)[0];
  players.forEach((p, i) => {
    const li = live.indexOf(p);
    h.players[i].hole = p.hero ? cards.holeCards : li >= 0 ? cards.oppHoles[li] : [draw(), draw()];
  });
  h.board = cards.board;

  for (const [st, pos, act, toBBArg] of spot.script ?? []) {
    const seat = players.findIndex(p => p.pos === pos);
    if (t.hand.result || t.hand.street !== st || t.hand.toAct !== seat) return null;
    const action = act === 'allin' ? { type: 'raise', amount: Number.MAX_SAFE_INTEGER }
      : act === 'bet' || act === 'raise' ? { type: 'raise', amount: chips(toBBArg) }
      : { type: act };
    try { t = applyAction(t, seat, action); } catch { return null; }
  }
  if (t.hand.result || t.hand.street !== spot.street || t.hand.toAct !== heroSeat) return null;

  const seats = players.map((p, i) => ({ pos: p.pos, name: t.seats[i].name, stackBB: stacks[i], hero: !!p.hero }));
  return {
    multiway: true,
    table: t,
    heroSeat,
    seats,
    holeCards: cards.holeCards,
    board: cards.board,
    startLog: t.hand.log.length,
    stackStart: chips(stacks[heroSeat]),
    ...decisionPoint(t, heroSeat, seats),
  };
}

// What the player faces at a decision on the table, in the fields the heads-up
// Trainer's deal has (so gradeSituationDecision and the leak finder read it the
// same way). The effective stack is the player's against the biggest stack
// still in the hand, both counted from the start of the hand.
export function decisionPoint(t, heroSeat, seats) {
  const h = t.hand;
  const me = h.players[heroSeat];
  const pot = h.pot + Object.values(h.players).reduce((s, q) => s + q.streetBet, 0);
  const liveOpp = Object.keys(h.players).map(Number).filter(s => s !== heroSeat && !h.players[s].folded);
  const heroBB = seats[heroSeat].stackBB;
  const oppBB = Math.max(0, ...liveOpp.map(s => seats[s].stackBB));
  // The part of the pot a call can win: a bet above what you can match (an
  // all-in bigger than your stack) comes back to the bettor or goes to a side
  // pot without you, so the price of a call is weighed against this, not `pot`.
  const others = Object.keys(h.players).map(Number).filter(s => s !== heroSeat).map(s => h.players[s].streetBet);
  const winPot = winnablePot(pot, me.streetBet, t.seats[heroSeat].chips, others);
  return {
    street: h.street,
    position: seats[heroSeat].pos,
    pot,
    winPot,
    playerChips: t.seats[heroSeat].chips,
    playerStreetBet: me.streetBet,
    oppStreetBet: h.tableBet,
    stackBB: heroBB,
    oppStackBB: oppBB,
    effBB: Math.min(heroBB, oppBB),
    opponents: liveOpp.length,
  };
}

// ── Grading ────────────────────────────────────────────────────────────────────

// The price of a call in a multiway pot: "Call 3 BB to win 14 BB: you need 18%."
// The pot is the part a call can win (decisionPoint's winPot): facing an all-in
// bigger than your stack, the rest of the bet isn't yours to win.
export function potOddsText(d) {
  const toCall = Math.min(d.playerChips, Math.max(0, d.oppStreetBet - d.playerStreetBet));
  if (toCall <= 0) return null;
  const pot = Number.isFinite(d.winPot) ? d.winPot : d.pot;
  const need = Math.round((toCall / (pot + toCall)) * 100);
  return `Pot odds: call ${toBB(toCall)} BB to win ${toBB(pot)} BB, so you need ${need}% to call.`;
}

/**
 * Grades the player's first decision in a dealt multiway spot against the
 * spot's written answer (as gradeSituationDecision does heads-up), with the
 * multiway price and the effective stack: the feedback ends with the pot odds
 * when there's a bet to call, and depth names the effective stack and how many
 * players are in.
 */
export function gradeMultiwayDecision(deal, action, raiseTo = 0, opts = {}) {
  const g = gradeSituationDecision(deal, action, raiseTo, opts);
  // A generated spot where nobody has bet (an open) has no price to weigh.
  const odds = deal.situation?.generated && deal.situation.kind === 'first' ? null : potOddsText(deal);
  const feedback = odds ? `${g.feedback} ${odds}` : g.feedback;
  return { ...g, feedback, shortFeedback: feedback, potOdds: odds, depth: multiwayDepthInfo(deal) };
}

// What the banner and the review show about the stacks: the player's stack and
// the effective stack, coloured by the effective depth.
export function multiwayDepthInfo(deal) {
  const band = depthBand(deal.effBB);
  return {
    bb: deal.effBB, band: band.id, bandLabel: band.label,
    label: deal.stackBB === deal.effBB ? `${deal.effBB} BB effective` : `You ${deal.stackBB} BB · ${deal.effBB} BB effective`,
    short: `${deal.effBB} BB effective`,
  };
}

// Later decisions (after the first) go through the usual grading, which knows only
// the heads-up seats: 'BTN' (in position) or 'BB' (out of it).
//
// Whether you act last after the flop among the players still in: the small
// blind (seat 1) acts first and the button (seat 0) last.
export function heroActsLast(t, heroSeat) {
  const n = t.seats.length;
  const order = s => (s - 1 + n) % n;
  const live = Object.keys(t.hand.players).map(Number).filter(s => !t.hand.players[s].folded);
  return live.every(s => order(s) <= order(heroSeat));
}

// The grading's words fitted to your real seat: graded as 'BB' (out of position)
// from another seat, "from the big blind" becomes "out of position"; graded as
// 'BTN' (in position) from another seat, "From the button" becomes "In position".
// pos: your seat ('UTG', 'CO', …); inPos: what heroActsLast said.
const OOP_WORDS = [
  [/From the big blind the price is usually right to call\./g, 'Out of position, call only when the price is right.'],
  [/From the big blind,? /g, 'Out of position, '],
  [/from the big blind/g, 'out of position'],
];
const IP_WORDS = [
  [/From the button /g, 'In position '],
  [/from the button/g, 'in position'],
];
export function reseatAdvice(result, pos, inPos) {
  if (!result) return result;
  const words = inPos ? (pos === 'BTN' ? null : IP_WORDS) : (pos === 'BB' ? null : OOP_WORDS);
  if (!words) return result;
  const fix = txt => (typeof txt === 'string' ? words.reduce((x, [re, to]) => x.replace(re, to), txt) : txt);
  return {
    ...result,
    feedback: fix(result.feedback),
    shortFeedback: fix(result.shortFeedback),
    sizing: result.sizing ? { ...result.sizing, why: fix(result.sizing.why) } : result.sizing,
  };
}

// ── How the hand got here ──────────────────────────────────────────────────────

const STREET_LABEL = { preflop: 'Preflop', flop: 'Flop', turn: 'Turn', river: 'River' };
const STREET_CARDS = { preflop: [0, 0], flop: [0, 3], turn: [3, 4], river: [4, 5] };
const ORDER = ['preflop', 'flop', 'turn', 'river'];
const POT_SHARES = [[1 / 3, '⅓ pot'], [1 / 2, '½ pot'], [2 / 3, '⅔ pot'], [3 / 4, '¾ pot'], [1, 'pot']];
const potShare = (bet, pot) => {
  if (pot <= 0) return null;
  const hit = POT_SHARES.find(([x]) => Math.abs(bet / pot - x) <= 0.04);
  return hit ? hit[1] : null;
};

/**
 * The set-up action of a dealt multiway spot, street by street, in the shape
 * spotHistory.spotActionLog returns, so SpotHistory.jsx draws it:
 *   { midHand, heroPos, multiway, streets: [{ street, label, cards, potBB,
 *     actions: [{ who: 'hero'|'opp', pos, act, kind, toBB, addBB, allIn, text }] }],
 *     now: { street, potBB, toCallBB, heroBehindBB, text } }
 * Walks the table's own log, so the pot and stacks are the ones on the table.
 */
export function multiwayActionLog(deal) {
  const t = deal.table;
  const h = t.hand;
  const { seats, heroSeat } = deal;
  const log = h.log.slice(0, deal.startLog);
  const start = seats.map(s => chips(s.stackBB));
  const total = seats.map(() => 0);
  let onStreet = seats.map(() => 0);
  const checked = seats.map(() => false);
  let raises = 1;
  const streets = [];
  const openStreet = st => {
    const [a, b] = STREET_CARDS[st];
    streets.push({ street: st, label: STREET_LABEL[st], cards: deal.board.slice(a, b), potBB: toBB(total.reduce((x, y) => x + y, 0)), actions: [] });
    onStreet = seats.map(() => 0);
    checked.fill(false);
    raises = st === 'preflop' ? 1 : 0;
  };
  const say = (seat, you, them) => (seat === heroSeat ? `You ${you}` : `${seats[seat].pos} ${them}`);
  openStreet('preflop');
  for (const e of log) {
    while (streets[streets.length - 1].street !== e.street) openStreet(ORDER[ORDER.indexOf(streets[streets.length - 1].street) + 1]);
    const seat = e.seat;
    const potBefore = total.reduce((x, y) => x + y, 0);
    const facing = Math.max(...onStreet);
    const add = e.total - onStreet[seat];
    total[seat] += add;
    onStreet[seat] = e.total;
    const allIn = e.action !== 'check' && e.action !== 'fold' && start[seat] - total[seat] === 0;
    const amt = `${toBB(e.total)} BB`;
    const a = String(e.action).toLowerCase();
    let kind, text;
    if (a === 'sb' || a === 'bb') {
      kind = 'post';
      text = seat === heroSeat ? `You post ${amt} (${a === 'sb' ? 'small' : 'big'} blind)` : `${seats[seat].pos} posts ${amt}`;
    } else if (a === 'fold') { kind = 'fold'; text = say(seat, 'fold', 'folds'); }
    else if (a === 'check') { kind = 'check'; text = say(seat, 'check', 'checks'); checked[seat] = true; }
    else if (a === 'call' || (allIn && e.total <= facing)) {
      kind = 'call';
      text = allIn ? say(seat, `call all in for ${toBB(add)} BB`, `calls all in for ${toBB(add)} BB`) : say(seat, `call ${amt}`, `calls ${amt}`);
    } else if (allIn) {
      kind = 'all-in'; raises += 1;
      text = say(seat, `go all in for ${amt}`, `goes all in for ${amt}`);
    } else if (e.street === 'preflop') {
      raises += 1;
      if (raises === 2) { kind = 'open'; text = say(seat, `open to ${amt}`, `opens to ${amt}`); }
      else { kind = 'n-bet'; text = say(seat, `${raises}-bet to ${amt}`, `${raises}-bets to ${amt}`); }
    } else if (facing === 0) {
      kind = 'bet'; raises += 1;
      const share = potShare(add, potBefore);
      text = say(seat, `bet ${amt}`, `bets ${amt}`) + (share ? ` (${share})` : '');
    } else {
      raises += 1;
      kind = checked[seat] ? 'check-raise' : 'raise';
      text = checked[seat] ? say(seat, `check-raise to ${amt}`, `check-raises to ${amt}`) : say(seat, `raise to ${amt}`, `raises to ${amt}`);
    }
    streets[streets.length - 1].actions.push({ who: seat === heroSeat ? 'hero' : 'opp', pos: seats[seat].pos, act: a, kind, toBB: toBB(e.total), addBB: toBB(add), allIn, text });
  }
  while (streets[streets.length - 1].street !== deal.street) openStreet(ORDER[ORDER.indexOf(streets[streets.length - 1].street) + 1]);
  const pot = total.reduce((x, y) => x + y, 0);
  const toCall = Math.max(0, Math.max(...onStreet) - onStreet[heroSeat]);
  const behind = start[heroSeat] - total[heroSeat];
  const inHand = seats.filter((s, i) => !h.players[i].folded || i === heroSeat).length;
  return {
    midHand: true,
    multiway: true,
    heroPos: seats[heroSeat].pos,
    streets,
    now: {
      street: deal.street,
      potBB: toBB(pot),
      toCallBB: toBB(Math.min(toCall, behind)),
      heroBehindBB: toBB(behind),
      players: inHand,
      text: `Your decision: ${inHand} players in, pot ${toBB(pot)} BB, ${toCall > 0 ? `${toBB(Math.min(toCall, behind))} BB to call` : 'nothing to call'}`,
    },
  };
}

// ── Playing it out ─────────────────────────────────────────────────────────────

// The table as the player sees it. Once the hand is over every player's cards
// turn face up, folded hands too, so the review can show what everyone held.
export function heroView(t) {
  const v = viewFor(t, HERO_ID);
  if (v.hand?.result) {
    Object.entries(t.hand.players).forEach(([k, q]) => { v.hand.players[k].hole = q.hole; });
  }
  return v;
}

export function heroLegal(t, heroSeat) {
  return legalActions(t, heroSeat);
}

// What the grading of a later decision needs to know about the table: whether
// you may raise, whether a call leaves you no more decisions (it puts you all
// in, or nobody else still in has chips), and how many opponents are in.
export function heroGradeCtx(t, heroSeat) {
  const l = legalActions(t, heroSeat);
  const h = t.hand;
  const live = Object.keys(h.players).map(Number).filter(s => s !== heroSeat && !h.players[s].folded);
  const withChips = live.filter(s => t.seats[s].chips > 0);
  const stack = t.seats[heroSeat].chips + h.players[heroSeat].streetBet;
  const toCall = l?.toCall ?? 0;
  return {
    canRaise: !!l?.canRaise,
    callEndsBetting: toCall > 0 && (stack <= h.tableBet || withChips.length === 0),
    opponents: live.length,
  };
}

// Position names for every seat at the table (BTN, SB, BB, UTG, MP, CO).
export function seatPositions(t) {
  return t.hand ? tablePositions(t) : {};
}

/**
 * How the hand ended for the player, from a finished table:
 *   { outcome: 'player-folded'|'opp-folded'|'win'|'lose'|'split', delta (chips,
 *     from the start of the hand), endStreet, showdown, others: [{ seat, pos,
 *     cards, folded, won }] }
 * 'opp-folded' means everyone else folded; 'split' means the player won part
 * of the pot at a showdown and someone else took chips from a pot the player
 * was in (a tie, or a side pot the player lost). Winning every pot the player
 * could win is 'win', even when another player takes a side pot without them.
 */
export function multiwayResult(t, deal) {
  const h = t.hand;
  const r = h.result;
  const seat = deal.heroSeat;
  const me = h.players[seat];
  const got = (r.winners || []).filter(w => w.seat === seat).reduce((n, w) => n + w.amount, 0)
    + (r.returned || []).filter(w => w.seat === seat).reduce((n, w) => n + w.amount, 0);
  const delta = t.seats[seat].chips - deal.stackStart;
  let outcome;
  if (me.folded) outcome = 'player-folded';
  else if (!r.showdown) outcome = 'opp-folded';
  else {
    const iWon = (r.winners || []).some(w => w.seat === seat);
    outcome = !iWon ? 'lose' : sharedAPot(h, seat) ? 'split' : 'win';
  }
  const won = new Set((r.winners || []).map(w => w.seat));
  return {
    outcome,
    delta,
    got,
    showdown: !!r.showdown,
    endStreet: r.showdown ? 'river' : h.street,
    others: deal.seats.map((s, i) => ({ seat: i, pos: s.pos, stackBB: s.stackBB, cards: h.players[i].hole, folded: h.players[i].folded, won: won.has(i), showdown: !!r.showdown }))
      .filter(o => o.seat !== seat),
  };
}

// At a showdown the player won something: did anyone else take chips from a
// pot the player was in (a tie, or a side pot the player lost)? A side pot the
// player had no stake in doesn't make it a split: a short stack that wins the
// whole main pot has won all it could.
function sharedAPot(h, seat) {
  const participants = Object.keys(h.players).map(Number).map(s => ({
    id: s, investment: h.players[s].invested, folded: h.players[s].folded, holeCards: h.players[s].hole,
  }));
  return buildSidePots(participants).some(pot => pot.eligible.length > 1
    && pot.eligible.some(p => p.id === seat)
    && findPotWinners(pot.eligible, h.board).some(w => w.id !== seat));
}

// The player's profile-stats summary for a finished spot. The set-up action
// wasn't the player's choice, so only what they did from the first decision on
// counts toward their play style.
export function multiwaySummary(t, deal) {
  const h = t.hand;
  const seat = deal.heroSeat;
  const res = multiwayResult(t, deal);
  // An all-in is a raise when it put in more than the bet so far, else a call.
  let street = null, top = 0;
  const history = h.log.map(e => {
    if (e.street !== street) { street = e.street; top = 0; }
    const a = String(e.action).toLowerCase();
    const action = a === 'sb' || a === 'bb' ? 'post' : a === 'all-in' ? (e.total > top ? 'raise' : 'call') : a;
    top = Math.max(top, e.total ?? 0);
    return { street: e.street, id: e.seat === seat ? 'player' : `seat-${e.seat}`, action, total: e.total ?? 0 };
  });
  return summarizeHand({
    history, me: 'player', net: res.delta, bigBlind: BIG_BLIND,
    boardCards: res.showdown ? 5 : h.shown,
    showdown: res.showdown && !h.players[seat].folded,
    wonShowdown: res.showdown && (res.outcome === 'win' || res.outcome === 'split'),
    countFrom: deal.startLog,
  });
}

export { totalChips, seatOf };
