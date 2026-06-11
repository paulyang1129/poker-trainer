// A single card slot on the table — shows a card if filled, otherwise an empty placeholder.
// Clicking a filled slot removes it; clicking an empty slot activates it for picking.
import Card from '../shared/Card';

export default function CardSlot({ card, isActive, onClick }) {
  if (card) {
    return (
      <div className="relative group cursor-pointer" onClick={onClick}>
        <Card card={card} size="lg" />
        {/* Hover overlay to signal "click to remove" */}
        <div className="absolute inset-0 rounded-lg bg-red-600/70 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center pointer-events-none">
          <span className="text-white text-2xl font-bold">✕</span>
        </div>
      </div>
    );
  }

  return (
    <div
      onClick={onClick}
      className={`w-16 h-24 rounded-lg border-2 border-dashed flex items-center justify-center cursor-pointer transition-all duration-200 flex-shrink-0
        ${isActive
          ? 'border-yellow-400 bg-yellow-400/10 shadow-[0_0_16px_rgba(250,204,21,0.45)] scale-105'
          : 'bg-black/20 hover:bg-black/30'
        }`}
      style={!isActive ? { borderColor: 'rgba(52,52,60,0.9)' } : undefined}
    >
      {isActive && <span className="text-yellow-400 text-3xl font-thin">+</span>}
    </div>
  );
}
