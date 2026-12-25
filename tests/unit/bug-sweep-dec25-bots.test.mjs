/**
 * bug-sweep-dec25-bots.test.mjs — Bots-table fixes from the Dec 25 review
 * (src/engine/bettingRound.js, src/engine/sidePots.js):
 *   - a seat with chips facing a bigger blind still acts when nobody else can bet
 *     (heads-up, your all-in big blind: the small blind calls or folds)
 *   - a lone bot facing an all-in may only call or fold, never raise into nobody
 *     (openingCallOnly → runBotTurns' callOnly)
 *   - whether anyone could answer a raise (the hero's raise lock)
 *   - heads-up after a bust nobody posts the big blind twice in a row
 *   - a bot's uncalled bet over your all-in goes back to it when the round closes
 *   - a split pot's odd chips go one at a time to the winners left of the button
 *
 * Seat 0 = player, seat s = bots[s - 1], clockwise.
 * Run: node tests/unit/bug-sweep-dec25-bots.test.mjs
 */
import {
  openingPending, openingCallOnly, runBotTurns, firstToActSeat, canAnswerRaise, nextDealerSeat, refundBotUncalled,
} from '../../src/engine/bettingRound.js';
import { buildSidePots, pickWinners, splitPot } from '../../src/engine/sidePots.js';

const G = s => `\x1b[32m${s}\x1b[0m`;
const R = s => `\x1b[31m${s}\x1b[0m`;
let passed = 0, failed = 0;
function check(label, actual, expected) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  if (ok) { passed++; console.log(G('  ✓ ') + label); }
  else    { failed++; console.log(R('  ✗ ') + `${label}\n      expected ${JSON.stringify(expected)}\n      got      ${JSON.stringify(actual)}`); }
}

const bot = (id, streetBet = 0, chips = 100_000, folded = false) => ({ id, name: `B${id}`, chips, streetBet, folded });
const always = (action, target) => () => ({ action, target });

// ── 1. A seat that still owes the blind acts even with nobody else to bet ────
console.log('\nopeningPending with the blind to match');
{
  // Heads-up, the bot is the button / small blind (seat 1, 500 in), you post the
  // big blind all-in with your last 1,000.
  const bots = [bot(0, 500, 99_500)];
  const pend = openingPending(0, false, bots, 1000);
  check('heads-up, your all-in BB: the small blind still owes an action', [...pend], [1]);
  const callOnly = openingCallOnly(pend, bots, false);
  check('…and with nobody to answer a raise it may only call or fold', [...callOnly], [1]);
  let asked = 0;
  const r = runBotTurns({
    bots, startSeat: firstToActSeat('preflop', 1, 2), pending: pend, tableBet: 1000, raiseCount: 0,
    raiseCap: 4, heroCanAct: false, pot: 1500, lastRaise: 1000, callOnly,
    decide: () => { asked++; return { action: 'raise', target: 5000 }; },
  });
  check('the small blind is asked once', asked, 1);
  check('its raise into nobody becomes a call', r.events.map(e => e.action), ['call']);
  check('it matches your 1,000', r.bots[0].streetBet, 1000);
  check('no chips beyond the call went in', r.potAdded, 500);

  const f = runBotTurns({
    bots, startSeat: 1, pending: openingPending(0, false, bots, 1000), tableBet: 1000, raiseCount: 0,
    raiseCap: 4, heroCanAct: false, pot: 1500, lastRaise: 1000, decide: always('fold'),
  });
  check('it may fold instead', f.bots[0].folded, true);
}
{
  // Three-handed: bot A on the button with chips, bot B posts its last 500 as the
  // small blind, you post your last 1,000 as the big blind. A owes 1,000.
  const bots = [bot(0, 0, 100_000), bot(1, 500, 0)];
  const pend = openingPending(0, false, bots, 1000);
  check('3-handed, both blinds all in: the button still owes an action', [...pend], [1]);
  check('…call or fold only', [...openingCallOnly(pend, bots, false)], [1]);
}
{
  // Seats that can be answered keep every option.
  const bots = [bot(0, 500), bot(1, 1000)];
  const pend = openingPending(5000, false, bots, 1000);
  check('a normal deal: nobody is call-only', [...openingCallOnly(pend, bots, true)], []);
  check('the only other stack is yours: the bot may still raise', [...openingCallOnly(new Set([1]), [bot(0, 500), bot(1, 1000, 0)], true)], []);
}
{
  // The old behaviour stays when nothing is owed.
  const bots = [bot(0, 0, 0), bot(1, 0, 50_000)];
  check('postflop, you all in + one bot with chips: nobody acts', [...openingPending(0, false, bots, 0)], []);
  check('heads-up, your BB all-in for less than the SB: the SB owes nothing',
    [...openingPending(0, false, [bot(0, 500, 99_500)], 500)], []);
  check('you have chips, every bot all in: only you', [...openingPending(10, false, [bot(0, 1000, 0)], 1000)], [0]);
  check('two seats with chips: everyone as before', [...openingPending(5000, false, [bot(0, 500), bot(1, 1000)], 1000)], [0, 1, 2]);
}

