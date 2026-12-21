// Connects the bot brain to Bot Practice's game state.
//
// Bot Practice keeps a hand record (handHistory.js) whose actions look like
// { actor: 'player' | botId, action: 'blind'|'fold'|'check'|'call'|'bet'|'raise'|'all-in', amount, street },
// where amount is the chips added. Bot actions only reach that record after a
// betting walk finishes, so the decider also remembers what happened earlier in
// the same walk.

import { decideBotAction, brainAfterHand, recordHand } from './index.js';
import { normalizeAction } from './adapter.js';
import { defaultRng } from './rng.js';

// Hand-record actions → brain history ({ street, id, action, total }).
export function recordToHistory(actions = []) {
  const totals = {};
  let street = null;
  const out = [];
  for (const a of actions) {
    if (a.street !== street) { street = a.street; for (const k in totals) delete totals[k]; }
    const id = String(a.actor);
    totals[id] = (totals[id] || 0) + (a.amount || 0);
    out.push({ street: a.street, id, action: a.action === 'blind' ? 'post' : a.action, total: totals[id] });
  }
  return out;
}

/**
 * A decide(bot, botIdx, info) for runBotTurns that asks each bot's brain.
 * opts: { street, board, bigBlind, raiseCap, bots (at the start of the walk),
 *         player: { id: 'player', chips, streetBet, folded, position, inHand },
 *         recordActions, reads, rng, iterations }
 */
export function createTableDecider(opts) {
  const { street, board, bigBlind, raiseCap = 4, reads, rng = defaultRng, iterations } = opts;
  const startBots = opts.bots;
  const player = opts.player;
  const walkLog = [];            // { street, id, action, total, added }
  const numPlayers = startBots.filter(b => b.holeCards && b.holeCards.length === 2).length + (player.inHand ? 1 : 0);

  return (bot, botIdx, { tableBet, toCall, pot, raiseCount }) => {
    const history = [...recordToHistory(opts.recordActions), ...walkLog];
    const folded = new Set(walkLog.filter(e => e.action === 'fold').map(e => e.id));
    const added = {};
    walkLog.forEach(e => { added[e.id] = (added[e.id] || 0) + e.added; });

    const opponents = [];
    if (player.inHand && !player.folded) {
      opponents.push({ id: 'player', stack: player.chips, streetBet: player.streetBet || 0, position: player.position, folded: false });
    }
    startBots.forEach((o, j) => {
      if (j === botIdx || o.folded || !o.holeCards || o.holeCards.length !== 2) return;
      const id = String(o.id);
      if (folded.has(id)) return;
      opponents.push({ id, stack: o.chips - (added[id] || 0), streetBet: (o.streetBet || 0) + (added[id] || 0), position: o.position, folded: false });
    });

    const sit = {
      street, hole: bot.holeCards, board, bigBlind, pot, tableBet,
      streetBet: bot.streetBet || 0, stack: bot.chips,
      minRaiseTo: Math.max(bigBlind, tableBet * 2), raiseCount,
      position: bot.position || 'BTN', numPlayers, selfId: String(bot.id),
      opponents, history,
    };
    const d = decideBotAction(sit, bot.brain, reads, rng, iterations ? { iterations } : {});
    const norm = normalizeAction(d, { toCall, tableBet, streetBet: bot.streetBet || 0, stack: bot.chips, raiseCount, raiseCap });
    walkLog.push({ street, id: String(bot.id), action: norm.action === 'fold' ? 'fold' : norm.label, total: norm.total, added: Math.max(0, norm.total - (bot.streetBet || 0)) });
    return norm.action === 'raise' ? { action: 'raise', target: norm.total, why: d.why } : { action: norm.action, why: d.why };
  };
}

/**
 * After a hand: update what the table has seen (reads) and each bot's mood.
 * bots: [{ id, brain, chips, handStartChips }] after payouts.
 * shown: { [actorId]: [card, card] } for hands shown at showdown ('player' for the human).
 * Returns bots with updated brains; reads is updated in place.
 */
export function finishHandForBrains({ bots, record, reads, bigBlind, shown = {}, playerDealt = true }) {
  const players = [...(playerDealt ? ['player'] : []), ...bots.filter(b => b.handStartChips > 0).map(b => String(b.id))];
  const showdown = Object.entries(shown).map(([id, hole]) => ({ id: String(id), hole }));
  recordHand(reads, { players, history: recordToHistory(record?.actions || []), showdown, board: record?.board || [] });
  return bots.map(b => {
    if (!b.brain || !(b.handStartChips > 0)) return b;
    const net = b.chips - b.handStartChips;
    return { ...b, brain: brainAfterHand(b.brain, { net, stackBefore: b.handStartChips, bigBlind, lostAsFavorite: false }) };
  });
}
