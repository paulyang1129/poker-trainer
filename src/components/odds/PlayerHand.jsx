// One player's box on the Odds tab: their two card slots and their equity.
// An opponent with empty slots is "any hand" (dealt at random by the maths).
import CardSlot from '../evaluator/CardSlot';
import { pctText } from '../../engine/oddsCalculator';

export default function PlayerHand({ index, cards, activeSlot, onSlotClick, onRemove, result, stale, handName }) {
  const isYou = index === 0;
  const title = isYou ? 'You' : `Opponent ${index}`;
  const empty = cards.every(c => !c);
  const color = isYou ? '#e03030' : '#8b8b94';

  return (
    <div
      data-testid={`odds-player-${index}`}
      className="rounded-xl p-2 flex flex-col items-center gap-1.5"
      style={{ background: 'rgba(0,0,0,0.28)', border: `1px solid ${isYou ? 'rgba(224,48,48,0.45)' : 'rgba(255,255,255,0.08)'}`, minWidth: 112 }}
    >
      <div className="w-full flex items-center justify-between gap-1" style={{ minHeight: 20 }}>
        <span className="text-[10px] uppercase tracking-[0.18em] font-semibold" style={{ color: isYou ? '#f0a500' : '#9ca3af' }}>
          {title}
        </span>
        {onRemove && (
          <button type="button" data-testid={`odds-remove-${index}`} onClick={onRemove}
            aria-label={`Remove ${title}`}
            className="text-gray-500 hover:text-red-400 rounded leading-none"
            style={{ minWidth: 24, minHeight: 20, fontSize: 13 }}>
            ✕
          </button>
        )}
      </div>

      <div className="flex gap-1.5">
        {cards.map((card, i) => (
          <CardSlot key={i} card={card} testId={`odds-slot-p${index}-${i}`}
            label={`${title}, card ${i + 1}`}
            isActive={activeSlot?.kind === 'p' && activeSlot.p === index && activeSlot.i === i}
            onClick={() => onSlotClick(index, i)} />
        ))}
      </div>

      <p className="text-[11px] text-gray-400 text-center leading-tight" style={{ minHeight: 14 }}>
        {!isYou && empty ? 'Any hand' : handName || '\u00a0'}
      </p>

      <div className="w-full text-center" style={{ opacity: stale ? 0.45 : 1, transition: 'opacity 150ms' }}>
        <div data-testid={`odds-equity-${index}`} className="text-xl font-extrabold tabular-nums leading-none" style={{ color: result ? '#fff' : '#4b4b55' }}>
          {result ? pctText(result.equity) : '—'}
        </div>
        <div className="mt-1 h-1.5 w-full rounded-full overflow-hidden" style={{ background: 'rgba(255,255,255,0.08)' }}>
          <div className="h-full rounded-full" style={{ width: `${result ? result.equity * 100 : 0}%`, background: color, transition: 'width 250ms' }} />
        </div>
        <div className="text-[10px] text-gray-500 mt-1 tabular-nums" style={{ minHeight: 13 }}>
          {result ? `Win ${pctText(result.win)} · Tie ${pctText(result.tie)}` : '\u00a0'}
        </div>
      </div>
    </div>
  );
}
