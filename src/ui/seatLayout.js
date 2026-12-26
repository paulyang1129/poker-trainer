// Seat geometry for the Bots and Friends tables. Pure functions, no DOM —
// unit-tested in tests/unit/seat-layout.test.mjs.
//
// Model: the table is a rounded rectangle (PokerTable: border-radius 100). Every
// seat sits on its own ray from the table centre at the angle from seatAngleDeg
// (player fixed at 180° = bottom centre, the others spread evenly clockwise). Each
// seat box is pushed out along its ray until it clears the table's rail by `gap`,
// so no part of a seat sits on the felt. The seat's bet chips sit on the SAME ray,
// inside the felt, so a chip always reads as belonging to the seat behind it.
//
// fitSeatLayout picks, for the space the table has (width, and height when the
// caller knows it), the roomiest arrangement in which every seat stays inside the
// width, no two seats overlap and the whole table (seats above and below it
// included) fits the height:
//   1. seat style: the tall styles first (cards side by side, then overlapped),
//      then the short ones: 'row' (avatar beside the cards, wide) for the seats at
//      the top of the table, and 'row' or 'mini' (small cards, narrow) all round;
//   2. the tallest table of the heights allowed (Friends: 280 down to 220);
//   3. the widest table.
// When nothing fits the height (a very short screen) it takes the most compact
// arrangement that fits the width, and the page scrolls.
// Coordinates returned are pixels from the outer top-left corner of the table
// (rail included) for seat and chip centres, plus how much room the seats need
// above and below the table.

export const SEAT_SIZES = {
  top:  { w: 74, h: 134 }, // PlayerSeat variant="top": cards side by side
  side: { w: 50, h: 124 }, // PlayerSeat variant="side": overlapped cards, narrower
  row:  { w: 102, h: 56 },  // PlayerSeat variant="row": avatar, name and chips beside overlapped cards
  mini: { w: 60, h: 68 },  // PlayerSeat variant="mini": small avatar beside small cards, name and chips under
};

// Clear space between a seat and the rail's outer edge, per style. The short
// styles may sit on the rail (it is 20px wide), never on the felt: a gap of -12
// still leaves 8px of rail between the seat and the felt.
export const SEAT_GAPS = { top: 6, side: 6, row: -12, mini: -12 };

export const TABLE_H        = 220;
export const TABLE_RADIUS   = 100;
export const TABLE_MIN_W    = 232; // five board cards (204px) still clear the rounded rail
export const TABLE_MAX_W    = 520;
// Computer screens (useDesktop): the table may grow much wider and taller, so it
// spreads across the page instead of sitting small in the middle of it.
export const DESK_TABLE_MAX_W = 1200;
export const DESK_TABLE_HS    = [460, 430, 400, 370, 340, 310, 280, 250, 220];
export const DESK_MIN_SHARE   = 0.6;
// ...but never wider than this many times its height, with fully round ends, so
// it reads as an oval poker table (real ones are about 2 to 2.5 times as long as
// they are wide) instead of a long flat strip. It sits centred in the room.
export const DESK_TABLE_ASPECT = 2.2;
// Seats stacked down a side of a wide, flat table need room between them for the
// line under a seat (FOLD, Call 1,000) that the seat sizes don't count.
export const DESK_SEAT_PAD    = 16;
export const SEAT_GAP       = 6;   // clear space between a seat and the rail
export const EDGE_PAD       = 4;   // keep seats this far inside the container edges
export const CHIP_RADIUS    = 0.72; // chip distance along the ray, as a share of the table's half-size
export const HERO_HALF_W    = 90;  // half the width of the player's own seat below the table
export const HERO_GAP       = 6;   // space between the table area and the player's own seat
export const HERO_TUCK      = -12; // when space is short the player's seat moves up onto the rail (not the felt)
export const HERO_SIDE_PAD  = 12;  // room kept beside your seat for its shop button

// Seat styles to try, roomiest first. `top` is the style for the seats near the
// top of the table (within TOPISH_DEG of straight up), `rest` for the others.
const SCHEMES = [
  { top: 'top',  rest: 'top' },
  { top: 'row',  rest: 'top' },
  { top: 'side', rest: 'side' },
  { top: 'row',  rest: 'side' },
  { top: 'row',  rest: 'row' },
  { top: 'row',  rest: 'mini' },
  { top: 'mini', rest: 'mini' },
];
const TOPISH_DEG = 40;
// How far the seats next to the player sit from it, as a share of the even
// spacing. Above 1 the other seats close up towards the top of the table, so the
// ones nearest the player move up beside the table instead of hanging below it.
const SPREADS = [1, 1.3, 1.6];

// spread 1: every seat evenly round the table. The player is fixed at 180°.
export function seatAngleDeg(botIndex, botCount, spread = 1) {
  const step = 360 / (botCount + 1);
  const heroGap = step * spread;
  const rest = botCount > 1 ? (360 - 2 * heroGap) / (botCount - 1) : 0;
  return (180 + heroGap + botIndex * rest) % 360;
}

const isTopish = (angle) => Math.min(angle, 360 - angle) <= TOPISH_DEG;

