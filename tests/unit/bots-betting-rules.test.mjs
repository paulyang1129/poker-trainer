/**
 * bots-betting-rules.test.mjs — Bots-table betting rules found in the Dec 22 bug hunt
 * (src/engine/bettingRound.js):
 *   - a short all-in raise doesn't re-open the betting for seats that already acted
 *   - a full raise does, and sets the size the next raise must add
 *   - the player's own short all-in raise (afterHeroRaise)
 *   - the uncalled part of the top bet once a round closes (uncalledTopBet)
 *   - the button moves to the next seat still at the table when a bot busts
 *
 * Seat 0 = player, seat s = bots[s - 1], clockwise.
 * Run: node tests/unit/bots-betting-rules.test.mjs
 */
import { runBotTurns, afterHeroRaise, uncalledTopBet, nextDealerSeat } from '../../src/engine/bettingRound.js';

const G = s => `\x1b[32m${s}\x1b[0m`;
const R = s => `\x1b[31m${s}\x1b[0m`;
let passed = 0, failed = 0;
function check(label, actual, expected) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  if (ok) { passed++; console.log(G('  ✓ ') + label); }
  else    { failed++; console.log(R('  ✗ ') + `${label}\n      expected ${JSON.stringify(expected)}\n      got      ${JSON.stringify(actual)}`); }
}

const BB = 1000;
const bot = (id, streetBet = 0, chips = 100_000) => ({ id, name: `B${id}`, chips, streetBet, folded: false });

// ── short all-in after others acted ──────────────────────────────────────────
console.log('\nshort all-in raise');
{
  // Flop, 3 bots. Seat 1 bets 10,000 (full bet), seat 2 calls, seat 3 shoves for
  // 12,000 (+2,000, less than a 10,000 raise). Seat 1 and the player owe a call
  // but seat 1 may not re-raise; the player, who hasn't acted yet, still may.
  const bots = [bot(0), bot(1), bot(2, 0, 12_000)];
  const plan = {
    0: [{ action: 'raise', target: 10_000 }, { action: 'raise', target: 40_000 }],
    1: [{ action: 'call' }, { action: 'call' }],
    2: [{ action: 'raise', target: 12_000 }],
  };
  const r = runBotTurns({
    bots, startSeat: 1, pending: new Set([0, 1, 2, 3]), tableBet: 0, raiseCount: 0, raiseCap: 4,
    heroCanAct: true, pot: 6000, lastRaise: BB, callOnly: new Set(),
    decide: (b, i) => plan[i].shift() || { action: 'call' },
  });
  check('walk stops for the player', r.heroToAct, true);
  check('the player is not call-only (had not acted yet)', r.callOnly.has(0), false);
  check('seat 1 (acted before the short shove) is call-only', r.callOnly.has(1), true);
  check('last full raise is still the 10,000 bet', r.lastRaise, 10_000);
  check('table bet is the shove', r.tableBet, 12_000);

  // Player calls; the walk goes on: seat 1 wanted to re-raise to 40,000 but may only call.
  const pending = new Set(r.pending); pending.delete(0);
  const r2 = runBotTurns({
    bots: r.bots, startSeat: 1, pending, tableBet: 12_000, raiseCount: r.raiseCount, raiseCap: 4,
    heroCanAct: true, pot: 0, lastRaise: r.lastRaise, callOnly: r.callOnly,
    decide: (b, i) => plan[i].shift() || { action: 'call' },
  });
  check('seat 1 calls instead of re-raising', r2.events.map(e => [e.seat, e.action]), [[1, 'call'], [2, 'call']]);
  check('seat 1 matched 12,000, not more', r2.bots[0].streetBet, 12_000);
  check('round closes without the player acting again', r2.heroToAct, false);
}

console.log('\nfull raise re-opens');
{
  // Seat 1 bets 2,000; seat 2 raises to 6,000 (a full raise of 4,000). Everyone
  // who acted can act again with every option, and the next raise must add 4,000.
  const plan = { 0: [{ action: 'raise', target: 2000 }], 1: [{ action: 'raise', target: 6000 }] };
  const r = runBotTurns({
    bots: [bot(0), bot(1)], startSeat: 1, pending: new Set([0, 1, 2]), tableBet: 0, raiseCount: 0, raiseCap: 4,
    heroCanAct: true, pot: 0, lastRaise: BB, callOnly: new Set(),
    decide: (b, i) => plan[i].shift() || { action: 'call' },
  });
  check('nobody is call-only', [...r.callOnly], []);
  check('last raise size is 4,000', r.lastRaise, 4000);
}

