import { resetStats } from '../../lib/storage';

const STREET_LABEL = { preflop: 'Pre', flop: 'Flop', turn: 'Turn', river: 'River' };

function pct(correct, total) {
  return total === 0 ? '—' : `${Math.round((correct / total) * 100)}%`;
}

export default function StatsPanel({ stats, onReset }) {
  const { totalHands, correctDecisions, totalDecisions, byStreet, recentHands } = stats;

  if (totalHands === 0) {
    return (
      <div className="bg-white/5 border border-white/10 rounded-2xl p-4 text-center">
        <p className="text-gray-500 text-sm">No sessions yet — play your first hand!</p>
      </div>
    );
  }

  const overallPct = pct(correctDecisions, totalDecisions);
  const trend = recentHands.slice(0, 5).map(h =>
    h.total > 0 ? Math.round((h.correct / h.total) * 100) : 0
  );

  return (
    <div className="bg-white/5 border border-white/10 rounded-2xl p-4 space-y-4">
      <div className="flex items-center justify-between">
        <h3 className="text-xs uppercase tracking-widest text-gray-500">Your Progress</h3>
        <button
          onClick={() => { onReset(resetStats()); }}
          className="text-[10px] text-gray-600 hover:text-red-400 transition-colors"
        >
          reset
        </button>
      </div>

      {/* Overall accuracy */}
      <div className="flex items-center gap-4">
        <div>
          <p className="text-3xl font-extrabold text-white">{overallPct}</p>
          <p className="text-xs text-gray-500 mt-0.5">overall accuracy</p>
        </div>
        <div className="text-xs text-gray-600 space-y-0.5">
          <p>{totalHands} hand{totalHands !== 1 ? 's' : ''} played</p>
          <p>{correctDecisions}/{totalDecisions} correct decisions</p>
        </div>
      </div>

      {/* By street */}
      <div className="grid grid-cols-4 gap-2">
        {Object.entries(byStreet).map(([street, { correct, total }]) => (
          <div key={street} className="bg-white/5 rounded-lg p-2 text-center">
            <p className="text-white font-bold text-sm">{pct(correct, total)}</p>
            <p className="text-gray-600 text-[9px] uppercase tracking-wider mt-0.5">
              {STREET_LABEL[street]}
            </p>
          </div>
        ))}
      </div>

      {/* Recent trend sparkline */}
      {trend.length > 1 && (
        <div className="space-y-1">
          <p className="text-[10px] text-gray-600 uppercase tracking-wider">Last {trend.length} hands</p>
          <div className="flex items-end gap-1 h-8">
            {trend.reverse().map((v, i) => (
              <div key={i} className="flex-1 rounded-sm bg-emerald-500/60" style={{ height: `${Math.max(v, 5)}%` }} />
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
