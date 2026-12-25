/**
 * bettingRound.js — seat-ordered action loop for Bot Practice.
 *
 * Seat model (same as BotPractice.dealHand): seat 0 = the player, seat s (1..N)
 * = bots[s - 1]. Seats are in clockwise order, so "the next player to act" is
 * always (seat + 1) % numSeats.
 *
 * Before this module the game ran every bot in array order first and gave the
 * player the last action on every street, whatever the button. That meant:
 *   - preflop the blinds acted before UTG, and the player always closed the action
 *   - the big blind lost its option once the player limped behind
 *   - bots seated after the player never got to act after the player's call
 * Now one loop walks the seats in order and stops when it reaches the player
 * (who still owes an action) or when nobody owes an action (round closed).
 *
 * Everything here is pure — no React, no window — so it can be unit-tested with
 * plain node (scripts/test-betting-order.mjs).
 */

/**
 * First seat to act on a street.
 *   Preflop: heads-up the button (who is also the SB) acts first; otherwise the
 *            seat left of the big blind (UTG; on a 3-handed table that's the BTN).
 *   Postflop: the first seat left of the button (SB, or the BB heads-up).
 * Folded / all-in seats are skipped by the loop, not here.
 */
export function firstToActSeat(street, dealerIdx, numSeats) {
  if (street === 'preflop') {
    return numSeats === 2 ? dealerIdx : (dealerIdx + 3) % numSeats;
  }
  return (dealerIdx + 1) % numSeats;
}

/**
 * Seats that still owe an action at the start of a betting round: every seat
 * that hasn't folded and still has chips. When fewer than two seats can bet
 * there's nothing to bet into, so the bots don't act — but the player is kept
 * in the set when they still have chips, because the UI's all-in run-out waits
 * for the player to have acted once.
 *
 * tableBet — the bet to match as the round opens (preflop: the biggest blind).
 * A seat with chips that hasn't matched it still has to call or fold even when
 * nobody else can bet (heads-up, your all-in big blind: the small blind owes the
 * rest). Pass openingCallOnly's seats as runBotTurns' callOnly, so it can only
 * call or fold.
 */
export function openingPending(heroChips, heroFolded, bots, tableBet = 0) {
  const canAct = [];
  if (!heroFolded && heroChips > 0) canAct.push(0);
  bots.forEach((b, i) => { if (!b.folded && b.chips > 0) canAct.push(i + 1); });
  if (canAct.length < 2) {
    const owe = canAct.filter(s => s === 0 || (bots[s - 1].streetBet || 0) < tableBet);
    return new Set(owe);
  }
  return new Set(canAct);
}

/**
 * Whether anyone could answer a raise: the player (hero true when they are live
 * with chips) or a bot other than exceptBot that is live with chips. With nobody
 * left to answer, a raise only puts chips in that come straight back, so the
 * seat may only call or fold.
 */
export function canAnswerRaise(bots, { exceptBot = -1, hero = false } = {}) {
  return hero || bots.some((b, i) => i !== exceptBot && !b.folded && b.chips > 0);
}

/**
 * Bot seats in pending that may only call or fold as a round opens, because
 * nobody else could answer a raise (e.g. the lone bot facing your all-in big
 * blind). heroCanAct: the player is live with chips. Goes to runBotTurns as
 * callOnly.
 */
export function openingCallOnly(pending, bots, heroCanAct) {
  return new Set([...pending].filter(s => s > 0 && !canAnswerRaise(bots, { exceptBot: s - 1, hero: heroCanAct })));
}

/**
 * Walk the seats from `startSeat`, letting each bot that owes an action act,
 * until the action reaches the player (seat 0 in `pending`) or nobody owes an
 * action.
 *
 * opts:
 *   bots        — current bots (not mutated)
 *   startSeat   — seat to start the walk at
 *   pending     — Set of seats that owe an action (not mutated)
 *   tableBet    — highest street bet so far
 *   raiseCount  — aggressive actions so far this street
 *   raiseCap    — once raiseCount reaches this, raises become calls
 *   heroCanAct  — player is live with chips (a bot raise puts them back in pending)
 *   decide(bot, botIdx, { tableBet, toCall, pot, raiseCount }) →
 *       { action: 'fold'|'check'|'call'|'raise', target?, ctx? }
 *       target = the bot's new TOTAL street bet for a raise.
 *   pot         — pot before this walk (passed to decide)
 *   lastRaise   — size of the last full raise this street (a new street starts at
 *                 one big blind). A raise must add at least this much to re-open
 *                 the betting.
 *   callOnly    — seats that may only call or fold: they already acted and the bet
 *                 since went up by an all-in smaller than a full raise.
 *
 * returns { bots, tableBet, raiseCount, pending, potAdded, events, heroToAct, lastRaise, callOnly }
 *   events: one per bot action, in order:
 *     { seat, botIdx, action: 'fold'|'check'|'call'|'bet'|'raise'|'all-in',
 *       amount (chips added), snapshot (bots after this action) }
 */
