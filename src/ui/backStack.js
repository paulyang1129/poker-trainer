// The browser's Back button for the app's sheets, dialogs and tabs.
//
// Every sheet or dialog that covers the screen takes a history entry when it
// opens (push), so Back closes the top one and the page stays. Closing it with
// its own button gives the entry back (history.back), so entries don't pile up.
// Tabs push plain entries (pushEntry) that listeners read when Back lands on
// them. Back is asynchronous, so a push made while a back is still on its way
// waits for it; otherwise the back would land on the wrong entry.
//
// Each entry's state carries ptBack: an id that only grows, even across reloads.
// When Back lands on an entry, every open sheet with a newer id closes, top
// first. An entry whose sheet has already gone (closed under another sheet, or
// left from before a reload) does nothing, so Back skips over it.
//
// createBackStack takes the window (or a stand-in with history and
// add/removeEventListener) so it can be tested in Node.

export function createBackStack(win) {
  const h = win.history;
  let last = 0;
  const live = [];          // open sheets, oldest first: { id, close }
  const queued = [];        // pushes waiting for a back on its way: () => void
  let pendingBacks = 0;
  const listeners = new Set();

  // Microseconds since 1970: later than any id from before a reload.
  const clock = () => {
    try { return Math.round((performance.timeOrigin + performance.now()) * 1000); } catch { return Date.now() * 1000; }
  };
  const nextId = () => { last = Math.max(last + 1, clock()); return last; };
  const stateOf = (s) => (s && typeof s === 'object' ? s : {});
  const current = () => stateOf(h.state);
  const run = (fn) => { if (pendingBacks > 0) queued.push(fn); else fn(); };
  const flush = () => { while (pendingBacks === 0 && queued.length) queued.shift()(); };
  const goBack = () => { pendingBacks++; try { h.back(); } catch { pendingBacks--; } };

  // A sheet opened: returns release(), to call when it closes by itself.
  function push(close) {
    const entry = { id: nextId(), close, pushed: false };
    live.push(entry);
    run(() => {
      if (!live.includes(entry)) return;   // closed before its turn came
      entry.pushed = true;
      try { h.pushState({ ...current(), ptBack: entry.id }, ''); } catch {}
    });
    return () => release(entry);
  }

  function release(entry) {
    const i = live.indexOf(entry);
    if (i < 0) return;                     // Back closed it already
    const top = i === live.length - 1;
    live.splice(i, 1);
    if (!entry.pushed) return;             // its entry was never made
    // Give the entry back when it's the one we're on; one under another sheet
    // stays and Back skips it later.
    if (top && pendingBacks === 0 && current().ptBack === entry.id) goBack();
  }

  // A plain entry (a tab change): state is merged with the current entry's.
  function pushEntry(state, url) {
    run(() => { try { h.pushState({ ...state }, '', url); } catch {} });
  }
  function replaceEntry(state, url) {
    run(() => { try { h.replaceState({ ...current(), ...state }, '', url); } catch {} });
  }

  function onPop(e) {
    if (pendingBacks > 0) { pendingBacks--; flush(); return; }
    const st = stateOf(e?.state);
    const at = typeof st.ptBack === 'number' ? st.ptBack : 0;
    let closed = false;
    while (live.length && live[live.length - 1].id > at) {
      const top = live.pop();
      closed = true;
      try { top.close(); } catch {}
    }
    if (closed) return;
    // A sheet's entry with no sheet left: nothing to show, go on back.
    if (at && !live.some(x => x.id === at)) { try { h.back(); } catch {} return; }
    for (const fn of [...listeners]) { try { fn(st); } catch {} }
  }

  win.addEventListener('popstate', onPop);

  return {
    push, pushEntry, replaceEntry,
    // fn(state) runs when Back (or Forward) lands on an entry no sheet used.
    listen(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    openCount: () => live.length,
    destroy() { win.removeEventListener('popstate', onPop); },
  };
}

// The one stack the app uses (none outside a browser).
let shared = null;
export function backStack() {
  if (shared) return shared;
  if (typeof window === 'undefined' || !window.history?.pushState) return null;
  shared = createBackStack(window);
  return shared;
}
