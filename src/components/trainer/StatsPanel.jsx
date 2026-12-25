import { useState } from 'react';
import { resetStats } from '../../platform/storage';

const STREET_LABEL = { preflop: 'PREFLOP', flop: 'FLOP', turn: 'TURN', river: 'RIVER' };

function pct(correct, total) {
  return total === 0 ? null : Math.round((correct / total) * 100);
}

export default function StatsPanel({ stats, onReset }) {
  const { totalHands, correctDecisions, totalDecisions, byStreet, recentHands } = stats;
  // Reset wipes every Trainer stat, so it asks once before doing it.
  const [confirming, setConfirming] = useState(false);

  if (totalHands === 0) {
    return (
      <div
        className="p-5 text-center"
        style={{ background: '#111114', border: '1px solid #1a1a22', borderRadius: 10 }}
      >
        <p style={{ color: '#6b7280', fontSize: 13 }}>No sessions yet — play your first hand!</p>
      </div>
    );
  }

  const overallRaw = pct(correctDecisions, totalDecisions);
  const overallStr = overallRaw !== null ? `${overallRaw}%` : '—';
  const recentSlice = recentHands.slice(0, 5);

  return (
    <div style={{ background: '#111114', border: '1px solid #1a1a22', borderRadius: 10 }} className="p-4 space-y-4">

      {/* Section header */}
      <div className="flex items-center justify-between">
        <h3
          className="uppercase"
          style={{ fontSize: 10, color: '#e03030', letterSpacing: '0.22em', fontWeight: 700 }}
        >
          Performance
        </h3>
        {confirming ? (
          <div className="flex items-center gap-2" data-testid="stats-reset-confirm">
            <span style={{ fontSize: 11, color: '#9ca3af' }}>Clear these stats?</span>
            <button
              type="button"
              onClick={() => { setConfirming(false); onReset(resetStats()); }}
              className="rounded-md px-2 py-1 font-semibold text-white bg-red-600 hover:bg-red-500"
              style={{ fontSize: 11 }}
            >
              Clear
            </button>
            <button
              type="button"
              onClick={() => setConfirming(false)}
              className="rounded-md px-2 py-1 font-semibold text-gray-300 bg-white/10 hover:bg-white/15"
              style={{ fontSize: 11 }}
            >
              Keep
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => setConfirming(true)}
            className="rounded-md px-2 py-1 transition-colors hover:text-red-400 hover:bg-white/5"
            style={{ fontSize: 11, color: '#6b7280' }}
          >
            Reset
          </button>
        )}
      </div>

      {/* Overall accuracy */}
      <div className="flex items-end gap-4">
        <div>
          <p
            style={{
              fontSize: 40,
              fontWeight: 800,
              color: '#fff',
              lineHeight: 1,
              fontVariantNumeric: 'tabular-nums',
              fontFamily: "'Barlow Condensed', sans-serif",
            }}
          >
            {overallStr}
          </p>
          <p
            className="uppercase mt-1"
            style={{ fontSize: 9, color: '#6b7280', letterSpacing: '0.18em' }}
          >
            overall accuracy
          </p>
        </div>
        <div className="pb-1" style={{ color: '#6b7280', fontSize: 11 }}>
          <p>{totalHands} hand{totalHands !== 1 ? 's' : ''}</p>
          <p style={{ marginTop: 2 }}>{correctDecisions}/{totalDecisions} correct</p>
        </div>
      </div>

      {/* By-street dashboard tiles */}
      <div className="grid grid-cols-4 gap-1.5">
        {Object.entries(byStreet).map(([street, { correct, total }]) => {
          const p = pct(correct, total);
          const accentColor = p === null ? '#2a2a32' : p >= 70 ? '#10b981' : p >= 50 ? '#f0a500' : '#e03030';
          return (
            <div
              key={street}
              className="py-2.5 px-1 text-center"
              style={{
                background: '#0d0d0f',
                borderTop: `2px solid ${accentColor}`,
                border: `1px solid #1a1a22`,
                borderTopColor: accentColor,
                borderRadius: '0 0 6px 6px',
              }}
            >
              <p
                style={{
                  fontSize: 19,
                  fontWeight: 800,
                  color: '#fff',
                  lineHeight: 1,
                  fontVariantNumeric: 'tabular-nums',
                }}
              >
                {p !== null ? `${p}%` : '—'}
              </p>
              <p
                className="uppercase mt-1"
                style={{ fontSize: 8, color: '#6b7280', letterSpacing: '0.12em' }}
              >
                {STREET_LABEL[street]}
              </p>
            </div>
          );
        })}
      </div>

      {/* Last N hands — decision accuracy chips */}
      {recentSlice.length > 0 && (
        <div className="space-y-2">
          <p className="uppercase" style={{ fontSize: 9, color: '#6b7280', letterSpacing: '0.18em' }}>
            Last {recentSlice.length} {recentSlice.length === 1 ? 'hand' : 'hands'}
          </p>
          <div className="flex items-center gap-1.5">
            {[...recentSlice].reverse().map((h, i) => {
              const p = h.total > 0 ? Math.round((h.correct / h.total) * 100) : 0;
              const good = p >= 65;
              return (
                <span
                  key={i}
                  style={{
                    fontSize: 10,
                    fontWeight: 700,
                    padding: '3px 8px',
                    borderRadius: 4,
                    background: good ? '#10b981' : '#181820',
                    color: good ? '#fff' : '#6b7280',
                    border: `1px solid ${good ? 'rgba(16,185,129,0.5)' : '#2a2a32'}`,
                    letterSpacing: '0.06em',
                  }}
                >
                  {good ? '✓' : '✗'}
                </span>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
