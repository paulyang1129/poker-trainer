// Unit: Trainer practice situations deal valid spots and grade the key decision.
// Run: node tests/unit/situations.test.mjs
import {
  SITUATIONS, SITUATION_GROUPS, situationsInGroup, pickSituation,
  dealSituation, buildState, gradeSituationDecision, heroScore,
  spotsOf, spotOf, STACK_FILTERS, depthInfo,
} from '../../src/engine/situations.js';
import { seededRng } from '../../src/engine/botBrain/rng.js';
import { BIG_BLIND, SMALL_BLIND } from '../../src/engine/gtoLogic.js';
import { createTrainerOpponent } from '../../src/engine/botBrain/tableBots.js';

let pass = 0, fail = 0;
const failures = [];
const ok = (cond, name) => { if (cond) pass++; else { fail++; if (failures.length < 30) failures.push(name); } };

const key = c => c.rank + c.suit;
// Multiway spots play on a full table: tests/unit/multiway-spots.test.mjs covers them.
// The hand-written heads-up spots (generated ones: tests/unit/generated-situations.test.mjs).
const HU = SITUATIONS.filter(s => !s.multiway && !s.generated);
const ACTIONS = ['fold', 'check', 'call', 'raise'];

// Every group except Mix has at least two situations; ids are unique.
for (const g of SITUATION_GROUPS.filter(g => g.id !== 'mix')) ok(situationsInGroup(g.id).length >= 2, `${g.id} has at least two spots`);
ok(new Set(SITUATIONS.map(s => s.id)).size === SITUATIONS.length, 'situation ids are unique');
ok(situationsInGroup('mix').length === SITUATIONS.length, 'mix holds every spot');

for (const tpl of HU) for (const sit of spotsOf(tpl)) {
  const st = buildState(sit);
  const stack = sit.stackBB * BIG_BLIND;
  const oppStack = (sit.oppStackBB ?? sit.stackBB) * BIG_BLIND;
  const where = `${sit.id}@${sit.stackBB}`;
  ok(st.playerChips + st.oppChips + st.pot === stack + oppStack, `${where}: chips add up`);
  // The opponent may be all in (facing a shove); the player always has a decision.
  ok(st.playerChips > 0 && st.oppChips >= 0, `${where}: both players have chips behind`);
  ok(/\b\d+ big blinds\b/.test(sit.story) && sit.story.includes(`${sit.stackBB} big blinds`), `${where}: story says the stack depth`);
  ok(st.oppStreetBet >= st.playerStreetBet, `${sit.id}: nothing left for the opponent to call`);
  if (sit.street === 'preflop' && sit.script.length === 0) {
    ok(st.playerStreetBet === SMALL_BLIND && st.oppStreetBet === BIG_BLIND && !st.oppAction, `${sit.id}: unopened button spot`);
  }
  if (st.oppStreetBet > st.playerStreetBet && sit.script.length) ok(st.oppAction?.action === 'bet' && st.oppAction.amount === st.oppStreetBet, `${sit.id}: opponent's bet shows`);
  ok(st.heroActsFirst === (sit.heroPos === 'BB' && sit.street !== 'preflop' && !sit.script.some(e => e[0] === sit.street)), `${sit.id}: who acts first`);
  // The brain log starts with the two blinds.
  ok(st.history[0].action === 'post' && st.history[1].action === 'post', `${sit.id}: blinds in history`);

  tpl.variants.forEach((v, vi) => {
    if (v.depth !== sit.depthIndex) return;
    const rng = seededRng(1000 + vi * 31 + sit.id.length);
    for (let n = 0; n < 150; n++) {
      const d = dealSituation(tpl, { rng, variantIndex: vi });
      const name = `${sit.id}#${vi}`;
      ok(d && d.situation.stackBB === sit.stackBB && d.stackStart === sit.stackBB * BIG_BLIND, `${name}: deals at its own depth`);
      if (!d) { ok(false, `${name}: dealt`); break; }
      const cards = [...d.holeCards, ...d.oppHoleCards, ...d.board];
      ok(cards.length === 9 && cards.every(c => c?.rank && c?.suit), `${name}: nine cards`);
      ok(new Set(cards.map(key)).size === 9, `${name}: no duplicate cards`);
      if (v.expect !== undefined) ok(heroScore(d.holeCards, d.board, sit.street) === v.expect, `${name}: hero holds the intended hand`);
      // No flush on the visible board for spots that aren't about one.
      const visible = d.board.slice(0, { preflop: 0, flop: 3, turn: 4, river: 5 }[sit.street]);
      const counts = {}; visible.forEach(c => (counts[c.suit] = (counts[c.suit] || 0) + 1));
      ok(Math.max(0, ...Object.values(counts)) <= 2, `${name}: board shows at most two of a suit`);
    }

    // Grading: each best play is correct, others are not; sizing appears with a bet.
    const d = dealSituation(tpl, { rng: seededRng(7 + vi), variantIndex: vi });
    const toCall = d.oppStreetBet - d.playerStreetBet;
    for (const a of ACTIONS) {
      if (toCall === 0 && a === 'call') continue;
      if (toCall > 0 && a === 'check') continue;
      if (a === 'raise' && d.oppChips === 0) continue; // nothing to raise against an all-in
      const g = gradeSituationDecision(d, a, a === 'raise' ? d.oppStreetBet * 3 || 2500 : 0);
      const want = v.best.map(b => (b === 'bet' ? 'raise' : b === 'call' && toCall === 0 ? 'check' : b));
      ok(g.isCorrect === want.includes(a), `${sit.id}#${vi}: ${a} graded ${g.isCorrect}`);
      ok(g.isCorrect ? g.evDelta === 0 : g.evDelta < 0, `${sit.id}#${vi}: ${a} EV sign`);
      ok(typeof g.shortFeedback === 'string' && g.shortFeedback.length > 20, `${sit.id}#${vi}: ${a} has feedback`);
      ok(g.depth?.bb === sit.stackBB, `${sit.id}#${vi}: grade knows the depth`);
      if (want.includes('raise')) {
        ok(!!g.sizing && g.sizing.to > d.oppStreetBet, `${sit.id}#${vi}: sizing above the bet`);
        ok(g.sizing.to <= d.playerChips + d.playerStreetBet, `${sit.id}#${vi}: sizing within the stack`);
      }
      if (a === 'raise' && g.sizing) ok(!!g.sizing.yours, `${sit.id}#${vi}: judges your size`);
    }
  });
}

