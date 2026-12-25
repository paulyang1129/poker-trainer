// Unit: Bug sweep 2 — hand-decision grading and hand history / replay.
// Draws priced against pot odds, strong hands that should bet, cheap calls with
// air, straight-draw counting, kickers vs playing the board, board trips beside
// a real hand, the big blind's free option, river advice, uncalled bets in the
// replay, "raise to" in the history and hands you left.
// Run: node tests/unit/bug-sweep-2-analysis.test.mjs
import { readFileSync } from 'node:fs';
import { evaluateDecision, countDraws } from '../../src/engine/decisionAnalyzer.js';
import { initHandRecord, recordAction, finalizeHandRecord } from '../../src/engine/handHistory.js';
import { buildReplay } from '../../src/engine/handReplay.js';

let pass = 0, fail = 0;
const failures = [];
const ok = (cond, name) => {
  if (cond) { pass++; console.log(`  ok   ${name}`); } else { fail++; failures.push(name); console.log(`  FAIL ${name}`); }
};
const src = f => readFileSync(new URL(`../../src/${f}`, import.meta.url), 'utf8');
const cs = s => s.split(' ').map(x => ({ rank: x[0], suit: x[1] }));
const grade = (street, action, hole, board, ctx, pos = 'BTN') =>
  evaluateDecision(street, action, cs(hole), board ? cs(board) : [], pos, ctx);
const allText = g => `${g.feedback} ${g.shortFeedback}`;
const free = { pot: 1000, toCall: 0 };

// ── B1. A draw's call is priced against the pot odds ─────────────────────────
{
  // Flush draw + open-ender on the flop (~50% draw equity) facing a bet ten times the pot.
  const g = grade('flop', 'call', '9h 8h', '7h 6c 2h', { pot: 1000, toCall: 10000 });
  ok(!g.correctActions.includes('call') && g.correctActions.includes('fold'), `big draw vs 10x pot: fold, not call (${g.correctActions})`);
  ok(!g.isCorrect && g.rating.tier === 'mistake', `big draw vs 10x pot: the call is a mistake (${g.rating.tier})`);
  ok(/too expensive/.test(g.feedback), 'big draw vs 10x pot: the text says the call is too expensive');
  const f = grade('flop', 'fold', '9h 8h', '7h 6c 2h', { pot: 1000, toCall: 10000 });
  ok(f.isCorrect && f.rating.tier === 'optimal', 'big draw vs 10x pot: folding is right');
  // The same draw at a good price is still a call.
  const c = grade('flop', 'call', '9h 8h', '7h 6c 2h', { pot: 1000, toCall: 300 });
  ok(c.isCorrect && c.rating.tier === 'optimal', 'big draw at a good price: calling is right');
  // A close price: calling and folding are both fine, and the text says it's close.
  const close = grade('turn', 'fold', 'Ah 5h', 'Kh 8h 2c 3d', { pot: 1000, toCall: 250 });
  ok(close.isCorrect && close.correctActions.includes('call') && /close/i.test(close.feedback), 'draw at a close price: fold or call, text says close');
}

// ── B2. A strong made hand with no bet to face bets ──────────────────────────
{
  const tp = grade('flop', 'check', 'Ks 8d', 'Kh 8c 3d', free);
  ok(!tp.correctActions.includes('check') && tp.correctActions.includes('raise'), `two pair, no bet: check isn't listed (${tp.correctActions})`);
  ok(!tp.isCorrect && tp.rating.tier !== 'optimal' && /bet/i.test(tp.feedback), 'two pair, no bet: checking is off, and the text says bet');
  const set = grade('flop', 'check', '8s 8d', 'Kh 8c 3d', free);
  ok(!set.isCorrect && set.rating.tier !== 'optimal', 'set, no bet: checking is not optimal');
  const bet = grade('flop', 'raise', '8s 8d', 'Kh 8c 3d', { ...free, raiseTo: 600 });
  ok(bet.isCorrect && bet.rating.tier === 'optimal', 'set, no bet: betting is optimal');
  // One pair still checks for free.
  const one = grade('flop', 'check', 'Kc 9d', 'Kh 8c 3d', free);
  ok(one.isCorrect, 'one pair, no bet: checking is still fine');
}

