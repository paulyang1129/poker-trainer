/**
 * bug-sweep-2-tables.test.mjs — betting actions at the tables (bug sweep 2):
 *   C1  a lone bot can't raise over your all-in in the bot walk (runBotTurns)
 *   C2  RaiseMenu's All In never offers a raise below the minimum (raiseSizing)
 *   C3  RaiseMenu's 2× / 3× presets never fall below the minimum raise
 *   C4  a queued Friends "Call (all in)" is dropped after a re-raise (queuedCallStale)
 *
 * Seat 0 = player, seat s = bots[s - 1], clockwise.
 * Run: node tests/unit/bug-sweep-2-tables.test.mjs
 */
import { runBotTurns } from '../../src/engine/bettingRound.js';
import { raiseSizing } from '../../src/components/shared/raisePresets.js';
import { queuedCallStale } from '../../src/components/friends/preActionStale.js';

const G = s => `\x1b[32m${s}\x1b[0m`;
const R = s => `\x1b[31m${s}\x1b[0m`;
let passed = 0, failed = 0;
function check(label, actual, expected) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  if (ok) { passed++; console.log(G('  ✓ ') + label); }
  else    { failed++; console.log(R('  ✗ ') + `${label}\n      expected ${JSON.stringify(expected)}\n      got      ${JSON.stringify(actual)}`); }
}

const BB = 1000;
const bot = (id, streetBet = 0, chips = 100_000, folded = false) => ({ id, name: `B${id}`, chips, streetBet, folded });

// ── C1 ───────────────────────────────────────────────────────────────────────
console.log('\nC1 · a lone bot facing your all-in');
{
  // You shoved for 20,000 (no chips left); the only other bot folded. The live
  // bot wants to raise to 60,000 — nobody could answer, so it just calls.
  const r = runBotTurns({
    bots: [bot(0, 0), bot(1, 0, 50_000, true)], startSeat: 1, pending: new Set([1]),
    tableBet: 20_000, raiseCount: 1, raiseCap: 4, heroCanAct: false, pot: 21_500,
    lastRaise: 19_000, callOnly: new Set(),
    decide: () => ({ action: 'raise', target: 60_000 }),
  });
  check('the bot calls instead of raising', r.events.map(e => e.action), ['call']);
  check('it puts in only the 20,000 call', r.bots[0].streetBet, 20_000);
  check('the table bet stays at your all-in', r.tableBet, 20_000);
  check('no raise counted', r.raiseCount, 1);

  // Same spot with a second bot still live with chips: that bot could answer,
  // so the raise stands.
  const plan = { 0: [{ action: 'raise', target: 60_000 }], 1: [{ action: 'fold' }] };
  const s = runBotTurns({
    bots: [bot(0, 0), bot(1, 0)], startSeat: 1, pending: new Set([1, 2]),
    tableBet: 20_000, raiseCount: 1, raiseCap: 4, heroCanAct: false, pot: 21_500,
    lastRaise: 19_000, callOnly: new Set(),
    decide: (b, i) => plan[i].shift() || { action: 'call' },
  });
  check('with another live bot the raise stands', s.events.map(e => [e.seat, e.action]), [[1, 'raise'], [2, 'fold']]);

  // A bet into nobody: the lone live bot checks behind your all-in on a later street.
  const t = runBotTurns({
    bots: [bot(0, 0)], startSeat: 1, pending: new Set([1]),
    tableBet: 0, raiseCount: 0, raiseCap: 4, heroCanAct: false, pot: 40_000,
    lastRaise: BB, callOnly: new Set(),
    decide: () => ({ action: 'raise', target: 5000 }),
  });
  check('a lone bot with nobody to bet into checks', t.events.map(e => e.action), ['check']);
  check('…and puts nothing in', t.potAdded, 0);

  // The player still has chips: the bot may raise them.
  const u = runBotTurns({
    bots: [bot(0, 0)], startSeat: 1, pending: new Set([1]),
    tableBet: 3000, raiseCount: 1, raiseCap: 4, heroCanAct: true, pot: 4500,
    lastRaise: 2000, callOnly: new Set(),
    decide: () => ({ action: 'raise', target: 9000 }),
  });
  check('the player can answer: the bot raises', [u.events[0].action, u.bots[0].streetBet, u.heroToAct], ['raise', 9000, true]);
}

// ── C2 / C3 ──────────────────────────────────────────────────────────────────
const totals = (r) => r.presets.map(p => [p.label, p.total]);

