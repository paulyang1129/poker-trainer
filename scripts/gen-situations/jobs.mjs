// The Trainer's generated practice spots: every line the generator builds.
//
// A job is one spot type at one table, one set of positions and one stack
// depth: the action up to the player's decision (built on the real betting
// rules with spotBuilder), the street it's on, and how many boards and hands
// to deal it with. gen.mjs runs every job through the spot advisor (the app's
// solid regular) and keeps the hands with a clear right answer.
//
// Jobs are listed in a fixed order and every random choice is seeded from the
// job, so running the generator again gives the same spots with the same ids
// and variant indexes (saved grades and the leak finder rely on that).

import { buildSpot } from '../../src/engine/spotBuilder.js';

const SIX = 6;
export const POS_WORD = {
  UTG: 'UTG', MP: 'middle position', CO: 'cutoff', BTN: 'button', SB: 'small blind', BB: 'big blind',
};
const P = pos => POS_WORD[pos];
const cap = s => s.charAt(0).toUpperCase() + s.slice(1);
const r1 = x => Math.round(x * 10) / 10;

// A line under construction: moves are appended with the real rules checked,
// and preflop folds are filled in for everyone who isn't named.
export function line(n, stacks) {
  const setup = { players: n, hero: null, stackBB: 100, stacks, ante: 0, heroCards: [null, null], board: [null, null, null, null, null], actions: [] };
  const spot = () => buildSpot(setup);
  const push = (mv) => {
    setup.actions.push(mv);
    const s = spot();
    if (s.error) throw new Error(`${mv.pos} ${mv.act} ${mv.to ?? ''}: ${s.error.reason}`);
  };
  const reach = (pos) => {
    for (let i = 0; i < 12; i++) {
      const s = spot();
      if (s.toAct === pos) return s;
      if (!s.toAct) throw new Error(`hand over before ${pos}`);
      if (s.street !== 'preflop') throw new Error(`${pos} not to act on the ${s.street} (${s.toAct} is)`);
      push({ pos: s.toAct, act: 'fold' });
    }
    throw new Error(`never reached ${pos}`);
  };
  return {
    setup,
    spot,
    // Everyone still to act before the hand reaches pos folds (preflop only).
    to(pos) { reach(pos); return this; },
    // Everyone left to act before the flop folds.
    rest() { for (let i = 0; i < 8 && spot().street === 'preflop' && spot().toAct; i++) push({ pos: spot().toAct, act: 'fold' }); return this; },
    fold(pos) { reach(pos); push({ pos, act: 'fold' }); return this; },
    check(pos) { reach(pos); push({ pos, act: 'check' }); return this; },
    call(pos) { reach(pos); push({ pos, act: 'call' }); return this; },
    raise(pos, to) { reach(pos); push({ pos, act: 'raise', to: Math.min(r1(to), spot().options.maxTo) }); return this; },
    // A bet or raise as a share of the pot (the pot after calling for a raise).
    bet(pos, frac) { const s = reach(pos); push({ pos, act: 'raise', to: Math.min(s.options.maxTo, Math.max(1, r1(s.pot * frac))) }); return this; },
    raiseX(pos, mult) { const s = reach(pos); push({ pos, act: 'raise', to: Math.min(s.options.maxTo, Math.max(s.options.minTo, r1(s.tableBet * mult))) }); return this; },
    shove(pos) { const s = reach(pos); push({ pos, act: 'raise', to: s.options.maxTo }); return this; },
  };
}

// Open size: 2.5 BB (2 BB at 25 big blinds or less), 3 BB from the small blind.
const openTo = (pos, depth, n) => (n === 2 ? (depth <= 25 ? 2 : 2.5) : pos === 'SB' ? 3 : depth <= 25 ? 2 : 2.5);
// 3-bet size: three times in position, four times from the blinds.
const threeBetTo = (pos, open, ip) => r1(open * (ip ? 3 : 4));

