// Unit checks for src/ui/friendSeats.js — run with: node tests/unit/friend-seats.test.mjs
// For phone and desktop widths of the Friends table (9 seats), with boxes a
// little larger than the real elements:
//   - no two seats overlap, and none leaves the container
//   - no seat or bet covers the board (5 cards plus the pot line)
//   - no bet covers a seat or another bet
//   - at a showdown, no player's face-up cards cover another seat, other cards or the board
import {
  FRIEND_SEAT_SPOTS, FRIEND_BET_SPOTS, FRIEND_SHOW_SIDE, FRIEND_SHOW_SCALE, FRIEND_TABLE_H, FRIEND_SEAT_W, spotPx, spotCss,
} from '../../src/ui/friendSeats.js';

let passed = 0, failed = 0;
const check = (ok, msg) => { if (ok) passed++; else { failed++; console.log(`  ✗ ${msg}`); } };
const overlap = (a, b) => Math.abs(a.x - b.x) < a.hw + b.hw && Math.abs(a.y - b.y) < a.hh + b.hh;

const SEAT_HAND_H = 80;   // last-action tag + avatar + name plate
const SEAT_SHOW_H = 66;   // at a result the tag is gone
const AVATAR = 36;
const CARD_W = 36 * FRIEND_SHOW_SCALE, CARD_H = 52 * FRIEND_SHOW_SCALE, PAIR_W = CARD_W * 2 + 2;
const BET = { hw: 35, hh: 9 };  // "100,000" with its chip

check(FRIEND_SEAT_SPOTS.length === 9 && FRIEND_BET_SPOTS.length === 9 && FRIEND_SHOW_SIDE.length === 9, 'nine of everything');
check(spotCss({ fx: 1, dx: -42, fy: 0.3, dy: 0 }).left === 'calc(100% - 42px)', 'css for an offset spot');
check(spotCss({ fx: 0.5, dx: 0, fy: 1, dy: -40 }).top === 'calc(100% - 40px)', 'css for a bottom spot');

// Container widths: 380px and 390px phones, a 440px phone (wide cards), desktop (max-w-xl).
for (const [w, wide] of [[356, false], [366, false], [416, true], [552, true]]) {
  const h = wide ? FRIEND_TABLE_H.wide : FRIEND_TABLE_H.phone;
  const boardW = wide ? 5 * 48 + 16 : 5 * 36 + 16;
  const board = { x: w / 2, y: h / 2, hw: boardW / 2, hh: 36 };
  const seats = FRIEND_SEAT_SPOTS.map(s => ({ ...spotPx(s, w, h), hw: FRIEND_SEAT_W / 2, hh: SEAT_HAND_H / 2 }));
  const bets = FRIEND_BET_SPOTS.map(s => ({ ...spotPx(s, w, h), ...BET }));
  const tag = `${w}px`;

  seats.forEach((a, i) => {
    check(a.x - a.hw >= 0 && a.x + a.hw <= w && a.y - a.hh >= 0 && a.y + a.hh <= h, `${tag} seat ${i} inside the container`);
    check(!overlap(a, board), `${tag} seat ${i} clear of the board`);
    seats.slice(0, i).forEach((b, j) => check(!overlap(a, b), `${tag} seats ${j} and ${i} overlap`));
  });
  bets.forEach((a, i) => {
    check(!overlap(a, board), `${tag} bet ${i} clear of the board`);
    seats.forEach((s, j) => check(!overlap(a, s), `${tag} bet ${i} clear of seat ${j}`));
    bets.slice(0, i).forEach((b, j) => check(!overlap(a, b), `${tag} bets ${j} and ${i} overlap`));
  });

  // Showdown: seats lose the tag; cards go where FRIEND_SHOW_SIDE says.
  const show = FRIEND_SEAT_SPOTS.map(s => ({ ...spotPx(s, w, h), hw: FRIEND_SEAT_W / 2, hh: SEAT_SHOW_H / 2 }));
  const cards = show.map((s, i) => {
    const side = FRIEND_SHOW_SIDE[i];
    const avatarY = s.y - SEAT_SHOW_H / 2 + AVATAR / 2;
    const box = { hw: PAIR_W / 2, hh: CARD_H / 2 };
    if (side === 'up') return { ...box, x: s.x, y: s.y - SEAT_SHOW_H / 2 - 2 - CARD_H / 2 };
    if (side === 'right') return { ...box, x: s.x + AVATAR / 2 + 2 + PAIR_W / 2, y: avatarY };
    if (side === 'left') return { ...box, x: s.x - AVATAR / 2 - 2 - PAIR_W / 2, y: avatarY };
    return null;
  });
  cards.forEach((c, i) => {
    if (!c) return;
    check(c.x - c.hw >= 0 && c.x + c.hw <= w && c.y - c.hh >= 0, `${tag} seat ${i}'s cards inside the container`);
    check(!overlap(c, board), `${tag} seat ${i}'s cards clear of the board`);
    show.forEach((s, j) => { if (j !== i) check(!overlap(c, s), `${tag} seat ${i}'s cards clear of seat ${j}`); });
    cards.slice(0, i).forEach((d, j) => { if (d) check(!overlap(c, d), `${tag} cards of seats ${j} and ${i} overlap`); });
  });
}

console.log(`friend-seats: ${passed} passed${failed ? `, ${failed} failed` : ''}`);
if (failed) process.exit(1);
