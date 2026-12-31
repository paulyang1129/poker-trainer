// Preflop charts (Review → Charts) and the chart quiz. Each chart is what the
// app's own solid regular does with all 169 starting hands in one spot, read
// from the same advisor that grades the Trainer and Review a hand
// (spotAdvisor.adviseSpot's chart), so the charts never disagree with a grade.
//
// A spot: six-handed, { mode: 'first' (everyone folds to you) | 'vsOpen' (one
// player opened, the rest folded to you), seat, opener (vsOpen), depth (BB) }.
// Charts are worked out once and kept (a few hundred ms each). Pure JS.
import { defaultSetup, preflopOrder } from './spotBuilder.js';
import { adviseSpot } from './spotAdvisor.js';

export const CHART_DEPTHS = [100, 40, 20];
// Short stacks: shove or fold (Review → Charts → Push/fold).
export const PUSH_FOLD_DEPTHS = [10, 7, 5];
const ALL_DEPTHS = [...CHART_DEPTHS, ...PUSH_FOLD_DEPTHS];
export const CHART_MODES = [
  { id: 'first', label: 'First in' },
  { id: 'vsOpen', label: 'Vs an open' },
];
const ORDER = preflopOrder(6); // UTG, MP, CO, BTN, SB, BB
export const SEAT_NAMES = { UTG: 'Under the gun', MP: 'Middle position', CO: 'Cutoff', BTN: 'Button', SB: 'Small blind', BB: 'Big blind' };

// Seats that can be first in (the big blind is never first in: a walk) and
// the seats that can face an open from a given opener.
export const FIRST_IN_SEATS = ORDER.slice(0, 5);
export const openersFor = (seat) => ORDER.slice(0, ORDER.indexOf(seat));
export const VS_OPEN_SEATS = ORDER.slice(1);

// The open size: 2.5 BB, a little smaller when short.
export const openSize = (depth) => (depth <= 20 ? 2.2 : 2.5);

export function normalizeParams(p = {}) {
  const mode = p.mode === 'vsOpen' ? 'vsOpen' : 'first';
  const depth = ALL_DEPTHS.includes(Number(p.depth)) ? Number(p.depth) : 100;
  if (mode === 'first') {
    const seat = FIRST_IN_SEATS.includes(p.seat) ? p.seat : 'BTN';
    return { mode, seat, opener: null, depth };
  }
  const seat = VS_OPEN_SEATS.includes(p.seat) ? p.seat : 'BB';
  const ops = openersFor(seat);
  const opener = ops.includes(p.opener) ? p.opener : ops[ops.length - 1];
  return { mode, seat, opener, depth };
}

// The Review a hand setup for a chart's spot (any two hero cards: the chart
// covers every hand).
export function chartSetup(params) {
  const { mode, seat, opener, depth } = normalizeParams(params);
  const setup = { ...defaultSetup(6), hero: seat, stackBB: depth };
  setup.heroCards = [{ rank: 'A', suit: 's' }, { rank: 'K', suit: 's' }];
  const actions = [];
  for (const pos of ORDER) {
    if (pos === seat) break;
    if (mode === 'vsOpen' && pos === opener) actions.push({ pos, act: 'raise', to: openSize(depth) });
    else actions.push({ pos, act: 'fold' });
  }
  setup.actions = actions;
  return setup;
}

export const chartId = (p) => { const n = normalizeParams(p); return `${n.mode}:${n.seat}:${n.opener || '-'}:${n.depth}`; };

const cache = new Map();
// { cells: { AKs: 'raise' | 'call' | 'fold' | 'check' }, jams: { cls: true }, counts }
export function buildChart(params) {
  const id = chartId(params);
  if (cache.has(id)) return cache.get(id);
  const advice = adviseSpot(chartSetup(params), { iterations: 400 });
  const chart = advice?.chart ? { cells: advice.chart.cells, jams: advice.chart.jams || {}, counts: advice.chart.counts } : null;
  cache.set(id, chart);
  return chart;
}

// The answer for a hand: 'fold' | 'call' | 'raise' | 'jam' (a raise that is all in).
export function chartAnswer(chart, cls) {
  const act = chart?.cells?.[cls] || 'fold';
  if (act === 'raise' && chart.jams?.[cls]) return 'jam';
  return act === 'check' ? 'fold' : act;
}

// "Button, first in, 100 BB" / "Big blind vs a cutoff open, 40 BB".
export function chartTitle(params) {
  const n = normalizeParams(params);
  return n.mode === 'first'
    ? `${SEAT_NAMES[n.seat]}, first in, ${n.depth} BB`
    : `${SEAT_NAMES[n.seat]} vs ${n.opener === 'UTG' ? 'an' : 'a'} ${SEAT_NAMES[n.opener].toLowerCase()} open, ${n.depth} BB`;
}

const RANKS = 'AKQJT98765432';
// The 169 hand classes in grid order (row by row: pairs on the diagonal,
// suited above it, offsuit below).
export const GRID = [...RANKS].flatMap((a, i) => [...RANKS].map((b, j) => (i === j ? a + b : i < j ? a + b + 's' : b + a + 'o')));

// A random quiz question: a spot and a hand. Hands near the edge of the
// range (where the answer changes) come up more often than the obvious ones.
export function quizQuestion(rng = Math.random, { pushFold = false } = {}) {
  const mode = pushFold ? 'first' : rng() < 0.55 ? 'first' : 'vsOpen';
  const depths = pushFold ? PUSH_FOLD_DEPTHS : CHART_DEPTHS;
  const depth = depths[Math.floor(rng() * depths.length)];
  let params;
  if (mode === 'first') params = { mode, seat: FIRST_IN_SEATS[Math.floor(rng() * FIRST_IN_SEATS.length)], depth };
  else {
    const seat = VS_OPEN_SEATS[Math.floor(rng() * VS_OPEN_SEATS.length)];
    const ops = openersFor(seat);
    params = { mode, seat, opener: ops[Math.floor(rng() * ops.length)], depth };
  }
  params = normalizeParams(params);
  const chart = buildChart(params);
  const edge = chart ? GRID.filter(cls => isEdge(chart, cls)) : [];
  const pool = edge.length && rng() < 0.7 ? edge : GRID;
  const hand = pool[Math.floor(rng() * pool.length)];
  return { params, hand };
}

// A hand whose neighbours in the grid (same row or column) play differently.
function isEdge(chart, cls) {
  const i = GRID.indexOf(cls), r = Math.floor(i / 13), c = i % 13;
  const a = chartAnswer(chart, cls);
  return [[r - 1, c], [r + 1, c], [r, c - 1], [r, c + 1]]
    .some(([y, x]) => y >= 0 && y < 13 && x >= 0 && x < 13 && chartAnswer(chart, GRID[y * 13 + x]) !== a);
}

// "Ace-King suited" style label for a quiz miss in the review queue.
const RANK_WORD = { A: 'Ace', K: 'King', Q: 'Queen', J: 'Jack', T: 'Ten', 9: 'Nine', 8: 'Eight', 7: 'Seven', 6: 'Six', 5: 'Five', 4: 'Four', 3: 'Three', 2: 'Two' };
export function handWords(cls) {
  if (cls.length === 2) return `Pair of ${RANK_WORD[cls[0]].toLowerCase()}s`.replace('sixs', 'sixes');
  return `${RANK_WORD[cls[0]]}-${RANK_WORD[cls[1]].toLowerCase()} ${cls[2] === 's' ? 'suited' : 'offsuit'}`;
}
