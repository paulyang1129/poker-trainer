// The Trainer review's letter grade for a hand, and what counts as a mistake
// at the key decision. The key decision is what the spot is about, so a hand
// whose key decision was a mistake can't grade better than C, however well
// the rest went (it used to read "B, good play" over a clear miss). Pure JS.

// Best / close / mistake for a graded decision (close spots cost 0.3 BB).
export function verdictOf(d) {
  if (!d) return null;
  if (d.isCorrect) return 'best';
  return (d.evDelta ?? -1) > -0.5 ? 'close' : 'mistake';
}
export const VERDICT_LABEL = { best: 'Best play', close: 'Close', mistake: 'Mistake' };

export const keyMistake = (decisions) => {
  const k = Array.isArray(decisions) ? decisions[0] : null;
  return !!(k?.keySpot && verdictOf(k) === 'mistake');
};

const GRADES = {
  A: { letter: 'A', color: 'text-emerald-400', bg: 'bg-emerald-950/60', desc: 'Near-perfect play' },
  B: { letter: 'B', color: 'text-blue-400', bg: 'bg-blue-950/60', desc: 'Good play with a few small leaks' },
  C: { letter: 'C', color: 'text-yellow-400', bg: 'bg-yellow-950/60', desc: 'Some misses to look over below' },
  D: { letter: 'D', color: 'text-red-400', bg: 'bg-red-950/60', desc: 'Several big mistakes. Read the note on each one' },
};

export function handLetterGrade(decisions) {
  const list = Array.isArray(decisions) ? decisions : [];
  const total = list.length;
  if (total === 0) return { letter: '—', color: 'text-gray-500', bg: 'bg-gray-800/40', desc: 'No decisions made', capped: false };
  const correct = list.filter(d => d.isCorrect).length;
  const pct = correct / total;
  const ev = list.reduce((s, d) => s + (d.evDelta ?? 0), 0);
  let g;
  if (pct >= 0.75 && ev >= -1.0) g = GRADES.A;
  else if (pct >= 0.75 || (pct >= 0.5 && ev >= -2.0)) g = GRADES.B;
  else if (pct >= 0.5 || ev >= -3.5) g = GRADES.C;
  else g = GRADES.D;
  if (keyMistake(list) && (g.letter === 'A' || g.letter === 'B')) {
    return { ...GRADES.C, desc: 'Capped at C: the key decision, the one this spot is about, was a mistake', capped: true };
  }
  return { ...g, capped: false };
}

// "Call 3 BB to win 12 BB: you need 20% equity" for the coach and the review.
export function potOddsLine(toCall, pot, bb) {
  if (!(toCall > 0) || !(bb > 0)) return null;
  const c = Math.round((toCall / bb) * 10) / 10;
  const win = Math.round((pot / bb) * 10) / 10;
  const need = Math.round((toCall / (pot + toCall)) * 100);
  return `Pot odds: call ${c} BB to win ${win} BB, so you need ${need}% equity to call.`;
}
