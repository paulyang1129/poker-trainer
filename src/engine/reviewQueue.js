// The review queue (spaced repetition) for the Trainer: every key decision you
// get wrong comes back later, and again less often each time you get it right.
//
// An item: { key, kind: 'spot' | 'chart', id, vi?, bb?, chart?, box, due, lastTs,
// misses }. A miss adds the item, or puts it back to box 0: due again the next
// day. A right answer moves it up a box (due again after 1, 3, 7 and 21 days);
// right in the last box takes it off the queue. Right on something that isn't
// in the queue changes nothing. Days are local calendar days (dailyPractice.js
// dayKey), so "due today" turns over at midnight. At most MAX_ITEMS, the oldest
// dropped first. Pure JS.
import { dayKey } from './dailyPractice.js';

export const BOX_DAYS = [1, 3, 7, 21];
export const MAX_ITEMS = 200;

const addDays = (ts, n) => { const d = new Date(ts); d.setDate(d.getDate() + n); return d.getTime(); };
export const dueDay = (ts, box) => dayKey(addDays(ts, BOX_DAYS[Math.min(box, BOX_DAYS.length - 1)]));

// A Trainer spot's key: its id and variant (the variant fixes the depth).
export const spotKey = (id, vi) => `spot:${id}#${vi}`;
// A chart quiz hand: the chart (situation, seat, opener, depth) and the hand.
export const chartKey = (c) => `chart:${c.mode}:${c.seat}:${c.opener || '-'}:${c.depth}:${c.hand}`;

const isDay = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s);
const num = (v, d = 0) => (Number.isFinite(v) && v >= 0 ? v : d);

export function normalizeQueue(raw) {
  if (!Array.isArray(raw)) return [];
  const seen = new Set();
  const out = [];
  for (const it of raw) {
    if (!it || typeof it !== 'object' || typeof it.key !== 'string' || seen.has(it.key)) continue;
    if (it.kind !== 'spot' && it.kind !== 'chart') continue;
    if (!isDay(it.due) || typeof it.id !== 'string') continue;
    seen.add(it.key);
    const clean = {
      key: it.key, kind: it.kind, id: it.id,
      box: Math.min(BOX_DAYS.length - 1, Math.floor(num(it.box))),
      due: it.due, lastTs: num(it.lastTs), misses: Math.max(1, Math.floor(num(it.misses, 1))),
    };
    if (it.kind === 'spot') { clean.vi = Math.floor(num(it.vi)); if (Number.isFinite(it.bb)) clean.bb = it.bb; }
    if (it.kind === 'chart' && it.chart && typeof it.chart === 'object') clean.chart = { ...it.chart };
    if (typeof it.label === 'string') clean.label = it.label.slice(0, 120);
    out.push(clean);
  }
  return out.slice(-MAX_ITEMS);
}

// item: { key, kind, id, vi?, bb?, chart?, label? } as the spot or quiz knows it.
export function recordResult(queue, item, correct, now) {
  const q = normalizeQueue(queue);
  const i = q.findIndex(x => x.key === item.key);
  if (correct) {
    if (i < 0) return q;
    const cur = q[i];
    if (cur.box >= BOX_DAYS.length - 1) return q.filter((_, k) => k !== i);
    const box = cur.box + 1;
    const next = { ...cur, box, due: dueDay(now, box), lastTs: now };
    return q.map((x, k) => (k === i ? next : x));
  }
  const base = i >= 0 ? q[i] : { key: item.key, kind: item.kind, id: item.id, misses: 0 };
  const next = {
    ...base,
    ...(item.vi !== undefined ? { vi: item.vi } : {}),
    ...(item.bb !== undefined ? { bb: item.bb } : {}),
    ...(item.chart ? { chart: item.chart } : {}),
    ...(item.label ? { label: item.label } : {}),
    box: 0, due: dueDay(now, 0), lastTs: now, misses: (base.misses || 0) + 1,
  };
  const rest = q.filter((_, k) => k !== i);
  return normalizeQueue([...rest, next]);
}

// Items due on or before today, the most overdue first (then the oldest miss).
export function dueItems(queue, now) {
  const today = dayKey(now);
  return normalizeQueue(queue).filter(x => x.due <= today)
    .sort((a, b) => (a.due < b.due ? -1 : a.due > b.due ? 1 : a.lastTs - b.lastTs));
}

// The mistakes list: newest miss first.
export const mistakesList = (queue) => [...normalizeQueue(queue)].sort((a, b) => b.lastTs - a.lastTs);

// "Due tomorrow", "Due in 5 days", "Due today", "Overdue".
export function dueText(item, now) {
  const today = dayKey(now);
  if (item.due < today) return 'Overdue';
  if (item.due === today) return 'Due today';
  const [y, m, d] = item.due.split('-').map(Number);
  const t0 = new Date(now); t0.setHours(0, 0, 0, 0);
  const days = Math.round((new Date(y, m - 1, d).getTime() - t0.getTime()) / 86_400_000);
  return days === 1 ? 'Due tomorrow' : `Due in ${days} days`;
}
