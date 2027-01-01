// A Sit & Go at a Friends table (second gap review #13). The host starts one
// between hands: everyone seated and playing (bots too) is in, each starts on
// the table's starting stack, the blinds rise every 8 hands (Regular) or 4
// (Turbo) on the Bots Sit & Go schedule scaled to the stack (3,000 chips =
// 25/50), and there are no rebuys. When one player has every chip it ends: the
// prize pool is everyone's starting stack (play chips), winner takes all with
// 2–3 players, 65%/35% with 4 or more, and each player's stack becomes their
// prize. The table then plays on as before at its own blinds.
//
// Pure, on the table state of engine/friendTable.js (state.sng); the server
// (engine/friendServer.js) calls these. No imports from friendTable.js (it
// imports sngView from here).
import { SNG_BLINDS, SNG_START_STACK, speedById, payouts, bustPlaces, SNG_SPEEDS } from './sitAndGo.js';

export const FRIEND_SNG_SPEEDS = SNG_SPEEDS.map(s => ({ id: s.id, name: s.name, handsPerLevel: s.handsPerLevel }));
export const SNG_MAX_ENTRANTS = 9;
export class SngError extends Error {}

const clone = (s) => JSON.parse(JSON.stringify(s));
const playing = (s) => !!s && !s.leaving && !s.away && !s.sittingOut;

// Blinds for the level after `handsPlayed` hands, scaled from 3,000 chips.
export function sngBlinds(startStack, handsPlayed, speedId) {
  const per = speedById(speedId).handsPerLevel;
  const idx = Math.floor(Math.max(0, handsPlayed) / per);
  const scale = Math.max(1, startStack) / SNG_START_STACK;
  const [sb0, bb0] = idx < SNG_BLINDS.length ? SNG_BLINDS[idx]
    : SNG_BLINDS[SNG_BLINDS.length - 1].map(x => x * 2 ** (idx - SNG_BLINDS.length + 1));
  const bb = Math.max(2, Math.round(bb0 * scale));
  const sb = Math.max(1, Math.round((sb0 / bb0) * bb));
  return { level: idx + 1, sb, bb, handsLeft: per - (Math.max(0, handsPlayed) % per) };
}

// Who'd be in if the host started now (seated and playing; at least two, one a person).
export function sngEntrants(state) {
  return state.seats.map((s, i) => ({ s, i })).filter(x => playing(x.s));
}

export function startSng(state, { speed = 'regular' } = {}) {
  if (state.sng?.active) throw new SngError('A Sit & Go is already on.');
  if (state.hand && !state.hand.result) throw new SngError('Start the Sit & Go between hands.');
  const ins = sngEntrants(state);
  if (ins.length < 2 || !ins.some(x => !x.s.bot)) throw new SngError('A Sit & Go needs two players seated, one of them a person.');
  const next = clone(state);
  const stack = next.settings.startingStack;
  const sp = speedById(speed).id;
  const b = sngBlinds(stack, 0, sp);
  next.sng = {
    active: true, speed: sp, startStack: stack, handsPlayed: 0,
    base: { smallBlind: next.settings.smallBlind, bigBlind: next.settings.bigBlind },
    entrants: ins.map(x => ({ playerId: x.s.playerId, name: x.s.name, bot: !!x.s.bot })),
    out: [], result: null,
  };
  for (const { i } of ins) next.seats[i].chips = stack;
  next.settings = { ...next.settings, smallBlind: b.sb, bigBlind: b.bb };
  delete next.nextSettings; delete next.pendingChips; delete next.lastRebuy;
  return next;
}

// Before each deal: this level's blinds.
export function sngBeforeDeal(state) {
  if (!state.sng?.active) return state;
  const b = sngBlinds(state.sng.startStack, state.sng.handsPlayed, state.sng.speed);
  if (state.settings.bigBlind === b.bb && state.settings.smallBlind === b.sb) return state;
  const next = clone(state);
  next.settings = { ...next.settings, smallBlind: b.sb, bigBlind: b.bb };
  return next;
}

const seatOfId = (state, id) => state.seats.findIndex(s => s && s.playerId === id);

