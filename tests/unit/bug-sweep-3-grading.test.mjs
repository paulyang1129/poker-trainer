// Unit: Bug sweep 3 — hand-decision grading and its advice text (B1–B15, B25).
// The grade and the text must agree, and the text must fit the spot: no "raise"
// when no bet is faced, no "call" or "fold to a bet" when there's nothing to
// call, no cards to come on the river, and one equity number per card.
// Run: node tests/unit/bug-sweep-3-grading.test.mjs
import { evaluateDecision } from '../../src/engine/decisionAnalyzer.js';
import { suggestBetSize } from '../../src/engine/betSizing.js';

let pass = 0, fail = 0;
const failures = [];
const ok = (cond, name) => {
  if (cond) { pass++; console.log(`  ok   ${name}`); } else { fail++; failures.push(name); console.log(`  FAIL ${name}`); }
};
const cs = s => s.split(' ').map(x => ({ rank: x[0], suit: x[1] }));
const grade = (street, action, hole, board, ctx, pos = 'BTN') =>
  evaluateDecision(street, action, cs(hole), board ? cs(board) : [], pos, ctx);
const allText = g => `${g.feedback} ${g.shortFeedback}`;
// Equity figures quoted as the player's equity (not the price needed).
const equityNumbers = t => new Set([...t
  .replace(/(needs?|needed|requires) (about )?\d+% equity|price \(\d+%\)|at \d+% needed|Pot odds: \d+%/g, '')
  .matchAll(/~(\d+)%|(\d+)% (?:draw )?equity|at (\d+)%|have (?:about )?(\d+)%/g)].map(m => m.slice(1).find(Boolean)));

