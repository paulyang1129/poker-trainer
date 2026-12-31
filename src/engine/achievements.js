// achievements.js — badges on the profile (no browser, no React).
//
// A badge is earned from what the app already saves (spots per day, Sit & Go
// results, profile stats), plus the best chart-quiz streak, which the quiz saves
// here. Once earned a badge stays, with the time it was first seen earned.
// Saved: { earned: { [id]: ts }, quizBest, seen: ts } under poker-trainer-achievements.
import { normalizeDays, DAILY_GOAL } from './dailyPractice.js';
import { modeTotals } from './playerStats.js';
import { challengesMet } from './challenges.js';

export const STREAK_DAYS = 7;
export const QUIZ_RUN = 10;

export const ACHIEVEMENTS = [
  { id: 'first-spot',    title: 'First spot',          how: 'Get a Trainer spot graded.' },
  { id: 'spots-100',     title: '100 spots',           how: 'Get 100 Trainer spots graded.' },
  { id: 'streak-7',      title: '7-day streak',        how: `Meet the daily goal (${DAILY_GOAL} spots) ${STREAK_DAYS} days in a row.` },
  { id: 'quiz-10',       title: 'Chart sharp',         how: `Get ${QUIZ_RUN} chart quiz hands right in a row.` },
  { id: 'bots-100',      title: '100 hands vs bots',   how: 'Play 100 hands at the Bots table.' },
  { id: 'sng-win',       title: 'Sit & Go winner',     how: 'Win a Sit & Go.' },
  { id: 'friends-first', title: 'Game night',          how: 'Play a hand at a Friends table.' },
  { id: 'challenge-1',   title: 'Weekly challenge',    how: 'Meet one of the Trainer’s weekly challenges.' },
];

const count = (n) => (Number.isFinite(n) && n > 0 ? Math.floor(n) : 0);

export function normalizeAchievements(saved) {
  const s = saved && typeof saved === 'object' && !Array.isArray(saved) ? saved : {};
  const earned = {};
  const known = new Set(ACHIEVEMENTS.map(a => a.id));
  if (s.earned && typeof s.earned === 'object') {
    for (const [id, ts] of Object.entries(s.earned)) if (known.has(id) && Number.isFinite(ts)) earned[id] = ts;
  }
  return { earned, quizBest: count(s.quizBest), seen: count(s.seen) };
}

// The longest run of days in a row that met the daily goal.
export function bestStreak(days, goal = DAILY_GOAL) {
  const met = Object.entries(normalizeDays(days)).filter(([, n]) => n >= goal).map(([k]) => k).sort();
  let best = 0;
  let run = 0;
  let prev = null;
  for (const k of met) {
    const [y, m, d] = k.split('-').map(Number);
    const t = Date.UTC(y, m - 1, d);
    run = prev != null && t - prev === 864e5 ? run + 1 : 1;
    best = Math.max(best, run);
    prev = t;
  }
  return best;
}

// Which badges the saved data shows are met.
export function metAchievements({ practiceDays = {}, sngResults = [], playerStats = null, quizBest = 0, challenges = null } = {}) {
  const spots = Object.values(normalizeDays(practiceDays)).reduce((a, n) => a + n, 0);
  const bots = modeTotals(playerStats, 'bots').hands;
  const friends = modeTotals(playerStats, 'friends').hands;
  const met = {
    'first-spot': spots >= 1,
    'spots-100': spots >= 100,
    'streak-7': bestStreak(practiceDays) >= STREAK_DAYS,
    'quiz-10': quizBest >= QUIZ_RUN,
    'bots-100': bots >= 100,
    'sng-win': (Array.isArray(sngResults) ? sngResults : []).some(r => r && r.place === 1),
    'friends-first': friends >= 1,
    'challenge-1': challengesMet(challenges) >= 1,
  };
  return ACHIEVEMENTS.filter(a => met[a.id]).map(a => a.id);
}

// Saved badges with any newly met ones added at `now`. newIds: the ones added.
export function updateAchievements(saved, data, now) {
  const s = normalizeAchievements(saved);
  const newIds = metAchievements({ ...data, quizBest: Math.max(s.quizBest, count(data?.quizBest)) }).filter(id => !s.earned[id]);
  const earned = { ...s.earned };
  for (const id of newIds) earned[id] = now;
  return { saved: { ...s, earned }, newIds };
}

// Badges for the profile, earned ones first in the order earned; unseen: earned
// since the profile last showed them.
export function achievementList(saved) {
  const s = normalizeAchievements(saved);
  return ACHIEVEMENTS.map(a => ({ ...a, earnedAt: s.earned[a.id] ?? null, unseen: !!s.earned[a.id] && s.earned[a.id] > s.seen }))
    .sort((a, b) => (a.earnedAt == null) - (b.earnedAt == null) || (a.earnedAt ?? 0) - (b.earnedAt ?? 0));
}
