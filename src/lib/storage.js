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
