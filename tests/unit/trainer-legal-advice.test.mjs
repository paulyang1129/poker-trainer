// Unit: the Trainer's advice only ever recommends moves the table allows.
//
// Paul's report (Dec 30): a 12 BB "First in from the button" spot. He raised, the
// big blind went all in, and the review of his call said "Flat-calling a raise
// with A10s lets them see a cheap flop. Re-raise." with a re-raise size, graded
// a Mistake. Their bet had already put him all in: calling was the only way to
// play on and no flop would be cheap. The later decisions of a hand are graded by
// evaluateDecision, which didn't know what the table allowed. Now it's told
// (ctx.canRaise, ctx.callEndsBetting) and fits its advice to that.
//
// Checks: the reported hand; every key decision of every situation (hand-written
// and generated, heads-up and six-handed) recommends only legal moves; every
// later decision of played-out multiway spots does too, with no raise size, no
// re-raise or cheap-flop words when a raise isn't allowed, and no talk of later
// streets when the call is your last decision; a grid of all-in calls on every
// street; and nothing changes when raising is allowed.
// Run: node tests/unit/trainer-legal-advice.test.mjs
import { SITUATIONS, SITUATION_BY_ID, gradeSituationDecision } from '../../src/engine/situations.js';
import {
  dealSpot, dealMultiway, heroLegal, heroGradeCtx, gradeMultiwayDecision, decisionPoint,
} from '../../src/engine/multiwaySpots.js';
import { applyAction, legalActions, dealRunout } from '../../src/engine/friendTable.js';
import { friendBotAction } from '../../src/engine/botBrain/friendBots.js';
import { createBrain, createReads } from '../../src/engine/botBrain/index.js';
import { evaluateDecision, allInRangeWidth } from '../../src/engine/decisionAnalyzer.js';
import { seededRng } from '../../src/engine/botBrain/rng.js';
import { BIG_BLIND } from '../../src/engine/gtoLogic.js';

let pass = 0, fail = 0;
const failures = [];
const ok = (cond, name) => { if (cond) pass++; else { fail++; if (failures.length < 40) failures.push(name); } };
const c = (rank, suit) => ({ rank, suit });

// Words that mustn't appear when a raise isn't allowed, and, when the call is
// your last decision, words about streets or bets still to come.
// ("a large raise" or "their raise" describe the bet you face, not advice.)
const RAISE_WORDS = /re-?rais|raise to|\b[Rr]aising\b|(?<!(?:large|their|a|short|the) )\b[Rr]aise\b(?! (?:is|are) capped)/;
const LATER_WORDS = /cheap flop|free (?:card|flop)|implied odds|keep the pot small|over-?commit|fold cheaply|next street|see more cards|when you (?:hit|complete)/i;

function checkAdvice(r, { canRaise, callEndsBetting, toCall }, where) {
  const legal = new Set(toCall > 0 ? ['fold', 'call', ...(canRaise ? ['raise'] : [])] : ['check', 'call', ...(canRaise ? ['raise'] : [])]);
  ok(r.correctActions.length > 0 && r.correctActions.every(a => legal.has(a)), `${where}: best play is legal (${r.correctActions})`);
  if (!canRaise) {
    ok(r.sizing == null, `${where}: no raise size when raising isn't allowed`);
    ok(!RAISE_WORDS.test(r.shortFeedback) && !RAISE_WORDS.test(r.feedback), `${where}: no re-raise words: ${r.shortFeedback} | ${r.feedback}`);
  }
  if (callEndsBetting) ok(!LATER_WORDS.test(r.shortFeedback) && !LATER_WORDS.test(r.feedback), `${where}: no later-street words: ${r.feedback}`);
  ok(Number.isFinite(r.evDelta) && r.evDelta <= 0 && (r.isCorrect ? r.evDelta === 0 : true), `${where}: EV delta`);
}

