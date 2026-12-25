// Unit: the Trainer's generated practice spots (situationsGenerated.js, built by
// scripts/gen-situations). There are thousands, across every street, seat,
// stack depth and kind of decision; each deals the hand and board it was graded
// on, plays its set-up on the right table, grades best / close / mistake with
// what a mistake gives up, explains itself, and still matches what the spot
// advisor says (so a change to the advisor shows up here: re-run the generator).
// Run: node tests/unit/generated-situations.test.mjs
import {
  SITUATIONS, SITUATION_BY_ID, spotsOf, buildState, gradeSituationDecision, pickSituation, dealSituation,
  situationsInGroup, resolveFilters, handsIn, KIND_FILTERS, POSITION_FILTERS, knownKind, knownPosition,
} from '../../src/engine/situations.js';
import { dealSpot, gradeMultiwayDecision, multiwayActionLog } from '../../src/engine/multiwaySpots.js';
import { GENERATED } from '../../src/engine/situationsGenerated.data.js';
import { GENERATED_COUNTS, describeHand, replayLine } from '../../src/engine/situationsGenerated.js';
import { adviseSpot } from '../../src/engine/spotAdvisor.js';
import { spotCatalog } from '../../src/engine/leakFinder.js';
import { seededRng } from '../../src/engine/botBrain/rng.js';
import { BIG_BLIND } from '../../src/engine/gtoLogic.js';

let pass = 0, fail = 0;
const failures = [];
const ok = (cond, name) => { if (cond) pass++; else { fail++; if (failures.length < 40) failures.push(name); } };
const key = c => c.rank + c.suit;
const VISIBLE = { preflop: 0, flop: 3, turn: 4, river: 5 };
const GEN = SITUATIONS.filter(s => s.generated);

// ── How many, and how varied ────────────────────────────────────────────────
const hands = GEN.reduce((n, s) => n + s.variants.length, 0);
ok(hands >= 5000, `thousands of generated hands (${hands})`);
ok(GEN.length >= 120, `well over a hundred spot types (${GEN.length})`);
ok(GENERATED_COUNTS.spots === hands && GENERATED_COUNTS.templates === GEN.length, 'counts match the data');
ok(GEN.every(s => s.id.startsWith('g-')) && new Set(SITUATIONS.map(s => s.id)).size === SITUATIONS.length, 'generated ids are g-… and unique');
// The hand-written spots keep their place at the front, so saved 'id#n' grades still point at them.
ok(SITUATIONS[0].id === 'pf-btn-open' && !SITUATIONS[0].generated, 'hand-written spots first');
for (const g of ['preflop', 'flop', 'turn', 'river']) ok(GEN.filter(s => s.group === g).length >= 10, `${g}: at least ten generated spot types`);
for (const k of KIND_FILTERS.filter(k => k.id !== 'any')) ok(GEN.some(s => s.depths.some(d => d.kind === k.id)), `a generated spot of kind ${k.id}`);
for (const p of POSITION_FILTERS.filter(p => p.id !== 'any')) ok(GEN.some(s => p.seats.includes(s.heroPos)), `a generated spot from the ${p.id} seats`);
ok(GEN.some(s => !s.multiway) && GEN.some(s => s.multiway), 'heads-up and six-handed tables');
ok(new Set(GEN.flatMap(s => s.depths.map(d => d.effBB))).size >= 8, 'many stack depths');
const boards = new Set(GENERATED.flatMap(t => t.spots.filter(sp => typeof sp[2] === 'string' && sp[2].length >= 6).map(sp => `${t.id}|${sp[0]}|${sp[2]}`)));
ok(boards.size >= 1000, `a thousand or more different set-ups after the flop (${boards.size})`);
// Answers are varied: every kind of move is the right one somewhere.
const bestCount = {};
GEN.forEach(s => s.variants.forEach(v => v.best.forEach(b => { bestCount[b] = (bestCount[b] || 0) + 1; })));
for (const a of ['fold', 'check', 'call', 'raise']) ok((bestCount[a] ?? 0) >= 300, `${a} is the right play in many spots (${bestCount[a]})`);

// ── Every line: the set-up plays and says what happened ─────────────────────
for (const tpl of GEN) for (const sit of spotsOf(tpl)) {
  const where = `${sit.id}@${sit.stackBB}`;
  ok(typeof sit.story === 'string' && sit.story.includes(`${sit.stackBB} big blinds`), `${where}: story names your stack`);
  ok(!/undefined|NaN/.test(sit.story), `${where}: story reads cleanly`);
  ok(['first', 'bet', 'raise', 'allin'].includes(sit.kind), `${where}: kind ${sit.kind}`);
  if (!tpl.multiway) {
    const st = buildState(sit);
    const stack = sit.stackBB * BIG_BLIND, opp = (sit.oppStackBB ?? sit.stackBB) * BIG_BLIND;
    ok(st.playerChips + st.oppChips + st.pot === stack + opp, `${where}: chips add up`);
    ok(st.playerChips > 0, `${where}: you have chips behind`);
    ok((st.oppStreetBet > st.playerStreetBet) === !!sit.facing, `${where}: the bet to face matches`);
  }
}

