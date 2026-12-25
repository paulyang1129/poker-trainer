// Table settings for a hand you set up: how many players, which seat is yours,
// whether amounts are in big blinds or in the game's own chips (with its
// blinds, for a hand from a real game), everyone's stack (one number for all,
// or one per seat) and the ante.
import { useEffect, useState } from 'react';
import {
  positionsFor, preflopOrder, stackOf, MIN_PLAYERS, MAX_PLAYERS, POSITION_NAME, fmtBB, setBlinds, blindsOf,
} from '../../../engine/spotBuilder.js';
import AmountInput from './AmountInput';

const STACK_PICKS = [10, 25, 50, 100, 200];
const ANTE_PICKS = [0, 0.1, 0.2, 0.5];
const label = 'text-[10px] uppercase tracking-widest text-gray-400 font-semibold';
const chip = on => `rounded-md px-2 py-1 text-[11px] font-semibold border ${on ? 'border-amber-400/70 text-amber-200 bg-amber-500/15' : 'border-white/15 text-gray-300'}`;

export default function TableSetup({ setup, onChange, money }) {
  const [perSeat, setPerSeat] = useState(() => Object.keys(setup.stacks || {}).length > 0);
  // A hand opened with its own stacks per seat (a saved hand, or one sent from
  // the Bots table) shows them, even while this screen is already open.
  const hasSeatStacks = Object.keys(setup.stacks || {}).length > 0;
  useEffect(() => { if (hasSeatStacks) setPerSeat(true); }, [hasSeatStacks]);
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
  const box = 'rounded-md bg-black/40 border border-white/15 px-2 py-1.5 text-white text-sm tabular-nums';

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

      <Units setup={setup} onChange={onChange} />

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
            <AmountInput money={money} testId="spot-stack-all" label={`Everyone's stack in ${money.unit}`} min="1" fallback={100}
              value={setup.stackBB} onChange={v => set({ stackBB: v })} className={`${money.chips ? 'w-28' : 'w-20'} ${box}`} />
            <span>{money.chips ? 'chips' : 'BB'}</span>
          </label>
          {STACK_PICKS.map(v => (
            <button key={v} type="button" onClick={() => set({ stackBB: v })} className={chip(Number(setup.stackBB) === v)}>
              {money.chips ? `${v} BB` : v}
            </button>
          ))}
        </div>
        {perSeat && (
          <div className={`grid ${money.chips ? 'grid-cols-2 sm:grid-cols-3' : 'grid-cols-3'} gap-1.5 pt-1`} data-testid="spot-stacks">
            {seats.map(pos => (
              <label key={pos} className="flex items-center gap-1 rounded-lg bg-black/25 px-2 py-1.5 text-[11px] text-gray-400">
                <span className={`w-10 shrink-0 font-bold ${pos === setup.hero ? 'text-amber-300' : 'text-gray-300'}`}>{pos}</span>
                <AmountInput money={money} testId={`spot-stack-${pos}`} label={`${pos} stack in ${money.unit}`}
                  placeholder={money.fmt(stackOf({ ...setup, stacks: {} }, pos))}
                  value={setup.stacks?.[pos] ?? ''} onChange={v => setSeatStack(pos, v)}
                  className="w-full min-w-0 rounded bg-black/40 border border-white/10 px-1.5 py-1 text-white text-xs tabular-nums" />
              </label>
            ))}
          </div>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        <p className={`${label} mr-1`}>Ante</p>
        {money.chips ? (
          <>
            <button type="button" data-testid="spot-ante-0" onClick={() => set({ ante: 0 })} className={chip(!(Number(setup.ante) > 0))}>None</button>
            <AmountInput money={money} testId="spot-ante-chips" label="Ante in chips" placeholder="0"
              value={Number(setup.ante) > 0 ? setup.ante : ''} onChange={v => set({ ante: Number(v) > 0 ? v : 0 })}
              className="w-20 rounded-md bg-black/40 border border-white/15 px-2 py-1 text-white text-xs tabular-nums" />
          </>
        ) : ANTE_PICKS.map(v => (
          <button key={v} type="button" data-testid={`spot-ante-${v}`} onClick={() => set({ ante: v })} className={chip(Number(setup.ante || 0) === v)}>
            {v === 0 ? 'None' : `${fmtBB(v)} BB`}
          </button>
        ))}
        <span className="text-[10px] text-gray-500">each player</span>
      </div>
    </section>
  );
}

// Big blinds, or the chips of the game the hand came from (with its blinds).
function Units({ setup, onChange }) {
  const chips = setup.units === 'chips';
  const b = blindsOf(setup);
  const [sb, setSb] = useState(String(b.sb));
  const [bb, setBb] = useState(String(b.bb));
  useEffect(() => { setSb(String(b.sb)); setBb(String(b.bb)); }, [b.sb, b.bb]);
  const commit = (nsb, nbb) => {
    const s = Number(nsb), B = Number(nbb);
    if (!(B > 0) || !(s > 0) || s > B) return;
    onChange(st => setBlinds(st, { sb: s, bb: B }));
  };
  const setUnits = (u) => onChange(s => ({ ...s, units: u, blinds: blindsOf(s) }));
  const box = 'w-20 rounded-md bg-black/40 border border-white/15 px-1.5 py-1 text-white text-xs tabular-nums';
  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-2">
        <p className={label}>Amounts in</p>
        <div className="grid grid-cols-2 gap-1 rounded-lg bg-black/30 p-0.5" role="radiogroup" aria-label="Amounts in">
          {[['bb', 'Big blinds'], ['chips', 'Chips']].map(([id, word]) => (
            <button key={id} type="button" role="radio" aria-checked={(id === 'chips') === chips} data-testid={`spot-units-${id}`}
              onClick={() => setUnits(id)}
              className={`rounded-md px-2.5 py-1 text-[11px] font-bold ${(id === 'chips') === chips ? 'bg-white/15 text-white' : 'text-gray-400'}`}>
              {word}
            </button>
          ))}
        </div>
      </div>
      {chips && (
        <div className="flex flex-wrap items-center gap-1.5 text-xs text-gray-400" data-testid="spot-blinds">
          <span>Blinds</span>
          <input type="number" inputMode="decimal" min="0" step="any" aria-label="Small blind" data-testid="spot-blind-sb"
            value={sb} onChange={e => { setSb(e.target.value); commit(e.target.value, bb); }} className={box} />
          <span>/</span>
          <input type="number" inputMode="decimal" min="0" step="any" aria-label="Big blind" data-testid="spot-blind-bb"
            value={bb} onChange={e => { setBb(e.target.value); commit(sb, e.target.value); }} className={box} />
          <span className="text-[10px] text-gray-500">Type stacks and bets as they were at the table.</span>
        </div>
      )}
    </div>
  );
}