// ── 1. The reported hand ─────────────────────────────────────────────────────
// Six-handed, 12 BB each, $1,000 big blind. Button raises to $2,000, the big
// blind goes all in for $12,000. Calling costs $10,000 (the rest of the stack)
// to win $14,500 (both blinds and the raise).
{
  const ctx = { pot: 14_500, toCall: 10_000, tableBet: 12_000, stack: 12_000, bigBlind: 1_000, canRaise: false, callEndsBetting: true, opponents: 1 };
  const call = evaluateDecision('preflop', 'call', [c('A', 'h'), c('T', 'h')], [], 'BTN', ctx);
  ok(call.isCorrect && call.correctActions.join() === 'call', `reported hand: calling is right (${call.correctActions})`);
  ok(call.evDelta === 0 && call.rating.tier === 'optimal', 'reported hand: no EV lost, rated optimal');
  ok(call.sizing == null, 'reported hand: no re-raise size');
  ok(!/re-?raise|cheap flop|favorite/i.test(call.shortFeedback + call.feedback), `reported hand: no re-raise, cheap flop or "60–70% favorite": ${call.feedback}`);
  ok(/41%/.test(call.shortFeedback) && /\$10,000 to win \$14,500/.test(call.shortFeedback), `reported hand: the price is named (${call.shortFeedback})`);
  ok(/all in/.test(call.feedback), 'reported hand: says the call puts you all in');
  const fold = evaluateDecision('preflop', 'fold', [c('A', 'h'), c('T', 'h')], [], 'BTN', ctx);
  ok(!fold.isCorrect && fold.evDelta < 0 && /Call\.$/.test(fold.shortFeedback), `reported hand: folding is the mistake (${fold.shortFeedback})`);
  ok(!/raise/i.test(fold.feedback), 'reported hand: the fold advice says call, not raise');
  // Before the fix the same call (no table info) still says re-raise: the grading
  // itself is unchanged for callers that don't pass canRaise.
  const old = evaluateDecision('preflop', 'call', [c('A', 'h'), c('T', 'h')], [], 'BTN', { ...ctx, canRaise: undefined, callEndsBetting: undefined });
  ok(old.correctActions.includes('raise'), 'without table info the old grade is kept');
}

// The same hand on a real table: the generated button open at 12 BB, a raise,
// the big blind shoves, and the call is graded from the table itself.
{
  const tpl = SITUATION_BY_ID['g-open-btn'];
  let found = false;
  for (let vi = 0; vi < tpl.variants.length && !found; vi++) {
    const v = tpl.variants[vi];
    if (tpl.depths[v.depth]?.effBB !== 12) continue;
    const d = dealMultiway(tpl, { rng: seededRng(3 + vi), variantIndex: vi });
    let t = d.table;
    const hero = d.heroSeat;
    t = applyAction(t, hero, { type: 'raise', amount: 2 * BIG_BLIND });
    // Everyone folds to the big blind, who goes all in.
    for (let g = 0; g < 10 && t.hand.toAct !== hero && !t.hand.result; g++) {
      const s = t.hand.toAct;
      const l = legalActions(t, s);
      const pos = d.seats[s].pos;
      t = applyAction(t, s, pos === 'BB' ? { type: 'raise', amount: l.maxTarget } : { type: 'fold' });
    }
    if (t.hand.toAct !== hero) continue;
    found = true;
    const l = heroLegal(t, hero);
    const gctx = heroGradeCtx(t, hero);
    ok(!l.canRaise && !gctx.canRaise, 'table: no raise is allowed over an all-in that covers you');
    ok(gctx.callEndsBetting && gctx.opponents === 1, 'table: the call ends the betting, one opponent');
    const p = t.hand.players[hero];
    const point = decisionPoint(t, hero, d.seats);
    const r = evaluateDecision('preflop', 'call', p.hole, [], 'BTN', {
      pot: point.winPot, toCall: l.toCall, tableBet: t.hand.tableBet, stack: t.seats[hero].chips + p.streetBet, bigBlind: BIG_BLIND, ...gctx,
    });
    checkAdvice(r, { ...gctx, toCall: l.toCall }, 'table: 12 BB button call of the big blind shove');
  }
  ok(found, 'table: reached the call of the big blind shove');
}

