// Runs one generator job: deals its boards, picks hands that fit the player's
// line, asks the spot advisor (the app's solid regular, no randomness) for the
// right move and keeps the hands that have a clear lesson.
//
// Output of runJob: { tid, depth record, spots }, in the compact form
// src/engine/situationsGenerated.js reads (see its header).

import { adviseSpot } from '../../src/engine/spotAdvisor.js';
import { seededRng } from '../../src/engine/botBrain/rng.js';
import { cardId, handClass, HAND_PERCENTILE } from '../../src/engine/botBrain/cards.js';
import { readHand } from '../../src/engine/botBrain/handRead.js';
import { line } from './jobs.mjs';

const RANKS = ['2', '3', '4', '5', '6', '7', '8', '9', 'T', 'J', 'Q', 'K', 'A'];
const SUITS = ['s', 'h', 'd', 'c'];
const DECK = RANKS.flatMap(r => SUITS.map(s => ({ rank: r, suit: s })));
const ck = c => c.rank + c.suit;
const RV = Object.fromEntries(RANKS.map((r, i) => [r, i + 2]));
const ITER = 5000;
const NEED = { preflop: 0, flop: 3, turn: 4, river: 5 };

function hashStr(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
const shuffle = (a, rng) => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };

// The moves so far as "POS:act" entries, streets split by " / ".
export function movesString(spot) {
  const parts = [];
  let street = 'preflop', cur = [];
  for (const m of spot.log) {
    if (m.street !== street) { parts.push(cur.join(' ')); cur = []; street = m.street; }
    const a = m.act === 'fold' ? 'f' : m.act === 'check' ? 'k' : m.act === 'call' ? 'c' : `${m.allIn ? 'a' : 'r'}${+m.to.toFixed(2)}`;
    cur.push(`${m.pos}:${a}`);
  }
  parts.push(cur.join(' '));
  while (parts.length - 1 < ['preflop', 'flop', 'turn', 'river'].indexOf(spot.street)) parts.push('');
  return parts.join(' / ');
}

function advise(base, actions, heroCards, board) {
  const b = [0, 1, 2, 3, 4].map(i => board[i] ?? null);
  return adviseSpot({ ...base, actions, heroCards, board: b }, { iterations: ITER });
}
const clsOf = act => (act === 'raise' ? 'r' : act === 'call' ? 'c' : act === 'check' ? 'k' : 'f');

// Every concrete pair of cards for a hand class, avoiding `used`.
function combosOf(cls, used) {
  const a = cls[0], b = cls[1], kind = cls[2] ?? '';
  const out = [];
  for (const s1 of SUITS) for (const s2 of SUITS) {
    if (a === b) { if (SUITS.indexOf(s2) <= SUITS.indexOf(s1)) continue; }
    else if (kind === 's' ? s1 !== s2 : s1 === s2) continue;
    const c1 = { rank: a, suit: s1 }, c2 = { rank: b, suit: s2 };
    if (used.has(ck(c1)) || used.has(ck(c2))) continue;
    out.push([c1, c2]);
  }
  return out;
}
const ALL_CLASSES = Object.keys(HAND_PERCENTILE).sort((x, y) => HAND_PERCENTILE[x] - HAND_PERCENTILE[y]);

// Flop textures, so each spot type is dealt on a spread of boards.
function texture(f) {
  const v = f.map(c => RV[c.rank]).sort((x, y) => y - x);
  const suits = {}; f.forEach(c => { suits[c.suit] = (suits[c.suit] || 0) + 1; });
  const maxS = Math.max(...Object.values(suits));
  if (maxS === 3) return 'mono';
  if (v[0] === v[1] || v[1] === v[2]) return v[0] >= 12 ? 'paired-hi' : 'paired-lo';
  const hi = v[0] === 14 ? 'A' : v[0] >= 12 ? 'KQ' : v[0] >= 10 ? 'JT' : v[0] >= 8 ? 'mid' : 'low';
  const conn = v[0] - v[2] <= 4;
  const wet = conn || maxS === 2;
  return `${hi}-${wet ? 'wet' : 'dry'}`;
}
const TEXTURES = ['A-dry', 'KQ-wet', 'mid-wet', 'paired-lo', 'KQ-dry', 'low-wet', 'A-wet', 'mono', 'JT-wet', 'paired-hi', 'low-dry', 'JT-dry', 'mid-dry'];

