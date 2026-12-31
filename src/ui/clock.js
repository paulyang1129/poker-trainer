// The time for things that count days (the review queue). Tests can move it
// with the `now` override (a timestamp, or a number of days ahead as 'N d').
import { testOverrides } from '../engine/testOverrides.js';

export function nowMs() {
  const o = testOverrides().now;
  if (Number.isFinite(o)) return o;
  const m = typeof o === 'string' ? /^(\d+)\s*d$/.exec(o) : null;
  return m ? Date.now() + Number(m[1]) * 86_400_000 : Date.now();
}
