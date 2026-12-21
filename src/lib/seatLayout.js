// Seat geometry for the Bot Practice table. Pure functions, no DOM — unit-tested
// in scripts/test-seat-layout.mjs.
//
// Model: the table is a rounded rectangle (PokerTable: height 220, border-radius
// 100). Every seat sits on its own ray from the table centre at the angle from
// seatAngleDeg (player fixed at 180° = bottom centre, bots spread evenly
// clockwise). Each bot's seat box is pushed out along its ray until it clears the
// table's rail by `gap`, so no part of a seat sits on the felt. The bot's bet
// chips sit on the SAME ray, inside the felt, so a chip always reads as belonging
// to the seat behind it.
//
// fitSeatLayout picks the widest table (and the larger seat style when it fits)
// for which every seat stays inside the available width and no two seats overlap.
// Coordinates returned are pixels from the outer top-left corner of the table
// (rail included) for seat and chip centres, plus how much room the seats need
// above and below the table.

export const SEAT_SIZES = {
  top:  { w: 74, h: 134 }, // PlayerSeat variant="top": cards side by side
  side: { w: 50, h: 124 }, // PlayerSeat variant="side": overlapped cards, narrower
};

export const TABLE_H        = 220;
export const TABLE_RADIUS   = 100;
export const TABLE_MIN_W    = 232; // five board cards (204px) still clear the rounded rail
export const TABLE_MAX_W    = 520;
export const SEAT_GAP       = 6;   // clear space between a seat and the rail
export const EDGE_PAD       = 4;   // keep seats this far inside the container edges
export const CHIP_RADIUS    = 0.72; // chip distance along the ray, as a share of the table's half-size
export const HERO_HALF_W    = 90;  // half the width of the player's own seat below the table

export function seatAngleDeg(botIndex, botCount) {
  const totalSeats = botCount + 1; // + the player, fixed at 180°
  const step = 360 / totalSeats;
  return (180 + (botIndex + 1) * step) % 360;
}

// Distance from an axis-aligned box (centre cx, cy; half sizes hw, hh) to the
// table's inner rectangle (the rounded rect shrunk by its corner radius). The box
// clears the rounded rect, plus gap, when this is ≥ radius + gap.
function boxToInnerRect(cx, cy, hw, hh, innerHW, innerHH) {
  const dx = Math.max(0, Math.abs(cx) - hw - innerHW);
  const dy = Math.max(0, Math.abs(cy) - hh - innerHH);
  return Math.hypot(dx, dy);
}

function placeSeat(angleDeg, tableW, tableH, seat, gap) {
  const rad = (angleDeg * Math.PI) / 180;
  const ux = Math.sin(rad) * (tableW / 2);
  const uy = -Math.cos(rad) * (tableH / 2);
  const r = Math.min(TABLE_RADIUS, tableH / 2, tableW / 2);
  const innerHW = tableW / 2 - r, innerHH = tableH / 2 - r;
  const hw = seat.w / 2, hh = seat.h / 2;
  const clear = (t) => boxToInnerRect(t * ux, t * uy, hw, hh, innerHW, innerHH) >= r + gap;
  let lo = 0, hi = 1;
  while (!clear(hi)) hi *= 1.5;
  for (let k = 0; k < 40; k++) {
    const mid = (lo + hi) / 2;
    if (clear(mid)) hi = mid; else lo = mid;
  }
  return {
    angle: angleDeg,
    seat: { cx: hi * ux, cy: hi * uy, hw, hh },
    chip: { cx: CHIP_RADIUS * ux, cy: CHIP_RADIUS * uy },
  };
}

function boxesOverlap(a, b, pad = 2) {
  return Math.abs(a.cx - b.cx) < a.hw + b.hw + pad && Math.abs(a.cy - b.cy) < a.hh + b.hh + pad;
}

// Layout for one table width and seat style, in table-centre coordinates.
export function seatLayoutFor({ tableW, tableH = TABLE_H, botCount, variant = 'top', gap = SEAT_GAP }) {
  const seat = SEAT_SIZES[variant];
  const placed = Array.from({ length: botCount }, (_, i) =>
    placeSeat(seatAngleDeg(i, botCount), tableW, tableH, seat, gap));
  let halfSpan = tableW / 2, above = 0, below = 0, overlaps = false;
  placed.forEach((p, i) => {
    const s = p.seat;
    halfSpan = Math.max(halfSpan, Math.abs(s.cx) + s.hw);
    above = Math.max(above, -(s.cy - s.hh) - tableH / 2);
    // Room below the table only matters where a seat would run into the
    // player's own seat, which is centred under the table.
    if (Math.abs(s.cx) - s.hw < HERO_HALF_W) below = Math.max(below, (s.cy + s.hh) - tableH / 2);
    for (let j = 0; j < i; j++) if (boxesOverlap(s, placed[j].seat)) overlaps = true;
  });
  return { tableW, tableH, variant, placed, halfSpan, above: Math.max(0, above), below: Math.max(0, below), overlaps };
}

// Pick the widest table that fits containerW, preferring the larger seat style.
export function fitSeatLayout({ containerW, botCount, tableH = TABLE_H }) {
  const maxW = Math.min(TABLE_MAX_W, Math.floor(containerW));
  const limit = containerW / 2 - EDGE_PAD;
  for (const variant of ['top', 'side']) {
    for (let w = maxW; w >= TABLE_MIN_W; w -= 4) {
      const l = seatLayoutFor({ tableW: w, tableH, botCount, variant });
      if (!l.overlaps && l.halfSpan <= limit) return toPixels(l);
    }
  }
  // Nothing fits (very narrow screen): smallest table, narrow seats.
  return toPixels(seatLayoutFor({ tableW: Math.min(TABLE_MIN_W, maxW), tableH, botCount, variant: 'side' }));
}

function toPixels(l) {
  const ox = l.tableW / 2, oy = l.tableH / 2;
  return {
    tableW: l.tableW,
    tableH: l.tableH,
    variant: l.variant,
    padTop: Math.ceil(l.above) + 4,
    padBottom: Math.ceil(l.below),
    seats: l.placed.map(p => ({ x: ox + p.seat.cx, y: oy + p.seat.cy })),
    chips: l.placed.map(p => ({ x: ox + p.chip.cx, y: oy + p.chip.cy })),
    fits: !l.overlaps && l.halfSpan,
  };
}
