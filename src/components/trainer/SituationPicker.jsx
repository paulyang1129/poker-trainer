// The Trainer's choice of practice situations: Mix or one street, with how well
// you've done in each, and the spots the chosen set deals from.
import { SITUATION_GROUPS, STACK_FILTERS, PLAYER_FILTERS, situationsInGroup } from '../../engine/situations.js';

function record(stats, group) {
  let played = 0, correct = 0;
  for (const s of situationsInGroup(group)) {
    played  += stats[s.id]?.played  ?? 0;
    correct += stats[s.id]?.correct ?? 0;
  }
  return { played, correct };
}

// One look for every chosen option, so the three rows read as one set of filters.
const CHIP_ON  = 'bg-amber-500/15 border-amber-500/60 text-amber-200';
const CHIP_OFF = 'bg-white/5 border-white/10 text-gray-400 hover:text-white';

const depthOk = (d, stack) => !STACK_FILTERS.find(f => f.id === stack)?.test || STACK_FILTERS.find(f => f.id === stack).test(d.effBB);

// players: the table-size filter ('any' | 'hu' | 'multi'), changed with onPlayers.
export default function SituationPicker({ group, onGroup, stack = 'any', onStack, players = 'any', onPlayers, stats = {} }) {
  // A street with no spot of this table size deals every size; one with no spot
  // at this depth (no short-stack river spots) deals its usual depths.
  const sized = situationsInGroup(group, 'any', players).length ? players : 'any';
  const fitting = situationsInGroup(group, stack, sized);
  const spots = fitting.length ? fitting : situationsInGroup(group, 'any', sized);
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
                ${on ? CHIP_ON : CHIP_OFF}`}
            >
              {g.label}
              <span className={`block text-[10px] font-medium tabular-nums ${on ? 'text-amber-400/80' : 'text-gray-500'}`}>
                {r.played ? `${r.correct}/${r.played} right` : 'new'}
              </span>
            </button>
          );
        })}
      </div>
      {onStack && (
        <div role="group" aria-label="Stack depth" className="grid grid-cols-3 gap-1.5">
          {STACK_FILTERS.map(f => {
            const on = f.id === stack;
            return (
              <button
                key={f.id}
                type="button"
                data-testid={`situation-stack-${f.id}`}
                aria-pressed={on}
                onClick={() => onStack(f.id)}
                className={`rounded-lg px-1 py-1 border text-[11px] font-semibold transition-colors
                  ${on ? CHIP_ON : CHIP_OFF}`}
              >
                {f.label}
              </button>
            );
          })}
        </div>
      )}
      {onPlayers && (
        <div role="group" aria-label="Players at the table" className="grid grid-cols-3 gap-1.5">
          {PLAYER_FILTERS.map(f => {
            const on = f.id === players;
            return (
              <button
                key={f.id}
                type="button"
                data-testid={`situation-players-${f.id}`}
                aria-pressed={on}
                onClick={() => onPlayers(f.id)}
                className={`rounded-lg px-1 py-1 border text-[11px] font-semibold transition-colors
                  ${on ? CHIP_ON : CHIP_OFF}`}
              >
                {f.label}
              </button>
            );
          })}
        </div>
      )}
      {sized !== players && (
        <p data-testid="situation-players-note" className="text-[11px] text-amber-300/80 px-1">
          No {players === 'multi' ? 'multiway' : 'heads-up'} spots on this street yet, so these deal at every table size.
        </p>
      )}
      {!fitting.length && (
        <p data-testid="situation-stack-note" className="text-[11px] text-amber-300/80 px-1">
          No {stack === 'short' ? 'short-stack' : 'deep-stack'} spots on this street yet, so these deal at their usual depth.
        </p>
      )}
      {/* The spots this choice deals, folded away so the Deal button sits close
          under the filters; tap to see them. */}
      <details className="group px-1">
        <summary data-testid="situation-list-toggle" className="cursor-pointer select-none list-none text-[11px] font-semibold text-gray-400 hover:text-white">
          <span className="inline-block transition-transform group-open:rotate-90 mr-1">›</span>
          {spots.length} {spots.length === 1 ? 'spot' : 'spots'} to deal from
        </summary>
      <p data-testid="situation-list" className="mt-1 text-[11px] leading-snug text-gray-500">
        {spots.map(s => `${s.title}${s.multiway ? ` · ${s.players.length} players` : ''} (${s.depths.filter(d => fitting.length ? depthOk(d, stack) : true).map(d => d.effBB).sort((x, y) => x - y).join('/')} BB)`).join(' · ')}
      </p>
      </details>
    </div>
  );
}
