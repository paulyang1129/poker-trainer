// Unit: later decisions graded by the spot advisor (engine/handAdvice.js).
//
// The Trainer (heads-up and multiway) and the Bots table grade every decision
// after a spot's key one with the same advisor the key decisions and the Review
// tab use. Checks: the hand turned into an advisor setup replays to the same pot,
// price and stacks as the real table (heads-up from the opponent's log, multiway
// from the table, Bots from the hand record); the reported hand (calling a big
// blind shove that covers you) grades as right; every played-out later decision
// recommends only legal moves with a size inside the legal range, never talks
// about raising when a raise isn't allowed, and is seeded; folding when a check
// is free is a mistake.
// Run: node tests/unit/hand-advice.test.mjs
import { SITUATIONS, SITUATION_BY_ID } from '../../src/engine/situations.js';
import { dealSpot, dealMultiway, heroLegal, decisionPoint } from '../../src/engine/multiwaySpots.js';
import { applyAction, legalActions, dealRunout } from '../../src/engine/friendTable.js';
import { friendBotAction } from '../../src/engine/botBrain/friendBots.js';
import { createBrain, createReads } from '../../src/engine/botBrain/index.js';
import { setupFromTable, setupFromHeadsUp, adviseMove } from '../../src/engine/handAdvice.js';
import { buildSpot } from '../../src/engine/spotBuilder.js';
import { handToSpot } from '../../src/engine/handToSpot.js';
import { seededRng } from '../../src/engine/botBrain/rng.js';
import { BIG_BLIND } from '../../src/engine/gtoLogic.js';

