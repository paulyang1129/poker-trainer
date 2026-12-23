// Unit: the leak finder (src/engine/leakFinder.js). A graded spot turns into the
// right entry, each kind of mistake is found once there's enough evidence (and
// not before), streets, single spots, short stacks and table-play style leaks
// show up, every leak's practice spots really are spots of that kind, and
// pickLeakSpot deals from them.
import {
  spotGradeEntry, findLeaks, spotsForKind, spotCatalog, pickLeakSpot, MISTAKE_KINDS, LEAK_READY_SPOTS,
} from '../../src/engine/leakFinder.js';
import { SITUATION_BY_ID } from '../../src/engine/situations.js';
import { dealSpot } from '../../src/engine/multiwaySpots.js';
import { emptyPlayerStats, addHand, summarizeHand } from '../../src/engine/playerStats.js';

let pass = 0, fail = 0;
const ok = (cond, name) => { if (cond) { pass++; console.log(`  ok   ${name}`); } else { fail++; console.log(`  FAIL ${name}`); } };

// A seeded rng so the deals repeat.
function rng(seed = 7) { let s = seed; return () => ((s = (s * 16807) % 2147483647) / 2147483647); }

const deal = (id, vi) => dealSpot(SITUATION_BY_ID[id], { variantIndex: vi, rng: rng(vi + 3) });
// What the Trainer saves for a spot, from the spot's own grade of `action`.
const entry = (id, vi, action) => {
  const d = deal(id, vi);
  const right = d.variant.best.map(a => (a === 'bet' ? 'raise' : a)).includes(action === 'bet' ? 'raise' : action)
    || (action === 'check' && d.variant.best.includes('call') && d.oppStreetBet === d.playerStreetBet);
  return spotGradeEntry(d, action, right);
};
const find = (leaks, id) => leaks.find(l => l.id === id);

// ── spotGradeEntry ──
{
  // fl-face-cbet-draw #3: facing a c-bet with nothing, fold is right.
  const e = entry('fl-face-cbet-draw', 3, 'call');
  ok(e.id === 'fl-face-cbet-draw' && e.vi === 3 && e.group === 'flop', 'entry keeps the spot, variant and street');
  ok(e.facing === true && e.did === 'call' && e.best.includes('fold'), 'facing a bet, called, fold was best');
  ok(e.correct === false && e.bb === 100, 'graded wrong, 100 BB deep');
  // rv-thin-value #1: check back is right, no bet to face; a free call is recorded as a check.
  const c = spotGradeEntry(deal('rv-thin-value', 1), 'call', true);
  ok(c.facing === false && c.did === 'check', 'a free call is saved as a check');
  const b = spotGradeEntry(deal('rv-thin-value', 0), 'bet', true);
  ok(b.did === 'raise' && b.best.includes('raise'), 'a bet is saved as a raise');
}

// ── catalog and spots per kind ──
{
  const cat = spotCatalog();
  const total = Object.values(SITUATION_BY_ID).reduce((n, s) => n + s.variants.length, 0);
  ok(cat.length === total, `the catalog lists every variant (${total})`);
  for (const k of MISTAKE_KINDS) {
    const spots = spotsForKind(k.id);
    ok(spots.length > 0, `${k.id}: has practice spots (${spots.length})`);
    // Each of them really offers that mistake.
    ok(spots.every(s => k.chance(cat.find(c => c.id === s.id && c.vi === s.vi))), `${k.id}: every spot can be got wrong that way`);
  }
  ok(spotsForKind('folds-too-much', 'preflop').every(s => SITUATION_BY_ID[s.id].group === 'preflop'), 'a preflop filter keeps preflop spots only');
  ok(spotsForKind('too-passive', 'postflop').every(s => SITUATION_BY_ID[s.id].group !== 'preflop'), 'a postflop filter keeps flop, turn and river spots');
  // calls-too-much never lists a spot where calling is right or close.
  ok(spotsForKind('calls-too-much').every(s => {
    const c = cat.find(x => x.id === s.id && x.vi === s.vi);
    return !c.best.includes('call') && !c.ok.includes('call');
  }), 'calls-too-much spots never have calling as right or close');
}

