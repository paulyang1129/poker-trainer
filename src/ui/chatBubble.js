// Where a chat bubble goes beside a player's avatar (friends/TableChat.jsx).
// Pure geometry: rects are { left, top, right, bottom } in screen pixels.

const GAP = 8;
const area = (a, b) => Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left)) * Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));

/**
 * The best spot for a w × h bubble next to the anchor rect a (pure, so it's
 * tested in Node): above, below, to either side, or above shifted either way,
 * kept on screen and under the header, scored by how much it covers. The first
 * spot that covers nothing wins. Returns { left, top, side, tail } (tail: where
 * the pointer sits along the bubble's edge, in px).
 */
export function placeBubble(a, w, h, { vw, vh, minTop = 0, hard = [], soft = [] }) {
  const cx = (a.left + a.right) / 2, cy = (a.top + a.bottom) / 2;
  const raw = [
    { side: 'top', left: cx - w / 2, top: a.top - GAP - h },
    { side: 'top', left: cx - 18, top: a.top - GAP - h },
    { side: 'top', left: cx - w + 18, top: a.top - GAP - h },
    { side: 'right', left: a.right + GAP, top: cy - h / 2 },
    { side: 'left', left: a.left - GAP - w, top: cy - h / 2 },
    { side: 'bottom', left: cx - w / 2, top: a.bottom + GAP },
  ];
  let best = null;
  for (const c of raw) {
    const left = Math.min(Math.max(4, c.left), vw - w - 4);
    const top = Math.min(Math.max(minTop + 4, c.top), vh - h - 4);
    const r = { left, top, right: left + w, bottom: top + h };
    // A spot pushed back onto the screen may land on the avatar itself: count that too.
    let score = area(r, a) * 2;
    for (const o of hard) score += area(r, o) * 10;
    for (const o of soft) score += area(r, o);
    const tail = c.side === 'top' || c.side === 'bottom'
      ? Math.min(Math.max(10, cx - left), w - 10)
      : Math.min(Math.max(8, cy - top), h - 8);
    const spot = { left, top, side: c.side, tail, score };
    if (score === 0) return spot;
    if (!best || score < best.score) best = spot;
  }
  return best;
}