function dealBoards(count, street, rng, offset) {
  const boards = [];
  for (let b = 0; b < count; b++) {
    const want = TEXTURES[(b + offset) % TEXTURES.length];
    let flop;
    for (let t = 0; t < 4000; t++) {
      const d = shuffle([...DECK], rng).slice(0, 3);
      if (texture(d) === want || t === 3999) { flop = d; break; }
    }
    const used = new Set(flop.map(ck));
    const rest = shuffle(DECK.filter(c => !used.has(ck(c))), rng);
    boards.push([...flop, ...rest.slice(0, NEED[street] - 3)]);
  }
  return boards;
}

// Which hands the player can hold, from what a solid player does at each of
// the player's earlier preflop decisions.
function heroRange(base, actions, log, hero) {
  let range = new Set(ALL_CLASSES);
  actions.forEach((mv, i) => {
    if (mv.pos !== hero || log[i].street !== 'preflop') return;
    const a = advise(base, actions.slice(0, i), [{ rank: '2', suit: 'c' }, { rank: '7', suit: 'd' }], []);
    const want = mv.act === 'raise' ? 'raise' : mv.act === 'call' ? 'call' : mv.act;
    range = new Set([...range].filter(c => a.chart.cells[c] === want));
  });
  return range;
}

// Does the player's own earlier move after the flop fit this hand? A check
// always fits; a call needs the hand to be worth more than folding; a bet or
// raise needs to be about as good as not betting.
function fitsLine(base, actions, log, hero, cards, board) {
  for (let i = 0; i < actions.length; i++) {
    const mv = actions[i];
    if (mv.pos !== hero || log[i].street === 'preflop' || mv.act === 'check') continue;
    const a = advise(base, actions.slice(0, i), cards, board);
    if (!a) return false;
    const val = act => Math.max(-1e9, ...a.options.filter(o => o.act === act).map(o => o.value ?? -1e9));
    if (mv.act === 'call' && !(val('call') >= val('fold'))) return false;
    if (mv.act === 'raise') {
      const other = Math.max(val('check'), val('call'), val('fold'));
      if (!(val('raise') >= other - Math.max(0.3, a.pot * 0.05))) return false;
    }
  }
  return true;
}

const r1 = x => Math.round(x * 10) / 10;

// Grade one decision from the advisor's answer: best / close / mistake per
// kind of move, with what each mistake gives up in big blinds.
//
// After the flop only sizes a solid player would really use count as the
// raise: a bet up to the pot on the flop (1.25× on the turn, 1.6× on the
// river) and a raise of up to about 1.3× the pot after calling. The advisor
// scores a deep all-in on the flop well because of how often it folds out the
// field, but folding everyone out with a set is not the lesson to teach.
function gradeOf(adv, heroStreetBet = 0, noRaise = false) {
  const postflop = adv.street !== 'preflop';
  const limit = { flop: 1, turn: 1.25, river: 1.6 }[adv.street] ?? 1;
  const tableBet = heroStreetBet + (adv.toCall ?? 0);
  const fair = o => {
    if (o.act === 'raise' && noRaise) return false;
    if (!postflop || o.act !== 'raise') return true;
    // With a short stack next to the pot, all in is a natural size.
    if (o.allIn && o.to - heroStreetBet <= 2.5 * (adv.pot + (adv.toCall ?? 0)) + 1e-9) return true;
    if (tableBet === 0) return o.to <= adv.pot * limit + 1e-9;
    return o.to - tableBet <= 1.3 * (adv.pot + adv.toCall) + 1e-9;
  };
  const classes = {};
  for (const o of adv.options.filter(fair)) {
    const c = clsOf(o.act);
    if (!classes[c] || (o.value ?? -1e9) > (classes[c].value ?? -1e9) || (o.best && !classes[c].best)) classes[c] = o;
  }
  const best = [], ok = [], costs = {};
  if (!postflop) {
    for (const [c, o] of Object.entries(classes)) {
      if (o.best) best.push(c);
      else if (o.close) ok.push(c);
      else costs[c] = o.loss != null ? r1(Math.max(0.6, o.loss)) : null;
    }
    return { best, ok, costs, classes };
  }
  const top = Math.max(...Object.values(classes).map(o => o.value));
  const closeLoss = Math.max(0.15, adv.pot * 0.03);
  for (const [c, o] of Object.entries(classes)) {
    const loss = top - o.value;
    if (loss <= 0.05) best.push(c);
    else if (loss <= closeLoss) ok.push(c);
    else costs[c] = r1(Math.max(0.6, loss));
  }
  return { best, ok, costs, classes };
}

