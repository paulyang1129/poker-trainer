// Bet-sizing advice for one decision in a hand review: the size to use, why, and how
// the player's own bet or raise compared. `sizing` comes from evaluateDecision.
import { fmt } from '../../engine/constants';

const TONE = { good: 'text-emerald-400', small: 'text-yellow-400', big: 'text-yellow-400' };

export default function SizingTip({ sizing, className = '' }) {
  if (!sizing) return null;
  const size = sizing.allIn ? 'All in'
    : sizing.verb === 'Bet' ? `Bet ${fmt(sizing.to)} (${sizing.label})`
    : `Raise to ${fmt(sizing.to)} (${sizing.label})`;
  return (
    <span data-testid="sizing-tip" className={`block text-xs leading-relaxed ${className}`}>
      <span className="font-semibold text-white">Sizing: {size}.</span>{' '}
      <span className="text-gray-400">{sizing.why}</span>
      {sizing.yours && (
        <span data-testid="sizing-yours" className={`block font-medium ${TONE[sizing.yours.verdict] ?? 'text-gray-300'}`}>
          {sizing.yours.text}
        </span>
      )}
    </span>
  );
}
