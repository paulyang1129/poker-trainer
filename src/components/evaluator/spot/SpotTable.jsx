// The felt for the hand builder: your two cards (first, so they stay above the
// card picker on a phone), the board, the pot and every seat (stack left, bet on
// this street, folded / all in / to act). Card
// slots are buttons: tap an empty one to pick it, a filled one to change it.
import Card from '../../shared/Card';
import { BOARD_COUNT, postflopOrder } from '../../../engine/spotBuilder.js';

const STREET_WORD = { preflop: 'Before the flop', flop: 'Flop', turn: 'Turn', river: 'River' };
const BOARD_LABEL = ['Flop card 1', 'Flop card 2', 'Flop card 3', 'Turn', 'River'];

export function PickSlot({ card, active, onClick, label, size = 'md', testId, dim = false }) {
  const dims = size === 'sm' ? { width: 36, height: 52 } : { width: 48, height: 70 };
  return (
    <button type="button" onClick={onClick} data-testid={testId}
      aria-label={card ? `${label}: change card` : `${label}: ${active ? 'picking now' : 'empty, tap to pick'}`}
      aria-pressed={active}
      className={`relative rounded-lg flex-shrink-0 transition-all ${active ? 'ring-2 ring-yellow-400 ring-offset-2 ring-offset-[#145230]' : ''}`}
      style={{ ...dims, opacity: dim && !card ? 0.45 : 1 }}>
      {card ? <Card card={card} size={size} /> : (
        <span className={`absolute inset-0 rounded-lg border-2 border-dashed flex items-center justify-center ${active ? 'border-yellow-400 bg-yellow-400/10' : 'border-white/25 bg-black/20'}`}>
          <span className={`${active ? 'text-yellow-300' : 'text-white/30'} text-xl font-thin`}>+</span>
        </span>
      )}
    </button>
  );
}

export default function SpotTable({ setup, spot, slot, onSlot, money }) {
  const shown = BOARD_COUNT[spot.street];
  // Seats in the order they act after the flop (small blind round to the button).
  const order = postflopOrder(setup.players);
  const byPos = Object.fromEntries(spot.players.map(p => [p.pos, p]));
  const isActive = (kind, i) => slot && slot.kind === kind && slot.i === i;

  return (
    <section data-testid="spot-table" className="relative rounded-[28px] overflow-hidden"
      style={{
        background: 'linear-gradient(160deg, #1d6b40 0%, #145230 50%, #0e3d25 100%)',
        border: '6px solid #5a3018',
        boxShadow: '0 0 0 2px #3a1d0a, 0 16px 40px rgba(0,0,0,0.7)',
      }}>
      <div className="p-3 space-y-3">
        <div className="flex items-center justify-between text-[11px]">
          <span data-testid="spot-street" className="uppercase tracking-[0.2em] font-semibold" style={{ color: 'rgba(240,165,0,0.85)' }}>
            {spot.done ? 'Hand over' : STREET_WORD[spot.street]}
          </span>
          <span data-testid="spot-pot" className="rounded-full bg-black/35 px-2.5 py-0.5 font-bold text-white tabular-nums">
            Pot {money.text(spot.done === 'folded' ? (spot.wonPot ?? spot.pot) : spot.pot)}
          </span>
        </div>

        <div className="flex items-center justify-center gap-3">
          <span className="text-[10px] uppercase tracking-[0.2em] font-semibold" style={{ color: 'rgba(240,165,0,0.85)' }}>Your hand</span>
          <div className="flex gap-1.5">
            {[0, 1].map(i => (
              <PickSlot key={i} card={setup.heroCards[i]} label={`Your card ${i + 1}`} testId={`spot-hero-${i}`}
                active={isActive('hero', i)} onClick={() => onSlot({ kind: 'hero', i })} />
            ))}
          </div>
        </div>
        <div className="flex justify-center gap-1.5" aria-label="The board">
          {[0, 1, 2, 3, 4].map(i => (
            <PickSlot key={i} card={setup.board[i]} label={BOARD_LABEL[i]} testId={`spot-board-${i}`}
              active={isActive('board', i)} dim={i >= shown}
              onClick={() => onSlot({ kind: 'board', i })} />
          ))}
        </div>

        <div className="grid grid-cols-3 gap-1.5" data-testid="spot-seats">
          {order.map(pos => {
            const p = byPos[pos];
            if (!p) return null;
            const hero = pos === setup.hero;
            const toAct = spot.toAct === pos;
            return (
              <div key={pos} data-testid={`spot-seatbox-${pos}`}
                className={`rounded-lg px-2 py-1.5 text-[11px] leading-tight border ${toAct ? 'border-yellow-400 bg-yellow-400/10' : hero ? 'border-amber-500/50 bg-black/30' : 'border-white/10 bg-black/25'} ${p.folded ? 'opacity-40' : ''}`}>
                <div className="flex items-center justify-between gap-1">
                  <span className={`font-extrabold ${hero ? 'text-amber-300' : 'text-white'}`}>{pos}{hero ? ' · You' : ''}</span>
                  {p.streetBet > 0 && !p.folded && (
                    <span className="rounded-full bg-amber-500/90 text-black px-1.5 font-bold tabular-nums">{money.fmt(p.streetBet)}</span>
                  )}
                </div>
                <div className="text-gray-300 tabular-nums">
                  {p.folded ? 'Folded' : p.allIn ? 'All in' : money.text(p.stack)}
                  {toAct && <span className="text-yellow-300 font-semibold"> · to act</span>}
                </div>
              </div>
            );
          })}
        </div>

      </div>
    </section>
  );
}
