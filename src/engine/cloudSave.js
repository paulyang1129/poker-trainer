// Cloud save rules: what a save holds and what happens when you sign in on a
// device. Pure JS (no window, localStorage or network): platform/cloudSync.js
// does the reading, writing and talking to Supabase.
//
// A save is a snapshot of the saved keys the app keeps on a device, as the
// strings stored there: { v: 1, items: { [key]: string } }. Keeping the raw
// strings means the cloud copy is exactly what each screen already knows how to
// read (and normalize), so nothing here has to understand every format.

export const SNAPSHOT_VERSION = 1;

// The keys a save carries. Per-device things stay out: the open tab, the
// Friends player id (a seat at a table belongs to one browser) and test data.
export const SYNCED_KEYS = [
  'poker-trainer-botpractice-chips',   // chip bank
  'poker-trainer-chip-shop',           // when each free package was claimed
  'poker-trainer-items',               // item shop: what you bought and what you wear
  'poker-trainer-player-stats',        // lifetime profile stats
  'poker-trainer-v1-stats',            // Trainer session stats
  'poker-trainer-situations',          // Trainer spot results
  'poker-trainer-spot-grades',         // leak finder: graded decisions per spot
  'poker-trainer-practice-days',       // Trainer daily goal and streak
  '__POKER_HAND_HISTORY__',            // Bots hand history
  'poker-trainer-sng-results',         // Sit & Go record
  'playerName',
  'playerAvatar',
  'poker-trainer-botLevel',
  'poker-trainer-botCount',
  'poker-trainer-buyInBB',
  'poker-trainer-situation-group',
  'poker-trainer-situation-stack',
  'poker-trainer-situation-kind',      // Trainer filters: what you face, table size, seat
  'poker-trainer-situation-players',
  'poker-trainer-situation-position',
  'poker-trainer-evaluator-mode',      // Review: the tool last open
  'poker-trainer-achievements',        // Profile: badges earned (engine/achievements.js)
  'poker-trainer-sngSpeed',
  'poker-trainer-reviewed-hands',      // Review: hands you typed in and reviewed
  'poker-trainer-settings',            // Settings sheet: four-color suits, amounts in BB, speed, coach, sound
  'poker-trainer-progress',            // Trainer progress: spots and right answers per week (engine/progress.js)
  'poker-trainer-review-queue',        // Trainer review queue: mistakes due again (engine/reviewQueue.js)
  'poker-trainer-situation-texture',   // Trainer filter: flop texture (engine/situations.js TEXTURE_FILTERS)
  'poker-trainer-custom-drills',       // Trainer: filters saved as named drills (engine/customDrills.js)
  'poker-trainer-challenges',          // Trainer: this week's challenges and the ones done (engine/challenges.js)
  'poker-trainer-results',             // Profile: results over time, Bots and Friends hands (engine/results.js)
];

// The free chip bank a brand-new player starts with (storage.loadBotChips).
export const STARTING_BANK = 1_000_000;

// Saves past this size are refused by the database too (cloud_saves check).
export const MAX_SAVE_BYTES = 1_500_000;

const parse = (s) => { try { return JSON.parse(s); } catch { return null; } };

export function makeSnapshot(items) {
  const clean = {};
  for (const key of SYNCED_KEYS) {
    const v = items?.[key];
    if (typeof v === 'string') clean[key] = v;
  }
  return { v: SNAPSHOT_VERSION, items: clean };
}

// A snapshot from the cloud may be old, damaged or from a newer app: keep only
// known keys holding strings.
export function normalizeSnapshot(raw) {
  if (!raw || typeof raw !== 'object' || typeof raw.items !== 'object' || raw.items === null) return makeSnapshot({});
  return makeSnapshot(raw.items);
}

// Keys in a cloud save that this version of the app doesn't know: a newer
// version saved them (the phone app a version behind the site, or a tab left
// open over an update). This version never reads them, but it carries them
// along in every save it sends, so it can't delete the newer version's data.
const UNKNOWN_KEY_RE = /^[A-Za-z0-9_.:-]{1,100}$/;
export function unknownItems(raw) {
  const items = raw && typeof raw === 'object' && raw.items && typeof raw.items === 'object' ? raw.items : {};
  const out = {};
  for (const [k, v] of Object.entries(items)) {
    if (typeof v === 'string' && UNKNOWN_KEY_RE.test(k) && !SYNCED_KEYS.includes(k)) out[k] = v;
  }
  return out;
}

