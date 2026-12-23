// Where a chat bubble goes beside a player's avatar (friends/TableChat.jsx).
// Pure geometry: rects are { left, top, right, bottom } in screen pixels.

const GAP = 8;
export const BANNER_W = 240;   // a bubble with no room by its seat shows across the top, with the name
export const BANNER_H = 42;
const area = (a, b) => Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left)) * Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));

/**
 * The best spot for a w × h bubble from the avatar rect a (pure, so it's tested
 * in Node). It tries, in order: above the avatar (centred, then shifted either
 * way), beside it, below it, then the same around the whole seat (seat: the
 * seat's rect, avatar and cards), and last a banner slot across the top of the
 * table (side 'banner', BANNER_W wide, with the sender's name). Each spot is
 * kept on screen and under the header (minTop). The first spot that covers
 * nothing in hard (cards, the action bar, other bubbles) and nothing in soft
 * (chip counts) wins; otherwise the one that covers least, hard counting far
 * more. Returns { left, top, side, tail, score, w, h } (tail: where the
 * pointer sits along the bubble's edge, in px).
 */
export function placeBubble(a, w, h, { vw, vh, minTop = 0, hard = [], soft = [], seat = null }) {
  const cx = (a.left + a.right) / 2, cy = (a.top + a.bottom) / 2;
  const around = (b) => [
    { side: 'top', left: cx - w / 2, top: b.top - GAP - h },
    { side: 'top', left: cx - 18, top: b.top - GAP - h },
    { side: 'top', left: cx - w + 18, top: b.top - GAP - h },
    { side: 'right', left: b.right + GAP, top: cy - h / 2 },
    { side: 'left', left: b.left - GAP - w, top: cy - h / 2 },
    { side: 'bottom', left: cx - w / 2, top: b.bottom + GAP },
  ];
  const bw = Math.min(BANNER_W, vw - 16);
  const raw = [
    ...around(a),
    ...(seat ? around(seat) : []),
    ...[0, 1, 2].map(k => ({ side: 'banner', left: (vw - bw) / 2, top: minTop + 6 + k * (BANNER_H + 4), w: bw, h: BANNER_H })),
  ];
  let best = null;
  for (const c of raw) {
    const cw = c.w ?? w, ch = c.h ?? h;
    const left = Math.min(Math.max(4, c.left), vw - cw - 4);
    const top = Math.min(Math.max(minTop + 4, c.top), vh - ch - 4);
    const r = { left, top, right: left + cw, bottom: top + ch };
    let hardHit = c.side === 'banner' ? 0 : area(r, a);   // a spot pushed back onto the screen may land on the avatar
    for (const o of hard) hardHit += area(r, o);
    let score = hardHit * 10;
    for (const o of soft) score += area(r, o);
    // A banner is the last resort: it says less clearly who spoke.
    if (c.side === 'banner') score += 1;
    const tail = c.side === 'top' || c.side === 'bottom'
      ? Math.min(Math.max(10, cx - left), cw - 10)
      : Math.min(Math.max(8, cy - top), ch - 8);
    const spot = { left, top, side: c.side, tail, score, hardHit, w: cw, h: ch };
    if (score === 0) return spot;
    if (!best || score < best.score) best = spot;
  }
  return best;
}
