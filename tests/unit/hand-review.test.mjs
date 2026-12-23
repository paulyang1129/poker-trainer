// Unit: reviewing a hand you typed in (src/engine/handReview.js) and counting
// a hand in chips (src/engine/spotBuilder.js moneyOf / setBlinds / sbSize).
//   • every one of your moves becomes a decision, cut back to the moment before it
//   • each decision is graded against the advisor's answer, and the totals add up
//   • equity against the cards they showed, street by street
//   • the Odds hand-off carries your cards, theirs, the board and the price
//   • chips: blinds like 1/2 and 2/5, typed amounts convert to big blinds and
//     back exactly, and changing the blinds keeps the chip amounts
import { buildSpot, defaultSetup, moneyOf, setBlinds, sbSize, describeMove, fmtChips } from '../../src/engine/spotBuilder.js';
import { heroDecisions, reviewHand, reviewSummary, equityByStreet, oddsHandoff, showdownOpponents, handTitle, decisionKey } from '../../src/engine/handReview.js';
import { adviseSpot } from '../../src/engine/spotAdvisor.js';

let pass = 0, fail = 0;
const ok = (cond, name) => { if (cond) { pass++; console.log(`  ok   ${name}`); } else { fail++; console.log(`  FAIL ${name}`); } };
const near = (a, b, eps = 1e-6) => Math.abs(a - b) <= eps;
const c = s => ({ rank: s[0], suit: s[1] });
const cards = str => str.split(' ').map(c);
const setup = (over = {}) => ({ ...defaultSetup(over.players ?? 6), ...over });
const F = pos => ({ pos, act: 'fold' });
const C = pos => ({ pos, act: 'call' });
const X = pos => ({ pos, act: 'check' });
const R = (pos, to) => ({ pos, act: 'raise', to });

// A six-handed hand: UTG opens, you call on the button, the blinds fold; UTG
// bets the flop, you raise, UTG calls; the turn checks through.
const played = () => setup({
  hero: 'BTN', heroCards: cards('Ks Kd'), board: cards('Kc 7d 2h 9s 3c'),
  actions: [R('UTG', 2.5), F('MP'), F('CO'), C('BTN'), F('SB'), F('BB'),
    R('UTG', 2), R('BTN', 7), C('UTG'),
    X('UTG'), X('BTN')],
});

// ── Decisions ──
{
  const s = played();
  const ds = heroDecisions(s);
  ok(ds.length === 3, `three decisions of yours (${ds.length})`);
  ok(ds.map(d => d.street).join() === 'preflop,flop,turn', 'on the streets they were made');
  ok(ds[0].spot.options.toCall === 2.5 && ds[0].move.act === 'call', 'first: facing 2.5 BB, you called');
  ok(ds[1].spot.toAct === 'BTN' && near(ds[1].spot.options.toCall, 2), 'second: facing the 2 BB flop bet');
  ok(ds[1].before.actions.length === 7, 'each decision is the hand cut back to just before it');
  ok(decisionKey(ds[0]) !== decisionKey(ds[1]), 'every decision has its own key');
  const again = heroDecisions({ ...s, oppCards: { UTG: cards('Ah Ad') } });
  ok(decisionKey(again[1]) === decisionKey(ds[1]), 'their real cards don\'t change the answer\'s key');
}

// ── Grading ──
{
  const reviews = reviewHand(played(), { iterations: 1200 });
  ok(reviews.every(r => r.advice && r.grade), 'every decision gets an answer and a grade');
  const opt = act => reviews[1].advice.options.find(o => o.act === act);
  ok(opt('raise').value > opt('fold').value, 'top set on the flop: raising scores above folding');
  ok(reviews[1].grade.title && reviews[1].grade.text, `the flop raise is graded (${reviews[1].grade.tier})`);
  const sum = reviewSummary(reviews);
  ok(sum.decisions === 3 && sum.graded === 3 && sum.best + sum.close + sum.mistake === 3, 'the totals add up');
  // Fold the set instead: a mistake that costs big blinds, and the total counts it.
  const folded = setup({ ...played(), actions: [...played().actions.slice(0, 7), F('BTN')] });
  const r2 = reviewHand(folded, { iterations: 1200 });
  const last = r2[r2.length - 1];
  ok(last.grade.tier === 'mistake' && last.grade.loss > 1, `folding top set to a bet: mistake (${last.grade.loss?.toFixed(1)} BB)`);
  const s2 = reviewSummary(r2);
  ok(s2.mistake >= 1 && s2.lost >= last.grade.loss - 0.05, `big blinds given up counted (${s2.lost})`);
  // Same answer as asking the advisor directly at that moment.
  const direct = adviseSpot(heroDecisions(folded)[1].before, { iterations: 1200 });
  ok(direct.best.act === last.advice.best.act, 'the review asks the same advisor');
  // A decision on a street whose board isn't in yet can't be answered.
  const noFlop = setup({ ...played(), board: [null, null, null, null, null] });
  const r3 = reviewHand(noFlop, { iterations: 600 });
  ok(r3[0].grade && !r3[1].grade && /flop/.test(r3[1].blocker), 'missing flop cards: that decision waits for them');
}

