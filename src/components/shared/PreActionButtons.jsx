// Pre-action queue overlay — covers ActionButtons while bots are acting.
// Must be placed inside a `relative` container alongside ActionButtons.
import useMoney from './useMoney';

// toCall: what Call would put in now, capped at your stack (callAllIn: that's all of it).
// chipsIn: what you've put in on this street. With nothing to call and nothing in, the
// third button opens the betting, so it reads Bet like the main buttons do.
export default function PreActionButtons({ toCall = 0, callAllIn = false, chipsIn = 0, preAction, onPreAction }) {
  const fmt = useMoney();
  const opening = toCall <= 0 && chipsIn <= 0;
  // Fold checks instead when nobody bets (check/fold); Call any calls whatever
  // bet comes (a plain Call is called off if the bet grows).
  const options = [
    { id: 'fold',      label: 'Fold',    sub: toCall > 0 ? 'give up' : 'check if free' },
    { id: 'checkCall', label: toCall > 0 ? `Call ${fmt(toCall)}` : 'Check', sub: toCall > 0 ? (callAllIn ? 'all in' : 'match raise') : 'stay free' },
    { id: 'callAny',   label: 'Call any', sub: 'any bet' },
    { id: 'raise',     label: opening ? 'Bet' : 'Raise', sub: opening ? 'open bet' : 'bet more' },
  ];

  return (
    <div
      data-testid="pre-action-buttons"
      className="absolute inset-0 z-10 flex flex-col overflow-hidden"
      style={{ background: 'rgba(5,10,15,0.9)', backdropFilter: 'blur(4px)' }}
    >
      <p className="text-center text-[10px] text-gray-400 uppercase tracking-widest pt-2 pb-1 shrink-0">
        Queue next action
      </p>
      <div className="grid grid-cols-4 gap-1.5 flex-1 pb-1">
        {options.map(({ id, label, sub }) => {
          const isSelected = preAction === id;
          return (
            <button
              key={id}
              onClick={() => onPreAction(isSelected ? null : id)}
              aria-pressed={isSelected}
              className="min-w-0 overflow-hidden px-1 rounded-2xl flex flex-col items-center justify-center gap-1 transition-all duration-150 active:scale-95 border"
              style={{
                background: isSelected ? 'rgba(99,102,241,0.18)' : 'rgba(255,255,255,0.03)',
                borderColor: isSelected ? 'rgba(99,102,241,0.55)' : 'rgba(255,255,255,0.08)',
              }}
            >
              <span className="max-w-full font-bold text-[13px] leading-tight text-center break-words" style={{ color: isSelected ? '#c7d2fe' : '#c4c4cc' }}>
                {label}
              </span>
              <span
                className="max-w-full truncate uppercase tracking-wide font-semibold"
                style={{ fontSize: 9, color: isSelected ? '#a5b4fc' : '#9a9aa4' }}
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
