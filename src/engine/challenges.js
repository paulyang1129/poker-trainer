// Weekly challenges (second gap review #14): three Trainer goals each week
// (Monday to Sunday), like "20 river spots at 70% right", picked from a fixed
// list by the week so every device shows the same three. Progress comes from
// the graded spots saved this week (leak finder grades: street, stack, whether
// you faced a bet, right or not). A challenge met is kept for good in
// 'poker-trainer-challenges' ({ done: { [weekKey]: [ids] } }), and the first
// one earns the "Weekly challenge" badge. Each has the Trainer filters that
// deal its spots (filters). Pure.
import { weekKey, weekStart } from './progress.js';

export const CHALLENGES_KEY = 'poker-trainer-challenges';
export const CHALLENGES_PER_WEEK = 3;
const DAY = 864e5;

export const CHALLENGE_POOL = [
  { id: 'river-20', filters: { group: 'river' },   title: '20 river spots at 70% right',          count: 20, pct: 70, fits: g => g.group === 'river' },
  { id: 'preflop-30', filters: { group: 'preflop' }, title: '30 preflop spots at 80% right',        count: 30, pct: 80, fits: g => g.group === 'preflop' },
  { id: 'flop-15', filters: { group: 'flop' },    title: '15 flop spots at 65% right',           count: 15, pct: 65, fits: g => g.group === 'flop' },
  { id: 'turn-15', filters: { group: 'turn' },    title: '15 turn spots at 65% right',           count: 15, pct: 65, fits: g => g.group === 'turn' },
  { id: 'facing-20', filters: { group: 'mix', kind: 'bet' },  title: '20 spots facing a bet at 65% right',   count: 20, pct: 65, fits: g => !!g.facing },
  { id: 'short-15', filters: { group: 'mix', stack: 'short' },   title: '15 short-stack spots at 70% right',    count: 15, pct: 70, fits: g => Number(g.bb) <= 25 },
  { id: 'deep-15', filters: { group: 'mix', stack: 'deep' },    title: '15 deep-stack spots at 60% right',     count: 15, pct: 60, fits: g => Number(g.bb) >= 100 },
  { id: 'any-50', filters: { group: 'mix' },     title: '50 spots of any kind at 60% right',    count: 50, pct: 60, fits: () => true },
];

// A small hash of the week's key, so the pick is the same everywhere.
function hash(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) h = Math.imul(h ^ str.charCodeAt(i), 16777619) >>> 0;
  return h;
}

export function weekChallenges(now) {
  const key = weekKey(now);
  let h = hash(key);
  const pool = [...CHALLENGE_POOL];
  const out = [];
  while (out.length < CHALLENGES_PER_WEEK && pool.length) {
    out.push(pool.splice(h % pool.length, 1)[0]);
    h = Math.imul(h ^ (h >>> 13), 2654435761) >>> 0;
  }
  return out;
}

export function normalizeChallenges(raw) {
  let s = raw;
  if (typeof raw === 'string') { try { s = JSON.parse(raw); } catch { s = null; } }
  const done = {};
  const known = new Set(CHALLENGE_POOL.map(c => c.id));
  if (s && typeof s === 'object' && s.done && typeof s.done === 'object') {
    for (const [wk, ids] of Object.entries(s.done)) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(wk) || !Array.isArray(ids)) continue;
      const keep = [...new Set(ids.filter(id => known.has(id)))];
      if (keep.length) done[wk] = keep;
    }
  }
  return { done };
}

// This week's three with progress: played and right so far (spots graded
// this week that fit), the percent right, and whether each is met.
export function challengeProgress(grades, saved, now) {
  const start = weekStart(now).getTime();
  const end = start + 7 * DAY;
  const wk = weekKey(now);
  const done = new Set(normalizeChallenges(saved).done[wk] || []);
  const week = (Array.isArray(grades) ? grades : []).filter(g => g && Number.isFinite(g.ts) && g.ts >= start && g.ts < end);
  return weekChallenges(now).map(c => {
    const fit = week.filter(c.fits);
    const played = fit.length;
    const right = fit.filter(g => g.correct).length;
    const pct = played ? Math.round((100 * right) / played) : 0;
    const met = done.has(c.id) || (played >= c.count && pct >= c.pct);
    return { id: c.id, title: c.title, count: c.count, need: c.pct, played, right, pct, met, filters: c.filters };
  });
}

// The saved record with any challenge met this week added; newIds: just met.
export function updateChallenges(saved, grades, now) {
  const s = normalizeChallenges(saved);
  const wk = weekKey(now);
  const have = new Set(s.done[wk] || []);
  const newIds = challengeProgress(grades, s, now).filter(c => c.met && !have.has(c.id)).map(c => c.id);
  if (!newIds.length) return { saved: s, newIds };
  return { saved: { done: { ...s.done, [wk]: [...have, ...newIds] } }, newIds };
}

export const challengesMet = (saved) => Object.values(normalizeChallenges(saved).done).reduce((n, ids) => n + ids.length, 0);
