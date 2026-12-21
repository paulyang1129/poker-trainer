/**
 * test-betting-order.mjs — seat-ordered action loop (src/engine/bettingRound.js)
 *
 * Reproduces the Dec 21 play-test finding: in Bot Practice every bot acted
 * before the player, in array order, whatever the button. These checks pin the
 * real Hold'em order: who opens each street, the big blind's option, bots after
 * the player acting after the player, and a raise re-opening the action.
 *
 * Seat 0 = player, seat s = bots[s - 1], clockwise.
 * Run: node tests/unit/betting-order.test.mjs
 */
import { firstToActSeat, openingPending, runBotTurns } from '../../src/engine/bettingRound.js';

const G = s => `\x1b[32m${s}\x1b[0m`;
const R = s => `\x1b[31m${s}\x1b[0m`;
let passed = 0, failed = 0;
function check(label, actual, expected) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  if (ok) { passed++; console.log(G('  ✓ ') + label); }
  else    { failed++; console.log(R('  ✗ ') + `${label}\n      expected ${JSON.stringify(expected)}\n      got      ${JSON.stringify(actual)}`); }
}

const bot = (id, streetBet = 0, chips = 100_000) => ({ id, name: `B${id}`, chips, streetBet, folded: false });
const always = action => () => ({ action });
const BB = 1000;

// ── firstToActSeat ───────────────────────────────────────────────────────────
console.log('\nfirstToActSeat');
// 6-handed, dealer = player (seat 0): SB=1, BB=2, UTG=3
check('6-max preflop, BTN=0 → UTG is seat 3', firstToActSeat('preflop', 0, 6), 3);
check('6-max flop,    BTN=0 → SB is seat 1',  firstToActSeat('flop', 0, 6), 1);
// Dec 21 hand #3: dealer = Blake (seat 2) → SB Casey 3, BB Drew 4, UTG Ellis 5
check('6-max preflop, BTN=2 → UTG is seat 5', firstToActSeat('preflop', 2, 6), 5);
// Dec 21 hand #4: dealer = Casey (seat 3) → SB 4, BB 5, UTG = player
check('6-max preflop, BTN=3 → UTG is the player', firstToActSeat('preflop', 3, 6), 0);
check('3-handed preflop, BTN=1 → BTN opens', firstToActSeat('preflop', 1, 3), 1);
check('HU preflop → button (SB) first',       firstToActSeat('preflop', 1, 2), 1);
check('HU flop → BB first',                   firstToActSeat('flop', 1, 2), 0);

