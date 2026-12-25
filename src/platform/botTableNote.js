// Rules for the chips a saved Bots table holds, kept apart from the storage
// calls and the screen so the unit tests can check them (pure: no window,
// no storage).
//
// BotPractice keeps two notes in sessionStorage while you sit at a table
// (platform/storage.js loadResume/saveResume):
//   'bots'      – the table: mode ('cash' | 'sng'), reserve, bots, …
//   'bots-over' – a finished table on screen: a cleared cash table
//                 ({ sng: null, playerChips, reserve }) or a Sit & Go result
//                 ({ sng: <finished tournament>, … }).
// The saved bank counts a cash table's stack too (reserve + stack). At a Sit & Go
// the stack is tournament chips, so the whole bank is the reserve.

// A whole, non-negative chip count, or null.
export function cleanChips(v) {
  if (v == null || v === '' || typeof v === 'boolean') return null;
  const n = Math.floor(Number(v));
  return Number.isFinite(n) && n >= 0 ? n : null;
}

const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);

// The reserve to bring back with a cleared cash table after a reload: what the
// note kept, never more than the bank holds beyond the stack on screen. A note
// from before the reserve was kept falls back to that room (the bank was saved
// as reserve + stack).
export function overNoteReserve(note, bank, playerChips) {
  const room = Math.max(0, (cleanChips(bank) ?? 0) - (cleanChips(playerChips) ?? 0));
  const r = cleanChips(note?.reserve);
  return r == null ? room : Math.min(r, room);
}

// The reserve of a cash table saved in this tab, for the shop while the Bots
// screen isn't open to say (platform/tableChips.js), or null when no cash table
// is saved (then the whole bank is yours). bank: the saved bank.
export function savedTableReserve(tableNote, overNote, bank) {
  if (isObj(tableNote) && Array.isArray(tableNote.bots) && tableNote.bots.length) {
    if (tableNote.mode === 'sng') return null; // tournament chips: the bank is all reserve
    return cleanChips(tableNote.reserve) ?? 0; // the table comes back with this reserve
  }
  if (isObj(overNote) && !overNote.sng && cleanChips(overNote.playerChips) != null) {
    return overNoteReserve(overNote, bank, overNote.playerChips);
  }
  return null;
}

// A bank change made away from the table (the shop, free chips, a code) goes to
// a saved cash table's reserve, never into its stack: the note's reserve moves
// by delta (never below 0). Returns the same note when there's nothing to change.
export function noteAfterBankChange(note, delta) {
  if (!isObj(note) || !Number.isFinite(delta) || delta === 0) return note;
  if (note.mode === 'sng' || note.sng) return note; // the bank is all reserve there already
  const r = cleanChips(note.reserve);
  if (r == null) return note;
  return { ...note, reserve: Math.max(0, r + Math.trunc(delta)) };
}

// The saved bank from its stored form ({ player }): a whole, non-negative
// number of chips, else the starting bank.
export function parseBank(p, fallback) {
  const n = cleanChips(isObj(p) ? p.player : null);
  return n == null ? fallback : n;
}