console.log('\nC2 · All In is never a raise below the minimum');
{
  // Friends: facing 2,000 (min raise to 4,000); the bettor has only 500 behind,
  // so the most any opponent can cover is 2,500. All In used to send 2,500 — a
  // raise the table rejects ("The smallest raise is 4,000").
  const r = raiseSizing({ pot: 3500, playerSB: 0, oppSB: 2000, playerChips: 50_000,
    maxOppTotal: 2500, minRaiseTotal: 4000, bigBlind: BB });
  check('All In is the 4,000 minimum raise', r.effectiveAllIn, 4000);
  check('no preset under the minimum', r.presets.every(p => p.total >= r.minTotal), true);
  check('only All In is left', totals(r), [['All In', 4000]]);

  // Your stack is short of a full raise but more than a call: All In is your
  // whole stack (a legal all-in for less), not a min raise you can't afford.
  const s = raiseSizing({ pot: 3500, playerSB: 0, oppSB: 2000, playerChips: 3000,
    maxOppTotal: 100_000, minRaiseTotal: 3000, bigBlind: BB });
  check('short stack: All In is the whole stack', s.effectiveAllIn, 3000);
  check('short stack: min is the stack too', s.minTotal, 3000);
  check('short stack: one button', totals(s), [['All In', 3000]]);

  // Without the game's own minimum (Trainer / Bots), a short stack is the same.
  const t = raiseSizing({ pot: 3000, playerSB: 0, oppSB: 2000, playerChips: 2500, bigBlind: BB });
  check('fallback min never above the stack', [t.minTotal, t.effectiveAllIn], [2500, 2500]);

  // Normal spot: All In capped at the biggest opponent stack, above the minimum.
  const n = raiseSizing({ pot: 1500, playerSB: 0, oppSB: 1000, playerChips: 100_000,
    maxOppTotal: 30_000, bigBlind: BB });
  check('All In capped at what an opponent can cover', n.effectiveAllIn, 30_000);
}

console.log('\nC3 · 2× / 3× presets never fall below the minimum raise');
{
  // Facing a 400 all-in bet postflop (less than a big blind): min raise to 1,400.
  // 2× (800) and 3× (1,200) used to be offered — both below the minimum.
  const r = raiseSizing({ pot: 6400, playerSB: 0, oppSB: 400, playerChips: 100_000, bigBlind: BB });
  check('min raise is 1,400', r.minTotal, 1400);
  check('every preset at or above it', r.presets.every(p => p.total >= 1400), true);
  check('2× / 3× collapse to one min-raise button', totals(r).slice(0, 2), [['2×', 1400], ['Pot', 7200]]);

  // The game's own minimum above 2× (several raises in): floored there.
  const s = raiseSizing({ pot: 20_000, playerSB: 0, oppSB: 6000, playerChips: 100_000,
    minRaiseTotal: 14_000, bigBlind: BB });
  check('2× / 3× floored at the 14,000 minimum', totals(s)[0], ['2×', 14_000]);
  check('3× kept when above it', totals(s)[1], ['3×', 18_000]);

  // Capped at all-in: presets that reach the stack drop out, All In stays.
  const t = raiseSizing({ pot: 4000, playerSB: 0, oppSB: 2000, playerChips: 5000, bigBlind: BB });
  check('presets above the stack drop out', totals(t), [['2×', 4000], ['All In', 5000]]);

  // A normal facing-bet spot is unchanged.
  const u = raiseSizing({ pot: 4500, playerSB: 1000, oppSB: 3000, playerChips: 100_000, bigBlind: BB });
  check('normal spot: 2× 3× Pot All In', totals(u), [['2×', 6000], ['3×', 9000], ['Pot', 9500], ['All In', 101_000]]);
}

// ── C4 ───────────────────────────────────────────────────────────────────────
console.log('\nC4 · a queued call dropped after a re-raise');
{
  // You have 5,000 behind facing a 10,000 bet: "Call 5,000 (all in)" queued.
  // Someone re-raises to 30,000 — the capped call price is still 5,000, but the
  // queued call must not answer the bigger bet.
  const queued = { id: 'checkCall', callCost: 5000, tableBet: 10_000, key: '3-flop' };
  check('re-raise: stale', queuedCallStale(queued, 30_000), true);
  check('same bet: still good', queuedCallStale(queued, 10_000), false);
  check('a queued check after a bet: stale', queuedCallStale({ id: 'checkCall', callCost: 0, tableBet: 0 }, 2000), true);
  check('a queued fold is never stale', queuedCallStale({ id: 'fold', callCost: 0, tableBet: 0 }, 2000), false);
  check('a queued raise is left to preActionMove', queuedCallStale({ id: 'raise', callCost: 0, tableBet: 0 }, 2000), false);
  check('nothing queued', queuedCallStale(null, 2000), false);
}

console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
