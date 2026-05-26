import { fmt } from '../../lib/gtoLogic';

const BTN = {
  fold:  { label: 'Fold',  sub: 'give up',   cls: 'from-red-900/60 to-red-800/40 border-red-800/60 hover:border-red-500 hover:from-red-800 hover:to-red-700' },
  check: { label: 'Check', sub: 'stay free', cls: 'from-gray-800/60 to-gray-700/40 border-gray-700/60 hover:border-gray-500 hover:from-gray-700 hover:to-gray-600' },
  call:  { label: 'Call',  sub: '',          cls: 'from-blue-900/60 to-blue-800/40 border-blue-800/60 hover:border-blue-500 hover:from-blue-800 hover:to-blue-700' },
  raise: { label: 'Raise', sub: 'bet more',  cls: 'from-emerald-900/60 to-emerald-800/40 border-emerald-700/60 hover:border-emerald-400 hover:from-emerald-800 hover:to-emerald-700' },
};

export default function ActionButtons({ onAction, disabled, toCall = 0 }) {
  const facingBet = toCall > 0;
  const actions   = facingBet ? ['fold', 'call', 'raise'] : ['fold', 'check', 'raise'];

  return (
    <div className="space-y-2">
      <p className="text-center text-[10px] text-gray-600 uppercase tracking-widest">Your action</p>
      <div className={`grid gap-2 ${actions.length === 3 ? 'grid-cols-3' : 'grid-cols-2'}`}>
        {actions.map(id => {
          const { label, cls } = BTN[id];
          const sub = id === 'call' ? fmt(toCall) : BTN[id].sub;
          return (
            <button
              key={id}
              onClick={() => !disabled && onAction(id)}
              disabled={disabled}
              className={`bg-gradient-to-b ${cls} border rounded-2xl py-5 px-2 flex flex-col items-center gap-1
                transition-all duration-150 active:scale-95 disabled:opacity-40 disabled:cursor-not-allowed`}
            >
              <span className="text-white font-bold text-base tracking-wide">{label}</span>
              <span className="text-gray-400 text-[10px] uppercase tracking-widest">{sub}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
