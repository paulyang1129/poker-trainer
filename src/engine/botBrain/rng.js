// Seeded random numbers for the bot brain. Every random choice a bot makes goes
// through one of these, so a test can pass a seed and get the same decisions.

// mulberry32: small, fast, good enough for games. Returns a function → [0, 1).
export function seededRng(seed = 1) {
  let a = (seed >>> 0) || 1;
  return function rng() {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const defaultRng = () => Math.random();

// Normal-ish noise (sum of three uniforms), mean 0, sd ≈ sd.
export function gauss(rng, sd = 1) {
  return (rng() + rng() + rng() - 1.5) * 2 * sd;
}

export const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));

// Smooth step used for "mixed" decisions near a threshold: x well above the
// edge → ~1, well below → ~0, right at the edge → 0.5. width sets how blurry.
export function sigmoid(x, width = 0.05) {
  return 1 / (1 + Math.exp(-x / Math.max(1e-6, width)));
}

// Pick an index from weights (all ≥ 0).
export function weightedPick(rng, weights) {
  const total = weights.reduce((s, w) => s + Math.max(0, w), 0);
  if (total <= 0) return 0;
  let r = rng() * total;
  for (let i = 0; i < weights.length; i++) {
    r -= Math.max(0, weights[i]);
    if (r < 0) return i;
  }
  return weights.length - 1;
}
