// Helpers for building bot-brain test situations from short card strings.
import { createBrain, decideBotAction, createReads, seededRng } from '../../../src/engine/botBrain/index.js';

export const cards = s => (s ? s.match(/../g).map(x => ({ rank: x[0], suit: x[1] })) : []);

// Run one spot many times (fresh seeded rng each time) and count actions.
export function freq(style, sitFn, runs = 200, { reads = createReads(), brainSeed = null, iterations = 120 } = {}) {
  const counts = { fold: 0, check: 0, call: 0, raise: 0 };
  const targets = [];
  for (let i = 0; i < runs; i++) {
    const rng = seededRng(1000 + i);
    const brain = createBrain(style, seededRng(brainSeed ?? (5000 + i)));
    const d = decideBotAction(sitFn(i), brain, reads, rng, { iterations });
    counts[d.action]++;
    if (d.action === 'raise') targets.push(d.target);
  }
  const f = Object.fromEntries(Object.entries(counts).map(([k, v]) => [k, v / runs]));
  return { ...f, targets };
}

// A heads-up or multiway spot with sensible defaults.
export function spot(o) {
  const bb = 1000;
  return {
    street: o.street || 'preflop', hole: cards(o.hole), board: cards(o.board || ''),
    bigBlind: bb, pot: o.pot ?? 1500, tableBet: o.tableBet ?? (o.street && o.street !== 'preflop' ? 0 : bb),
    streetBet: o.streetBet ?? 0, stack: o.stack ?? 100 * bb, minRaiseTo: o.minRaiseTo ?? Math.max(bb, 2 * (o.tableBet ?? bb)),
    raiseCount: o.raiseCount ?? 0, position: o.position || 'BTN', numPlayers: o.numPlayers ?? 6, selfId: 'me',
    opponents: o.opponents || [{ id: 'hero', stack: o.oppStack ?? 100 * bb, streetBet: o.oppStreetBet ?? 0, position: o.oppPosition || 'BB' }],
    history: o.history || [], inPosition: o.inPosition,
  };
}