// After a hand's result: who went out (places), and the end with the prizes.
export function sngAfterHand(state) {
  const sng = state.sng;
  const h = state.hand;
  if (!sng?.active || !h?.result) return state;
  const next = clone(state);
  const g = next.sng;
  g.handsPlayed += 1;
  const outIds = new Set(g.out.map(o => o.playerId));
  const remaining = g.entrants.filter(e => !outIds.has(e.playerId));
  const busted = remaining.filter(e => {
    const i = seatOfId(next, e.playerId);
    return i < 0 || (next.seats[i]?.chips ?? 0) <= 0;
  }).map(e => {
    const i = seatOfId(next, e.playerId);
    const p = i >= 0 ? h.players[i] : null;
    return { id: e.playerId, startChips: p ? (p.invested || 0) : 0 };
  });
  for (const b of bustPlaces(remaining.length, busted)) {
    const e = g.entrants.find(x => x.playerId === b.id);
    g.out.push({ playerId: b.id, name: e?.name || 'Player', place: b.place });
  }
  const left = g.entrants.filter(e => !g.out.some(o => o.playerId === e.playerId));
  // Over: one left, or only bots left (they don't play on by themselves): the
  // bots still in place by their stacks.
  if (left.length <= 1 || !left.some(e => !e.bot)) {
    const byChips = [...left].sort((a, b) => (next.seats[seatOfId(next, b.playerId)]?.chips ?? 0) - (next.seats[seatOfId(next, a.playerId)]?.chips ?? 0));
    byChips.forEach((e, k) => g.out.push({ playerId: e.playerId, name: e.name, place: k + 1 }));
    return finishSng(next);
  }
  return next;
}

function finishSng(next) {
  const g = next.sng;
  const n = g.entrants.length;
  const prizes = payouts(g.startStack, n);
  // The pool is the chips the entrants hold now (every chip they started with):
  // prizes add up to it, so no chip is made or lost.
  const held = g.entrants.reduce((t, e) => t + Math.max(0, next.seats[seatOfId(next, e.playerId)]?.chips ?? 0), 0);
  const pool = g.startStack * n;
  const places = [...g.out].sort((a, b) => a.place - b.place).map(o => ({ ...o, prize: prizes[o.place - 1] ?? 0 }));
  // An entrant who left the table took their chips with them: their part of the
  // pool isn't there to pay out, so prizes are scaled to what is.
  const k = pool > 0 ? held / pool : 0;
  let paid = 0;
  places.forEach((p, idx) => { p.prize = idx === 0 ? 0 : Math.floor(p.prize * k); paid += p.prize; });
  if (places.length) places[0].prize = held - paid;
  for (const p of places) {
    const i = seatOfId(next, p.playerId);
    if (i >= 0) next.seats[i].chips = p.prize;
  }
  next.settings = { ...next.settings, ...g.base };
  next.sng = { ...g, active: false, result: places.map(p => ({ name: p.name, place: p.place, prize: p.prize })) };
  return next;
}

// The host stops it early: stacks stay as they are, the table's blinds come back.
export function stopSng(state) {
  if (!state.sng?.active) return state;
  if (state.hand && !state.hand.result) throw new SngError('Stop it between hands.');
  const next = clone(state);
  next.settings = { ...next.settings, ...next.sng.base };
  next.sng = null;
  return next;
}

// Clears a finished one's result (the host's "Done").
export function clearSng(state) {
  if (!state.sng || state.sng.active) return state;
  const next = clone(state);
  next.sng = null;
  return next;
}

// What every player sees (no ids).
export function sngView(state) {
  const g = state?.sng;
  if (!g) return null;
  const b = g.active ? sngBlinds(g.startStack, g.handsPlayed, g.speed) : null;
  const nextB = g.active ? sngBlinds(g.startStack, g.handsPlayed + b.handsLeft, g.speed) : null;
  return {
    active: !!g.active, speed: g.speed, startStack: g.startStack, entrants: g.entrants.length,
    left: g.entrants.length - g.out.length,
    level: b?.level ?? null, sb: b?.sb ?? null, bb: b?.bb ?? null, handsLeft: b?.handsLeft ?? null,
    next: nextB ? { sb: nextB.sb, bb: nextB.bb } : null,
    out: g.out.map(o => ({ name: o.name, place: o.place })),
    result: g.result || null,
  };
}
