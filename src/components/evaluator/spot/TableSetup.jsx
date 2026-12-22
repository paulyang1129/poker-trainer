// Table settings for the hand builder: how many players, which seat is yours,
// everyone's stack (one number for all, or one per seat) and the ante.
import { useState } from 'react';
import { positionsFor, preflopOrder, stackOf, MIN_PLAYERS, MAX_PLAYERS, POSITION_NAME, fmtBB } from '../../../engine/spotBuilder.js';

const STACK_PICKS = [10, 25, 50, 100, 200];
const ANTE_PICKS = [0, 0.1, 0.2, 0.5];

export default function TableSetup({ setup, onChange }) {
  const [perSeat, setPerSeat] = useState(() => Object.keys(setup.stacks || {}).length > 0);
  const seats = preflopOrder(setup.players);
  const set = (patch) => onChange(s => ({ ...s, ...patch }));
  const setPlayers = (n) => onChange(s => {
    const players = Math.max(MIN_PLAYERS, Math.min(MAX_PLAYERS, n));
    const pos = positionsFor(players);
    return { ...s, players, hero: pos.includes(s.hero) ? s.hero : 'BTN' };
  });
  const setSeatStack = (pos, v) => onChange(s => {
    const stacks = { ...(s.stacks || {}) };
    const n = Number(v);
    if (n > 0) stacks[pos] = n; else delete stacks[pos];
    return { ...s, stacks };
  });
  const label = 'text-[10px] uppercase tracking-widest text-gray-400 font-semibold';

  return (
    <section data-testid="spot-setup" className="rounded-xl border border-white/10 bg-white/5 p-3 space-y-3">
      <div className="flex items-center justify-between gap-3">
        <div>
          <p className={label}>Players</p>
          <p className="text-[11px] text-gray-500">Seats dealt in</p>
        </div>
        <div className="flex items-center gap-2">
          <button type="button" aria-label="One player fewer" data-testid="spot-players-minus" disabled={setup.players <= MIN_PLAYERS}
            onClick={() => setPlayers(setup.players - 1)}
            className="w-10 h-10 rounded-lg bg-white/10 text-white text-lg font-bold disabled:opacity-30">−</button>
          <span data-testid="spot-players" className="w-8 text-center text-xl font-extrabold text-white tabular-nums">{setup.players}</span>
          <button type="button" aria-label="One more player" data-testid="spot-players-plus" disabled={setup.players >= MAX_PLAYERS}
            onClick={() => setPlayers(setup.players + 1)}
            className="w-10 h-10 rounded-lg bg-white/10 text-white text-lg font-bold disabled:opacity-30">+</button>
        </div>
      </div>

      <div>
        <p className={`${label} mb-1.5`}>Your seat</p>
        <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Your seat">
          {seats.map(pos => (
            <button key={pos} type="button" role="radio" aria-checked={setup.hero === pos} title={POSITION_NAME[pos]}
              data-testid={`spot-seat-${pos}`} onClick={() => set({ hero: pos })}
              className={`rounded-lg px-2.5 py-1.5 text-xs font-bold border ${setup.hero === pos ? 'bg-amber-500/20 border-amber-400 text-amber-200' : 'border-white/15 text-gray-300 hover:text-white'}`}>
              {pos}
            </button>
          ))}
        </div>
      </div>

      <div className="space-y-1.5">
        <div className="flex items-center justify-between gap-2">
          <p className={label}>Stacks</p>
          <button type="button" data-testid="spot-per-seat" onClick={() => {
            if (perSeat) onChange(s => ({ ...s, stacks: {} }));
            setPerSeat(!perSeat);
          }} className="text-[11px] font-semibold text-sky-300 hover:text-sky-200">
            {perSeat ? 'Same for everyone' : 'Set each stack'}
          </button>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <label className="flex items-center gap-1.5 text-xs text-gray-400">
            <span>{perSeat ? 'Others' : 'Everyone'}</span>
            <input type="number" inputMode="decimal" min="1" step="1" data-testid="spot-stack-all"
              value={setup.stackBB} onChange={e => set({ stackBB: e.target.value })}
              onBlur={() => set({ stackBB: Math.max(1, Number(setup.stackBB) || 100) })}
              className="w-20 rounded-md bg-black/40 border border-white/15 px-2 py-1.5 text-white text-sm tabular-nums" />
            <span>BB</span>
          </label>
          {STACK_PICKS.map(v => (
            <button key={v} type="button" onClick={() => set({ stackBB: v })}
              className={`rounded-md px-2 py-1 text-[11px] font-semibold border ${Number(setup.stackBB) === v ? 'border-emerald-400 text-emerald-300 bg-emerald-500/10' : 'border-white/15 text-gray-300'}`}>
              {v}
            </button>
          ))}
        </div>
        {perSeat && (
          <div className="grid grid-cols-3 gap-1.5 pt-1" data-testid="spot-stacks">
            {seats.map(pos => (
              <label key={pos} className="flex items-center gap-1 rounded-lg bg-black/25 px-2 py-1.5 text-[11px] text-gray-400">
                <span className={`w-10 shrink-0 font-bold ${pos === setup.hero ? 'text-amber-300' : 'text-gray-300'}`}>{pos}</span>
                <input type="number" inputMode="decimal" min="0.5" step="0.5" aria-label={`${pos} stack in big blinds`}
                  data-testid={`spot-stack-${pos}`}
                  placeholder={fmtBB(stackOf({ ...setup, stacks: {} }, pos))}
                  value={setup.stacks?.[pos] ?? ''} onChange={e => setSeatStack(pos, e.target.value)}
                  className="w-full min-w-0 rounded bg-black/40 border border-white/10 px-1.5 py-1 text-white text-xs tabular-nums" />
              </label>
            ))}
          </div>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        <p className={`${label} mr-1`}>Ante</p>
        {ANTE_PICKS.map(v => (
          <button key={v} type="button" data-testid={`spot-ante-${v}`} onClick={() => set({ ante: v })}
            className={`rounded-md px-2 py-1 text-[11px] font-semibold border ${Number(setup.ante || 0) === v ? 'border-emerald-400 text-emerald-300 bg-emerald-500/10' : 'border-white/15 text-gray-300'}`}>
            {v === 0 ? 'None' : `${fmtBB(v)} BB`}
          </button>
        ))}
        <span className="text-[10px] text-gray-500">each player</span>
      </div>
    </section>
  );
}
