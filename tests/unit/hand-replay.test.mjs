// Unit: buildReplay turns a saved hand into frames a replayer steps through.
import { initHandRecord, recordAction, finalizeHandRecord } from '../../src/engine/handHistory.js';
import { buildReplay, decisionIndexes, streetStarts, boardAt } from '../../src/engine/handReplay.js';

let pass = 0, fail = 0;
const ok = (cond, name) => { if (cond) { pass++; console.log(`  ok   ${name}`); } else { fail++; console.log(`  FAIL ${name}`); } };

const C = (r, s) => ({ rank: r, suit: s });
const BOARD = [C('K', 's'), C('8', 'h'), C('3', 'd'), C('2', 'c'), C('J', 's')];
const grade = { verdict: 'optimal', evDelta: 0, correctActions: ['call'], isCorrect: true, why: 'Good price.', sizing: null, facingBet: true };

// ── 1. Hand that ends on the flop with a fold ───────────────────────────────
{
  const r = initHandRecord({
    handNum: 3, timestamp: 0, playerPosition: 'SB', blinds: { sb: 500, bb: 1000 },
    startingStacks: { player: 100000, bots: [{ id: 0, name: 'Alex', chips: 100000, position: 'BB' }, { id: 1, name: 'Blake', chips: 100000, position: 'BTN' }] },
    playerHoleCards: [C('A', 'h'), C('K', 'h')],
  });
  recordAction(r, { actor: 'player', action: 'blind', amount: 500, street: 'preflop' });
  recordAction(r, { actor: '0', action: 'blind', amount: 1000, street: 'preflop' });
  recordAction(r, { actor: '1', action: 'raise', amount: 3000, street: 'preflop' });
  recordAction(r, { actor: 'player', action: 'call', amount: 2500, street: 'preflop', grade });
  recordAction(r, { actor: '0', action: 'fold', amount: 0, street: 'preflop' });
  recordAction(r, { actor: 'player', action: 'check', amount: 0, street: 'flop', grade: { ...grade, correctActions: ['call'], facingBet: false } });
  recordAction(r, { actor: '1', action: 'bet', amount: 4000, street: 'flop' });
  recordAction(r, { actor: 'player', action: 'fold', amount: 0, street: 'flop', grade: { ...grade, verdict: 'mistake', isCorrect: false, correctActions: ['call'] } });
  finalizeHandRecord(r, { pot: 11000, won: false, message: 'Blake wins!', playerNet: -3000, board: BOARD,
    endStacks: { player: 97000, bots: [{ id: 0, chips: 99000 }, { id: 1, chips: 104000 }] } });

  const f = buildReplay(r);
  const kinds = f.map(x => x.kind).join(',');
  ok(kinds === 'deal,action,action,action,street,action,action,action,result', `frame order (${kinds})`);
  ok(f[0].pot === 1500 && f[0].board.length === 0 && /Blinds: You \$500, Alex \$1,000/.test(f[0].text), 'deal frame: blinds in the pot, no board');
  ok(f[1].text === 'Blake raises to $3,000', `raise shows the total ("${f[1].text}")`);
  const call = f[2];
  ok(call.decision && call.decision.toCall === 2500 && call.decision.potBefore === 4500, 'your call: faced 2,500 into 4,500');
  ok(call.decision.grade?.why === 'Good price.', 'your call carries its saved grade');
  ok(call.seats.find(s => s.id === 'player').stack === 97000 && call.pot === 7000, 'stacks and pot after the call');
  ok(f[4].kind === 'street' && f[4].street === 'flop' && f[4].board.length === 3, 'flop frame shows three cards');
  ok(f[4].seats.every(s => s.streetBet === 0 && s.last === null), 'street bets cleared on the flop');
  ok(f[4].seats.find(s => s.id === '0').folded, 'folded seat stays folded');
  ok(f[5].decision.toCall === 0 && f[5].text === 'You check', 'flop check: nothing to call');
  ok(f[7].decision.toCall === 4000 && f[7].decision.grade.verdict === 'mistake', 'flop fold: faced 4,000, graded a mistake');
  const res = f[8];
  ok(res.showdown === false && res.board.length === 3, 'no showdown: board stays at the flop (full board saved)');
  ok(Object.keys(res.shown).length === 0, 'no cards shown without a showdown');
  ok(res.seats.find(s => s.id === '1').net === 4000 && res.playerNet === -3000, 'result: nets from the chip flows');
  ok(decisionIndexes(f).join(',') === '2,5,7', 'three decisions of yours (blind not counted)');
  const st = streetStarts(f);
  ok(st.preflop === 0 && st.flop === 4 && st.turn == null, 'street starts');
  ok(f.every((x, n) => x.index === n), 'frames numbered in order');
}

