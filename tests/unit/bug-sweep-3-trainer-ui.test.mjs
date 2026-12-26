// Unit: bug sweep 3, Trainer UI and situations: the banner's street follows the
// hand, the history's decision line after you act, the daily goal past its
// count, "Raise to" on the opponent's badge and in the range chart, multiway
// later decisions worded for your real seat, one pot figure in a generated
// spot's price, the situation list's depths under "What you face", and the
// review's "+$1,000" result. Pure checks where the logic is pure, source checks
// for the JSX (as bug-sweep-dec25-trainer does).
// Run: node tests/unit/bug-sweep-3-trainer-ui.test.mjs
import { readFileSync } from 'node:fs';
import {
  SITUATIONS, SITUATION_BY_ID, bannerStreets, buildState, depthsShown, handsIn, dealSituation,
} from '../../src/engine/situations.js';
import { dealSpot, heroActsLast, reseatAdvice } from '../../src/engine/multiwaySpots.js';
import { evaluateDecision } from '../../src/engine/decisionAnalyzer.js';
import { seededRng } from '../../src/engine/botBrain/rng.js';

let pass = 0, fail = 0;
const failures = [];
const ok = (cond, name) => {
  if (cond) { pass++; console.log(`  ok   ${name}`); } else { fail++; failures.push(name); console.log(`  FAIL ${name}`); }
};
const src = f => readFileSync(new URL(`../../src/${f}`, import.meta.url), 'utf8');
const c = s => ({ rank: s[0], suit: s[1] });

// ── B16 · the banner's street follows the hand ──────────────────────────────
{
  const pre = SITUATIONS.find(s => s.street === 'preflop');
  const flop = SITUATIONS.find(s => s.street === 'flop');
  const b0 = bannerStreets(pre, 'preflop');
  ok(b0.now === 'Preflop' && b0.spot === null, 'at the decision: "Preflop", no spot note');
  const b1 = bannerStreets(pre, 'turn');
  ok(b1.now === 'Turn' && b1.spot === 'Preflop', `a preflop spot on the turn: "Turn", spot "Preflop" (${JSON.stringify(b1)})`);
  const b2 = bannerStreets(flop, 'river');
  ok(b2.now === 'River' && b2.spot === 'Flop', 'a flop spot on the river: "River", spot "Flop"');
  const b3 = bannerStreets(flop, 'idle');
  ok(b3.now === 'Flop' && b3.spot === null, 'no street on the table: the spot\'s street');
  ok(SITUATIONS.every(s => bannerStreets(s, s.street).now && bannerStreets(s, s.street).spot === null), 'every spot names its street at the decision');

  const dm = src('components/trainer/DealMeIn.jsx');
  ok(/const renderBanner = \(street, decided\) =>/.test(dm) && /bannerStreets\(drill\.situation, street\)/.test(dm), 'DealMeIn: the banner is drawn for a street');
  ok(/const banner = renderBanner\(phase, decisions\.length > 0\);/.test(dm), 'DealMeIn: heads-up banner uses the street on the table');
  ok(/data-testid="situation-street"[^>]*>\s*\{streets\.now\}/.test(dm), 'DealMeIn: situation-street shows the current street');
  ok(/situation-spot-street[^>]*>Spot: \{streets\.spot\}/.test(dm), 'DealMeIn: the spot\'s own street stays beside it, labelled "Spot"');
  ok(/<MultiwaySpot [^>]*banner=\{renderBanner\}/.test(dm), 'DealMeIn: a multiway spot gets the banner as a function');
  const mw = src('components/trainer/MultiwaySpot.jsx');
  ok(/typeof banner === 'function' \? banner\(h\.street, decisionsRef\.current\.length > 0\) : banner/.test(mw), 'MultiwaySpot draws the banner for its street and decisions');
}

