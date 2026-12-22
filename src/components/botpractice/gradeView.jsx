// The grade beside one of your actions in a hand review (rating and EV) and the
// advice under it. Shared by the hand history's detail view and the replayer.
import DecisionAdvice from '../shared/DecisionAdvice';
import { getRating } from '../../engine/decisionAnalyzer';

function fmtEV(evDelta) {
  if (evDelta == null) return null;
  if (evDelta === 0) return '±0.0bb';
  return evDelta > 0 ? `+${evDelta.toFixed(1)}bb` : `${evDelta.toFixed(1)}bb`;
}

// ─── Grade badge + advice ────────────────────────────────────────────────────
// The badge sits beside your action (rating and EV); the advice sits under it,
// always open, in the same labelled rows as the Trainer's review. Hands saved
// before reasons or sizing were stored show what they have.

export function GradeBadge({ grade }) {
  if (!grade) return null;
  const r = getRating(grade.evDelta ?? (grade.isCorrect ? 0 : -0.6));
  const ev = fmtEV(grade.evDelta);
  return (
    <span
      data-testid="grade-badge"
      className={`inline-flex items-center gap-1 text-[10px] font-bold px-1.5 py-0.5 rounded border ${r.colorClass}`}
      style={{ background: 'rgba(0,0,0,0.3)', borderColor: 'rgba(255,255,255,0.1)' }}
    >
      {r.icon} {r.label}{ev ? ` · ${ev}` : ''}
    </span>
  );
}

// Was the player facing a bet? Saved with newer grades; older ones go by the action.
export function facedBet(entry) {
  if (typeof entry.grade?.facingBet === 'boolean') return entry.grade.facingBet;
  if (entry.action === 'check' || entry.action === 'bet') return false;
  if (entry.action === 'call' || entry.action === 'raise') return true;
  return entry.street === 'preflop';
}

export function GradeAdvice({ entry }) {
  const grade = entry.grade;
  const r = getRating(grade.evDelta ?? (grade.isCorrect ? 0 : -0.6));
  return (
    <div data-testid="grade-why" className={`basis-full rounded-lg border px-2.5 py-2 ${r.bgClass}`}>
      <DecisionAdvice
        street={entry.street}
        isCorrect={grade.isCorrect}
        correctActions={grade.correctActions}
        facingBet={facedBet(entry)}
        why={grade.why || (!grade.isCorrect && !grade.correctActions?.length ? 'No explanation was saved for this hand.' : null)}
        sizing={grade.sizing}
      />
    </div>
  );
}