// ── nothing to go on ──
{
  const r = findLeaks({});
  ok(r.leaks.length === 0 && !r.ready && r.graded === 0, 'no data: no leaks, not ready');
  const few = findLeaks({ grades: [entry('fl-face-cbet-draw', 3, 'call'), entry('rv-bluff-catch', 1, 'call')] });
  ok(few.leaks.length === 0, 'two mistakes are not enough to name a leak');
  ok(findLeaks({ grades: 'junk', drillStats: null, playStats: { modes: 5 } }).leaks.length === 0, 'junk saves give no leaks and no crash');
  ok(findLeaks({ grades: [{ id: 'gone-spot', vi: 0, best: ['fold'], ok: [], did: 'call', facing: true }] }).graded === 0,
    'an entry for a spot that no longer exists is ignored');
}

// ── folding too often ──
{
  // Facing bets where calling or raising was right, the player folds 4 of 5.
  const grades = [
    entry('pf-bb-defend', 0, 'fold'), entry('pf-bb-defend', 1, 'fold'), entry('fl-face-cbet-draw', 2, 'fold'),
    entry('tn-face-bet', 0, 'fold'), entry('rv-bluff-catch', 0, 'call'),
  ];
  const r = findLeaks({ grades });
  const l = find(r.leaks, 'folds-too-much');
  ok(!!l, 'folding in 4 of 5 spots where continuing was right is a leak');
  ok(l && l.evidence === 'You folded in 4 of 5 spots where calling or raising was right.', 'with the evidence in words');
  ok(l && l.spots.length > 4 && `${l.spots[0].id}#${l.spots[0].vi}` === 'pf-bb-defend#0', 'the spots missed come first, then the rest of that kind');
  ok(r.leaks[0].id === 'folds-too-much', 'and it is the worst leak');
  ok(!find(r.leaks, 'calls-too-much'), 'calling right in a bluff-catch is no calling leak');
}

// ── calling too much, passive, aggressive ──
{
  const calls = [
    entry('fl-face-cbet-draw', 3, 'call'), entry('fl-face-cbet-draw', 7, 'call'), entry('rv-bluff-catch', 1, 'call'),
    entry('pf-face-3bet', 4, 'call'), entry('pf-call-shove', 3, 'fold'),
  ];
  const c = find(findLeaks({ grades: calls }).leaks, 'calls-too-much');
  ok(!!c && c.evidence === 'You called in 4 of 5 spots where folding was right.', 'calling 4 of 5 spots where folding was right is a leak');

  const passive = [
    entry('rv-thin-value', 0, 'check'), entry('tn-barrel', 0, 'check'), entry('tn-barrel', 1, 'check'),
    entry('fl-overpair-wet', 0, 'check'), entry('fl-overpair-wet', 1, 'raise'),
  ];
  const p = find(findLeaks({ grades: passive }).leaks, 'too-passive');
  ok(!!p && p.evidence.startsWith('You checked or called in 4 of 5'), 'checking 4 of 5 value spots is a passive leak');

  const aggro = [
    entry('rv-thin-value', 1, 'raise'), entry('tn-barrel', 2, 'raise'), entry('rv-missed-draw', 1, 'raise'),
    entry('pf-face-3bet', 12, 'raise'), entry('rv-bluff-catch', 1, 'fold'),
  ];
  const a = find(findLeaks({ grades: aggro }).leaks, 'too-aggressive');
  ok(!!a && a.evidence.startsWith('You bet or raised in 4 of'), 'betting 4 times where it was wrong is an aggressive leak');

  // Getting them right is no leak.
  const good = [
    entry('rv-thin-value', 1, 'check'), entry('tn-barrel', 2, 'check'), entry('rv-missed-draw', 1, 'check'),
    entry('pf-face-3bet', 12, 'fold'), entry('rv-bluff-catch', 1, 'fold'), entry('rv-thin-value', 0, 'raise'),
    entry('tn-barrel', 0, 'raise'), entry('pf-bb-defend', 0, 'call'),
  ];
  const g = findLeaks({ grades: good });
  ok(g.ready && g.leaks.length === 0, `${good.length} right answers: ready, and no leaks`);
  ok(good.length >= LEAK_READY_SPOTS, 'eight graded spots count as enough to look');
}

