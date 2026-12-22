// Inline per-decision rating badge + collapsible GTO range grid.
import RangeGrid from './RangeGrid';
import DecisionAdvice from '../shared/DecisionAdvice';

const ACTION_LABEL = { fold: 'Fold', check: 'Check', call: 'Call', raise: 'Raise' };
const STREET_LABEL = { preflop: 'Pre-Flop', flop: 'Flop', turn: 'Turn', river: 'River' };

function fmtEV(evDelta) {
  if (evDelta === 0) return '±0.0bb';
  return evDelta > 0 ? `+${evDelta.toFixed(1)}bb` : `${evDelta.toFixed(1)}bb`;
}

export default function DecisionFeedback({ decision }) {
  if (!decision) return null;
  const { street, action, evDelta, rating, shortFeedback, holeCards, position, facingBet, board, sizing, isCorrect, correctActions } = decision;
  if (evDelta === undefined || !rating) return null;

  return (
    <div className="space-y-2" style={{ animation: 'raise-popup 0.18s ease-out forwards' }}>
      {/* EV rating badge */}
      <div className={`rounded-xl border px-3 py-2.5 ${rating.bgClass} space-y-1`}>
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-2 min-w-0">
            <span className="text-[10px] text-gray-500 uppercase tracking-widest shrink-0">
              {STREET_LABEL[street]}
            </span>
            <span className="text-xs text-white font-bold">{ACTION_LABEL[action]}</span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <span className={`text-[11px] font-bold ${rating.colorClass}`}>
              {rating.icon} {rating.label}
            </span>
            <span
              className="text-[11px] font-mono font-bold tabular-nums"
              style={{ color: evDelta < 0 ? '#ef4444' : '#f0a500' }}
            >
              {fmtEV(evDelta)}
            </span>
          </div>
        </div>
        <DecisionAdvice
          street={street}
          isCorrect={isCorrect}
          correctActions={correctActions}
          facingBet={!!facingBet}
          why={shortFeedback}
          sizing={sizing}
          className="pt-1"
        />
      </div>

      {/* GTO Range Grid */}
      {holeCards && position && (
        <RangeGrid
          street={street}
          position={position}
          facingBet={!!facingBet}
          board={board ?? []}
          holeCards={holeCards}
        />
      )}
    </div>
  );
}
