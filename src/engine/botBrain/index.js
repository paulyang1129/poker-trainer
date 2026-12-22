// Bot brain: the decision-maker behind every bot at the table.
//
// A bot is a personality (dials drawn around its style, see profile.js) plus a
// mood that changes over the session. On each turn the game passes in what the
// bot can see (the situation, below) and what the table has seen of each player
// (reads.js), and gets back one action.
//
// situation = {
//   street: 'preflop'|'flop'|'turn'|'river', hole: [card, card], board: [cards],
//   bigBlind, pot (everything in the middle, current street bets included),
//   tableBet (highest bet this street), streetBet (this bot's bet this street),
//   stack (this bot's chips behind), minRaiseTo?, raiseCount (bets/raises this
//   street; blinds don't count), position ('UTG'|'MP'|'CO'|'BTN'|'SB'|'BB'),
//   numPlayers (dealt in), selfId,
//   opponents: [{ id, stack, streetBet, position, folded }],
//   history: [{ street, id, action: 'post'|'fold'|'check'|'call'|'bet'|'raise'|'all-in', total }],
//   inPosition? (worked out from positions if missing)
// }
// returns { action: 'fold'|'check'|'call'|'raise', target? (new total street bet), why }
//
// Pure: no window, no storage. All randomness comes from the rng passed in.

import { createProfile, createMood, updateMood, effectiveTraits, ARCHETYPES } from './profile.js';
import { buildContext } from './context.js';
import { decidePreflop } from './preflop.js';
import { decidePostflop } from './postflop.js';
import { createReads, recordHand, getRead } from './reads.js';
import { seededRng, defaultRng } from './rng.js';
import { levelById } from '../botLevels.js';

export { createReads, recordHand, getRead, seededRng, ARCHETYPES };

// styleId is optional: leave it out for a blended bot (what the game uses).
// levelId (optional) is the table's difficulty level (../botLevels.js).
export function createBrain(styleId, rng = defaultRng, levelId = null) {
  const profile = createProfile(styleId, rng, levelId);
  // How carefully the bot works out its chances after the flop: weaker levels run
  // fewer simulated run-outs, so their equity guesses are rougher.
  const equityScale = profile.levelId ? (levelById(profile.levelId).equityScale ?? 1) : 1;
  return { ...profile, equityScale, mood: createMood() };
}

export function decideBotAction(sit, brain, reads, rng = defaultRng, opts = {}) {
  const stackBB = (sit.stack + (sit.streetBet || 0)) / sit.bigBlind;
  const traits = effectiveTraits(brain.traits, brain.mood, stackBB);
  const ctx = buildContext(sit, traits, reads);
  const toCall = Math.max(0, sit.tableBet - (sit.streetBet || 0));
  if ((brain.equityScale ?? 1) !== 1) {
    opts = { ...opts, iterations: Math.max(40, Math.round((opts.iterations ?? 220) * brain.equityScale)) };
  }
  const d = sit.street === 'preflop'
    ? decidePreflop(sit, ctx, traits, rng, opts)
    : decidePostflop(sit, ctx, traits, rng, opts);
  return sanitize(d, sit, toCall);
}

// Never return an impossible action.
function sanitize(d, sit, toCall) {
  const max = (sit.streetBet || 0) + sit.stack;
  if (d.action === 'fold' && toCall === 0) return { ...d, action: 'check' };
  if (d.action === 'check' && toCall > 0) return { ...d, action: 'fold' };
  if (d.action === 'raise') {
    const target = Math.min(d.target ?? 0, max);
    if (!(target > sit.tableBet) || sit.stack <= toCall) return { ...d, action: toCall > 0 ? 'call' : 'check', target: undefined };
    return { ...d, target };
  }
  return d;
}

// After a hand: update the bot's mood from how it went.
// result: { net, stackBefore, bigBlind, lostAsFavorite }
export function brainAfterHand(brain, result) {
  return { ...brain, mood: updateMood(brain.mood, brain.traits, result) };
}
