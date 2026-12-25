import React, { useState, useMemo } from 'react';
import { RANKS, handLabel, getRange, getSpotLabel, playerCellIndex } from '../../engine/ranges';

// ── Cell color + label helpers ────────────────────────────────────────────────

const ACTION_BG = {
  raise: 'bg-emerald-700/80 hover:bg-emerald-600/90',
  call:  'bg-blue-700/70  hover:bg-blue-600/80',
  mixed: 'bg-yellow-600/70 hover:bg-yellow-500/80',
  fold:  'bg-gray-800/50  hover:bg-gray-700/60',
};

const ACTION_TEXT = {
  raise: 'text-emerald-100',
  call:  'text-blue-100',
  mixed: 'text-yellow-100',
  fold:  'text-gray-500',
};

// The words for the chart's three actions in a spot. Preflop every bet is a
// raise (an open raises the big blind; the big blind's option raises the limp),
// so it's "Raise" there, and "Bet" only into an unopened pot after the flop.
// The chart's 'fold' is a check when nothing is to call (the big blind's option,
// a postflop check), but the button's opening range folds: it can't check.
// Its 'call' with nothing to call is a check too.
export function rangeWords(street, position, facingBet) {
  const preflop = street === 'preflop';
  const btnOpen = preflop && position === 'BTN' && !facingBet;
  return {
    raise: facingBet || preflop ? 'Raise' : 'Bet',
    call:  facingBet ? 'Call' : 'Check',
    fold:  facingBet || btnOpen ? 'Fold' : 'Check',
  };
}

function actionLabel(cell, words) {
  if (!cell) return '?';
  const { action } = cell;
  if (action === 'raise') return words.raise;
  if (action === 'call')  return words.call;
  if (action === 'fold')  return words.fold;
  return 'Mixed';
}

function splitDesc(cell, words) {
  if (!cell || cell.action !== 'mixed') return null;
  const parts = [];
  if (cell.raise) parts.push(`${words.raise} ${cell.raise}%`);
  if (cell.call)  parts.push(`${words.call} ${cell.call}%`);
  if (cell.fold)  parts.push(`${words.fold} ${cell.fold}%`);
  return parts.join(' / ');
}

// ── Single cell ───────────────────────────────────────────────────────────────

function RangeCell({ i, j, cell, isCurrent, words }) {
  const [showTip, setShowTip] = useState(false);
  if (!cell) return <div className="bg-gray-900/30 rounded-[2px]" />;

  const label = handLabel(i, j);
  const bg    = ACTION_BG[cell.action] ?? ACTION_BG.fold;
  const tc    = ACTION_TEXT[cell.action] ?? ACTION_TEXT.fold;
  const sd    = splitDesc(cell, words);

  return (
    <div
      className="relative group"
      onMouseEnter={() => setShowTip(true)}
      onMouseLeave={() => setShowTip(false)}
    >
      <div
        className={`
          rounded-[2px] flex items-center justify-center cursor-default select-none
          transition-colors duration-100
          ${bg} ${tc}
          ${isCurrent ? 'ring-2 ring-white ring-offset-1 ring-offset-black z-10 relative scale-110' : ''}
        `}
        style={{ aspectRatio: '1', fontSize: 'clamp(6px, 1.1vw, 9px)', lineHeight: 1 }}
      >
        {label}
      </div>

      {/* Tooltip — appears above cell */}
      {showTip && (
        <div className="absolute bottom-full left-1/2 -translate-x-1/2 mb-1.5 z-50 pointer-events-none
          whitespace-nowrap bg-gray-900 border border-gray-600/80 rounded-lg px-2 py-1.5 shadow-xl
          text-[11px] text-white leading-tight"
        >
          <span className="font-bold text-emerald-300">{label}</span>
          <span className="text-gray-300 ml-1">— {sd ?? actionLabel(cell, words)}</span>
        </div>
      )}
    </div>
  );
}

// ── Main grid ─────────────────────────────────────────────────────────────────

export default function RangeGrid({ street, position, facingBet, board, holeCards }) {
  const [open, setOpen] = useState(false);

  const range      = useMemo(() => getRange(street, position, facingBet, board), [street, position, facingBet, board]);
  const playerCell = useMemo(() => playerCellIndex(holeCards), [holeCards]);
  const { title, sub } = getSpotLabel(street, position, facingBet);

  // Legend
  const words  = rangeWords(street, position, facingBet);
  const legend = facingBet
    ? [['raise', words.raise], ['call', words.call], ['mixed', 'Mixed'], ['fold', words.fold]]
    : [['raise', words.raise], ['mixed', 'Mixed'], ['fold', words.fold]];

  return (
    <div className="rounded-xl border border-white/10 bg-gray-900/40 overflow-hidden">
      {/* Toggle header */}
      <button
        onClick={() => setOpen(o => !o)}
        className="w-full flex items-center justify-between px-3 py-2.5 hover:bg-white/5 transition-colors"
      >
        <div className="text-left">
          <p className="text-[11px] font-bold text-emerald-300 uppercase tracking-widest">GTO Range</p>
          <p className="text-[10px] text-gray-500 mt-0.5">{title}</p>
        </div>
        <div className="flex items-center gap-2">
          <span className="text-[10px] text-gray-600">{sub}</span>
          <span className={`text-gray-400 text-xs transition-transform duration-200 ${open ? 'rotate-180' : ''}`}>▾</span>
        </div>
      </button>

      {open && (
        <div className="px-2 pb-3 pt-1 space-y-2" style={{ animation: 'raise-popup 0.18s ease-out' }}>
          {/* Legend */}
          <div className="flex gap-2 flex-wrap px-1">
            {legend.map(([act, lbl]) => (
              <div key={act} className="flex items-center gap-1">
                <div className={`w-3 h-3 rounded-[2px] ${ACTION_BG[act].split(' ')[0]}`} />
                <span className="text-[10px] text-gray-400">{lbl}</span>
              </div>
            ))}
            <div className="flex items-center gap-1">
              <div className="w-3 h-3 rounded-[2px] ring-2 ring-white bg-gray-700" />
              <span className="text-[10px] text-gray-400">Your hand</span>
            </div>
          </div>

          {/* Grid */}
          <div className="overflow-x-auto">
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: '14px repeat(13, 1fr)',
                gap: '1px',
                minWidth: 260,
              }}
            >
              {/* Top-left corner */}
              <div />
              {/* Column headers */}
              {RANKS.map(r => (
                <div key={r} className="text-center text-gray-600 font-semibold"
                  style={{ fontSize: 9, lineHeight: '14px' }}>
                  {r}
                </div>
              ))}

              {/* Rows */}
              {RANKS.map((rowRank, i) => (
                <React.Fragment key={i}>
                  {/* Row label */}
                  <div className="flex items-center justify-center text-gray-600 font-semibold"
                    style={{ fontSize: 9 }}>
                    {rowRank}
                  </div>
                  {/* Cells */}
                  {RANKS.map((_, j) => {
                    const isCurrent = playerCell ? playerCell[0]===i && playerCell[1]===j : false;
                    return (
                      <RangeCell
                        key={`${i}-${j}`}
                        i={i} j={j}
                        cell={range[i]?.[j]}
                        isCurrent={isCurrent}
                        words={words}
                      />
                    );
                  })}
                </React.Fragment>
              ))}
            </div>
          </div>

          {/* Player hand callout */}
          {playerCell && (
            <p className="text-[10px] text-gray-500 text-center px-1">
              Your hand: <span className="text-white font-bold">{handLabel(...playerCell)}</span>
              {' '}— highlighted above
            </p>
          )}
        </div>
      )}
    </div>
  );
}
