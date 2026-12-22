// Small status badges above the Trainer table: the hero's position, the
// opponent's last action, and the opponent's "thinking" dots.
import { fmt } from '../../engine/constants';

export function PositionBadge({ position }) {
  return (
    <span className={`text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full
      ${position === 'BTN'
        ? 'bg-yellow-500/20 text-yellow-400 border border-yellow-600/30'
        : 'bg-blue-500/20 text-blue-400 border border-blue-600/30'
      }`}
    >
      {position === 'BTN' ? '🎯 Button' : '🔵 Big Blind'}
    </span>
  );
}

export function OppActionBadge({ oppAction }) {
  if (!oppAction) return null;
  const isBet = oppAction.action === 'bet';
  return (
    <span className={`raise-popup text-[10px] font-bold px-2 py-0.5 rounded-full border
      ${isBet
        ? 'bg-orange-500/15 text-orange-400 border-orange-600/30'
        : 'bg-gray-700/40 text-gray-500 border-gray-600/30'
      }`}
    >
      {isBet ? `↑ Bet ${fmt(oppAction.amount)}` : oppAction.action === 'call' ? '✓ Call' : '✓ Check'}
    </span>
  );
}

export function OppThinkingBadge() {
  return (
    <span className="flex items-center gap-[3px] px-2 py-0.5">
      {[0, 1, 2].map(i => (
        <span
          key={i}
          className="block w-1 h-1 rounded-full bg-gray-500"
          style={{ animation: `opp-dot-pulse 1.2s ease-in-out ${i * 0.2}s infinite` }}
        />
      ))}
    </span>
  );
}
