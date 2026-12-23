// A single card slot on the table — shows a card if filled, otherwise an empty placeholder.
// Tapping a filled slot takes the card off; tapping an empty slot makes it the
// one the picker fills next. Slots are buttons so they work by keyboard too.
import Card from '../shared/Card';

export default function CardSlot({ card, isActive, onClick, label, testId }) {
  if (card) {
    return (
      <button type="button" data-testid={testId} className="relative group cursor-pointer rounded-lg" onClick={onClick} aria-label={`${label}: remove card`}>
        <Card card={card} size="md" />
        {/* Hover overlay to signal "click to remove" */}
        <div className="absolute inset-0 rounded-lg bg-red-600/70 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center pointer-events-none">
          <span className="text-white text-xl font-bold">✕</span>
        </div>
      </button>
    );
  }

  return (
    <button
      type="button"
      data-testid={testId}
      onClick={onClick}
      aria-label={`${label}: ${isActive ? 'picking now' : 'empty, tap to pick'}`}
      aria-pressed={isActive}
      className={`rounded-lg border-2 border-dashed flex items-center justify-center cursor-pointer transition-all duration-200 flex-shrink-0
        ${isActive
          ? 'border-yellow-400 bg-yellow-400/10 shadow-[0_0_16px_rgba(250,204,21,0.45)]'
          : 'bg-black/20 hover:bg-black/30'
        }`}
      style={{ width: 48, height: 70, ...(!isActive ? { borderColor: 'rgba(120,120,130,0.6)' } : {}) }}
    >
      {isActive && <span className="text-yellow-400 text-2xl font-thin">+</span>}
    </button>
  );
}
