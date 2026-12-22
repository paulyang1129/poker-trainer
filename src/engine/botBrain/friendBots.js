// Connects the bot brain to a friends table (engine/friendTable.js).
//
// At a friends table the host's browser runs the game, so it also runs the
// bots: when a bot seat is to act, the host asks friendBotAction for its move
// and plays it like any other player's. The bots are the same as on the Bots
// tab (each a blend of player types with a mood, see docs/bot-brain.md), and
// they keep table-wide reads on everyone, people and bots alike.
//
// Pure: no React, window or storage. Randomness comes from the rng passed in.

import { decideBotAction, brainAfterHand, recordHand } from './index.js';
import { legalActions } from '../friendTable.js';

export const FRIEND_BOT_NAMES = ['Alex', 'Blake', 'Casey', 'Drew', 'Ellis', 'Finn', 'Gray', 'Harper', 'Indy'];
export const FRIEND_BOT_LOOKS = 8;     // avatars 'bot-0'..'bot-7' (drawn in src/ui/botLook.js)
const RAISE_CAP = 4;                    // bets and raises a bot will make on one street

// A name and look for a new bot: the first of the names nobody at the table uses.
export function nextBotIdentity(state, rng = Math.random) {
  const taken = new Set(state.seats.filter(Boolean).map(s => s.name.toLowerCase()));
  const name = FRIEND_BOT_NAMES.find(n => !taken.has(n.toLowerCase())) || `Bot ${state.seats.filter(Boolean).length + 1}`;
  const usedLooks = new Set(state.seats.filter(s => s && s.bot).map(s => s.avatar));
  let look = 0;
  while (look < FRIEND_BOT_LOOKS - 1 && usedLooks.has(`bot-${look}`)) look++;
  const playerId = `bot-${Date.now().toString(36)}-${Math.floor(rng() * 1e9).toString(36)}`;
  return { playerId, name, avatar: `bot-${look}` };
}

// Position names for everyone dealt in, from the button round the table, in
// the brain's terms (BTN, SB, BB, then UTG … MP … CO). Heads-up: BTN and BB.
export function tablePositions(state) {
  const h = state.hand;
  const n = state.seats.length;
  const order = [];
  for (let k = 0; k < n; k++) {
    const seat = (h.dealer + k) % n;
    if (h.players[seat]) order.push(seat);
  }
  const names = {};
  if (order.length === 2) { names[order[0]] = 'BTN'; names[order[1]] = 'BB'; return names; }
  names[order[0]] = 'BTN'; names[order[1]] = 'SB'; names[order[2]] = 'BB';
  const rest = order.slice(3);
  rest.forEach((seat, i) => {
    if (i === rest.length - 1 && rest.length > 1) names[seat] = 'CO';
    else names[seat] = i < Math.ceil((rest.length - 1) / 2) || rest.length === 1 ? 'UTG' : 'MP';
  });
  return names;
}

// The hand's log in the brain's history form: { street, id, action, total }.
export function handHistory(state) {
  const h = state.hand;
  const idOf = (seat) => state.seats[seat]?.playerId ?? `seat-${seat}`;
  return (h?.log || []).map(e => {
    let action = e.action;
    if (action === 'SB' || action === 'BB' || action === 'sb' || action === 'bb') action = 'post';
    return { street: e.street, id: idOf(e.seat), action, total: e.total ?? 0 };
  });
}

// What the bot in `seat` can see, in the shape decideBotAction takes.
export function friendBotSituation(state, seat) {
  const h = state.hand;
  const s = state.seats[seat];
  const p = h.players[seat];
  const pos = tablePositions(state);
  const history = handHistory(state);
  const thisStreet = history.filter(e => e.street === h.street && e.action !== 'post');
  let top = 0, raiseCount = 0;
  thisStreet.forEach(e => { if (e.total > top) { if (e.action !== 'call') raiseCount++; top = e.total; } });
  const legal = legalActions(state, seat);
  const opponents = Object.keys(h.players).map(Number)
    .filter(k => k !== seat && !h.players[k].folded)
    .map(k => ({ id: state.seats[k].playerId, stack: state.seats[k].chips, streetBet: h.players[k].streetBet, position: pos[k], folded: false }));
  return {
    street: h.street, hole: p.hole, board: h.board.slice(0, h.shown), bigBlind: state.settings.bigBlind,
    pot: h.pot + Object.values(h.players).reduce((t, q) => t + q.streetBet, 0),
    tableBet: h.tableBet, streetBet: p.streetBet, stack: s.chips,
    minRaiseTo: legal ? legal.minTarget : h.tableBet + h.minRaise, raiseCount,
    position: pos[seat] || 'BTN', numPlayers: Object.keys(h.players).length, selfId: s.playerId,
    opponents, history,
  };
}

/**
 * The bot in `seat` picks its move. Returns a friendTable action
 * ({ type: 'fold'|'check'|'call'|'raise', amount }) that is always legal,
 * or null if it isn't that seat's turn.
 */
export function friendBotAction(state, seat, brain, reads, rng = Math.random, opts = {}) {
  const legal = legalActions(state, seat);
  if (!legal) return null;
  const sit = friendBotSituation(state, seat);
  const d = decideBotAction(sit, brain, reads, rng, opts);
  if (d.action === 'raise' && legal.canRaise && sit.raiseCount < RAISE_CAP) {
    const amount = Math.max(legal.minTarget, Math.min(legal.maxTarget, Math.round(d.target ?? legal.minTarget)));
    if (amount > state.hand.tableBet) return { type: 'raise', amount, why: d.why };
  }
  if (d.action === 'fold' && !legal.canCheck) return { type: 'fold', why: d.why };
  if ((d.action === 'call' || d.action === 'raise') && !legal.canCheck) return { type: 'call', why: d.why };
  return { type: 'check', why: d.why };
}

/**
 * After a hand ends (state.hand.result is set): add what everyone did to the
 * table's reads and update each bot's mood. brains: { [playerId]: brain }.
 * Returns the new brains; reads is updated in place.
 */
export function friendHandFinished(state, brains, reads) {
  const h = state.hand;
  if (!h?.result) return brains;
  const ids = Object.keys(h.players).map(k => state.seats[k]?.playerId).filter(Boolean);
  const showdown = Object.entries(h.result.shown || {})
    .map(([seat, hole]) => ({ id: state.seats[seat]?.playerId, hole }))
    .filter(x => x.id);
  recordHand(reads, { players: ids, history: handHistory(state), showdown, board: h.result.showdown ? h.board : h.board.slice(0, h.shown) });
  const out = { ...brains };
  Object.keys(h.players).map(Number).forEach(seat => {
    const s = state.seats[seat];
    if (!s || !s.bot || !out[s.playerId]) return;
    const won = h.result.winners.filter(w => w.seat === seat).reduce((t, w) => t + w.amount, 0)
      + (h.result.returned || []).filter(r => r.seat === seat).reduce((t, r) => t + r.amount, 0);
    const net = won - h.players[seat].invested;
    out[s.playerId] = brainAfterHand(out[s.playerId], { net, stackBefore: s.chips - net, bigBlind: state.settings.bigBlind, lostAsFavorite: false });
  });
  return out;
}
