// progress.js — Trainer progress over time (no browser, no React).
//
// Two sources:
//   weeks   { 'YYYY-MM-DD' (that week's Monday): { played, right } }, counted
//           with every graded spot and kept for the last MAX_WEEKS weeks, so it
//           outlives the last-200 spot grades.
//   grades  the saved spot grades (leakFinder.spotGradeEntry plus ts), for the
//           by-skill rows: street, what you face, stack depth.
// A rate is a whole percent; it is null when nothing was played.

export const MAX_WEEKS = 26;
export const CHART_WEEKS = 8;
export const MIN_FOR_SKILL = 5;   // a skill row needs this many spots before it can be called weakest

const pad = (n) => String(n).padStart(2, '0');
const keyOf = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

// The Monday that starts ts's week, at local midnight.
export function weekStart(ts) {
  const d = new Date(ts);
  d.setHours(0, 0, 0, 0);
  const back = (d.getDay() + 6) % 7; // Monday 0 … Sunday 6
  d.setDate(d.getDate() - back);
  return d;
}
export const weekKey = (ts) => keyOf(weekStart(ts));

const count = (n) => (Number.isFinite(n) && n > 0 ? Math.floor(n) : 0);
export const rateOf = (right, played) => (played > 0 ? Math.round((100 * right) / played) : null);

export function normalizeWeeks(weeks) {
  if (!weeks || typeof weeks !== 'object' || Array.isArray(weeks)) return {};
  const out = {};
  for (const [k, v] of Object.entries(weeks)) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(k) || !v || typeof v !== 'object') continue;
    const played = count(v.played);
    const right = Math.min(count(v.right), played);
    if (played) out[k] = { played, right };
  }
  const keep = Object.keys(out).sort().slice(-MAX_WEEKS);
  return Object.fromEntries(keep.map(k => [k, out[k]]));
}

// One graded spot added to its week.
export function addToWeeks(weeks, ts, correct) {
  const all = normalizeWeeks(weeks);
  const k = weekKey(ts);
  const cur = all[k] ?? { played: 0, right: 0 };
  all[k] = { played: cur.played + 1, right: cur.right + (correct ? 1 : 0) };
  return normalizeWeeks(all);
}

// Weeks rebuilt from saved grades (for players who practised before weeks were kept).
export function weeksFromGrades(grades) {
  let weeks = {};
  for (const g of Array.isArray(grades) ? grades : []) {
    if (g && Number.isFinite(g.ts)) weeks = addToWeeks(weeks, g.ts, !!g.correct);
  }
  return weeks;
}

// The last n weeks up to now, oldest first, with empty weeks in place.
export function weeklySeries(weeks, now, n = CHART_WEEKS) {
  const all = normalizeWeeks(weeks);
  const out = [];
  const start = weekStart(now);
  for (let i = n - 1; i >= 0; i--) {
    const d = new Date(start);
    d.setDate(d.getDate() - 7 * i);
    const k = keyOf(d);
    const w = all[k] ?? { played: 0, right: 0 };
    out.push({ key: k, label: `${MONTHS[d.getMonth()]} ${d.getDate()}`, played: w.played, right: w.right, rate: rateOf(w.right, w.played), current: i === 0 });
  }
  return out;
}

// "Up 8 points" style line: the last two weeks against the two before, when both
// have at least MIN_FOR_SKILL spots. null otherwise.
export function trendText(series) {
  const sum = (ws) => ws.reduce((a, w) => ({ played: a.played + w.played, right: a.right + w.right }), { played: 0, right: 0 });
  if (!Array.isArray(series) || series.length < 4) return null;
  const late = sum(series.slice(-2));
  const early = sum(series.slice(-4, -2));
  if (late.played < MIN_FOR_SKILL || early.played < MIN_FOR_SKILL) return null;
  const diff = rateOf(late.right, late.played) - rateOf(early.right, early.played);
  if (diff === 0) return 'Level with the two weeks before.';
  return `${diff > 0 ? 'Up' : 'Down'} ${Math.abs(diff)} point${Math.abs(diff) === 1 ? '' : 's'} on the two weeks before.`;
}

const STREETS = [['preflop', 'Preflop'], ['flop', 'Flop'], ['turn', 'Turn'], ['river', 'River']];
const STACKS = [['short', 'Short stack (up to 25 BB)', (bb) => bb <= 25], ['mid', 'Middle stack (26 to 60 BB)', (bb) => bb > 25 && bb <= 60], ['deep', 'Deep stack (over 60 BB)', (bb) => bb > 60]];

// Accuracy by skill from the saved grades: sections of rows.
export function skillBreakdown(grades) {
  const list = (Array.isArray(grades) ? grades : []).filter(g => g && typeof g === 'object');
  const row = (id, label, pick) => {
    const hit = list.filter(pick);
    const right = hit.filter(g => g.correct).length;
    return { id, label, played: hit.length, right, rate: rateOf(right, hit.length) };
  };
  const sections = [
    { id: 'street', title: 'By street', rows: STREETS.map(([id, label]) => row(id, label, g => g.group === id)) },
    { id: 'facing', title: 'By what you face', rows: [row('unbet', 'Nobody has bet', g => g.facing === false), row('bet', 'Facing a bet', g => g.facing === true)] },
    { id: 'stack', title: 'By stack', rows: STACKS.map(([id, label, test]) => row(id, label, g => Number.isFinite(g.bb) && test(g.bb))) },
  ].map(s => ({ ...s, rows: s.rows.filter(r => r.played > 0) })).filter(s => s.rows.length);
  // The weakest row with enough spots, if one is clearly behind (below 70%).
  let weakest = null;
  for (const s of sections) for (const r of s.rows) {
    if (r.played >= MIN_FOR_SKILL && r.rate < 70 && (!weakest || r.rate < weakest.rate)) weakest = r;
  }
  return { sections, weakest };
}