// ── B17 · the history's decision line after you act ─────────────────────────
{
  const sh = src('components/trainer/SpotHistory.jsx');
  ok(/decided = false/.test(sh) && /\{decided \? nowAfterDecision\(log\.now\.text\) : log\.now\.text\}/.test(sh), 'SpotHistory: decided swaps the decision line');
  // The helper is in the JSX file (React import): check its rewrite by its source.
  const m = sh.match(/export const nowAfterDecision = text => (.+);/);
  const fn = m && new Function('text', `return ${m[1]};`);
  ok(fn && fn('Your decision: pot 34.3 BB, 14.7 BB to call') === 'At your decision: pot 34.3 BB, 14.7 BB to call', 'after acting: "At your decision: …"');
  ok(fn && fn('Hand over') === 'Hand over', 'other text unchanged');
  ok(/<SpotHistory log=\{spotLog\} decided=\{decided\}/.test(src('components/trainer/DealMeIn.jsx')), 'DealMeIn passes decided to the banner\'s history');
  ok(/<SpotHistory log=\{spot\.history\} alwaysOpen/.test(src('components/trainer/Scorecard.jsx')), 'the review keeps "Your decision:" (it reviews that decision)');
}

// ── B18 · daily goal past its count ─────────────────────────────────────────
{
  const dg = src('components/trainer/DailyGoal.jsx');
  const m = dg.match(/export const dailyCount = \(\{ today, goal \}\) => (.+);/);
  const count = m && new Function('{ today, goal }', `return ${m[1]};`);
  ok(count && count({ today: 0, goal: 10 }) === '0 of 10', '0 of 10');
  ok(count && count({ today: 7, goal: 10 }) === '7 of 10', '7 of 10');
  ok(count && count({ today: 10, goal: 10 }) === '10 of 10', 'at the goal: 10 of 10');
  ok(count && count({ today: 20, goal: 10 }) === '20' && count({ today: 30, goal: 10 }) === '30', 'past it: 20 (not "20 of 10")');
  ok(count && count({ today: 13, goal: 10 }) === '13', 'mid next set: 13');
  ok(/\{dailyCount\(status\)\}/.test(dg), 'DailyGoal shows dailyCount');
  ok(/more \$\{goal - inSet === 1 \? 'finishes' : 'finish'\} your next set/.test(dg), '"1 more finishes your next set"');
}

// ── B19 · the opponent's badge says "Raise to" for raises and opens ─────────
{
  // A preflop spot where the opponent opened or 3-bet: the badge's raise flag.
  const pf = SITUATION_BY_ID['pf-face-3bet'];
  const st = buildState(pf, pf.variants[0]);
  ok(st.oppAction?.action === 'bet' && st.oppAction.raise === true, `pf-face-3bet: the 3-bet is a raise (${JSON.stringify(st.oppAction)})`);
  let preBets = 0, preRaise = 0, postBet = 0, postBetFlag = 0, postRaise = 0, postRaiseFlag = 0;
  for (const s of SITUATIONS.filter(x => !x.multiway && !x.generated)) {
    const o = buildState(s, s.variants[0]).oppAction;
    if (o?.action !== 'bet') continue;
    const last = [...s.script].reverse().find(([st0, who]) => st0 === s.street && who === 'opp');
    if (s.street === 'preflop') { preBets++; if (o.raise) preRaise++; }
    else if (last?.[2] === 'raise') { postRaise++; if (o.raise) postRaiseFlag++; }
    else { postBet++; if (o.raise) postBetFlag++; }
  }
  ok(preBets > 0 && preRaise === preBets, `every preflop bet badge says Raise to (${preRaise}/${preBets})`);
  ok(postBet > 0 && postBetFlag === 0, `a postflop bet says Bet (${postBet} spots)`);
  ok(postRaiseFlag === postRaise, `a postflop raise says Raise to (${postRaiseFlag}/${postRaise})`);
  const tb = src('components/trainer/TrainerBadges.jsx');
  const m = tb.match(/export function oppActionText\(oppAction, allIn = false\) \{([\s\S]*?)\n\}/);
  const fmt = n => '$' + Math.round(n).toLocaleString('en-US');
  const text0 = m && new Function('oppAction', 'fmt', 'allIn', m[1]);
  const text = text0 && ((o, f, a = false) => text0(o, f, a));
  ok(text && text({ action: 'bet', amount: 9000, raise: true }, fmt) === '↑ Raise to $9,000', 'badge: ↑ Raise to $9,000');
  ok(text && text({ action: 'bet', amount: 4200 }, fmt) === '↑ Bet $4,200', 'badge: ↑ Bet $4,200');
  ok(text && text({ action: 'check', amount: 0 }, fmt) === '✓ Check' && text({ action: 'call' }, fmt) === '✓ Call', 'badge: check and call');
  ok(/\{oppActionText\(oppAction, allIn\)\}/.test(tb), 'OppActionBadge uses oppActionText');
  ok(text && text({ action: 'bet', amount: 10000, raise: true }, fmt, true) === '↑ All in $10,000', 'badge: an all-in reads All in');
  const dm = src('components/trainer/DealMeIn.jsx');
  ok(/setOppAction\(\{ \.\.\.oppAct, amount: nextOSB, raise: true \}\)/.test(dm), 'DealMeIn: the big blind raising its option is a raise');
}

