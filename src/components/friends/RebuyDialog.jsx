// Pick how many chips to bring to a friends table, from one big blind up to the
// table's starting stack. kind 'rebuy': you're out of chips (nobody is topped
// up by themselves; until you add chips you sit out, and "Not now" closes this
// until you tap "Add chips"). kind 'sit': you're taking a seat (the buy-in).
import { useState } from 'react';
import { fmtChips } from '../../engine/friendTable';
import useDialogFocus from '../shared/useDialogFocus';

const digitsOf = (raw) => String(raw ?? '').replace(/\D/g, '').replace(/^0+/, '').slice(0, 10);

export default function RebuyDialog({ kind = 'rebuy', startingStack, bigBlind, onAdd, onLater }) {
  const dialogRef = useDialogFocus();
  const sit = kind === 'sit';
  const id = sit ? 'friends-buyin' : 'friends-rebuy';
  const max = startingStack;
  const min = Math.min(max, bigBlind);
  const [text, setText] = useState(String(max));
  const digits = digitsOf(text);
  const n = Number(digits);
  const ok = !!digits && n >= min && n <= max;
  const quick = [
    { label: '¼', amount: Math.max(min, Math.round(max / 4)) },
    { label: '½', amount: Math.max(min, Math.round(max / 2)) },
    { label: 'Full', amount: max },
  ];
  const note = !digits ? `Pick an amount up to ${fmtChips(max)}.`
    : n > max ? `The most you can ${sit ? 'bring' : 'add'} is ${fmtChips(max)}.`
      : n < min ? `The least you can ${sit ? 'bring' : 'add'} is ${fmtChips(min)}.`
        : `${Math.floor(n / bigBlind)} big blinds.`;

  return (
    <div ref={dialogRef} data-testid={`${id}-dialog`} role="dialog" aria-modal="true" aria-label={sit ? 'Buy in' : 'Add chips'}
      className="fixed inset-0 z-50 flex items-center justify-center px-4" style={{ background: 'rgba(0,0,0,0.6)' }}
      onClick={onLater}>
      <div className="w-full max-w-xs rounded-2xl border p-5 space-y-4"
        style={{ background: '#141418', borderColor: 'rgba(255,255,255,0.1)' }}
        onClick={e => e.stopPropagation()}>
        <div className="space-y-1.5">
          <p className="text-sm font-bold text-white">{sit ? 'How many chips are you bringing?' : 'You’re out of chips'}</p>
          <p className="text-xs text-gray-400 leading-relaxed">
            {sit
              ? `Bring any amount up to the starting stack of ${fmtChips(max)}.`
              : `Add chips to play the next hand, up to the starting stack of ${fmtChips(max)}. Until then you sit out.`}
          </p>
        </div>
        <label className="block">
          <span className="sr-only">Chips to add</span>
          <input data-testid={`${id}-amount`} aria-label={sit ? 'Chips to bring' : 'Chips to add'} inputMode="numeric" autoComplete="off"
            value={digits ? fmtChips(n) : ''} placeholder={fmtChips(max)}
            onChange={e => setText(digitsOf(e.target.value))}
            onKeyDown={e => { if (e.key === 'Enter' && ok) onAdd(n); }}
            className="w-full rounded-lg px-3 py-2 text-lg font-bold tabular-nums"
            style={{ background: '#0b0b0e', border: '1px solid #2a2a33', color: '#fff' }} />
          <span data-testid={`${id}-note`} className="block text-xs mt-1.5" style={{ color: digits && !ok ? '#fca5a5' : '#9ca3af' }}>{note}</span>
        </label>
        <div className="grid grid-cols-3 gap-2">
          {quick.map(q => (
            <button key={q.label} data-testid={`${id}-${q.label === 'Full' ? 'full' : q.label === '½' ? 'half' : 'quarter'}`}
              onClick={() => setText(String(q.amount))}
              className="rounded-lg py-1.5 text-xs font-bold border"
              style={{ color: n === q.amount ? '#bbf7d0' : '#d1d5db', borderColor: n === q.amount ? '#166534' : 'rgba(255,255,255,0.14)', background: 'rgba(255,255,255,0.04)' }}>
              {q.label}
            </button>
          ))}
        </div>
        <div className="grid grid-cols-2 gap-2">
          <button data-testid={`${id}-later`} onClick={onLater}
            className="rounded-xl py-2.5 text-xs font-bold border"
            style={{ color: '#e5e7eb', borderColor: 'rgba(255,255,255,0.14)', background: 'rgba(255,255,255,0.04)' }}>
            {sit ? 'Cancel' : 'Not now'}
          </button>
          <button data-testid={id} disabled={!ok} onClick={() => onAdd(n)}
            className="rounded-xl py-2.5 text-xs font-bold disabled:opacity-40"
            style={{ color: '#fff', background: '#15803d' }}>
            {ok ? `${sit ? 'Sit down with' : 'Add'} ${fmtChips(n)}` : sit ? 'Sit down' : 'Add chips'}
          </button>
        </div>
      </div>
    </div>
  );
}