console.log('\nbot raises below the minimum');
{
  // Facing a 3,000 open (last raise 2,000), a bot asks to raise to 4,000: that's
  // not a legal raise unless all-in, so it becomes the minimum, 5,000. (The
  // player opened and still has chips, so someone can answer the raise.)
  const r = runBotTurns({
    bots: [bot(0, 0)], startSeat: 1, pending: new Set([1]), tableBet: 3000, raiseCount: 1, raiseCap: 4,
    heroCanAct: true, pot: 4500, lastRaise: 2000, callOnly: new Set(),
    decide: () => ({ action: 'raise', target: 4000 }),
  });
  check('raised to the 5,000 minimum', r.bots[0].streetBet, 5000);
  const s = runBotTurns({
    bots: [bot(0, 0, 3500)], startSeat: 1, pending: new Set([1]), tableBet: 3000, raiseCount: 1, raiseCap: 4,
    heroCanAct: true, pot: 4500, lastRaise: 2000, callOnly: new Set(),
    decide: () => ({ action: 'raise', target: 4000 }),
  });
  check('a short stack may still go all-in for less', s.bots[0].streetBet, 3500);
}

// ── the player's own raise ───────────────────────────────────────────────────
console.log('\nafterHeroRaise');
{
  // Bot at seat 2 bet 10,000; seat 1 had already called before the player.
  // The player is all-in for 14,000 (+4,000: short). Seat 1 already acted → call-only;
  // seat 2 (the bettor) acted too → call-only; seat 3 hadn't acted → full options.
  const a = afterHeroRaise({ raiseTo: 14_000, tableBet: 10_000, lastRaise: 10_000,
    pending: new Set([0, 3]), liveSeats: [1, 2, 3], callOnly: new Set() });
  check('short all-in: acted seats call-only', [...a.callOnly].sort(), [1, 2]);
  check('short all-in: last raise unchanged', a.lastRaise, 10_000);
  check('every live seat must respond', [...a.pending].sort(), [1, 2, 3]);
  const b = afterHeroRaise({ raiseTo: 30_000, tableBet: 10_000, lastRaise: 10_000,
    pending: new Set([0, 3]), liveSeats: [1, 2, 3], callOnly: new Set([2]) });
  check('full raise: nobody call-only', [...b.callOnly], []);
  check('full raise: new raise size 20,000', b.lastRaise, 20_000);
}

// ── uncalled top bet ─────────────────────────────────────────────────────────
console.log('\nuncalledTopBet');
check('short all-in call: 7,000 above the player goes back to seat 2',
  uncalledTopBet([3000, 0, 10_000]), { seat: 2, amount: 7000 });
check('a folded caller counts as the second bet', uncalledTopBet([0, 6000, 10_000, 2000]), { seat: 2, amount: 4000 });
check('two matched top bets: nothing uncalled', uncalledTopBet([10_000, 10_000, 3000]), null);
check('nothing bet', uncalledTopBet([0, 0, 0]), null);

// ── button when a bot busts ──────────────────────────────────────────────────
console.log('\nnextDealerSeat');
check('first hand: the player has the button', nextDealerSeat(null, null, ['player', '0']), 0);
check('no bust: moves one seat', nextDealerSeat(['player', '0', '1'], 1, ['player', '0', '1']), 2);
check('wraps to the player', nextDealerSeat(['player', '0', '1'], 2, ['player', '0', '1']), 0);
// Dealer was b2 (seat 3); b0 (seat 1) busted. Next button is b3, now at seat 3.
check('a bot behind the button busted: next live seat gets it',
  nextDealerSeat(['player', '0', '1', '2', '3', '4'], 3, ['player', '1', '2', '3', '4']), 3);
// Dealer was b0 (seat 1) and b0 busted: the button goes to b1 (now seat 1).
check('the dealer busted: next seat clockwise gets it',
  nextDealerSeat(['player', '0', '1', '2'], 1, ['player', '1', '2']), 1);

console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