// The save to send: this version's snapshot with the unknown keys put back
// (this version's own keys always win).
export function withUnknownItems(snapshot, unknown) {
  const extra = unknownItems({ items: unknown });
  if (!Object.keys(extra).length) return snapshot;
  return { ...snapshot, items: { ...extra, ...snapshot.items } };
}

// The few numbers the "which save do you keep?" question shows.
export function summarize(snapshot) {
  const items = normalizeSnapshot(snapshot).items;
  const chips = parse(items['poker-trainer-botpractice-chips'])?.player;
  const ps = parse(items['poker-trainer-player-stats']);
  let hands = 0;
  if (ps && typeof ps.modes === 'object' && ps.modes) {
    for (const m of Object.values(ps.modes)) hands += Number.isFinite(m?.hands) ? m.hands : 0;
  }
  const history = parse(items['__POKER_HAND_HISTORY__']);
  return {
    chips: Number.isFinite(chips) ? chips : STARTING_BANK,
    hands,
    historyHands: Array.isArray(history) ? history.length : 0,
    name: items.playerName || '',
  };
}

// Keys that hold a list or a record of progress: anything in them is worth
// keeping (reviewed hands, items bought, graded spots, situation results,
// practice days, Sit & Go results).
const PROGRESS_LISTS = [
  'poker-trainer-reviewed-hands',
  'poker-trainer-spot-grades',
  'poker-trainer-situations',
  'poker-trainer-practice-days',
  'poker-trainer-sng-results',
];
const hasEntries = (v) => (Array.isArray(v) ? v.length > 0 : !!v && typeof v === 'object' && Object.keys(v).length > 0);

// No progress worth keeping: no hands played anywhere, no history, the bank
// untouched, no package claimed, no item bought, nothing reviewed or graded.
// Name, avatar and table picks alone don't count.
export function isEmptySnapshot(snapshot) {
  const items = normalizeSnapshot(snapshot).items;
  const s = summarize(snapshot);
  if (s.hands > 0 || s.historyHands > 0) return false;
  if (s.chips !== STARTING_BANK) return false;
  const trainer = parse(items['poker-trainer-v1-stats']);
  if (Number.isFinite(trainer?.totalHands) && trainer.totalHands > 0) return false;
  const claims = parse(items['poker-trainer-chip-shop'])?.claims;
  if (claims && typeof claims === 'object' && Object.keys(claims).length > 0) return false;
  const owned = parse(items['poker-trainer-items'])?.owned;
  if (Array.isArray(owned) && owned.length > 0) return false;
  for (const key of PROGRESS_LISTS) if (hasEntries(parse(items[key]))) return false;
  return true;
}

export function sameSnapshot(a, b) {
  const x = normalizeSnapshot(a).items;
  const y = normalizeSnapshot(b).items;
  const keys = new Set([...Object.keys(x), ...Object.keys(y)]);
  for (const k of keys) if (x[k] !== y[k]) return false;
  return true;
}

// What to do the first time a device links to an account.
//   cloud: the saved snapshot, or null when the account has no save yet.
// 'upload'   the cloud has nothing worth keeping: this device's progress becomes the save
// 'download' this device has nothing worth keeping: the save replaces it
// 'same'     both already hold the same thing
// 'ask'      both have progress: the player picks one (chips can't be added
//            together without making chips out of nothing)
export function decideOnLink(local, cloud) {
  if (!cloud) return 'upload';
  if (sameSnapshot(local, cloud)) return 'same';
  if (isEmptySnapshot(cloud)) return 'upload';
  if (isEmptySnapshot(local)) return 'download';
  return 'ask';
}

export function snapshotBytes(snapshot) {
  return JSON.stringify(snapshot).length;
}

// A save that is too big drops the oldest history hands first (the rest of the
// save is small), so it still fits.
export function fitSnapshot(snapshot, maxBytes = MAX_SAVE_BYTES) {
  let snap = normalizeSnapshot(snapshot);
  if (snapshotBytes(snap) <= maxBytes) return snap;
  const history = parse(snap.items['__POKER_HAND_HISTORY__']);
  if (!Array.isArray(history)) return snap;
  let keep = history.slice();
  while (keep.length && snapshotBytes(snap) > maxBytes) {
    keep = keep.slice(Math.ceil(keep.length / 4));
    snap = { ...snap, items: { ...snap.items, '__POKER_HAND_HISTORY__': JSON.stringify(keep) } };
  }
  return snap;
}
