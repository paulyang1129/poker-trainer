// Grid of all 52 cards for the Hand Evaluator — lets users pick cards for evaluation.
import PlayingCard from '../shared/PlayingCard';
import { RANKS, SUITS } from '../../lib/handEvaluator';

const SUIT_SYMBOL = { s: '♠', h: '♥', d: '♦', c: '♣' };
const SUIT_IS_RED = { s: false, h: true, d: true, c: false };
// Ranks displayed high-to-low (A … 2)
const RANKS_DESC = [...RANKS].reverse();

export default function CardPicker({ usedCards, onCardSelect, activeSlot }) {
  const usedSet = new Set(usedCards.filter(Boolean).map(c => `${c.rank}${c.suit}`));
  const hasActive = !!activeSlot;

  return (
    <div className="bg-gray-900/80 border border-gray-800 rounded-2xl p-4 space-y-3">
      <div className="flex items-center justify-between">
        <h3 className="text-xs uppercase tracking-widest text-gray-500">Card Picker</h3>
        {hasActive && (
          <span className="text-xs text-yellow-400 animate-pulse">↑ pick a card</span>
        )}
      </div>

      {SUITS.map(suit => (
        <div key={suit} className="flex items-center gap-2">
          {/* Suit label */}
          <span
            className={`text-base font-bold w-5 flex-shrink-0 text-center ${
              SUIT_IS_RED[suit] ? 'text-red-500' : 'text-gray-300'
            }`}
          >
            {SUIT_SYMBOL[suit]}
          </span>

          {/* Cards — scrollable on small screens */}
          <div className="flex gap-1 overflow-x-auto picker-row pb-0.5">
            {RANKS_DESC.map(rank => {
              const key = `${rank}${suit}`;
              const used = usedSet.has(key);
              return (
                <PlayingCard
                  key={key}
                  card={{ rank, suit }}
                  size="sm"
                  disabled={used}
                  onClick={() => onCardSelect({ rank, suit })}
                />
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
}