// ── 2. All in preflop: the board is run out, hands shown ────────────────────
{
  const r = initHandRecord({
    handNum: 1, timestamp: 0, playerPosition: 'BTN', blinds: { sb: 500, bb: 1000 },
    startingStacks: { player: 50000, bots: [{ id: 0, name: 'Alex', chips: 80000, position: 'BB' }] },
    playerHoleCards: [C('Q', 'h'), C('Q', 'd')],
  });
  recordAction(r, { actor: 'player', action: 'blind', amount: 500, street: 'preflop' });
  recordAction(r, { actor: '0', action: 'blind', amount: 1000, street: 'preflop' });
  recordAction(r, { actor: 'player', action: 'all-in', amount: 49500, street: 'preflop', grade });
  recordAction(r, { actor: '0', action: 'call', amount: 49000, street: 'preflop' });
  finalizeHandRecord(r, { pot: 100000, won: true, message: 'You win!', playerNet: 50000, handName: 'Pair', board: BOARD,
    revealedBots: [{ id: 0, holeCards: [C('A', 'c'), C('7', 'c')] }],
    endStacks: { player: 100000, bots: [{ id: 0, chips: 30000 }] } });
  const f = buildReplay(r);
  ok(f[1].text === 'You go all in for $50,000' && f[1].seats[0].allIn && f[1].seats[0].stack === 0, 'your shove: total and all in');
  ok(f.filter(x => x.kind === 'street').map(x => x.street).join(',') === 'flop,turn,river', 'run-out deals flop, turn, river');
  const res = f[f.length - 1];
  ok(res.showdown && res.board.length === 5, 'showdown with the full board');
  ok(res.shown.player?.length === 2 && res.shown['0']?.length === 2, 'both hands turned up');
  ok(res.seats[0].stack === 100000 && res.pot === 100000, 'winner gets the pot');
}

// ── 3. Old or thin records don't break ──────────────────────────────────────
{
  const f = buildReplay({
    handNum: 1, playerPosition: 'BTN', startingStacks: { player: 500000, bots: [{ id: 0, name: 'Alex', chips: 500000 }] },
    playerHoleCards: [], board: [],
    actions: [
      { actor: 'player', action: 'blind', amount: 500, street: 'preflop' },
      null,
      { actor: '7', action: 'raise', amount: 3000, street: 'preflop' },
      { actor: 'player', action: 'fold', amount: 0, street: 'preflop' },
    ],
    result: { pot: 3500, won: false, message: 'You folded', playerNet: -500 },
  });
  ok(f.length === 4 && f[3].kind === 'result', 'null actions skipped, result frame added');
  ok(f[1].text === 'Bot 7 raises to $3,000', 'unknown seat gets a name');
  ok(f[2].decision && f[2].decision.grade === null, 'decision without a saved grade');
  ok(f[3].playerNet === -500 && f[3].seats[0].net === -500, 'net falls back to the result');
  ok(buildReplay({}).length === 2, 'empty record: deal + result');
}

ok(boardAt(BOARD, 'turn').length === 4 && boardAt(null, 'river').length === 0, 'boardAt');

// ── A raise bigger than your stack: the replay says you faced your stack ─────
{
  const r = initHandRecord({
    handNum: 2, timestamp: 0, playerPosition: 'SB', blinds: { sb: 500, bb: 1000 },
    startingStacks: { player: 80000, bots: [{ id: 0, name: 'Alex', chips: 1000000, position: 'BB' }] },
    playerHoleCards: [C('A', 'h'), C('Q', 'h')],
  });
  recordAction(r, { actor: 'player', action: 'blind', amount: 500, street: 'preflop' });
  recordAction(r, { actor: '0', action: 'blind', amount: 1000, street: 'preflop' });
  recordAction(r, { actor: 'player', action: 'call', amount: 500, street: 'preflop', grade });
  recordAction(r, { actor: '0', action: 'raise', amount: 299000, street: 'preflop' });
  recordAction(r, { actor: 'player', action: 'call', amount: 79000, street: 'preflop', grade });
  const f = buildReplay(r);
  const d = f.filter(x => x.decision).pop().decision;
  ok(d.toCall === 79000, `call all in for your last 79,000, not the 299,000 raise (got ${d.toCall})`);
}

console.log(`${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
