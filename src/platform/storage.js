// All saved data lives here: session stats, the chip bank, hand history and
// small preferences. Everything goes through localStorage. In the iPhone and
// Android app every key is also kept in Capacitor Preferences, loaded back
// before the app draws (platform/nativeStorage.js), so the screens keep these
// synchronous calls and iOS clearing the web view's storage loses nothing.
import { addHand, emptyPlayerStats, normalizePlayerStats } from '../engine/playerStats.js';
import { SYNCED_KEYS, STARTING_BANK } from '../engine/cloudSave.js';
import { parseBank, noteAfterBankChange } from './botTableNote.js';
import { normalizeCollection } from '../engine/cosmetics.js';
import { addPracticeSpot, normalizeDays } from '../engine/dailyPractice.js';
import { SETTINGS_KEY, normalizeSettings } from '../engine/settings.js';
import { normalizeQueue, recordResult } from '../engine/reviewQueue.js';
import { addToWeeks, normalizeWeeks, weeksFromGrades } from '../engine/progress.js';
import { normalizeAchievements, updateAchievements } from '../engine/achievements.js';
import { RESULTS_KEY, normalizeResults, addResult, resultPoint } from '../engine/results.js';
import { CHALLENGES_KEY, normalizeChallenges, updateChallenges } from '../engine/challenges.js';

// Every write goes through these two, so cloud save (platform/cloudSync.js)
// hears about each change to a key it carries ('poker-saved-data-changed').
const SYNCED = new Set(SYNCED_KEYS);
function changed(key) {
  if (!SYNCED.has(key)) return;
  try { window.dispatchEvent(new CustomEvent('poker-saved-data-changed', { detail: { key } })); } catch {}
}
function setSaved(key, value) {
  localStorage.setItem(key, value); // throws on a full quota: callers catch
  changed(key);
}
function removeSaved(key) {
  localStorage.removeItem(key);
  changed(key);
}

// ── Cloud save: the synced keys as stored strings ────────────────────────────
export function readSyncedItems() {
  const items = {};
  try {
    for (const key of SYNCED_KEYS) {
      const v = localStorage.getItem(key);
      if (v != null) items[key] = v;
    }
  } catch {}
  return items;
}

// Replaces every synced key with the save's copy (a key the save lacks is
// removed, so the screens fall back to their defaults). No change events: the
// page reloads after this so every screen reads the new data.
export function writeSyncedItems(items) {
  try {
    for (const key of SYNCED_KEYS) {
      if (typeof items?.[key] === 'string') localStorage.setItem(key, items[key]);
      else localStorage.removeItem(key);
    }
  } catch {}
}

const KEY = 'poker-trainer-v1-stats';

const defaults = () => ({
  totalHands: 0,
  correctDecisions: 0,
  totalDecisions: 0,
  byStreet: {
    preflop: { correct: 0, total: 0 },
    flop:    { correct: 0, total: 0 },
    turn:    { correct: 0, total: 0 },
    river:   { correct: 0, total: 0 },
  },
  recentHands: [], // last 20, { ts, total, correct }
});

// A count from saved data: a finite number of at least 0, else 0.
const count = v => (Number.isFinite(v) && v >= 0 ? v : 0);
const isObj = v => !!v && typeof v === 'object' && !Array.isArray(v);

// Saved stats can be from an older version or damaged (null fields, wrong types).
// Each field that doesn't have the right shape falls back to its default, so the
// stats panel and recordHand never meet a null.
export function normalizeStats(p) {
  const d = defaults();
  if (!isObj(p)) return d;
  const byStreet = {};
  for (const street of Object.keys(d.byStreet)) {
    const b = isObj(p.byStreet) ? p.byStreet[street] : null;
    byStreet[street] = isObj(b) ? { correct: count(b.correct), total: count(b.total) } : d.byStreet[street];
  }
  const recentHands = Array.isArray(p.recentHands)
    ? p.recentHands.filter(h => isObj(h) && Number.isFinite(h.total) && Number.isFinite(h.correct)).slice(0, 20)
    : d.recentHands;
  return {
    ...d, ...p,
    totalHands: count(p.totalHands),
    correctDecisions: count(p.correctDecisions),
    totalDecisions: count(p.totalDecisions),
    byStreet,
    recentHands,
  };
}

export function loadStats() {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return defaults();
    return normalizeStats(JSON.parse(raw));
  } catch {
    return defaults();
  }
}

