// Raise amount selector — shared by both game modes.
//
// Every amount shown here is the player's TOTAL bet for the street after the
// action ("raise to"), the way poker players read sizes. Before, the presets,
// slider and number box mixed "raise to" totals with "chips to add", so the same
// button meant different things in the Trainer and Bot Practice, and the
// no-bet presets ignored chips the player already had in (the BB's option):
// "½ Pot" could be no raise at all and "Pot" only a min-raise.
import { useState } from 'react';
import { fmt, BIG_BLIND } from '../../engine/constants';

// minRaiseTotal: the smallest legal "raise to", when the game's own rules already
// know it (Friends tables); otherwise it is worked out here. bigBlind: the table's
// big blind (Friends tables set it from the buy-in; Bots and Trainer use BIG_BLIND).
export default function RaiseMenu({ pot, playerSB, oppSB, playerChips, maxOppTotal, onRaise, onCancel, minRaiseTotal = null, bigBlind = BIG_BLIND }) {
  const facingBet = oppSB > playerSB;
  const maxTotal  = playerChips + playerSB;
  // Effective all-in is capped at the most any active opponent can cover.
  const effectiveAllIn = Math.min(maxTotal, maxOppTotal ?? maxTotal);
  // Min raise = call amount + last raise increment (which is at least 1 BB).
  // When player has less than a full BB committed (only the forced SB or nothing),
  // the raise increment equals the full opponent bet (2× rule from the SB seat).
  const lastIncrement = facingBet ? (playerSB < bigBlind ? oppSB : oppSB - playerSB) : bigBlind;
  const minTotal = minRaiseTotal ?? Math.min(oppSB + Math.max(lastIncrement, bigBlind), maxTotal);

  const [custom, setCustom]     = useState(minTotal);
  const [inputVal, setInputVal] = useState(String(minTotal));
  // A bet into an unopened street is a "bet"; anything over chips already in
  // (a blind, or someone's bet) is a "raise".
  const isRaise = facingBet || playerSB > 0;
  const verb    = isRaise ? 'Raise' : 'Bet';
  // "All In" is capped at the most any opponent can cover (anything above that
  // would only be refunded), so its amount can be less than the player's stack.
  const allInLabel = 'All In';

  // Presets are one tap. Facing a bet: 2× / 3× the bet plus a pot-sized raise;
  // into an unbet street: ½, ⅔ and full pot. All In always last.
  // `pot` already includes this street's bets.
  const potAfterCall = pot + Math.max(0, oppSB - playerSB);
  const potRaise = (f) => Math.min(Math.max(minTotal, Math.round((facingBet ? oppSB : playerSB) + f * potAfterCall)), maxTotal);
  const raw = facingBet
    ? [
        { label: '2×',    total: Math.min(oppSB * 2, maxTotal) },
        { label: '3×',    total: Math.min(oppSB * 3, maxTotal) },
        { label: 'Pot',   total: potRaise(1) },
      ]
    : [
        { label: '½ Pot', total: potRaise(0.5) },
        { label: '⅔ Pot', total: potRaise(2 / 3) },
        { label: 'Pot',   total: potRaise(1) },
      ];
  // Drop sizes that reach the stack (All In covers them) and repeats; keep All In.
  const sized = raw
    .filter(o => o.total < effectiveAllIn)
    .filter((o, i, arr) => i === 0 || o.total > arr[i - 1].total);
  const presets = [...sized, { label: allInLabel, total: effectiveAllIn }]
    .map(o => ({ ...o, extra: o.total - playerSB }));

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

  // A sheet that sits directly above the action buttons (it used to float over
  // the table and hid the player's hole cards and the board while sizing).
  return (
    // Opens over the table, right above the buttons (absolute, so the action bar
    // keeps its height and the table doesn't shift); phones held sideways open it
    // at the side of the screen instead (index.css, .table-side .raise-popup).
    <div className="raise-popup absolute bottom-full inset-x-0 mb-2 bg-gray-950 border border-white/10 rounded-2xl shadow-2xl shadow-black/80 z-10">
      <div className="flex items-center justify-between px-4 pt-2 pb-2 border-b border-white/10">
        <span className="text-[10px] text-gray-400 uppercase tracking-widest">{isRaise ? 'Raise to' : 'Bet amount'}</span>
        <button
          onClick={onCancel}
          className="w-11 h-11 -mr-3 flex items-center justify-center rounded-full text-gray-400 hover:text-white hover:bg-white/10 text-sm leading-none transition-all duration-150"
          aria-label="Cancel raise"
        >✕</button>
      </div>

      <div className={`grid gap-2 px-3 pt-3 pb-2 ${presets.length >= 4 ? 'grid-cols-4' : presets.length === 3 ? 'grid-cols-3' : presets.length === 1 ? 'grid-cols-1' : 'grid-cols-2'}`}>
        {presets.map(({ label, total, extra }) => (
          <button
            key={label}
            onClick={() => onRaise(total)}
            disabled={extra <= 0}
            className="bg-white/5 border border-white/10 hover:bg-amber-900/40 hover:border-amber-600/50 rounded-xl py-2.5 px-1 flex flex-col items-center gap-0.5 transition-all duration-150 active:scale-95 disabled:opacity-40 disabled:cursor-not-allowed"
            style={{ minHeight: 48 }}
          >
            <span className="text-white font-bold text-sm">{label}</span>
            <span className="text-gray-400 text-[10px] tabular-nums">{fmt(total)}</span>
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
          className="w-full accent-amber-500 cursor-pointer"
        />
        <div className="flex items-center justify-between text-[10px] text-gray-500 -mt-1">
          <span data-testid="raise-min">{fmt(minTotal)}</span>
          <span>{fmt(effectiveAllIn)} all in</span>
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
