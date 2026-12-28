// Quick spots on the Trainer's lobby: a row of cards, one per common kind of
// decision, each with how many spots it deals from, your record on that street
// and a Deal button that sets the filters to it and deals one at once.
import { resolveFilters, handsIn, STACK_FILTERS } from '../../engine/situations.js';
import { record } from './SituationPicker';

export const QUICK_SPOTS = [
  { id: 'pre-first',  group: 'preflop', kind: 'first', stack: 'any',   players: 'any',   pos: 'any',    street: 'Preflop', face: 'First in',  title: 'First in before the flop' },
  { id: 'pre-shove',  group: 'preflop', kind: 'allin', stack: 'short', players: 'any',   pos: 'any',    street: 'Preflop', face: 'Vs all-in', title: 'Facing an all-in, short stacked' },
  { id: 'pre-blinds', group: 'preflop', kind: 'any',   stack: 'any',   players: 'any',   pos: 'blinds', street: 'Preflop', face: 'Any spot',  title: 'Playing from the blinds' },
  { id: 'flop-bet',   group: 'flop',    kind: 'bet',   stack: 'any',   players: 'any',   pos: 'any',    street: 'Flop',    face: 'Vs a bet',  title: 'Facing a bet on the flop' },
  { id: 'flop-multi', group: 'flop',    kind: 'any',   stack: 'any',   players: 'multi', pos: 'any',    street: 'Flop',    face: 'Multiway',  title: 'Three or more players on the flop' },
  { id: 'river-bet',  group: 'river',   kind: 'bet',   stack: 'any',   players: 'any',   pos: 'any',    street: 'River',   face: 'Vs a bet',  title: 'Facing a bet on the river' },
];

const fmt = n => n.toLocaleString('en-US');
const stackLabel = id => (id === 'any' ? 'Any' : STACK_FILTERS.find(f => f.id === id)?.label ?? 'Any');

export default function QuickSpots({ stats = {}, onDeal }) {
  return (
    <section aria-labelledby="quick-spots-title" data-testid="quick-spots">
      <h2 id="quick-spots-title" className="lobby-title mb-3">Quick spots</h2>
      {/* A row that scrolls sideways, like a lobby's carousel. */}
      <div className="quick-spots-row flex gap-4 overflow-x-auto pb-2" style={{ scrollSnapType: 'x mandatory' }}>
        {QUICK_SPOTS.map(q => {
          const used = resolveFilters(q.group, q);
          const hands = handsIn(used.spots, used.stack, used.kind);
          const r = record(stats, q.group);
          return (
            <article key={q.id} data-testid={`quick-spot-${q.id}`} className="lobby-panel shrink-0 flex flex-col"
              style={{ width: 250, scrollSnapAlign: 'start' }}>
              <div className="flex items-end justify-between px-4 py-3" style={{ borderBottom: '1px solid var(--lobby-line)' }}>
                <div>
                  <p className="text-[12px]" style={{ color: 'var(--lobby-muted)' }}>Street</p>
                  <p className="text-[20px] font-bold leading-tight" style={{ color: 'var(--lobby-green)' }}>{q.street}</p>
                </div>
                <p className="text-[13px] font-medium tabular-nums" style={{ color: 'var(--lobby-green)' }}>{fmt(hands)} spots</p>
              </div>
              <div className="px-4 pt-3 pb-4 flex flex-col flex-1">
                <p className="text-[13px]" style={{ color: 'var(--lobby-muted)' }}>{q.face}</p>
                <h3 className="text-[17px] font-bold leading-snug mt-1.5 mb-3 flex-1">{q.title}</h3>
                <div className="text-[14px] py-2 space-y-1.5" style={{ borderTop: '1px solid var(--lobby-line)', borderBottom: '1px solid var(--lobby-line)', color: 'var(--lobby-muted)' }}>
                  <p className="flex justify-between">Stacks <span style={{ color: 'var(--lobby-gold)' }}>{stackLabel(q.stack)}</span></p>
                  <p className="flex justify-between">Street record <span className="tabular-nums" style={{ color: 'var(--lobby-gold)' }}>{r.played ? `${r.correct}/${r.played}` : 'new'}</span></p>
                </div>
                <button type="button" onClick={() => onDeal(q)} aria-label={`Deal: ${q.title}`}
                  className="lobby-btn-outline mt-4 w-full text-[15px]" style={{ minHeight: 42 }}>
                  Deal
                </button>
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
}
