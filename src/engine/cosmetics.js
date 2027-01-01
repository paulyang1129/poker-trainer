// The item shop: things you buy with play chips from the bank and show off.
// Five kinds, one of each worn at a time:
//   frame — a ring around your avatar (profile and every table)
//   title — a line under your name (profile, and on your card at a Friends table)
//   table — something that sits on the felt beside your seat (a drink, a card guard)
//   cards — a card design: the backs and faces of every card you see, at every
//           table (how cards look on your own screen; others see their own pick)
//   felt  — the color of the table's felt, at every table (your screen only,
//           like card designs)
// Chips only: nothing here costs real money. Buying is for good (no refunds),
// and a bought item is yours to put on and take off as often as you like.
// Pure data and helpers: no React or browser APIs. How each item looks is
// drawn in components/shared/Cosmetics.jsx.

export const ITEM_KINDS = [
  { id: 'frame', name: 'Frames', one: 'Frame' },
  { id: 'title', name: 'Titles', one: 'Title' },
  { id: 'table', name: 'Table items', one: 'Table item' },
  { id: 'cards', name: 'Cards', one: 'Card design' },
  { id: 'felt', name: 'Felts', one: 'Table felt' },
];

const K = 1_000;
const M = 1_000_000;

export const SHOP_ITEMS = [
  // Frames
  { id: 'frame-bronze',    kind: 'frame', name: 'Bronze rim',       price: 100 * K },
  { id: 'frame-silver',    kind: 'frame', name: 'Silver rim',       price: 150 * K },
  { id: 'frame-rose-gold', kind: 'frame', name: 'Rose gold',        price: 300 * K },
  { id: 'frame-gold',      kind: 'frame', name: 'Gold rim',         price: 500 * K },
  { id: 'frame-ruby',      kind: 'frame', name: 'Ruby',             price: 1 * M },
  { id: 'frame-amethyst',  kind: 'frame', name: 'Amethyst',         price: 1.5 * M },
  { id: 'frame-emerald',   kind: 'frame', name: 'Emerald',          price: 2.5 * M },
  { id: 'frame-sapphire',  kind: 'frame', name: 'Sapphire',         price: 5 * M },
  { id: 'frame-obsidian',  kind: 'frame', name: 'Obsidian',         price: 7.5 * M },
  { id: 'frame-neon',      kind: 'frame', name: 'Neon',             price: 10 * M },
  { id: 'frame-inferno',   kind: 'frame', name: 'Inferno',          price: 15 * M },
  { id: 'frame-diamond',   kind: 'frame', name: 'Diamond',          price: 25 * M },
  { id: 'frame-aurora',    kind: 'frame', name: 'Aurora',           price: 40 * M },
  { id: 'frame-cosmic',    kind: 'frame', name: 'Cosmic',           price: 100 * M },
  // Titles (the name is the title itself)
  { id: 'title-grinder',     kind: 'title', name: 'Grinder',             price: 100 * K },
  { id: 'title-station',     kind: 'title', name: 'Calling Station',     price: 150 * K },
  { id: 'title-rock',        kind: 'title', name: 'Rock Solid',          price: 200 * K },
  { id: 'title-rockets',     kind: 'title', name: 'Pocket Rockets',      price: 300 * K },
  { id: 'title-river-rat',   kind: 'title', name: 'River Rat',           price: 400 * K },
  { id: 'title-nut-peddler', kind: 'title', name: 'Nut Peddler',         price: 600 * K },
  { id: 'title-bluff',       kind: 'title', name: 'Bluff Artist',        price: 800 * K },
  { id: 'title-check-raise', kind: 'title', name: 'Check-Raiser',        price: 1 * M },
  { id: 'title-value-town',  kind: 'title', name: 'Mayor of Value Town', price: 1.5 * M },
  { id: 'title-chip-leader', kind: 'title', name: 'Chip Leader',         price: 2 * M },
  { id: 'title-captain',     kind: 'title', name: 'Table Captain',       price: 3 * M },
  { id: 'title-ice-cold',    kind: 'title', name: 'Ice Cold',            price: 5 * M },
  { id: 'title-shark',       kind: 'title', name: 'Shark',               price: 8 * M },
  { id: 'title-final-table', kind: 'title', name: 'Final Tablist',       price: 12 * M },
  { id: 'title-high-roller', kind: 'title', name: 'High Roller',         price: 20 * M },
  { id: 'title-hall-of-fame', kind: 'title', name: 'Hall of Famer',      price: 30 * M },
  { id: 'title-legend',      kind: 'title', name: 'Felt Legend',         price: 50 * M },
  { id: 'title-unbeatable',  kind: 'title', name: 'The Unbeatable',      price: 100 * M },
  // Table items
  { id: 'table-coffee',     kind: 'table', name: 'Coffee',           price: 150 * K },
  { id: 'table-tea',        kind: 'table', name: 'Green tea',        price: 200 * K },
  { id: 'table-lemonade',   kind: 'table', name: 'Lemonade',         price: 300 * K },
  { id: 'table-cupcake',    kind: 'table', name: 'Cupcake',          price: 400 * K },
  { id: 'table-coin',       kind: 'table', name: 'Lucky coin',       price: 500 * K },
  { id: 'table-dice',       kind: 'table', name: 'Pair of dice',     price: 750 * K },
  { id: 'table-shades',     kind: 'table', name: 'Sunglasses',       price: 1 * M },
  { id: 'table-clover',     kind: 'table', name: 'Four-leaf clover', price: 1.2 * M },
  { id: 'table-horseshoe',  kind: 'table', name: 'Lucky horseshoe',  price: 1.5 * M },
  { id: 'table-cocktail',   kind: 'table', name: 'Cocktail',         price: 2 * M },
  { id: 'table-headphones', kind: 'table', name: 'Headphones',       price: 2.5 * M },
  { id: 'table-rose',       kind: 'table', name: 'Red rose',         price: 3 * M },
  { id: 'table-gold-chip',  kind: 'table', name: 'Gold card guard',  price: 4 * M },
  { id: 'table-diamond',    kind: 'table', name: 'Diamond',          price: 8 * M },
  { id: 'table-trophy',     kind: 'table', name: 'Trophy',           price: 12 * M },
  { id: 'table-gold-bars',  kind: 'table', name: 'Gold bars',        price: 25 * M },
  { id: 'table-crown',      kind: 'table', name: 'Crown',            price: 40 * M },
  { id: 'table-dragon-egg', kind: 'table', name: 'Dragon egg',       price: 75 * M },
  // Card designs (they change every card you see, so they cost more than a
  // frame or table item at the same step; Paul asked Dec 25 for pricier decks)
  { id: 'cards-classic-blue', kind: 'cards', name: 'Classic blue',   price: 500 * K },
  { id: 'cards-crimson',    kind: 'cards', name: 'Crimson',          price: 750 * K },
  { id: 'cards-mint', kind: 'cards', name: 'Mint', price: 800 * K },
  { id: 'cards-rose',       kind: 'cards', name: 'Rose',             price: 1 * M },
  { id: 'cards-emerald',    kind: 'cards', name: 'Emerald',          price: 1.5 * M },
  { id: 'cards-coral', kind: 'cards', name: 'Coral', price: 2 * M },
  { id: 'cards-four-color', kind: 'cards', name: 'Four-color deck',  price: 2.5 * M },
  { id: 'cards-lavender', kind: 'cards', name: 'Lavender', price: 3 * M },
  { id: 'cards-midnight',   kind: 'cards', name: 'Midnight',         price: 4 * M },
  { id: 'cards-sunset',     kind: 'cards', name: 'Sunset',           price: 5 * M },
  { id: 'cards-forest', kind: 'cards', name: 'Forest', price: 6 * M },
  { id: 'cards-royal',      kind: 'cards', name: 'Royal purple',     price: 8 * M },
  { id: 'cards-arctic',     kind: 'cards', name: 'Arctic',           price: 10 * M },
  { id: 'cards-cosmos', kind: 'cards', name: 'Cosmos', price: 12 * M },
  { id: 'cards-ocean',      kind: 'cards', name: 'Ocean',            price: 15 * M },
  { id: 'cards-aurora', kind: 'cards', name: 'Aurora', price: 20 * M },
  { id: 'cards-obsidian',   kind: 'cards', name: 'Obsidian',         price: 25 * M },
  { id: 'cards-ember', kind: 'cards', name: 'Ember', price: 30 * M },
  { id: 'cards-gold',       kind: 'cards', name: 'Gold leaf',        price: 40 * M },
  { id: 'cards-deep-sea', kind: 'cards', name: 'Deep sea', price: 50 * M },
  { id: 'cards-platinum',   kind: 'cards', name: 'Platinum',         price: 60 * M },
  { id: 'cards-neon',       kind: 'cards', name: 'Neon night',       price: 100 * M },
  // Table felts (pricier too, Dec 25: the whole table changes). Plain colors
  // and, from 3M, felts with a design woven in (Paul asked Dec 25), and from
  // 15M scenes in the style of Galaxy (Paul asked Dec 25 evening).
  { id: 'felt-blue',        kind: 'felt',  name: 'Royal blue',       price: 1 * M },
  { id: 'felt-red',         kind: 'felt',  name: 'Casino red',       price: 2.5 * M },
  { id: 'felt-pinstripe',   kind: 'felt',  name: 'Pinstripe',        price: 3 * M },
  { id: 'felt-teal',        kind: 'felt',  name: 'Teal',             price: 5 * M },
  { id: 'felt-argyle',      kind: 'felt',  name: 'Argyle',           price: 6 * M },
  { id: 'felt-tartan',      kind: 'felt',  name: 'Tartan',           price: 8 * M },
  { id: 'felt-purple',      kind: 'felt',  name: 'Purple velvet',    price: 10 * M },
  { id: 'felt-ripple',      kind: 'felt',  name: 'Ripple',           price: 12 * M },
  { id: 'felt-northern-lights', kind: 'felt', name: 'Northern lights', price: 15 * M },
  { id: 'felt-deep-sea', kind: 'felt', name: 'Deep sea', price: 18 * M },
  { id: 'felt-slate',       kind: 'felt',  name: 'Slate grey',       price: 20 * M },
  { id: 'felt-lava', kind: 'felt', name: 'Lava', price: 25 * M },
  { id: 'felt-sunburst',    kind: 'felt',  name: 'Sunburst',         price: 30 * M },
  { id: 'felt-rose-nebula', kind: 'felt', name: 'Rose nebula', price: 35 * M },
  { id: 'felt-black',       kind: 'felt',  name: 'Black velvet',     price: 40 * M },
  { id: 'felt-fireflies', kind: 'felt', name: 'Firefly forest', price: 45 * M },
  { id: 'felt-frost', kind: 'felt', name: 'Frost', price: 55 * M },
  { id: 'felt-twilight', kind: 'felt', name: 'Twilight', price: 65 * M },
  { id: 'felt-burgundy',    kind: 'felt',  name: 'Burgundy',         price: 75 * M },
  { id: 'felt-galaxy',      kind: 'felt',  name: 'Galaxy',           price: 100 * M },
];