// ── order of bot actions ─────────────────────────────────────────────────────
console.log('\nrunBotTurns');
{
  // 6-max, dealer = player. Blinds: seat1 SB 500, seat2 BB 1000. Everyone else limps.
  const bots = [bot(0, 500), bot(1, BB), bot(2), bot(3), bot(4)];
  const r = runBotTurns({
    bots, startSeat: firstToActSeat('preflop', 0, 6), pending: openingPending(100_000, false, bots),
    tableBet: BB, raiseCount: 0, raiseCap: 4, heroCanAct: true, decide: always('call'), pot: 1500,
  });
  check('player on BTN: UTG, MP, CO act, then it is the player', r.events.map(e => e.seat), [3, 4, 5]);
  check('…and the player is next to act', r.heroToAct, true);
  check('…blinds still owe an action', [...r.pending].sort(), [0, 1, 2]);

  // Player limps; SB completes, BB checks its option → round closed.
  const pend = new Set(r.pending); pend.delete(0);
  const r2 = runBotTurns({
    bots: r.bots, startSeat: 1, pending: pend, tableBet: BB, raiseCount: 0, raiseCap: 4,
    heroCanAct: true, decide: (b, i, { toCall }) => ({ action: toCall > 0 ? 'call' : 'check' }), pot: 5000,
  });
  check('after the player: SB then BB act', r2.events.map(e => [e.seat, e.action]), [[1, 'call'], [2, 'check']]);
  check('…then the round is closed', r2.heroToAct, false);
}
{
  // Player is UTG (dealer seat 3 of 6): nobody acts before the player.
  const bots = [bot(0), bot(1), bot(2), bot(3, 500), bot(4, BB)];
  const r = runBotTurns({
    bots, startSeat: firstToActSeat('preflop', 3, 6), pending: openingPending(100_000, false, bots),
    tableBet: BB, raiseCount: 0, raiseCap: 4, heroCanAct: true, decide: always('call'), pot: 1500,
  });
  check('player UTG: no bot acts first', r.events.length, 0);
  check('…player to act', r.heroToAct, true);
}
{
  // Player is the BB and everyone limps: the player gets the option (check or raise).
  // Dealer = seat 4 → SB 5, BB 0 (player), UTG 1.
  const bots = [bot(0), bot(1), bot(2), bot(3), bot(4, 500)];
  const r = runBotTurns({
    bots, startSeat: firstToActSeat('preflop', 4, 6), pending: openingPending(99_000, false, bots),
    tableBet: BB, raiseCount: 0, raiseCap: 4, heroCanAct: true, decide: always('call'), pot: 1500,
  });
  check('player BB: UTG..SB act first', r.events.map(e => e.seat), [1, 2, 3, 4, 5]);
  check('…and the BB still has its option', r.heroToAct, true);
}
{
  // Player is the SB: the BB bot must act AFTER the player completes.
  // Dealer = seat 5 → SB 0 (player), BB 1.
  const bots = [bot(0, BB), bot(1), bot(2), bot(3), bot(4)];
  const r = runBotTurns({
    bots, startSeat: firstToActSeat('preflop', 5, 6), pending: openingPending(99_500, false, bots),
    tableBet: BB, raiseCount: 0, raiseCap: 4, heroCanAct: true,
    decide: (b, i, { toCall }) => ({ action: toCall > 0 ? 'call' : 'raise', target: 4000 }), pot: 1500,
  });
  check('player SB: UTG..BTN act, BB waits', r.events.map(e => e.seat), [2, 3, 4, 5]);
  const pend = new Set(r.pending); pend.delete(0);
  const r2 = runBotTurns({
    bots: r.bots, startSeat: 1, pending: pend, tableBet: BB, raiseCount: 0, raiseCap: 4, heroCanAct: true,
    decide: (b, i, { toCall }) => ({ action: toCall > 0 ? 'call' : 'raise', target: 4000 }), pot: 6000,
  });
  check('BB uses its option after the player (raises)', r2.events[0], { ...r2.events[0], seat: 1, action: 'raise' });
  check('the raise re-opens the action: limpers act again, then the player', r2.events.map(e => e.seat), [1, 2, 3, 4, 5]);
  check('…player to act again', r2.heroToAct, true);
}
{
  // Postflop: bots after the player act after the player's check.
  // 4-handed, dealer = seat 2 → SB seat 3 first, then player (0), then seat 1, seat 2.
  const bots = [bot(0), bot(1), bot(2)];
  const r = runBotTurns({
    bots, startSeat: firstToActSeat('flop', 2, 4), pending: openingPending(100_000, false, bots),
    tableBet: 0, raiseCount: 0, raiseCap: 4, heroCanAct: true, decide: always('check'), pot: 4000,
  });
  check('flop: SB checks, then the player is up', r.events.map(e => e.seat), [3]);
  check('…player to act', r.heroToAct, true);
}
{
  // Raise cap: a bot that wants to raise past the cap calls instead.
  const bots = [bot(0, 0), bot(1, 0)];
  const r = runBotTurns({
    bots, startSeat: 1, pending: new Set([1, 2]), tableBet: 8000, raiseCount: 4, raiseCap: 4,
    heroCanAct: false, decide: () => ({ action: 'raise', target: 20_000 }), pot: 8000,
  });
  check('raise cap turns raises into calls', r.events.map(e => e.action), ['call', 'call']);
  check('…tableBet unchanged', r.tableBet, 8000);
}
{
  // A bot can't fold for free and can't check facing a bet.
  const bots = [bot(0, 0), bot(1, 0)];
  const r = runBotTurns({
    bots, startSeat: 1, pending: new Set([1]), tableBet: 0, raiseCount: 0, raiseCap: 4,
    heroCanAct: false, decide: always('fold'), pot: 0,
  });
  check('fold with nothing to call becomes a check', r.events[0].action, 'check');
  const r2 = runBotTurns({
    bots, startSeat: 1, pending: new Set([1]), tableBet: 1000, raiseCount: 0, raiseCap: 4,
    heroCanAct: false, decide: always('check'), pot: 1000,
  });
  check('check facing a bet becomes a call', r2.events[0].action, 'call');
}
{
  // All-in seats don't act; with fewer than two seats able to bet, bots don't act.
  const bots = [bot(0, 0, 0), bot(1, 0, 50_000)];
  check('player all-in + one bot with chips → nobody acts', [...openingPending(0, false, bots)], []);
  check('player has chips, all bots all-in → only the player', [...openingPending(10, false, [bot(0, 0, 0)])], [0]);
}

console.log(`\n${passed} passed, ${failed} failed\n`);
if (failed) process.exit(1);
