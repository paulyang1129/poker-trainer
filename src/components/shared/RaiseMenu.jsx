// Raise amount selector — shared by both game modes.
//
// Every amount shown here is the player's TOTAL bet for the street after the
// action ("raise to"), the way poker players read sizes. Before, the presets,
// slider and number box mixed "raise to" totals with "chips to add", so the same
// button meant different things in the Trainer and Bot Practice, and the
// no-bet presets ignored chips the player already had in (the BB's option):
// "½ Pot" could be no raise at all and "Pot" only a min-raise.
import { useEffect, useRef, useState } from 'react';
import { BIG_BLIND } from '../../engine/constants';
import useMoney from './useMoney';
import { raiseSizing } from './raisePresets';
import { shortcutAllowed, onScreen } from '../../ui/shortcuts';

// minRaiseTotal: the smallest legal "raise to", when the game's own rules already
// know it (Friends tables); otherwise it is worked out here. bigBlind: the table's
// big blind (Friends tables set it from the buy-in; Bots and Trainer use BIG_BLIND).
export default function RaiseMenu({ pot, playerSB, oppSB, playerChips, maxOppTotal, onRaise, onCancel, minRaiseTotal = null, bigBlind = BIG_BLIND }) {
  const fmt = useMoney();
  // Sizes, the minimum raise, the All In amount and the presets (raisePresets.js):
  // no preset is below the minimum legal raise, and "All In" (capped at the most
  // any opponent can cover) is never a raise below the minimum either.
  const { facingBet, isRaise, maxTotal, minTotal, effectiveAllIn, potAfterCall, presets } = raiseSizing({
    pot, playerSB, oppSB, playerChips, maxOppTotal, minRaiseTotal, bigBlind,
  });

  const [custom, setCustom]     = useState(minTotal);
  const [inputVal, setInputVal] = useState(String(minTotal));
  // A bet into an unopened street is a "bet"; anything over chips already in
  // (a blind, or someone's bet) is a "raise".
  const verb    = isRaise ? 'Raise' : 'Bet';

  const clampTotal = (total) => Math.min(Math.max(Math.round(total), minTotal), maxTotal);

  const applyTotal = (total) => {
    const clamped = clampTotal(total);
    setCustom(clamped);
    setInputVal(String(clamped));
  };

  // Typing moves the slider and the amount label straight away; the box itself
  // keeps what was typed until blur/Enter, then snaps to the legal range.
  const onType = (value) => {
    setInputVal(value);
    const n = parseInt(value, 10);
    if (Number.isFinite(n)) setCustom(clampTotal(n));
  };

  const commitInput = () => applyTotal(parseInt(inputVal, 10) || 0);

  const customExtra = custom - playerSB;

  // Big blinds and share of the pot for the amount readout.
  const bb = custom / bigBlind;
  const bbText = `${Number.isInteger(bb) ? bb : bb.toFixed(1)} BB`;
  const potShare = potAfterCall > 0 ? Math.round(((custom - (facingBet ? oppSB : playerSB)) / potAfterCall) * 100) : null;
  const step = (dir) => applyTotal(custom + dir * bigBlind);

  // Keys: 1 to 9 pick a size, Enter confirms the amount shown, Esc closes. Enter
  // in the amount box first takes what was typed (the box's own handler).
  const live = useRef({});
  const boxRef = useRef(null);
  live.current = { presets, custom, customExtra, onRaise, onCancel };
  useEffect(() => {
    const onKey = (e) => {
      // Only the menu on screen (a tab you left keeps its table, menu and all).
      if (!onScreen(boxRef.current)) return;
      const { presets: ps, custom: amt, customExtra: more, onRaise: raise, onCancel: cancel } = live.current;
      if (e.key === 'Escape' && !e.defaultPrevented) {
        if (document.querySelector('[role="dialog"][aria-modal="true"]')) return;
        e.preventDefault(); cancel?.(); return;
      }
      if (!shortcutAllowed(e)) return;
      if (/^[1-9]$/.test(e.key)) {
        const p = ps[Number(e.key) - 1];
        if (p && p.extra > 0) { e.preventDefault(); raise(p.total); }
      } else if (e.key === 'Enter') {
        const t = e.target;
        if (t && t.tagName && ['BUTTON', 'A'].includes(t.tagName)) return; // the focused button's own click
        if (more > 0) { e.preventDefault(); raise(amt); }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // A sheet that sits directly above the action buttons (it used to float over
  // the table and hid the player's hole cards and the board while sizing).
  return (
    // Opens over the table, right above the buttons (absolute, so the action bar
    // keeps its height and the table doesn't shift); phones held sideways open it
    // at the side of the screen instead (index.css, .table-side .raise-popup).
    <div ref={boxRef} data-raise-menu="" className="raise-popup absolute bottom-full inset-x-0 mb-2 bg-gray-950 border border-white/10 rounded-2xl shadow-2xl shadow-black/80 z-10">
      <div className="flex items-center justify-between px-4 pt-2 pb-2 border-b border-white/10">
        <span className="text-[10px] text-gray-400 uppercase tracking-widest">{isRaise ? 'Raise to' : 'Bet amount'}</span>
        <button
          onClick={onCancel}
          className="w-11 h-11 -mr-3 flex items-center justify-center rounded-full text-gray-400 hover:text-white hover:bg-white/10 text-sm leading-none transition-all duration-150"
          aria-label="Cancel raise"
        >✕</button>
      </div>

      <div className={`grid gap-2 px-3 pt-3 pb-2 ${presets.length >= 5 ? 'grid-cols-3' : presets.length === 4 ? 'grid-cols-4' : presets.length === 3 ? 'grid-cols-3' : presets.length === 1 ? 'grid-cols-1' : 'grid-cols-2'}`}>
        {presets.map(({ label, total, extra }, i) => (
          <button
            key={label}
            data-testid={`raise-preset-${i + 1}`}
            aria-keyshortcuts={i < 9 ? String(i + 1) : undefined}
            onClick={() => onRaise(total)}
            disabled={extra <= 0}
            className="bg-white/5 border border-white/10 hover:bg-amber-900/40 hover:border-amber-600/50 rounded-xl py-2.5 px-1 flex flex-col items-center gap-0.5 transition-all duration-150 active:scale-95 disabled:opacity-40 disabled:cursor-not-allowed"
            style={{ minHeight: 48 }}
          >
            <span className="text-white font-bold text-sm">{label}</span>
            {/* All In stops at what the biggest stack can call: then it isn't
                all of your chips, so it says it covers everyone. */}
            <span className="text-gray-400 text-[10px] tabular-nums">
              {fmt(total)}{label === 'All In' && total < maxTotal ? ' · covers all' : ''}
            </span>
          </button>
        ))}
      </div>

      <div className="px-3 pt-1 pb-3 space-y-2">
        <div className="flex items-center gap-2">
          <button
            onClick={() => step(-1)}
            disabled={custom <= minTotal}
            aria-label="One big blind less"
            className="w-12 h-12 shrink-0 rounded-xl border border-white/15 bg-white/5 text-white text-xl font-bold active:scale-95 disabled:opacity-30"
          >−</button>
          <div className="flex-1 text-center min-w-0">
            <input
              type="number"
              value={inputVal}
              min={minTotal}
              max={maxTotal}
              inputMode="numeric"
              aria-label={`${verb} to amount`}
              onChange={(e) => onType(e.target.value)}
              onBlur={commitInput}
              onKeyDown={(e) => e.key === 'Enter' && commitInput()}
              className="w-full bg-transparent text-center text-white text-2xl font-extrabold tabular-nums focus:outline-none [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
            />
            <div className="text-[11px] text-gray-400 tabular-nums">
              {bbText}{potShare != null && potShare > 0 ? ` · ${potShare}% pot` : ''}
            </div>
          </div>
          <button
            onClick={() => step(1)}
            disabled={custom >= maxTotal}
            aria-label="One big blind more"
            className="w-12 h-12 shrink-0 rounded-xl border border-white/15 bg-white/5 text-white text-xl font-bold active:scale-95 disabled:opacity-30"
          >+</button>
        </div>
        <input
          type="range"
          min={minTotal}
          max={maxTotal}
          step={bigBlind}
          value={custom}
          aria-label={`${verb} size`}
          onChange={(e) => applyTotal(Number(e.target.value))}
          className="bet-slider w-full accent-amber-500 cursor-pointer"
        />
        <div className="flex items-center justify-between text-[10px] text-gray-500 -mt-1">
          <span data-testid="raise-min">{fmt(minTotal)}</span>
          <span>{fmt(maxTotal)} all in</span>
        </div>
        <button
          data-testid="raise-confirm"
          onClick={() => onRaise(custom)}
          disabled={customExtra <= 0}
          className="w-full rounded-xl text-white font-extrabold text-base transition-all duration-150 active:scale-[0.98] disabled:opacity-40 disabled:cursor-not-allowed"
          style={{ minHeight: 52, background: 'linear-gradient(170deg, #92400e 0%, #d97706 50%, #92400e 100%)' }}
        >
          {verb} {isRaise ? 'to ' : ''}{fmt(custom)}
        </button>
      </div>
    </div>
  );
}
