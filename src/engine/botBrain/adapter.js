// Glue between the brain and the seat-ordered betting loop (bettingRound.js).
//
// runBotTurns asks decide(bot, botIdx, { tableBet, toCall, pot, raiseCount })
// for one action at a time and then normalises it. The brain needs the hand so
// far, so the game keeps a history list; normalizeAction applies the same
// rules runBotTurns does, so the history records what actually happened.

export function normalizeAction(d, { toCall, tableBet, streetBet = 0, stack, raiseCount = 0, raiseCap = 4 }) {
  let action = d.action;
  if (action === 'fold' && toCall === 0) action = 'check';
  if (action === 'check' && toCall > 0) action = 'call';
  let total = streetBet;
  if (action === 'raise') {
    const target = Math.min(d.target ?? 0, streetBet + stack);
    if (raiseCount >= raiseCap || target <= tableBet) action = toCall > 0 ? 'call' : 'check';
    else total = target;
  }
  if (action === 'call') total = streetBet + Math.min(toCall, stack);
  let label = action;
  if (action === 'raise') label = tableBet === 0 ? 'bet' : 'raise';
  if ((action === 'raise' || action === 'call') && total - streetBet >= stack && stack > 0) label = 'all-in';
  return { action, label, total, target: action === 'raise' ? total : undefined };
}

// Position names in acting order for the betting loop, by number of players.
export const POSITIONS_BY_COUNT = {
  2: ['BTN', 'BB'],
  3: ['BTN', 'SB', 'BB'],
  4: ['BTN', 'SB', 'BB', 'UTG'],
  5: ['BTN', 'SB', 'BB', 'UTG', 'CO'],
  6: ['BTN', 'SB', 'BB', 'UTG', 'MP', 'CO'],
};
