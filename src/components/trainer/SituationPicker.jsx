// The Trainer's choice of practice situations, drawn as the lobby's side menu:
// the streets with your record beside each, then what you face, the stacks,
// the table and your seat, and how many spots the choice deals from.
import {
  SITUATION_GROUPS, STACK_FILTERS, PLAYER_FILTERS, KIND_FILTERS, POSITION_FILTERS, TEXTURE_FILTERS,
  situationsInGroup, resolveFilters, handsIn, depthsShown,
} from '../../engine/situations.js';
import { useState } from 'react';
import { DRILL_NAME_MAX } from '../../engine/customDrills.js';

// Your record on one street (or Mix): spots played and right.
export function record(stats, group) {
  let played = 0, correct = 0;
  for (const s of situationsInGroup(group)) {
    played  += stats[s.id]?.played  ?? 0;
    correct += stats[s.id]?.correct ?? 0;
  }
  return { played, correct };
}

const fmt = n => n.toLocaleString('en-US');

// The choices read back in a line, from the filters the deal will use.
const STREET_WORDS = { mix: 'Any street', preflop: 'Preflop', flop: 'Flop', turn: 'Turn', river: 'River' };
const KIND_WORDS   = { first: 'first in', bet: 'facing a bet', raise: 'facing a raise', allin: 'facing an all-in' };
const STACK_WORDS  = { short: 'short stacks', deep: 'deep stacks' };
const TABLE_WORDS  = { hu: 'heads-up', multi: 'multiway' };
const SEAT_WORDS   = { early: 'early seats', late: 'late seats', blinds: 'from the blinds' };
const TEXTURE_WORDS = { dry: 'dry flops', wet: 'wet flops', paired: 'paired flops', monotone: 'one-suit flops' };

export function spotLine({ group, kind, stack, players, pos, texture }) {
  const parts = [STREET_WORDS[group] ?? STREET_WORDS.mix, KIND_WORDS[kind] ?? 'any spot', STACK_WORDS[stack], TABLE_WORDS[players], SEAT_WORDS[pos], TEXTURE_WORDS[texture]];
  return parts.filter(Boolean).join(', ');
}

// A small heading over one group of choices.
function Head({ children, right }) {
  return (
    <p className="flex justify-between px-3 pb-1 text-[11px] font-medium tracking-[0.08em] uppercase" style={{ color: 'var(--lobby-muted)' }}>
      <span>{children}</span>{right && <span>{right}</span>}
    </p>
  );
}

