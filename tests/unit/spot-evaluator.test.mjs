// Unit: the Evaluator's hand builder and its advice.
//   src/engine/spotBuilder.js — replaying a hand set up by hand: blinds, antes,
//     who acts next, minimum raises, short all-ins that don't reopen the betting,
//     street changes, heads-up order, and chips that always add up (also over
//     thousands of random legal hands).
//   src/engine/spotAdvisor.js — the right move: obvious spots get the obvious
//     answer, the stacks, the number of players and the action change it, the
//     answer repeats for the same spot, and a player's own move is graded.
import {
  buildSpot, defaultSetup, preflopOrder, postflopOrder, positionsFor, validMoves, describeMove, POSITIONS,
} from '../../src/engine/spotBuilder.js';
import { adviseSpot, adviceBlocker, gradeMove, equityVsHands } from '../../src/engine/spotAdvisor.js';

let pass = 0, fail = 0;
const ok = (cond, name) => { if (cond) { pass++; console.log(`  ok   ${name}`); } else { fail++; console.log(`  FAIL ${name}`); } };
const near = (a, b, eps = 1e-6) => Math.abs(a - b) <= eps;
const c = s => ({ rank: s[0], suit: s[1] });
const cards = str => str.split(' ').map(c);
const setup = (over = {}) => ({ ...defaultSetup(over.players ?? 6), ...over });
const total = sp => sp.players.reduce((t, p) => t + p.stack, 0) + sp.pot;
const starts = sp => sp.players.reduce((t, p) => t + p.start, 0);
const F = pos => ({ pos, act: 'fold' });
const C = pos => ({ pos, act: 'call' });
const X = pos => ({ pos, act: 'check' });
const R = (pos, to) => ({ pos, act: 'raise', to });

// ── Seats and order ──
{
  ok(Object.keys(POSITIONS).length === 8, 'tables from 2 to 9 players');
  for (let n = 2; n <= 9; n++) {
    ok(positionsFor(n).length === n && new Set(positionsFor(n)).size === n, `${n} players: ${n} different seats`);
    ok(preflopOrder(n).length === n && preflopOrder(n)[n - 1] === 'BB', `${n} players: big blind acts last before the flop`);
    ok(postflopOrder(n)[n - 1] === 'BTN', `${n} players: button acts last after the flop`);
  }
  ok(preflopOrder(6).join() === 'UTG,MP,CO,BTN,SB,BB', '6-handed preflop order');
  ok(postflopOrder(2).join() === 'BB,BTN' && preflopOrder(2).join() === 'BTN,BB', 'heads-up: button first before the flop, last after');
}

// ── Blinds, antes and the first decision ──
{
  const sp = buildSpot(setup());
  ok(near(sp.pot, 1.5) && sp.toAct === 'UTG' && sp.street === 'preflop', '6-handed: 1.5 BB in, UTG to act');
  ok(sp.options.toCall === 1 && sp.options.minTo === 2 && near(sp.options.maxTo, 100), 'UTG: call 1, raise from 2 to 100');
  const an = buildSpot(setup({ ante: 0.1 }));
  ok(near(an.pot, 1.5 + 0.6), 'antes go in the pot');
  ok(near(an.players.find(p => p.pos === 'UTG').stack, 99.9), 'an ante comes off the stack');
  const hu = buildSpot(setup({ players: 2, hero: 'BTN' }));
  ok(hu.toAct === 'BTN' && near(hu.options.toCall, 0.5), 'heads-up: button (small blind) acts first, 0.5 to call');
  const shortBB = buildSpot(setup({ stacks: { BB: 0.6 } }));
  ok(shortBB.players.find(p => p.pos === 'BB').allIn && near(shortBB.pot, 1.1), 'a big blind shorter than the blind is all in');
}

// ── Folds, limps and the big blind's option ──
{
  const walk = buildSpot(setup({ actions: [F('UTG'), F('MP'), F('CO'), F('BTN'), F('SB')] }));
  ok(walk.done === 'folded' && walk.winner === 'BB' && walk.toAct === null, 'everyone folds: the big blind wins');
  const limp = setup({ actions: [C('UTG'), F('MP'), F('CO'), F('BTN'), C('SB')] });
  const l1 = buildSpot(limp);
  ok(l1.toAct === 'BB' && l1.options.canCheck && l1.options.canRaise, 'limped pot: big blind may check or raise');
  limp.actions.push(X('BB'));
  const l2 = buildSpot(limp);
  ok(l2.street === 'flop' && l2.toAct === 'SB' && near(l2.pot, 3) && l2.tableBet === 0, 'big blind checks: flop, small blind first, 3 BB pot');
  ok(l2.options.minTo === 1, 'flop: the smallest bet is one big blind');
  limp.actions.push(X('SB'), X('BB'), R('UTG', 2), C('SB'), F('BB'));
  const l3 = buildSpot(limp);
  ok(l3.street === 'turn' && near(l3.pot, 7) && l3.toAct === 'SB', 'flop bet and call: turn, 7 BB pot, small blind first');
  ok(describeMove(l3.log[l3.log.length - 3]) === 'UTG bets 2 BB', 'a first bet after the flop reads as a bet');
}

