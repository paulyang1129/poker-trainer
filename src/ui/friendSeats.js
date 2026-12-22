// Seat geometry for the Play with friends table (9 seats). Pure data and math,
// no DOM: unit-tested in tests/unit/friend-seats.test.mjs.
//
// Spots go clockwise from the bottom middle, where you sit. Each position is
// { fx, dx, fy, dy }: left = fx × width + dx px, top = fy × height + dy px, of
// the felt's container (FRIEND_TABLE_H tall). On a phone the board fills the
// middle of the felt, so the bets of the side seats sit above or below it
// rather than on a straight line to the centre.

export const FRIEND_TABLE_H = { phone: 440, wide: 460 };
export const FRIEND_SEAT_W = 76;          // a seat's name plate width (px)

export const FRIEND_SEAT_SPOTS = [
  { fx: 0.5, dx: 0, fy: 1, dy: -40 },     // 0 you, bottom middle
  { fx: 0.25, dx: 0, fy: 1, dy: -66 },    // 1 bottom left
  { fx: 0, dx: 42, fy: 0.6, dy: 0 },      // 2 left, low
  { fx: 0, dx: 42, fy: 0.3, dy: 0 },      // 3 left, high
  { fx: 0.32, dx: 0, fy: 0, dy: 40 },     // 4 top left
  { fx: 0.68, dx: 0, fy: 0, dy: 40 },     // 5 top right
  { fx: 1, dx: -42, fy: 0.3, dy: 0 },     // 6 right, high
  { fx: 1, dx: -42, fy: 0.6, dy: 0 },     // 7 right, low
  { fx: 0.75, dx: 0, fy: 1, dy: -66 },    // 8 bottom right
];

// Where each seat's bet sits on the felt.
export const FRIEND_BET_SPOTS = [
  { fx: 0.5, dx: 0, fy: 1, dy: -100 },
  { fx: 0.39, dx: 0, fy: 1, dy: -125 },
  { fx: 0.33, dx: 0, fy: 0.64, dy: 0 },
  { fx: 0.34, dx: 0, fy: 0.32, dy: 0 },
  { fx: 0.39, dx: 0, fy: 0.23, dy: 0 },
  { fx: 0.61, dx: 0, fy: 0.23, dy: 0 },
  { fx: 0.66, dx: 0, fy: 0.32, dy: 0 },
  { fx: 0.67, dx: 0, fy: 0.64, dy: 0 },
  { fx: 0.61, dx: 0, fy: 1, dy: -125 },
];

// Which side of the avatar the small face-down cards go (toward the middle).
export const FRIEND_MINI_LEFT = [false, false, false, false, false, true, true, true, true];

// Where a player's face-up cards go at a showdown: above the seat for the
// bottom and low side seats, beside the avatar for the others, so no two
// players' cards cover each other or the board.
export const FRIEND_SHOW_SIDE = [null, 'up', 'up', 'right', 'left', 'right', 'left', 'up', 'up'];

// Showdown cards are 'sm' cards drawn at this scale.
export const FRIEND_SHOW_SCALE = 0.8;

export function spotCss({ fx, dx, fy, dy }) {
  const part = (f, d) => (d ? `calc(${f * 100}% ${d < 0 ? '-' : '+'} ${Math.abs(d)}px)` : `${f * 100}%`);
  return { left: part(fx, dx), top: part(fy, dy) };
}

export function spotPx({ fx, dx, fy, dy }, w, h) {
  return { x: fx * w + dx, y: fy * h + dy };
}