export function runBotTurns(opts) {
  const { startSeat, raiseCap, heroCanAct, decide } = opts;
  const bots     = opts.bots.map(b => ({ ...b }));
  const numSeats = bots.length + 1;
  const pending  = new Set(opts.pending);
  let tableBet   = opts.tableBet;
  let raiseCount = opts.raiseCount ?? 0;
  let pot        = opts.pot ?? 0;
  let potAdded   = 0;
  let lastRaise  = opts.lastRaise ?? 0;
  const callOnly = new Set(opts.callOnly || []);
  const events   = [];

  let seat = ((startSeat % numSeats) + numSeats) % numSeats;
  // Every action removes a seat from pending or is a raise; raises are capped, so
  // the walk always ends. The guard is only a backstop against a bad decide().
  for (let guard = 0; pending.size > 0 && guard < numSeats * 40; guard++) {
    if (seat === 0) {
      if (pending.has(0)) {
        return { bots, tableBet, raiseCount, pending, potAdded, events, heroToAct: true, lastRaise, callOnly };
      }
      seat = 1 % numSeats;
      continue;
    }
    if (!pending.has(seat)) { seat = (seat + 1) % numSeats; continue; }
    pending.delete(seat);

    const botIdx = seat - 1;
    const bot    = bots[botIdx];
    if (bot.folded || bot.chips <= 0) { seat = (seat + 1) % numSeats; continue; }

    const already = bot.streetBet || 0;
    const toCall  = Math.max(0, tableBet - already);
    const d       = decide(bot, botIdx, { tableBet, toCall, pot, raiseCount }) || { action: 'check' };
    let action    = d.action;

    // Normalise impossible choices: no folding to a free check, no checking a bet,
    // no raising past the cap or to an amount that doesn't beat the current bet.
    if (action === 'fold' && toCall === 0) action = 'check';
    if (action === 'check' && toCall > 0) action = 'call';
    let target = already;
    if (action === 'raise') {
      target = Math.min(d.target ?? 0, already + bot.chips);
      // A raise smaller than the last full raise is only allowed as an all-in:
      // otherwise it goes up to the minimum legal raise.
      if (target > tableBet && target - tableBet < lastRaise) target = Math.min(tableBet + lastRaise, already + bot.chips);
      if (raiseCount >= raiseCap || target <= tableBet) action = toCall > 0 ? 'call' : 'check';
      // A short all-in raised the bet after this seat acted: it can call, not raise.
      // And with nobody left who could answer a raise (e.g. the lone bot facing
      // your all-in), raising only puts in chips that come straight back.
      else if (callOnly.has(seat) || !canAnswerRaise(bots, { exceptBot: botIdx, hero: heroCanAct })) {
        action = toCall > 0 ? 'call' : 'check';
      }
    }

    let added = 0;
    let label = action;
    if (action === 'fold') {
      bots[botIdx] = { ...bot, folded: true };
    } else if (action === 'call') {
      added = Math.min(toCall, bot.chips);
      bots[botIdx] = { ...bot, chips: bot.chips - added, streetBet: already + added };
    } else if (action === 'raise') {
      added = target - already;
      label = tableBet === 0 ? 'bet' : 'raise';
      bots[botIdx] = { ...bot, chips: bot.chips - added, streetBet: target, ...(d.ctx ? { ctx: d.ctx } : {}) };
      // A full raise (at least the last raise size) re-opens the betting for
      // everyone. A smaller all-in only asks the others to call the extra: seats
      // that already acted may call or fold but not raise again (TDA / standard
      // no-limit rule); seats still waiting to act keep every option.
      const full = target - tableBet >= lastRaise;
      if (full) { lastRaise = target - tableBet; callOnly.clear(); }
      tableBet = target;
      raiseCount++;
      callOnly.delete(seat);
      const reopen = (s) => { if (!full && !pending.has(s)) callOnly.add(s); pending.add(s); };
      if (heroCanAct) reopen(0);
      bots.forEach((b, i) => { if (i !== botIdx && !b.folded && b.chips > 0) reopen(i + 1); });
    }
    if (added > 0 && bots[botIdx].chips === 0) label = 'all-in';

    pot      += added;
    potAdded += added;
    events.push({ seat, botIdx, action: label, amount: added, snapshot: bots.map(b => ({ ...b })) });
    seat = (seat + 1) % numSeats;
  }

  return { bots, tableBet, raiseCount, pending, potAdded, events, heroToAct: false, lastRaise, callOnly };
}

