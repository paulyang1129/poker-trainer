// One Bots table per browser. The bank is shared by every tab of the browser
// (localStorage), but each tab used to keep its own table and write the bank as
// "reserve + stack" from its own memory, so two tabs wrote over each other's
// changes (a purchase undone, free chips lost, a duplicated tab replaying a
// hand). Now a tab must hold the Bots seat to sit at a table:
//
// - With the Web Locks API the seat is a lock. The browser releases it when the
//   tab closes, reloads or crashes, and another tab may take it over
//   ("Play here instead"), which tells the old holder (lost).
// - Without it, a record in localStorage stands in: the holder refreshes it
//   every few seconds and removes it when the page goes; a record nobody has
//   refreshed for STALE_MS is free. (Chrome runs a hidden tab's timers only
//   once a minute, so a shorter limit would free a background tab's seat.)
//
// Either way the holder keeps its table's share of the bank (the stack the
// table counts in it) in that record, so another tab's item shop doesn't spend
// chips that sit at the table (platform/tableChips.js).

export const SEAT_KEY = 'poker-trainer-bots-seat';        // localStorage; never synced
// Bumped when a cloud save replaces this device's bank (cloudSync.applyCloud):
// a table seated from the old bank closes without writing to the new one.
export const BANK_EPOCH_KEY = 'poker-trainer-bank-epoch'; // localStorage; never synced
const LOCK = 'poker-trainer-bots-seat';
export const STALE_MS = 90_000;
const BEAT_MS = 5_000;

// This page load's id (never kept in sessionStorage: a duplicated tab copies it).
export const TAB_ID = Math.random().toString(36).slice(2) + Date.now().toString(36);

const locksApi = () => (typeof navigator !== 'undefined' && navigator.locks && typeof navigator.locks.request === 'function' ? navigator.locks : null);

// ── The record (pure rules, tested in tests/unit) ────────────────────────────
// { tab, ts, share, mode? }: who holds the seat, when it last said so, its
// table's share, and mode 'sng' when that table is a Sit & Go (taking the seat
// over ends the tournament there; no mode is a cash table).
export function parseSeat(raw) {
  try {
    const r = typeof raw === 'string' ? JSON.parse(raw) : raw;
    if (!r || typeof r !== 'object' || typeof r.tab !== 'string') return null;
    const share = Math.floor(Number(r.share));
    const rec = { tab: r.tab, ts: Number(r.ts) || 0, share: Number.isFinite(share) && share > 0 ? share : 0 };
    if (r.mode === 'sng') rec.mode = 'sng';
    return rec;
  } catch { return null; }
}

// Does the record say another tab holds the seat now? With locks the lock says
// who holds it; the record is trusted (it's removed when the seat is let go,
// and a crashed tab's record is cleared at the next start, clearStaleSeat).
// Without locks only a fresh record counts.
export function heldElsewhere(rec, myTab, now, { trustRecord = false } = {}) {
  if (!rec || rec.tab === myTab) return false;
  return trustRecord || now - rec.ts <= STALE_MS;
}

// The chips another tab's open table counts in the bank (0 when none).
export function otherTableShare(rec, myTab, now, opts) {
  return heldElsewhere(rec, myTab, now, opts) ? rec.share : 0;
}

// ── Storage ──────────────────────────────────────────────────────────────────
function readRecord() {
  try { return parseSeat(localStorage.getItem(SEAT_KEY)); } catch { return null; }
}
function writeRecord(share) {
  const rec = { tab: TAB_ID, ts: Date.now(), share: Math.max(0, Math.floor(share) || 0) };
  if (mode === 'sng') rec.mode = 'sng';
  try { localStorage.setItem(SEAT_KEY, JSON.stringify(rec)); } catch {}
}
function removeOwnRecord() {
  try { if (readRecord()?.tab === TAB_ID) localStorage.removeItem(SEAT_KEY); } catch {}
}

export function seatShareElsewhere() {
  return otherTableShare(readRecord(), TAB_ID, Date.now(), { trustRecord: !!locksApi() });
}

// What another tab's open table is: 'sng' (a Sit & Go), 'cash', or null when
// no other tab holds the seat. (The "open in another tab" screen warns that
// playing here ends a Sit & Go there.)
export function seatModeElsewhere() {
  const rec = readRecord();
  if (!heldElsewhere(rec, TAB_ID, Date.now(), { trustRecord: !!locksApi() })) return null;
  return rec.mode === 'sng' ? 'sng' : 'cash';
}

let held = false;
let share = 0;
let mode = 'cash';
let releaseLock = null;   // resolves the held lock (locks)
let beat = null;          // the record's heartbeat (no locks)
let onLost = null;
let pageHooked = false;