let pass = 0, fail = 0;
const failures = [];
const ok = (cond, name) => { if (cond) pass++; else { fail++; if (failures.length < 40) failures.push(name); } };
const near = (a, b) => Math.abs(a - b) < 0.01;
const SHOWN = { preflop: 0, flop: 3, turn: 4, river: 5 };
const RAISE_WORDS = /re-?rais|raise to|\b[Rr]aising\b|(?<!(?:large|their|a|short|the) )\b[Rr]aise\b|\bAll in \(/;

function checkResult(r, legal, where) {
  const allowed = new Set(legal.toCall > 0 ? ['fold', 'call', ...(legal.canRaise ? ['raise'] : [])] : ['check', ...(legal.canRaise ? ['raise'] : [])]);
  ok(r.advisor === true, `${where}: graded by the advisor`);
  ok(r.correctActions.length > 0 && r.correctActions.every(a => allowed.has(a)), `${where}: best play is legal (${r.correctActions})`);
  if (r.sizing) {
    ok(legal.canRaise, `${where}: a size only when raising is allowed`);
    ok(r.sizing.to >= legal.minTarget - 1 && r.sizing.to <= legal.maxTarget + 1, `${where}: size ${r.sizing.to} in ${legal.minTarget}..${legal.maxTarget}`);
  }
  if (!legal.canRaise) ok(!RAISE_WORDS.test(`${r.shortFeedback} ${r.feedback}`), `${where}: no raise words: ${r.shortFeedback} | ${r.feedback}`);
  ok(r.evDelta <= 0 && (r.isCorrect ? r.evDelta === 0 : r.evDelta < 0), `${where}: EV delta ${r.evDelta} fits the grade`);
  ok(r.rating?.tier && typeof r.shortFeedback === 'string' && r.shortFeedback.length > 10, `${where}: has a rating and words`);
}

// ── 1. The setups replay to the real table ───────────────────────────────────
{
  let hu = 0, mw = 0;
  for (const sit of SITUATIONS) sit.variants.forEach((v, vi) => {
    if (sit.generated && vi % 10) return;   // a tenth of the generated ones
    const d = dealSpot(sit, { rng: seededRng(40 + vi), variantIndex: vi });
    const where = `${sit.id}#${vi}`;
    if (d.table) {
      const setup = setupFromTable(d.table, d.heroSeat, d.seats);
      const spot = buildSpot(setup);
      const l = heroLegal(d.table, d.heroSeat);
      ok(!spot.error && spot.toAct === setup.hero, `${where}: multiway setup replays to your turn`);
      ok(near(spot.options.toCall, l.toCall / BIG_BLIND) && spot.options.canRaise === l.canRaise, `${where}: same price and raise rule (${spot.options.toCall} vs ${l.toCall / BIG_BLIND})`);
      ok(near(spot.pot, d.table.hand.pot / BIG_BLIND + Object.values(d.table.hand.players).reduce((s, p) => s + p.streetBet, 0) / BIG_BLIND)
        || near(spot.pot, d.pot / BIG_BLIND), `${where}: same pot`);
      mw++;
    } else {
      const board = d.board.slice(0, SHOWN[d.street]);
      const setup = setupFromHeadsUp({ heroPos: d.position, heroCards: d.holeCards, board, history: d.history, heroStart: d.stackStart, oppStart: d.oppStackStart });
      const spot = buildSpot(setup);
      ok(!spot.error && spot.toAct === setup.hero, `${where}: heads-up setup replays to your turn (${spot.error?.reason ?? spot.toAct})`);
      ok(near(spot.pot, d.pot / BIG_BLIND), `${where}: same pot (${spot.pot} vs ${d.pot / BIG_BLIND})`);
      ok(near(spot.options.toCall, Math.min(d.oppStreetBet - d.playerStreetBet, d.playerChips) / BIG_BLIND), `${where}: same price`);
      const hero = spot.players.find(p => p.pos === setup.hero);
      ok(near(hero.stack, d.playerChips / BIG_BLIND), `${where}: same stack behind`);
      hu++;
    }
  });
  ok(hu > 150 && mw > 50, `checked heads-up (${hu}) and multiway (${mw}) setups`);
}

// ── 2. The reported hand: 12 BB, button raises, big blind shoves ────────────
{
  const tpl = SITUATION_BY_ID['g-open-btn'];
  let done = 0;
  for (let vi = 0; vi < tpl.variants.length && done < 4; vi++) {
    if (tpl.depths[tpl.variants[vi].depth]?.effBB !== 12) continue;
    const d = dealMultiway(tpl, { rng: seededRng(9 + vi), variantIndex: vi });
    let t = applyAction(d.table, d.heroSeat, { type: 'raise', amount: 2 * BIG_BLIND });
    for (let g = 0; g < 10 && t.hand.toAct !== d.heroSeat && !t.hand.result; g++) {
      const s = t.hand.toAct;
      t = applyAction(t, s, d.seats[s].pos === 'BB' ? { type: 'raise', amount: legalActions(t, s).maxTarget } : { type: 'fold' });
    }
    if (t.hand.toAct !== d.heroSeat) continue;
    const setup = setupFromTable(t, d.heroSeat, d.seats);
    const call = adviseMove(setup, 'call');
    const l = heroLegal(t, d.heroSeat);
    checkResult(call, l, `12 BB shove call #${vi}`);
    ok(!l.canRaise && call.sizing == null && !call.correctActions.includes('raise'), `12 BB shove #${vi}: no raise advice`);
    ok(!/cheap flop|see a flop|free card/i.test(`${call.shortFeedback} ${call.feedback}`), `12 BB shove #${vi}: no flop talk`);
    const hole = t.hand.players[d.heroSeat].hole.map(c => c.rank).join('');
    // Ace-ten suited (Paul's hand) and anything that strong call a 10 BB shove for 2 more.
    if (/A[KQJT]|AA|KK|QQ|JJ|TT/.test(hole) || /[KQJT]A/.test(hole)) ok(call.isCorrect, `12 BB shove #${vi}: ${hole} calls (${call.shortFeedback})`);
    done++;
  }
  ok(done > 0, 'reached the 12 BB shove');
  // Paul's own cards, set up by hand.
  const c = (rank, suit) => ({ rank, suit });
  const setup = {
    players: 6, hero: 'BTN', stackBB: 12, stacks: {}, ante: 0, heroCards: [c('A', 'h'), c('T', 'h')],
    board: [null, null, null, null, null], oppCards: {},
    actions: [{ pos: 'UTG', act: 'fold' }, { pos: 'MP', act: 'fold' }, { pos: 'CO', act: 'fold' }, { pos: 'BTN', act: 'raise', to: 2 }, { pos: 'SB', act: 'fold' }, { pos: 'BB', act: 'raise', to: 12 }],
  };
  const call = adviseMove(setup, 'call');
  ok(call.isCorrect && call.correctActions.join() === 'call' && call.evDelta === 0, `A♥10♥ calling the 12 BB shove is right (${call.shortFeedback})`);
  const fold = adviseMove(setup, 'fold');
  ok(!fold.isCorrect && fold.evDelta < -0.5 && !/raise/i.test(fold.shortFeedback), `folding it is the mistake (${fold.shortFeedback})`);
  ok(JSON.stringify(adviseMove(setup, 'call')) === JSON.stringify(call), 'seeded: same answer twice');
}

// ── 3. Played-out multiway hands: every later decision ──────────────────────
{
  const rng = seededRng(2027);
  const reads = createReads();
  let graded = 0, blocked = 0;
  for (const tpl of SITUATIONS.filter(s => s.multiway)) for (let k = 0; k < (tpl.generated ? 1 : 20); k++) {
    if (tpl.generated && rng() < 0.6) continue;
    const d = dealSpot(tpl, { rng });
    let t = d.table;
    const hero = d.heroSeat;
    const brains = {};
    t.seats.forEach(s => { brains[s.playerId] = createBrain(undefined, rng); });
    let first = true;
    for (let g = 0; g < 200 && !t.hand.result; g++) {
      if (t.hand.runout) { t = dealRunout(t); continue; }
      const seat = t.hand.toAct;
      if (seat === hero) {
        const l = heroLegal(t, hero);
        if (!first) {
          const setup = setupFromTable(t, hero, d.seats);
          const moves = l.toCall > 0 ? ['fold', 'call'] : ['check', 'fold'];
          if (l.canRaise) moves.push('raise');
          for (const a of moves) {
            const r = adviseMove(setup, a, { raiseToChips: a === 'raise' ? l.minTarget : 0 });
            if (!r) { ok(false, `${tpl.id}: the advisor answered`); continue; }
            checkResult(r, l, `${tpl.id} ${t.hand.street} ${a}`);
            if (a === 'fold' && l.toCall === 0) ok(!r.isCorrect && /check for free/.test(r.shortFeedback), `${tpl.id}: folding a free check is a mistake`);
            graded++;
          }
          if (!l.canRaise) blocked++;
        }
        first = false;
        const opts = [l.canCheck ? { type: 'check' } : { type: 'call' }];
        if (!l.canCheck) opts.push({ type: 'fold' });
        if (l.canRaise) opts.push({ type: 'raise', amount: l.minTarget }, { type: 'raise', amount: l.maxTarget });
        t = applyAction(t, hero, opts[Math.floor(rng() * opts.length)]);
        continue;
      }
      t = applyAction(t, seat, friendBotAction(t, seat, brains[t.seats[seat].playerId], reads, rng));
    }
  }
  ok(graded > 300 && blocked > 5, `graded ${graded} later decisions (${blocked} with no raise allowed)`);
}

// ── 3b. A heads-up hand from the opponent's log, after the flop ────────────
{
  const c = (rank, suit) => ({ rank, suit });
  const history = [
    { street: 'preflop', id: 'player', action: 'post', total: 500 },
    { street: 'preflop', id: 'opp', action: 'post', total: 1000 },
    { street: 'preflop', id: 'player', action: 'raise', total: 2500 },
    { street: 'preflop', id: 'opp', action: 'call', total: 2500 },
    { street: 'flop', id: 'opp', action: 'check', total: 0 },
    { street: 'flop', id: 'player', action: 'bet', total: 3000 },
    { street: 'flop', id: 'opp', action: 'raise', total: 9000 },
  ];
  const setup = setupFromHeadsUp({
    heroPos: 'BTN', heroCards: [c('A', 's'), c('A', 'd')], board: [c('K', 'h'), c('7', 'c'), c('2', 'd')],
    history, heroStart: 100_000, oppStart: 60_000,
  });
  const spot = buildSpot(setup);
  ok(!spot.error && spot.toAct === 'BTN' && spot.street === 'flop', 'heads-up: replays to your answer to the check-raise');
  ok(near(spot.options.toCall, 6) && near(spot.pot, 17) && spot.options.canRaise, `heads-up: 6 BB to call, 17 BB in the middle (${spot.options.toCall}, ${spot.pot})`);
  const r = adviseMove(setup, 'fold');
  ok(r && !r.isCorrect && r.evDelta < -0.5, 'heads-up: folding aces to a check-raise on a dry board is a mistake');
  const short = setupFromHeadsUp({ heroPos: 'BB', heroCards: [c('9', 's'), c('9', 'd')], board: [], history: history.slice(0, 2).concat([{ street: 'preflop', id: 'opp', action: 'raise', total: 8000 }]), heroStart: 100_000, oppStart: 8_000 });
  const ss = buildSpot(short);
  ok(ss.toAct === 'BB' && !ss.options.canRaise, 'heads-up: no raise over an opponent who is all in');
  const cr = adviseMove(short, 'call');
  ok(cr && cr.sizing == null && !cr.correctActions.includes('raise'), 'heads-up: no raise advice over an all-in');
}

// ── 4. A Bots hand record (handToSpot) ──────────────────────────────────────
{
  const c = (rank, suit) => ({ rank, suit });
  // Three-handed at 500/1,000: the bot on the button raises to 3,000, the small
  // blind folds, you call in the big blind; the flop comes, you check, the bot
  // bets 4,000.
  const players = [
    { id: 'player', position: 'BB', start: 100_000 },
    { id: '7', position: 'BTN', start: 120_000 },
    { id: '8', position: 'SB', start: 80_000 },
  ];
  const actions = [
    { actor: '8', action: 'blind', amount: 500, street: 'preflop' },
    { actor: 'player', action: 'blind', amount: 1000, street: 'preflop' },
    { actor: '7', action: 'raise', amount: 3000, street: 'preflop' },
    { actor: '8', action: 'fold', amount: 0, street: 'preflop' },
    { actor: 'player', action: 'call', amount: 2000, street: 'preflop' },
    { actor: 'player', action: 'check', amount: 0, street: 'flop' },
    { actor: '7', action: 'bet', amount: 4000, street: 'flop' },
  ];
  const setup = handToSpot({ players, actions, blinds: { sb: 500, bb: 1000 }, playerHoleCards: [c('Q', 'h'), c('Q', 'd')], board: [], botHoleCards: {} });
  ok(!!setup, 'a Bots hand record becomes a setup');
  const board = [c('9', 's'), c('5', 'h'), c('2', 'c')];
  const full = { ...setup, board: [0, 1, 2, 3, 4].map(i => board[i] ?? null), oppCards: {} };
  const spot = buildSpot(full);
  ok(spot.toAct === 'BB' && near(spot.options.toCall, 4) && spot.street === 'flop', `replays to your call of 4 BB on the flop (${spot.toAct}, ${spot.options.toCall})`);
  const fold = adviseMove(full, 'fold', { bigBlind: 1000 });
  ok(fold && !fold.isCorrect && fold.evDelta < 0, 'folding an overpair to a small bet is a mistake');
  const call = adviseMove(full, 'call', { bigBlind: 1000 });
  ok(call && (call.isCorrect || call.correctActions.includes('raise')), `the overpair continues (${call?.shortFeedback})`);
}

console.log(`hand-advice: ${pass} passed, ${fail} failed`);
if (fail) { console.log(failures.join('\n')); process.exit(1); }
