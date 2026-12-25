// Unit: Trainer bug sweep (Dec 25): multiway pot odds against an all-in bigger
// than your stack, damaged saved leak-finder entries, the heads-up all-in kind,
// multiway results (win vs split), and the UI fixes that can only be checked in
// the source (queued moves, range chart, hook order).
// Run: node tests/unit/bug-sweep-dec25-trainer.test.mjs
import { readFileSync } from 'node:fs';
import {
  SITUATION_BY_ID, SITUATIONS, pickSituation, dealSituation, buildState, spotsOf, resolveFilters,
} from '../../src/engine/situations.js';
import {
  dealSpot, decisionPoint, heroLegal, potOddsText, gradeMultiwayDecision, multiwayResult, HERO_ID,
} from '../../src/engine/multiwaySpots.js';
import { createFriendTable, startHand, applyAction, dealRunout, totalChips } from '../../src/engine/friendTable.js';
import { evaluateDecision } from '../../src/engine/decisionAnalyzer.js';
import { findLeaks, spotGradeEntry } from '../../src/engine/leakFinder.js';
import { seededRng } from '../../src/engine/botBrain/rng.js';
import { BIG_BLIND } from '../../src/engine/gtoLogic.js';

let pass = 0, fail = 0;
const failures = [];
const ok = (cond, name) => {
  if (cond) { pass++; console.log(`  ok   ${name}`); } else { fail++; failures.push(name); console.log(`  FAIL ${name}`); }
};
const src = f => readFileSync(new URL(`../../src/${f}`, import.meta.url), 'utf8');
const c = s => ({ rank: s[0], suit: s[1] });

// ── 1. Multiway pot odds: only the pot you can win ──────────────────────────
{
  // mw-squeeze at 20 BB: you call on the button, the blinds come along, and on
  // the flop UTG (100 BB) shoves into your 17.5 BB.
  const sit = SITUATION_BY_ID['mw-squeeze'];
  const vi = sit.variants.findIndex(v => v.depth === 1 && v.hero === '76s');
  const d = dealSpot(sit, { rng: seededRng(4), variantIndex: vi });
  ok(!!d && d.seats[d.heroSeat].stackBB === 20, 'mw-squeeze deals the 20 BB hand');
  let t = d.table; const H = d.heroSeat;
  const S = pos => d.seats.findIndex(s => s.pos === pos);
  t = applyAction(t, H, { type: 'call' });
  t = applyAction(t, S('SB'), { type: 'fold' });
  t = applyAction(t, S('BB'), { type: 'call' });
  t = applyAction(t, S('BB'), { type: 'check' });
  t = applyAction(t, S('UTG'), { type: 'raise', amount: 1e12 });
  t = applyAction(t, S('CO'), { type: 'fold' });
  ok(t.hand.toAct === H && t.hand.street === 'flop', 'hero faces the flop shove');
  const p = decisionPoint(t, H, d.seats);
  const l = heroLegal(t, H);
  ok(p.pot === 108 * BIG_BLIND, 'the pot on the table is still every chip in the middle (108 BB)');
  ok(p.winPot === 28 * BIG_BLIND, 'winPot leaves out the 82.5 BB of the shove you can\'t match (28 BB)');
  ok(potOddsText(p) === 'Pot odds: call 17.5 BB to win 28 BB, so you need 38% to call.', `pot odds text: ${potOddsText(p)}`);
  const g = gradeMultiwayDecision({ ...d, ...p }, 'call');
  ok(g.potOdds?.includes('to win 28 BB') && g.potOdds.includes('38%'), 'graded first-decision feedback uses the winnable pot');
  // Later decisions go through evaluateDecision with the pot MultiwaySpot passes.
  const r = evaluateDecision('flop', 'call', t.hand.players[H].hole, t.hand.board.slice(0, t.hand.shown), 'BB', {
    pot: p.winPot, toCall: l.toCall, tableBet: t.hand.tableBet, stack: t.seats[H].chips + t.hand.players[H].streetBet, bigBlind: BIG_BLIND,
  });
  ok(/Pot odds: 38%/.test(r.feedback), `later decision pot odds are 38%, not 14%: ${r.feedback.match(/Pot odds:[^,]*/)?.[0]}`);
  ok(/pot: point\.winPot/.test(src('components/trainer/MultiwaySpot.jsx')), 'MultiwaySpot grades later decisions on point.winPot');

  // Nothing changes when every bet fits your stack.
  ok(d.winPot === d.pot && potOddsText(d) === 'Pot odds: call 2.5 BB to win 6.5 BB, so you need 28% to call.', 'a normal price is unchanged');
  ok(potOddsText({ pot: 10000, playerChips: 50000, playerStreetBet: 0, oppStreetBet: 2000 }).includes('to win 10 BB'), 'a deal without winPot falls back to pot');
}

