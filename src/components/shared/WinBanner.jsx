// "You win" banner over the table during the showdown win moment (ui/winMoment.js).
// One line at the top of the felt (top 8, about 28px tall), above the board cards
// (top 44), so the winning cards stay in view. The bet piles that sit there have
// already been collected into the pot by the time it shows.
import useMoney from './useMoney';
import { useEffect } from 'react';
import { playSound } from '../../ui/sound';

export default function WinBanner({ win }) {
  const fmt = useMoney();
  const on = !!win;
  useEffect(() => { if (on) playSound('win'); }, [on]);
  if (!win) return null;
  return (
    <div
      data-testid="win-banner"
      role="status"
      className="win-banner absolute left-1/2 z-30 pointer-events-none"
      style={{ top: 8 }}
    >
      <div className="px-3 py-1 rounded-full font-black text-[13px] leading-5 text-white whitespace-nowrap flex items-center gap-2"
           style={{ background: 'linear-gradient(135deg, #b45309, #f0a500)', boxShadow: '0 0 20px rgba(250,204,21,0.5)' }}>
        <span>You win{win.handName ? ` with ${win.handName}` : ''}!</span>
        {win.amount > 0 && <span className="tabular-nums text-yellow-100">+{fmt(win.amount)}</span>}
      </div>
    </div>
  );
}
