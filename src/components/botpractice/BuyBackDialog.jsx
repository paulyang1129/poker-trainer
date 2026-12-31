// You busted at a Bots cash table: buy back in from the bank and keep your seat
// (the bots keep theirs), or leave the table. The amount runs from the table
// minimum (100 BB) to the table maximum (500 BB) or what the bank holds, if
// that's less (engine/botLevels.js buyBackRange). When the bank can't cover the
// minimum, the dialog offers only the smallest free package (100K, claimable
// once an hour; never the bigger ones or the whole shop) or leaving; chips that
// arrive while it's open turn it back into a buy-in. Sit & Go has no rebuys and
// never opens this.
import { useState, useEffect } from 'react';
import { fmtWait } from '../../engine/chipShop';
import { buyBackRange, MIN_BUY_IN_BB } from '../../engine/botLevels.js';
import { fmt } from '../../engine/constants';
import { BUY_IN_PICKS } from './buyIn';
import useDialogFocus from '../shared/useDialogFocus';

const digitsOf = (raw) => String(raw ?? '').replace(/\D/g, '').replace(/^0+/, '').slice(0, 15);

export default function BuyBackDialog({ reserve, bigBlind, tableMax, want, onBuy, onLeave, freeChips, onClaimFreeChips }) {
  const dialogRef = useDialogFocus();
  const range = buyBackRange(reserve, bigBlind, tableMax, want);
  // While the free package is waiting, tick so its countdown stays current.
  const [now, setNow] = useState(() => Date.now());
  const waiting = !range.canBuy && freeChips && freeChips.readyAt > now;
  useEffect(() => {
    if (!waiting) return undefined;
    const t = setInterval(() => setNow(Date.now()), 15_000);
    return () => clearInterval(t);
  }, [waiting]);
  const freeLabel = !freeChips ? 'Free chips' : waiting
    ? `Free ${fmt(freeChips.amount)} in ${fmtWait(freeChips.readyAt - now)}`
    : `Get ${fmt(freeChips.amount)} free`;
  const [text, setText] = useState(null); // null: follow range.start
  const digits = text == null ? String(range.start) : digitsOf(text);
  const n = Number(digits);
  const ok = range.canBuy && !!digits && n >= range.min && n <= range.top;
  const note = !digits ? `Pick an amount from ${fmt(range.min)} to ${fmt(range.top)}.`
    : n > range.top ? `The most you can bring is ${fmt(range.top)}.`
      : n < range.min ? `The least you can bring is ${fmt(range.min)}.`
        : `${Math.floor(n / bigBlind)} big blinds · ${fmt(Math.max(0, reserve - n))} stays in your bank.`;

  return (
    <div ref={dialogRef} data-testid="buyback-dialog" role="dialog" aria-modal="true" aria-label="Buy back in"
      className="fixed inset-0 z-50 flex items-center justify-center px-4" style={{ background: 'rgba(0,0,0,0.6)' }}>
      <div className="w-full max-w-xs rounded-2xl border p-5 space-y-4"
        style={{ background: '#141418', borderColor: 'rgba(255,255,255,0.1)' }}>
        <div className="space-y-1.5">
          <p className="text-sm font-bold text-white">You’re out of chips</p>
          <p data-testid="buyback-text" className="text-xs text-gray-400 leading-relaxed">
            {range.canBuy
              ? `Buy back in to keep your seat at this table. Your bank has ${fmt(reserve)}.`
              : `This table needs at least ${fmt(range.min)} (${MIN_BUY_IN_BB} big blinds) to buy back in, and your bank has ${fmt(Math.max(0, reserve))}.`}
          </p>
        </div>

        {range.canBuy && (
          <>
            <label className="block">
              <span className="sr-only">Chips to bring</span>
              <input data-testid="buyback-amount" aria-label="Chips to bring" inputMode="numeric" autoComplete="off"
                value={digits ? n.toLocaleString() : ''} placeholder={range.start.toLocaleString()}
                onChange={e => setText(digitsOf(e.target.value))}
                onKeyDown={e => { if (e.key === 'Enter' && ok) onBuy(n); }}
                className="w-full rounded-lg px-3 py-2 text-lg font-bold tabular-nums"
                style={{ background: '#0b0b0e', border: '1px solid #2a2a33', color: '#fff' }} />
              <span data-testid="buyback-note" className="block text-xs mt-1.5" style={{ color: digits && !ok ? '#fca5a5' : '#9ca3af' }}>{note}</span>
            </label>
            <div className="grid grid-cols-4 gap-2">
              {BUY_IN_PICKS.map(pick => {
                const amount = pick === 'max' ? range.top : pick * bigBlind;
                const disabled = amount > range.top;
                return (
                  <button key={pick} data-testid={`buyback-pick-${pick}`} disabled={disabled}
                    onClick={() => setText(String(amount))}
                    className="rounded-lg py-1.5 text-xs font-bold border disabled:opacity-30"
                    style={{ color: n === amount ? '#bbf7d0' : '#d1d5db', borderColor: n === amount ? '#166534' : 'rgba(255,255,255,0.14)', background: 'rgba(255,255,255,0.04)' }}>
                    {pick === 'max' ? 'Max' : `${pick} BB`}
                  </button>
                );
              })}
            </div>
          </>
        )}

        <div className="grid grid-cols-2 gap-2">
          <button data-testid="buyback-leave" onClick={onLeave}
            className="rounded-xl py-2.5 text-xs font-bold border"
            style={{ color: '#e5e7eb', borderColor: 'rgba(255,255,255,0.14)', background: 'rgba(255,255,255,0.04)' }}>
            Leave table
          </button>
          {range.canBuy ? (
            <button data-testid="buyback-buy" disabled={!ok} onClick={() => onBuy(n)}
              className="rounded-xl py-2.5 text-xs font-bold disabled:opacity-40"
              style={{ color: '#fff', background: '#15803d' }}>
              {ok ? `Buy in ${fmt(n)}` : 'Buy back in'}
            </button>
          ) : (
            <button data-testid="buyback-get-chips" disabled={!onClaimFreeChips || !freeChips || waiting}
              onClick={() => { setNow(Date.now()); onClaimFreeChips(); }}
              className="rounded-xl py-2.5 text-xs font-bold disabled:opacity-40"
              style={{ color: '#1a1300', background: '#f5c518' }}>
              {freeLabel}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
