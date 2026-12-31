// raisePresets.js — pure sizing for RaiseMenu (no React, so plain node can test it).
//
// Every amount is the player's TOTAL street bet after the action ("raise to").
//   pot          — the pot, this street's bets included
//   playerSB     — the player's chips in this street
//   oppSB        — the bet to match
//   playerChips  — the player's chips behind
//   maxOppTotal  — the most any live opponent can put in this street (null: no cap)
//   minRaiseTotal— the smallest legal "raise to" when the game already knows it
//   bigBlind     — the table's big blind
//
// returns { facingBet, isRaise, maxTotal, minTotal, effectiveAllIn, potAfterCall, presets }
//   presets: [{ label, total, extra }], All In last. No preset is ever below the
//   minimum legal raise, except a real all-in for less (the stack can't make a
//   full raise), which is always legal.
export function raiseSizing({ pot, playerSB, oppSB, playerChips, maxOppTotal = null, minRaiseTotal = null, bigBlind }) {
  const facingBet = oppSB > playerSB;
  const maxTotal  = playerChips + playerSB;
  // Min raise = call amount + last raise increment (which is at least 1 BB).
  // When player has less than a full BB committed (only the forced SB or nothing),
  // the raise increment equals the full opponent bet (2× rule from the SB seat).
  const lastIncrement = facingBet ? (playerSB < bigBlind ? oppSB : oppSB - playerSB) : bigBlind;
  // Never above the stack: with fewer chips than a min raise the smallest (and
  // only) raise is all-in.
  const minTotal = Math.min(minRaiseTotal ?? (oppSB + Math.max(lastIncrement, bigBlind)), maxTotal);
  // "All In" is capped at the most any opponent can cover (anything above that
  // would only be refunded), but never below the minimum raise: when nobody can
  // cover a min raise, the smallest legal raise is what the button puts in (a
  // raise to less than that is illegal unless it is the player's whole stack).
  const effectiveAllIn = Math.min(maxTotal, Math.max(maxOppTotal ?? maxTotal, minTotal));
  const clampPreset = (t) => Math.min(Math.max(Math.round(t), minTotal), maxTotal);

  // Facing a bet: 2× / 3× the bet plus a pot-sized raise; into an unbet street:
  // ½, ⅔ and full pot. `pot` already includes this street's bets.
  const potAfterCall = pot + Math.max(0, oppSB - playerSB);
  const potRaise = (f) => clampPreset((facingBet ? oppSB : playerSB) + f * potAfterCall);
  const raw = facingBet
    ? [
        { label: '2×',  total: clampPreset(oppSB * 2) },
        { label: '3×',  total: clampPreset(oppSB * 3) },
        { label: 'Pot', total: potRaise(1) },
      ]
    : [
        { label: '⅓ Pot', total: potRaise(1 / 3) },
        { label: '½ Pot', total: potRaise(0.5) },
        { label: '⅔ Pot', total: potRaise(2 / 3) },
        { label: '¾ Pot', total: potRaise(0.75) },
        { label: 'Pot',   total: potRaise(1) },
      ];
  // Drop sizes that reach the All In amount (All In covers them) and repeats.
  const sized = raw
    .filter(o => o.total < effectiveAllIn)
    .filter((o, i, arr) => i === 0 || o.total > arr[i - 1].total);
  const presets = [...sized, { label: 'All In', total: effectiveAllIn }]
    .map(o => ({ ...o, extra: o.total - playerSB }));

  return { facingBet, isRaise: facingBet || playerSB > 0, maxTotal, minTotal, effectiveAllIn, potAfterCall, presets };
}