// Preflop mistakes have no EV figure from the advisor: the cost grows with how
// far the hand is from the nearest hand a solid player plays that way.
function preflopCost(cells, cls, act) {
  const order = ALL_CLASSES;
  const i = order.indexOf(cls);
  let d = Infinity;
  order.forEach((c, j) => { if (cells[c] === act) d = Math.min(d, Math.abs(i - j)); });
  return d <= 8 ? 0.6 : d <= 20 ? 1 : d <= 40 ? 1.5 : 2;
}

const sizeOf = o => (!o || o.act !== 'raise' ? 0 : o.allIn ? 'a' : o.to);

export function runJob(job, f) {
  const rng = seededRng(hashStr(`${job.tid}@${job.depth}@${f}`));
  const L = line(job.n, job.stacks);
  job.build(L, f);
  const spot = L.spot();
  const base = { ...L.setup, hero: job.hero };
  const actions = L.setup.actions;
  const log = spot.log;
  const mv = movesString(spot);
  const spots = [];
  let opp = null, mix = null;
  // Facing an all-in with nobody else left to act: a raise is only a call.
  const others = spot.players.filter(p => p.pos !== job.hero && !p.folded);
  const othersAllIn = others.every(p => p.allIn);
  // Facing a bet that leaves the bettor with a sliver behind (a quarter of the
  // pot or less): raising them all in is a call in all but name. The advisor's
  // fold model still has them folding a share of the time, which isn't real,
  // so the decision is graded as call or fold, and a raise counts as the call.
  const committed = !othersAllIn && spot.options?.toCall > 0
    && others.every(p => p.allIn || p.stack <= 0.25 * (spot.pot + spot.options.toCall));
  const tidy = g => {
    if (othersAllIn) { delete g.costs.r; g.ok = g.ok.filter(c => c !== 'r'); g.best = g.best.filter(c => c !== 'r'); }
    if (committed) {
      delete g.costs.r; g.ok = g.ok.filter(c => c !== 'r'); g.best = g.best.filter(c => c !== 'r');
      if (g.best.includes('c')) g.ok.push('r');
      else if (g.ok.includes('c')) g.ok.push('r');
      else if (g.costs.c != null) g.costs.r = g.costs.c;
    }
    return g;
  };

  const range = heroRange(base, actions, log, job.hero);
  if (range.size < 3) return { mv, spots, opp, mix, note: `range ${range.size}` };

  if (spot.street === 'preflop') {
    // The chart: what a solid player does with every hand here.
    const probe = advise(base, actions, [{ rank: '2', suit: 'c' }, { rank: '7', suit: 'd' }], []);
    const cells = probe.chart.cells;
    mix = ['raise', 'call', 'fold'].map(a => Math.round(probe.chart.counts[a] * 100));
    opp = Object.fromEntries(probe.opponents.map(o => [o.pos, +o.range.toFixed(3)]));
    const order = ALL_CLASSES.filter(c => range.has(c));
    // Hands near the edge of a range teach the most; add a spread of clear ones.
    const picks = [];
    const edges = [];
    for (let i = 1; i < order.length; i++) if (cells[order[i]] !== cells[order[i - 1]]) edges.push(i);
    for (const e of edges) for (const k of [-2, 1, -4, 3]) { const c = order[e + k]; if (c && !picks.includes(c)) picks.push(c); }
    const nearCount = Math.min(picks.length, Math.ceil(job.hands * 0.6));
    const chosen = shuffle(picks, rng).slice(0, nearCount);
    const spread = shuffle(order.filter(c => !chosen.includes(c)), rng);
    for (const c of spread) { if (chosen.length >= job.hands) break; chosen.push(c); }
    for (const cls of chosen.sort((a, b) => HAND_PERCENTILE[a] - HAND_PERCENTILE[b])) {
      const cards = shuffle(combosOf(cls, new Set()), rng)[0];
      const adv = advise(base, actions, cards, []);
      if (!adv) continue;
      const g = tidy(gradeOf(adv, 0, committed));
      const finalCall = adv.options.some(o => o.act === 'call' && o.value != null);
      for (const c of Object.keys(g.costs)) {
        if (g.costs[c] == null || !finalCall) g.costs[c] = preflopCost(cells, cls, { r: 'raise', c: 'call', f: 'fold', k: 'check' }[c]);
      }
      if (!g.best.length || !Object.keys(g.costs).length) continue; // every move is fine: nothing to learn
      const bestRaise = g.best.includes('r') ? g.classes.r : null;
      spots.push([cls, g.best.join(''), g.ok.join(''), costStr(g.costs), sizeOf(bestRaise), adv.equity != null ? Math.round(adv.equity * 100) : null]);
    }
    return { mv, spots, opp, mix };
  }

  // After the flop: boards with a spread of textures, hands from the player's range.
  const offset = hashStr(`${job.tid}@${job.depth}`) % TEXTURES.length;
  const boards = dealBoards(job.boardsHere, spot.street, rng, offset + (job.sizeIndex ?? 0) * 5);
  const need = NEED[spot.street];
  const heroStreetBet = spot.players.find(p => p.pos === job.hero).streetBet;
  for (const board of boards) {
    const used = new Set(board.map(ck));
    const byBucket = {};
    for (const cls of range) for (const cards of combosOf(cls, used)) {
      const b = readHand(cards.map(cardId), board.slice(0, need).map(cardId)).bucket;
      (byBucket[b] = byBucket[b] || []).push(cards);
    }
    const order = ['strong', 'medium', 'air', 'draw', 'weak', 'monster'];
    for (const b of order) if (byBucket[b]) shuffle(byBucket[b], rng);
    const queue = [];
    for (let i = 0; queue.length < 40; i++) {
      let any = false;
      for (const b of order) if (byBucket[b]?.[i]) { queue.push(byBucket[b][i]); any = true; }
      if (!any) break;
    }
    let kept = 0, tries = 0;
    const seenBest = {};
    for (const cards of queue) {
      if (kept >= job.hands || tries >= 12) break;
      if (!fitsLine(base, actions, log, job.hero, cards, board)) { tries++; continue; }
      tries++;
      const adv = advise(base, actions, cards, board);
      if (!adv) continue;
      if (!opp) opp = Object.fromEntries(adv.opponents.map(o => [o.pos, +o.range.toFixed(3)]));
      const g = tidy(gradeOf(adv, heroStreetBet, committed));
      if (!g.best.length || !Object.keys(g.costs).length) continue;
      // Keep the answers varied: at most half the hands on a board with the same answer.
      const bk = g.best.join('');
      if ((seenBest[bk] ?? 0) >= Math.ceil(job.hands / 2)) continue;
      seenBest[bk] = (seenBest[bk] ?? 0) + 1;
      const bestRaise = g.best.includes('r') ? g.classes.r : null;
      spots.push([cards.map(ck).join(''), board.slice(0, need).map(ck).join(''), bk, g.ok.join(''), costStr(g.costs),
        sizeOf(bestRaise), Math.round(adv.equity * 100), bestRaise?.fe != null ? Math.round(bestRaise.fe * 100) : null]);
      kept++;
    }
  }
  return { mv, spots, opp, mix };
}

const costStr = costs => Object.entries(costs).map(([c, v]) => `${c}${v}`).join('');
