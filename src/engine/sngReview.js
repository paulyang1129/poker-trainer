// sngReview.js — the review at the end of a Sit & Go (no browser, no React):
// how many hands, how many of your graded decisions were good, your biggest
// mistakes and the biggest pots, each with its hand record so it can open in
// Review a hand. records: the Bots hand history (engine/handHistory.js); a
// record's player actions carry the grade made at the table.

export const MAX_MISTAKES = 5;
export const MAX_POTS = 3;

const ACT = { fold: 'Fold', check: 'Check', call: 'Call', raise: 'Raise', bet: 'Bet', 'all-in': 'All in' };
export const actWord = (a) => ACT[a] || a;

// The hands of this tournament: played at or after it started.
export function sngHands(records, startedAt) {
  if (!Number.isFinite(startedAt)) return [];
  return (Array.isArray(records) ? records : [])
    .filter(r => r && Number.isFinite(r.timestamp) && r.timestamp >= startedAt)
    .sort((a, b) => a.timestamp - b.timestamp || (a.handNum ?? 0) - (b.handNum ?? 0));
}

export function sngSummary(records, startedAt) {
  const hands = sngHands(records, startedAt);
  let decisions = 0;
  let good = 0;
  const mistakes = [];
  for (const r of hands) {
    for (const a of r.actions || []) {
      if (a.actor !== 'player' || !a.grade) continue;
      decisions += 1;
      if (a.grade.isCorrect || a.grade.verdict === 'optimal') good += 1;
      if (a.grade.verdict === 'mistake') {
        mistakes.push({
          handNum: r.handNum, street: a.street, action: a.action,
          better: (a.grade.correctActions || []).map(actWord),
          evDelta: Number(a.grade.evDelta) || 0, record: r,
        });
      }
    }
  }
  mistakes.sort((x, y) => x.evDelta - y.evDelta);
  const biggest = hands
    .filter(r => Number(r.result?.pot) > 0)
    .sort((a, b) => b.result.pot - a.result.pot)
    .slice(0, MAX_POTS)
    .map(r => ({ handNum: r.handNum, pot: r.result.pot, net: Number(r.result.playerNet) || 0, record: r }));
  return { hands: hands.length, decisions, good, mistakes: mistakes.slice(0, MAX_MISTAKES), mistakeCount: mistakes.length, biggest };
}
