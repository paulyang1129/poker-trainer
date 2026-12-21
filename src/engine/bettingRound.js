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
 */
export function openingPending(heroChips, heroFolded, bots) {
  const canAct = [];
  if (!heroFolded && heroChips > 0) canAct.push(0);
  bots.forEach((b, i) => { if (!b.folded && b.chips > 0) canAct.push(i + 1); });
  if (canAct.length < 2) return new Set(canAct.includes(0) ? [0] : []);
  return new Set(canAct);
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
 *
 * returns { bots, tableBet, raiseCount, pending, potAdded, events, heroToAct }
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
  const events   = [];

  let seat = ((startSeat % numSeats) + numSeats) % numSeats;
  // Every action removes a seat from pending or is a raise; raises are capped, so
  // the walk always ends. The guard is only a backstop against a bad decide().
  for (let guard = 0; pending.size > 0 && guard < numSeats * 40; guard++) {
    if (seat === 0) {
      if (pending.has(0)) {
        return { bots, tableBet, raiseCount, pending, potAdded, events, heroToAct: true };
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
      if (raiseCount >= raiseCap || target <= tableBet) action = toCall > 0 ? 'call' : 'check';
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
      tableBet = target;
      raiseCount++;
      // A bet or raise reopens the action for every other live seat with chips.
      if (heroCanAct) pending.add(0);
      bots.forEach((b, i) => { if (i !== botIdx && !b.folded && b.chips > 0) pending.add(i + 1); });
    }
    if (added > 0 && bots[botIdx].chips === 0) label = 'all-in';

    pot      += added;
    potAdded += added;
    events.push({ seat, botIdx, action: label, amount: added, snapshot: bots.map(b => ({ ...b })) });
    seat = (seat + 1) % numSeats;
  }

  return { bots, tableBet, raiseCount, pending, potAdded, events, heroToAct: false };
}
