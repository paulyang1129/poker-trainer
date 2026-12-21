// "You win" banner over the table during the showdown win moment (ui/winMoment.js).
import { fmt } from '../../engine/constants';

export default function WinBanner({ win }) {
  if (!win) return null;
  return (
    <div
      data-testid="win-banner"
      role="status"
      className="win-banner absolute left-1/2 z-30 pointer-events-none text-center"
      style={{ top: 64 }}
    >
      <div className="px-4 py-1.5 rounded-full font-black text-sm text-white whitespace-nowrap"
           style={{ background: 'linear-gradient(135deg, #b45309, #f0a500)', boxShadow: '0 0 24px rgba(250,204,21,0.55)' }}>
        You win{win.handName ? ` with ${win.handName}` : ''}!
      </div>
      {win.amount > 0 && (
        <div className="mt-1 text-xs font-bold text-yellow-300 tabular-nums">+{fmt(win.amount)}</div>
      )}
    </div>
  );
}