export function recordHand(decisions) {
  const stats = loadStats();
  stats.totalHands += 1;

  decisions.forEach(d => {
    stats.totalDecisions += 1;
    const st = stats.byStreet[d.street];
    if (st) st.total += 1;
    if (d.isCorrect) {
      stats.correctDecisions += 1;
      if (st) st.correct += 1;
    }
  });

  const correct = decisions.filter(d => d.isCorrect).length;
  stats.recentHands = [
    { ts: Date.now(), total: decisions.length, correct },
    ...stats.recentHands,
  ].slice(0, 20);

  try { setSaved(KEY, JSON.stringify(stats)); } catch {}
  return stats;
}

export function resetStats() {
  try { removeSaved(KEY); } catch {}
  return defaults();
}

// ── Bot Practice chip persistence (separate from Trainer) ────────────────────

export const BOT_CHIPS_KEY = 'poker-trainer-botpractice-chips';

// A damaged or edited bank (not a number, negative, fractional) reads as a
// whole number of chips, or the starting bank when there's nothing usable.
export function loadBotChips() {
  try {
    const raw = localStorage.getItem(BOT_CHIPS_KEY);
    if (!raw) return { player: STARTING_BANK };
    return { player: parseBank(JSON.parse(raw), STARTING_BANK) };
  } catch {
    return { player: STARTING_BANK };
  }
}

// source: who changed the bank. Bot Practice saves its own changes with
// source 'table' and ignores those events; anything else (the header's + Chips,
// a progress reset) is news to an open table. A change from anywhere else also
// goes to the reserve of a cash table saved in this tab, so a reload seats you
// with the same stack (the open table rewrites its note too, when it hears).
// A bank that isn't a whole, non-negative number of chips is never saved.
export function saveBotChips(player, source = 'other') {
  const n = Number(player);
  if (!Number.isFinite(n) || n < 0) return;
  const chips = Math.floor(n);
  try {
    const before = source === 'table' ? null : loadBotChips().player;
    setSaved(BOT_CHIPS_KEY, JSON.stringify({ player: chips }));
    if (before != null && chips !== before) moveBankChangeToSavedTable(chips - before);
    window.dispatchEvent(new CustomEvent('poker-chips-changed', { detail: { player: chips, source } }));
  } catch {}
}

// Moves the bank by delta chips (never below 0), reading the saved bank first.
// The Bots table writes its changes this way, as "what my stack did", never as
// a total remembered from when it sat down: another tab (the shop, free chips)
// may have changed the bank since, and a total would undo that.
// Returns the bank after the change.
export function addBotChips(delta, source = 'other') {
  const d = Math.trunc(Number(delta));
  const cur = loadBotChips().player;
  if (!Number.isFinite(d) || d === 0) {
    // Nothing saved yet (a new player sitting down): the bank is written now, as
    // it always was when a table seated, so it's there for everything that reads it.
    try { if (localStorage.getItem(BOT_CHIPS_KEY) == null) saveBotChips(cur, source); } catch {}
    return cur;
  }
  const next = Math.max(0, cur + d);
  saveBotChips(next, source);
  return next;
}

// The Bots table notes this tab keeps (BotPractice): the table, its hand, a
// finished table on screen.
export const BOTS_RESUME_KEYS = ['bots', 'bots-hand', 'bots-over'];

function moveBankChangeToSavedTable(delta) {
  for (const key of ['bots', 'bots-over']) {
    const note = loadResume(key);
    const next = noteAfterBankChange(note, delta);
    if (next !== note) saveResume(key, next);
  }
}

// Forget the Bots table this tab kept (cloud save replaced the bank under it).
export function clearBotsResume() {
  for (const key of BOTS_RESUME_KEYS) clearResume(key);
}

// ── Chip shop: when each free package was last claimed ───────────────────────
export const SHOP_CLAIMS_KEY = 'poker-trainer-chip-shop';
const SHOP_KEY = SHOP_CLAIMS_KEY;

export function loadShopClaims() {
  try {
    const claims = JSON.parse(localStorage.getItem(SHOP_KEY))?.claims;
    return isObj(claims) ? claims : {};
  } catch { return {}; }
}

export function saveShopClaims(claims) {
  try { setSaved(SHOP_KEY, JSON.stringify({ claims })); } catch {}
}