// ── streets, single spots and short stacks (drill stats) ──
{
  const drillStats = {
    'tn-barrel': { played: 5, correct: 1 }, 'tn-face-bet': { played: 4, correct: 1 },
    'pf-btn-open': { played: 10, correct: 9 },
  };
  const r = findLeaks({ drillStats });
  const turn = find(r.leaks, 'street-turn');
  ok(!!turn && turn.evidence === 'You got 2 of 9 turn spots right.', 'a street with 2 of 9 right is a leak');
  ok(turn && turn.spots.every(s => SITUATION_BY_ID[s.id].group === 'turn'), 'its practice is turn spots');
  ok(!find(r.leaks, 'spot-tn-barrel'), 'a single turn spot is not listed again under the turn leak');
  ok(!find(r.leaks, 'street-preflop'), 'a street played well is no leak');

  const one = findLeaks({ drillStats: { 'pf-face-3bet': { played: 4, correct: 1 }, 'pf-btn-open': { played: 6, correct: 6 } } });
  const sp = find(one.leaks, 'spot-pf-face-3bet');
  ok(!!sp && sp.title === 'Facing a 3-bet' && sp.spots.every(s => s.id === 'pf-face-3bet'), 'one spot that keeps going wrong is its own leak');

  // Short-stack spots go wrong, deep ones go right.
  const shortWrong = [
    entry('pf-short-shove', 0, 'fold'), entry('pf-short-shove', 1, 'fold'), entry('pf-call-shove', 0, 'fold'),
    entry('pf-call-shove', 4, 'call'), entry('pf-face-3bet', 5, 'call'),
  ];
  const deepRight = [
    entry('pf-face-3bet', 0, 'raise'), entry('pf-face-3bet', 1, 'call'), entry('pf-bb-defend', 0, 'call'),
    entry('rv-thin-value', 0, 'raise'), entry('rv-bluff-catch', 0, 'call'),
  ];
  const d = find(findLeaks({ grades: [...shortWrong, ...deepRight], max: 10 }).leaks, 'short-stacks');
  ok(!!d && d.evidence === 'You got 0 of 5 spots at 25 big blinds or less right, and 5 of 5 deep ones.', 'short stacks wrong while deep is right is a leak');
  ok(d && d.spots.every(s => SITUATION_BY_ID[s.id].variants[s.vi] && spotCatalog().find(c => c.id === s.id && c.vi === s.vi).bb <= 25),
    'its practice is short-stack spots');
}

// ── table-play style (profile stats) ──
{
  const hand = (acts, net = 0) => summarizeHand({
    history: [
      { street: 'preflop', id: 'opp', action: 'post', total: 500 },
      { street: 'preflop', id: 'player', action: 'post', total: 1000 },
      ...acts.map(([street, action]) => ({ street, id: 'player', action, total: 1000 })),
    ],
    me: 'player', net, bigBlind: 1000, boardCards: acts.some(a => a[0] !== 'preflop') ? 5 : 0,
  });
  // 40 hands: folds 36, calls 4 (VPIP 10%).
  let st = emptyPlayerStats();
  for (let i = 0; i < 36; i++) st = addHand(st, 'bots', hand([['preflop', 'fold']]));
  for (let i = 0; i < 4; i++) st = addHand(st, 'bots', hand([['preflop', 'call']]));
  const tight = findLeaks({ playStats: st });
  const t = find(tight.leaks, 'play-tight');
  ok(!!t && t.evidence === 'You play 10% of hands at the Bots and Friends tables.', 'playing 10% of hands is a tight leak');
  ok(t && t.source === 'play' && t.spots.every(s => SITUATION_BY_ID[s.id].group === 'preflop'), 'with preflop practice spots');
  ok(tight.ready && tight.playHands === 40, 'forty table hands are enough to look');

  // Trainer hands don't count as table play.
  let tr = emptyPlayerStats();
  for (let i = 0; i < 40; i++) tr = addHand(tr, 'trainer', hand([['preflop', 'fold']]));
  ok(!find(findLeaks({ playStats: tr }).leaks, 'play-tight'), 'Trainer hands are not table play');

  // Loose and calling: plays every hand, never raises, calls every street.
  let lp = emptyPlayerStats();
  for (let i = 0; i < 40; i++) lp = addHand(lp, 'friends', hand([['preflop', 'call'], ['flop', 'call'], ['turn', 'call']]));
  const loose = findLeaks({ playStats: lp, max: 10 }).leaks;
  ok(!!find(loose, 'play-loose'), 'playing every hand is a loose leak');
  ok(!!find(loose, 'play-limp'), 'calling every hand without raising is a calling-instead-of-raising leak');
  ok(!!find(loose, 'play-passive'), 'only calling, never betting, is a passive leak');
  ok(loose.every(l => l.score <= 0.9), 'a style leak never scores above 0.9');
}

