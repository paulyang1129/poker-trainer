// How a mid-hand practice situation got here: one row per street with the
// cards that came, the pot at the start of the street and every action so far
// (positions and sizes in big blinds), then what you face now.
// Built by engine/spotHistory.js from the same script that set up the table.
//
// Short screens (index.css) start with a short version: the last street's action
// on one line and your decision, so your cards stay in view. The pill beside the
// stack badge (SpotHistoryToggle), or a tap on the short version, shows every
// street. Tall screens, and a computer's column beside the table, always show every
// street. `alwaysOpen` (the review) shows it whole. `decided`: you've acted, so
// the last line ("Your decision: … to call") says what you faced then ("At your
// decision: …"), not what's on the table now.

import { useRef } from 'react';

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

// The decision line once you've acted: what you faced at it, in the past.
export const nowAfterDecision = text => String(text ?? '').replace(/^Your decision:/, 'At your decision:');

// The pill that switches between the short version and every street on phones (hidden elsewhere).
export function SpotHistoryToggle({ log, open, onToggle }) {
  if (!log?.midHand) return null;
  return (
    <button type="button" onClick={onToggle} data-testid="spot-history-toggle" aria-expanded={open}
      className="spot-history-pill items-center gap-1 rounded-full border border-white/15 bg-white/5 px-2 py-[1px] text-[10px] font-semibold text-gray-300">
      How it got here {open ? '▴' : '▾'}
    </button>
  );
}

export default function SpotHistory({ log, open = false, onToggle, alwaysOpen = false, decided = false, className = '' }) {
  // Hooks before any early return: React needs the same hooks on every render,
  // and the log can come and go (a spot with no set-up action has none).
  const rootRef = useRef(null);
  if (!log?.midHand) return null;
  // A tap on the short version shows every street. The short version is the one
  // with its heading hidden (index.css decides by screen size).
  const openShort = () => {
    if (open || alwaysOpen || !onToggle) return;
    const head = rootRef.current?.querySelector('.spot-history-head');
    if (head && head.offsetParent === null) onToggle();
  };
  const last = log.streets.length - 1;
  return (
    <div data-testid="spot-history" ref={rootRef} onClick={openShort}
      className={`spot-history ${open || alwaysOpen ? 'open' : ''} ${alwaysOpen ? 'always' : ''} rounded-lg bg-black/25 border border-white/10 px-2 py-1.5 ${className}`}>
      <button type="button" onClick={onToggle} disabled={alwaysOpen || !onToggle} data-testid="spot-history-head"
        className="spot-history-head w-full flex items-center justify-between text-[10px] uppercase tracking-widest text-gray-400 font-semibold">
        <span>How the hand got here</span>
        <span className="spot-history-chevron text-gray-500 normal-case tracking-normal">Hide ▴</span>
      </button>
      <div className="spot-history-body mt-1 space-y-1">
        {log.streets.map((s, si) => (
          <div key={s.street} data-testid="spot-history-street" data-street={s.street}
            className={`spot-history-street ${si === last ? 'is-last' : ''} flex gap-2 text-[11px] leading-snug`}>
            <span className="w-12 shrink-0 pt-px text-[9px] uppercase tracking-wider text-amber-400/90 font-semibold">{s.label}</span>
            <div className="spot-history-line min-w-0 flex-1">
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
        <p data-testid="spot-history-now" className="text-[11px] text-amber-300 font-medium pl-14">{decided ? nowAfterDecision(log.now.text) : log.now.text}</p>
      </div>
    </div>
  );
}