// Distance from an axis-aligned box (centre cx, cy; half sizes hw, hh) to the
// table's inner rectangle (the rounded rect shrunk by its corner radius). The box
// clears the rounded rect, plus gap, when this is ≥ radius + gap.
function boxToInnerRect(cx, cy, hw, hh, innerHW, innerHH) {
  const dx = Math.max(0, Math.abs(cx) - hw - innerHW);
  const dy = Math.max(0, Math.abs(cy) - hh - innerHH);
  return Math.hypot(dx, dy);
}

// radius: the table's corner radius (TABLE_RADIUS; a computer screen's oval has
// fully round ends, half its height).
function placeSeat(angleDeg, tableW, tableH, seat, gap, radius = TABLE_RADIUS) {
  const rad = (angleDeg * Math.PI) / 180;
  const ux = Math.sin(rad) * (tableW / 2);
  const uy = -Math.cos(rad) * (tableH / 2);
  const r = Math.min(radius, tableH / 2, tableW / 2);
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

// The seat style each bot gets under a scheme (or one style for every seat).
function variantsFor(botCount, scheme, spread = 1) {
  return Array.from({ length: botCount }, (_, i) =>
    typeof scheme === 'string' ? scheme : isTopish(seatAngleDeg(i, botCount, spread)) ? scheme.top : scheme.rest);
}

// Layout for one table size and seat styles, in table-centre coordinates.
// variant: one style for every seat, or variants: one per seat.
// heroHalfW: half the width of the player's own seat under the table (0 when the
// player's seat is somewhere else). Seats that would run into it push it down
// (`below`); seats beside it may hang down next to it (`sideBelow`).
// seatPad: clear space kept between two seats (a computer screen keeps more, for
// a seat's action line, e.g. FOLD under a folded seat).
export function seatLayoutFor({ tableW, tableH = TABLE_H, botCount, variant = 'top', variants = null, gap = null, heroHalfW = HERO_HALF_W, spread = 1, seatPad = 2, radius = TABLE_RADIUS }) {
  const vs = variants ?? variantsFor(botCount, variant, spread);
  const placed = vs.map((v, i) => placeSeat(seatAngleDeg(i, botCount, spread), tableW, tableH, SEAT_SIZES[v], gap ?? SEAT_GAPS[v], radius));
  let halfSpan = tableW / 2, above = 0, below = 0, sideBelow = 0, overlaps = false;
  placed.forEach((p, i) => {
    const s = p.seat;
    halfSpan = Math.max(halfSpan, Math.abs(s.cx) + s.hw);
    above = Math.max(above, -(s.cy - s.hh) - tableH / 2);
    const down = (s.cy + s.hh) - tableH / 2;
    // Room below the table only matters where a seat would run into the
    // player's own seat, which is centred under the table.
    // HERO_SIDE_PAD: the shop button on your avatar sticks out past your seat's
    // box, and a seat that ended just short of the box still ran into it.
    if (heroHalfW > 0 && Math.abs(s.cx) - s.hw < heroHalfW + HERO_SIDE_PAD) below = Math.max(below, down);
    else sideBelow = Math.max(sideBelow, down);
    for (let j = 0; j < i; j++) if (boxesOverlap(s, placed[j].seat, seatPad)) overlaps = true;
  });
  return {
    tableW, tableH, radius: Math.min(radius, tableH / 2, tableW / 2), variant: vs[0] ?? variant, variants: vs, placed, halfSpan, spread,
    above: Math.max(0, above), below: Math.max(0, below), sideBelow: Math.max(0, sideBelow), overlaps,
  };
}

// Height the table area takes: seats above, the table, then the player's own seat
// (heroH, pushed down by seats in its way) or the seats hanging lowest beside it.
// heroGap: where your seat may start, from the table's bottom edge (6, or -12 on
// the rail); seats in its way push it down to clear them by HERO_GAP.
const heroTopOf = (l, heroGap) => Math.max(Math.ceil(l.below) + HERO_GAP, heroGap);
function heightOf(l, heroH, heroGap = HERO_GAP) {
  const top = Math.ceil(l.above) + 4;
  const under = heroH > 0
    ? Math.max(heroTopOf(l, heroGap) + heroH, Math.ceil(l.sideBelow))
    : Math.ceil(Math.max(l.below, l.sideBelow));
  return top + l.tableH + under;
}

// Pick the roomiest layout that fits containerW (and availH, when given).
//   maxTableW: the widest table allowed (DESK_TABLE_MAX_W on a computer screen)
//   tableH:    one table height, or tableHs: the heights allowed, tallest first
//   availH:    height the table area may take, the player's own seat included
//   heroH:     height of the player's own seat under the table (0: it isn't there)
//   heroHalfW: half its width (0: it isn't under the table)
//   seatPad:   clear space kept between two seats (DESK_SEAT_PAD on a computer screen)
//   minShare:  a computer screen's wish for a big table: a layout whose table is
//              narrower than this share of the widest allowed is kept only as a
//              fallback while the shorter seat styles are tried for a wider one
//              (eight seats in the tall style only fit round a narrow table)
//   maxAspect: the widest a table may be for its height (DESK_TABLE_ASPECT on a
//              computer screen); the share above is then of the widest the
//              tallest height allows
//   roundEnds: fully round ends (corner radius half the height), an oval
//   bigCards:  a computer screen's board cards step up sooner (boardCardSize)
export function fitSeatLayout({
  containerW, botCount, tableH = TABLE_H, tableHs = null,
  availH = Infinity, heroH = 0, heroHalfW = HERO_HALF_W, maxTableW = TABLE_MAX_W, minShare = 0, seatPad = 2,
  maxAspect = Infinity, roundEnds = false, bigCards = false,
}) {
  const heights = tableHs ?? [tableH];
  const maxW = Math.min(maxTableW, Math.floor(containerW));
  const limit = containerW / 2 - EDGE_PAD;
  const wideEnough = Math.min(maxW, heights[0] * maxAspect) * minShare;
  const radiusFor = (h) => (roundEnds ? h / 2 : TABLE_RADIUS);
  // Wide tables step 8px at a time: as smooth to the eye, half the work.
  const step = maxW > TABLE_MAX_W ? 8 : 4;
  let best = null;  // most compact layout that fits the width, if nothing fits the height
  let small = null; // the first layout that fits, when its table is narrower than wideEnough
  for (const scheme of SCHEMES) {
    for (const spread of SPREADS) {
      const variants = variantsFor(botCount, scheme, spread);
      for (const h of heights) {
        const widest = Math.min(maxW, Math.floor(h * maxAspect));
        for (let w = widest; w >= TABLE_MIN_W; w -= step) {
          const l = seatLayoutFor({ tableW: w, tableH: h, botCount, variants, heroHalfW, spread, seatPad, radius: radiusFor(h) });
          if (l.overlaps || l.halfSpan > limit) continue;
          const total = heightOf(l, heroH);
          const tucked = heightOf(l, heroH, HERO_TUCK);
          const fit = total <= availH ? toPixels(l, total, true, HERO_GAP, bigCards)
            : tucked <= availH ? toPixels(l, tucked, true, HERO_TUCK, bigCards) : null;
          if (fit) {
            if (w >= wideEnough) return fit;
            if (!small) small = fit;
            break;
          }
          if (!best || tucked < best.total) best = { l, total: tucked };
          break; // a narrower table only pushes the seats further up and down
        }
      }
    }
  }
  if (small) return small;
  if (best) return toPixels(best.l, best.total, false, HERO_TUCK, bigCards);
  // Nothing fits the width either (very narrow screen): smallest table, narrow seats.
  const lastH = heights[heights.length - 1];
  const l = seatLayoutFor({ tableW: Math.min(TABLE_MIN_W, maxW), tableH: lastH, botCount, variant: 'side', heroHalfW, radius: radiusFor(lastH) });
  return toPixels(l, heightOf(l, heroH), false, HERO_GAP, bigCards);
}

function toPixels(l, total, fitsHeight, heroGap = HERO_GAP, bigCards = false) {
  const ox = l.tableW / 2, oy = l.tableH / 2;
  return {
    tableW: l.tableW,
    tableH: l.tableH,
    radius: l.radius,
    boardSize: boardCardSize(l.tableH, bigCards),
    variant: l.variant,
    variants: l.variants,
    padTop: Math.ceil(l.above) + 4,
    padBottom: Math.ceil(l.below),
    // Your seat's top, from the table's bottom edge (negative: up on the rail).
    heroTop: heroTopOf(l, heroGap),
    sideBelow: Math.ceil(l.sideBelow),
    height: total,
    fitsHeight,
    spread: l.spread,
    seats: l.placed.map(p => ({ x: ox + p.seat.cx, y: oy + p.seat.cy })),
    chips: l.placed.map(p => ({ x: ox + p.chip.cx, y: oy + p.chip.cy })),
    fits: !l.overlaps && l.halfSpan,
  };
}

// Where the board, the pot and your bet pile sit on a table of height tableH (the
// layout zones in PokerTable.jsx are for 220px; a taller table moves them down to
// stay centred). cardH: the board cards' height (Card sm 52, md 70).
export const BOARD_CARD_H = { sm: 52, md: 70, lg: 96 };
export function feltSpots(tableH, cardH = BOARD_CARD_H.sm) {
  const shift = (tableH - TABLE_H) / 2;
  const extra = Math.max(0, (cardH - BOARD_CARD_H.sm) / 2);
  const potTop = 118 + shift + extra;
  return {
    boardTop: 52 + shift - extra,
    potTop,
    potFromCentre: potTop + 13 - (tableH - 40) / 2,  // pot pill centre below the felt's centre
    heroBetFromCentre: (tableH - 40) / 2 - 14 - 12,  // your bet pile (bottom 14) below the centre
  };
}

// Board cards: the bigger size once the table is tall enough for them. A computer
// screen (big) steps up sooner, so the board stays easy to read (the whole table
// is drawn larger there, SceneScale, so md already reads as a big card).
export const boardCardSize = (tableH, big = false) => (tableH >= (big ? 240 : 280) ? 'md' : 'sm');