// ── B20 · range chart words ─────────────────────────────────────────────────
{
  const rg = src('components/trainer/RangeGrid.jsx');
  const m = rg.match(/export function rangeWords\(street, position, facingBet\) \{([\s\S]*?)\n\}/);
  const words = m && new Function('street', 'position', 'facingBet', m[1]);
  const w = (...a) => JSON.stringify(words(...a));
  ok(words && w('preflop', 'BB', false) === JSON.stringify({ raise: 'Raise', call: 'Check', fold: 'Check' }), `BB option: Raise / Check (${words && w('preflop', 'BB', false)})`);
  ok(words && w('preflop', 'BTN', false) === JSON.stringify({ raise: 'Raise', call: 'Check', fold: 'Fold' }), 'BTN open: Raise / Fold (not Bet / Check)');
  ok(words && w('preflop', 'BB', true) === JSON.stringify({ raise: 'Raise', call: 'Call', fold: 'Fold' }), 'facing a raise: Raise / Call / Fold');
  ok(words && w('flop', 'BTN', false) === JSON.stringify({ raise: 'Bet', call: 'Check', fold: 'Check' }), 'flop, no bet: Bet / Check');
  ok(words && w('turn', 'BB', true) === JSON.stringify({ raise: 'Raise', call: 'Call', fold: 'Fold' }), 'turn, facing a bet: Raise / Call / Fold');
  ok(!/facingBet \? 'Raise' : 'Bet'/.test(rg) && /words=\{words\}/.test(rg), 'RangeGrid: cells and legend use rangeWords');
}

