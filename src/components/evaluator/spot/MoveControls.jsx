// The buttons for one player's move in the hand builder: fold, check or call,
// and a raise with an amount (quick sizes, a box to type in, and all in).
// Amounts are in big blinds. Used both for entering other players' moves and
// for "what would you do?" at your own decision.
import { useEffect, useMemo, useState } from 'react';
import { fmtBB } from '../../../engine/spotBuilder.js';

const round = x => Math.round(x * 2) / 2;

// Quick raise sizes for this spot (to-amounts), smallest first.
export function quickSizes(spot) {
  const o = spot.options;
  if (!o || !o.canRaise) return [];
  const clamp = x => Math.max(o.minTo, Math.min(o.maxTo, round(x)));
  const out = [];
  if (spot.street === 'preflop') {
    if (spot.tableBet <= 1) [2, 2.5, 3].forEach(x => out.push({ label: `${fmtBB(x)} BB`, to: clamp(x) }));
    else [2.5, 3, 4].forEach(x => out.push({ label: `${x}×`, to: clamp(spot.tableBet * x) }));
  } else {
    // Pot-fraction sizes: a raise of `f` pot goes to the bet to call plus f × (pot after calling).
    const base = spot.pot + o.toCall;
    const words = { 0.33: '⅓ pot', 0.5: '½ pot', 0.75: '¾ pot', 1: 'Pot' };
    [0.33, 0.5, 0.75, 1].forEach(f => out.push({ label: words[f], to: clamp(spot.tableBet + f * base) }));
  }
  const seen = new Set();
  return out.filter(s => s.to < o.maxTo && !seen.has(s.to) && seen.add(s.to));
}

export default function MoveControls({ spot, pos, onMove, testId = 'move', compact = false }) {
  const o = spot.options;
  const sizes = useMemo(() => quickSizes(spot), [spot]);
  const suggested = sizes[Math.min(1, sizes.length - 1)]?.to ?? o?.minTo ?? 0;
  const [amount, setAmount] = useState(suggested);
  // A new decision starts from the suggested size again.
  useEffect(() => { setAmount(suggested); }, [spot.valid, spot.street, suggested]);
  if (!o) return null;
  const raiseWord = spot.tableBet === 0 ? 'Bet' : 'Raise to';
  const amt = Math.max(o.minTo, Math.min(o.maxTo, Number(amount) || o.minTo));
  const btn = 'rounded-lg font-bold text-sm py-2.5 px-2 transition-colors active:scale-[0.98] disabled:opacity-40';

  return (
    <div className="space-y-2" data-testid={`${testId}-controls`}>
      <div className="grid grid-cols-2 gap-2">
        {o.canCheck ? (
          <button type="button" data-testid={`${testId}-check`} onClick={() => onMove({ pos, act: 'check' })}
            className={`${btn} bg-white/10 text-white hover:bg-white/15`}>Check</button>
        ) : (
          <button type="button" data-testid={`${testId}-fold`} onClick={() => onMove({ pos, act: 'fold' })}
            className={`${btn} bg-white/10 text-gray-200 hover:bg-white/15`}>Fold</button>
        )}
        {!o.canCheck && (
          <button type="button" data-testid={`${testId}-call`} onClick={() => onMove({ pos, act: 'call' })}
            className={`${btn} bg-blue-600/80 text-white hover:bg-blue-600`}>
            {o.callAllIn ? `Call all in ${fmtBB(o.toCall)}` : `Call ${fmtBB(o.toCall)}`}
          </button>
        )}
        {o.canCheck && o.canRaise && (
          <button type="button" data-testid={`${testId}-allin`} onClick={() => onMove({ pos, act: 'raise', to: o.maxTo })}
            className={`${btn} bg-white/10 text-amber-300 hover:bg-white/15`}>All in {fmtBB(o.maxTo)}</button>
        )}
      </div>

      {o.canRaise && (
        <div className={`rounded-xl border border-white/10 bg-black/20 ${compact ? 'p-2' : 'p-2.5'} space-y-2`}>
          <div className="flex flex-wrap gap-1.5">
            {sizes.map(s => (
              <button key={s.label} type="button" onClick={() => setAmount(s.to)}
                className={`rounded-md px-2 py-1 text-[11px] font-semibold border ${amt === s.to ? 'border-emerald-400 text-emerald-300 bg-emerald-500/10' : 'border-white/15 text-gray-300 hover:text-white'}`}>
                {s.label}
              </button>
            ))}
            {!o.canCheck && (
              <button type="button" onClick={() => setAmount(o.maxTo)}
                className={`rounded-md px-2 py-1 text-[11px] font-semibold border ${amt === o.maxTo ? 'border-amber-400 text-amber-300 bg-amber-500/10' : 'border-white/15 text-gray-300 hover:text-white'}`}>
                All in
              </button>
            )}
          </div>
          <div className="flex items-center gap-2">
            <label className="flex items-center gap-1.5 text-xs text-gray-400 min-w-0">
              <span className="shrink-0">{raiseWord}</span>
              <input type="number" inputMode="decimal" step="0.5" min={o.minTo} max={o.maxTo}
                data-testid={`${testId}-amount`} value={amount}
                onChange={e => setAmount(e.target.value)}
                onBlur={() => setAmount(amt)}
                className="w-20 rounded-md bg-black/40 border border-white/15 px-2 py-1.5 text-white text-sm tabular-nums" />
              <span className="shrink-0">BB</span>
            </label>
            <button type="button" data-testid={`${testId}-raise`} onClick={() => onMove({ pos, act: 'raise', to: amt })}
              className={`${btn} flex-1 bg-emerald-600/85 text-white hover:bg-emerald-600`}>
              {amt >= o.maxTo ? `All in ${fmtBB(o.maxTo)}` : `${raiseWord} ${fmtBB(amt)}`}
            </button>
          </div>
          <p className="text-[10px] text-gray-500">From {fmtBB(o.minTo)} to {fmtBB(o.maxTo)} BB (all in).</p>
        </div>
      )}
    </div>
  );
}
