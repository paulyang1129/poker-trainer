// Daily practice for the Trainer: a goal of a set of spots a day, a streak of
// days you reached it, and a short summary when a set is done (your score and
// the one spot to fix, with the spots to drill it). Like the daily goal and
// session summary in study apps.
//
// days: { 'YYYY-MM-DD': spots graded that day } (local dates), kept for MAX_DAYS.
// Pure JS: no React, window or localStorage.
import { SITUATION_BY_ID } from './situations.js';

export const DAILY_GOAL = 10;      // spots in a set, and the daily goal
export const MAX_DAYS = 120;

const pad = n => String(n).padStart(2, '0');
export function dayKey(ts) {
  const d = new Date(ts);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
const dayBefore = (ts) => { const d = new Date(ts); d.setDate(d.getDate() - 1); return d.getTime(); };

export function normalizeDays(days) {
  if (!days || typeof days !== 'object' || Array.isArray(days)) return {};
  const out = {};
  for (const [k, v] of Object.entries(days)) {
    if (/^\d{4}-\d{2}-\d{2}$/.test(k) && Number.isFinite(v) && v > 0) out[k] = Math.floor(v);
  }
  return out;
}

// One more spot graded at time ts.
export function addPracticeSpot(days, ts) {
  const clean = normalizeDays(days);
  const k = dayKey(ts);
  clean[k] = (clean[k] || 0) + 1;
  const keys = Object.keys(clean).sort();
  for (const old of keys.slice(0, Math.max(0, keys.length - MAX_DAYS))) delete clean[old];
  return clean;
}

// Today's count against the goal, and the streak: days in a row (ending today,
// or yesterday while today's goal isn't reached yet) with the goal reached.
export function practiceStatus(days, now, goal = DAILY_GOAL) {
  const clean = normalizeDays(days);
  const today = clean[dayKey(now)] || 0;
  const met = today >= goal;
  let streak = 0;
  let t = met ? now : dayBefore(now);
  while ((clean[dayKey(t)] || 0) >= goal) { streak++; t = dayBefore(t); }
  const inSet = today % goal;               // spots into the current set
  return { today, goal, met, left: Math.max(0, goal - today), streak, inSet, setsToday: Math.floor(today / goal) };
}

// The set just finished: the last `size` graded spots. Score, and the spot
// you got wrong most (ties: the latest), with every variant of it to drill,
// the ones you missed first. fix is null when everything was right.
export function setSummary(grades, size = DAILY_GOAL) {
  const set = (Array.isArray(grades) ? grades : []).slice(-size);
  const right = set.filter(g => g.correct).length;
  const misses = {};
  set.forEach((g, i) => {
    if (g.correct || !SITUATION_BY_ID[g.id]) return;
    const m = misses[g.id] || (misses[g.id] = { id: g.id, count: 0, last: 0, vis: [] });
    m.count++; m.last = i;
    if (!m.vis.includes(g.vi)) m.vis.push(g.vi);
  });
  const worst = Object.values(misses).sort((a, b) => b.count - a.count || b.last - a.last)[0];
  let fix = null;
  if (worst) {
    const sit = SITUATION_BY_ID[worst.id];
    const all = sit.variants.map((_, vi) => vi);
    const order = [...worst.vis, ...all.filter(vi => !worst.vis.includes(vi))];
    fix = {
      id: `fix-${worst.id}`, title: sit.title, missed: worst.vis.length, count: worst.count,
      tip: `You missed this ${worst.count === 1 ? 'once' : `${worst.count} times`} in your last set. Deal Hand now deals only this spot.`,
      spots: order.map(vi => ({ id: worst.id, vi })),
    };
  }
  return { right, played: set.length, fix };
}