// ── 2. Nobody to answer: raises become calls (bots) / the raise locks (you) ──
console.log('\ncanAnswerRaise');
{
  const bots = [bot(0, 0, 0), bot(1, 0, 5000, true), bot(2, 0, 20_000)];
  check('another live bot with chips can answer', canAnswerRaise(bots, { exceptBot: 0 }), true);
  check('only folded and all-in seats left: nobody', canAnswerRaise(bots, { exceptBot: 2 }), false);
  check('the player with chips can answer', canAnswerRaise(bots, { exceptBot: 2, hero: true }), true);
  // Your raise lock: an incomplete all-in BB with a live stack behind it doesn't lock you.
  check('your raise, one bot all in and one with chips: not locked', !canAnswerRaise(bots), false);
  check('your raise, every bot all in or folded: locked', !canAnswerRaise([bot(0, 400, 0), bot(1, 0, 5000, true)]), true);
}
{
  // Flop: you are all in for 5,000; bot A (with chips) raises, bot B (with chips)
  // folds. A's raise stands because B could have answered it.
  check('A could be answered by B', [...openingCallOnly(new Set([1, 2]), [bot(0, 0, 50_000), bot(1, 0, 50_000)], false)], []);
  const bots = [bot(0, 0, 50_000), bot(1, 0, 50_000)];
  const plan = { 0: { action: 'raise', target: 20_000 }, 1: { action: 'fold' } };
  const r = runBotTurns({
    bots, startSeat: 1, pending: new Set([1, 2]), tableBet: 5000, raiseCount: 1, raiseCap: 4,
    heroCanAct: false, pot: 10_000, lastRaise: 5000, decide: (b, i) => plan[i],
  });
  check('a raise someone could answer still stands', r.bots[0].streetBet, 20_000);
  // Round closed: A's 15,000 over your all-in comes back to A.
  const back = refundBotUncalled(5000, r.bots);
  check('A gets its uncalled 15,000 back', back.refunded, 15_000);
  check('A\'s bet is down to your 5,000', back.bots[0].streetBet, 5000);
  check('A\'s stack has it back', back.bots[0].chips, 50_000 - 5000);
}

// ── 3. refundBotUncalled ─────────────────────────────────────────────────────
console.log('\nrefundBotUncalled');
{
  const none = refundBotUncalled(5000, [bot(0, 5000, 0), bot(1, 0, 1000, true)]);
  check('matched bets: nothing back', none.refunded, 0);
  const hero = refundBotUncalled(8000, [bot(0, 5000, 0)]);
  check('your own excess is not refunded here', hero.refunded, 0);
  const folded = refundBotUncalled(1000, [{ ...bot(0, 4000, 0), folded: true }]);
  check('a folded bot\'s bet stays in', folded.refunded, 0);
  const second = refundBotUncalled(0, [bot(0, 9000, 1000), bot(1, 6000, 0, true), bot(2, 2000, 0)]);
  check('down to the next-highest bet, a folded one counts', second.refunded, 3000);
  check('the others are untouched', second.bots.slice(1), [bot(1, 6000, 0, true), bot(2, 2000, 0)]);
}