// ── B3. Folding a draw that has the odds isn't "Optimal" ─────────────────────
{
  const g = grade('flop', 'fold', 'Ah 5h', 'Kh 8h 2c', { pot: 1000, toCall: 100 });
  ok(!g.isCorrect && g.rating.tier !== 'optimal', `flush draw folded with the odds: not optimal (${g.rating.tier}, ${g.evDelta})`);
  ok(/odds to call/.test(g.shortFeedback), 'flush draw folded with the odds: text says you had the odds');
  // A bigger pot loses more, never less (the old -0.1/-0.25 floor wasn't monotonic).
  const big = grade('flop', 'fold', 'Ah 5h', 'Kh 8h 2c', { pot: 20000, toCall: 2000 });
  ok(big.evDelta <= g.evDelta && big.rating.tier === 'mistake', `bigger pot, bigger loss (${big.evDelta} vs ${g.evDelta})`);
  // Folding when the check is free is never optimal either.
  const nb = grade('turn', 'fold', '4c 2d', 'Kh 9s 7c Jd', free);
  ok(!nb.isCorrect && nb.rating.tier !== 'optimal', 'folding air with no bet: not optimal');
}

// ── B4. Air facing a tiny bet: text and grade agree, price considered ────────
{
  const call = grade('flop', 'call', '4c 2d', 'Kh 9s 7c', { pot: 1000, toCall: 50 });
  ok(call.isCorrect && call.rating.tier === 'optimal', 'air vs a 5% bet: calling is right');
  ok(!/losing play|strong enough to raise/.test(allText(call)), 'air vs a 5% bet: no "losing play" or "strong enough to raise" text');
  const fold = grade('flop', 'fold', '4c 2d', 'Kh 9s 7c', { pot: 1000, toCall: 50 });
  ok(!fold.isCorrect && !/^Correct fold/.test(fold.feedback), 'air vs a 5% bet: folding isn\'t called "Correct fold"');
  // A real bet: fold, and calling says it loses (not "strong enough to raise").
  const big = grade('flop', 'call', '4c 2d', 'Kh 9s 7c', { pot: 1000, toCall: 600 });
  ok(!big.isCorrect && big.correctActions.join() === 'fold' && /losing/.test(big.feedback) && !/strong enough to raise/.test(big.shortFeedback),
    'air vs a real bet: fold, and the call text agrees');
}

// ── B5. Straight draws: one-ended draws and board-only draws ─────────────────
{
  const d = (h, b) => countDraws(cs(h), cs(b));
  const jqka = d('Jc Qd', 'Kh As 3c');
  ok(jqka.outs === 4 && jqka.draws.join() === 'gutshot straight draw', `J-Q-K-A: 4 outs, one-ended (${JSON.stringify(jqka)})`);
  const a234 = d('Ac 2d', '3h 4s 9c');
  ok(a234.outs === 4 && a234.draws.join() === 'gutshot straight draw', `A-2-3-4: 4 outs, one-ended (${JSON.stringify(a234)})`);
  const oe = d('Tc Jd', 'Qh Ks 3c');
  ok(oe.outs === 8 && oe.draws.join() === 'open-ended straight draw', 'T-J-Q-K: open-ended (9 or A)');
  const wheel = d('2c 3d', '4h 5s Kc');
  ok(wheel.outs === 8 && wheel.draws.join() === 'open-ended straight draw', '2-3-4-5: open-ended (A or 6)');
  const dg = d('9c 7d', '6h 5s 3c');
  ok(dg.outs === 8 && /double gutshot/.test(dg.draws.join()), '9-7-6-5-3: a double gutshot, 8 outs');
  const boardStraight = d('2c 2d', '5h 6s 7c 8d');
  ok(boardStraight.outs === 0 && !boardStraight.draws.length, '5-6-7-8 on the board: the straight draw is the board\'s, not yours');
  const boardFlush = d('2c 3d', '5h 9h Jh Kh');
  ok(boardFlush.outs === 0 && !boardFlush.draws.length, 'four hearts on the board, none in hand: no flush draw of yours');
  ok(d('Ah 2h', 'Kh 8h 7c').draws.includes('flush draw'), 'a flush draw using your cards still counts');
}

