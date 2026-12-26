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

// The badge's words. A raise (oppAction.raise: a raise over a bet, or any
// preflop bet, since an open raises the big blind) reads "Raise to $X", the
// street total; a bet into an unopened pot reads "Bet $X". A bet or raise that
// put the opponent all in reads "All in $X" (the story above the table says so).
export function oppActionText(oppAction, allIn = false) {
  if (!oppAction) return '';
  if (oppAction.action === 'bet') return `↑ ${allIn ? 'All in' : oppAction.raise ? 'Raise to' : 'Bet'} ${fmt(oppAction.amount)}`;
  return oppAction.action === 'call' ? '✓ Call' : '✓ Check';
}

export function OppActionBadge({ oppAction, allIn = false }) {
  if (!oppAction) return null;
  const isBet = oppAction.action === 'bet';
  return (
    <span className={`raise-popup text-[10px] font-bold px-2 py-0.5 rounded-full border
      ${isBet
        ? 'bg-orange-500/15 text-orange-400 border-orange-600/30'
        : 'bg-gray-700/40 text-gray-500 border-gray-600/30'
      }`}
    >
      {oppActionText(oppAction, allIn)}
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
