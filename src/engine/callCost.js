// What a call costs you when the bet in front of you may be bigger than your stack.
//
// A call can never put in more than you have: facing a raise to 300,000 with
// 80,000 behind, calling is all in for 80,000. Whatever the raiser bet above
// your all-in that nobody else matches goes back to them when the round closes
// (uncalledTopBet / uncalledExcess), so it is not a pot you can win either.

// tableBet: the highest bet on this street. streetBet: what you already put in
// on this street. chips: what you have behind.
// Returns { toCall, owed, allIn }: toCall is what Call puts in (never more than
// your chips), owed the full amount the bet asks for, allIn whether calling
// puts your last chip in.
export function callCost(tableBet, streetBet, chips) {
  const owed = Math.max(0, (tableBet || 0) - (streetBet || 0));
  const have = Math.max(0, chips || 0);
  const toCall = Math.min(owed, have);
  return { toCall, owed, allIn: owed > 0 && have <= owed };
}

// The part of the pot you can still win by calling: the pot minus every chip
// other players have in on this street above the most you can match
// (streetBet + chips). Chips below that level, and everything from earlier
// streets, you can win; the rest is uncalled or a side pot without you.
export function winnablePot(pot, streetBet, chips, otherStreetBets = []) {
  const level = Math.max(0, streetBet || 0) + Math.max(0, chips || 0);
  const over = otherStreetBets.reduce((s, b) => s + Math.max(0, (b || 0) - level), 0);
  return Math.max(0, (pot || 0) - over);
}
