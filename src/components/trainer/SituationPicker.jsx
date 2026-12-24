// The Trainer's choice of practice situations: Mix or one street, what you face,
// the stacks, the table and your seat, with how well you've done on each street
// and how many spots the choice deals from.
import {
  SITUATION_GROUPS, STACK_FILTERS, PLAYER_FILTERS, KIND_FILTERS, POSITION_FILTERS,
  situationsInGroup, resolveFilters, handsIn,
} from '../../engine/situations.js';

function record(stats, group) {
  let played = 0, correct = 0;
  for (const s of situationsInGroup(group)) {
    played  += stats[s.id]?.played  ?? 0;
    correct += stats[s.id]?.correct ?? 0;
  }
  return { played, correct };
}

// One look for every chosen option, so the rows read as one set of filters.
const CHIP_ON  = 'bg-amber-500/15 border-amber-500/60 text-amber-200';
const CHIP_OFF = 'bg-white/5 border-white/10 text-gray-400 hover:text-white';

const depthOk = (d, stack) => !STACK_FILTERS.find(f => f.id === stack)?.test || STACK_FILTERS.find(f => f.id === stack).test(d.effBB);
const fmt = n => n.toLocaleString('en-US');

// A row of filter chips. cols: Tailwind grid columns class.
function ChipRow({ label, testid, options, value, onChange, cols }) {
  return (
    <div role="group" aria-label={label} className={`grid ${cols} gap-1.5`}>
      {options.map(f => {
        const on = f.id === value;
        return (
          <button
            key={f.id}
            type="button"
            data-testid={`${testid}-${f.id}`}
            aria-pressed={on}
            title={f.hint}
            onClick={() => onChange(f.id)}
            className={`rounded-lg px-1 py-1 border text-[11px] font-semibold transition-colors ${on ? CHIP_ON : CHIP_OFF}`}
          >
            {f.label}
          </button>
        );
      })}
    </div>
  );
}

// players: the table-size filter ('any' | 'hu' | 'multi'), changed with onPlayers;
// kind: what you face ('any' | 'first' | 'bet' | 'raise' | 'allin'), onKind;
// pos: your seat ('any' | 'early' | 'late' | 'blinds'), onPos.
export default function SituationPicker({
  group, onGroup, stack = 'any', onStack, players = 'any', onPlayers,
  kind = 'any', onKind, pos = 'any', onPos, stats = {},
}) {
  // A choice with no spot here falls back the way the deal does (resolveFilters):
  // no multiway river spots deal every table size, and so on.
  const used = resolveFilters(group, { stack, players, kind, pos });
  const spots = used.spots;
  const hands = handsIn(spots, used.stack, used.kind);
  const note = (on, text, id) => on && (
    <p data-testid={id} className="text-[11px] text-amber-300/80 px-1">{text}</p>
  );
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
      {onKind && <ChipRow label="What you face" testid="situation-kind" options={KIND_FILTERS} value={kind} onChange={onKind} cols="grid-cols-5" />}
      {onStack && <ChipRow label="Stack depth" testid="situation-stack" options={STACK_FILTERS} value={stack} onChange={onStack} cols="grid-cols-3" />}
      {onPlayers && <ChipRow label="Players at the table" testid="situation-players" options={PLAYER_FILTERS} value={players} onChange={onPlayers} cols="grid-cols-3" />}
      {onPos && <ChipRow label="Your seat" testid="situation-position" options={POSITION_FILTERS} value={pos} onChange={onPos} cols="grid-cols-4" />}
      {note(used.players !== players, `No ${players === 'multi' ? 'multiway' : 'heads-up'} spots on this street yet, so these deal at every table size.`, 'situation-players-note')}
      {note(used.pos !== pos, 'No spots for that seat with these choices, so these deal from every seat.', 'situation-position-note')}
      {note(used.kind !== kind, 'No spots of that kind with these choices, so these deal every kind.', 'situation-kind-note')}
      {note(used.stack !== stack, `No ${stack === 'short' ? 'short-stack' : 'deep-stack'} spots with these choices, so these deal at their usual depth.`, 'situation-stack-note')}
      {/* The spots this choice deals, folded away so the Deal button sits close
          under the filters; tap to see them. */}
      <details className="group px-1">
        <summary data-testid="situation-list-toggle" className="cursor-pointer select-none list-none text-[11px] font-semibold text-gray-400 hover:text-white">
          <span className="inline-block transition-transform group-open:rotate-90 mr-1">›</span>
          <span data-testid="situation-count">{fmt(hands)} {hands === 1 ? 'situation' : 'situations'} to deal from, in {fmt(spots.length)} {spots.length === 1 ? 'spot type' : 'spot types'}</span>
        </summary>
      <p data-testid="situation-list" className="mt-1 max-h-48 overflow-y-auto text-[11px] leading-snug text-gray-500">
        {spots.map(s => `${s.title}${s.multiway && !s.generated ? ` · ${s.players.length} players` : ''} (${[...new Set(s.depths.filter(d => (used.stack === 'any' ? true : depthOk(d, used.stack))).map(d => d.effBB))].sort((x, y) => x - y).join('/')} BB)`).join(' · ')}
      </p>
      </details>
    </div>
  );
}
