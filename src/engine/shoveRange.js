// How wide a range goes all in before the flop for this many big blinds.
//
// A short stack's re-raise all in is much wider than a deep 3-bet: at 12 big
// blinds a big blind re-shoves about a third of its hands over a button open,
// at 100 only the best few percent get it in. Used where a call of an all-in
// ends the betting (the spot advisor and decisionAnalyzer's all-in calls), so
// the equity the call is judged on comes from the hands that really shove.
// Pure.
export function allInRangeWidth(bb) {
  if (bb <= 8) return 0.45;
  if (bb <= 12) return 0.32;
  if (bb <= 18) return 0.22;
  if (bb <= 30) return 0.14;
  if (bb <= 60) return 0.08;
  return 0.05;
}
