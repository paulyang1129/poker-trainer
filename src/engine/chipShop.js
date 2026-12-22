// The chip shop: free play-money packages for the Bots tab bank. No real money,
// no payments. Each package is one level's minimum buy-in (Beginner 100K,
// Casual 500K, Regulars 2M) and can be claimed again after its wait, so the
// shop keeps you playing without handing out the top levels: Sharks (10M) and
// Pros (50M) still have to be won at the table. Below the refill line the shop
// also tops the bank back up to 1M for free, any time (what + Chips used to do).
// Pure data and helpers: no React or browser APIs.
import { BOT_LEVELS, minBuyIn } from './botLevels.js';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

export const REFILL_TO = 1_000_000;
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

// When a package can be claimed again (0 = now). claims: { [packageId]: timestamp }.
export function nextClaimAt(pkg, claims = {}) {
  const last = claims[pkg.id];
  return Number.isFinite(last) ? last + pkg.waitMs : 0;
}

export function canClaim(pkg, claims, now) {
  return now >= nextClaimAt(pkg, claims);
}

// Claim a package: the new bank and claims, or null while it's still waiting.
export function claimPackage(bank, pkg, claims, now) {
  if (!canClaim(pkg, claims, now)) return null;
  return { bank: bank + pkg.chips, claims: { ...claims, [pkg.id]: now } };
}

// Chips the free refill adds (0 at or above the refill line).
export function refillAmount(bank) {
  return Math.max(0, REFILL_TO - bank);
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
export function shortAmount(n) {
  const units = [[1e12, 'T'], [1e9, 'B'], [1e6, 'M'], [1e3, 'K']];
  for (const [v, u] of units) if (n >= v) return `${+(n / v).toFixed(2)}${u}`;
  return String(n);
}