// ── 2. Damaged saved leak-finder entries don't crash the Trainer ─────────────
{
  const sit = SITUATIONS.find(s => !s.multiway && !s.generated);
  const good = spotGradeEntry(dealSituation(sit, { rng: seededRng(1), variantIndex: 0 }), 'fold', false);
  const damaged = [
    { ...good, ok: undefined },
    { ...good, ok: null },
    { ...good, ok: 'call' },
    { ...good, ok: [null, 3, 'call'], best: ['raise', null] },
    { ...good, best: 'raise' },          // not a list: dropped
    { ...good, did: 7 },                 // not a move: dropped
    { ...good, id: 'gone-spot' },        // spot removed: dropped
    null, 5, 'x', [],
  ];
  let res, threw = null;
  try { res = findLeaks({ grades: [...damaged, ...Array(12).fill(good)] }); } catch (e) { threw = e; }
  ok(!threw, `findLeaks survives damaged entries${threw ? `: ${threw.message}` : ''}`);
  ok(res && Array.isArray(res.leaks) && res.graded === 16, `damaged entries that still name a spot count, the rest are dropped (graded ${res?.graded})`);
  // An entry without ok behaves like one with no close plays.
  const a = findLeaks({ grades: Array(8).fill({ ...good, ok: undefined }) });
  const b = findLeaks({ grades: Array(8).fill({ ...good, ok: [] }) });
  ok(JSON.stringify(a.leaks.map(x => x.id)) === JSON.stringify(b.leaks.map(x => x.id)), 'ok missing reads as ok: []');
}

// ── 5. A heads-up shove that's the rest of a stack is "Vs all-in" ────────────
{
  const t = SITUATION_BY_ID['g-vsriver-hu'];
  const sits = spotsOf(t);
  const i = sits.findIndex(s => s.stackBB === 25 && buildState(s).oppChips === 0);
  ok(i >= 0, 'g-vsriver-hu has a 25 BB depth where the river bet puts them all in');
  ok(t.depths[i].kind === 'allin', `that depth is kind allin (was ${t.depths[i].kind})`);
  ok(t.depths.filter((d, j) => j !== i).every(d => d.kind === 'bet'), 'its other depths stay "bet"');
  // Every heads-up depth whose last bet leaves the bettor with nothing is allin.
  let wrong = 0;
  for (const tpl of SITUATIONS.filter(s => !s.multiway)) spotsOf(tpl).forEach((s, j) => {
    const st = buildState(s);
    if (st.oppChips === 0 && st.oppStreetBet > st.playerStreetBet && tpl.depths[j].kind !== 'allin') wrong++;
  });
  ok(wrong === 0, `no heads-up spot facing an all-in is mis-kinded (${wrong})`);
  // ...so the Vs all-in filter can deal it.
  const rng = seededRng(3);
  let seen = false;
  for (let k = 0; k < 400 && !seen; k++) {
    const s = pickSituation('river', [], rng, 'short', 'hu', 'allin');
    const dd = s && dealSpot(s, { rng, stack: 'short', kind: 'allin' });
    if (dd?.situation.id === 'g-vsriver-hu') seen = dd.situation.kind === 'allin' && dd.oppChips === 0;
  }
  ok(seen, 'Vs all-in on the river deals the g-vsriver-hu shove');
  // River + Vs all-in + Deep: no deep all-in river spot, so the stack filter
  // falls back; the deal must use that fallback (as DealMeIn now passes it), or
  // the 'deep' filter pulls it to a 100 BB depth that isn't an all-in.
  const used = resolveFilters('river', { stack: 'deep', kind: 'allin' });
  ok(used.kind === 'allin' && used.stack === 'any', 'river + allin + deep resolves to allin at any stack');
  let right = 0;
  for (let k = 0; k < 30; k++) {
    const s = pickSituation('river', [], rng, 'deep', 'any', 'allin');
    const dd = dealSpot(s, { rng, stack: used.stack, kind: used.kind });
    if (dd?.situation.kind === 'allin') right++;
  }
  ok(right === 30, `dealt with the resolved filters, every deal is an all-in (${right}/30)`);
  ok(/stack: used\.stack,\s*kind: used\.kind,/.test(src('components/trainer/DealMeIn.jsx')), 'DealMeIn deals with the resolved stack and kind filters');
}