// Stacks: the players in the hand at `depth`, everyone else at a spread of
// other stacks (they fold, but the table looks like a real one).
const OTHER_STACKS = [62, 140, 85, 115, 47, 180];
function stacksFor(n, live, depth, salt) {
  const seats = n === 2 ? ['BTN', 'BB'] : ['BTN', 'SB', 'BB', 'UTG', 'MP', 'CO'];
  const out = {};
  seats.forEach((p, i) => { out[p] = live.includes(p) ? depth : OTHER_STACKS[(i + salt) % OTHER_STACKS.length]; });
  return out;
}
const PRE_ORDER = ['UTG', 'MP', 'CO', 'BTN', 'SB', 'BB'];
const before = (a, b) => PRE_ORDER.indexOf(a) < PRE_ORDER.indexOf(b);
// After the flop: SB, BB, UTG, MP, CO, BTN (heads-up: BB first).
const POST = ['SB', 'BB', 'UTG', 'MP', 'CO', 'BTN'];
const inPos = (a, b) => POST.indexOf(a) > POST.indexOf(b);

const jobs = [];
const add = (j) => jobs.push(j);

// ── Preflop ──────────────────────────────────────────────────────────────────

// First in: everyone before you folds.
for (const [hero, n] of [['UTG', SIX], ['MP', SIX], ['CO', SIX], ['BTN', SIX], ['SB', SIX], ['BTN', 2]]) {
  const tid = `g-open-${n === 2 ? 'hu' : hero.toLowerCase()}`;
  const title = n === 2 ? 'First in on the button, heads-up' : `First in from ${hero === 'UTG' ? 'UTG' : `the ${P(hero)}`}`;
  for (const depth of [100, 40, 20, 12]) {
    add({ tid, title, group: 'preflop', n, hero, depth, hands: 14,
      build: L => L.to(hero), stacks: stacksFor(n, ['BTN', 'SB', 'BB', 'UTG', 'MP', 'CO'], depth, 0) });
  }
}

// Facing an open.
const VS_OPEN = [['UTG', 'MP'], ['UTG', 'CO'], ['UTG', 'BTN'], ['UTG', 'BB'], ['MP', 'CO'], ['MP', 'BTN'], ['MP', 'SB'], ['MP', 'BB'],
  ['CO', 'BTN'], ['CO', 'SB'], ['CO', 'BB'], ['BTN', 'SB'], ['BTN', 'BB'], ['SB', 'BB']];
for (const [opener, hero, n] of [...VS_OPEN.map(x => [...x, SIX]), ['BTN', 'BB', 2]]) {
  const tid = `g-vsopen-${n === 2 ? 'hu' : `${opener}-${hero}`.toLowerCase()}`;
  const title = n === 2 ? 'Big blind vs a button open, heads-up' : `${cap(P(hero))} vs ${opener === 'UTG' ? 'a UTG' : `a ${P(opener)}`} open`;
  for (const depth of [100, 40, 20]) {
    add({ tid, title, group: 'preflop', n, hero, depth, hands: 12,
      build: L => L.raise(opener, openTo(opener, depth, n)).to(hero),
      stacks: stacksFor(n, ['BTN', 'SB', 'BB', 'UTG', 'MP', 'CO'], depth, 1) });
  }
}

// Your open gets 3-bet.
const VS_3BET = [['UTG', 'CO'], ['UTG', 'BB'], ['MP', 'BTN'], ['CO', 'BTN'], ['CO', 'BB'], ['BTN', 'SB'], ['BTN', 'BB'], ['SB', 'BB']];
for (const [hero, threeBettor, n] of [...VS_3BET.map(x => [...x, SIX]), ['BTN', 'BB', 2]]) {
  const tid = `g-vs3bet-${n === 2 ? 'hu' : `${hero}-${threeBettor}`.toLowerCase()}`;
  const title = n === 2 ? 'Your button open gets 3-bet, heads-up' : `Your ${hero === 'UTG' ? 'UTG' : P(hero)} open, 3-bet by the ${P(threeBettor)}`;
  for (const depth of [100, 50, 30]) {
    const open = openTo(hero, depth, n);
    const ip = n === 2 ? false : !['SB', 'BB'].includes(threeBettor);
    add({ tid, title, group: 'preflop', n, hero, depth, hands: 10,
      build: L => L.raise(hero, open).raise(threeBettor, threeBetTo(threeBettor, open, ip)).to(hero),
      stacks: stacksFor(n, ['BTN', 'SB', 'BB', 'UTG', 'MP', 'CO'], depth, 2) });
  }
}