// ── at most three, worst first ──
{
  const grades = [
    entry('pf-bb-defend', 0, 'fold'), entry('pf-bb-defend', 1, 'fold'), entry('fl-face-cbet-draw', 2, 'fold'), entry('tn-face-bet', 0, 'fold'),
    entry('fl-face-cbet-draw', 3, 'call'), entry('fl-face-cbet-draw', 7, 'call'), entry('rv-bluff-catch', 1, 'call'), entry('pf-face-3bet', 4, 'call'),
    entry('rv-thin-value', 0, 'check'), entry('tn-barrel', 0, 'check'), entry('tn-barrel', 1, 'check'), entry('fl-overpair-wet', 0, 'check'),
    entry('rv-thin-value', 1, 'raise'), entry('tn-barrel', 2, 'raise'), entry('rv-missed-draw', 1, 'raise'), entry('pf-face-3bet', 12, 'raise'),
  ];
  const r = findLeaks({ grades });
  ok(r.leaks.length === 3, 'no more than three leaks by default');
  ok(r.leaks.every((l, i) => i === 0 || r.leaks[i - 1].score >= l.score), 'sorted worst first');
}

// ── pickLeakSpot ──
{
  const leak = { spots: spotsForKind('calls-too-much') };
  const r = rng(11);
  const recent = [];
  let repeats = 0;
  for (let i = 0; i < 60; i++) {
    const s = pickLeakSpot(leak, recent, r);
    const k = `${s.id}#${s.vi}`;
    if (recent.slice(-4).includes(k)) repeats++;
    recent.push(k);
    if (!leak.spots.some(x => x.id === s.id && x.vi === s.vi)) { repeats = 99; break; }
  }
  ok(repeats === 0, 'picks only the leak\'s spots and avoids the last four');
  // A kind leak brings back the spots that went wrong about half the time.
  const kind = findLeaks({ grades: [
    entry('pf-bb-defend', 0, 'fold'), entry('pf-bb-defend', 1, 'fold'), entry('fl-face-cbet-draw', 2, 'fold'), entry('tn-face-bet', 0, 'fold'),
  ] }).leaks.find(l => l.id === 'folds-too-much');
  ok(kind && kind.missed === 4, 'the leak counts the four spots that went wrong');
  const r2 = rng(3); const seen = []; let back = 0;
  for (let i = 0; i < 200; i++) {
    const s = pickLeakSpot(kind, seen, r2);
    seen.push(`${s.id}#${s.vi}`);
    if (kind.spots.slice(0, 4).some(x => x.id === s.id && x.vi === s.vi)) back++;
  }
  ok(back > 70 && back < 140, `missed spots come back about half the time (${back} of 200)`);
  ok(pickLeakSpot({ spots: [] }) === null && pickLeakSpot(null) === null, 'no spots: nothing to deal');
  // Every leak spot deals.
  ok(spotsForKind('too-aggressive').every(s => dealSpot(SITUATION_BY_ID[s.id], { variantIndex: s.vi, rng: rng(5) })), 'every practice spot deals');
}

console.log(`\nleak-finder: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