// ── 6. Explanations say what's true ──────────────────────────────────────────
{
  const bc = SITUATION_BY_ID['rv-bluff-catch'].variants[0].why;
  ok(!/beats every one of them/.test(bc) && /busted draws/.test(bc) && /king or a better nine/.test(bc), 'rv-bluff-catch no longer claims nines beat every hand they bet');
  const mw = SITUATION_BY_ID['mw-turn-3way'].variants[0].miss.check;
  ok(!/heart/.test(mw) && /flush card/.test(mw), 'mw-turn-3way says "a flush card" (the suit is dealt at random)');
}

// ── 7. Multiway result: win vs split ─────────────────────────────────────────
// Three players all in before the flop with set cards and board.
function showdownTable(stacksBB, holes, board) {
  const n = stacksBB.length;
  let t = createFriendTable({ bigBlind: BIG_BLIND, smallBlind: BIG_BLIND / 2, startingStack: Math.max(...stacksBB) * BIG_BLIND, maxSeats: n });
  const pos = ['BTN', 'SB', 'BB'];
  t.seats = stacksBB.map((bb, i) => ({
    playerId: i === 0 ? HERO_ID : `bot-${i}`, name: i === 0 ? 'You' : pos[i], avatar: null, chips: bb * BIG_BLIND,
    away: false, sittingOut: false, leaving: false, ...(i === 0 ? {} : { bot: true }),
  }));
  t.dealer = n - 1;
  t = startHand(t, seededRng(1));
  holes.forEach((h, i) => { t.hand.players[i].hole = h.map(c); });
  t.hand.board = board.map(c);
  const start = totalChips(t);
  t = applyAction(t, 0, { type: 'raise', amount: Number.MAX_SAFE_INTEGER });
  // Everyone else all in too: a raise where it's legal, else a call.
  for (const seat of [1, 2]) {
    if (t.hand.result || t.hand.toAct !== seat) continue;
    try { t = applyAction(t, seat, { type: 'raise', amount: Number.MAX_SAFE_INTEGER }); }
    catch { t = applyAction(t, seat, { type: 'call' }); }
  }
  if (!t.hand.result && t.hand.toAct === 0) t = applyAction(t, 0, { type: 'call' });
  for (let k = 0; k < 6 && !t.hand.result; k++) t = dealRunout(t);
  const deal = { heroSeat: 0, stackStart: stacksBB[0] * BIG_BLIND, seats: stacksBB.map((bb, i) => ({ pos: pos[i], stackBB: bb, hero: i === 0 })) };
  return { t, deal, start };
}
{
  const board = ['Ac', '7d', '9h', 'Js', '3c'];
  // You (10 BB, aces) win the whole main pot; the kings win the side pot you weren't in.
  const a = showdownTable([10, 100, 100], [['Ah', 'As'], ['Kh', 'Ks'], ['Qh', 'Qs']], board);
  const ra = multiwayResult(a.t, a.deal);
  ok(totalChips(a.t) === a.start && !!a.t.hand.result?.showdown, 'short stack all in: showdown, no chips lost');
  ok(ra.outcome === 'win' && ra.delta === 20 * BIG_BLIND, `won the main pot outright: 'win' (+20 BB), not split (${ra.outcome}, ${ra.delta})`);
  // A tie with another player is a split.
  const b = showdownTable([50, 50, 50], [['Ah', 'Ks'], ['Ad', 'Kc'], ['Qh', 'Qs']], board);
  const rb = multiwayResult(b.t, b.deal);
  ok(rb.outcome === 'split', `tie for the pot: 'split' (${rb.outcome})`);
  // You win the side pot but a short stack takes the main pot you were in: part of the pot.
  const c3 = showdownTable([100, 10, 100], [['Kh', 'Ks'], ['Ah', 'As'], ['Qh', 'Qs']], board);
  const rc = multiwayResult(c3.t, c3.deal);
  ok(rc.outcome === 'split', `side pot won, main pot lost: 'split' (${rc.outcome})`);
  // Nothing won: lose.
  const d4 = showdownTable([50, 50, 50], [['Qh', 'Qs'], ['Ah', 'As'], ['Kh', 'Ks']], board);
  ok(multiwayResult(d4.t, d4.deal).outcome === 'lose', 'nothing won: lose');

  // The status line over the buttons gives what you gained, like the heads-up banner.
  const mw = src('components/trainer/MultiwaySpot.jsx');
  ok(/const net = t\.seats\[w\.seat\]\.chips - start;/.test(mw) && /resultLine\(h\.result, table, deal\)/.test(mw), 'MultiwaySpot result line shows each winner\'s net');
}

