// The card design you picked in the item shop (engine/cosmetics.js, kind
// 'cards'): every card you see uses it, yours, the board and everyone else's.
// App sets it from what you wear; Card.jsx reads it. A design is how cards
// look on your screen only: other players see their own choice.
let current = null;
const subs = new Set();

export const getCardDesign = () => current;

export function setCardDesign(id) {
  const next = id || null;
  if (next === current) return;
  current = next;
  subs.forEach(f => f());
}

export function subscribeCardDesign(f) {
  subs.add(f);
  return () => subs.delete(f);
}
