// Coach mode (Settings → Coach mode, on by default): right after your key
// decision in a Trainer spot, before the hand plays on, the verdict (Best
// play / Close / Mistake), the best play and why, the price, and what it cost
// in big blinds. Continue plays the hand on with your move; Try again takes
// the move back to choose again at the same cards and board (that try is
// practice: it shows its grade but doesn't count in your records).
import DecisionAdvice from '../shared/DecisionAdvice';
import { verdictOf, VERDICT_LABEL, potOddsLine } from '../../engine/trainerGrade';

const TONE = {
  best: { color: '#3ccf6e', border: 'rgba(60,207,110,0.45)' },
  close: { color: '#f2c14e', border: 'rgba(242,193,78,0.45)' },
  mistake: { color: '#ff6b62', border: 'rgba(224,49,43,0.55)' },
};
const ACTION_WORD = { fold: 'Fold', check: 'Check', call: 'Call', raise: 'Raise' };

export default function CoachPanel({ coach, bigBlind, onContinue, onRetry }) {
  if (!coach?.result) return null;
  const r = coach.result;
  const v = verdictOf(r);
  const tone = TONE[v];
  const cost = r.isCorrect ? 0 : Math.abs(r.evDelta ?? 0);
  const did = coach.move?.kind === 'raise' ? (coach.toCall > 0 || coach.street === 'preflop' ? 'Raise' : 'Bet') : ACTION_WORD[coach.move?.action] || '';
  // Multiway grades already say the price in their words (pot: null).
  const odds = coach.pot == null ? null : potOddsLine(coach.toCall, coach.pot, bigBlind);
  return (
    <div data-testid="coach-panel" data-verdict={v} role="dialog" aria-label="Coach" aria-live="polite"
      className="rounded-2xl p-3 space-y-2 mb-2" style={{ background: 'var(--lobby-panel)', border: `1.5px solid ${tone.border}` }}>
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <p className="text-sm font-bold" style={{ color: tone.color }}>
          <span data-testid="coach-verdict">{VERDICT_LABEL[v]}</span>
          <span className="text-gray-300 font-semibold">{did ? ` · You: ${did}` : ''}</span>
        </p>
        <p data-testid="coach-cost" className="text-xs font-mono font-bold" style={{ color: cost ? '#ff6b62' : 'var(--lobby-muted)' }}>
          {cost ? `costs ${cost.toFixed(1)} BB` : 'no cost'}
        </p>
      </div>
      {coach.retry && <p data-testid="coach-retry-note" className="text-[11px]" style={{ color: 'var(--lobby-muted)' }}>Practice try: this one doesn't count in your records.</p>}
      <DecisionAdvice street={coach.street} isCorrect={r.isCorrect} correctActions={r.correctActions} facingBet={coach.toCall > 0}
        why={r.shortFeedback} sizing={r.sizing} />
      {odds && <p data-testid="coach-pot-odds" className="text-xs text-gray-300">{odds}</p>}
      <div className="flex gap-2 pt-1">
        <button type="button" data-testid="coach-continue" data-autofocus="" onClick={onContinue} className="lobby-btn flex-1 text-sm" style={{ minHeight: 40 }}>
          Continue
        </button>
        <button type="button" data-testid="coach-retry" onClick={onRetry} className="lobby-btn-outline flex-1 text-sm" style={{ minHeight: 40 }}>
          Try again
        </button>
      </div>
    </div>
  );
}
