/**
 * Hand history — capture, store, and retrieve completed hands.
 *
 * Record schema:
 *   handNum          — absolute hand counter (1-based, per session)
 *   timestamp        — Date.now() when the hand started
 *   playerPosition   — 'BTN' | 'SB' | 'BB' | 'UTG' | ...
 *   blinds           — { sb, bb }
 *   startingStacks   — { player: number, bots: [{ id, name, chips }] }
 *   playerHoleCards  — [card, card]
 *   botHoleCards     — { [id]: [card, card] } — only for bots revealed at showdown
 *   board            — full 5-card community (always stored; streets determine which are shown)
 *   actions          — [{ actor, action, amount, street }] in chronological order
 *                      actor:  'player' | String(bot.id)
 *                      action: 'blind'|'fold'|'check'|'call'|'bet'|'raise'|'all-in'
 *                      amount: chips added to pot this action (0 for fold/check)
 *   result           — { pot, won, message, playerNet, handName }
 *                      won: true=win, false=loss, null=split
 *                      handName: winning hand name (e.g. 'Full House') or null
 *   players          — chip movement for EVERY seat, you and each bot (chipFlows):
 *                      [{ id: 'player'|String(bot.id), name, position, start,
 *                         put: { preflop, flop, turn, river }, putIn, got, end,
 *                         net, foldedOn: street|null, allIn }]
 *                      putIn: chips pushed forward (blinds, calls, bets, raises)
 *                      got:   chips that came back (pots won and uncalled bets)
 *                      end = start - putIn + got; net = end - start
 *                      Other per-seat facts (a bot's read or mood) can be added
 *                      to these same entries.
 *
 * Saving and loading records lives in src/platform/storage.js.
 */


// ─── Record lifecycle ─────────────────────────────────────────────────────────

export function initHandRecord({ handNum, timestamp, playerPosition, blinds, startingStacks, playerHoleCards }) {
  return {
    handNum,
    timestamp,
    playerPosition,
    blinds,
    startingStacks,
    playerHoleCards,
    botHoleCards: {},
    board: [],
    actions: [],
    result: null,
  };
}

export function recordAction(record, entry) {
  if (!record) return;
  record.actions.push(entry);
}

/**
 * Infer bot actions from a before/after state diff and append them to the record.
 *
 * options.changesOnly — when true, skip bots whose state didn't change (used for
 *   preflop dealHand and handleRaise where bots below the table bet are the only
 *   ones who actually acted; bots already at max are silently excluded).
 *
 * options.initialMax — override the starting "table bet" for raise/call classification.
 *   Required for preflop (pass actualMaxBlind) and handleRaise (pass raiseTotal) so
 *   a bot calling to match the table bet is classified as 'call', not 'raise'.
 */
export function recordBotDiff(record, beforeBots, afterBots, street, options = {}) {
  if (!record) return;
  const { changesOnly = false, initialMax = null } = options;
  let runningMax = initialMax != null
    ? initialMax
    : Math.max(0, ...beforeBots.filter(b => !b.folded).map(b => b.streetBet || 0));

  const len = Math.min(beforeBots.length, afterBots.length);
  for (let i = 0; i < len; i++) {
    const before = beforeBots[i];
    const after  = afterBots[i];
    if (!before || before.folded) continue;

    const delta = (after.streetBet || 0) - (before.streetBet || 0);

    if (after.folded) {
      record.actions.push({ actor: String(after.id), action: 'fold', amount: 0, street });
    } else if (changesOnly && delta === 0) {
      // Bot had no action this round (e.g. BB at actualMaxBlind before player raised)
      continue;
    } else if (delta === 0) {
      record.actions.push({ actor: String(after.id), action: 'check', amount: 0, street });
    } else if (after.chips === 0) {
      // Went all-in (either as call or raise)
      record.actions.push({ actor: String(after.id), action: 'all-in', amount: delta, street });
      runningMax = Math.max(runningMax, after.streetBet || 0);
    } else if ((after.streetBet || 0) > runningMax) {
      // First bet on this street = 'bet'; subsequent raise above existing bet = 'raise'
      const action = runningMax === 0 ? 'bet' : 'raise';
      record.actions.push({ actor: String(after.id), action, amount: delta, street });
      runningMax = Math.max(runningMax, after.streetBet || 0);
    } else {
      record.actions.push({ actor: String(after.id), action: 'call', amount: delta, street });
    }
  }
}

export function finalizeHandRecord(record, { pot, won, message, playerNet, handName, revealedBots, board, endStacks }) {
  if (!record) return record;
  record.board = board || [];
  if (endStacks) record.players = chipFlows(record, endStacks);
  if (revealedBots && revealedBots.length > 0) {
    revealedBots.forEach(b => {
      if (b && b.holeCards) record.botHoleCards[String(b.id)] = b.holeCards;
    });
  }
  record.result = {
    pot:       pot ?? 0,
    won:       won ?? null,
    message:   message ?? '',
    playerNet: playerNet ?? 0,
    handName:  handName || null,
  };
  return record;
}

// Per-seat chip movement for the hand, from the starting stacks, the action
// log and the stacks after the pot was paid. endStacks: { player, bots: [{ id, chips }] }.
export function chipFlows(record, endStacks) {
  const STREETS = ['preflop', 'flop', 'turn', 'river'];
  const seats = [
    { id: 'player', name: 'You', position: record.playerPosition ?? null, start: record.startingStacks?.player ?? 0, end: endStacks.player },
    ...(record.startingStacks?.bots ?? []).map(b => ({
      id: String(b.id), name: b.name, position: b.position ?? null, start: b.chips ?? 0,
      end: endStacks.bots?.find(e => String(e.id) === String(b.id))?.chips ?? null,
    })),
  ];
  return seats.map(seat => {
    const acts = (record.actions ?? []).filter(a => a.actor === seat.id);
    const put  = Object.fromEntries(STREETS.map(st => [st, acts.filter(a => a.street === st).reduce((n, a) => n + (a.amount || 0), 0)]));
    const putIn = STREETS.reduce((n, st) => n + put[st], 0);
    const end  = seat.end ?? seat.start - putIn;
    const fold = acts.find(a => a.action === 'fold');
    return {
      id: seat.id, name: seat.name, position: seat.position,
      start: seat.start, put, putIn,
      got: Math.max(0, end - seat.start + putIn),
      end, net: end - seat.start,
      foldedOn: fold ? fold.street : null,
      allIn: acts.some(a => a.action === 'all-in') || end === 0,
    };
  });
}

// ─── Big hands ────────────────────────────────────────────────────────────────
// A hand counts as big when you won or lost at least BIG_HAND_BB big blinds.
// 20 BB is a fifth of a standard 100 BB buy-in: small pots (blinds, a missed
// c-bet) stay plain, while a stacked river or an all-in stands out.

export const BIG_HAND_BB = 20;

// Your net result in big blinds (uses the hand's own blind so older or
// different-stakes records still compare fairly).
export function netInBigBlinds(record, fallbackBB = 1000) {
  const bb = record?.blinds?.bb > 0 ? record.blinds.bb : fallbackBB;
  const net = record?.result?.playerNet ?? 0;
  return net / bb;
}

// 'win' | 'loss' | null — whether this is a big hand, and which way it went.
export function bigHandKind(record, fallbackBB = 1000) {
  const bbs = netInBigBlinds(record, fallbackBB);
  if (bbs >= BIG_HAND_BB) return 'win';
  if (bbs <= -BIG_HAND_BB) return 'loss';
  return null;
}