// The opponent brain picks up mid-hand from the spot's history and answers a raise
// and the next street without errors.
for (const sit of HU) {
  const rng = seededRng(11);
  for (let n = 0; n < 20; n++) {
    const d = dealSituation(sit, { rng });
    if (d.oppChips === 0) continue; // they're all in: nothing left for them to answer
    const opp = createTrainerOpponent({ rng, bigBlind: BIG_BLIND });
    const heroBTN = d.position === 'BTN';
    opp.newHand({ oppPos: heroBTN ? 'BB' : 'BTN', hole: d.oppHoleCards, oppPosted: heroBTN ? BIG_BLIND : SMALL_BLIND, playerPosted: heroBTN ? SMALL_BLIND : BIG_BLIND });
    opp.setHistory(d.history);
    ok(opp._log().length === d.history.length, `${sit.id}: history loaded`);
    const vis = d.board.slice(0, { preflop: 0, flop: 3, turn: 4, river: 5 }[sit.street]);
    const raiseTo = Math.min(Math.max(d.oppStreetBet * 3, 2 * BIG_BLIND), d.playerChips + d.playerStreetBet);
    let r;
    try {
      r = opp.respond({ street: sit.street, board: vis, pot: d.pot + raiseTo - d.playerStreetBet, oppStack: d.oppChips, playerStack: d.playerChips - (raiseTo - d.playerStreetBet), oppStreetBet: d.oppStreetBet, playerStreetBet: raiseTo });
    } catch (e) { r = { error: e.message }; }
    ok(r.action === 'fold' || r.action === 'call', `${sit.id}@${d.stackBB}: opponent answers a raise (${r.action ?? r.error})`);
  }
}

// Picking: avoids the most recent spots, stays inside the group.
{
  const rng = seededRng(3);
  const recent = [];
  for (let i = 0; i < 40; i++) {
    const s = pickSituation('mix', recent, rng);
    ok(!recent.slice(-4).includes(s.id), `pick ${i}: not one of the last four`);
    recent.push(s.id);
  }
  for (let i = 0; i < 20; i++) ok(pickSituation('river', [], rng).group === 'river', 'river group picks river spots');
  ok(pickSituation('turn', ['tn-barrel'], () => 0).id === 'tn-face-bet', 'two-spot group alternates');
}

