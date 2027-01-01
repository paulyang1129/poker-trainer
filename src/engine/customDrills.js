// Custom drills (second gap review #5): the Trainer's filters saved under a
// name ("My 3-bet pots"), shown first in Quick spots and dealt in one tap.
// Pure: the list is read and written by the Trainer through platform/storage.js
// (pref 'poker-trainer-custom-drills', cloud-synced).
import { knownGroup, knownStack, knownPlayers, knownKind, knownPosition, knownTexture } from './situations.js';

export const MAX_DRILLS = 8;
export const DRILL_NAME_MAX = 30;
export const CUSTOM_DRILLS_KEY = 'poker-trainer-custom-drills';

export function cleanDrillName(raw) {
  return String(raw ?? '').replace(/[\u0000-\u001f\u007f<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, DRILL_NAME_MAX);
}

export function drillFilters(f = {}) {
  return {
    group: knownGroup(f.group), stack: knownStack(f.stack), players: knownPlayers(f.players),
    kind: knownKind(f.kind), pos: knownPosition(f.pos), texture: knownTexture(f.texture),
  };
}

// Saved data → a clean list (damaged entries dropped, ids unique, at most MAX_DRILLS).
export function normalizeDrills(raw) {
  let list = raw;
  if (typeof raw === 'string') { try { list = JSON.parse(raw); } catch { list = []; } }
  if (!Array.isArray(list)) return [];
  const seen = new Set();
  const out = [];
  for (const d of list) {
    if (!d || typeof d !== 'object') continue;
    const name = cleanDrillName(d.name);
    const id = typeof d.id === 'string' && /^d[a-z0-9]{1,20}$/.test(d.id) ? d.id : null;
    if (!name || !id || seen.has(id)) continue;
    seen.add(id);
    out.push({ id, name, ...drillFilters(d), at: Number.isFinite(d.at) ? d.at : 0 });
    if (out.length >= MAX_DRILLS) break;
  }
  return out;
}

// The list with a new drill first. Same filters as one already saved: that one
// is renamed and moved first instead of a second copy. Full: the oldest goes.
export function addDrill(list, name, filters, now = Date.now(), rng = Math.random) {
  const clean = cleanDrillName(name);
  if (!clean) return { list: normalizeDrills(list), error: 'Give the drill a name.' };
  const f = drillFilters(filters);
  const key = (x) => [x.group, x.stack, x.players, x.kind, x.pos, x.texture].join('|');
  const rest = normalizeDrills(list).filter(d => key(d) !== key(f));
  const id = `d${Math.floor(now).toString(36)}${Math.floor(rng() * 1296).toString(36)}`.slice(0, 21);
  const drill = { id, name: clean, ...f, at: now };
  return { list: [drill, ...rest].slice(0, MAX_DRILLS), drill };
}

export function removeDrill(list, id) {
  return normalizeDrills(list).filter(d => d.id !== id);
}
