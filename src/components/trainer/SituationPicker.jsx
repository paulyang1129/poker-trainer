// The Trainer's choice of practice situations: Mix or one street, what you face,
// the stacks, the table and your seat, with how well you've done on each street
// and how many spots the choice deals from.
import {
  SITUATION_GROUPS, STACK_FILTERS, PLAYER_FILTERS, KIND_FILTERS, POSITION_FILTERS,
  situationsInGroup, resolveFilters, handsIn, depthsShown,
} from '../../engine/situations.js';

function record(stats, group) {
  let played = 0, correct = 0;
  for (const s of situationsInGroup(group)) {
    played  += stats[s.id]?.played  ?? 0;
    correct += stats[s.id]?.correct ?? 0;
  }
  return { played, correct };
}

// Card room look: each choice is a word on the felt; the chosen one is ivory
// with a brass rule under it. The buttons, test ids and order are unchanged.
const WORD_ON  = 'text-[color:var(--room-ivory)] border-[color:var(--room-brass)]';
const WORD_OFF = 'text-[color:var(--room-ivory-dim)] border-transparent hover:text-[color:var(--room-ivory)]';
const WORD = 'font-room-sans min-h-[40px] px-1 border-b-2 text-[15px] leading-tight transition-colors';

const fmt = n => n.toLocaleString('en-US');

// The choices read back as one sentence, from the filters the deal will use.
const STREET_WORDS = { mix: 'A spot from any street', preflop: 'A preflop decision', flop: 'A flop decision', turn: 'A turn decision', river: 'A river decision' };
const KIND_WORDS   = { first: 'first in', bet: 'facing a bet', raise: 'facing a raise', allin: 'facing an all-in' };
const STACK_WORDS  = { short: 'short-stacked', deep: 'deep-stacked' };
const TABLE_WORDS  = { hu: 'heads-up', multi: 'at a multiway table' };
const SEAT_WORDS   = { early: 'from early position', late: 'from late position', blinds: 'from the blinds' };

export function spotSentence({ group, kind, stack, players, pos }) {
  const parts = [STREET_WORDS[group] ?? STREET_WORDS.mix, KIND_WORDS[kind], STACK_WORDS[stack], TABLE_WORDS[players], SEAT_WORDS[pos]].filter(Boolean);
  return parts;
}

// A row of choices with its label. Wraps on narrow screens.
function WordRow({ label, testid, options, value, onChange }) {
  return (
    <div className="flex flex-wrap items-baseline gap-x-4 gap-y-0 py-1.5 border-t border-[color:var(--room-rule)]">
      <span className="font-room-sans w-24 shrink-0 text-[11px] uppercase tracking-[0.12em] text-[color:var(--room-ivory-dim)]">{label}</span>
      <div role="group" aria-label={label} className="flex flex-wrap gap-x-3">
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
              className={`${WORD} ${on ? WORD_ON : WORD_OFF}`}
            >
              {f.label}
            </button>
          );
        })}
      </div>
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
    <p data-testid={id} className="font-room-sans text-[12px] text-[color:var(--room-brass-light)] px-1">{text}</p>
  );
  const sentence = spotSentence(used);
  return (
    <div className="space-y-3 text-left">
      {/* The choices read back as one sentence; the rows under it change it. */}
      <p data-testid="spot-sentence" aria-live="polite" className="font-room-serif text-[24px] lg:text-[28px] leading-snug text-[color:var(--room-ivory)]">
        {sentence.map((w, i) => (
          <span key={w}>
            {i > 0 && ', '}
            <em className="text-[color:var(--room-brass-light)]">{w}</em>
          </span>
        ))}.
      </p>
      <div className="border-b border-[color:var(--room-rule)]">
        <div className="flex flex-wrap items-baseline gap-x-4 py-1.5 border-t border-[color:var(--room-rule)]">
          <span className="font-room-sans w-24 shrink-0 text-[11px] uppercase tracking-[0.12em] text-[color:var(--room-ivory-dim)]">Street</span>
          <div role="group" aria-label="Situation type" className="flex flex-wrap gap-x-3">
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
                  className={`${WORD} ${on ? WORD_ON : WORD_OFF}`}
                >
                  {g.label}
                  <span className="block text-[10px] tabular-nums text-[color:var(--room-ivory-dim)]">
                    {r.played ? `${r.correct}/${r.played} right` : 'new'}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
        {onKind && <WordRow label="You face" testid="situation-kind" options={KIND_FILTERS} value={kind} onChange={onKind} />}
        {onStack && <WordRow label="Stacks" testid="situation-stack" options={STACK_FILTERS} value={stack} onChange={onStack} />}
        {onPlayers && <WordRow label="Table" testid="situation-players" options={PLAYER_FILTERS} value={players} onChange={onPlayers} />}
        {onPos && <WordRow label="Your seat" testid="situation-position" options={POSITION_FILTERS} value={pos} onChange={onPos} />}
      </div>
      {note(used.players !== players, `No ${players === 'multi' ? 'multiway' : 'heads-up'} spots on this street yet, so these deal at every table size.`, 'situation-players-note')}
      {note(used.pos !== pos, 'No spots for that seat with these choices, so these deal from every seat.', 'situation-position-note')}
      {note(used.kind !== kind, 'No spots of that kind with these choices, so these deal every kind.', 'situation-kind-note')}
      {note(used.stack !== stack, `No ${stack === 'short' ? 'short-stack' : 'deep-stack'} spots with these choices, so these deal at their usual depth.`, 'situation-stack-note')}
      {/* The spots this choice deals, folded away so the Deal button sits close
          under the filters; tap to see them. */}
      <details className="group px-1">
        <summary data-testid="situation-list-toggle" className="font-room-sans cursor-pointer select-none list-none text-[12px] text-[color:var(--room-ivory-dim)] hover:text-[color:var(--room-ivory)]">
          <span className="inline-block transition-transform group-open:rotate-90 mr-1">›</span>
          <span data-testid="situation-count">{fmt(hands)} {hands === 1 ? 'situation' : 'situations'} to deal from, in {fmt(spots.length)} {spots.length === 1 ? 'spot type' : 'spot types'}</span>
        </summary>
      <p data-testid="situation-list" className="font-room-sans mt-1 max-h-48 overflow-y-auto text-[11px] leading-snug text-[color:var(--room-ivory-dim)]">
        {spots.map(s => `${s.title}${s.multiway && !s.generated ? ` · ${s.players.length} players` : ''} (${depthsShown(s, used.stack, used.kind).join('/')} BB)`).join(' · ')}
      </p>
      </details>
    </div>
  );
}
