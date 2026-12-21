// Raise amount selector — shared by both game modes.
//
// Every amount shown here is the player's TOTAL bet for the street after the
// action ("raise to"), the way poker players read sizes. Before, the presets,
// slider and number box mixed "raise to" totals with "chips to add", so the same
// button meant different things in the Trainer and Bot Practice, and the
// no-bet presets ignored chips the player already had in (the BB's option):
// "½ Pot" could be no raise at all and "Pot" only a min-raise.
import { useState } from 'react';
import { fmt, BIG_BLIND } from '../../lib/poker/gameState';

export default function RaiseMenu({ pot, playerSB, oppSB, playerChips, maxOppTotal, onRaise, onCancel }) {
  const facingBet = oppSB > playerSB;
  const maxTotal  = playerChips + playerSB;
  // Effective all-in is capped at the most any active opponent can cover.
  const effectiveAllIn = Math.min(maxTotal, maxOppTotal ?? maxTotal);
  // Min raise = call amount + last raise increment (which is at least 1 BB).
  // When player has less than a full BB committed (only the forced SB or nothing),
  // the raise increment equals the full opponent bet (2× rule from the SB seat).
  const lastIncrement = facingBet ? (playerSB < BIG_BLIND ? oppSB : oppSB - playerSB) : BIG_BLIND;
  const minTotal = Math.min(oppSB + Math.max(lastIncrement, BIG_BLIND), maxTotal);

  const [custom, setCustom]     = useState(minTotal);
  const [inputVal, setInputVal] = useState(String(minTotal));
  // A bet into an unopened street is a "bet"; anything over chips already in
  // (a blind, or someone's bet) is a "raise".
  const isRaise = facingBet || playerSB > 0;
  const verb    = isRaise ? 'Raise' : 'Bet';
  // "All In" is capped at the most any opponent can cover (anything above that
  // would only be refunded), so its amount can be less than the player's stack.
  const allInLabel = 'All In';

  let presets;
  if (facingBet) {
    const twoX   = Math.min(oppSB * 2, maxTotal);
    const threeX = Math.min(oppSB * 3, maxTotal);
    if (twoX === maxTotal) {
      // Player can't afford even 2×; only show All In to avoid duplicate buttons.
      presets = [{ label: allInLabel, total: effectiveAllIn, extra: effectiveAllIn - playerSB }];
    } else {
      const raw = [
        { label: '2×',       total: twoX,           extra: twoX   - playerSB },
        { label: '3×',       total: threeX,          extra: threeX - playerSB },
        { label: allInLabel, total: effectiveAllIn,  extra: effectiveAllIn - playerSB },
      ];
      // Always keep All In (last); deduplicate middle entries only.
      presets = raw.filter((o, i, arr) => i === arr.length - 1 || i === 0 || o.total > arr[i - 1].total);
    }
  } else {
    // Nothing to call. `pot` already includes this street's bets, so a pot-sized
    // bet adds `pot` on top of what the player has in (the BB's own blind when
    // it has the option). Never below the minimum raise.
    const halfPot = Math.min(Math.max(minTotal, playerSB + Math.round(pot / 2)), maxTotal);
    const fullPot = Math.min(Math.max(minTotal, playerSB + pot), maxTotal);
    const raw = [
      { label: '½ Pot',    total: halfPot,          extra: halfPot - playerSB },
      { label: 'Pot',      total: fullPot,           extra: fullPot - playerSB },
      { label: allInLabel, total: effectiveAllIn,    extra: effectiveAllIn - playerSB },
    ];
    presets = raw.filter((o, i, arr) => i === arr.length - 1 || i === 0 || o.total > arr[i - 1].total);
  }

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

  // Rendered in the normal flow above the action buttons (it used to float over
  // the table and hid the player's hole cards and the board while sizing).
  return (
    <div className="raise-popup relative mb-2 bg-gray-950 border border-white/10 rounded-2xl shadow-2xl shadow-black/80 z-10">
      <div className="flex items-center justify-between px-4 pt-3 pb-2.5 border-b border-white/10">
        <span className="text-[10px] text-gray-500 uppercase tracking-widest">{isRaise ? 'Raise to' : 'Bet amount'}</span>
        <button
          onClick={onCancel}
          className="w-6 h-6 flex items-center justify-center rounded-full text-gray-500 hover:text-white hover:bg-white/10 text-xs leading-none transition-all duration-150"
          aria-label="Cancel raise"
        >✕</button>
      </div>

      <div className={`grid gap-2 px-3 pt-3 pb-2 ${presets.length === 3 ? 'grid-cols-3' : presets.length === 1 ? 'grid-cols-1' : 'grid-cols-2'}`}>
        {presets.map(({ label, total, extra }) => (
          <button
            key={label}
            onClick={() => onRaise(total)}
            disabled={extra <= 0}
            className="bg-white/5 border border-white/10 hover:bg-emerald-900/50 hover:border-emerald-600/50 rounded-xl py-3 px-2 flex flex-col items-center gap-0.5 transition-all duration-150 active:scale-95 disabled:opacity-40 disabled:cursor-not-allowed"
          >
            <span className="text-white font-bold text-sm">{label}</span>
            <span className="text-gray-500 text-[10px]">{fmt(total)}</span>
          </button>
        ))}
      </div>

      <div className="px-4 pt-1 pb-4 space-y-2">
        <div className="flex items-center justify-between">
          <span className="text-[10px] text-gray-500 uppercase tracking-wider">Custom</span>
          <span className="text-white font-semibold text-xs">{fmt(custom)}</span>
        </div>
        <input
          type="range"
          min={minTotal}
          max={maxTotal}
          step={BIG_BLIND}
          value={custom}
          onChange={(e) => applyTotal(Number(e.target.value))}
          className="w-full accent-emerald-500 cursor-pointer"
        />
        <div className="flex items-center justify-between text-[10px] text-gray-600 -mt-1">
          <span data-testid="raise-min">{fmt(minTotal)}</span>
          <span>{fmt(effectiveAllIn)} all in</span>
        </div>
        <div className="flex gap-2 pt-1">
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
            className="flex-1 bg-black/40 border border-white/15 rounded-lg px-3 py-2 text-white text-sm focus:outline-none focus:border-emerald-500/50 [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
          />
          <button
            onClick={() => onRaise(custom)}
            disabled={customExtra <= 0}
            className="bg-emerald-700 hover:bg-emerald-600 text-white font-bold px-4 py-2 rounded-lg text-sm transition-all duration-150 active:scale-95 disabled:opacity-40 disabled:cursor-not-allowed"
          >
            {verb} ↑
          </button>
        </div>
      </div>
    </div>
  );
}
