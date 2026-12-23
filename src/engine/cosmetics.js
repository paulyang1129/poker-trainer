// The item shop: things you buy with play chips from the bank and show off.
// Four kinds, one of each worn at a time:
//   frame — a ring around your avatar (profile and every table)
//   title — a line under your name (profile, and on your card at a Friends table)
//   table — something that sits on the felt beside your seat (a drink, a card guard)
//   cards — a card design: the back and face of your own two cards at every table
//           (others see your backs at a Friends table, your faces at showdown)
// Chips only: nothing here costs real money. Buying is for good (no refunds),
// and a bought item is yours to put on and take off as often as you like.
// Pure data and helpers: no React or browser APIs. How each item looks is
// drawn in components/shared/Cosmetics.jsx.

export const ITEM_KINDS = [
  { id: 'frame', name: 'Frames', one: 'Frame' },
  { id: 'title', name: 'Titles', one: 'Title' },
  { id: 'table', name: 'Table items', one: 'Table item' },
  { id: 'cards', name: 'Cards', one: 'Card design' },
];

const K = 1_000;
const M = 1_000_000;

export const SHOP_ITEMS = [
  // Frames
  { id: 'frame-silver',   kind: 'frame', name: 'Silver rim',       price: 150 * K },
  { id: 'frame-gold',     kind: 'frame', name: 'Gold rim',         price: 500 * K },
  { id: 'frame-ruby',     kind: 'frame', name: 'Ruby',             price: 1 * M },
  { id: 'frame-emerald',  kind: 'frame', name: 'Emerald',          price: 2.5 * M },
  { id: 'frame-sapphire', kind: 'frame', name: 'Sapphire',         price: 5 * M },
  { id: 'frame-neon',     kind: 'frame', name: 'Neon',             price: 10 * M },
  { id: 'frame-diamond',  kind: 'frame', name: 'Diamond',          price: 25 * M },
  // Titles (the name is the title itself)
  { id: 'title-grinder',     kind: 'title', name: 'Grinder',           price: 100 * K },
  { id: 'title-rock',        kind: 'title', name: 'Rock Solid',        price: 200 * K },
  { id: 'title-river-rat',   kind: 'title', name: 'River Rat',         price: 400 * K },
  { id: 'title-bluff',       kind: 'title', name: 'Bluff Artist',      price: 800 * K },
  { id: 'title-value-town',  kind: 'title', name: 'Mayor of Value Town', price: 1.5 * M },
  { id: 'title-captain',     kind: 'title', name: 'Table Captain',     price: 3 * M },
  { id: 'title-shark',       kind: 'title', name: 'Shark',             price: 8 * M },
  { id: 'title-high-roller', kind: 'title', name: 'High Roller',       price: 20 * M },
  { id: 'title-legend',      kind: 'title', name: 'Felt Legend',       price: 50 * M },
  // Table items
  { id: 'table-coffee',    kind: 'table', name: 'Coffee',           price: 150 * K },
  { id: 'table-lemonade',  kind: 'table', name: 'Lemonade',         price: 300 * K },
  { id: 'table-coin',      kind: 'table', name: 'Lucky coin',       price: 500 * K },
  { id: 'table-dice',      kind: 'table', name: 'Pair of dice',     price: 750 * K },
  { id: 'table-clover',    kind: 'table', name: 'Four-leaf clover', price: 1.2 * M },
  { id: 'table-cocktail',  kind: 'table', name: 'Cocktail',         price: 2 * M },
  { id: 'table-gold-chip', kind: 'table', name: 'Gold card guard',  price: 4 * M },
  { id: 'table-trophy',    kind: 'table', name: 'Trophy',           price: 12 * M },
  { id: 'table-crown',     kind: 'table', name: 'Crown',            price: 40 * M },
  // Card designs
  { id: 'cards-crimson',    kind: 'cards', name: 'Crimson',          price: 250 * K },
  { id: 'cards-emerald',    kind: 'cards', name: 'Emerald',          price: 600 * K },
  { id: 'cards-four-color', kind: 'cards', name: 'Four-color deck',  price: 1 * M },
  { id: 'cards-midnight',   kind: 'cards', name: 'Midnight',         price: 1.5 * M },
  { id: 'cards-royal',      kind: 'cards', name: 'Royal purple',     price: 3 * M },
  { id: 'cards-ocean',      kind: 'cards', name: 'Ocean',            price: 6 * M },
  { id: 'cards-gold',       kind: 'cards', name: 'Gold leaf',        price: 15 * M },
  { id: 'cards-neon',       kind: 'cards', name: 'Neon night',       price: 30 * M },
];