// ── A sample of hands from every template ───────────────────────────────────
const sample = tpl => {
  const n = tpl.variants.length;
  const step = Math.max(1, Math.floor(n / 6));
  const out = [];
  for (let i = 0; i < n; i += step) out.push(i);
  return out;
};
for (const tpl of GEN) {
  for (const vi of sample(tpl)) {
    const v = tpl.variants[vi];
    const name = `${tpl.id}#${vi}`;
    const rng = seededRng(77 + vi);
    for (let k = 0; k < 4; k++) {
      const d = dealSpot(tpl, { rng, variantIndex: vi });
      if (!d) { ok(false, `${name}: dealt`); break; }
      const spot = d.situation;
      const opps = d.multiway ? Object.values(d.table.hand.players).filter((p, i) => i !== d.heroSeat).flatMap(p => p.hole) : d.oppHoleCards;
      const cards = [...d.holeCards, ...d.board, ...opps];
      ok(cards.every(c => c?.rank && c?.suit) && new Set(cards.map(key)).size === cards.length, `${name}: no duplicate cards`);
      ok(d.board.length === 5, `${name}: a full board to run out`);
      if (v.cards) {
        // The same hand and board as graded, with the suits shuffled.
        const ranks = s => s.match(/../g).map(x => x[0]).join('');
        ok(d.holeCards.map(c => c.rank).join('') === ranks(v.cards), `${name}: your hand's ranks`);
        ok(d.board.slice(0, VISIBLE[spot.street]).map(c => c.rank).join('') === ranks(v.boardCards), `${name}: the board's ranks`);
        const graded = describeHand(v.cards.match(/../g).map(x => ({ rank: x[0], suit: x[1] })), v.boardCards.match(/../g).map(x => ({ rank: x[0], suit: x[1] })));
        ok(describeHand(d.holeCards, d.board.slice(0, VISIBLE[spot.street])) === graded, `${name}: same made hand and draws every deal`);
      }
      if (d.multiway) {
        ok(d.table.hand.toAct === d.heroSeat && d.table.hand.street === spot.street, `${name}: your turn on the ${spot.street}`);
        ok(multiwayActionLog(d).streets.at(-1).street === spot.street, `${name}: the story ends on your street`);
      }
    }
    // Grading: right, close and mistakes, a mistake costing what the data says.
    const d = dealSpot(tpl, { rng: seededRng(5 + vi), variantIndex: vi });
    const grade = tpl.multiway ? gradeMultiwayDecision : gradeSituationDecision;
    const toCall = d.oppStreetBet - d.playerStreetBet;
    const acts = toCall > 0 ? ['fold', 'call', 'raise'] : ['check', 'raise'];
    for (const a of acts) {
      if (a === 'raise' && !v.best.includes('raise') && !(v.ok ?? []).includes('raise') && v.costs.raise == null) continue;
      const g = grade(d, a, a === 'raise' ? Math.max(d.oppStreetBet * 3, 2 * BIG_BLIND) : 0);
      if (v.best.includes(a)) ok(g.isCorrect && g.evDelta === 0, `${name}: ${a} is right`);
      else if ((v.ok ?? []).includes(a)) ok(!g.isCorrect && g.rating.tier === 'slightly-off', `${name}: ${a} is close`);
      else ok(!g.isCorrect && g.evDelta === -v.costs[a], `${name}: ${a} costs ${v.costs[a]} BB (${g.evDelta})`);
      ok(typeof g.feedback === 'string' && g.feedback.length > 40 && !/undefined|NaN|null/.test(g.feedback), `${name}: ${a} feedback reads (${g.feedback})`);
      if (v.best.includes('raise') && v.size) ok(!!g.sizing && g.sizing.to > d.oppStreetBet, `${name}: a size is suggested`);
    }
  }
}

// Facing a bet that leaves the bettor a sliver behind (a quarter of the pot or
// less), raising them all in is only a call: it's never the one right answer.
{
  let n = 0;
  for (const t of GENERATED) t.depths.forEach((d, di) => {
    const rp = replayLine(t.n, t.hero, d.st, d.mv);
    if (rp.toCall <= 0 || rp.othersAllIn) return;
    const put = {};
    for (const m of rp.moves) put[m.pos] = (put[m.pos] || 0) + (m.add || 0);
    const blind = t.n === 2 ? { BTN: 0.5, BB: 1 } : { SB: 0.5, BB: 1 };
    const behind = rp.live.map(p => d.st[p] - (put[p] || 0) - (blind[p] || 0));
    if (Math.max(...behind) > 0.25 * (rp.pot + rp.toCall)) return;
    for (const sp of t.spots.filter(x => x[0] === di)) {
      const best = d.mv.split(' / ').length === 1 ? sp[2] : sp[3];
      ok(!best.includes('r'), `${t.id}@${d.bb}: a raise is never best against a nearly all-in bet (${sp[1]})`);
      n++;
    }
  });
  ok(n > 50, `checked ${n} hands against a nearly all-in bet`);
}