// ── B6. Kickers count: overcards on a paired board aren't playing the board ──
{
  const g = grade('flop', 'call', 'Ac Kd', '7h 7s 2c', { pot: 1000, toCall: 500 });
  ok(!g.handInfo.playsBoard && g.handInfo.kickersOnly, 'A-K on 7-7-2: not playing the board (the kickers play)');
  ok(!/at least the same hand/.test(g.feedback) && /on the board for everyone/.test(g.feedback), 'A-K on 7-7-2: text doesn\'t say the opponent has at least the same hand');
  // On a five-card board where the hole cards don't play, it is the board's.
  const pb = grade('river', 'fold', '3c 2d', '7h 7s Kc Qd Jh', { pot: 1000, toCall: 500 });
  ok(pb.handInfo.playsBoard, '3-2 on 7-7-K-Q-J: plays the board');
  const kk = grade('river', 'fold', 'Ac 2d', '7h 7s Kc Qd Jh', { pot: 1000, toCall: 500 });
  ok(!kk.handInfo.playsBoard && kk.handInfo.kickersOnly, 'A-2 on 7-7-K-Q-J: the ace plays, not the board');
}

// ── B7. Board trips don't override a real hand of your own ───────────────────
{
  const fh = grade('turn', 'check', 'Kc 2d', '7h 7s 7c Kd', free);
  ok(/full house/i.test(fh.feedback) && !/kicker battle/i.test(fh.feedback), 'K-2 on 7-7-7-K: graded as a full house, not a kicker battle');
  ok(!fh.isCorrect && fh.rating.tier !== 'optimal', 'K-2 on 7-7-7-K: checking a full house isn\'t optimal');
  const q = grade('turn', 'raise', '7d 2d', '7h 7s 7c Kd', { ...free, raiseTo: 700 });
  ok(q.isCorrect && /Four of a Kind/i.test(q.feedback), '7-2 on 7-7-7-K: four of a kind');
  const pbfh = grade('river', 'fold', 'Kc Qd', '7h 7s 7c 2d 2h', { pot: 1000, toCall: 500 });
  ok(pbfh.handInfo.playsBoard && !/kicker battle/i.test(pbfh.feedback), 'K-Q on 7-7-7-2-2: the full house is the board\'s (kickers don\'t matter)');
  // Plain board trips is still a kicker battle.
  const kb = grade('turn', 'call', 'Ac Qd', '7h 7s 7c Kd', { pot: 1000, toCall: 500 });
  ok(/kicker battle/i.test(kb.feedback), 'A-Q on 7-7-7-K: still a kicker battle');
}

