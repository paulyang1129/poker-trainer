// The Bots table's seats and how each bot decides, for the seat-ordered
// betting loop in bettingRound.js. Pure: no React or browser APIs.
import {
  STARTING_CHIPS, BIG_BLIND, BOT_STYLES, getOppAction, getOppRaiseResponse, fmt,
} from './constants.js';
import { createBrain } from './botBrain/index.js';
import { levelById, BOT_STACK_BB } from './botLevels.js';
import { createTableDecider } from './botBrain/tableBots.js';
import { testOverrides } from './testOverrides.js';

export const STREET_RAISE_CAP = 4; // max aggressive actions per street; prevents unbounded re-raise loops

export const BOT_NAMES = ['Alex', 'Blake', 'Casey', 'Drew', 'Ellis'];
// Each seat's look. Bots no longer carry a play-style label: each one is its
// own blend of traits (src/engine/botBrain), so the avatar says nothing about
// how it plays.
export const BOT_AVATARS = [
  { emoji: '🦊', color: '#f97316' }, { emoji: '🐻', color: '#a16207' }, { emoji: '🦉', color: '#64748b' },
  { emoji: '🐺', color: '#6366f1' }, { emoji: '🦁', color: '#eab308' },
];

// End-to-end test hooks that script the old rule-based bots exactly. When one
// is set, bots use that scripted logic (getOppAction / getOppRaiseResponse) so
// the existing tests keep their fixed behavior; otherwise every bot uses its brain.
export function scriptedBotHooks(to) {
  return !!(to.botPreflopRaise || to.botNeverBet || to.botAlwaysBet || to.botCall || to.bot3Bet || Array.isArray(to.botSeq));
}

// ── Helpers ───────────────────────────────────────────────────────────────────

// levelId: the table's difficulty level (botLevels.js). Bots sit with 1,000 of
// the level's big blinds (1,000,000 at Beginner, as before levels existed).
export function makeBot(i, levelId = null) {
  const _to       = testOverrides();
  const testChips = _to.chips  ?? null;
  const testStyle = _to.botStyle ?? null;
  const stack     = levelId ? BOT_STACK_BB * levelById(levelId).bb : STARTING_CHIPS;
  return {
    id: i, name: BOT_NAMES[i], avatar: BOT_AVATARS[i % BOT_AVATARS.length],
    // A test can pin a bot to one pure type with botStyle; players get a blend
    // drawn for the table's level.
    brain: createBrain(testStyle ?? undefined, undefined, testStyle ? null : levelId),
    // Only the scripted test bots read this (see scriptedBotHooks).
    style: BOT_STYLES[testStyle] ?? BOT_STYLES.gto,
    chips: (testChips && testChips[i] !== undefined) ? testChips[i] : stack,
    holeCards: [], folded: false, streetBet: 0,
    ctx: { didRaisePreflop: false, flopCbetMade: false, turnHadDraw: false },
  };
}

export function updCtx(ctx, street, act) {
  return {
    ...ctx,
    didRaisePreflop: street === 'preflop' ? (act.raisedPreflop ?? ctx.didRaisePreflop) : ctx.didRaisePreflop,
    flopCbetMade:    street === 'flop'    ? (act.cbetMade    ?? ctx.flopCbetMade)    : ctx.flopCbetMade,
    turnHadDraw:     street === 'turn'    ? (act.hadDraw     ?? ctx.turnHadDraw)     : ctx.turnHadDraw,
  };
}

// One bot's decision for the seat-ordered betting loop (src/engine/bettingRound.js).
// These are the same choices the old all-bots-first botStreetAction / handleRaise
// loops made; the difference is that the loop now asks each bot in seat order,
// starting from the correct seat, and stops when the action reaches the player.
// position is stored on each bot as bot.position (assigned in dealHand).
// respondingToPlayerRaise turns on the botFold / flopFoldMax test hooks, which
// only ever applied to bots answering a player raise.
// bigBlind: the table's big blind (the level's; BIG_BLIND by default).
export function makeBotDecider(street, board, { respondingToPlayerRaise = false, brainTable = null, bigBlind = BIG_BLIND } = {}) {
  const to = testOverrides();
  let flopFolded = 0;
  const scripted = scriptedBotHooks(to) || !brainTable;
  const brainDecide = scripted ? null : createTableDecider({ street, board, bigBlind, raiseCap: STREET_RAISE_CAP, ...brainTable });
  return (bot, botIdx, info) => {
    const { tableBet, toCall, pot } = info;
    const pos = bot.position || null;
    if (!scripted) {
      // Forced-fold test hooks still apply on top of the brain.
      if (toCall > 0 && respondingToPlayerRaise && to.botFold) return { action: 'fold' };
      if (toCall > 0 && respondingToPlayerRaise && street === 'flop' && to.flopFoldMax != null && to.flopFoldMax >= 0 && flopFolded < to.flopFoldMax) {
        flopFolded++;
        return { action: 'fold' };
      }
      if (toCall > 0 && street === 'preflop' && to.preflopFoldIndices?.includes(botIdx)) return { action: 'fold' };
      return brainDecide(bot, botIdx, info);
    }
    if (toCall <= 0) {
      // Nothing to call: check or open (preflop this is the big blind's option).
      const act = getOppAction(street, bot.holeCards, board, pot, bot.ctx, bot.style, pos);
      if (act.action === 'bet' && act.amount > tableBet) {
        return { action: 'raise', target: act.amount, ctx: updCtx(bot.ctx, street, act) };
      }
      return { action: 'check' };
    }
    if (respondingToPlayerRaise) {
      if (to.botFold) return { action: 'fold' };
      if (street === 'flop' && to.flopFoldMax != null && to.flopFoldMax >= 0 && flopFolded < to.flopFoldMax) {
        flopFolded++;
        return { action: 'fold' };
      }
    }
    // Test hook: force specific bot indices to fold preflop when facing a bet.
    if (street === 'preflop' && to.preflopFoldIndices?.includes(botIdx)) return { action: 'fold' };

    // BUG D FIX: preflop with only blinds posted is an "unopened" pot — bots there
    // are opening (open-raise ranges via getOppAction), not answering a raise.
    if (street === 'preflop' && tableBet <= bigBlind) {
      if (to.botCall) return { action: 'call' }; // test hook: limp to the BB
      const act = getOppAction(street, bot.holeCards, board, pot, bot.ctx, bot.style, pos);
      if (act.action === 'bet' && act.amount > tableBet) {
        return { action: 'raise', target: act.amount, ctx: updCtx(bot.ctx, street, act) };
      }
      return { action: 'call' };
    }

    const resp = getOppRaiseResponse(street, bot.holeCards, board, tableBet, bot.streetBet || 0, pot, bot.ctx, bot.style, pos);
    if (resp.action === 'fold')  return { action: 'fold' };
    if (resp.action === 'raise') return { action: 'raise', target: resp.amount };
    return { action: 'call' };
  };
}

// Seat bubble text for a bot's action event from walkBots.
export function actionText(e) {
  const bet = e.snapshot[e.botIdx]?.streetBet ?? 0;
  if (e.action === 'call')   return `Call ${fmt(e.amount)}`;
  if (e.action === 'bet')    return `Bet ${fmt(bet)}`;
  if (e.action === 'raise')  return `Raise to ${fmt(bet)}`;
  if (e.action === 'all-in') return 'All in';
  if (e.action === 'fold')   return 'Fold';
  return 'Check';
}