// Your 3-bet gets 4-bet.
const VS_4BET = [['CO', 'BTN'], ['UTG', 'BB'], ['CO', 'BB'], ['BTN', 'SB'], ['BTN', 'BB']];
for (const [opener, hero, n] of [...VS_4BET.map(x => [...x, SIX]), ['BTN', 'BB', 2]]) {
  const tid = `g-vs4bet-${n === 2 ? 'hu' : `${opener}-${hero}`.toLowerCase()}`;
  const title = n === 2 ? 'Your 3-bet gets 4-bet, heads-up' : `Your ${P(hero)} 3-bet, 4-bet by ${opener === 'UTG' ? 'UTG' : `the ${P(opener)}`}`;
  for (const depth of [100]) {
    const open = openTo(opener, depth, n);
    const ip = n === 2 ? false : !['SB', 'BB'].includes(hero);
    const tb = threeBetTo(hero, open, ip);
    add({ tid, title, group: 'preflop', n, hero, depth, hands: 10,
      build: L => L.raise(opener, open).raise(hero, tb).to(opener).raise(opener, r1(tb * 2.3)).to(hero),
      stacks: stacksFor(n, ['BTN', 'SB', 'BB', 'UTG', 'MP', 'CO'], depth, 3) });
  }
}

// Squeeze spots: an open and a call in front of you.
const SQUEEZE = [['UTG', 'CO', 'BTN'], ['MP', 'CO', 'BTN'], ['UTG', 'MP', 'BB'], ['CO', 'BTN', 'SB'], ['CO', 'BTN', 'BB'], ['MP', 'BTN', 'BB'], ['UTG', 'BTN', 'SB']];
for (const [opener, caller, hero] of SQUEEZE) {
  const tid = `g-squeeze-${opener}-${caller}-${hero}`.toLowerCase();
  const title = `${cap(P(hero))} after ${opener === 'UTG' ? 'a UTG' : `a ${P(opener)}`} open and a ${P(caller)} call`;
  for (const depth of [100, 40]) {
    add({ tid, title, group: 'preflop', n: SIX, hero, depth, hands: 10,
      build: L => L.raise(opener, openTo(opener, depth, SIX)).call(caller).to(hero),
      stacks: stacksFor(SIX, ['BTN', 'SB', 'BB', 'UTG', 'MP', 'CO'], depth, 4) });
  }
}

// Facing an all-in from a short stack.
const VS_SHOVE = [['UTG', 'BB'], ['CO', 'BTN'], ['CO', 'BB'], ['BTN', 'SB'], ['BTN', 'BB'], ['SB', 'BB']];
for (const [shover, hero, n] of [...VS_SHOVE.map(x => [...x, SIX]), ['BTN', 'BB', 2]]) {
  const tid = `g-vsshove-${n === 2 ? 'hu' : `${shover}-${hero}`.toLowerCase()}`;
  const title = n === 2 ? 'Big blind vs a button all-in, heads-up' : `${cap(P(hero))} vs ${shover === 'UTG' ? 'a UTG' : `a ${P(shover)}`} all-in`;
  for (const sb of [8, 12, 16, 22]) {
    const stacks = stacksFor(n, [hero], 60, 5);
    stacks[shover] = sb;
    add({ tid, title, group: 'preflop', n, hero, depth: sb, hands: 12,
      build: L => L.shove(shover).to(hero), stacks });
  }
}