const BY_ID = new Map(SHOP_ITEMS.map(i => [i.id, i]));
export const itemById = (id) => BY_ID.get(id) || null;
export const itemsOfKind = (kind) => SHOP_ITEMS.filter(i => i.kind === kind);

const KIND_IDS = ITEM_KINDS.map(k => k.id);
const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);

export const emptyCollection = () => ({ owned: [], equipped: {} });

// Saved data can be old or damaged: keep only known items, each once, and only
// wear what is owned and of the right kind. A collection unlocked by the items
// code (all: true) owns every item, including ones added to the shop later.
export function normalizeCollection(raw) {
  if (!isObj(raw)) return emptyCollection();
  const all = raw.all === true;
  const owned = all
    ? SHOP_ITEMS.map(i => i.id)
    : [...new Set((Array.isArray(raw.owned) ? raw.owned : []).filter(id => BY_ID.has(id)))];
  const equipped = {};
  if (isObj(raw.equipped)) {
    for (const kind of KIND_IDS) {
      const id = raw.equipped[kind];
      if (owned.includes(id) && BY_ID.get(id).kind === kind) equipped[kind] = id;
    }
  }
  return all ? { owned, equipped, all: true } : { owned, equipped };
}

// The items code: every item is yours for free, nothing is charged and what
// you wear stays as it is.
export function unlockAllItems(collection) {
  return normalizeCollection({ ...normalizeCollection(collection), all: true });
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
    collection: { ...c, owned: [...c.owned, id], equipped: { ...c.equipped, [item.kind]: id } },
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