// ── Item shop: the items you bought and the ones you wear ────────────────────
// Rules in engine/cosmetics.js. Every change tells the screens
// ('poker-items-changed'), so a table shows a new frame straight away.
export const ITEMS_KEY = 'poker-trainer-items';

export function loadItems() {
  try { return normalizeCollection(JSON.parse(localStorage.getItem(ITEMS_KEY))); } catch { return normalizeCollection(null); }
}

export function saveItems(collection) {
  const clean = normalizeCollection(collection);
  try {
    setSaved(ITEMS_KEY, JSON.stringify(clean));
    window.dispatchEvent(new CustomEvent('poker-items-changed', { detail: clean }));
  } catch {}
  return clean;
}

// ── Hand history (Bot Practice) ──────────────────────────────────────────────
// Records are built by src/engine/handHistory.js.

export const HISTORY_KEY = '__POKER_HAND_HISTORY__';
const MAX_HANDS = 100;

export function saveHandToHistory(record) {
  try {
    // A damaged history (not JSON, or not a list) starts over rather than
    // making every later save fail.
    let history = [];
    try { history = JSON.parse(localStorage.getItem(HISTORY_KEY) || '[]'); } catch { history = []; }
    if (!Array.isArray(history)) history = [];
    history.push(record);
    // Evict oldest when over cap
    const capped = history.length > MAX_HANDS
      ? history.slice(history.length - MAX_HANDS)
      : history;
    setSaved(HISTORY_KEY, JSON.stringify(capped));
    window.dispatchEvent(new CustomEvent('poker-history-updated'));
  } catch { /* quota or parse error — game continues unaffected */ }
}

