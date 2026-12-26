// The chip shop: free play-money packages for the Bots tab bank. No real money,
// no payments. Each package is one level's minimum buy-in (Beginner 100K,
// Casual 500K, Regulars 2M) and can be claimed again after its wait, so the
// shop keeps you playing without handing out the top levels: Sharks (10M) and
// Pros (50M) still have to be won at the table. There is no free refill and no
// reset: a busted bank waits for the next package.
// Pure data and helpers: no React or browser APIs.
import { BOT_LEVELS, minBuyIn } from './botLevels.js';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

// The most a code can add at once (keeps the bank a safe whole number).
export const MAX_CODE_GRANT = 1_000_000_000_000;

const WAITS = [HOUR, 4 * HOUR, 24 * HOUR];
export const CHIP_PACKAGES = BOT_LEVELS.slice(0, 3).map((level, i) => ({
  id: level.id,
  chips: minBuyIn(level),
  levelName: level.name,
  chip: level.chip,
  waitMs: WAITS[i],
}));

// A claim saved while the device clock ran ahead is in the future. Each one
// counts as made now (save the result), so a wrong clock never locks a package
// for the clock error on top of its wait. Returns the same object when nothing
// was in the future.
export function settleClaims(claims, now) {
  if (!claims || typeof claims !== 'object') return {};
  let changed = false;
  const out = {};
  for (const [id, t] of Object.entries(claims)) {
    if (Number.isFinite(t) && t > now) { out[id] = now; changed = true; } else out[id] = t;
  }
  return changed ? out : claims;
}

// When a package can be claimed again (0 = now). claims: { [packageId]: timestamp }.
// A future claim time shows as a wait from now (see settleClaims).
export function nextClaimAt(pkg, claims = {}, now = Date.now()) {
  const last = claims?.[pkg.id];
  return Number.isFinite(last) ? Math.min(last, now) + pkg.waitMs : 0;
}

export function canClaim(pkg, claims, now) {
  return now >= nextClaimAt(pkg, claims, now);
}

// Claim a package: the new bank and claims, or null while it's still waiting.
export function claimPackage(bank, pkg, claims, now) {
  if (!canClaim(pkg, claims, now)) return null;
  return { bank: bank + pkg.chips, claims: { ...claims, [pkg.id]: now } };
}

// "45m", "3h 12m", "30s": time left before a package comes back.
export function fmtWait(ms) {
  const s = Math.max(0, Math.ceil(ms / 1000));
  if (s < 60) return `${s}s`;
  const m = Math.ceil(s / 60);
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  const rest = m % 60;
  return rest ? `${h}h ${rest}m` : `${h}h`;
}

// 100K, 2M, 1.5B: short chip amounts for package labels.
// Three figures at most ("195K", "1.2M", "12.5K"), never "1000K": a number
// that rounds up to the next unit moves to it. `up` rounds up instead, for an
// amount still needed, so "Need 196K" is always enough.
export function shortAmount(n, { up = false } = {}) {
  const units = [[1e12, 'T'], [1e9, 'B'], [1e6, 'M'], [1e3, 'K'], [1, '']];
  const round = up ? Math.ceil : Math.round;
  for (let i = 0; i < units.length; i++) {
    const [v, u] = units[i];
    if (n < v && v > 1) continue;
    const x = n / v;
    const step = x >= 100 ? 1 : x >= 10 ? 10 : 100;      // keep three figures
    const r = round(x * step) / step;
    if (r >= 1000 && i > 0) return `${round((n / units[i - 1][0]) * 100) / 100}${units[i - 1][1]}`;
    return u ? `${r}${u}` : String(round(n));
  }
  return String(n);
}
