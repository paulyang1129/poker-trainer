// Unit: fixes from the Dec 23 bug hunt (advice text, money format).
// Run: node tests/unit/bug-hunt-dec23.test.mjs
import { evaluateDecision, countDraws } from '../../src/engine/decisionAnalyzer.js';
import { fmt } from '../../src/engine/gtoLogic.js';
import { MULTIWAY_SITUATIONS } from '../../src/engine/situationsMultiway.js';

let pass = 0, fail = 0;
const ok = (cond, name) => { if (cond) { pass++; console.log(`  ok   ${name}`); } else { fail++; console.log(`  FAIL ${name}`); } };
const c = s => ({ rank: s[0], suit: s[1] });
const grade = (street, action, hole, board, ctx, pos = 'BB') =>
  evaluateDecision(street, action, hole.map(c), board.map(c), pos, ctx);
const free = { pot: 20000, toCall: 0, tableBet: 0, stack: 80000 };
const allText = g => `${g.shortFeedback} ${g.feedback}`;

// ── 1. On the river there is no free card to see or give ─────────────────────
{
  // J9 on Q-8-3-5-7 checked to on the river: no pair, no draw left.
  const g = grade('river', 'check', ['Jd', '9s'], ['Qh', '8c', '3d', '5s', '7s'], free);
  ok(g.isCorrect, 'river J-high: checking is right');
  ok(!/free card/i.test(g.shortFeedback), 'river J-high check: no "free card" in the short advice');

  // The same hand on the turn may still talk about a free card.
  const t = grade('turn', 'check', ['Jd', '9s'], ['Qh', '8c', '3d', '5s'], free);
  ok(t.isCorrect, 'turn J-high: checking is right');

  // A strong hand checked on the river misses value; it doesn't "give a free card".
  const r = grade('river', 'check', ['Ah', 'Kd'], ['Ac', 'Kh', '7d', '2s', '9c'], free, 'BTN');
  ok(!/free card/i.test(allText(r)), 'river two pair check: advice doesn\'t mention a free card');

  // One pair folding with nothing to call on the river.
  const f = grade('river', 'fold', ['Qd', '9s'], ['Qh', '8c', '3d', '5s', '2c'], free);
  ok(!/free card/i.test(allText(f)), 'river one pair fold with no bet: advice doesn\'t mention a free card');
  ok(/showdown/i.test(allText(f)), 'river one pair fold with no bet: advice says check to the showdown');
}

// ── 2. King-queen on 10-6-2 has no straight draw, and the spot says so ───────
{
  const d = countDraws(['Ks', 'Qd'].map(c), ['Ts', '6c', '2d'].map(c));
  ok(!(d.draws || []).some(x => /straight/i.test(x)), 'KQ on T-6-2: no straight draw');
  const spot = MULTIWAY_SITUATIONS.find(s => s.id === 'mw-short-jam-flop');
  const kq = spot && spot.variants.find(v => v.hero === 'K:? Q:?');
  ok(kq && !/gutshot/i.test(kq.why), 'short-stack jam spot: KQ advice no longer claims a gutshot');
}

// ── 3. Money: a loss reads −$500, not $-500 ──────────────────────────────────
{
  ok(fmt(-500) === '−$500', 'fmt(-500) is −$500');
  ok(fmt(-1000) === '−$1,000', 'fmt(-1000) is −$1,000');
  ok(fmt(1500) === '$1,500', 'fmt(1500) is $1,500');
  ok(fmt(0) === '$0' && fmt(-0.2) === '$0', 'fmt(0) and a rounding to zero are $0');
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