// ── Still what the advisor says ─────────────────────────────────────────────
// Rebuild a sample of spots for the advisor from the data and check the stored
// answer is the advisor's own (same seed, same iterations as the generator).
{
  const A = { f: 'fold', k: 'check', c: 'call' };
  let checked = 0;
  const rng = seededRng(2024);
  for (let i = 0; i < 24; i++) {
    const t = GENERATED[Math.floor(rng() * GENERATED.length)];
    const sp = t.spots[Math.floor(rng() * t.spots.length)];
    const d = t.depths[sp[0]];
    const pre = d.mv.split(' / ').length === 1;
    if (pre) continue; // preflop answers depend on the chart, checked by the grader above
    const actions = d.mv.split(' / ').flatMap(part => part.split(' ').filter(Boolean)).map(tok => {
      const [pos, a] = tok.split(':');
      return A[a] ? { pos, act: A[a] } : { pos, act: 'raise', to: Number(a.slice(1)) };
    });
    const card = x => ({ rank: x[0], suit: x[1] });
    const board = sp[2].match(/../g).map(card);
    const adv = adviseSpot({ players: t.n, hero: t.hero, stackBB: 100, stacks: d.st, ante: 0,
      heroCards: sp[1].match(/../g).map(card), board: [0, 1, 2, 3, 4].map(k => board[k] ?? null), actions }, { iterations: 5000 });
    const letter = adv.best.act === 'raise' ? 'r' : adv.best.act[0] === 'c' ? (adv.best.act === 'check' ? 'k' : 'c') : 'f';
    ok(sp[3].includes(letter), `${t.id}: advisor still picks ${adv.best.act} (data ${sp[3]})`);
    checked++;
  }
  ok(checked >= 10, `checked ${checked} spots against the advisor`);
}

// ── Filters and the leak finder ─────────────────────────────────────────────
{
  ok(knownKind('nope') === 'any' && knownKind('raise') === 'raise' && knownPosition('blinds') === 'blinds' && knownPosition(3) === 'any', 'unknown filter ids fall back');
  const rng = seededRng(9);
  for (const k of ['first', 'bet', 'raise', 'allin']) {
    for (let i = 0; i < 15; i++) {
      const s = pickSituation('mix', [], rng, 'any', 'any', k, 'any');
      ok(s.depths.some(d => d.kind === k), `kind ${k}: picked a spot that has it`);
      const d = dealSpot(s, { rng, kind: k });
      ok(d && d.situation.kind === k, `kind ${k}: dealt at a depth of that kind (${d?.situation.kind})`);
    }
  }
  for (let i = 0; i < 20; i++) ok(['SB', 'BB'].includes(pickSituation('mix', [], rng, 'any', 'any', 'any', 'blinds').heroPos), 'blinds filter');
  // A street with no all-in spots falls back to every kind; the counts add up.
  const r = resolveFilters('turn', { kind: 'allin' });
  ok(r.kind === 'any' && r.spots.length === situationsInGroup('turn').length, 'no all-in turn spots: deals every turn spot');
  ok(resolveFilters('river', { kind: 'allin' }).spots.map(s => s.id).join() === 'g-vsriver-hu', 'river all-in: the heads-up river shove');
  ok(handsIn(situationsInGroup('mix'), 'any', 'any') === SITUATIONS.reduce((n, s) => n + s.variants.length, 0), 'hand count covers every spot');
  ok(handsIn(situationsInGroup('mix'), 'short', 'any') < handsIn(situationsInGroup('mix'), 'any', 'any'), 'stack filter narrows the count');
  const t0 = Date.now();
  const cat = spotCatalog();
  ok(cat.length === SITUATIONS.reduce((n, s) => n + s.variants.length, 0), 'leak finder lists every hand');
  ok(Date.now() - t0 < 4000, `leak finder catalog builds quickly (${Date.now() - t0} ms)`);
  ok(cat.filter(c => SITUATION_BY_ID[c.id].generated).every(c => typeof c.facing === 'boolean' && c.bb > 0), 'generated catalog entries know the bet to face and the depth');
  ok(!!dealSituation(SITUATION_BY_ID['g-vsopen-hu'], { rng, depthBB: 20 }), 'deal at a named depth');
}

console.log(`\ngenerated-situations: ${pass} passed, ${fail} failed`);
if (fail) { console.log(failures.join('\n')); process.exit(1); }
