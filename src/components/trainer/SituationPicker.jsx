// The Trainer's choice of practice situations: Mix or one street, with how well
// you've done in each, and the spots the chosen set deals from.
import { SITUATION_GROUPS, situationsInGroup } from '../../engine/situations.js';

function record(stats, group) {
  let played = 0, correct = 0;
  for (const s of situationsInGroup(group)) {
    played  += stats[s.id]?.played  ?? 0;
    correct += stats[s.id]?.correct ?? 0;
  }
  return { played, correct };
}

export default function SituationPicker({ group, onGroup, stats = {} }) {
  const spots = situationsInGroup(group);
  return (
    <div className="space-y-2">
      <div role="group" aria-label="Situation type" className="grid grid-cols-5 gap-1.5">
        {SITUATION_GROUPS.map(g => {
          const on = g.id === group;
          const r = record(stats, g.id);
          return (
            <button
              key={g.id}
              type="button"
              data-testid={`situation-group-${g.id}`}
              aria-pressed={on}
              onClick={() => onGroup(g.id)}
              className={`rounded-lg px-1 py-1.5 border text-xs font-semibold transition-colors
                ${on ? 'bg-amber-500/15 border-amber-500/60 text-amber-300' : 'bg-white/5 border-white/10 text-gray-300 hover:text-white'}`}
            >
              {g.label}
              <span className={`block text-[10px] font-medium tabular-nums ${on ? 'text-amber-400/80' : 'text-gray-500'}`}>
                {r.played ? `${r.correct}/${r.played} right` : 'new'}
              </span>
            </button>
          );
        })}
      </div>
      <p data-testid="situation-list" className="text-[11px] leading-snug text-gray-500 px-1">
        {spots.map(s => s.title).join(' · ')}
      </p>
    </div>
  );
}