export function holdsSeat() { return held; }

// The chips this tab's table counts in the bank, for other tabs. m: 'cash' or
// 'sng' (left out: the table's mode stays as it was).
export function writeSeatShare(n, m) {
  share = Math.max(0, Math.floor(Number(n)) || 0);
  if (m === 'sng' || m === 'cash') mode = m;
  if (held) writeRecord(share);
}

function hookPage() {
  if (pageHooked || typeof window === 'undefined' || !window.addEventListener) return;
  pageHooked = true;
  window.addEventListener('pagehide', () => { if (held) removeOwnRecord(); });
  // Back from the back-forward cache: say so again.
  window.addEventListener('pageshow', (e) => { if (e.persisted && held) writeRecord(share); });
  // No locks: another tab wrote its own record over ours (it took the seat).
  // (Read from the event: the other tab may let the seat go again at once.)
  window.addEventListener('storage', (e) => {
    if (locksApi() || !held || e.key !== SEAT_KEY) return;
    const rec = parseSeat(e.newValue);
    if (!rec || rec.tab !== TAB_ID) lose();
  });
}

function seated(lost) {
  held = true;
  onLost = lost || null;
  writeRecord(share);
  hookPage();
}

function lose() {
  if (!held) return;
  held = false;
  releaseLock = null;
  clearInterval(beat); beat = null;
  // A share written here after the other tab took the seat (before this tab
  // heard) left this tab's record in place of that tab's; with locks the record
  // is trusted, so other tabs' shops would keep counting it. (Only a record
  // that is this tab's is removed.)
  removeOwnRecord();
  const cb = onLost;
  onLost = null;
  try { cb?.(); } catch {}
}

// Resolves true once this tab holds the seat, false when another tab keeps it.
// steal: take it from that tab (it is told through its lost). waitMs: how long
// to wait for a seat being let go (a reload, or Stand Up just before Play again).
export function claimSeat({ steal = false, waitMs = 1000, lost } = {}) {
  if (held) { onLost = lost || onLost; return Promise.resolve(true); }
  const locks = locksApi();
  if (!locks) return Promise.resolve(claimWithRecord(steal, lost));
  return new Promise((resolve) => {
    let granted = false, done = false;
    const finish = (v) => { if (!done) { done = true; resolve(v); } };
    const ctl = !steal && typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = ctl ? setTimeout(() => { if (!granted) { ctl.abort(); finish(false); } }, Math.max(1, waitMs)) : null;
    const opts = steal ? { steal: true } : (ctl ? { signal: ctl.signal } : { ifAvailable: true });
    locks.request(LOCK, opts, (lock) => {
      if (!lock) { finish(false); return undefined; }
      granted = true;
      clearTimeout(timer);
      return new Promise((r) => { releaseLock = r; seated(lost); finish(true); });
    }).then(() => { if (!granted) finish(false); }, () => {
      clearTimeout(timer);
      if (granted && held) lose(); // another tab took the seat (AbortError)
      finish(false);
    });
  });
}

function claimWithRecord(steal, lost) {
  if (!steal && heldElsewhere(readRecord(), TAB_ID, Date.now())) return false;
  seated(lost);
  clearInterval(beat);
  beat = setInterval(() => {
    // Gone or another tab's: it took the seat (and may have let it go again).
    const rec = readRecord();
    if (!rec || rec.tab !== TAB_ID) { lose(); return; }
    writeRecord(share);
  }, BEAT_MS);
  return true;
}

// Let the seat go (Stand Up, the setup screen). Nothing is written to the bank.
export function releaseSeat() {
  share = 0;
  mode = 'cash';
  if (!held) return;
  held = false;
  onLost = null;
  clearInterval(beat); beat = null;
  removeOwnRecord();
  const r = releaseLock; releaseLock = null;
  r?.();
}

// At start-up and when the tab comes back to the front: a record left by a tab
// that crashed (nobody holds the lock).
export async function clearStaleSeat() {
  const locks = locksApi();
  try {
    if (!locks?.query) {
      const rec = readRecord();
      if (rec && rec.tab !== TAB_ID && Date.now() - rec.ts > STALE_MS) localStorage.removeItem(SEAT_KEY);
      return;
    }
    const asked = Date.now();
    const q = await locks.query();
    const rec = readRecord();
    // (A record written since the question is a tab that has just sat down.)
    if (rec && !held && rec.ts < asked && !(q.held || []).some(l => l.name === LOCK)) localStorage.removeItem(SEAT_KEY);
  } catch {}
}

// cloudSync: a cloud save replaced the bank on this device.
export function bumpBankEpoch() {
  try { localStorage.setItem(BANK_EPOCH_KEY, String(Date.now())); } catch {}
}