// ── B1. A big draw with no bet can semi-bluff, and the text agrees ───────────
{
  const g = grade('flop', 'raise', '9h 8h', '7h 6c 2h', { pot: 6000, toCall: 0 });
  ok(g.correctActions.includes('raise') && g.correctActions.includes('check'), `B1: combo draw, no bet: check or bet (${g.correctActions})`);
  ok(g.isCorrect && g.rating.tier === 'optimal', `B1: the semi-bluff bet is optimal (${g.rating.tier})`);
  ok(/can work/.test(g.feedback) && !/instead/.test(g.shortFeedback), 'B1: long and short text agree with the grade');
  ok(g.sizing && /Semi-bluff/.test(g.sizing.why), 'B1: a semi-bluff sizing tip is shown');
  const weak = grade('flop', 'raise', '9c 6d', 'Th 8c 2s', { pot: 6000, toCall: 0 });
  ok(!weak.correctActions.includes('raise') && /Don't bet/.test(weak.feedback) && /check/.test(weak.feedback), `B1: a small draw's bet says "Don't bet … check" (${weak.feedback.slice(-120)})`);
  const steep = grade('flop', 'raise', '9h 8h', '7h 6c 2h', { pot: 1000, toCall: 10000 });
  ok(!steep.correctActions.includes('raise') && !/can work/.test(steep.feedback), 'B1: a draw facing a huge bet: no "semi-bluff can work"');
}

// ── B2. Check is never a right play facing a bet ─────────────────────────────
{
  const a = grade('flop', 'fold', 'Jc 4s', '5h 8d Jd', { pot: 4000, toCall: 4000 });
  ok(!a.correctActions.includes('check'), `B2: one pair facing a pot bet: no check (${a.correctActions})`);
  const b = grade('river', 'fold', '8c 9d', '3c Qs Qc 7c Qh', { pot: 19000, toCall: 38000 });
  ok(!b.correctActions.includes('check'), `B2: board trips facing a bet: no check (${b.correctActions})`);
  const q = grade('turn', 'call', 'Ah 3d', '7s 7h 7d 7c', { pot: 5000, toCall: 2500 });
  ok(!q.correctActions.includes('check'), `B2: board quads facing a bet: no check (${q.correctActions})`);
}

// ── B3. Board-trips kicker battle with a medium kicker follows the price ─────
{
  const fold = grade('river', 'fold', '8c 9d', '3c Qs Qc 7c Qh', { pot: 19000, toCall: 38000 });
  ok(fold.isCorrect && fold.correctActions.includes('fold'), `B3: medium kicker vs 2x pot: fold is right (${fold.correctActions})`);
  ok(/Folding is fine/.test(fold.feedback) && !/too strong to fold|call or raise/.test(allText(fold)), 'B3: fold text agrees (no "too strong to fold")');
  const call = grade('river', 'call', '8c 9d', '3c Qs Qc 7c Qh', { pot: 19000, toCall: 38000 });
  ok(!call.isCorrect && /losing play/.test(call.feedback), `B3: the steep call is wrong and says so (${call.rating.tier})`);
  const raise = grade('river', 'raise', '8c 9d', '3c Qs Qc 7c Qh', { pot: 19000, toCall: 38000 });
  ok(/Fold instead\./.test(raise.feedback) && !/check/i.test(raise.feedback), 'B3: raise text says fold, not "call or check"');
  const cheap = grade('river', 'call', '8c 9d', '3c Qs Qc 7c Qh', { pot: 19000, toCall: 3000 });
  ok(cheap.isCorrect && cheap.correctActions.includes('call'), `B3: medium kicker vs a small bet: call (${cheap.correctActions})`);
}

// ── B4. Two pair on a paired board facing a bet is priced ────────────────────
{
  const r = grade('flop', 'raise', 'Ks Qd', 'Kh 8c 8d', { pot: 6000, toCall: 3000 });
  ok(!r.correctActions.includes('raise') && !r.isCorrect, `B4a: raising two pair on a paired board isn't right (${r.correctActions})`);
  ok(!/optimal/.test(r.shortFeedback), 'B4a: short text no longer calls the raise optimal');
  const c = grade('flop', 'call', 'Ks Qd', 'Kh 8c 8d', { pot: 6000, toCall: 3000 });
  ok(c.isCorrect && /Calling is right on this paired board/.test(c.feedback) && !/worth raising/.test(c.feedback), 'B4a: the call text says calling is right');
  const f = grade('river', 'fold', '5h 3s', 'Ad Jh Qd 3c Qc', { pot: 16000, toCall: 1600 });
  ok(!f.isCorrect && f.correctActions.includes('call'), `B4b: 39% equity vs 9% needed: fold isn't right (${f.correctActions})`);
  ok(!/correct to fold/.test(f.shortFeedback), 'B4b: short text no longer says "correct to fold"');
  const steep = grade('river', 'fold', '5h 3s', 'Ad Jh Qd 3c Qc', { pot: 4000, toCall: 12000 });
  ok(steep.isCorrect && /Folding two pair .* is fine/.test(steep.feedback), 'B4b: two pair vs a 3x pot bet on a paired board: fold is fine');
}

// ── B5. No "raise" wording when no bet is faced ──────────────────────────────
{
  const g = grade('turn', 'raise', '6c 2h', '6h Qs 2s 9d', { pot: 7000, toCall: 0 });
  ok(g.isCorrect && !/\b[Rr]ais(e|ing)\b/.test(allText(g)), `B5: two pair bet: no raise wording (${allText(g)})`);
  ok(/bet/.test(g.shortFeedback), 'B5: the short text says bet');
  for (const [h, b] of [['Ah Kh', 'Qh 7h 2h'], ['9c 8d', 'Tc 7h 6s'], ['7c 7d', '7h Ks 2s'], ['Kc Kd', 'Kh 7s 7d'], ['5c 4d', 'Ah Kc 9d']]) {
    const x = grade('flop', 'raise', h, b, { pot: 5000, toCall: 0 });
    const t = allText(x).replace(/[Bb]et or raise|[Rr]aise or (at minimum )?bet/g, '');
    ok(!/\b[Rr]ais(e|es|ing)\b/.test(t), `B5: ${h} on ${b}, no bet: no raise wording`);
  }
}

// ── B6. A close call isn't called "correct" when equity is below the price ───
{
  const g = grade('turn', 'call', '9s Kh', 'Qs 7c As 7s', { pot: 6000, toCall: 1500 });
  ok(!/calling is correct|Good call/.test(g.shortFeedback), `B6: 16% vs 20%: no "calling is correct" (${g.shortFeedback})`);
  ok(/Close/.test(g.shortFeedback), 'B6: short text says it is close');
}

// ── B7. One equity number per card ───────────────────────────────────────────
{
  const g = grade('turn', 'fold', 'Td 6d', '3h 9s Ks 7c', { pot: 18000, toCall: 1800 });
  const nums = equityNumbers(allText(g));
  ok(nums.size === 1, `B7: gutshot facing a small bet: one equity figure (${[...nums]})`);
  ok(!/draw equity exceeds/.test(g.feedback) && /beats the 9%/.test(g.feedback), 'B7: "beats the 9% the price needs" replaces the wrong claim');
  const combo = grade('flop', 'call', '9h 8h', '7h 6c 2h', { pot: 6000, toCall: 2000 });
  ok(equityNumbers(allText(combo)).size === 1, `B7: combo draw: short and long show the same figure (${[...equityNumbers(allText(combo))]})`);
  const pairDraw = grade('flop', 'call', 'Ah 5h', 'Ac 9h 2h', { pot: 6000, toCall: 2000 });
  ok(equityNumbers(allText(pairDraw)).size === 1, `B7: pair plus draw: one equity figure (${[...equityNumbers(allText(pairDraw))]})`);
}

// ── B8. The free-card text reads the right way round ─────────────────────────
{
  const g = grade('flop', 'check', '9h 8h', '7h 6c 2h', { pot: 6000, toCall: 0 });
  ok(!/you need >/.test(g.feedback) && /price needs less than your ~\d+%/.test(g.feedback), `B8: "calling is right when the price needs less than your ~X%" (${g.feedback.slice(-100)})`);
}

// ── B9. No fold-to-a-bet advice when nothing is to call ──────────────────────
{
  const g = grade('turn', 'fold', '6s 2s', '4h 4d 4c Ad', { pot: 5000, toCall: 0 });
  ok(/Never fold when you can check for free/.test(g.feedback) && /Never fold when you can check for free/.test(g.shortFeedback), 'B9: board trips, no bet: both texts say never fold for free');
  ok(!/folding to a bet|pot odds|too strong to fold/i.test(allText(g)), 'B9: no price talk or "too strong to fold"');
  const m = grade('turn', 'fold', '9s 2s', '4h 4d 4c 3d', { pot: 5000, toCall: 0 });
  ok(!/call or raise/.test(m.feedback), 'B9: medium kicker, no bet: no "call or raise"');
  const p = grade('preflop', 'fold', '2s 2h', null, { pot: 2000, toCall: 0 }, 'BB');
  ok(/Never fold when you can check for free/.test(p.feedback) && !/price is small|facing a large raise/.test(p.feedback), `B9: preflop BB free option fold (${p.feedback})`);
  for (const h of ['As Ah', '7s 7h', 'Ts 9s']) {
    const x = grade('preflop', 'fold', h, null, { pot: 2000, toCall: 0 }, 'BB');
    ok(/Never fold when you can check for free/.test(x.feedback) && /check for free/.test(x.shortFeedback), `B9: preflop free fold with ${h}: never fold for free`);
  }
}

// ── B10. Board trips or quads where the hole cards don't play ────────────────
{
  const a = grade('river', 'call', '9h 2d', 'Qs Qh Qd Ac Kd', { pot: 10000, toCall: 5000 });
  ok(a.handInfo.playsBoard && !/kicker is medium/.test(a.feedback), 'B10a: Q-Q-Q-A-K with 9-2: playing the board, not a kicker battle');
  ok(!a.isCorrect && a.correctActions.includes('fold'), `B10a: calling a half-pot bet to split at best is wrong (${a.correctActions})`);
  const b = grade('river', 'raise', '3h 2d', '7s 7h 7d 7c Kd', { pot: 10000, toCall: 0 });
  ok(b.handInfo.playsBoard && !b.correctActions.includes('raise'), `B10b: 7777K with 3-2: playing the board, no bet (${b.correctActions})`);
  ok(!/Your kicker is 3|maximum value/.test(allText(b)) && !b.sizing, 'B10b: no kicker talk or sizing');
  ok(/makes four of a kind/.test(b.feedback) && !/a four of a kind/.test(b.feedback), 'B10: "makes four of a kind", not "a four of a kind"');
  const live = grade('river', 'call', 'Ah 2d', '7s 7h 7d 7c Kd', { pot: 10000, toCall: 5000 });
  ok(!live.handInfo.playsBoard && /kicker battle/.test(live.feedback), 'B10: an Ace kicker on 7777K still plays');
  const turn = grade('turn', 'call', '3h 2d', '7s 7h 7d 7c', { pot: 10000, toCall: 5000 });
  ok(!turn.handInfo.playsBoard, 'B10: board quads before the river is still a kicker battle');
}

// ── B11. Weak-kicker text names only the side cards above the kicker ─────────
{
  const g = grade('flop', 'check', '8h 7h', '2s 2c 2d', { pot: 5000, toCall: 0 });
  ok(!/\(\)/.test(g.feedback) && !/side cards/.test(g.feedback), `B11: 2-2-2 flop: no empty side cards (${g.feedback})`);
  const s = grade('turn', 'check', '6s 2s', '4h 4d 4c Ad', { pot: 5000, toCall: 0 });
  ok(/board's Ace plays above it/.test(s.feedback), 'B11: names the Ace that plays above a 6 kicker');
  const low = grade('turn', 'check', '8s 2s', '4h 4d 4c 3d', { pot: 5000, toCall: 0 });
  ok(!/board's 3/.test(low.feedback), 'B11: a side card below the kicker is not named');
}

// ── B12. River sizing doesn't talk about draws ───────────────────────────────
{
  const g = grade('river', 'raise', 'Ah Kh', 'Ad Kc 7h 2s 9d', { pot: 10000, toCall: 5000, tableBet: 5000 });
  ok(g.sizing && !/draws|chasing|flush or straight/.test(g.sizing.why), `B12: river raise sizing (${g.sizing?.why})`);
  const s = suggestBetSize({ street: 'river', pot: 10000, score: 2, isWet: true });
  ok(!/outdrawn|protection/.test(s.why), `B12: river two-pair bet sizing (${s.why})`);
  const r = suggestBetSize({ street: 'river', pot: 10000, tableBet: 3000, score: 3, isWet: true });
  ok(r.label === '2.5× their bet' && /river/.test(r.why), `B12: river raise is 2.5× (${r.label})`);
  const t = suggestBetSize({ street: 'turn', pot: 10000, tableBet: 3000, score: 3, isWet: true });
  ok(t.label === '3× their bet', 'B12: a wet turn still raises 3×');
}

// ── B13. An overpair or top pair can bet for value ───────────────────────────
{
  const g = grade('flop', 'raise', 'Ah Ad', 'Kh 7c 2d', { pot: 10000, toCall: 0 });
  ok(g.isCorrect && g.rating.tier === 'optimal', `B13: AA on K-7-2, bet: optimal (${g.correctActions})`);
  ok(/for value/.test(g.feedback) && !/over-aggressive|instead/.test(allText(g)), 'B13: the text praises the value bet');
  const top = grade('flop', 'raise', 'Kc Qd', 'Kh 7c 2d', { pot: 10000, toCall: 0 });
  ok(top.isCorrect, 'B13: top pair can bet for value too');
  const chk = grade('flop', 'check', 'Ah Ad', 'Kh 7c 2d', { pot: 10000, toCall: 0 });
  ok(chk.isCorrect, 'B13: checking an overpair is still fine');
  const mid = grade('flop', 'raise', '7s 6s', 'Kh 7c 2d', { pot: 10000, toCall: 0 });
  ok(!mid.isCorrect && mid.correctActions.join() === 'check', `B13: middle pair still checks (${mid.correctActions})`);
}

// ── B14. Playing-the-board fold text with no draw ────────────────────────────
{
  const g = grade('river', 'fold', '3h 2d', '5s 6h 7d 8c 9d', { pot: 10000, toCall: 1000 });
  ok(!/Your draw/.test(g.feedback) && /split is worth the call/.test(g.feedback), `B14: no draw mentioned (${g.feedback.slice(-90)})`);
}

// ── B15. The big blind calling a raise isn't "limping" ───────────────────────
{
  const g = grade('preflop', 'call', '8s 8h', null, { pot: 3500, toCall: 2000, tableBet: 3000 }, 'BB');
  ok(!/limp/i.test(allText(g)) && /re-rais/.test(allText(g)), `B15: BB facing a raise: flat-call, not limp (${g.shortFeedback})`);
  const aa = grade('preflop', 'call', 'As Ah', null, { pot: 3500, toCall: 2000, tableBet: 3000 }, 'BB');
  ok(!/limp/i.test(allText(aa)), 'B15: AA facing a raise: no limp wording');
  const limp = grade('preflop', 'call', 'As Ah', null, { pot: 1500, toCall: 500, tableBet: 1000 }, 'BTN');
  ok(/limp/i.test(allText(limp)), 'B15: completing the small blind is still a limp');
  const free = grade('preflop', 'raise', '2s 2h', null, { pot: 2000, toCall: 0 }, 'BB');
  ok(!/\b[Cc]all/.test(allText(free)), `B15: BB free option raise with 22: no call wording (${free.shortFeedback})`);
}

// ── B25. "Price is too steep" never sits beside a grade that keeps the hand ───
{
  const g = grade('turn', 'call', '3s 8c', '4d 9h 8s 8d', { pot: 8000, toCall: 8000 });
  ok(g.isCorrect && !/too steep/.test(g.feedback), `B25: trips on a paired board vs a pot bet (${g.feedback.slice(-120)})`);
  const s = grade('river', 'call', '2h 4s', '6c 7c 7h 8h 5c', { pot: 2000, toCall: 4000 });
  ok(s.isCorrect && !/too steep|Good call/.test(allText(s)) && /too strong to fold/.test(allText(s)), 'B25: a straight vs a 2x pot bet: "too strong to fold"');
  const d = grade('flop', 'call', '6d Js', '4h 8c 5s', { pot: 17000, toCall: 8500 });
  ok(!d.isCorrect && /too steep/.test(d.feedback), 'B25: a priced hand (gutshot) still says "price is too steep"');
}

// ── Sweep: the rules hold over many random spots ─────────────────────────────
{
  const R = '23456789TJQKA', S = 'shdc';
  let seed = 31337; const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
  const bad = {};
  const note = (k, ex) => { bad[k] ??= ex; };
  for (let i = 0; i < 4000; i++) {
    const d = []; for (const r of R) for (const s of S) d.push(r + s);
    for (let j = d.length - 1; j > 0; j--) { const k = Math.floor(rnd() * (j + 1)); [d[j], d[k]] = [d[k], d[j]]; }
    const n = [3, 4, 5][i % 3], street = { 3: 'flop', 4: 'turn', 5: 'river' }[n];
    const hole = d.slice(0, 2).join(' '), board = d.slice(2, 2 + n).join(' ');
    const facing = rnd() < 0.5, pot = 1000 * (2 + Math.floor(rnd() * 20));
    const toCall = facing ? Math.round(pot * [0.1, 0.25, 0.5, 1, 2][Math.floor(rnd() * 5)]) : 0;
    for (const a of facing ? ['fold', 'call', 'raise'] : ['fold', 'check', 'raise']) {
      const g = grade(street, a, hole, board, { pot, toCall, tableBet: toCall });
      const t = allText(g), ex = `${street} ${a} ${hole} | ${board} toCall=${toCall}: ${t}`;
      if (facing && g.correctActions.includes('check')) note('check listed facing a bet', ex);
      if (!facing && g.correctActions.some(x => x === 'fold' || x === 'call')) note('fold or call listed with no bet', ex);
      if (g.isCorrect !== (g.rating.tier === 'optimal')) note('grade and rating disagree', ex);
      if (!facing && /\b[Rr]ais(e|es|ing)\b/.test(t.replace(/[Bb]et or raise|[Rr]aise or (at minimum )?bet/g, ''))) note('raise wording with no bet', ex);
      if (!facing && /(?<!check-)fold(ing)? to a bet|pot odds|price is (small|steep)/i.test(t)) note('price talk with no bet', ex);
      if (street === 'river' && /free card|outs\b|draw equity|to come|chasing|outdraw|charge/i.test(`${t} ${g.sizing?.why ?? ''}`)) note('future cards on the river', ex);
      if (equityNumbers(t).size > 1) note('more than one equity number', ex);
      if (g.isCorrect && /instead\b|losing (play|call|bluff)|over-aggressive|too expensive|serious error|Never fold/.test(t)) note('right play, text says wrong', ex);
      if (/undefined|NaN|null|\(\)|\s\s|\s\./.test(t)) note('broken text', ex);
    }
  }
  const kinds = Object.keys(bad);
  ok(kinds.length === 0, `sweep: 4,000 random spots break no rule${kinds.length ? ` — ${kinds.map(k => `${k}: ${bad[k]}`).join(' || ')}` : ''}`);
}

console.log(`\nbug-sweep-3-grading: ${pass} passed, ${fail} failed`);
if (fail) { console.log('Failures:\n  ' + failures.join('\n  ')); process.exit(1); }