export function loadHandHistory() {
  try {
    const raw = localStorage.getItem(HISTORY_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch { return []; }
}

export function clearHandHistory() {
  try { removeSaved(HISTORY_KEY); } catch {}
}

// ── Preferences (tab, player name and avatar, Trainer bot style) ─────────────

export function loadPref(key, fallback = '') {
  try { return localStorage.getItem(key) || fallback; } catch { return fallback; }
}

export function savePref(key, value) {
  try { setSaved(key, value); } catch {}
}

// Per-tab values (sessionStorage): gone when the tab closes, kept across a reload.
export function loadTabPref(key, fallback = '') {
  try { return sessionStorage.getItem(key) || fallback; } catch { return fallback; }
}

export function saveTabPref(key, value) {
  try { sessionStorage.setItem(key, value); } catch {}
}

// ── Where you were (a reload puts you back) ──────────────────────────────────
// Each screen keeps a small note of what's open (the Trainer spot you were on,
// the Bots table you sat at, the Odds you typed) in sessionStorage: it lives as
// long as this browser tab, so a refresh comes back to the same place while a
// new tab starts fresh. Rules for what comes back are in each screen.
const RESUME_PREFIX = 'poker-trainer-resume-';

export function loadResume(key) {
  try {
    const raw = sessionStorage.getItem(RESUME_PREFIX + key);
    if (!raw) return null;
    const v = JSON.parse(raw);
    return v && typeof v === 'object' ? v : null;
  } catch { return null; }
}

export function saveResume(key, value) {
  try {
    if (value == null) sessionStorage.removeItem(RESUME_PREFIX + key);
    else sessionStorage.setItem(RESUME_PREFIX + key, JSON.stringify(value));
  } catch {}
}

export const clearResume = (key) => saveResume(key, null);

// ── Trainer practice situations ──────────────────────────────────────────────
// Per situation: how often it was played and how often the key decision was right.
const DRILL_KEY = 'poker-trainer-situations';

export function loadDrillStats() {
  try {
    const all = JSON.parse(localStorage.getItem(DRILL_KEY));
    if (!isObj(all)) return {};
    // Keep only entries with the { played, correct } shape.
    return Object.fromEntries(Object.entries(all)
      .filter(([, s]) => isObj(s))
      .map(([id, s]) => [id, { played: count(s.played), correct: count(s.correct) }]));
  } catch { return {}; }
}

export function recordDrill(id, correct) {
  const all = loadDrillStats();
  const s = all[id] || { played: 0, correct: 0 };
  all[id] = { played: s.played + 1, correct: s.correct + (correct ? 1 : 0) };
  try { setSaved(DRILL_KEY, JSON.stringify(all)); } catch {}
  return all;
}

export function resetDrillStats() {
  try { removeSaved(DRILL_KEY); } catch {}
  return {};
}

// What you did in each graded spot and what was right (engine/leakFinder.js
// spotGradeEntry), newest last, for the leak finder. Last 200 kept.
const SPOT_GRADES_KEY = 'poker-trainer-spot-grades';
const MAX_SPOT_GRADES = 200;

export function loadSpotGrades() {
  try {
    const all = JSON.parse(localStorage.getItem(SPOT_GRADES_KEY));
    return Array.isArray(all) ? all.filter(isObj).slice(-MAX_SPOT_GRADES) : [];
  } catch { return []; }
}

export function recordSpotGrade(entry) {
  const now = Date.now();
  const all = [...loadSpotGrades(), { ...entry, ts: now }].slice(-MAX_SPOT_GRADES);
  try { setSaved(SPOT_GRADES_KEY, JSON.stringify(all)); } catch {}
  recordPracticeSpot();
  recordProgressWeek(now, !!entry?.correct);
  recordChallenges(all, now);
  checkAchievements(now);
  return all;
}

// Trainer progress over time (engine/progress.js): spots and right answers per
// week, kept past the last 200 grades. The first load builds it from the saved
// grades for players who practised before it was kept.
export const PROGRESS_KEY = 'poker-trainer-progress';

export function loadProgressWeeks() {
  try {
    const raw = localStorage.getItem(PROGRESS_KEY);
    if (raw == null) return weeksFromGrades(loadSpotGrades());
    return normalizeWeeks(JSON.parse(raw));
  } catch { return {}; }
}

function recordProgressWeek(ts, correct) {
  try {
    const had = localStorage.getItem(PROGRESS_KEY) != null;
    // Built from the grades (which already hold this spot) the first time.
    const weeks = had ? addToWeeks(loadProgressWeeks(), ts, correct) : weeksFromGrades(loadSpotGrades());
    setSaved(PROGRESS_KEY, JSON.stringify(weeks));
  } catch {}
}

// Trainer daily goal: spots graded per day (engine/dailyPractice.js), counted
// with every graded spot above.
const PRACTICE_DAYS_KEY = 'poker-trainer-practice-days';

export function loadPracticeDays() {
  try { return normalizeDays(JSON.parse(localStorage.getItem(PRACTICE_DAYS_KEY))); } catch { return {}; }
}

function recordPracticeSpot() {
  try { setSaved(PRACTICE_DAYS_KEY, JSON.stringify(addPracticeSpot(loadPracticeDays(), Date.now()))); } catch {}
}

// ── Lifetime player stats (the profile) ──────────────────────────────────────
// Every hand you play at the Trainer, the Bots table or a Friends table adds to
// these (rules in engine/playerStats.js). There is deliberately no reset.
const PLAYER_STATS_KEY = 'poker-trainer-player-stats';

export function loadPlayerStats() {
  try { return normalizePlayerStats(JSON.parse(localStorage.getItem(PLAYER_STATS_KEY))); } catch { return emptyPlayerStats(); }
}

// mode: 'trainer' | 'bots' | 'friends'; summary from engine/playerStats.js;
// graded: { decisions, good } for graded hands (Trainer).
export function recordPlayerHand(mode, summary, graded = null) {
  if (!summary) return loadPlayerStats();
  const next = addHand(loadPlayerStats(), mode, summary, graded);
  try {
    setSaved(PLAYER_STATS_KEY, JSON.stringify(next));
    window.dispatchEvent(new CustomEvent('poker-player-stats-changed'));
  } catch {}
  checkAchievements();
  return next;
}

// ── Results over time (profile graph, engine/results.js) ─────────────────────
export function loadResults() {
  try { return normalizeResults(localStorage.getItem(RESULTS_KEY) || '[]'); } catch { return []; }
}
// One finished Bots or Friends hand (a hand-history record; Friends through
// friendHands.friendToRecord). Never throws: a graph point isn't worth a crash.
export function recordResultHand(mode, record) {
  try {
    const me = (record?.players || []).find(p => p.id === 'player');
    const net = record?.result?.playerNet ?? me?.net;
    const point = resultPoint(record, mode, Number(net));
    if (!point) return;
    setSaved(RESULTS_KEY, JSON.stringify(addResult(loadResults(), point)));
    window.dispatchEvent(new CustomEvent('poker-results-changed'));
  } catch {}
}

// ── Sit & Go results ─────────────────────────────────────────────────────────
// One line per finished tournament (newest last, the last 50 kept), for the
// Sit & Go setup screen's record: played, won, cashed and net chips.
const SNG_KEY = 'poker-trainer-sng-results';

export function loadSngResults() {
  try {
    const list = JSON.parse(localStorage.getItem(SNG_KEY));
    if (!Array.isArray(list)) return [];
    return list.filter(r => isObj(r) && Number.isFinite(r.place) && Number.isFinite(r.entry))
      .map(r => ({ ts: count(r.ts), levelId: String(r.levelId ?? ''), players: count(r.players), place: count(r.place), entry: count(r.entry), prize: count(r.prize) }));
  } catch { return []; }
}

export function recordSngResult(r) {
  const list = [...loadSngResults(), { ts: Date.now(), ...r }].slice(-50);
  try { setSaved(SNG_KEY, JSON.stringify(list)); } catch {}
  checkAchievements();
  return list;
}

// ── Cloud save: this device's link to a saved account (never synced) ─────────
// { userId, rev, dirty }: whose save this device keeps up to date, the save's
// revision it last matched, and whether it has changes not yet sent.
const CLOUD_META_KEY = 'poker-trainer-cloud';

export function loadCloudMeta() {
  try {
    const m = JSON.parse(localStorage.getItem(CLOUD_META_KEY));
    if (!isObj(m) || typeof m.userId !== 'string') return null;
    return { userId: m.userId, rev: count(m.rev), dirty: !!m.dirty };
  } catch { return null; }
}

export function saveCloudMeta(meta) {
  try {
    if (meta) localStorage.setItem(CLOUD_META_KEY, JSON.stringify(meta));
    else localStorage.removeItem(CLOUD_META_KEY);
  } catch {}
}

// Keys of the account's cloud save that this version of the app doesn't know
// (engine/cloudSave.js unknownItems): { userId, items }. Kept so this
// version's saves carry them along. Never synced itself.
const CLOUD_UNKNOWN_KEY = 'poker-trainer-cloud-unknown';

export function loadCloudUnknown(userId) {
  try {
    const m = JSON.parse(localStorage.getItem(CLOUD_UNKNOWN_KEY));
    return isObj(m) && m.userId === userId && isObj(m.items) ? m.items : {};
  } catch { return {}; }
}

export function saveCloudUnknown(userId, items) {
  try {
    if (userId && items && Object.keys(items).length) localStorage.setItem(CLOUD_UNKNOWN_KEY, JSON.stringify({ userId, items }));
    else localStorage.removeItem(CLOUD_UNKNOWN_KEY);
  } catch {}
}

// ── Friends chat: players whose messages you hid ("Hide this player's messages"
// on their card). Per table code, this device only, never synced:
// { [code]: [key, …] } with the per-table keys the server puts on chat lines
// (engine/friendServer.js watcherKey). The newest HIDDEN_TABLES tables are kept.
const CHAT_HIDDEN_KEY = 'poker-trainer-chat-hidden';
const HIDDEN_TABLES = 20;
const HIDDEN_KEY_RE = /^w[a-z0-9]{1,30}$/;

export function loadHiddenChat(code) {
  try {
    const m = JSON.parse(localStorage.getItem(CHAT_HIDDEN_KEY));
    const list = isObj(m) && Object.prototype.hasOwnProperty.call(m, code) && Array.isArray(m[code]) ? m[code] : [];
    return list.filter(k => typeof k === 'string' && HIDDEN_KEY_RE.test(k));
  } catch { return []; }
}

export function saveHiddenChat(code, keys) {
  try {
    if (typeof code !== 'string' || !/^[A-Z0-9]{5}$/.test(code)) return;
    let m = {};
    try { const old = JSON.parse(localStorage.getItem(CHAT_HIDDEN_KEY)); if (isObj(old)) m = old; } catch {}
    delete m[code];
    const clean = [...new Set(keys || [])].filter(k => typeof k === 'string' && HIDDEN_KEY_RE.test(k)).slice(0, 50);
    if (clean.length) m[code] = clean;                 // last in: the newest table
    const codes = Object.keys(m);
    for (const c of codes.slice(0, Math.max(0, codes.length - HIDDEN_TABLES))) delete m[c];
    if (Object.keys(m).length) localStorage.setItem(CHAT_HIDDEN_KEY, JSON.stringify(m));
    else localStorage.removeItem(CHAT_HIDDEN_KEY);
  } catch {}
}

// ── Settings (the Settings sheet; engine/settings.js) ────────────────────────
// One object; ui/settings.js keeps the live copy and tells the screens.
export { SETTINGS_KEY };

export function loadSettings(opts) {
  try { return normalizeSettings(JSON.parse(localStorage.getItem(SETTINGS_KEY)), opts); } catch { return normalizeSettings(null, opts); }
}

export function saveSettings(settings, opts) {
  const clean = normalizeSettings(settings, opts);
  try { setSaved(SETTINGS_KEY, JSON.stringify(clean)); } catch {}
  return clean;
}

// ── Erase this device (Your data → Delete account / Erase this device) ───────
// Every key the app keeps in this browser: localStorage keys of ours and this
// tab's resume notes. Cloud save's own sign-in token is Supabase's (sb-*).
// (The tests' stand-in cloud server, __POKER_FAKE_CLOUD__, plays the server, not this device.)
const OUR_KEY = k => !k.startsWith('__POKER_FAKE_CLOUD') && (k.startsWith('poker-') || k.startsWith('__POKER') || k === 'playerName' || k === 'playerAvatar');
export function eraseDeviceData() {
  for (const store of [() => localStorage, () => sessionStorage]) {
    try {
      const s = store();
      const keys = [];
      for (let i = 0; i < s.length; i++) { const k = s.key(i); if (k && OUR_KEY(k)) keys.push(k); }
      keys.forEach(k => s.removeItem(k));
    } catch {}
  }
}

// ── Trainer review queue (engine/reviewQueue.js) ─────────────────────────────
export const REVIEW_QUEUE_KEY = 'poker-trainer-review-queue';

export function loadReviewQueue() {
  try { return normalizeQueue(JSON.parse(localStorage.getItem(REVIEW_QUEUE_KEY))); } catch { return []; }
}

// A graded answer for a spot or chart hand (item as recordResult takes it).
export function recordReviewResult(item, correct, now = Date.now()) {
  const next = recordResult(loadReviewQueue(), item, correct, now);
  try {
    setSaved(REVIEW_QUEUE_KEY, JSON.stringify(next));
    window.dispatchEvent(new CustomEvent('poker-review-queue-changed'));
  } catch {}
  return next;
}

// Badges (engine/achievements.js): worked out from what's saved here, kept once
// earned. checkAchievements adds any newly met; noteQuizRun saves the best chart
// quiz streak; markAchievementsSeen clears the New marks once the profile shows them.
export const ACHIEVEMENTS_KEY = 'poker-trainer-achievements';

export function loadAchievements() {
  try { return normalizeAchievements(JSON.parse(localStorage.getItem(ACHIEVEMENTS_KEY))); } catch { return normalizeAchievements(null); }
}

// Weekly challenges (engine/challenges.js): what's met is kept for good.
export function loadChallenges() {
  try { return normalizeChallenges(localStorage.getItem(CHALLENGES_KEY) || '{}'); } catch { return { done: {} }; }
}
function recordChallenges(grades, now) {
  try {
    const { saved, newIds } = updateChallenges(loadChallenges(), grades, now);
    if (!newIds.length) return;
    setSaved(CHALLENGES_KEY, JSON.stringify(saved));
    window.dispatchEvent(new CustomEvent('poker-challenges-changed', { detail: { newIds } }));
  } catch {}
}

export function checkAchievements(now = Date.now()) {
  const { saved, newIds } = updateAchievements(loadAchievements(), {
    practiceDays: loadPracticeDays(), sngResults: loadSngResults(), playerStats: loadPlayerStats(), challenges: loadChallenges(),
  }, now);
  if (newIds.length) {
    try { setSaved(ACHIEVEMENTS_KEY, JSON.stringify(saved)); } catch {}
    try { window.dispatchEvent(new CustomEvent('poker-achievements-changed', { detail: { newIds } })); } catch {}
  }
  return { saved, newIds };
}

export function noteQuizRun(streak) {
  const cur = loadAchievements();
  if (!(streak > cur.quizBest)) return;
  try { setSaved(ACHIEVEMENTS_KEY, JSON.stringify({ ...cur, quizBest: Math.floor(streak) })); } catch {}
  checkAchievements();
}

export function markAchievementsSeen(now = Date.now()) {
  const cur = loadAchievements();
  if (!Object.values(cur.earned).some(ts => ts > cur.seen)) return;
  try { setSaved(ACHIEVEMENTS_KEY, JSON.stringify({ ...cur, seen: now })); } catch {}
}
