// All saved data lives here: session stats, the chip bank, hand history and
// small preferences. Everything goes through localStorage today. A native build
// can swap this one file for Capacitor Preferences without touching the screens.
import { addHand, emptyPlayerStats, normalizePlayerStats } from '../engine/playerStats.js';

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

export function loadStats() {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return defaults();
    const p = JSON.parse(raw);
    return { ...defaults(), ...p, byStreet: { ...defaults().byStreet, ...p.byStreet } };
  } catch {
    return defaults();
  }
}

export function recordHand(decisions) {
  const stats = loadStats();
  stats.totalHands += 1;

  decisions.forEach(d => {
    stats.totalDecisions += 1;
    stats.byStreet[d.street].total += 1;
    if (d.isCorrect) {
      stats.correctDecisions += 1;
      stats.byStreet[d.street].correct += 1;
    }
  });

  const correct = decisions.filter(d => d.isCorrect).length;
  stats.recentHands = [
    { ts: Date.now(), total: decisions.length, correct },
    ...stats.recentHands,
  ].slice(0, 20);

  try { localStorage.setItem(KEY, JSON.stringify(stats)); } catch {}
  return stats;
}

export function resetStats() {
  try { localStorage.removeItem(KEY); } catch {}
  return defaults();
}

// ── Bot Practice chip persistence (separate from Trainer) ────────────────────

const BOT_CHIPS_KEY = 'poker-trainer-botpractice-chips';

export function loadBotChips() {
  try {
    const raw = localStorage.getItem(BOT_CHIPS_KEY);
    if (!raw) return { player: 1_000_000 };
    const p = JSON.parse(raw);
    return { player: p.player ?? 1_000_000 };
  } catch {
    return { player: 1_000_000 };
  }
}

// source: who changed the bank. Bot Practice saves its own changes with
// source 'table' and ignores those events; anything else (the header's + Chips,
// a progress reset) is news to an open table.
export function saveBotChips(player, source = 'other') {
  try {
    localStorage.setItem(BOT_CHIPS_KEY, JSON.stringify({ player }));
    window.dispatchEvent(new CustomEvent('poker-chips-changed', { detail: { player, source } }));
  } catch {}
}

// ── Chip shop: when each free package was last claimed ───────────────────────
const SHOP_KEY = 'poker-trainer-chip-shop';

export function loadShopClaims() {
  try { return JSON.parse(localStorage.getItem(SHOP_KEY))?.claims || {}; } catch { return {}; }
}

export function saveShopClaims(claims) {
  try { localStorage.setItem(SHOP_KEY, JSON.stringify({ claims })); } catch {}
}

// ── Hand history (Bot Practice) ──────────────────────────────────────────────
// Records are built by src/engine/handHistory.js.

export const HISTORY_KEY = '__POKER_HAND_HISTORY__';
const MAX_HANDS = 100;

export function saveHandToHistory(record) {
  try {
    const raw     = localStorage.getItem(HISTORY_KEY);
    const history = raw ? JSON.parse(raw) : [];
    history.push(record);
    // Evict oldest when over cap
    const capped = history.length > MAX_HANDS
      ? history.slice(history.length - MAX_HANDS)
      : history;
    localStorage.setItem(HISTORY_KEY, JSON.stringify(capped));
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
  try { localStorage.removeItem(HISTORY_KEY); } catch {}
}

// ── Preferences (tab, player name and avatar, Trainer bot style) ─────────────

export function loadPref(key, fallback = '') {
  try { return localStorage.getItem(key) || fallback; } catch { return fallback; }
}

export function savePref(key, value) {
  try { localStorage.setItem(key, value); } catch {}
}

// Per-tab values (sessionStorage): gone when the tab closes, kept across a reload.
export function loadTabPref(key, fallback = '') {
  try { return sessionStorage.getItem(key) || fallback; } catch { return fallback; }
}

export function saveTabPref(key, value) {
  try { sessionStorage.setItem(key, value); } catch {}
}

// ── Trainer practice situations ──────────────────────────────────────────────
// Per situation: how often it was played and how often the key decision was right.
const DRILL_KEY = 'poker-trainer-situations';

export function loadDrillStats() {
  try { return JSON.parse(localStorage.getItem(DRILL_KEY)) || {}; } catch { return {}; }
}

export function recordDrill(id, correct) {
  const all = loadDrillStats();
  const s = all[id] || { played: 0, correct: 0 };
  all[id] = { played: s.played + 1, correct: s.correct + (correct ? 1 : 0) };
  try { localStorage.setItem(DRILL_KEY, JSON.stringify(all)); } catch {}
  return all;
}

export function resetDrillStats() {
  try { localStorage.removeItem(DRILL_KEY); } catch {}
  return {};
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
    localStorage.setItem(PLAYER_STATS_KEY, JSON.stringify(next));
    window.dispatchEvent(new CustomEvent('poker-player-stats-changed'));
  } catch {}
  return next;
}