// ── 3, 4, 8. UI fixes (source checks) ────────────────────────────────────────
{
  const dm = src('components/trainer/DealMeIn.jsx');
  const goNext = dm.slice(dm.indexOf('const goNextStreet = '), dm.indexOf('const goNextStreet = ') + 200);
  ok(/clearQueued\(\);/.test(goNext), 'DealMeIn: a new street calls off a queued move');
  ok(/if \(isResolvingRef\.current\) \{ clearQueued\(\); return; \}/.test(dm), 'DealMeIn: a move queued while your raise is answered is called off');
  const fin = dm.slice(dm.indexOf('const finishHand = '), dm.indexOf('const finishHand = ') + 400);
  ok(/clearQueued\(\);/.test(fin), 'DealMeIn: the end of the hand calls off a queued move');
  const rp = dm.slice(dm.indexOf('const move = replay;'), dm.indexOf('}, [replay, handTurn]'));
  ok(rp.indexOf('setPreAction(q.preAction)') >= 0 && rp.indexOf('setPreAction(q.preAction)') < rp.indexOf('handleRaise(move.raiseTo)'),
    'DealMeIn reload: the queued move goes back before the move is replayed (so a closing move can call it off)');

  const sc = src('components/trainer/Scorecard.jsx');
  ok(/const multiway\s+= !!\(others \|\| spot\?\.stacks\);/.test(sc) && /d\.position && !multiway && \(/.test(sc), 'Scorecard: no heads-up range chart in a multiway review');

  const sh = src('components/trainer/SpotHistory.jsx');
  const body = sh.slice(sh.indexOf('export default function SpotHistory'));
  ok(body.indexOf('useRef(null)') >= 0 && body.indexOf('useRef(null)') < body.indexOf('if (!log?.midHand) return null;'), 'SpotHistory: useRef runs before the early return');
}

console.log(`bug-sweep-dec25-trainer: ${pass} passed, ${fail} failed`);
if (fail) { console.log(failures.join('\n')); process.exit(1); }
