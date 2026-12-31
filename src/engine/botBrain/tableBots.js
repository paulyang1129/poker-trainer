// Connects the bot brain to Bot Practice's game state.
//
// Bot Practice keeps a hand record (handHistory.js) whose actions look like
// { actor: 'player' | botId, action: 'blind'|'fold'|'check'|'call'|'bet'|'raise'|'all-in', amount, street },
// where amount is the chips added. Bot actions only reach that record after a
// betting walk finishes, so the decider also remembers what happened earlier in
// the same walk.

import { decideBotAction, brainAfterHand, recordHand, createBrain, createReads } from './index.js';
import { normalizeAction } from './adapter.js';
import { defaultRng } from './rng.js';

// Hand-record actions → brain history ({ street, id, action, total }).
export function recordToHistory(actions = []) {
  const totals = {};
  let street = null;
  const out = [];
  for (const a of actions) {
    if (a.action === 'ante') continue; // an ante goes into the pot, not toward a bet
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
export function finishHandForBrains({ bots, record, reads, bigBlind, shown = {}, playerDealt = true, board = null }) {
  const players = [...(playerDealt ? ['player'] : []), ...bots.filter(b => b.handStartChips > 0).map(b => String(b.id))];
  const showdown = Object.entries(shown).map(([id, hole]) => ({ id: String(id), hole }));
  recordHand(reads, { players, history: recordToHistory(record?.actions || []), showdown, board: board && board.length ? board : (record?.board || []) });
  return bots.map(b => {
    if (!b.brain || !(b.handStartChips > 0)) return b;
    const net = b.chips - b.handStartChips;
    return { ...b, brain: brainAfterHand(b.brain, { net, stackBefore: b.handStartChips, bigBlind, lostAsFavorite: false }) };
  });
}

// ── Trainer (heads-up) ───────────────────────────────────────────────────────
// The Trainer runs its own heads-up flow and asks its opponent two questions:
// "nothing to call, check or bet?" and "you face a bet or raise, fold or call?"
// (that flow has no re-raise, so a brain raise there becomes a call). This
// keeps the opponent's brain, the table reads on the player and the hand's
// action log in one place.

// brain: an opponent's saved brain (a reload brings the same opponent back).
export function createTrainerOpponent({ rng = defaultRng, bigBlind = 1000, styleId, brain: savedBrain = null } = {}) {
  let brain = savedBrain && typeof savedBrain === 'object' && savedBrain.traits ? savedBrain : createBrain(styleId, rng);
  const reads = createReads();
  let log = [];
  let hand = null;            // { oppPos, playerPos, hole }

  const totals = street => {
    const t = { opp: 0, player: 0 };
    for (const e of log) if (e.street === street) t[e.id === 'opp' ? 'opp' : 'player'] = e.total;
    return t;
  };
  const push = (street, id, action, total) => log.push({ street, id, action, total });

  function situation({ street, board, pot, oppStack, playerStack, oppStreetBet, playerStreetBet }) {
    const raiseCount = log.filter(e => e.street === street && (e.action === 'bet' || e.action === 'raise')).length;
    const tableBet = Math.max(oppStreetBet || 0, playerStreetBet || 0);
    return {
      street, hole: hand.hole, board, bigBlind, pot, tableBet,
      streetBet: oppStreetBet || 0, stack: oppStack,
      minRaiseTo: Math.max(bigBlind, tableBet * 2), raiseCount,
      position: hand.oppPos, numPlayers: 2, selfId: 'opp',
      opponents: [{ id: 'player', stack: playerStack, streetBet: playerStreetBet || 0, position: hand.playerPos }],
      history: log,
    };
  }

  return {
    get brain() { return brain; },
    get reads() { return reads; },

    // oppPos: 'BTN' | 'BB'. Posts are logged from the blinds.
    newHand({ oppPos, hole, oppPosted, playerPosted }) {
      hand = { oppPos, playerPos: oppPos === 'BTN' ? 'BB' : 'BTN', hole };
      log = [];
      push('preflop', oppPos === 'BTN' ? 'opp' : 'player', 'post', oppPos === 'BTN' ? oppPosted : playerPosted);
      push('preflop', oppPos === 'BTN' ? 'player' : 'opp', 'post', oppPos === 'BTN' ? playerPosted : oppPosted);
    },

    // A practice situation starts mid-hand: replace the log with the action so
    // far ({ street, id: 'player' | 'opp', action, total }), blinds included.
    setHistory(entries) {
      log = entries.map(e => ({ ...e }));
    },

    // The player's action; total = their street total after it.
    playerAction(street, action, total = 0) {
      push(street, 'player', action, total);
    },

    // Nothing to call (or preflop as the button facing only the blind).
    // Returns { action: 'bet' | 'check' | 'call', amount (new street total) }.
    // noFold: the Trainer's flow has no fold for a button that faces only the
    // big blind, so a fold there becomes a limp.
    act(info, { noFold = false } = {}) {
      const sit = situation(info);
      const d = decideBotAction(sit, brain, reads, rng);
      if (noFold && d.action === 'fold') d.action = 'call';
      const toCall = sit.tableBet - sit.streetBet;
      if (d.action === 'raise' && d.target > sit.tableBet) {
        push(info.street, 'opp', sit.tableBet === 0 ? 'bet' : 'raise', d.target);
        return { action: 'bet', amount: d.target, why: d.why };
      }
      if (toCall > 0 && d.action === 'fold') { push(info.street, 'opp', 'fold', sit.streetBet); return { action: 'fold', amount: sit.streetBet, why: d.why }; }
      if (toCall > 0) { push(info.street, 'opp', 'call', sit.tableBet); return { action: 'call', amount: sit.tableBet, why: d.why }; }
      push(info.street, 'opp', 'check', sit.streetBet);
      return { action: 'check', amount: sit.streetBet, why: d.why };
    },

    // Facing the player's bet or raise. Returns { action: 'fold' | 'call' }.
    respond(info) {
      const sit = situation(info);
      const d = decideBotAction(sit, brain, reads, rng);
      if (d.action === 'fold') { push(info.street, 'opp', 'fold', sit.streetBet); return { action: 'fold', why: d.why }; }
      push(info.street, 'opp', 'call', sit.tableBet);
      return { action: 'call', why: d.why };
    },

    // After the hand: net = opponent's chip change; playerShown = the player's
    // hole cards if they were shown down.
    endHand({ net, stackBefore, board = [], playerShown = null }) {
      recordHand(reads, { players: ['player', 'opp'], history: log, showdown: playerShown ? [{ id: 'player', hole: playerShown }] : [], board });
      brain = brainAfterHand(brain, { net, stackBefore, bigBlind, lostAsFavorite: false });
      hand = null;
    },

    // This hand's actions so far, both players ({ street, id: 'player' | 'opp', action, total }).
    get history() { return log.map(e => ({ ...e })); },

    _log: () => log,
    _totals: totals,
  };
}
