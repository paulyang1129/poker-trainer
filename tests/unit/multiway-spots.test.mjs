// Unit: multiway Trainer situations (three to six players, different stacks)
// deal onto a real table, reach the player's decision, grade the key decision
// with the multiway price, and play out to a result with every chip accounted for.
// Run: node tests/unit/multiway-spots.test.mjs
import {
  SITUATIONS, SITUATION_BY_ID, spotsOf, situationsInGroup, pickSituation, PLAYER_FILTERS, knownPlayers,
} from '../../src/engine/situations.js';
import {
  dealMultiway, dealSpot, gradeMultiwayDecision, multiwayActionLog, heroView, multiwayResult, multiwaySummary,
  decisionPoint, potOddsText, pickStackBB, seatOrder, HERO_ID,
} from '../../src/engine/multiwaySpots.js';
import { applyAction, legalActions, dealRunout, totalChips } from '../../src/engine/friendTable.js';
import { friendBotAction } from '../../src/engine/botBrain/friendBots.js';
import { createBrain, createReads } from '../../src/engine/botBrain/index.js';
import { evaluateBestHand } from '../../src/engine/handEvaluator.js';
import { seededRng } from '../../src/engine/botBrain/rng.js';
import { BIG_BLIND } from '../../src/engine/gtoLogic.js';
import { spotCatalog } from '../../src/engine/leakFinder.js';

let pass = 0, fail = 0;
const failures = [];
const ok = (cond, name) => { if (cond) pass++; else { fail++; if (failures.length < 40) failures.push(name); } };
const key = c => c.rank + c.suit;
const VISIBLE = { preflop: 0, flop: 3, turn: 4, river: 5 };
// The hand-written multiway spots (generated ones: tests/unit/generated-situations.test.mjs).
const MW = SITUATIONS.filter(s => s.multiway && !s.generated);
const ALL_MW = SITUATIONS.filter(s => s.multiway);

// There are multiway spots on every street, with three to six players.
ok(MW.length >= 6, `at least six multiway spots (${MW.length})`);
for (const g of ['preflop', 'flop', 'turn', 'river']) ok(MW.some(s => s.group === g), `a multiway ${g} spot`);
ok(new Set(MW.map(s => s.players.length)).size >= 3, 'tables of different sizes');

for (const tpl of MW) for (const spot of spotsOf(tpl)) {
  const where = `${spot.id}@${spot.stackBB}`;
  ok(spot.players.length >= 3 && spot.players.length <= 6, `${where}: 3 to 6 players`);
  ok(spot.players.filter(p => p.hero).length === 1 && spot.players.find(p => p.hero).pos === spot.heroPos, `${where}: one hero seat at heroPos`);
  ok(!Array.isArray(spot.players.find(p => p.hero).stackBB), `${where}: the player's own stack is fixed`);
  // Not everyone has the same chip count.
  const lows = spot.players.map(p => (Array.isArray(p.stackBB) ? p.stackBB[0] : p.stackBB));
  ok(new Set(lows).size >= 3, `${where}: at least three different stack sizes`);
  ok(spot.effBB === Math.min(spot.stackBB, spot.oppStackBB), `${where}: effective stack is the smaller of yours and the biggest live opponent's`);
  ok(spot.story.includes(`${spot.stackBB}`), `${where}: story says your stack`);
}

