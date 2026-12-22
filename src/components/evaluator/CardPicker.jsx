// All 52 cards for the Hand Evaluator in one 13 × 4 grid (ranks across, suits
// down) that fits a phone without sideways scrolling. Each card is a real
// button; cards already on the table are dimmed and disabled. The picker sticks
// to the bottom of the screen so picking seven cards needs no scrolling.
import { RANKS, SUITS } from '../../engine/handEvaluator';

const SUIT_SYMBOL = { s: '♠', h: '♥', d: '♦', c: '♣' };
const SUIT_NAME   = { s: 'spades', h: 'hearts', d: 'diamonds', c: 'clubs' };
const SUIT_IS_RED = { s: false, h: true, d: true, c: false };
const RANK_NAME   = { A: 'Ace', K: 'King', Q: 'Queen', J: 'Jack', T: '10' };
// Ranks displayed high-to-low (A … 2)
const RANKS_DESC = [...RANKS].reverse();

// doneText: what to say when no slot is picked (the Evaluator: all seven cards are in).
// className: extra classes (the Odds tab lets the picker scroll on short screens).
export default function CardPicker({ usedCards, onCardSelect, activeSlot, prompt,
  doneText = 'All seven cards are in. Tap a card on the table to change it.', className = '' }) {
  const usedSet = new Set(usedCards.filter(Boolean).map(c => `${c.rank}${c.suit}`));

  return (
    <div
      data-testid="card-picker"
      className={`card-picker sticky z-30 -mx-3 px-2 pt-2 rounded-t-2xl border-t border-white/10 ${className}`}
      style={{ background: '#121216' }}
    >
      <p className="text-center text-xs pb-2" style={{ color: activeSlot ? '#f5c518' : '#9ca3af' }} aria-live="polite">
        {activeSlot ? prompt : doneText}
      </p>
      <div className="space-y-1" role="group" aria-label="Card picker">
        {SUITS.map(suit => (
          <div key={suit} className="grid gap-[3px]" style={{ gridTemplateColumns: 'repeat(13, minmax(0, 1fr))' }}>
            {RANKS_DESC.map(rank => {
              const key  = `${rank}${suit}`;
              const used = usedSet.has(key);
              return (
                <button
                  key={key}
                  data-testid={`pick-${key}`}
                  disabled={used || !activeSlot}
                  onClick={() => onCardSelect({ rank, suit })}
                  aria-label={`${RANK_NAME[rank] ?? rank} of ${SUIT_NAME[suit]}`}
                  className="rounded-md flex flex-col items-center justify-center font-extrabold leading-none transition-transform active:scale-90 disabled:cursor-not-allowed"
                  style={{
                    minHeight: 42,
                    fontSize: 13,
                    background: '#fafaf7',
                    color: SUIT_IS_RED[suit] ? '#c62828' : '#111',
                    opacity: used ? 0.22 : 1,
                  }}
                >
                  <span>{rank === 'T' ? '10' : rank}</span>
                  <span style={{ fontSize: 12 }}>{SUIT_SYMBOL[suit]}</span>
                </button>
              );
            })}
          </div>
        ))}
      </div>
    </div>
  );
}