// ── Raises: sizes, re-opening, short all-ins ──
{
  const s = setup({ actions: [R('UTG', 3), F('MP'), F('CO'), R('BTN', 9), F('SB'), F('BB')] });
  const sp = buildSpot(s);
  ok(sp.toAct === 'UTG' && sp.options.toCall === 6 && sp.options.minTo === 15 && sp.options.canRaise, '3-bet to 9: UTG calls 6 or raises to at least 15');
  const bad = buildSpot(setup({ actions: [R('UTG', 3), R('MP', 4)] }));
  ok(bad.error && bad.valid === 1, 'a raise below the minimum is refused');
  const wrong = buildSpot(setup({ actions: [F('MP')] }));
  ok(wrong.error && wrong.valid === 0 && /UTG/.test(wrong.error.reason), 'a move out of turn is refused and says whose turn it was');
  // Three-handed: BTN opens to 3, SB is all in for 4 (a raise of only 1), BB calls 4.
  const short = setup({ players: 3, hero: 'BTN', stacks: { SB: 4 }, actions: [R('BTN', 3), R('SB', 4), C('BB')] });
  const sh = buildSpot(short);
  ok(sh.toAct === 'BTN' && sh.options.toCall === 1 && !sh.options.canRaise, 'a short all-in raise does not re-open the betting');
  short.actions.push(C('BTN'));
  const sh2 = buildSpot(short);
  ok(sh2.street === 'flop' && sh2.toAct === 'BB' && near(sh2.pot, 12), 'called: flop with the two players who still have chips');
  const jam = buildSpot(setup({ players: 2, hero: 'BB', stackBB: 20, actions: [R('BTN', 20), C('BB')] }));
  ok(jam.done === 'allin' && near(jam.pot, 40), 'all in and called: no more decisions');
  ok(describeMove(jam.log[0]) === 'BTN goes all in for 20 BB' && /calls all in/.test(describeMove(jam.log[1])), 'all-ins are described as all-ins');
  const river = setup({ players: 2, hero: 'BTN', actions: [C('BTN'), X('BB'), X('BB'), X('BTN'), X('BB'), X('BTN'), X('BB'), X('BTN')] });
  ok(buildSpot(river).done === 'showdown', 'checked down to the river: showdown');
}

// ── A setup changed after the moves were entered ──
{
  const s = setup({ actions: [R('UTG', 3), F('MP'), F('CO'), C('BTN')] });
  ok(validMoves({ ...s, players: 2 }).length === 0, 'heads-up: there is no UTG, so no move fits');
  ok(validMoves({ ...s, players: 4 }).length === 1, 'four players: the UTG move still fits but MP no longer exists');
  const kept = validMoves({ ...s, players: 5 });
  ok(kept.length === 1, 'five players (no MP): only the moves before MP stay');
}

// ── Chips add up over random legal hands ──
{
  let rng = 12345;
  const rand = () => ((rng = (rng * 16807) % 2147483647) / 2147483647);
  let bad = 0, hands = 0, endings = { folded: 0, allin: 0, showdown: 0 };
  for (let h = 0; h < 3000; h++) {
    const n = 2 + Math.floor(rand() * 8);
    const stacks = {};
    for (const pos of positionsFor(n)) if (rand() < 0.4) stacks[pos] = 1 + Math.round(rand() * 60);
    const s = setup({ players: n, stacks, ante: rand() < 0.2 ? 0.1 : 0, actions: [] });
    for (let k = 0; k < 60; k++) {
      const sp = buildSpot(s);
      if (sp.error) { bad++; break; }
      if (!near(total(sp), starts(sp), 1e-6)) { bad++; break; }
      if (sp.players.some(p => p.stack < -1e-9 || p.streetBet > sp.tableBet + 1e-9)) { bad++; break; }
      if (!sp.toAct) { endings[sp.done]++; break; }
      const o = sp.options;
      const r = rand();
      let mv;
      if (r < 0.25 && !o.canCheck) mv = F(sp.toAct);
      else if (r < 0.7) mv = o.canCheck ? X(sp.toAct) : C(sp.toAct);
      else if (o.canRaise) mv = R(sp.toAct, r < 0.8 ? o.maxTo : o.minTo + Math.round(rand() * (o.maxTo - o.minTo) * 2) / 2 * 0.3);
      else mv = o.canCheck ? X(sp.toAct) : C(sp.toAct);
      if (mv.act === 'raise') mv.to = Math.max(o.minTo, Math.min(o.maxTo, mv.to));
      s.actions.push(mv);
    }
    hands++;
  }
  ok(bad === 0, `3,000 random hands: every move accepted, chips add up, no bet above the table bet (${bad} problems)`);
  ok(endings.folded > 0 && endings.allin > 0 && endings.showdown > 0, `random hands end every way (${JSON.stringify(endings)})`);
}