// ── 4. Heads-up after a bust: nobody posts the big blind twice ───────────────
console.log('\nnextDealerSeat heads-up');
const blindsOf = (dealer, n) => (n === 2 ? { sb: dealer, bb: 1 - dealer } : { sb: (dealer + 1) % n, bb: (dealer + 2) % n });
{
  // Dealer was B (seat 2): you posted the SB, A the BB. B busts.
  const prev = ['player', '0', '1'];
  const d = nextDealerSeat(prev, 2, ['player', '0']);
  check('3→2, the button busted: A (last BB) gets the button and the SB', d, 1);
  check('…and you post the big blind', blindsOf(d, 2).bb, 0);
}
{
  // Dealer was A (seat 1): B posted the SB, you the BB. A busts.
  const d = nextDealerSeat(['player', '0', '1'], 1, ['player', '1']);
  check('3→2, you were the BB: you get the button, B posts the BB', [d, blindsOf(d, 2).bb], [0, 1]);
}
{
  // Dealer was you (seat 0): A posted the SB, B the BB. B (the BB) busts.
  const d = nextDealerSeat(['player', '0', '1'], 0, ['player', '0']);
  check('3→2, the BB busted: the next seat after it posts the BB (you)', blindsOf(d, 2).bb, 0);
}
{
  check('heads-up to heads-up: the button swaps', nextDealerSeat(['player', '0'], 0, ['player', '0']), 1);
  check('heads-up to heads-up, back again', nextDealerSeat(['player', '0'], 1, ['player', '0']), 0);
}
{
  // Every way a 3-handed table can lose one seat, from every button: whoever
  // posted the BB in the last 3-handed hand doesn't post it in the first
  // heads-up hand, and the heads-up hands after it alternate.
  let ok = true;
  const ids = ['player', '0', '1'];
  for (let dealer = 0; dealer < 3; dealer++) {
    for (let gone = 0; gone < 3; gone++) {
      const lastBB = ids[blindsOf(dealer, 3).bb];
      const now = ids.filter((_, i) => i !== gone);
      let d = nextDealerSeat(ids, dealer, now);
      let prevBB = lastBB;
      for (let hand = 0; hand < 4; hand++) {
        const bb = now[blindsOf(d, 2).bb];
        if (bb === prevBB) ok = false;
        prevBB = bb;
        d = nextDealerSeat(now, d, now);
      }
    }
  }
  check('no 3→2 bust ever has the same player post the BB twice in a row', ok, true);
}
{
  // Tables that stay bigger than heads-up keep the plain button move.
  check('4→3 still moves the button', nextDealerSeat(['player', '0', '1', '2'], 1, ['player', '1', '2']), 1);
}

// ── 5. Odd chips in a split pot ──────────────────────────────────────────────
console.log('\nsplitPot');
{
  check('even split', splitPot(1000, ['a', 'b']), [500, 500]);
  check('no seat order: the odd chip to the first listed', splitPot(1001, ['a', 'b']), [501, 500]);
  const seat = { a: 0, b: 1, c: 2 };
  // Button on seat 0: seat 1 is first left of it, then seat 2, then the button.
  const fromButton = (dealer, n) => (w) => (seat[w] - dealer - 1 + n * 2) % n;
  check('button seat 0: the odd chip to seat 1, not the player', splitPot(1001, ['a', 'b'], fromButton(0, 3)), [500, 501]);
  check('button seat 1: an even three-way split has no odd chip', splitPot(1002, ['a', 'b', 'c'], fromButton(1, 3)), [334, 334, 334]);
  check('two odd chips: one each, in turn from the button\'s left', splitPot(1004, ['a', 'b', 'c'], fromButton(1, 3)), [335, 334, 335]);
  check('nobody to pay', splitPot(500, []), []);
  check('one winner takes it all', splitPot(777, ['a'], fromButton(0, 3)), [777]);

  // Through buildSidePots as doEndHand does it: heads-up, you on the button;
  // the big blind (left of the button) gets the odd chip of a 1,001 pot.
  const parts = [
    { id: 'player', investment: 500, folded: false, score: 5 },
    { id: 0,        investment: 500, folded: false, score: 5 },
    { id: 1,        investment: 1,   folded: true,  score: 0 },
  ];
  const winnings = { player: 0, 0: 0, 1: 0 };
  const order = (w) => (parts.indexOf(w) - 0 - 1 + parts.length * 2) % parts.length;
  for (const sp of buildSidePots(parts)) {
    const winners = pickWinners(sp.eligible, (a, b) => (a.score > b.score ? 'win' : a.score === b.score ? 'split' : 'lose'));
    splitPot(sp.amount, winners, order).forEach((n, i) => { winnings[winners[i].id] += n; });
  }
  check('side pots + odd chip: the bot left of your button gets it', winnings, { 0: 501, 1: 0, player: 500 });
}

console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
