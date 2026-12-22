// How a mid-hand practice situation got here: one row per street with the
// cards that came, the pot at the start of the street and every action so far
// (positions and sizes in big blinds), then what you face now.
// Built by engine/spotHistory.js from the same script that set up the table.
//
// On short screens (index.css) the rows fold away behind the header until it's
// tapped, so the table still fits; `alwaysOpen` (the review) keeps them shown.

import { useState } from 'react';

const SUIT = { s: '♠', h: '♥', d: '♦', c: '♣' };
const RED = { h: true, d: true };

function MiniCard({ card }) {
  return (
    <span data-testid="spot-history-card"
      className={`inline-block rounded-[3px] bg-white px-[3px] text-[10px] leading-[14px] font-bold ${RED[card.suit] ? 'text-red-600' : 'text-gray-900'}`}>
      {card.rank === 'T' ? '10' : card.rank}{SUIT[card.suit]}
    </span>
  );
}

export default function SpotHistory({ log, alwaysOpen = false, className = '' }) {
  const [open, setOpen] = useState(false);
  if (!log?.midHand) return null;
  return (
    <div data-testid="spot-history"
      className={`spot-history ${open || alwaysOpen ? 'open' : ''} ${alwaysOpen ? 'always' : ''} rounded-lg bg-black/25 border border-white/10 px-2 py-1.5 ${className}`}>
      <button type="button" onClick={() => setOpen(o => !o)} disabled={alwaysOpen}
        data-testid="spot-history-toggle" aria-expanded={open || alwaysOpen}
        className="spot-history-head w-full flex items-center justify-between text-[10px] uppercase tracking-widest text-gray-400 font-semibold">
        <span>How the hand got here</span>
        <span className="spot-history-chevron text-gray-500 normal-case tracking-normal">{open ? 'Hide ▴' : 'Show ▾'}</span>
      </button>
      <div className="spot-history-body mt-1 space-y-1">
        {log.streets.map(s => (
          <div key={s.street} data-testid="spot-history-street" data-street={s.street} className="flex gap-2 text-[11px] leading-snug">
            <span className="w-12 shrink-0 pt-px text-[9px] uppercase tracking-wider text-amber-400/90 font-semibold">{s.label}</span>
            <div className="min-w-0 flex-1">
              {s.street !== 'preflop' && (
                <span className="inline-flex items-center gap-[3px] mr-1.5 align-middle">
                  {s.cards.map((c, i) => <MiniCard key={i} card={c} />)}
                  <span className="text-gray-500 ml-1 text-[10px]">pot {s.potBB} BB</span>
                </span>
              )}
              {s.actions.length === 0 && <span className="text-gray-500">No action yet</span>}
              {s.actions.map((a, i) => (
                <span key={i}>
                  {i > 0 && <span className="text-gray-600"> · </span>}
                  <span data-testid="spot-history-action" data-who={a.who}
                    className={a.who === 'hero' ? 'text-white' : 'text-gray-300'}>{a.text}</span>
                </span>
              ))}
            </div>
          </div>
        ))}
        <p data-testid="spot-history-now" className="text-[11px] text-amber-300 font-medium pl-14">{log.now.text}</p>
      </div>
    </div>
  );
}
