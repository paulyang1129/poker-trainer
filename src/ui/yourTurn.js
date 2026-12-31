// Your turn at a table with a turn clock, for the sheets opened over it.
// The Friends table publishes it (setYourTurn) while it's your turn; every
// sheet or dialog shows a strip "Your turn · 12s · Back to the table"
// (shared/YourTurnStrip.jsx) so the clock never runs out unseen under it.
// No window or document here: plain state and the rule for the 5-second warning.

let current = null;   // null | { secs, inBank, tab }
const subs = new Set();

export function setYourTurn(next) {
  const norm = next ? { secs: Math.max(0, Math.round(next.secs || 0)), inBank: !!next.inBank, tab: next.tab || 'friends' } : null;
  const same = current === norm || (!!current && !!norm && current.secs === norm.secs && current.inBank === norm.inBank && current.tab === norm.tab);
  if (same) return;
  current = norm;
  for (const fn of [...subs]) { try { fn(current); } catch { /* a closed strip */ } }
}
export const getYourTurn = () => current;
export function subscribeYourTurn(fn) { subs.add(fn); return () => subs.delete(fn); }

// The seconds left at which the "your turn" sound plays again.
export const WARN_SECS = 5;
// True when the clock just reached the warning: the seconds left went from
// above WARN_SECS to WARN_SECS or below (and not yet to 0, which is out of time).
export function crossedWarning(prevSecs, secs, at = WARN_SECS) {
  return Number.isFinite(prevSecs) && Number.isFinite(secs) && prevSecs > at && secs <= at && secs > 0;
}

// The strip's words.
export function yourTurnText(t) {
  if (!t) return '';
  return `Your turn · ${t.inBank ? 'time bank ' : ''}${t.secs}s`;
}

// The app opens a tab when a strip's button asks for it (the table may be on another tab).
export const OPEN_TAB_EVENT = 'poker-open-tab';