// ── After the flop ───────────────────────────────────────────────────────────

// Single-raised pots: the opener and the one caller.
const SRP = [['UTG', 'BB', SIX], ['MP', 'BB', SIX], ['CO', 'BB', SIX], ['BTN', 'BB', SIX], ['UTG', 'CO', SIX], ['MP', 'BTN', SIX], ['CO', 'BTN', SIX], ['SB', 'BB', SIX], ['BTN', 'BB', 2]];

const vsName = (a, b, n) => (n === 2 ? 'heads-up' : `${P(a)} vs ${P(b)}`);

// The flop's action from the start of the street, by line.
//   o = opener (preflop raiser), c = caller; frac = bet size for this board
function flopBet(L, o, c, oIP, frac) {
  if (oIP) L.check(c).bet(o, frac); else L.bet(o, frac);
}

for (const [o, c, n] of SRP) {
  const oIP = n === 2 ? true : inPos(o, c);
  const key = n === 2 ? 'hu' : `${o}-${c}`.toLowerCase();
  const pre = (L, depth) => { L.raise(o, openTo(o, depth, n)); L.call(c); L.rest(); };
  const depths = n === 2 ? [100, 50, 25] : [100, 50];
  const lines = [
    { k: 'cbet', title: `C-bet as the raiser, ${vsName(o, c, n)}`, street: 'flop', hero: o,
      build: (L, d) => { pre(L, d); if (oIP) L.check(c); } },
    { k: 'vscbet', title: `Facing a c-bet, ${vsName(c, o, n)}`, street: 'flop', hero: c, sizes: [0.33, 0.66],
      build: (L, d, f) => { pre(L, d); flopBet(L, o, c, oIP, f); } },
    { k: 'vsraise', title: `${oIP ? 'Check-raised' : 'Raised'} after your c-bet, ${vsName(o, c, n)}`, street: 'flop', hero: o, sizes: [0.33, 0.5],
      build: (L, d, f) => { pre(L, d); flopBet(L, o, c, oIP, f); L.raiseX(c, 3.2); } },
    { k: 'barrel', title: `Turn after a called c-bet, ${vsName(o, c, n)}`, street: 'turn', hero: o, sizes: [0.33, 0.6],
      build: (L, d, f) => { pre(L, d); flopBet(L, o, c, oIP, f); L.call(c); if (oIP) L.check(c); } },
    { k: 'vsbarrel', title: `Facing a turn bet, ${vsName(c, o, n)}`, street: 'turn', hero: c, sizes: [0.33, 0.6],
      build: (L, d, f) => { pre(L, d); flopBet(L, o, c, oIP, f); L.call(c); flopBet(L, o, c, oIP, f + 0.1); } },
    { k: 'delayed', title: `Turn after a checked flop, ${vsName(o, c, n)}`, street: 'turn', hero: o,
      build: (L, d) => { pre(L, d); if (oIP) { L.check(c); L.check(o); L.check(c); } else { L.check(o); L.check(c); } } },
    { k: 'river', title: `River after two bets, ${vsName(o, c, n)}`, street: 'river', hero: o, sizes: [0.33, 0.6],
      build: (L, d, f) => { pre(L, d); flopBet(L, o, c, oIP, f); L.call(c); flopBet(L, o, c, oIP, 0.66); L.call(c); if (oIP) L.check(c); } },
    { k: 'vsriver', title: `Facing a river bet, ${vsName(c, o, n)}`, street: 'river', hero: c, sizes: [0.6, 1],
      build: (L, d, f) => { pre(L, d); flopBet(L, o, c, oIP, 0.5); L.call(c); flopBet(L, o, c, oIP, 0.66); L.call(c); flopBet(L, o, c, oIP, f); } },
    { k: 'riverx', title: `River after a checked turn, ${vsName(o, c, n)}`, street: 'river', hero: o,
      build: (L, d) => { pre(L, d); flopBet(L, o, c, oIP, 0.4); L.call(c); if (oIP) { L.check(c); L.check(o); L.check(c); } else { L.check(o); L.check(c); } } },
  ];
  // The caller in position gets checked to on the flop when the raiser doesn't c-bet.
  if (!oIP) lines.push({ k: 'stab', title: `Checked to you on the flop, ${vsName(c, o, n)}`, street: 'flop', hero: c,
    build: (L, d) => { pre(L, d); L.check(o); } });
  for (const ln of lines) {
    const tid = `g-${ln.k}-${key}`;
    for (const depth of depths) {
      add({ tid, title: ln.title, group: ln.street, n, hero: ln.hero, depth, boards: n === 2 ? 9 : 8, hands: 4, sizes: ln.sizes,
        build: (L, f) => ln.build(L, depth, f), stacks: stacksFor(n, [o, c], depth, 6) });
    }
  }
}

