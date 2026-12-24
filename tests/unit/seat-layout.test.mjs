// Unit checks for src/ui/seatLayout.js — run with: node tests/unit/seat-layout.test.mjs
// For every bot count (1–5) and a range of column widths (phone to desktop):
//   - no seat box touches the table (rounded rectangle) or its rail gap
//   - no two seats overlap
//   - every seat stays inside the column
//   - padTop covers the highest seat
//   - each bet-chip spot is inside the felt and on the same ray as its seat
import { fitSeatLayout, SEAT_SIZES, SEAT_GAPS, TABLE_RADIUS, EDGE_PAD, DESK_TABLE_MAX_W, DESK_TABLE_HS, DESK_MIN_SHARE, DESK_SEAT_PAD, DESK_TABLE_ASPECT } from '../../src/ui/seatLayout.js';

let passed = 0, failed = 0;
const check = (ok, msg) => { if (ok) passed++; else { failed++; console.log(`  ✗ ${msg}`); } };

function insideRoundedRect(x, y, w, h, r, grow = 0) {
  // point (from table top-left) inside the rounded rect grown by `grow`
  const cx = Math.abs(x - w / 2), cy = Math.abs(y - h / 2);
  const ihw = w / 2 - r, ihh = h / 2 - r;
  const dx = Math.max(0, cx - ihw), dy = Math.max(0, cy - ihh);
  return Math.hypot(dx, dy) <= r + grow;
}

function boxHitsRoundedRect(bx, by, hw, hh, w, h, r, grow) {
  // closest point of the box to the inner rect, measured against r + grow
  const cx = Math.abs(bx - w / 2), cy = Math.abs(by - h / 2);
  const ihw = w / 2 - r, ihh = h / 2 - r;
  const dx = Math.max(0, cx - hw - ihw), dy = Math.max(0, cy - hh - ihh);
  return Math.hypot(dx, dy) < r + grow - 0.01;
}

for (const containerW of [320, 340, 355, 380, 414, 480, 553, 640]) {
  for (let n = 1; n <= 5; n++) {
    const L = fitSeatLayout({ containerW, botCount: n });
    const size = (i) => SEAT_SIZES[L.variants[i]];
    const r = Math.min(TABLE_RADIUS, L.tableH / 2, L.tableW / 2);
    const tag = `${containerW}px/${n} bots (${L.variant}, table ${L.tableW})`;
    check(L.seats.length === n && L.chips.length === n, `${tag}: one seat and one chip spot per bot`);
    check(L.tableW <= containerW, `${tag}: table fits the column`);
    const left = (containerW - L.tableW) / 2; // table is centred in the column
    L.seats.forEach((p, i) => {
      const { w: sw, h: sh } = size(i);
      check(!boxHitsRoundedRect(p.x, p.y, sw / 2, sh / 2, L.tableW, L.tableH, r, SEAT_GAPS[L.variants[i]] - 0.5),
        `${tag}: seat ${i} clears the rail`);
      if (containerW >= 350) {
        check(left + p.x - sw / 2 >= EDGE_PAD - 0.5 && left + p.x + sw / 2 <= containerW - EDGE_PAD + 0.5,
          `${tag}: seat ${i} inside the column (x ${Math.round(left + p.x - sw / 2)}..${Math.round(left + p.x + sw / 2)})`);
      }
      check(p.y - sh / 2 >= -L.padTop, `${tag}: padTop covers seat ${i}`);
      for (let j = 0; j < i; j++) {
        const q = L.seats[j];
        check(!(Math.abs(p.x - q.x) < (sw + size(j).w) / 2 && Math.abs(p.y - q.y) < (sh + size(j).h) / 2), `${tag}: seats ${j} and ${i} don't overlap`);
      }
      const c = L.chips[i];
      check(insideRoundedRect(c.x, c.y, L.tableW, L.tableH, r, -10), `${tag}: chip ${i} on the felt`);
      const ax = p.x - L.tableW / 2, ay = p.y - L.tableH / 2;
      const bx = c.x - L.tableW / 2, by = c.y - L.tableH / 2;
      const cross = Math.abs(ax * by - ay * bx) / (Math.hypot(ax, ay) * Math.hypot(bx, by));
      check(cross < 1e-6 && ax * bx + ay * by > 0, `${tag}: chip ${i} on the same ray as its seat`);
    });
  }
}

// Computer screens: the table is an oval (round ends, radius half its height) no
// wider than DESK_TABLE_ASPECT x its height, however wide the page, and the seats
// still clear the rail and each other (Bots 1–5, Friends up to 8 others).
for (const [containerW, availH] of [[1232, 420], [1232, 520], [1392, 560], [1392, 700], [1872, 760]]) {
  for (const n of [1, 3, 5, 8]) {
    const L = fitSeatLayout({
      containerW, botCount: n, availH, heroH: 150, heroHalfW: 90,
      maxTableW: DESK_TABLE_MAX_W, tableHs: DESK_TABLE_HS, minShare: DESK_MIN_SHARE, seatPad: DESK_SEAT_PAD,
      maxAspect: DESK_TABLE_ASPECT, roundEnds: true, bigCards: true,
    });
    const tag = `desk ${containerW}x${availH}/${n} (table ${L.tableW}x${L.tableH})`;
    check(L.tableW <= L.tableH * DESK_TABLE_ASPECT + 0.5, `${tag}: no wider than ${DESK_TABLE_ASPECT}x its height`);
    check(L.radius === L.tableH / 2, `${tag}: round ends`);
    check(L.boardSize === (L.tableH >= 300 ? 'lg' : L.tableH >= 240 ? 'md' : 'sm'), `${tag}: bigger board cards (${L.boardSize})`);
    L.seats.forEach((p, i) => {
      const sz = SEAT_SIZES[L.variants[i]];
      check(!boxHitsRoundedRect(p.x, p.y, sz.w / 2, sz.h / 2, L.tableW, L.tableH, L.radius, SEAT_GAPS[L.variants[i]] - 0.5), `${tag}: seat ${i} clears the rail`);
      for (let j = 0; j < i; j++) {
        const q = L.seats[j], qs = SEAT_SIZES[L.variants[j]];
        check(!(Math.abs(p.x - q.x) < (sz.w + qs.w) / 2 && Math.abs(p.y - q.y) < (sz.h + qs.h) / 2), `${tag}: seats ${j} and ${i} don't overlap`);
      }
      check(insideRoundedRect(L.chips[i].x, L.chips[i].y, L.tableW, L.tableH, L.radius, -10), `${tag}: chip ${i} on the felt`);
    });
  }
}

console.log(`${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