// ── 2. Every key decision only recommends legal moves ────────────────────────
{
  let dealt = 0;
  for (const sit of SITUATIONS) {
    sit.variants.forEach((v, vi) => {
      // Hand-written multiway spots deal stacks from a range: deal them a few times.
      const times = sit.multiway && !sit.generated ? 6 : 1;
      for (let k = 0; k < times; k++) {
        const d = dealSpot(sit, { rng: seededRng(11 + vi * 7 + k), variantIndex: vi });
        if (!d) { ok(false, `${sit.id}#${vi}: dealt`); return; }
        dealt++;
        let legal;
        if (d.table) legal = heroLegal(d.table, d.heroSeat);
        else {
          const toCall = Math.max(0, d.oppStreetBet - d.playerStreetBet);
          legal = { toCall, canRaise: d.oppChips > 0 && d.playerChips > toCall };
        }
        const where = `${sit.id}#${vi}`;
        const acts = [...new Set([...(v.best ?? []), ...(v.ok ?? [])].map(a => (a === 'bet' ? 'raise' : a)))];
        ok(!acts.includes('raise') || legal.canRaise, `${where}: no raise answer when raising isn't allowed`);
        ok(!acts.includes('check') || legal.toCall === 0, `${where}: no check answer facing a bet`);
        ok(!acts.includes('fold') || legal.toCall > 0, `${where}: no fold answer when checking is free`);
        const g = d.table ? gradeMultiwayDecision({ ...d, ...decisionPoint(d.table, d.heroSeat, d.seats) }, acts[0])
          : gradeSituationDecision(d, acts[0]);
        ok(!g.sizing || legal.canRaise, `${where}: no raise size when raising isn't allowed`);
      }
    });
  }
  ok(dealt > 7000, `dealt every variant (${dealt})`);
}

// ── 3. Later decisions of played-out multiway spots ─────────────────────────
// The player picks a random legal move every time (shoves included, so plenty of
// calls end the betting), the bots play their own way, and every move the player
// could make at every later decision is graded the way MultiwaySpot grades it.
{
  const rng = seededRng(2026);
  const reads = createReads();
  const MW = SITUATIONS.filter(s => s.multiway);
  let graded = 0, blocked = 0, ending = 0;
  const pick = l => {
    const opts = [l.canCheck ? { type: 'check' } : { type: 'call' }];
    if (!l.canCheck) opts.push({ type: 'fold' });
    if (l.canRaise) opts.push({ type: 'raise', amount: l.minTarget }, { type: 'raise', amount: l.maxTarget });
    return opts[Math.floor(rng() * opts.length)];
  };
  for (const tpl of MW) for (let k = 0; k < (tpl.generated ? 4 : 40); k++) {
    const d = dealSpot(tpl, { rng });
    if (!d?.table) continue;
    let t = d.table;
    const hero = d.heroSeat;
    const brains = {};
    t.seats.forEach(s => { brains[s.playerId] = createBrain(undefined, rng); });
    let first = true;
    for (let guard = 0; guard < 200 && !t.hand.result; guard++) {
      if (t.hand.runout) { t = dealRunout(t); continue; }
      const seat = t.hand.toAct;
      if (seat === hero) {
        const l = heroLegal(t, hero);
        if (!first) {
          const gctx = heroGradeCtx(t, hero);
          const p = t.hand.players[hero];
          const point = decisionPoint(t, hero, d.seats);
          const board = t.hand.board.slice(0, t.hand.shown);
          const moves = l.toCall > 0 ? ['fold', 'call', ...(l.canRaise ? ['raise'] : [])] : ['check', ...(l.canRaise ? ['raise'] : [])];
          for (const a of moves) {
            const raiseTo = a === 'raise' ? l.minTarget : 0;
            const r = evaluateDecision(t.hand.street, a, p.hole, board, 'BTN', {
              pot: point.winPot, toCall: l.toCall, tableBet: t.hand.tableBet, raiseTo,
              stack: t.seats[hero].chips + p.streetBet, bigBlind: BIG_BLIND, ...gctx,
            });
            checkAdvice(r, { ...gctx, toCall: l.toCall }, `${tpl.id} ${t.hand.street} ${a}`);
            graded++;
          }
          if (!gctx.canRaise) blocked++;
          if (gctx.callEndsBetting) ending++;
        }
        first = false;
        t = applyAction(t, hero, pick(l));
        continue;
      }
      t = applyAction(t, seat, friendBotAction(t, seat, brains[t.seats[seat].playerId], reads, rng));
    }
  }
  ok(graded > 500, `graded many later decisions (${graded})`);
  ok(blocked > 30 && ending > 30, `many of them couldn't raise (${blocked}) or ended the betting (${ending})`);
}

