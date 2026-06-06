// localStorage persistence for session stats and chip counts.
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

// ── Chip persistence ─────────────────────────────────────────────────────────

const CHIPS_KEY = 'poker-trainer-chips';
const defaultChips = () => ({ player: 1_000_000, opp: 1_000_000 });

export function loadChips() {
  try {
    const raw = localStorage.getItem(CHIPS_KEY);
    if (!raw) return defaultChips();
    const p = JSON.parse(raw);
    return { player: p.player ?? 1_000_000, opp: p.opp ?? 1_000_000 };
  } catch {
    return defaultChips();
  }
}

export function saveChips(player, opp) {
  try {
    localStorage.setItem(CHIPS_KEY, JSON.stringify({ player, opp }));
    window.dispatchEvent(new CustomEvent('poker-chips-changed', { detail: { player, opp } }));
  } catch {}
}

export function resetChips() {
  try { localStorage.removeItem(CHIPS_KEY); } catch {}
  return defaultChips();
}