// ── B8. The big blind's free check says it's free ────────────────────────────
{
  const bb = { pot: 2000, toCall: 0 };
  const sp = grade('preflop', 'check', '5s 5d', null, bb, 'BB');
  ok(sp.isCorrect && /option/i.test(sp.feedback) && /free/i.test(sp.feedback) && !/At least call/i.test(sp.feedback), 'BB 55 checks: text says checking the option is free');
  ok(!/^Calling/.test(sp.shortFeedback) && /free/i.test(sp.shortFeedback), 'BB 55 checks: short text is about the free check, not a call');
  const md = grade('preflop', 'check', 'Ah Td', null, bb, 'BB');
  ok(md.isCorrect && !/deserves at least a call|Don't passively check/.test(md.feedback), 'BB A-T checks: no "deserves at least a call"');
  const aa = grade('preflop', 'check', 'As Ad', null, bb, 'BB');
  ok(!aa.isCorrect && /free/i.test(aa.feedback) && /raise/i.test(aa.shortFeedback) && !/Slightly off the optimal/.test(aa.shortFeedback), 'BB AA checks: text says raise, though the check is free');
}

// ── B9. River advice doesn't talk about cards to come ────────────────────────
{
  const p = grade('river', 'call', 'Kc 9d', 'Kh 8h 3c 2s Jd', { pot: 1000, toCall: 500 });
  ok(!/draws? (are|is) live|draw|next card|free card/i.test(allText(p)), `river one pair on a two-tone board: no draws (${p.feedback})`);
  const tp = grade('river', 'raise', 'Kc 8d', 'Kh 8h 3c 2s Jd', { ...free, raiseTo: 600 });
  ok(!/outdraw|draws/i.test(tp.feedback), 'river two pair: no "draws that could outdraw you"');
  const fl = grade('river', 'call', 'Kc 9d', 'Kh 8h 3h 2s Jd', { pot: 1000, toCall: 500 });
  ok(/flush is possible/i.test(fl.feedback) && !/draws/i.test(fl.feedback), 'river with three hearts: names the possible flush, not draws');
  const st = grade('river', 'check', '9c Td', '6h 7h 8c 2s Kd', free);
  ok(!/flush/i.test(st.feedback), 'river straight on a two-tone board: no flush warning');
  const st3 = grade('flop', 'raise', '9c Td', '6h 7h 8c', { ...free, raiseTo: 600 });
  ok(!/flush is possible/i.test(st3.feedback), 'flop straight on a two-tone board: a flush draw, not "a flush is possible"');
}

// ── A bet with no bet to face isn't called a raise ────────────────────────────
{
  // A pair of sevens bets the river after a check (found playing the preview).
  const g = grade('river', 'raise', '7h 3s', '8h 9s 2h 7c Kh', { pot: 10500, toCall: 0 });
  if (!g.isCorrect) {
    ok(!/raising/i.test(g.shortFeedback) && !/\bcall\b/i.test(g.shortFeedback), `river bet, no bet to face: text says betting and check (${g.shortFeedback})`);
  } else ok(true, 'river bet graded correct');
  const r = grade('river', 'raise', '7h 3s', '8h 9s 2h 7c Kh', { pot: 10500, toCall: 5000 });
  if (!r.isCorrect) ok(!/call or check/.test(r.shortFeedback), `river raise vs a bet: no "call or check" (${r.shortFeedback})`);
}

// ── B10. The replay gives back an uncalled bet ───────────────────────────────
{
  const C = s => cs(s);
  const r = initHandRecord({
    handNum: 2, timestamp: 0, playerPosition: 'SB', blinds: { sb: 500, bb: 1000 },
    startingStacks: { player: 80000, bots: [{ id: 0, name: 'Alex', chips: 1000000, position: 'BB' }] },
    playerHoleCards: C('Ah Qh'),
  });
  recordAction(r, { actor: 'player', action: 'blind', amount: 500, street: 'preflop' });
  recordAction(r, { actor: '0', action: 'blind', amount: 1000, street: 'preflop' });
  recordAction(r, { actor: 'player', action: 'call', amount: 500, street: 'preflop' });
  recordAction(r, { actor: '0', action: 'raise', amount: 299000, street: 'preflop' });
  recordAction(r, { actor: 'player', action: 'all-in', amount: 79000, street: 'preflop' });
  // The table returned Alex's uncalled 220,000; the pot was 160,000 and you won it.
  finalizeHandRecord(r, { pot: 160000, won: true, message: 'You win!', playerNet: 80000, handName: 'Pair',
    board: C('Ac 8d 3s 2c Jh'), revealedBots: [{ id: 0, holeCards: C('Kc Kd') }],
    endStacks: { player: 160000, bots: [{ id: 0, chips: 920000 }] } });
  const f = buildReplay(r);
  const back = f.find(x => x.kind === 'return');
  ok(back && back.actor === '0' && back.amount === 220000, `uncalled 220,000 goes back to Alex (${back && back.amount})`);
  ok(back && back.pot === 160000 && back.seats.find(s => s.id === '0').stack === 920000, 'after the return: pot 160,000, Alex has 920,000');
  ok(back && /goes back to Alex/.test(back.text), `return frame text ("${back && back.text}")`);
  const flop = f.find(x => x.kind === 'street' && x.street === 'flop');
  ok(flop && flop.pot === 160000 && f.indexOf(back) < f.indexOf(flop), 'the run-out shows the pot the hand was played for');
  const res = f[f.length - 1];
  ok(res.pot === 160000 && res.showdown, 'result pot matches the replay pot');

  // Your raise over a short all-in comes back to you.
  const r2 = initHandRecord({
    handNum: 3, timestamp: 0, playerPosition: 'BTN', blinds: { sb: 500, bb: 1000 },
    startingStacks: { player: 100000, bots: [{ id: 0, name: 'Alex', chips: 5000, position: 'BB' }] },
    playerHoleCards: C('Ah Qh'),
  });
  recordAction(r2, { actor: 'player', action: 'blind', amount: 500, street: 'preflop' });
  recordAction(r2, { actor: '0', action: 'blind', amount: 1000, street: 'preflop' });
  recordAction(r2, { actor: 'player', action: 'raise', amount: 2500, street: 'preflop' });
  recordAction(r2, { actor: '0', action: 'all-in', amount: 4000, street: 'preflop' });
  recordAction(r2, { actor: 'player', action: 'raise', amount: 17000, street: 'preflop' }); // to 20,000
  const f2 = buildReplay(r2);
  const b2 = f2.find(x => x.kind === 'return');
  ok(b2 && b2.actor === 'player' && b2.amount === 15000 && /back to you/.test(b2.text), 'your raise over a 5,000 all-in: 15,000 comes back to you');
  ok(b2 && b2.seats[0].stack === 95000 && b2.pot === 10000, 'after the return: you have 95,000, pot 10,000');
  // Everyone folds to a bet: nothing extra (the record's pot already includes it).
  const r3 = initHandRecord({
    handNum: 4, timestamp: 0, playerPosition: 'BTN', blinds: { sb: 500, bb: 1000 },
    startingStacks: { player: 100000, bots: [{ id: 0, name: 'Alex', chips: 100000, position: 'BB' }] },
    playerHoleCards: C('Ah Qh'),
  });
  recordAction(r3, { actor: 'player', action: 'blind', amount: 500, street: 'preflop' });
  recordAction(r3, { actor: '0', action: 'blind', amount: 1000, street: 'preflop' });
  recordAction(r3, { actor: 'player', action: 'raise', amount: 2500, street: 'preflop' });
  recordAction(r3, { actor: '0', action: 'fold', amount: 0, street: 'preflop' });
  ok(!buildReplay(r3).some(x => x.kind === 'return'), 'everyone folded: no return frame');
}

// ── B12. History line: "raise to" the total ──────────────────────────────────
{
  const panel = src('components/botpractice/HandHistoryPanel.jsx');
  ok(/raise\$\{isPlayer \? '' : 's'\} to \$\{fmt\(to \?\? amount\)\}/.test(panel), 'history: a raise reads "raises to $total"');
  ok(/actionText\(entry, record, totalsAfter\[i\]\)/.test(panel), 'history: the street total is passed to the line');
}

// ── B13. A hand you left isn't a "Showdown" ──────────────────────────────────
{
  const r = initHandRecord({
    handNum: 5, timestamp: 0, playerPosition: 'BTN', blinds: { sb: 500, bb: 1000 },
    startingStacks: { player: 100000, bots: [{ id: 0, name: 'Alex', chips: 100000, position: 'SB' }, { id: 1, name: 'Blake', chips: 100000, position: 'BB' }] },
    playerHoleCards: cs('Ah Qh'),
  });
  recordAction(r, { actor: '0', action: 'blind', amount: 500, street: 'preflop' });
  recordAction(r, { actor: '1', action: 'blind', amount: 1000, street: 'preflop' });
  recordAction(r, { actor: 'player', action: 'call', amount: 1000, street: 'preflop' });
  recordAction(r, { actor: '0', action: 'call', amount: 500, street: 'preflop' });
  recordAction(r, { actor: '1', action: 'check', amount: 0, street: 'preflop' });
  recordAction(r, { actor: 'player', action: 'fold', amount: 0, street: 'flop' }); // what Stand Up saves
  finalizeHandRecord(r, { pot: 3000, won: false, message: 'You left the table mid-hand (a fold).', playerNet: -1000,
    board: cs('Ac 8d 3s'), endStacks: { player: 99000, bots: [] } });
  const res = buildReplay(r).pop();
  ok(res.left === true && res.showdown === false, 'left mid-hand: no showdown, marked left');
  ok(Object.keys(res.shown).length === 0, 'left mid-hand: nobody\'s cards shown');
  r.result.message = 'You folded and left before the hand finished.';
  ok(buildReplay(r).pop().left === true, 'folded, then left: marked left');
  r.result.message = 'Blake wins!';
  ok(buildReplay(r).pop().left === false, 'a normal hand isn\'t marked left');
  const replayer = src('components/botpractice/HandReplayer.jsx');
  ok(/frame\.left \? 'You left' : frame\.showdown \? 'Showdown' : 'Hand over'/.test(replayer), 'replayer title says "You left" for a hand you left');
  const panel = src('components/botpractice/HandHistoryPanel.jsx');
  ok(/Left mid-hand/.test(panel), 'history row says "Left mid-hand"');
}

console.log(`\nbug-sweep-2-analysis: ${pass} passed, ${fail} failed`);
if (fail) { console.log('Failures:\n  ' + failures.join('\n  ')); process.exit(1); }