// ── Advice: when it can answer ──
{
  const s = setup({ hero: 'BTN' });
  ok(/UTG/.test(adviceBlocker(s)), 'before your turn: asks for the next move');
  s.actions = [F('UTG'), F('MP'), F('CO')];
  ok(/two cards/.test(adviceBlocker(s)), 'your turn without cards: asks for your cards');
  s.heroCards = cards('As Ah');
  ok(adviceBlocker(s) === null && adviseSpot(s) !== null, 'your turn with cards: advice');
  const flop = setup({ players: 2, hero: 'BB', heroCards: cards('Kd Qd'), actions: [C('BTN'), X('BB')] });
  ok(/flop/.test(adviceBlocker(flop)), 'flop without the board: asks for the flop');
}

const adv = s => adviseSpot(s, { iterations: 1500 });
const bestAct = s => adv(s).best.act;

// ── Advice: obvious spots ──
{
  ok(bestAct(setup({ hero: 'UTG', heroCards: cards('As Ah') })) === 'raise', 'aces under the gun: raise');
  ok(bestAct(setup({ hero: 'UTG', heroCards: cards('7c 2d') })) === 'fold', 'seven-deuce under the gun: fold');
  const bbOption = setup({ hero: 'BB', heroCards: cards('7c 2d'), actions: [C('UTG'), F('MP'), F('CO'), F('BTN'), F('SB')] });
  const bo = adv(bbOption);
  ok(bo.best.act === 'check' && !bo.options.some(o => o.act === 'fold'), 'big blind with junk after a limp: check, never fold for free');
  const jamAA = setup({ hero: 'BB', heroCards: cards('Ks Kh'), actions: [R('UTG', 100), F('MP'), F('CO'), F('BTN'), F('SB')] });
  ok(bestAct(jamAA) === 'call', 'kings facing an all-in: call');
  const jam72 = setup({ hero: 'BB', heroCards: cards('7c 2d'), actions: [R('UTG', 100), F('MP'), F('CO'), F('BTN'), F('SB')] });
  ok(bestAct(jam72) === 'fold', 'seven-deuce facing a 100 BB all-in: fold');
  const raiseAA = adv(setup({ hero: 'UTG', heroCards: cards('As Ah') }));
  ok(raiseAA.best.to >= 2 && raiseAA.best.to <= 4, `an open is a normal size (${raiseAA.best.to} BB)`);
  ok(raiseAA.chart && Object.keys(raiseAA.chart.cells).length === 169, 'preflop advice carries the move for all 169 starting hands');
}

// ── Advice after the flop ──
{
  // Heads-up, BTN raised, BB called. Flop K-7-2 rainbow.
  const base = { players: 2, hero: 'BB', board: cards('Kc 7d 2h').concat([null, null]), actions: [R('BTN', 2.5), C('BB'), X('BB'), R('BTN', 2)] };
  const set = adv(setup({ ...base, heroCards: cards('7s 7h') }));
  ok(set.best.act !== 'fold', `bottom set facing a c-bet: never fold (best: ${set.best.label})`);
  ok(set.options.some(o => o.act === 'fold') && set.options.some(o => o.act === 'call') && set.options.some(o => o.act === 'raise'), 'facing a bet: fold, call and raise sizes are all scored');
  ok(set.options[0].best && set.options.every((o, i) => i === 0 || o.value <= set.options[0].value), 'the best option has the top score');
  const free = adv(setup({ ...base, heroCards: cards('9s 8s'), actions: [R('BTN', 2.5), C('BB')] }));
  ok(!free.options.some(o => o.act === 'fold') && free.options.some(o => o.act === 'check'), 'first to act: check or bet, no fold');
  ok(free.options.filter(o => o.act === 'raise').length >= 3, 'several bet sizes are scored');
  // River: board A-K-Q-J-T with no flush; we hold 4-3 and face a pot-size bet.
  const river = {
    players: 2, hero: 'BB', heroCards: cards('4c 3d'), board: cards('As Kh Qd 8c 5s'),
    actions: [R('BTN', 2.5), C('BB'), X('BB'), R('BTN', 2), C('BB'), X('BB'), X('BTN'), X('BB'), R('BTN', 9)],
  };
  ok(bestAct(setup(river)) === 'fold', 'four-high facing a river pot bet: fold');
  const nuts = adv(setup({ ...river, heroCards: cards('Jc Td') }));
  ok(nuts.best.act === 'raise' || nuts.best.act === 'call', `the nut straight facing a river bet: raise or call (best: ${nuts.best.label})`);
  ok(nuts.equity > 0.9, `the nuts have over 90% equity (${nuts.equity.toFixed(2)})`);
}

