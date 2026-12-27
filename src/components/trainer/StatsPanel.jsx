import { useState } from 'react';
import { resetStats } from '../../platform/storage';

const STREET_LABEL = { preflop: 'Preflop', flop: 'Flop', turn: 'Turn', river: 'River' };

function pct(correct, total) {
  return total === 0 ? null : Math.round((correct / total) * 100);
}

// The Trainer's record, drawn as an ivory scorecard on the felt (card room look).
const CARD = {
  background: 'var(--room-ivory)', color: 'var(--room-ink)', borderRadius: 6,
  boxShadow: '0 18px 40px rgba(0,0,0,0.35)',
};
const DIM = { color: 'var(--room-ink-dim)' };
// Street results: green at 70% and up, brown-gold from 50%, oxblood below.
const streetInk = p => (p === null ? 'var(--room-ink-dim)' : p >= 70 ? '#1f6b45' : p >= 50 ? '#7a5a0c' : 'var(--room-oxblood)');

export default function StatsPanel({ stats, onReset }) {
  const { totalHands, correctDecisions, totalDecisions, byStreet, recentHands } = stats;
  // Reset wipes every Trainer stat, so it asks once before doing it.
  const [confirming, setConfirming] = useState(false);

  if (totalHands === 0) {
    return (
      <div className="font-room-sans p-6 text-left" style={CARD}>
        <h3 className="font-room-serif" style={{ fontSize: 22, fontWeight: 800 }}>Scorecard</h3>
        <p className="font-room-serif mt-2" style={{ ...DIM, fontSize: 16, fontStyle: 'italic' }}>Your record starts with the first spot you play.</p>
      </div>
    );
  }

  const overallRaw = pct(correctDecisions, totalDecisions);
  const overallStr = overallRaw !== null ? `${overallRaw}%` : '–';
  const recentSlice = recentHands.slice(0, 5);
  const recent = [...recentSlice].reverse().map(h => (h.total > 0 ? Math.round((h.correct / h.total) * 100) : 0) >= 65);

  return (
    <div className="font-room-sans p-6 space-y-4 text-left" style={CARD}>

      {/* Section header */}
      <div className="flex items-center justify-between gap-2 pb-3" style={{ borderBottom: '2px solid var(--room-ink)' }}>
        <h3 className="font-room-serif" style={{ fontSize: 22, fontWeight: 800 }}>Scorecard</h3>
        {confirming ? (
          <div className="flex items-center gap-2" data-testid="stats-reset-confirm">
            <span style={{ ...DIM, fontSize: 12 }}>Clear these stats?</span>
            <button
              type="button"
              onClick={() => { setConfirming(false); onReset(resetStats()); }}
              className="rounded-md px-2.5 py-1 font-semibold text-white"
              style={{ fontSize: 12, background: 'var(--room-oxblood)' }}
            >
              Clear
            </button>
            <button
              type="button"
              onClick={() => setConfirming(false)}
              className="rounded-md px-2.5 py-1 font-semibold"
              style={{ fontSize: 12, border: '1px solid var(--room-ink)' }}
            >
              Keep
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => setConfirming(true)}
            className="rounded-md px-2 py-1 transition-colors hover:underline"
            style={{ ...DIM, fontSize: 12 }}
          >
            Reset
          </button>
        )}
      </div>

      {/* Overall accuracy */}
      <div className="flex items-end gap-4">
        <p className="font-room-serif" style={{ fontSize: 60, fontWeight: 600, lineHeight: 0.95, fontVariantNumeric: 'tabular-nums' }}>
          {overallStr}
        </p>
        <div className="pb-1" style={{ ...DIM, fontSize: 13, lineHeight: 1.45 }}>
          <p>right overall</p>
          <p>{correctDecisions} of {totalDecisions} decisions · {totalHands} hand{totalHands !== 1 ? 's' : ''}</p>
        </div>
      </div>

      {/* By street, ruled like a scorecard */}
      <div className="grid grid-cols-4" style={{ borderTop: '1px solid #c9bfa6', borderBottom: '1px solid #c9bfa6' }}>
        {Object.entries(byStreet).map(([street, { correct, total }], i) => {
          const p = pct(correct, total);
          return (
            <div key={street} className="py-2.5" style={{ paddingLeft: i ? 12 : 0, borderLeft: i ? '1px solid #c9bfa6' : 'none' }}>
              <p style={{ ...DIM, fontSize: 12 }}>{STREET_LABEL[street]}</p>
              <p className="font-room-serif" style={{ fontSize: 22, fontWeight: 600, lineHeight: 1.1, color: streetInk(p), fontVariantNumeric: 'tabular-nums' }}>
                {total ? `${correct}/${total}` : '–'}
              </p>
            </div>
          );
        })}
      </div>

      {/* Last N hands: a face-up card for a good hand, a face-down oxblood card for a poor one */}
      {recentSlice.length > 0 && (
        <div className="space-y-2">
          <p className="uppercase" style={{ ...DIM, fontSize: 11, letterSpacing: '0.12em' }}>
            Last {recentSlice.length} {recentSlice.length === 1 ? 'hand' : 'hands'}
          </p>
          <div className="flex items-center gap-2" role="img"
            aria-label={`Last ${recentSlice.length}: ${recent.map(g => (g ? 'good' : 'poor')).join(', ')}`}>
            {recent.map((good, i) => (
              <span key={i} className="flex items-center justify-center"
                style={{
                  width: 30, height: 42, borderRadius: 4, border: '1px solid var(--room-ink)',
                  background: good ? '#fffaf0' : 'var(--room-oxblood)',
                }}>
                {good && (
                  <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                    <path d="M3 8.5l3.2 3L13 4.5" stroke="#1f6b45" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                )}
              </span>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
