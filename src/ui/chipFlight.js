// Measured chip flights. A flying chip pile is drawn where it ends up (or where
// it starts) and its keyframes translate it by CSS variables; these helpers
// measure the real distance on screen and set those variables when the pile
// mounts (React runs ref callbacks before the browser paints), so chips travel
// from the player's seat to the felt, from the felt into the pot, and from the
// pot to the winner, whatever the table's size or the seat's position.
//
// Each game mode lives in an element with data-mode (App.jsx), and both modes
// can be mounted at once, so lookups stay inside the node's own mode.

function root(node) {
  return node?.closest?.('[data-mode]') ?? document;
}

function centre(el) {
  const r = el.getBoundingClientRect();
  return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
}

function setVars(node, from, to, xVar, yVar) {
  node.style.setProperty(xVar, `${Math.round(to.x - from.x)}px`);
  node.style.setProperty(yVar, `${Math.round(to.y - from.y)}px`);
}

// Offset from the node's static anchor (its parent, which isn't animated) to
// the element matching `selector`. Used for "start at the seat" and "end at
// the winner" flights.
export function aimAt(node, selector, xVar, yVar) {
  if (!node || !selector) return;
  const anchor = node.parentElement;
  const target = root(node).querySelector(selector);
  if (!anchor || !target) return;
  setVars(node, centre(anchor), centre(target), xVar, yVar);
}

// Where the pot pile sits: centre of the table, 118px from its top (PokerTable).
export function potPoint(node) {
  const table = root(node).querySelector('[data-testid="poker-table"]');
  if (!table) return null;
  const r = table.getBoundingClientRect();
  return { x: r.left + r.width / 2, y: r.top + 130 };
}

// Offset from the node itself to the pot, for bet piles being collected.
export function aimAtPot(node) {
  if (!node) return;
  const pot = potPoint(node);
  if (!pot) return;
  setVars(node, centre(node), pot, '--cx', '--cy');
}