// ── Against the cards they showed ──
{
  const s = { ...played(), oppCards: { UTG: cards('Ah Ad') } };
  const sp = buildSpot(s);
  ok(showdownOpponents(s, sp).join() === 'UTG', 'only UTG is still in at the end');
  ok(sp.street === 'river' && sp.toAct === 'UTG', 'the hand is on the river with UTG to act');
  const by = equityByStreet(s, sp, { iterations: 4000 });
  ok(by.map(x => x.street).join() === 'preflop,flop,turn,river', 'every street reached');
  ok(by[0].equity < 0.25, `kings against aces before the flop ≈ 18% (${by[0].equity.toFixed(3)})`);
  ok(by[1].equity > 0.9, `a set of kings on the flop (${by[1].equity.toFixed(3)})`);
  ok(by[3].equity === 1, 'the river: the set wins');
  ok(equityByStreet({ ...played(), oppCards: {} }).length === 0, 'no cards added: nothing to show');
  // Someone who folded preflop isn't counted on the flop.
  const s2 = { ...played(), oppCards: { UTG: cards('Ah Ad'), MP: cards('Qs Qh') } };
  const by2 = equityByStreet(s2, buildSpot(s2), { iterations: 2000 });
  ok(by2[0].against.join() === 'UTG,MP' || by2[0].against.sort().join() === 'MP,UTG', 'preflop: everyone dealt in counts');
  ok(by2[1].against.join() === 'UTG', 'flop: the player who folded is out');
}

// ── Odds hand-off ──
{
  const s = { ...played(), oppCards: { UTG: cards('Ah Ad') } };
  const d = heroDecisions(s)[1];
  const h = oddsHandoff(s, d.spot, ['UTG']);
  ok(h.players.length === 2 && h.players[1][0].rank === 'A', 'your hand and UTG\'s real cards');
  ok(h.board.filter(Boolean).length === 3 && h.board.length === 5, 'the flop, with turn and river empty');
  ok(near(h.pot, d.spot.pot) && near(h.toCall, 2), `the pot (${h.pot}) and the 2 BB call`);
  const h2 = oddsHandoff(played(), heroDecisions(played())[1].spot, ['UTG']);
  ok(h2.players[1].every(x => x === null), 'cards not added: any hand');
  ok(handTitle(played()) === 'K♠K♦ in the BTN · 6 players', 'a saved hand\'s title');
}

// ── Counting in chips ──
{
  const m0 = moneyOf(setup());
  ok(m0.text(2.5) === '2.5 BB' && m0.toBB('3') === 3, 'big blinds by default');
  const s = setup({ units: 'chips', blinds: { sb: 1, bb: 2 } });
  const m = moneyOf(s);
  ok(m.chips && m.fmt(7.5) === '15' && m.text(7.5) === '15', '1/2: 7.5 BB reads 15');
  ok(m.toBB(15) === 7.5 && m.fromBB(m.toBB(15)) === 15, 'typed 15 is 7.5 BB and back');
  ok(sbSize(s) === 0.5 && buildSpot(s).pot === 1.5, '1/2: the small blind is half');
  const s25 = setup({ units: 'chips', blinds: { sb: 2, bb: 5 } });
  ok(near(sbSize(s25), 0.4) && near(buildSpot(s25).pot, 1.4), '2/5: the small blind is 0.4 BB, the pot 7 chips');
  ok(moneyOf(s25).fmt(buildSpot(s25).pot) === '7', '… which reads 7');
  const s13 = setup({ units: 'chips', blinds: { sb: 1, bb: 3 }, actions: [] });
  const m13 = moneyOf(s13);
  const to = m13.toBB(10);
  const sp13 = buildSpot({ ...s13, actions: [R('UTG', to)] });
  ok(m13.fmt(sp13.players.find(p => p.pos === 'UTG').streetBet) === '10', '1/3: a raise to 10 reads 10, not 9.99');
  ok(describeMove(sp13.log[0], m13) === 'UTG raises to 10', 'the action reads in chips');
  // Changing the blinds keeps the chip amounts typed so far.
  const typed = setup({ units: 'chips', blinds: { sb: 1, bb: 2 }, stackBB: 100, stacks: { BTN: 50 }, actions: [R('UTG', 3)] });
  const moved = setBlinds(typed, { sb: 2, bb: 4 });
  const mm = moneyOf(moved);
  ok(mm.fmt(moved.stackBB) === '200' && mm.fmt(moved.stacks.BTN) === '100', 'stacks stay 200 and 100 chips');
  ok(mm.fmt(moved.actions[0].to) === '6', 'the raise stays 6 chips');
  ok(moved.stackBB === 50 && moved.actions[0].to === 1.5, 'so in big blinds they halve');
  ok(setBlinds(setup(), { sb: 5, bb: 10 }).stackBB === 100, 'counting in big blinds: the blinds don\'t move anything');
  ok(fmtChips(1234.5) === '1,234.5' && fmtChips(9.99996) === '10', 'chip amounts read cleanly');
  // A bad sb (bigger than the bb, or missing) falls back to half.
  ok(sbSize(setup({ units: 'chips', blinds: { sb: 9, bb: 2 } })) === 0.5, 'a small blind over the big blind falls back to half');
  // The advisor answers the same spot in chips and in big blinds.
  const bbHand = setup({ heroCards: cards('As Ah'), actions: [R('UTG', 2.5), F('MP'), F('CO')] });
  const chipHand = { ...bbHand, units: 'chips', blinds: { sb: 1, bb: 2 } };
  ok(adviseSpot(bbHand, { iterations: 600 }).best.act === adviseSpot(chipHand, { iterations: 600 }).best.act, 'same answer in chips');
}

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
