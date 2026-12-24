// Measured chip flights. A flying chip pile is drawn where it ends up (or where
// it starts) and its keyframes translate it by CSS variables; these helpers
// measure the real distance on screen and set those variables when the pile
// mounts (React runs ref callbacks before the browser paints), so chips travel
// from the player's seat to the felt, from the felt into the pot, and from the
// pot to the winner, whatever the table's size or the seat's position.
//
// Each game mode lives in an element with data-mode (App.jsx), and both modes
// can be mounted at once, so lookups stay inside the node's own mode.

import { sceneScaleOf } from './sceneScale.js';

// Inside a scene drawn larger on a computer screen (SceneScale), measurements are in
// screen pixels and the offsets set back as styles are in the scene's own pixels, so
// every measured offset is divided by the scene's scale (1 on phones).

function root(node) {
  return node?.closest?.('[data-mode]') ?? document;
}

function centre(el) {
  const r = el.getBoundingClientRect();
  return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
}

function setVars(node, from, to, xVar, yVar) {
  const s = sceneScaleOf(node);
  node.style.setProperty(xVar, `${Math.round((to.x - from.x) / s)}px`);
  node.style.setProperty(yVar, `${Math.round((to.y - from.y) / s)}px`);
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

// --- Collect ghosts (bet piles swept into the pot at the end of a street) ---
// Measured from the pile on screen to the pot, so piles on every side of the
// table meet at the pot whatever the seat layout or screen width. (They used to
// slide a fixed 82-88px straight up or down, which sent piles beside, below or
// level with the pot away from it and across the felt.)

// The mounted mode's own element, so a hidden mode's piles are never measured.
function modeRoot(mode) {
  if (typeof document === 'undefined') return null;
  return document.querySelector(`[data-mode="${mode}"]`) ?? document;
}

// Pot centre in page coordinates: centred in the table, on the pot pill when it is
// shown (the pot row sits at the table's data-pot-top, 118px on the Bots table, and
// is about 26px tall).
function potCentre(table) {
  const tr = table.getBoundingClientRect();
  const pill = table.querySelector('[data-testid="pot-display"]');
  const y = pill ? centre(pill).y : tr.top + (Number(table.dataset.potTop ?? 118) + 13) * sceneScaleOf(table);
  return { x: tr.left + tr.width / 2, y };
}

// Offset in px from the element's centre to the pot, or null when it isn't on a
// visible table.
export function offsetToPotFrom(el) {
  if (!el) return null;
  const table = el.closest('[data-testid="poker-table"]');
  if (!table) return null;
  const r = el.getBoundingClientRect();
  if (r.width === 0 && r.height === 0) return null;
  const pot = potCentre(table);
  const c = centre(el);
  const s = sceneScaleOf(table);
  return { dx: Math.round((pot.x - c.x) / s), dy: Math.round((pot.y - c.y) / s) };
}

// Same, for the pile with this data-testid (e.g. "bet-chip-player") in this mode;
// null when the pile isn't on screen (a bet-fly may be standing in for it).
export function offsetToPot(mode, testId) {
  const root = modeRoot(mode);
  return offsetToPotFrom(root?.querySelector(`[data-testid="${testId}"]`));
}

// Offset for a pile centred horizontally `edgePx` from the table's top or bottom
// edge: used when the pile itself isn't on screen.
export function offsetToPotFromEdge(mode, edge, edgePx, pileH = 24) {
  const table = modeRoot(mode)?.querySelector('[data-testid="poker-table"]');
  if (!table) return null;
  const tr = table.getBoundingClientRect();
  if (tr.width === 0 && tr.height === 0) return null;
  const pot = potCentre(table);
  const s = sceneScaleOf(table);
  // edgePx is from the inside of the rail (top/bottom of the table's padding box).
  const inset = (table.clientTop || 0) + edgePx + pileH / 2;
  const y = edge === 'top' ? tr.top + inset * s : tr.bottom - inset * s;
  return { dx: 0, dy: Math.round((pot.y - y) / s) };
}

// Ref callback for a sweep ghost (the element carrying .chip-collect-to-pot): aims
// it at the pot from where its pile actually is on screen, so tables that place
// piles by layout math (Friends) land on the pot too.
export function aimAtPot(node) {
  const off = offsetToPotFrom(node?.parentElement);
  if (!off) return;
  node.style.setProperty('--collect-dx', `${off.dx}px`);
  node.style.setProperty('--collect-dy', `${off.dy}px`);
}

// Style for the element that carries the .chip-collect-to-pot animation.
export function collectVars(off, fallback) {
  const o = off ?? fallback ?? { dx: 0, dy: 0 };
  return { '--collect-dx': `${o.dx}px`, '--collect-dy': `${o.dy}px` };
}

// --- The pot's flight to the winner starts on the pot pile ---
// The pot pile sits beside its amount pill, left of the table's centre, while the
// flying pile is anchored at the centre. The pot pile is gone from the page in the
// same frame the flight mounts, so its place is noted each time it mounts and the
// flight starts from there (--sx/--sy) instead of jumping sideways at take-off.
const potPiles = new WeakMap(); // table element -> pot pile's top-centre, from the table's top-left

export function rememberPotPile(node) {
  const table = node?.closest?.('[data-testid="poker-table"]');
  if (!table) return;
  const t = table.getBoundingClientRect();
  const r = node.getBoundingClientRect();
  if (r.width === 0 && r.height === 0) return;
  const s = sceneScaleOf(table);
  potPiles.set(table, { x: (r.left + r.width / 2 - t.left) / s, y: (r.top - t.top) / s });
}

// Sets xVar/yVar on the flying pile to the offset from its anchor to the pot pile
// (tops aligned: the flying pile carries an amount label under its chips).
export function startAtPotPile(node, xVar, yVar) {
  const anchor = node?.parentElement;
  const table = node?.closest?.('[data-testid="poker-table"]');
  const p = table && potPiles.get(table);
  if (!anchor || !p) return;
  const t = table.getBoundingClientRect();
  const a = anchor.getBoundingClientRect();
  const s = sceneScaleOf(table);
  node.style.setProperty(xVar, `${Math.round(p.x - (a.left + a.width / 2 - t.left) / s)}px`);
  node.style.setProperty(yVar, `${Math.round(p.y - (a.top - t.top) / s)}px`);
}