const BY_ID = new Map(SHOP_ITEMS.map(i => [i.id, i]));
export const itemById = (id) => BY_ID.get(id) || null;
export const itemsOfKind = (kind) => SHOP_ITEMS.filter(i => i.kind === kind);

const KIND_IDS = ITEM_KINDS.map(k => k.id);
const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);

export const emptyCollection = () => ({ owned: [], equipped: {} });

// Saved data can be old or damaged: keep only known items, each once, and only
// wear what is owned and of the right kind.
export function normalizeCollection(raw) {
  if (!isObj(raw)) return emptyCollection();
  const owned = [...new Set((Array.isArray(raw.owned) ? raw.owned : []).filter(id => BY_ID.has(id)))];
  const equipped = {};
  if (isObj(raw.equipped)) {
    for (const kind of KIND_IDS) {
      const id = raw.equipped[kind];
      if (owned.includes(id) && BY_ID.get(id).kind === kind) equipped[kind] = id;
    }
  }
  return { owned, equipped };
}

export const owns = (collection, id) => normalizeCollection(collection).owned.includes(id);

// Buy an item with chips from the bank. spendable: the chips you can spend now,
// which is less than the bank while chips sit at a Bots table (they belong to
// the table until you leave it). A bought item goes on straight away.
// Returns { bank, collection } or { error: 'unknown' | 'owned' | 'short' }.
export function buyItem(bank, spendable, collection, id) {
  const item = BY_ID.get(id);
  if (!item) return { error: 'unknown' };
  const c = normalizeCollection(collection);
  if (c.owned.includes(id)) return { error: 'owned' };
  const free = Math.max(0, Math.min(bank, Number.isFinite(spendable) ? spendable : bank));
  if (free < item.price) return { error: 'short' };
  return {
    bank: bank - item.price,
    collection: { owned: [...c.owned, id], equipped: { ...c.equipped, [item.kind]: id } },
  };
}

// Put on an owned item (id) or take off what's worn of that kind (id null).
// Returns the same collection when nothing changes.
export function equipItem(collection, kind, id) {
  const c = normalizeCollection(collection);
  if (!KIND_IDS.includes(kind)) return c;
  if (id == null) {
    if (!c.equipped[kind]) return c;
    const { [kind]: _, ...rest } = c.equipped;
    return { ...c, equipped: rest };
  }
  const item = BY_ID.get(id);
  if (!item || item.kind !== kind || !c.owned.includes(id)) return c;
  return { ...c, equipped: { ...c.equipped, [kind]: id } };
}

// What other players see: the worn item of each kind, as ids.
export function lookOf(collection) {
  return cleanLook(normalizeCollection(collection).equipped);
}

// A look that came over the network (a Friends table) or from a handoff pack:
// only known ids of the right kind, nothing else. Always a plain object.
export function cleanLook(raw) {
  const look = {};
  if (!isObj(raw)) return look;
  for (const kind of KIND_IDS) {
    const id = typeof raw[kind] === 'string' ? raw[kind].slice(0, 40) : null;
    if (id && BY_ID.get(id)?.kind === kind) look[kind] = id;
  }
  return look;
}

export const titleOf = (look) => (look?.title ? itemById(look.title)?.name || '' : '');
export const sameLook = (a, b) => KIND_IDS.every(k => (a?.[k] || null) === (b?.[k] || null));