// One group of choices as small pills: the chosen one is red.
function PillRow({ label, testid, options, value, onChange }) {
  return (
    <div className="pt-3" style={{ borderTop: '1px solid var(--lobby-line)' }}>
      <Head>{label}</Head>
      <div role="group" aria-label={label} className="flex flex-wrap gap-1.5 px-2">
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
              className="rounded-full px-3 text-[13px] font-medium transition-colors"
              style={{
                minHeight: 32,
                background: on ? 'var(--lobby-red-deep)' : 'var(--lobby-panel)',
                border: `1px solid ${on ? 'var(--lobby-red)' : 'var(--lobby-line)'}`,
                color: on ? '#fff' : '#c9c9cf',
              }}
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
  kind = 'any', onKind, pos = 'any', onPos, texture = 'any', onTexture, onSaveDrill, stats = {},
}) {
  // A choice with no spot here falls back the way the deal does (resolveFilters):
  // no multiway river spots deal every table size, and so on.
  const used = resolveFilters(group, { stack, players, kind, pos, texture });
  const spots = used.spots;
  const hands = handsIn(spots, used.stack, used.kind, used.texture);
  // Save these filters as a drill (Quick spots shows it first).
  const [naming, setNaming] = useState(false);
  const [drillName, setDrillName] = useState('');
  const [saved, setSaved] = useState('');
  const save = () => {
    const name = drillName.trim();
    if (!name) return;
    onSaveDrill?.(name, { group, stack, players, kind, pos, texture });
    setSaved(name); setDrillName(''); setNaming(false);
  };
  const note = (on, text, id) => on && (
    <p data-testid={id} className="text-[12px] px-3" style={{ color: 'var(--lobby-gold)' }}>{text}</p>
  );
  return (
    <div className="space-y-3 text-left">
      <div>
        <Head right="Your record">Street</Head>
        <div role="group" aria-label="Situation type" className="space-y-0.5">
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
                className="w-full flex items-center justify-between rounded-lg px-3 text-[15px] transition-colors hover:bg-white/5"
                style={{ minHeight: 40, background: on ? 'var(--lobby-panel-hi)' : undefined, color: on ? '#fff' : '#d6d6db', fontWeight: on ? 500 : 400 }}
              >
                {g.label}
                <span className="text-[12px] tabular-nums" style={{ color: on && r.played ? 'var(--lobby-green)' : 'var(--lobby-muted)' }}>
                  {r.played ? `${r.correct}/${r.played} right` : 'new'}
                </span>
              </button>
            );
          })}
        </div>
      </div>
      {onKind && <PillRow label="You face" testid="situation-kind" options={KIND_FILTERS} value={kind} onChange={onKind} />}
      {onStack && <PillRow label="Stacks" testid="situation-stack" options={STACK_FILTERS} value={stack} onChange={onStack} />}
      {onPlayers && <PillRow label="Table" testid="situation-players" options={PLAYER_FILTERS} value={players} onChange={onPlayers} />}
      {onPos && <PillRow label="Your seat" testid="situation-position" options={POSITION_FILTERS} value={pos} onChange={onPos} />}
      {onTexture && group !== 'preflop' && <PillRow label="Flop" testid="situation-texture" options={TEXTURE_FILTERS} value={texture} onChange={onTexture} />}
      {note(used.players !== players, `No ${players === 'multi' ? 'multiway' : 'heads-up'} spots on this street yet, so these deal at every table size.`, 'situation-players-note')}
      {note(used.pos !== pos, 'No spots for that seat with these choices, so these deal from every seat.', 'situation-position-note')}
      {note(used.kind !== kind, 'No spots of that kind with these choices, so these deal every kind.', 'situation-kind-note')}
      {note(used.stack !== stack, `No ${stack === 'short' ? 'short-stack' : 'deep-stack'} spots with these choices, so these deal at their usual depth.`, 'situation-stack-note')}
      {note(group !== 'preflop' && used.texture !== texture, 'No spots on that kind of flop with these choices, so these deal every flop.', 'situation-texture-note')}
      {onSaveDrill && (
        <div className="px-3 pt-3 space-y-2" style={{ borderTop: '1px solid var(--lobby-line)' }}>
          {naming ? (
            <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); save(); }}>
              <label className="sr-only" htmlFor="drill-name">Name for this drill</label>
              <input id="drill-name" data-testid="drill-name" value={drillName} maxLength={DRILL_NAME_MAX} autoFocus
                onChange={e => setDrillName(e.target.value)} placeholder="Name it, like My river calls"
                className="flex-1 min-w-0 rounded-lg px-3 text-sm text-white" style={{ minHeight: 36, background: '#111113', border: '1px solid var(--lobby-line)' }} />
              <button type="submit" data-testid="drill-save" disabled={!drillName.trim()} className="lobby-btn text-xs px-3" style={{ minHeight: 36, opacity: drillName.trim() ? 1 : 0.5 }}>Save</button>
            </form>
          ) : (
            <button type="button" data-testid="drill-save-open" onClick={() => { setNaming(true); setSaved(''); }}
              className="lobby-btn-outline w-full text-[13px]" style={{ minHeight: 36 }}>
              Save these filters as a drill
            </button>
          )}
          {saved && !naming && <p data-testid="drill-saved" className="text-[12px]" style={{ color: 'var(--lobby-green)' }}>Saved “{saved}”. It’s first in Quick spots.</p>}
        </div>
      )}
      {/* The spots this choice deals, folded away; tap to see them. */}
      <details className="group px-3 pt-2" style={{ borderTop: '1px solid var(--lobby-line)' }}>
        <summary data-testid="situation-list-toggle" className="cursor-pointer select-none list-none text-[12px] hover:text-white" style={{ color: 'var(--lobby-muted)' }}>
          <span className="inline-block transition-transform group-open:rotate-90 mr-1">›</span>
          <span data-testid="situation-count">{fmt(hands)} {hands === 1 ? 'situation' : 'situations'} to deal from, in {fmt(spots.length)} {spots.length === 1 ? 'spot type' : 'spot types'}</span>
        </summary>
        <p data-testid="situation-list" className="mt-1 max-h-48 overflow-y-auto text-[11px] leading-snug" style={{ color: 'var(--lobby-muted)' }}>
          {spots.map(s => `${s.title}${s.multiway && !s.generated ? ` · ${s.players.length} players` : ''} (${depthsShown(s, used.stack, used.kind).join('/')} BB)`).join(' · ')}
        </p>
      </details>
    </div>
  );
}