/**
 * Where an all-in from the player leaves the betting.
 *   raiseTo     — the player's new total street bet
 *   tableBet    — the bet before it
 *   lastRaise   — the last full raise size this street
 *   pending     — seats that still owed an action before the player acted
 *   liveSeats   — bot seats that are live with chips
 *   callOnly    — seats already limited to calling
 * A full raise re-opens every live seat; a short all-in makes the seats that
 * already acted call-only.
 */
export function afterHeroRaise({ raiseTo, tableBet, lastRaise, pending, liveSeats, callOnly = [] }) {
  const full = raiseTo - tableBet >= lastRaise;
  const nextCallOnly = new Set(full ? [] : callOnly);
  liveSeats.forEach(s => { if (!full && !pending.has(s)) nextCallOnly.add(s); });
  return { lastRaise: full ? raiseTo - tableBet : lastRaise, callOnly: nextCallOnly, pending: new Set(liveSeats) };
}

/**
 * The uncalled part of the highest bet once a betting round is over: whatever the
 * top bettor put in above the next-highest bet (folded players count, since their
 * chips stay in). Returns { seat, amount } or null.
 */
export function uncalledTopBet(bets) {
  let top = -1, second = 0, seat = -1;
  bets.forEach((b, s) => {
    const v = b || 0;
    if (v > top) { second = Math.max(second, top); top = v; seat = s; }
    else if (v > second) second = v;
  });
  const amount = top - second;
  return amount > 0 ? { seat, amount } : null;
}

/**
 * Gives a bot back the uncalled part of its bet once a betting round is over
 * (a bot's bet over the player's all-in that no other bot called). heroBet is
 * the player's street bet, bots carry their streetBet. Only a live bot's excess
 * comes back here; the player's own uncalled raise goes back where they raised.
 * returns { bots, refunded } (bots unchanged and refunded 0 when nothing is due)
 */
export function refundBotUncalled(heroBet, bots) {
  const u = uncalledTopBet([heroBet, ...bots.map(b => b.streetBet || 0)]);
  if (!u || u.seat === 0 || bots[u.seat - 1].folded) return { bots, refunded: 0 };
  const back = bots.map((b, i) => (i === u.seat - 1
    ? { ...b, chips: b.chips + u.amount, streetBet: (b.streetBet || 0) - u.amount } : b));
  return { bots: back, refunded: u.amount };
}

/**
 * The next hand's dealer seat when seats may have emptied (a bot busted).
 *   prevIds       — seat ids of the hand just played, in seat order ('player', bot ids…)
 *   prevDealerIdx — the dealer's seat index in prevIds
 *   newIds        — seat ids for the new hand (same order, busted seats gone)
 * The button moves to the next seat clockwise from the last dealer that is still
 * at the table, so nobody skips a blind or gets the button twice because the
 * seat numbers shrank. With no previous hand the player has the button (seat 0).
 *
 * Heads-up the button is the small blind, so a plain button move could make the
 * same player post the big blind twice in a row when the table goes from three
 * players to two. Heads-up the big blind moves instead: it goes to the next
 * seated player after last hand's big blind, and the other seat has the button
 * (a dead-button style rule; from heads-up to heads-up it is the usual swap).
 */
export function nextDealerSeat(prevIds, prevDealerIdx, newIds) {
  if (!prevIds || prevIds.length === 0 || prevDealerIdx == null) return 0;
  if (newIds.length === 2) {
    const n = prevIds.length;
    const prevBB = n === 2 ? (prevDealerIdx + 1) % n : (prevDealerIdx + 2) % n;
    for (let step = 1; step <= n; step++) {
      const at = newIds.indexOf(prevIds[(prevBB + step) % n]);
      if (at >= 0) return 1 - at;
    }
    return 0;
  }
  for (let step = 1; step <= prevIds.length; step++) {
    const id = prevIds[(prevDealerIdx + step) % prevIds.length];
    const at = newIds.indexOf(id);
    if (at >= 0) return at;
  }
  return 0;
}
