// Casino-style action buttons — shared by both game modes.
import { useEffect, useRef } from 'react';
import useMoney from './useMoney';
import { shortcutAllowed, actionKey, onScreen } from '../../ui/shortcuts';
import { playSound, yourTurnCue } from '../../ui/sound';

const BTN = {
  fold: {
    label: 'Fold', sub: 'give up',
    style: {
      background: 'linear-gradient(170deg, #7f1d1d 0%, #991b1b 45%, #7f1d1d 100%)',
      border: '1px solid rgba(239,68,68,0.35)',
      boxShadow: 'inset 0 1px 1px rgba(255,255,255,0.1), 0 4px 14px rgba(127,29,29,0.5)',
    },
    hoverCls: 'hover:brightness-125',
    textColor: '#fca5a5', subColor: '#f87171',
  },
  check: {
    label: 'Check', sub: 'stay free',
    style: {
      background: 'linear-gradient(170deg, #1f2937 0%, #374151 45%, #1f2937 100%)',
      border: '1px solid rgba(107,114,128,0.35)',
      boxShadow: 'inset 0 1px 1px rgba(255,255,255,0.07), 0 4px 14px rgba(0,0,0,0.4)',
    },
    hoverCls: 'hover:brightness-125',
    textColor: '#e5e7eb', subColor: '#9ca3af',
  },
  call: {
    label: 'Call', sub: '',
    style: {
      background: 'linear-gradient(170deg, #1e3a8a 0%, #2563eb 45%, #1e3a8a 100%)',
      border: '1px solid rgba(96,165,250,0.35)',
      boxShadow: 'inset 0 1px 1px rgba(255,255,255,0.12), 0 4px 14px rgba(30,58,138,0.55)',
    },
    hoverCls: 'hover:brightness-125',
    textColor: '#bfdbfe', subColor: '#93c5fd',
  },
  raise: {
    label: 'Raise', sub: 'bet more',
    style: {
      background: 'linear-gradient(170deg, #78350f 0%, #d97706 45%, #78350f 100%)',
      border: '1px solid rgba(251,191,36,0.4)',
      boxShadow: 'inset 0 1px 1px rgba(255,255,255,0.12), 0 4px 18px rgba(217,119,6,0.45)',
    },
    hoverCls: 'hover:brightness-125',
    // Light cream, not yellow: yellow on the amber gradient read at about 2.4:1.
    textColor: '#fffbeb', subColor: '#fffbeb',
  },
};

// chipsIn: chips the player already has in this street (a blind). With nothing to
// call, putting more in is a raise over that blind (the big blind's option), not
// an opening bet.
// toCall is what Call puts in, already capped at your stack; callAllIn says that
// amount is your whole stack (the bet was as big as your stack or bigger).
export default function ActionButtons({ onAction, disabled, toCall = 0, callAllIn = false, raiseLocked = false, chipsIn = 0 }) {
  const fmt = useMoney();
  const facingBet = toCall > 0;
  const actions = facingBet ? ['fold', 'call', 'raise'] : ['fold', 'check', 'raise'];
  const boxRef = useRef(null);
  const live = useRef({});
  live.current = { onAction, disabled, raiseLocked, facingBet };

  // Keys: F fold, C (or K) check or call, R (or B) raise or bet. They act only
  // while these buttons are on screen and enabled, with no raise menu or panel open.
  useEffect(() => {
    const onKey = (e) => {
      const want = actionKey(e.key);
      if (!want || !shortcutAllowed(e)) return;
      const { onAction: act, disabled: off, raiseLocked: locked, facingBet: facing } = live.current;
      if (off || !onScreen(boxRef.current)) return;
      if ([...document.querySelectorAll('[data-raise-menu]')].some(onScreen)) return; // the raise menu is open
      if (want === 'raise' && locked) return;
      e.preventDefault();
      const id = want === 'call' ? (facing ? 'call' : 'check') : want;
      if (id === 'fold' || id === 'check') playSound(id);
      act(id);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // Your turn: a short sound (and a buzz on phones) when the buttons come alive
  // on the table you're looking at.
  const ready = !disabled;
  useEffect(() => {
    if (ready && onScreen(boxRef.current) && !document.hidden) yourTurnCue();
  }, [ready]);

  return (
    <div ref={boxRef} data-testid="main-action-buttons" className="space-y-2">
      <p className="action-label text-center text-[10px] text-gray-400 uppercase tracking-widest">Your action</p>
      <div className={`grid gap-2 ${actions.length === 3 ? 'grid-cols-3' : 'grid-cols-2'}`}>
        {actions.map(id => {
          const btn = BTN[id];
          const opening = id === 'raise' && !facingBet && chipsIn <= 0;
          const label = opening ? 'Bet' : btn.label;
          // With no bet to call, folding throws away a hand you could keep for
          // free, so the Fold button says there's no bet (short, to fit sideways
          // phones on one line; no "check" in it,
          // so it can't be taken for the Check button).
          const sub = id === 'call' ? fmt(toCall) : opening ? 'open bet'
            : id === 'fold' && !facingBet ? 'no bet' : btn.sub;
          // A call that takes your whole stack says so in a small tag along the
          // button's bottom edge: it fits a phone-width button with a long amount
          // and doesn't make the button any taller.
          const allInNote = id === 'call' && callAllIn;
          const isDisabled = disabled || (id === 'raise' && raiseLocked);
          return (
            <button
              key={id}
              data-testid={`action-${id}`}
              aria-keyshortcuts={id === 'fold' ? 'F' : id === 'raise' ? 'R' : 'C'}
              onClick={() => {
                if (isDisabled) return;
                if (id === 'fold' || id === 'check') playSound(id);
                onAction(id);
              }}
              disabled={isDisabled}
              className={`action-btn relative rounded-2xl py-5 px-2 flex flex-col items-center gap-1.5
                transition-all duration-150 active:scale-95 active:brightness-90
                disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer
                ${btn.hoverCls}`}
              style={btn.style}
            >
              <span style={{ color: btn.textColor }} className="font-black text-base tracking-wide">
                {label}
              </span>
              {sub && (
                <span style={{ color: btn.subColor, fontSize: 10 }} className="uppercase tracking-widest font-semibold">
                  {sub}
                </span>
              )}
              {allInNote && (
                <span data-testid="call-all-in" style={{ color: btn.textColor, fontSize: 9, lineHeight: '12px' }} className="absolute left-0 right-0 bottom-1 text-center uppercase tracking-widest font-bold pointer-events-none">
                  all in
                </span>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}