// Spot sizes: the 3-bet spot suggests 22 BB, the short stack all in.
{
  const d = dealSituation(SITUATIONS.find(s => s.id === 'pf-face-3bet'), { rng: seededRng(1), variantIndex: 0 });
  ok(gradeSituationDecision(d, 'raise', 22_000).sizing.to === 22_000, '4-bet size is 22 BB');
  ok(gradeSituationDecision(d, 'raise', 22_000).sizing.yours.verdict === 'good', '22 BB judged about right');
  ok(gradeSituationDecision(d, 'raise', 12_000).sizing.yours.verdict === 'small', '12 BB judged small');
  const s = dealSituation(SITUATIONS.find(s => s.id === 'pf-short-shove'), { rng: seededRng(1), variantIndex: 0 });
  const g = gradeSituationDecision(s, 'raise', 12_000);
  ok(g.sizing.allIn && g.sizing.to === 12_000, 'short stack: all in for 12 BB');
  const c = dealSituation(SITUATIONS.find(s => s.id === 'fl-cbet-dry'), { rng: seededRng(1), variantIndex: 0 });
  ok(gradeSituationDecision(c, 'raise', 1700).sizing.to === 1700 && gradeSituationDecision(c, 'raise', 1700).sizing.verb === 'Bet', 'c-bet: bet a third of 5 BB');
  ok(gradeSituationDecision(c, 'check').rating.tier === 'slightly-off', 'checking back is close, not a mistake');
}

// Stack depths: the same hand can have a different answer at another depth, the
// deal picks each depth, and the stack filter keeps to its depths.
{
  const depthsOf = id => SITUATIONS.find(s => s.id === id).depths.map(d => d.stackBB);
  ok(depthsOf('pf-call-shove').join() === '10,25', 'facing an all-in at 10 and 25 BB');
  ok(depthsOf('pf-face-3bet').join() === '100,25,200', '3-bet spot at 100, 25 and 200 BB');
  const allDepths = new Set(SITUATIONS.flatMap(s => s.depths.map(d => d.effBB)));
  ok(allDepths.size >= 7, `at least seven different depths (${[...allDepths].join(', ')})`);
  // Same hand, different depth, different answer.
  const shove = SITUATIONS.find(s => s.id === 'pf-call-shove');
  const at = (bb, hero) => shove.variants.find(v => shove.depths[v.depth].stackBB === bb && v.hero === hero);
  ok(at(10, 'K[87]o').best.includes('call') && at(25, 'K[87]o').best.includes('fold'), 'king-seven calls 10 BB, folds 25 BB');
  ok(at(10, '99').best.includes('call') && at(25, '99').best.includes('fold'), 'nines call 10 BB, fold 25 BB');
  // Every depth gets dealt; the filter and depthBB pick the right ones.
  const seen = new Set();
  const rng = seededRng(5);
  for (let i = 0; i < 200; i++) seen.add(dealSituation(shove, { rng }).stackBB);
  ok(seen.has(10) && seen.has(25), 'both depths of a spot get dealt');
  for (let i = 0; i < 30; i++) ok(dealSituation(shove, { rng, depthBB: 25 }).stackBB === 25, 'depthBB picks that depth');
  for (let i = 0; i < 60; i++) {
    const s = pickSituation('mix', [], rng, 'short', 'hu');
    const d = dealSituation(s, { rng, stack: 'short' });
    ok(d.effBB <= 25, `short filter deals short stacks (${s.id}@${d.effBB})`);
    const s2 = pickSituation('preflop', [], rng, 'deep', 'hu');
    ok(dealSituation(s2, { rng, stack: 'deep' }).effBB >= 100, `deep filter deals deep stacks (${s2.id})`);
  }
  ok(situationsInGroup('river', 'short', 'multi').length === 0 && pickSituation('river', [], rng, 'short', 'multi').group === 'river', 'no short multiway river spots: the group still deals');
  ok(STACK_FILTERS.map(f => f.id).join() === 'any,short,deep', 'stack filters');
  // Short spots: all-in sizing names the depth; the 3-bet spot at 25 BB shoves.
  const tb = SITUATIONS.find(s => s.id === 'pf-face-3bet');
  const vi = tb.variants.findIndex(v => tb.depths[v.depth].stackBB === 25 && v.hero === '99');
  const d = dealSituation(tb, { rng: seededRng(2), variantIndex: vi });
  const g = gradeSituationDecision(d, 'raise', d.playerChips + d.playerStreetBet);
  ok(g.isCorrect && g.sizing.allIn && g.sizing.to === 25_000 && /25 big blinds/.test(g.sizing.why), '25 BB: nines shove, sized all in for 25 BB');
  ok(!gradeSituationDecision(d, 'call').isCorrect, '25 BB: calling the 3-bet with nines is wrong');
  ok(depthInfo(d).label === '25 BB stacks' && depthInfo(d).band === 'short', 'depth label');
  // Facing a shove: opponent all in, player has the rest.
  const fs = dealSituation(shove, { rng: seededRng(3), variantIndex: 0 });
  ok(fs.oppChips === 0 && fs.oppStreetBet === 10_000 && fs.playerChips === 9_000 && fs.pot === 11_000, 'facing a 10 BB shove: chips');
  ok(spotOf(shove, shove.variants[4]).stackBB === 25, 'spotOf picks the variant depth');
}

if (failures.length) { console.log('Failures:'); failures.forEach(f => console.log('  FAIL ' + f)); }
console.log(`${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
