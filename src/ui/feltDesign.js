// The table felt you picked in the item shop (engine/cosmetics.js, kind
// 'felt'): every table you see uses it (Trainer, Bots, Sit & Go, Friends).
// App sets it from what you wear; PokerTable.jsx reads it. Like a card design,
// a felt is how the table looks on your screen only.
let current = null;
const subs = new Set();

export const getFeltDesign = () => current;

export function setFeltDesign(id) {
  const next = id || null;
  if (next === current) return;
  current = next;
  subs.forEach(f => f());
}

export function subscribeFeltDesign(f) {
  subs.add(f);
  return () => subs.delete(f);
}