// ── The setup changes the answer ──
{
  // King-seven in the big blind against a button all-in: calls 8 BB, folds 15 BB.
  const vsShove = bb => setup({ hero: 'BB', stackBB: bb, heroCards: cards('Kc 7d'), actions: [F('UTG'), F('MP'), F('CO'), R('BTN', bb), F('SB')] });
  ok(bestAct(vsShove(8)) === 'call', 'stacks: K-7 offsuit calls an 8 BB shove');
  ok(bestAct(vsShove(15)) === 'fold', 'stacks: K-7 offsuit folds to a 15 BB shove');
  // Ace-ten offsuit first in from UTG: opens four-handed, folds nine-handed.
  ok(bestAct(setup({ players: 4, hero: 'UTG', heroCards: cards('Ac Td') })) === 'raise', 'players: A-T offsuit opens under the gun four-handed');
  ok(bestAct(setup({ players: 9, hero: 'UTG', heroCards: cards('Ac Td') })) === 'fold', 'players: A-T offsuit folds under the gun nine-handed');
  // Pocket fives on the button: open when folded to, but fold to a 4-bet.
  ok(bestAct(setup({ hero: 'BTN', heroCards: cards('5c 5d'), actions: [F('UTG'), F('MP'), F('CO')] })) === 'raise', 'action: fives open on the button');
  ok(bestAct(setup({ hero: 'BTN', heroCards: cards('5c 5d'), actions: [R('UTG', 3), R('MP', 9), R('CO', 22)] })) === 'fold', 'action: fives fold facing a raise, a 3-bet and a 4-bet');
}

// ── Same spot, same answer ──
{
  const s = setup({ hero: 'BB', heroCards: cards('Ad 9d'), board: cards('9c 6d 2d').concat([null, null]), actions: [F('UTG'), F('MP'), R('CO', 2.5), F('BTN'), F('SB'), C('BB'), X('BB'), R('CO', 3)] });
  const a = adv(s), b = adv(s);
  ok(a.best.label === b.best.label && near(a.equity, b.equity) && a.options.length === b.options.length, 'the same spot always gets the same answer');
  ok(a.reasons.length >= 3 && a.reasons.every(r => typeof r === 'string' && r.length > 10), 'the advice explains itself');
  ok(a.opponents.length === 1 && a.opponents[0].pos === 'CO' && a.opponents[0].range < 0.5, 'the cutoff’s range is narrowed by its open');
}

// ── Grading your own move ──
{
  const s = setup({ hero: 'UTG', heroCards: cards('As Ah') });
  const a = adv(s);
  ok(gradeMove(a, { act: 'raise', to: 3 }).tier === 'best', 'raising aces: right move');
  ok(gradeMove(a, { act: 'fold' }).tier === 'mistake', 'folding aces: mistake');
  const p = adv(setup({ players: 2, hero: 'BB', heroCards: cards('7s 7h'), board: cards('Kc 7d 2h').concat([null, null]), actions: [R('BTN', 2.5), C('BB'), X('BB'), R('BTN', 2)] }));
  const g = gradeMove(p, { act: 'fold' });
  ok(g.tier === 'mistake' && g.loss > 1, `folding a set: mistake that costs chips (${g.loss?.toFixed(1)} BB)`);
  ok(gradeMove(p, { act: p.best.act, to: p.best.to }).tier === 'best', 'the advised move grades as right');
}

// ── Against the cards they really held ──
{
  const aaKK = equityVsHands(cards('As Ah'), [], [cards('Ks Kh')], { iterations: 20000 });
  ok(aaKK > 0.78 && aaKK < 0.86, `aces against kings ≈ 82% (${aaKK.toFixed(3)})`);
  const riverWin = equityVsHands(cards('As Ah'), cards('2c 7d 9h Jc 4s'), [cards('Ks Kh')]);
  ok(riverWin === 1, 'river: the better hand wins every time');
  const split = equityVsHands(cards('2c 3d'), cards('As Ks Qs Js Ts'), [cards('4h 5h')]);
  ok(split === 0.5, 'a royal flush on the board: split');
}

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
