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

export function finalizeHandRecord(record, { pot, won, message, playerNet, handName, revealedBots, board }) {
  if (!record) return record;
  record.board = board || [];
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
