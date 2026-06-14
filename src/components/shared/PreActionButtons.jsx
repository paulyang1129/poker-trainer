// Pre-action queue buttons — shown while bots are acting so the player can queue their next move.
import { fmt } from '../../lib/poker/gameState';

export default function PreActionButtons({ toCall = 0, preAction, onPreAction }) {
  const options = [
    { id: 'fold',      label: 'Fold',                        sub: 'give up'  },
    { id: 'checkCall', label: toCall > 0 ? 'Call' : 'Check', sub: toCall > 0 ? fmt(toCall) : 'stay free' },
    { id: 'raise',     label: 'Raise',                       sub: 'bet more' },
  ];

  return (
    <div data-testid="pre-action-buttons" className="space-y-1">
      <p className="text-center text-[10px] text-gray-600 uppercase tracking-widest">Queue next action</p>
      <div className="grid grid-cols-3 gap-2">
        {options.map(({ id, label, sub }) => {
          const isSelected = preAction === id;
          return (
            <button
              key={id}
              onClick={() => onPreAction(isSelected ? null : id)}
              className="rounded-2xl py-3 px-2 flex flex-col items-center gap-1 transition-all duration-150 active:scale-95 border"
              style={{
                background: isSelected ? 'rgba(99,102,241,0.15)' : 'rgba(255,255,255,0.03)',
                borderColor: isSelected ? 'rgba(99,102,241,0.5)' : 'rgba(255,255,255,0.07)',
              }}
            >
              <span className="font-bold text-sm" style={{ color: isSelected ? '#a5b4fc' : '#4b5563' }}>
                {label}
              </span>
              <span
                className="uppercase tracking-widest font-semibold"
                style={{ fontSize: 9, color: isSelected ? '#818cf8' : '#374151' }}
              >
                {isSelected ? 'AUTO ✓' : sub}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
