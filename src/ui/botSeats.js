import { feltSpots, boardCardSize, BOARD_CARD_H } from './seatLayout.js';
import { sceneScaleOf } from './sceneScale.js';
// Where each bot's seat and bet chips sit on the Bots table, as CSS styles,
// and offsets used by the chip-flight animations.
// ── Seat model ───────────────────────────────────────────────────────────────────
// Single source of truth for every bot seat and bet-chip position: fitSeatLayout
// (src/ui/seatLayout.js). The player is fixed at the bottom (180°); bots spread
// evenly clockwise. Each seat is pushed out along its ray until it clears the rail,
// so seats sit around the table, not on the felt; the seat's bet chips sit on the
// same ray inside the felt. The layout picks the widest table (and the larger seat
// style when it fits) that keeps every seat on screen. Positions are pixels from
// the table's top-left corner, so the static pile, the bet-fly and the collect
// ghost all use the same numbers.
// Positions are given relative to the table's centre (calc(50% ± px)) because
// absolutely positioned children are placed inside the table's 20px rail border,
// while the layout is measured on the outer edge; the centre is the same for both.
function centreOffset(layout, p) {
  return { left: `calc(50% + ${p.x - layout.tableW / 2}px)`, top: `calc(50% + ${p.y - layout.tableH / 2}px)` };
}

export function seatStyleFrom(layout, botIndex) {
  const p = layout?.seats?.[botIndex];
  if (!p) return { position: 'absolute', left: '50%', top: 0, transform: 'translate(-50%, -50%)' };
  return { position: 'absolute', ...centreOffset(layout, p), transform: 'translate(-50%, -50%)' };
}

// From a bot's bet pile to the pot pill (centred, top 118px on a 220px table, moved
// down on a taller one: feltSpots; ~26px tall), in px.
// Used for a collect ghost when the pile itself isn't on screen to measure.
export function layoutOffsetToPot(layout, botIndex) {
  const p = layout?.chips?.[botIndex];
  if (!p) return { dx: 0, dy: 110 };
  const potY = feltSpots(layout.tableH, BOARD_CARD_H[layout.boardSize ?? boardCardSize(layout.tableH)]).potTop + 13 - layout.tableH / 2; // pot centre, from the table's centre
  return { dx: -(p.x - layout.tableW / 2), dy: potY - (p.y - layout.tableH / 2) };
}

export function chipStyleFrom(layout, botIndex) {
  const p = layout?.chips?.[botIndex];
  if (!p) return { left: '50%', top: 14, transform: 'translate(-50%, -50%)' };
  return { ...centreOffset(layout, p), transform: 'translate(-50%, -50%)' };
}

// Compute the pixel offset from the pot center (the table's data-pot-top, 118px on a
// 220px table) to a bot's seat.
// Used to drive the --pot-dx / --pot-dy CSS variables on chip-fly-pot-target animations.
export function getBotSeatOffset(botId) {
  // Both game modes can be mounted (hidden tabs stay alive), so look inside the Bots one.
  const scope   = document.querySelector('[data-mode="bots"]') ?? document;
  const tableEl = scope.querySelector('[data-testid="poker-table"]');
  const seatEl  = scope.querySelector(`[data-testid="bot-seat-${botId}"]`);
  if (!tableEl || !seatEl) return { dx: 0, dy: -60 };
  const tr = tableEl.getBoundingClientRect();
  const sr = seatEl.getBoundingClientRect();
  const s  = sceneScaleOf(tableEl); // screen pixels -> the scene's own (SceneScale)
  return {
    dx: ((sr.left + sr.width  / 2) - (tr.left + tr.width  / 2)) / s,
    dy: ((sr.top  + sr.height / 2) - tr.top) / s - Number(tableEl.dataset.potTop ?? 118),
  };
}
