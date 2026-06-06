// Displays the evaluated hand name, description, and strength meter for the Hand Evaluator.
import StrengthMeter from './StrengthMeter';
import { HAND_INFO } from '../../lib/poker/handEvaluator';

const SCORE_EMOJI = ['', '', '👀', '🎯', '📈', '💧', '🏠', '🃏', '⚡', '👑'];

export default function HandResult({ result, cardCount }) {
  if (!result) {
    return (
      <div className="flex flex-col items-center justify-center py-6 gap-2 opacity-50">
        <span className="text-4xl">🂠</span>
        <p className="text-sm text-gray-400">Select cards to evaluate your hand</p>
      </div>
    );
  }

  const info = HAND_INFO.find(h => h.score === result.score) || HAND_INFO[0];
  const remaining = Math.max(0, 5 - cardCount);

  return (
    <div className="space-y-3">
      {/* Hand name */}
      <div className="text-center space-y-1">
        <div className="flex items-center justify-center gap-2">
          <span className="text-2xl">{SCORE_EMOJI[result.score]}</span>
          <h2 className="text-2xl font-extrabold tracking-wide text-white">{result.name}</h2>
        </div>
        <p className="text-sm font-medium" style={{ color: '#f0a500' }}>{result.desc}</p>
        {result.partial && remaining > 0 && (
          <p className="text-[11px] text-yellow-500/70 mt-1">
            +{remaining} card{remaining !== 1 ? 's' : ''} for full evaluation
          </p>
        )}
      </div>

      <StrengthMeter pct={info.pct} tier={info.tier} />
    </div>
  );
}