// ── B21 · multiway later decisions, worded for your seat ────────────────────
{
  const r = evaluateDecision('preflop', 'call', [c('Qh'), c('Ts')], [], 'BB', { pot: 9000, toCall: 6000, tableBet: 9000, stack: 97000 });
  ok(/big blind/i.test(r.feedback), 'the grading (as BB) says "From the big blind" (the bug)');
  const u = reseatAdvice(r, 'UTG', false);
  ok(!/big blind/i.test(u.feedback + u.shortFeedback + (u.sizing?.why ?? '')), `UTG out of position: no "big blind" (${u.feedback})`);
  ok(/Out of position/.test(u.feedback), 'UTG: "Out of position"');
  ok(u.isCorrect === r.isCorrect && u.rating === r.rating && u.correctActions === r.correctActions, 'the grade is unchanged');
  ok(reseatAdvice(r, 'BB', false) === r, 'the big blind keeps its words');
  const spu = reseatAdvice(evaluateDecision('preflop', 'call', [c('9h'), c('8h')], [], 'BB', { pot: 9000, toCall: 6000, tableBet: 9000, stack: 97000 }), 'SB', false);
  ok(!/big blind/i.test(spu.feedback), `speculative hand from the SB: no "big blind" (${spu.feedback})`);
  ok(reseatAdvice({ feedback: 'From the button a smaller open risks less.', shortFeedback: null, sizing: { why: 'From the button a smaller open risks less.' } }, 'CO', true).sizing.why === 'In position a smaller open risks less.', 'CO in position: "In position", not "From the button"');
  ok(reseatAdvice(null, 'UTG', false) === null, 'no result: nothing to fit');

  // heroActsLast: the cutoff with the button still in acts before it; once the
  // button folds the cutoff is last.
  const sit = SITUATION_BY_ID['mw-cbet-3way'];
  const d = dealSpot(sit, { rng: seededRng(3) });
  ok(!!d, 'mw-cbet-3way deals');
  if (d) {
    const live = Object.keys(d.table.hand.players).map(Number).filter(s => !d.table.hand.players[s].folded);
    const btnIn = live.includes(0) && d.heroSeat !== 0;
    ok(heroActsLast(d.table, d.heroSeat) === !btnIn, `heroActsLast matches whether the button is still in (CO, button in: ${btnIn})`);
    const btn = SITUATION_BY_ID['mw-squeeze'];
    const db = dealSpot(btn, { rng: seededRng(2) });
    ok(db && heroActsLast(db.table, db.heroSeat), 'the button acts last');
  }
  const mw = src('components/trainer/MultiwaySpot.jsx');
  ok(/reseatAdvice\(evaluateDecision\(/.test(mw) && /deal\.seats\[heroSeat\]\.pos, inPos\)/.test(mw) && /heroActsLast\(t, heroSeat\)/.test(mw), 'MultiwaySpot fits later decisions to your seat');
}

// ── B22 · one pot figure in a generated heads-up spot ───────────────────────
{
  let checked = 0, bad = 0, first = null;
  for (const s of SITUATIONS.filter(x => x.generated && !x.multiway)) {
    for (const v of s.variants.slice(0, 40)) {
      const why = v.why ?? '';
      const m = why.match(/Calling ([\d.]+) BB (into|to win) ([\d.]+) BB needs/);
      if (!m) continue;
      checked++;
      const story = s.depths?.[v.depth ?? 0]?.story ?? s.story ?? ''; // each depth tells its own story
      const st = story.match(/([\d.]+) BB to call into a pot of ([\d.]+) BB/);
      if (m[2] !== 'to win' || (st && (st[1] !== m[1] || st[2] !== m[3]))) { bad++; first ??= `${s.id}: ${m[0]} / ${st?.[0]}`; }
    }
  }
  ok(checked > 0, `generated heads-up prices checked (${checked})`);
  ok(bad === 0, `the price reads "to win" the story's pot (${bad} off${first ? `, e.g. ${first}` : ''})`);
}

// ── B23 · the situation list's depths follow "What you face" ────────────────
{
  const s = SITUATION_BY_ID['g-vsriver-hu'];
  if (s) {
    const all = depthsShown(s);
    const allin = depthsShown(s, 'any', 'allin');
    const bet = depthsShown(s, 'any', 'bet');
    ok(all.join('/') === [...new Set(s.depths.map(d => d.effBB))].sort((a, b) => a - b).join('/'), `no filter: every depth (${all.join('/')})`);
    ok(allin.length > 0 && allin.every(bb => s.depths.some(d => d.effBB === bb && d.kind === 'allin')), `"all in": only the all-in depths (${allin.join('/')})`);
    ok(allin.length < all.length, 'the all-in filter lists fewer depths');
    ok(bet.every(bb => s.depths.some(d => d.effBB === bb && d.kind === 'bet')), `"a bet": only bet depths (${bet.join('/')})`);
  } else ok(true, 'g-vsriver-hu not present (nothing to check)');
  // Every template: the listed depths are the ones handsIn counts.
  let off = 0;
  for (const t of SITUATIONS) for (const kind of ['any', 'first', 'bet', 'raise', 'allin']) {
    if (handsIn([t], 'short', kind) > 0 && !depthsShown(t, 'short', kind).length) off++;
  }
  ok(off === 0, `a template that deals under the filters lists a depth (${off} off)`);
  const sp = src('components/trainer/SituationPicker.jsx');
  ok(/depthsShown\(s, used\.stack, used\.kind\)/.test(sp), 'SituationPicker lists depths with the stack and kind filters');
}

// ── B26 · wording slips ─────────────────────────────────────────────────────
{
  const sc = src('components/trainer/Scorecard.jsx');
  ok(!/fmt\(Math\.abs\(chipDelta\)\)\} chips/.test(sc) && /\{chipDelta > 0 \? '\+' : ''\}\{fmt\(chipDelta\)\}/.test(sc), 'Scorecard result: "+$1,000" / "−$1,000", no "chips"');
  const lf = src('components/trainer/LeakFinder.jsx');
  ok(/focus\.spots\.length === 1 \? 'spot' : 'spots'/.test(lf), 'LeakFinder: "1 spot"');
}

// Generated spots still deal after the why-text change.
{
  const g = SITUATIONS.find(x => x.generated && !x.multiway);
  const d = dealSituation(g, { rng: seededRng(9) });
  ok(!!d && typeof d.situation?.title === 'string', 'a generated spot deals');
}

console.log(`bug-sweep-3-trainer-ui: ${pass} passed, ${fail} failed`);
if (fail) { console.log(failures.join('\n')); process.exit(1); }
