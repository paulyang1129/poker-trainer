// Unit: Trainer grading, situations, chip shop and saved-data fixes (bug hunt Dec 22).
// Run: node tests/unit/trainer-fixes.test.mjs
import { evaluateDecision } from '../../src/engine/decisionAnalyzer.js';
import {
  SITUATIONS, pickSituation, dealSituation, buildState, spotsOf, knownGroup, knownStack,
} from '../../src/engine/situations.js';
import { CHIP_PACKAGES, nextClaimAt, canClaim, claimPackage, settleClaims } from '../../src/engine/chipShop.js';

let pass = 0, fail = 0;
const ok = (cond, name) => { if (cond) { pass++; console.log(`  ok   ${name}`); } else { fail++; console.log(`  FAIL ${name}`); } };
const c = s => ({ rank: s[0], suit: s[1] });
const grade = (street, action, hole, board, ctx, pos = 'BB') =>
  evaluateDecision(street, action, hole.map(c), board.map(c), pos, ctx);
const facing = { pot: 20000, toCall: 15000, tableBet: 15000, stack: 80000 };
const free = { pot: 20000, toCall: 0, tableBet: 0, stack: 80000 };

// ── 1. A hand the board makes on its own isn't the player's hand ─────────────
{
  // K♣Q♣ on A-7-2-7 facing a bet: the pair of sevens is the board's; folding is fine.
  const g = grade('turn', 'fold', ['Kc', 'Qc'], ['Ah', '7s', '2d', '7d'], { pot: 12000, toCall: 4000, tableBet: 4000, stack: 90000 }, 'BTN');
  ok(g.isCorrect && g.rating.tier === 'optimal', 'KQ on A-7-2-7: folding to a bet is right (not "one pair, Mistake")');
  // Bug sweep 2 (B6): K-Q play as kickers on a four-card board, so this isn't strictly
  // "playing the board" any more — it's graded as no pair of your own (kickersOnly).
  ok(g.handInfo.kickersOnly === true && !g.handInfo.playsBoard && !/makes one pair \(/i.test(g.feedback) && /on the board for everyone/.test(g.feedback), 'KQ on A-7-2-7: feedback says the pair is the board\'s');

  // 6-2 on K-K-9 facing a bet: playing the board's pair.
  const k = grade('flop', 'fold', ['6c', '2d'], ['Kh', 'Ks', '9h'], { pot: 8000, toCall: 2000, tableBet: 2000, stack: 80000 }, 'BTN');
  ok(k.isCorrect && k.correctActions.includes('fold') && !k.correctActions.includes('raise'), '6-2 on K-K-9: fold is right');

  // 3-2 on 5-6-7-8-9: the straight is the board's.
  const s = grade('river', 'fold', ['3c', '2d'], ['5h', '6s', '7d', '8c', '9h'], facing);
  ok(s.isCorrect && s.handInfo.playsBoard, '3-2 on 5-6-7-8-9: not graded as "Straight"; folding is right');
  ok(!/Straight \(\d+%\) is too strong/.test(s.shortFeedback), '3-2 on 5-6-7-8-9: no "too strong to fold" text');
  // ...but a ten on the same board makes a better straight of its own.
  const t = grade('river', 'fold', ['Th', '2d'], ['5h', '6s', '7d', '8c', '9h'], facing);
  ok(!t.isCorrect && !t.handInfo.playsBoard, 'T-2 on 5-6-7-8-9: its own straight, folding is a mistake');

  // 3-2 on a five-heart board: the flush is the board's.
  const f = grade('river', 'check', ['3c', '2d'], ['Ah', 'Kh', 'Qh', 'Jh', '9h'], free);
  ok(f.isCorrect && f.correctActions.join() === 'check' && f.handInfo.playsBoard, '3-2 on five hearts: check, not "Flush — solid play"');
  ok(!/^Flush/.test(f.shortFeedback), '3-2 on five hearts: short feedback isn\'t about a flush');
  const fr = grade('river', 'raise', ['3c', '2d'], ['Ah', 'Kh', 'Qh', 'Jh', '9h'], { ...free, raiseTo: 10000 });
  ok(!fr.isCorrect, '3-2 on five hearts: betting is a bluff, not value');
  // A heart in hand that beats the board's flush is the player's own flush.
  const fh = grade('river', 'check', ['Th', '2d'], ['Ah', 'Kh', 'Qh', 'Jh', '9h'], free);
  ok(!fh.handInfo.playsBoard, 'T♥ on five hearts: a better flush (here a royal) is the player\'s own');

  // Pocket pair counterfeited by a double-paired board plays the board; a pair that uses a hole card doesn't.
  // Bug sweep 2 (B6): the 5 still plays as a kicker on a four-card board, so this is
  // graded as no pair of your own (kickersOnly) rather than strictly playing the board.
  const cf = grade('turn', 'fold', ['5c', '5d'], ['Kh', 'Ks', '9d', '9c'], { pot: 8000, toCall: 2000, tableBet: 2000, stack: 80000 });
  ok(cf.handInfo.kickersOnly && cf.isCorrect, '55 on K-K-9-9: counterfeited, graded as no pair of your own; folding is fine');
  ok(!grade('flop', 'call', ['Kc', 'Qd'], ['Kh', '7s', '2d'], { pot: 7000, toCall: 1000, tableBet: 1000, stack: 95000 }).handInfo.playsBoard, 'KQ on K-7-2: top pair is the player\'s own');
  // Flush draw on a paired board still counts as a draw.
  const d = grade('flop', 'call', ['6h', '2h'], ['Kh', 'Ks', '9h'], { pot: 8000, toCall: 2000, tableBet: 2000, stack: 80000 });
  ok(d.isCorrect && d.draws.includes('flush draw'), '6♥2♥ on K♥-K♠-9♥: calling with the flush draw is right');
}

// ── 2. A play listed as correct scores 0 ─────────────────────────────────────
{
  // Bug sweep 2 (B2): a flush with no bet to face is a bet, so check is no longer
  // listed for it (the advice says "Don't check a flush"). A spot that does list
  // both: the board-trips kicker battle with a strong kicker.
  const board = ['Kh', '8h', '7h', '3c', '4d'];
  const fl = grade('river', 'check', ['Ah', '2h'], board, free);
  ok(fl.correctActions.join() === 'raise' && !fl.isCorrect, 'flush, no bet: only the bet is listed');
  const chk = grade('river', 'check', ['Ac', 'Qd'], ['7h', '7s', '7c', 'Kd', '2h'], free);
  ok(chk.correctActions.includes('check') && chk.correctActions[0] === 'raise', 'board trips with a strong kicker, no bet: raise and check both listed');
  ok(chk.isCorrect && chk.evDelta === 0 && chk.rating.tier === 'optimal', 'a listed check is not "Slightly Off"');
  const call = grade('river', 'call', ['Ah', '2h'], board, facing);
  ok(call.correctActions.includes('call') && call.isCorrect && call.evDelta === 0 && call.rating.tier === 'optimal', 'a listed river call is not "Slightly Off"');
  // Preflop too: a listed play is never marked off.
  const pre = grade('preflop', 'call', ['7c', '7d'], [], { pot: 1500, toCall: 500 }, 'BTN');
  ok(pre.isCorrect && pre.evDelta === 0, 'preflop listed call scores 0');
}

// ── 3. One pair facing a bet with good odds: call, and raising agrees it's too much ─
{
  const g = grade('flop', 'raise', ['Kc', 'Qd'], ['Kh', '7s', '2d'], { pot: 7000, toCall: 1000, tableBet: 1000, raiseTo: 3000, stack: 95000 }, 'BTN');
  ok(g.correctActions.join() === 'call', 'top pair facing a small bet: call is the play');
  ok(!g.isCorrect && g.rating.tier !== 'optimal' && /over-aggressive/.test(g.feedback), 'raising one pair: grade and text agree it\'s over-aggressive');
  const call = grade('flop', 'call', ['Kc', 'Qd'], ['Kh', '7s', '2d'], { pot: 7000, toCall: 1000, tableBet: 1000, stack: 95000 }, 'BTN');
  ok(call.isCorrect && call.evDelta === 0, 'calling it is right');
}

// ── 4. 15 BB big blind defend: 1 to win 3, 25% ───────────────────────────────
{
  const tpl = SITUATIONS.find(s => s.id === 'pf-bb-defend');
  const spot = spotsOf(tpl).find(s => s.stackBB === 15);
  const st = buildState(spot);
  const toCall = st.oppStreetBet - st.playerStreetBet;
  ok(toCall === 1000 && st.pot === 3000, '15 BB defend: 1 BB to call into a 3 BB pot');
  ok(Math.round(100 * toCall / (st.pot + toCall)) === 25, '15 BB defend: the price is 25%');
  const v = tpl.variants.find(x => tpl.depths[x.depth].stackBB === 15 && x.hero === 'T4s');
  ok(/1 to win 3/.test(v.why) && /25%/.test(v.why) && !/20%/.test(v.why), '15 BB defend text says 1 to win 3, 25%');
}

// ── 11. A claim saved while the clock ran ahead counts as made now ───────────
{
  const [small] = CHIP_PACKAGES;
  const HOUR = 3_600_000;
  const now = 1_800_000_000_000;
  const ahead = { [small.id]: now + 5 * HOUR }; // claimed with the clock 5 hours fast
  ok(nextClaimAt(small, ahead, now) === now + HOUR, 'future claim: shows one wait from now, not the clock error plus the wait');
  const settled = settleClaims(ahead, now);
  ok(settled[small.id] === now && settled !== ahead, 'settleClaims: a future claim counts as made now');
  ok(!canClaim(small, settled, now) && canClaim(small, settled, now + HOUR), 'future claim: ready after one wait');
  ok(claimPackage(0, small, settled, now + HOUR)?.bank === small.chips, 'future claim: can claim after one wait');
  const past = { [small.id]: now - 10 };
  ok(settleClaims(past, now) === past && nextClaimAt(small, past, now) === now - 10 + HOUR, 'a past claim is unchanged');
  ok(Object.keys(settleClaims(null, now)).length === 0, 'settleClaims: no claims → {}');
}

// ── 13. An unknown saved group or stack filter falls back to the default ─────
{
  ok(knownGroup('foo') === 'mix' && knownGroup('river') === 'river', 'unknown group → mix');
  ok(knownStack('huge') === 'any' && knownStack('short') === 'short', 'unknown stack filter → any');
  const p = pickSituation('old-group', [], () => 0, 'old-stack');
  ok(!!p && !!dealSituation(p, { rng: () => 0.3, stack: 'old-stack' }), 'pickSituation with an unknown group still deals a spot');
}

// ── 10. Damaged saved stats don't break loading or recording ─────────────────
{
  const store = {};
  globalThis.localStorage = {
    getItem: k => (k in store ? store[k] : null),
    setItem: (k, v) => { store[k] = String(v); },
    removeItem: k => { delete store[k]; },
  };
  const S = await import('../../src/platform/storage.js');
  const KEY = 'poker-trainer-v1-stats';

  store[KEY] = JSON.stringify({ totalHands: 3, recentHands: null });
  let st = S.loadStats();
  ok(Array.isArray(st.recentHands) && st.recentHands.length === 0 && st.totalHands === 3, 'recentHands: null → []');
  let rec;
  try { rec = S.recordHand([{ street: 'flop', isCorrect: true }]); } catch (e) { rec = null; }
  ok(rec && rec.totalHands === 4 && rec.recentHands.length === 1 && rec.byStreet.flop.correct === 1, 'recordHand works after recentHands: null');

  store[KEY] = JSON.stringify({ totalHands: 3, byStreet: { flop: null, turn: 'x' } });
  st = S.loadStats();
  ok(['preflop', 'flop', 'turn', 'river'].every(s => st.byStreet[s] && st.byStreet[s].total === 0 && st.byStreet[s].correct === 0), 'byStreet entries null/wrong type → defaults');
  let threw = false;
  try { Object.entries(st.byStreet).map(([, { correct, total }]) => correct + total); } catch { threw = true; }
  ok(!threw, 'stats panel can read byStreet');

  store[KEY] = JSON.stringify({ totalHands: 'lots', correctDecisions: null, byStreet: [], recentHands: [null, { total: 2, correct: 1, ts: 1 }, 'x'] });
  st = S.loadStats();
  ok(st.totalHands === 0 && st.correctDecisions === 0 && st.recentHands.length === 1, 'wrong-typed counts → 0; bad recent entries dropped');

  for (const raw of ['null', '[]', '"text"', '{not json']) {
    store[KEY] = raw;
    st = S.loadStats();
    ok(st.totalHands === 0 && Array.isArray(st.recentHands) && st.byStreet.river.total === 0, `stats saved as ${raw} → defaults`);
  }
  // A good save loads as it was.
  store[KEY] = JSON.stringify({ totalHands: 2, correctDecisions: 3, totalDecisions: 4,
    byStreet: { preflop: { correct: 1, total: 2 }, flop: { correct: 2, total: 2 }, turn: { correct: 0, total: 0 }, river: { correct: 0, total: 0 } },
    recentHands: [{ ts: 5, total: 2, correct: 1 }] });
  st = S.loadStats();
  ok(st.totalHands === 2 && st.byStreet.flop.correct === 2 && st.recentHands[0].ts === 5, 'a good save loads unchanged');

  store['poker-trainer-chip-shop'] = JSON.stringify({ claims: 'oops' });
  ok(typeof S.loadShopClaims() === 'object' && Object.keys(S.loadShopClaims()).length === 0, 'shop claims of the wrong type → {}');
  store['poker-trainer-situations'] = JSON.stringify({ a: null, b: { played: 2, correct: 1 } });
  const drills = S.loadDrillStats();
  ok(!('a' in drills) && drills.b.played === 2, 'drill stats: damaged entries dropped');
  ok(S.recordDrill('a', true).a.played === 1, 'recordDrill works after a damaged entry');
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
