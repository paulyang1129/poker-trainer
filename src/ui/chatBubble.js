// Where a chat bubble goes beside a player's avatar (friends/TableChat.jsx).
// Pure geometry: rects are { left, top, right, bottom } in screen pixels.

const GAP = 8;
const SEAT_COST = 600;     // px² of chip count it would rather cover than move off the avatar
const BANNER_COST = 5000;
export const BANNER_W = 220;   // a bubble with no room by its seat shows wherever there is room, with the name
export const BANNER_H = 42;
const area = (a, b) => Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left)) * Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));

/**
 * The best spot for a w × h bubble from the avatar rect a (pure, so it's tested
 * in Node). It tries, in order: above the avatar (centred, then shifted either
 * way), beside it, below it, then the same around the whole seat (seat: the
 * seat's rect, avatar and cards), and last a banner (side 'banner', BANNER_W
 * wide, with the sender's name) at the nearest clear place on the screen. Each spot is
 * kept on screen and under the header (minTop). A spot that covers anything in
 * hard (cards, the action bar, other bubbles) loses to every spot that doesn't.
 * Among the rest, soft (chip counts) covered counts against a spot, and so does
 * being away from the avatar (SEAT_COST around the seat, BANNER_COST for the
 * banner): a chip count half hidden for a few seconds beats a bubble that no
 * longer looks like it came from that player. If nothing is clear anywhere,
 * the spot that covers least comes back with hardHit > 0 (the screen hides it).
 * Returns { left, top, side, tail, score, w, h } (tail: where the
 * pointer sits along the bubble's edge, in px).
 */
export function placeBubble(a, w, h, { vw, vh, minTop = 0, hard = [], soft = [], seat = null }) {
  const cx = (a.left + a.right) / 2, cy = (a.top + a.bottom) / 2;
  const around = (b, cost) => [
    { side: 'top', left: cx - w / 2, top: b.top - GAP - h },
    { side: 'top', left: cx - 18, top: b.top - GAP - h },
    { side: 'top', left: cx - w + 18, top: b.top - GAP - h },
    { side: 'right', left: b.right + GAP, top: cy - h / 2 },
    { side: 'left', left: b.left - GAP - w, top: cy - h / 2 },
    { side: 'bottom', left: cx - w / 2, top: b.bottom + GAP },
  ].map(c => ({ ...c, cost }));
  const bw = Math.min(BANNER_W, vw - 16);
  const raw = [
    ...around(a, 0),
    ...(seat ? around(seat, SEAT_COST) : []),
  ];
  // Banners: a coarse sweep of the screen, nearest the avatar first.
  for (let top = minTop + 4; top <= vh - BANNER_H - 4; top += 16) {
    for (let left = 4; left <= vw - bw - 4; left += 16) {
      const d = Math.hypot(left + bw / 2 - cx, top + BANNER_H / 2 - cy);
      raw.push({ side: 'banner', left, top, w: bw, h: BANNER_H, cost: BANNER_COST + Math.round(d) });
    }
  }
  let best = null;
  for (const c of raw) {
    const cw = c.w ?? w, ch = c.h ?? h;
    const left = Math.min(Math.max(4, c.left), vw - cw - 4);
    const top = Math.min(Math.max(minTop + 4, c.top), vh - ch - 4);
    const r = { left, top, right: left + cw, bottom: top + ch };
    let hardHit = c.side === 'banner' ? 0 : area(r, a);   // a spot pushed back onto the screen may land on the avatar
    for (const o of hard) hardHit += area(r, o);
    let score = c.cost;
    for (const o of soft) score += area(r, o);
    const tail = c.side === 'top' || c.side === 'bottom'
      ? Math.min(Math.max(10, cx - left), cw - 10)
      : Math.min(Math.max(8, cy - top), ch - 8);
    const spot = { left, top, side: c.side, tail, score, hardHit, w: cw, h: ch };
    if (hardHit === 0 && score === 0) return spot;
    if (!best || hardHit < best.hardHit || (hardHit === best.hardHit && score < best.score)) best = spot;
  }
  return best;
}