// Every variant deals many times: valid cards, the table reaches your decision on
// the right street, chips add up, the intended hand is held consistently.
for (const tpl of MW) {
  tpl.variants.forEach((v, vi) => {
    const name = `${tpl.id}#${vi}`;
    const rng = seededRng(500 + vi * 17 + tpl.id.length);
    const cats = new Set();
    for (let n = 0; n < 80; n++) {
      const d = dealMultiway(tpl, { rng, variantIndex: vi });
      if (!d) { ok(false, `${name}: dealt`); break; }
      const spot = d.situation;
      const t = d.table;
      const h = t.hand;
      ok(h.toAct === d.heroSeat && h.street === spot.street && !h.result, `${name}: your turn on the ${spot.street}`);
      ok(t.seats[d.heroSeat].playerId === HERO_ID, `${name}: your seat`);
      const all = [...Object.values(h.players).flatMap(p => p.hole), ...h.board];
      ok(all.length === spot.players.length * 2 + 5 && new Set(all.map(key)).size === all.length, `${name}: no duplicate cards`);
      ok(h.players[d.heroSeat].hole.map(key).join() === d.holeCards.map(key).join(), `${name}: your cards on the table`);
      const start = d.seats.reduce((s, x) => s + x.stackBB * BIG_BLIND, 0);
      ok(totalChips(t) === start, `${name}: chips add up`);
      ok(d.pot === start - t.seats.reduce((s, x) => s + x.chips, 0), `${name}: pot is every chip put in`);
      // Every stack in its range (steps of 5).
      spot.players.forEach(p => {
        const got = d.seats.find(s => s.pos === p.pos).stackBB;
        ok(Array.isArray(p.stackBB) ? got >= p.stackBB[0] && got <= p.stackBB[1] && (got - p.stackBB[0]) % 5 === 0 : got === p.stackBB, `${name}: ${p.pos} stack in range`);
      });
      ok(d.effBB === Math.min(d.stackBB, d.oppStackBB) && d.effBB >= spot.effBB, `${name}: effective stack`);
      ok(d.opponents >= 2, `${name}: at least two opponents still in`);
      ok(d.playerChips > 0, `${name}: you have chips behind`);
      const cat = evaluateBestHand([...d.holeCards, ...d.board.slice(0, VISIBLE[spot.street])])?.name;
      if (spot.street !== 'preflop') cats.add(cat);
    }
    ok(cats.size <= 1, `${name}: same made hand every deal (${[...cats].join(', ')})`);

    // Grading: best plays are right, ok plays close, the rest are mistakes.
    const d = dealMultiway(tpl, { rng: seededRng(9 + vi), variantIndex: vi });
    const toCall = d.oppStreetBet - d.playerStreetBet;
    const acts = toCall > 0 ? ['fold', 'call', 'raise'] : ['check', 'raise'];
    const fix = a => (a === 'bet' ? 'raise' : toCall === 0 && (a === 'call' || a === 'fold') ? 'check' : a);
    const best = v.best.map(fix), close = (v.ok ?? []).map(fix);
    for (const a of acts) {
      const g = gradeMultiwayDecision(d, a, a === 'raise' ? d.oppStreetBet * 3 : 0);
      if (best.includes(a)) ok(g.isCorrect, `${name}: ${a} is right`);
      else if (close.includes(a)) ok(!g.isCorrect && g.rating.tier === 'slightly-off', `${name}: ${a} is close`);
      else ok(!g.isCorrect && g.evDelta < -0.3, `${name}: ${a} is a mistake`);
      ok(g.depth.label.includes('effective') && g.keySpot, `${name}: depth names the effective stack`);
      if (toCall > 0) ok(/Pot odds: call [\d.]+ BB to win [\d.]+ BB, so you need \d+% to call\./.test(g.feedback), `${name}: feedback gives the multiway price`);
      if (best.includes('raise') && v.size) ok(g.sizing && g.sizing.to > d.oppStreetBet, `${name}: a size is suggested`);
    }
  });
}

// The story of how the hand got here: every set-up action, the pot it ends on
// is the table's, and blinds/streets come out right.
for (const tpl of MW) {
  const d = dealMultiway(tpl, { rng: seededRng(21), variantIndex: 0 });
  const log = multiwayActionLog(d);
  const name = tpl.id;
  ok(log.midHand && log.multiway && log.heroPos === tpl.heroPos, `${name}: log header`);
  const acts = log.streets.flatMap(s => s.actions);
  ok(acts.length === (d.situation.script.length + 2), `${name}: every action plus the blinds`);
  ok(acts[0].kind === 'post' && acts[1].kind === 'post', `${name}: blinds first`);
  ok(log.streets[log.streets.length - 1].street === tpl.street, `${name}: ends on the spot's street`);
  ok(Math.abs(log.now.potBB - d.pot / BIG_BLIND) < 0.05, `${name}: pot matches the table (${log.now.potBB} vs ${d.pot / BIG_BLIND})`);
  ok(log.now.text.startsWith(`Your decision: ${log.now.players} players in`), `${name}: now line`);
  log.streets.filter(s => s.street !== 'preflop').forEach(s => ok(s.cards.length === (s.street === 'flop' ? 3 : 1), `${name}: ${s.street} cards`));
  acts.filter(a => a.who === 'opp').forEach(a => ok(a.text.startsWith(a.pos), `${name}: opponent actions named by position (${a.text})`));
}
{
  const d = dealMultiway(SITUATION_BY_ID['mw-squeeze'], { rng: seededRng(4), variantIndex: 0 });
  const texts = multiwayActionLog(d).streets[0].actions.map(a => a.text);
  ok(texts.join(' | ') === 'SB posts 0.5 BB | BB posts 1 BB | UTG opens to 2.5 BB | MP folds | CO calls 2.5 BB', `squeeze story: ${texts.join(' | ')}`);
  ok(potOddsText(d) === 'Pot odds: call 2.5 BB to win 6.5 BB, so you need 28% to call.', `squeeze price: ${potOddsText(d)}`);
  const j = dealMultiway(SITUATION_BY_ID['mw-short-allin'], { rng: seededRng(4), variantIndex: 0 });
  ok(multiwayActionLog(j).streets[0].actions[2].text === 'UTG goes all in for 9 BB', 'a shove reads as all in');
  ok(j.effBB === 60 && j.pot === 10_500, `short all-in: 60 BB effective, 10.5 BB pot (${j.effBB}, ${j.pot})`);
  const r = dealMultiway(SITUATION_BY_ID['mw-river-overcall'], { rng: seededRng(4), variantIndex: 0 });
  ok(r.pot === 36_500 && r.oppStreetBet - r.playerStreetBet === 9_000, `river: 36.5 BB pot, 9 to call (${r.pot})`);
}

