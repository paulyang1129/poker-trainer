import { useState } from 'react';
import { resetStats } from '../../platform/storage';

const STREET_LABEL = { preflop: 'Preflop', flop: 'Flop', turn: 'Turn', river: 'River' };

function pct(correct, total) {
  return total === 0 ? null : Math.round((correct / total) * 100);
}

// Street colours: green at 70% and up, gold from 50%, red below.
const streetColor = p => (p === null ? 'var(--lobby-muted)' : p >= 70 ? 'var(--lobby-green)' : p >= 50 ? 'var(--lobby-gold)' : 'var(--lobby-red-soft)');
const MUTED = { color: 'var(--lobby-muted)' };

export default function StatsPanel({ stats, onReset }) {
  const { totalHands, correctDecisions, totalDecisions, byStreet, recentHands } = stats;
  // Reset wipes every Trainer stat, so it asks once before doing it.
  const [confirming, setConfirming] = useState(false);

  if (totalHands === 0) {
    return (
      <div className="lobby-panel p-5 text-left">
        <h3 className="lobby-title">Your accuracy</h3>
        <p className="mt-2 text-[14px]" style={MUTED}>Your accuracy shows here after your first spot.</p>
      </div>
    );
  }

  const overallRaw = pct(correctDecisions, totalDecisions);
  const overallStr = overallRaw !== null ? `${overallRaw}%` : '–';
  const recentSlice = recentHands.slice(0, 5);
  const recent = [...recentSlice].reverse().map(h => (h.total > 0 ? Math.round((h.correct / h.total) * 100) : 0) >= 65);

  return (
    <div className="lobby-panel p-5 space-y-4 text-left">

      {/* Section header */}
      <div className="flex items-center justify-between gap-2">
        <h3 className="lobby-title">Your accuracy</h3>
        {confirming ? (
          <div className="flex items-center gap-2" data-testid="stats-reset-confirm">
            <span style={{ ...MUTED, fontSize: 13 }}>Clear these stats?</span>
            <button
              type="button"
              onClick={() => { setConfirming(false); onReset(resetStats()); }}
              className="lobby-btn px-3 py-1"
              style={{ fontSize: 13 }}
            >
              Clear
            </button>
            <button
              type="button"
              onClick={() => setConfirming(false)}
              className="rounded-full px-3 py-1 font-medium text-white bg-white/10 hover:bg-white/15"
              style={{ fontSize: 13 }}
            >
              Keep
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => setConfirming(true)}
            className="rounded-md px-2 py-1 transition-colors hover:text-white"
            style={{ ...MUTED, fontSize: 13 }}
          >
            Reset
          </button>
        )}
      </div>

      {/* Overall accuracy */}
      <div className="flex flex-wrap items-end gap-x-4 gap-y-1">
        <p style={{ fontSize: 52, fontWeight: 900, lineHeight: 1, fontVariantNumeric: 'tabular-nums' }}>{overallStr}</p>
        <p className="pb-1" style={{ ...MUTED, fontSize: 14 }}>
          {correctDecisions} of {totalDecisions} decisions right · {totalHands} hand{totalHands !== 1 ? 's' : ''}
        </p>
      </div>

      {/* By street: a bar each */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-x-4 gap-y-3">
        {Object.entries(byStreet).map(([street, { correct, total }]) => {
          const p = pct(correct, total);
          return (
            <div key={street}>
              <p className="flex justify-between" style={{ ...MUTED, fontSize: 13 }}>
                {STREET_LABEL[street]}
                <span className="tabular-nums" style={{ color: streetColor(p), fontWeight: 500 }}>{total ? `${correct}/${total}` : '–'}</span>
              </p>
              <div className="h-1.5 rounded-full mt-2" style={{ background: 'var(--lobby-line)' }}>
                <div className="h-1.5 rounded-full" style={{ width: `${p ?? 0}%`, background: streetColor(p) }} />
              </div>
            </div>
          );
        })}
      </div>

      {/* Last N hands */}
      {recentSlice.length > 0 && (
        <div className="space-y-2">
          <p style={{ ...MUTED, fontSize: 13 }}>
            Last {recentSlice.length} {recentSlice.length === 1 ? 'hand' : 'hands'}
          </p>
          <div className="flex items-center gap-2" role="img"
            aria-label={`Last ${recentSlice.length}: ${recent.map(g => (g ? 'good' : 'poor')).join(', ')}`}>
            {recent.map((good, i) => (
              <span key={i} className="flex items-center justify-center rounded-lg"
                style={{ width: 32, height: 32, background: good ? 'var(--lobby-green-deep)' : 'var(--lobby-line)' }}>
                <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                  {good
                    ? <path d="M3 8.5l3.2 3L13 4.5" stroke="#3ccf6e" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
                    : <path d="M4 4l8 8M12 4l-8 8" stroke="#9a9aa3" strokeWidth="2" strokeLinecap="round" />}
                </svg>
              </span>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
