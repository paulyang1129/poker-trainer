// The strip at the top of every sheet and dialog while it's your turn at a
// Friends table: "Your turn · 12s · Back to the table". The button closes the
// sheet (onBack) and opens the table's tab. State: ui/yourTurn.js.
import { useEffect, useState } from 'react';
import { getYourTurn, subscribeYourTurn, yourTurnText, OPEN_TAB_EVENT } from '../../ui/yourTurn';

export default function YourTurnStrip({ onBack, className = '' }) {
  const [turn, setTurn] = useState(getYourTurn);
  useEffect(() => subscribeYourTurn(setTurn), []);
  if (!turn) return null;
  const urgent = turn.secs <= 5;
  return (
    <div data-testid="your-turn-strip" role="status" aria-live="polite"
      className={`sticky top-0 z-10 flex items-center justify-between gap-2 px-3 py-2 ${className}`}
      style={{ background: urgent ? '#5c1210' : '#3a0d0c', borderBottom: '1px solid #7f1d1d' }}>
      <span className="text-sm font-bold text-white tabular-nums" data-testid="your-turn-strip-text">{yourTurnText(turn)}</span>
      <button type="button" data-testid="your-turn-back" className="lobby-btn text-xs px-3" style={{ minHeight: 32 }}
        onClick={(e) => {
          e.stopPropagation();
          onBack?.();
          try { window.dispatchEvent(new CustomEvent(OPEN_TAB_EVENT, { detail: { tab: turn.tab } })); } catch {}
        }}>
        Back to the table
      </button>
    </div>
  );
}
