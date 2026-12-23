// The Evaluator tab: two tools under one switch.
//   • Set up a hand (SpotBuilder): build any spot (players, stacks, the action,
//     the cards) and see the right move with the reasons.
//   • Hand strength: the original seven-card hand ranking.
// The last choice is remembered.
import { useState } from 'react';
import SpotBuilder from './spot/SpotBuilder';
import { loadPref, savePref } from '../../platform/storage';

const MODES = [
  { id: 'spot', label: 'Set up a hand' },
  { id: 'strength', label: 'Hand strength' },
];
const PREF = 'poker-trainer-evaluator-mode';

export default function EvaluatorTab({ strength }) {
  const [mode, setMode] = useState(() => (loadPref(PREF, 'spot') === 'strength' ? 'strength' : 'spot'));
  const pick = (id) => { setMode(id); savePref(PREF, id); };
  return (
    <div className="space-y-3">
      <div role="tablist" aria-label="Evaluator tools" className="grid grid-cols-2 gap-1 rounded-xl bg-white/5 border border-white/10 p-1">
        {MODES.map(m => (
          <button key={m.id} type="button" role="tab" aria-selected={mode === m.id}
            data-testid={`evaluator-mode-${m.id}`} onClick={() => pick(m.id)}
            className={`rounded-lg py-2 text-xs font-bold transition-colors ${mode === m.id ? 'bg-[#e03030] text-white' : 'text-gray-400 hover:text-white'}`}>
            {m.label}
          </button>
        ))}
      </div>
      {mode === 'spot' ? <SpotBuilder /> : strength}
    </div>
  );
}