// ── 4. All-in calls on every street, every kind of hand ─────────────────────
{
  const rng = seededRng(99);
  const RANKS = '23456789TJQKA', SUITS = 'shdc';
  const deck = () => { const d = []; for (const r of RANKS) for (const s of SUITS) d.push(c(r, s)); return d; };
  const draw = (d, n) => Array.from({ length: n }, () => d.splice(Math.floor(rng() * d.length), 1)[0]);
  const SHOWN = { preflop: 0, flop: 3, turn: 4, river: 5 };
  let n = 0;
  for (const street of ['preflop', 'flop', 'turn', 'river']) for (let i = 0; i < 400; i++) {
    const d = deck();
    const hole = draw(d, 2), board = draw(d, SHOWN[street]);
    const bb = BIG_BLIND;
    const stackBB = [3, 8, 12, 20, 40, 100][i % 6];
    const tableBet = stackBB * bb, streetBet = street === 'preflop' ? 2 * bb : 0;
    const toCall = tableBet - streetBet;
    const pot = tableBet + streetBet + (street === 'preflop' ? 0.5 * bb : 6 * bb);
    // i odd: the call puts you all in; i even: they're all in and you cover them.
    const stack = i % 2 ? tableBet : tableBet * 2;
    const ctx = { pot, toCall, tableBet, stack, bigBlind: bb, canRaise: false, callEndsBetting: true, opponents: 1 };
    for (const a of ['call', 'fold']) {
      checkAdvice(evaluateDecision(street, a, hole, board, i % 3 ? 'BTN' : 'BB', ctx), { ...ctx }, `${street} all-in ${a} ${hole.map(x => x.rank + x.suit).join('')}`);
      n++;
    }
    // A raise that isn't allowed while the hand goes on (a short all-in that
    // didn't reopen the betting): still no raise advice.
    const open = { pot, toCall: bb * 2, tableBet: bb * 6, stack: bb * 200, bigBlind: bb, canRaise: false, opponents: 2 };
    checkAdvice(evaluateDecision(street, 'call', hole, board, 'BTN', open), { ...open, callEndsBetting: false }, `${street} not reopened call`);
  }
  ok(n === 3200, `graded ${n} all-in decisions`);
  // Premium hands always call an all-in; the weakest fold to a deep one.
  const aa = evaluateDecision('preflop', 'call', [c('A', 's'), c('A', 'd')], [], 'BB', { pot: 101_500, toCall: 99_000, tableBet: 100_000, stack: 100_000, canRaise: false });
  ok(aa.isCorrect && aa.correctActions.join() === 'call', 'aces call a 100 BB shove');
  const trash = evaluateDecision('preflop', 'call', [c('7', 's'), c('2', 'd')], [], 'BB', { pot: 101_500, toCall: 99_000, tableBet: 100_000, stack: 100_000, canRaise: false });
  ok(!trash.isCorrect && trash.correctActions.join() === 'fold', 'seven-deuce folds to a 100 BB shove');
  ok(allInRangeWidth(5) > allInRangeWidth(20) && allInRangeWidth(20) > allInRangeWidth(100), 'shorter shoves are wider');
  // Seeded: the same spot gets the same answer.
  const a1 = evaluateDecision('preflop', 'call', [c('K', 's'), c('J', 'd')], [], 'BB', { pot: 21_500, toCall: 19_000, tableBet: 20_000, stack: 20_000, canRaise: false });
  const a2 = evaluateDecision('preflop', 'call', [c('K', 's'), c('J', 'd')], [], 'BB', { pot: 21_500, toCall: 19_000, tableBet: 20_000, stack: 20_000, canRaise: false });
  ok(a1.shortFeedback === a2.shortFeedback, 'all-in equity is seeded');
}

// ── 5. Nothing changes when raising is allowed ──────────────────────────────
{
  const rng = seededRng(5);
  const RANKS = '23456789TJQKA', SUITS = 'shdc';
  let same = 0;
  for (let i = 0; i < 300; i++) {
    const d = []; for (const r of RANKS) for (const s of SUITS) d.push(c(r, s));
    const take = n => Array.from({ length: n }, () => d.splice(Math.floor(rng() * d.length), 1)[0]);
    const hole = take(2), board = take([0, 3, 4, 5][i % 4]);
    const street = ['preflop', 'flop', 'turn', 'river'][i % 4];
    const ctx = { pot: 6_000, toCall: 2_000, tableBet: 2_000, stack: 100_000 };
    const a = evaluateDecision(street, 'call', hole, board, 'BTN', ctx);
    const b = evaluateDecision(street, 'call', hole, board, 'BTN', { ...ctx, canRaise: true, callEndsBetting: false });
    if (JSON.stringify(a) === JSON.stringify(b)) same++;
  }
  ok(same === 300, `raising allowed: advice unchanged (${same}/300)`);
}

console.log(`trainer-legal-advice: ${pass} passed, ${fail} failed`);
if (fail) { console.log(failures.join('\n')); process.exit(1); }
