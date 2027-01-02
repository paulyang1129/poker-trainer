// Keeps the phone's screen on while a hand is being played, in the iPhone and
// Android app only (the website is unchanged). Uses the browser's Screen Wake
// Lock API, no plugin: the lock drops by itself when the app goes to the
// background, so it's asked for again when the app comes back. Where the web
// view has no wake lock (iOS before 18.4), nothing happens.

// on: a hand is on at any table. Plain so it can be tested with a fake navigator.
export function keepAwake(on, { nav = typeof navigator !== 'undefined' ? navigator : null, doc = typeof document !== 'undefined' ? document : null } = {}) {
  if (!on || !nav?.wakeLock?.request) return () => {};
  let lock = null, stopped = false;
  const ask = async () => {
    if (stopped || lock || (doc && doc.visibilityState === 'hidden')) return;
    try {
      lock = await nav.wakeLock.request('screen');
      if (stopped) { lock.release?.().catch?.(() => {}); lock = null; return; }
      lock.addEventListener?.('release', () => { lock = null; });
    } catch { lock = null; }
  };
  const onVisible = () => { if (doc?.visibilityState === 'visible') ask(); };
  doc?.addEventListener?.('visibilitychange', onVisible);
  ask();
  return () => {
    stopped = true;
    doc?.removeEventListener?.('visibilitychange', onVisible);
    try { lock?.release?.(); } catch { /* gone */ }
    lock = null;
  };
}
