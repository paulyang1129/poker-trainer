import { compareHands } from './gtoLogic.js';

// Splits total pot into side pots based on each participant's investment.
// participants: [{ id, investment, folded, holeCards }]
export function buildSidePots(participants) {
  const sorted = [...participants].sort((a, b) => a.investment - b.investment);
  const pots = [];
  let prevLevel = 0;
  let dead = 0;
  for (const p of sorted) {
    if (p.investment <= prevLevel) continue;
    const tier     = p.investment - prevLevel;
    const count    = participants.filter(q => q.investment > prevLevel).length;
    const eligible = participants.filter(q => !q.folded && q.investment >= p.investment);
    if (count > 0) {
      if (eligible.length > 0) { pots.push({ amount: tier * count + dead, eligible }); dead = 0; }
      // Chips that only folded players put in at this level are dead money:
      // they go to the pot below (or the next pot, if none yet) rather than vanishing.
      else if (pots.length > 0) pots[pots.length - 1].amount += tier * count;
      else dead += tier * count;
    }
    prevLevel = p.investment;
  }
  if (dead > 0) {
    // Only folded players invested anything above the live players' level of 0:
    // the live players share it.
    const live = participants.filter(q => !q.folded);
    if (live.length > 0) pots.push({ amount: dead, eligible: live });
  }
  return pots;
}

// The uncalled part of a bet: whatever is above the largest bet anyone else made
// this street. otherBets includes players who folded, because their chips stay in
// the pot and so were matched up to their own level.
export function uncalledExcess(bet, otherBets) {
  const top = Math.max(0, ...otherBets.map(b => b || 0));
  return Math.max(0, bet - top);
}

// The winner(s) of one pot. compare(a, b) returns 'win' when a beats b,
// 'split' on a tie, anything else when a loses. Ties all share the pot.
export function pickWinners(eligible, compare) {
  if (eligible.length === 0) return [];
  if (eligible.length === 1) return eligible;
  let winners = [eligible[0]];
  for (const p of eligible.slice(1)) {
    const cmp = compare(p, winners[0]);
    if (cmp === 'win')        winners = [p];
    else if (cmp === 'split') winners.push(p);
  }
  return winners;
}

// The winner(s) of one pot by best five-card hand on this board.
export function findPotWinners(eligible, board) {
  return pickWinners(eligible, (a, b) =>
    compareHands([...a.holeCards, ...board], [...b.holeCards, ...board]));
}

// One pot shared by its winners: equal shares, and the odd chips that don't
// divide evenly go one at a time to the winners in seat order starting left of
// the button (the card-room rule; it used to all go to the first winner listed,
// which was always the player).
// order(w) → the winner's place clockwise from the button: 0 for the first seat
// left of it. Without it the odd chips go in the order the winners are listed.
// Returns each winner's chips, in the same order as winners.
export function splitPot(amount, winners, order = null) {
  const n = winners.length;
  if (n === 0) return [];
  const share  = Math.floor(amount / n);
  let odd      = amount - share * n; // always fewer than n
  const shares = winners.map(() => share);
  const turn   = winners.map((_, i) => i);
  if (order) turn.sort((a, b) => order(winners[a]) - order(winners[b]));
  for (const i of turn) { if (odd <= 0) break; shares[i] += 1; odd -= 1; }
  return shares;
}