// Play every spot out with bots for everyone (the player too): each hand ends,
// no chip is lost, the result and summary make sense.
{
  const rng = seededRng(77);
  const reads = createReads();
  let hands = 0, showdowns = 0;
  for (const tpl of MW) for (let k = 0; k < 25; k++) {
    let d = dealMultiway(tpl, { rng });
    let t = d.table;
    const start = totalChips(t);
    const brains = {};
    t.seats.forEach(s => { brains[s.playerId] = createBrain(undefined, rng); });
    let first = true;
    for (let guard = 0; guard < 200 && !t.hand.result; guard++) {
      if (t.hand.runout) { t = dealRunout(t); continue; }
      const seat = t.hand.toAct;
      if (seat === d.heroSeat && first) {
        // The key decision: the template's best play.
        const v = d.variant;
        const legal = legalActions(t, seat);
        const want = v.best[0] === 'bet' ? 'raise' : v.best[0];
        const g = gradeMultiwayDecision({ ...d, ...decisionPoint(t, d.heroSeat, d.seats) }, want, legal.minTarget);
        ok(g.isCorrect, `${tpl.id}: the written best play grades right in play`);
        const action = want === 'raise' && legal.canRaise ? { type: 'raise', amount: legal.minTarget }
          : want === 'raise' || (want === 'fold' && legal.canCheck) ? { type: legal.canCheck ? 'check' : 'call' } : { type: want };
        t = applyAction(t, seat, action);
        first = false;
        continue;
      }
      const a = friendBotAction(t, seat, brains[t.seats[seat].playerId], reads, rng);
      t = applyAction(t, seat, a);
    }
    ok(!!t.hand.result, `${tpl.id}: hand ends`);
    ok(totalChips(t) === start, `${tpl.id}: no chips lost`);
    const res = multiwayResult(t, d);
    hands++; if (res.showdown) showdowns++;
    ok(['player-folded', 'opp-folded', 'win', 'lose', 'split'].includes(res.outcome), `${tpl.id}: outcome`);
    ok(res.others.length === tpl.players.length - 1 && res.others.every(o => o.cards.length === 2), `${tpl.id}: every opponent's cards`);
    if (res.outcome === 'player-folded') ok(res.delta <= 0, `${tpl.id}: folding never wins`);
    const v = heroView(t);
    ok(Object.values(v.hand.players).every(p => p.hole?.length === 2), `${tpl.id}: all cards face up once it's over`);
    const sum = multiwaySummary(t, d);
    ok(sum.net === res.delta && Math.abs(sum.netBB - res.delta / BIG_BLIND) < 1e-9, `${tpl.id}: summary net`);
  }
  ok(hands === MW.length * 25 && showdowns > 0, `played ${hands} hands (${showdowns} showdowns)`);
}

// The table-size filter and the shared deal entry point.
{
  ok(PLAYER_FILTERS.map(f => f.id).join() === 'any,hu,multi', 'player filters');
  ok(knownPlayers('nope') === 'any' && knownPlayers('multi') === 'multi', 'unknown saved filter means any');
  ok(situationsInGroup('mix', 'any', 'multi').every(s => s.multiway) && situationsInGroup('mix', 'any', 'multi').length === ALL_MW.length, 'multiway filter');
  ok(situationsInGroup('mix', 'any', 'hu').every(s => !s.multiway), 'heads-up filter');
  const rng = seededRng(8);
  for (let i = 0; i < 40; i++) {
    const s = pickSituation('mix', [], rng, 'any', 'multi');
    ok(s.multiway, 'multi picks multiway spots');
    const d = dealSpot(s, { rng });
    ok(d && d.multiway, 'dealSpot deals a multiway spot on a table');
    const h = pickSituation('flop', [], rng, 'any', 'hu');
    ok(!h.multiway && !dealSpot(h, { rng }).multiway, 'hu picks heads-up spots');
  }
  ok(pickSituation('mix', [], rng, 'short', 'multi').multiway, 'short + multiway still finds a spot');
  ok(pickStackBB(40) === 40 && [0, 0.5, 0.99].every(x => [70, 90, 110].includes(pickStackBB([70, 110], () => x))), 'stack ranges in steps of 5');
  let threw = false; try { seatOrder([{ pos: 'XX' }]); } catch { threw = true; }
  ok(threw, 'unknown position is a template error');
  // The leak finder knows the multiway spots' bets.
  const cat = spotCatalog().filter(c => c.id.startsWith('mw-'));
  ok(cat.length === MW.reduce((s, t) => s + t.variants.length, 0), 'leak finder lists multiway variants');
  ok(cat.find(c => c.id === 'mw-cbet-3way').facing === false && cat.find(c => c.id === 'mw-squeeze').facing === true, 'leak finder: facing a bet or not');
}

console.log(`multiway-spots: ${pass} passed, ${fail} failed`);
if (fail) { console.log(failures.join('\n')); process.exit(1); }
