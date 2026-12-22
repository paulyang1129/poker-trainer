// The advice for one graded decision in a hand review, laid out as short labelled
// rows so it reads at a glance:
//
//   Best play      Raise to $3,000 (3 big blinds)        ✓ You did this
//   Why            Limping with pocket Aces invites cheap flops …
//   Your size      Your $2,000 was on the small side …    (only when you bet or raised)
//   Sizing         From the button a smaller open …       (when a bet or raise is a right play)
//   More ▾         the long explanation, folded away     (Trainer only)
//
// Used by the Trainer's review and by Bot Practice's hand history so both read the same.
// `sizing` is evaluateDecision's sizing advice ({ to, label, why, verb, allIn, yours }).
import { useState } from 'react';
import { fmt } from '../../engine/constants';

const WORD = { fold: 'Fold', check: 'Check', call: 'Call', raise: 'Raise', bet: 'Bet' };
const TONE = { good: 'text-emerald-400', small: 'text-yellow-400', big: 'text-yellow-400' };

export function sizingText(sizing) {
  if (!sizing) return null;
  if (sizing.allIn) return 'All in';
  return sizing.verb === 'Bet'
    ? `Bet ${fmt(sizing.to)} (${sizing.label})`
    : `Raise to ${fmt(sizing.to)} (${sizing.label})`;
}

// "Raise to $3,000 (3 big blinds) or Call" — each right action in words, with the
// suggested size on the bet or raise.
export function bestPlayText({ correctActions = [], sizing, facingBet, street }) {
  const words = correctActions.map(a => {
    if (a === 'raise') return sizingText(sizing) ?? (facingBet || street === 'preflop' ? 'Raise' : 'Bet');
    if (a === 'call')  return facingBet === false ? 'Check' : 'Call';
    return WORD[a] ?? a;
  });
  return words.filter((w, i) => words.indexOf(w) === i).join(' or ');
}

function Row({ label, children, testId }) {
  return (
    <>
      <dt className="text-[10px] uppercase tracking-wider text-gray-500 pt-[3px] leading-tight">{label}</dt>
      <dd data-testid={testId} className="text-xs leading-relaxed min-w-0">{children}</dd>
    </>
  );
}

export default function DecisionAdvice({ street, isCorrect, correctActions, facingBet, why, detail, sizing, className = '' }) {
  const [more, setMore] = useState(false);
  const best = bestPlayText({ correctActions, sizing, facingBet, street });
  const yours = sizing?.yours;
  return (
    <dl data-testid="decision-advice" className={`grid grid-cols-[4.75rem_1fr] gap-x-3 gap-y-1.5 ${className}`}>
      {best && (
        <Row label="Best play" testId="advice-best">
          <span className="font-semibold text-white">{best}</span>
          {isCorrect && <span className="ml-2 text-[11px] font-medium text-emerald-400 whitespace-nowrap">✓ You did this</span>}
        </Row>
      )}
      {why && <Row label="Why" testId="advice-why"><span className="text-gray-300">{why}</span></Row>}
      {yours && (
        <Row label="Your size" testId="sizing-yours">
          <span className={`font-medium ${TONE[yours.verdict] ?? 'text-gray-300'}`}>{yours.text}</span>
        </Row>
      )}
      {sizing && (
        <Row label="Sizing" testId="sizing-tip">
          <span className="text-gray-400">
            {/* The size itself is on the Best play row; repeat it only when that row is missing */}
            {!best && <span className="text-gray-200">{sizingText(sizing)}. </span>}
            {sizing.why}
          </span>
        </Row>
      )}
      {detail && detail !== why && (
        <Row label="More">
          <button
            type="button"
            data-testid="advice-more"
            onClick={() => setMore(m => !m)}
            aria-expanded={more}
            className="text-xs text-gray-400 hover:text-white underline-offset-2 hover:underline"
          >
            {more ? 'Hide details ▴' : 'Show details ▾'}
          </button>
          {more && <p className="mt-1 text-gray-400 leading-relaxed">{detail}</p>}
        </Row>
      )}
    </dl>
  );
}