// 3-bet pots: the 3-bettor's c-bet and the caller facing it.
const THREE_BP = [['CO', 'BTN', SIX], ['BTN', 'BB', SIX], ['UTG', 'CO', SIX], ['BTN', 'BB', 2]];
for (const [o, t, n] of THREE_BP) {
  const key = n === 2 ? 'hu' : `${o}-${t}`.toLowerCase();
  const tIP = n === 2 ? false : inPos(t, o);
  const pre = (L, depth) => {
    const open = openTo(o, depth, n);
    L.raise(o, open).raise(t, threeBetTo(t, open, tIP)).call(o).rest();
  };
  const lines = [
    { k: '3bp-cbet', title: `3-bet pot c-bet, ${vsName(t, o, n)}`, hero: t, build: (L, d) => { pre(L, d); if (tIP) L.check(o); } },
    { k: '3bp-vscbet', title: `Facing a c-bet in a 3-bet pot, ${vsName(o, t, n)}`, hero: o, sizes: [0.33, 0.5],
      build: (L, d, f) => { pre(L, d); if (tIP) { L.check(o); L.bet(t, f); } else L.bet(t, f); } },
  ];
  for (const ln of lines) {
    for (const depth of [100]) {
      add({ tid: `g-${ln.k}-${key}`, title: ln.title, group: 'flop', n, hero: ln.hero, depth, boards: 12, hands: 4, sizes: ln.sizes,
        build: (L, f) => ln.build(L, depth, f), stacks: stacksFor(n, [o, t], depth, 7) });
    }
  }
}

// Three-way pots after the flop.
const MW = [
  { k: 'mw-cbet-co', title: '3-way pot: c-bet from the cutoff', hero: 'CO',
    build: L => { L.raise('CO', 2.5).call('BTN').call('BB').rest().check('BB'); } },
  { k: 'mw-vsbet-btn', title: '3-way pot: button facing a c-bet', hero: 'BTN', sizes: [0.33, 0.6],
    build: (L, f) => { L.raise('CO', 2.5).call('BTN').call('BB').rest().check('BB').bet('CO', f); } },
  { k: 'mw-vsbet-bb', title: '3-way pot: big blind facing a bet and a call', hero: 'BB', sizes: [0.33, 0.5],
    build: (L, f) => { L.raise('CO', 2.5).call('BTN').call('BB').rest().check('BB').bet('CO', f).call('BTN'); } },
  { k: 'mw-checked-co', title: '3-way pot: checked to the cutoff', hero: 'CO',
    build: L => { L.raise('UTG', 2.5).call('CO').call('BB').rest().check('BB').check('UTG'); } },
];
for (const m of MW) {
  add({ tid: `g-${m.k}`, title: m.title, group: 'flop', n: SIX, hero: m.hero, depth: 100, boards: 12, hands: 4, sizes: m.sizes,
    build: (L, f) => m.build(L, f), stacks: stacksFor(SIX, ['UTG', 'CO', 'BTN', 'BB'], 100, 8) });
}

export const JOBS = jobs;
export { before };
