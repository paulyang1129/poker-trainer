// The table's sounds, worked out as plain numbers (no window, no Web Audio), so
// they can be tested in Node and still need no sound files in the native shells.
//
// Each sound is built the way the real thing makes noise, not from beeps:
// - a chip hitting a chip is a sharp click that rings for a few hundredths of a
//   second at several high, unevenly spaced pitches (a clay chip's "clack");
//   a bet is a short stack of those, quieter as the chips settle, on a soft
//   thump of felt; a won pot is many of them raked in over a sliding hiss;
// - a card is a short filtered hiss (the card moving) and a dull tap (it
//   landing on the felt); a fold is a longer, softer slide into the muck;
// - a check is two knuckle knocks on a padded rail (low, woody, quick);
// - your turn is one soft two-note chime, the only pitched sound.
// Every sound comes in a few seeded variants so repeats don't sound machine-made.
//
// renderSound(name, sampleRate, variant) → Float32Array of samples (-1..1).

// Small seeded random numbers (mulberry32).
function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const between = (r, lo, hi) => lo + (hi - lo) * r();

// A two-pole filter (the usual "cookbook" biquad), run over a block in place.
function biquad(x, sr, type, f, q = 0.707) {
  const w = 2 * Math.PI * Math.min(f, sr * 0.45) / sr;
  const cos = Math.cos(w), alpha = Math.sin(w) / (2 * q);
  let b0, b1, b2;
  if (type === 'lowpass') { b0 = (1 - cos) / 2; b1 = 1 - cos; b2 = b0; }
  else if (type === 'highpass') { b0 = (1 + cos) / 2; b1 = -(1 + cos); b2 = b0; }
  else { b0 = alpha; b1 = 0; b2 = -alpha; } // bandpass, peak gain 1
  const a0 = 1 + alpha, a1 = -2 * cos, a2 = 1 - alpha;
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < x.length; i++) {
    const y = (b0 * x[i] + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2) / a0;
    x2 = x1; x1 = x[i]; y2 = y1; y1 = y; x[i] = y;
  }
  return x;
}

// A ringing pitch that starts at a hit and dies away (one "mode" of a chip or wood).
function ring(out, sr, { at, f, amp, decay, attack = 0 }) {
  const start = Math.floor(at * sr);
  const len = Math.min(out.length - start, Math.ceil(decay * 7 * sr));
  const ph = 2 * Math.PI * f / sr;
  const att = Math.max(1, Math.floor(attack * sr));
  for (let i = 0; i < len; i++) {
    const rise = i < att ? 0.5 - 0.5 * Math.cos(Math.PI * i / att) : 1;
    out[start + i] += amp * rise * Math.exp(-i / (decay * sr)) * Math.sin(ph * i);
  }
}

// A filtered burst of noise: quick rise, then dies away (a card moving, felt, a tap).
function hiss(out, sr, r, { at, amp, attack, decay, filter, f, q, f2 }) {
  const start = Math.floor(at * sr);
  const len = Math.min(out.length - start, Math.ceil((attack + decay * 6) * sr));
  if (len <= 0) return;
  const x = new Float32Array(len);
  for (let i = 0; i < len; i++) x[i] = r() * 2 - 1;
  biquad(x, sr, filter, f, q);
  if (f2) biquad(x, sr, 'highpass', f2); // a second cut where a band is wanted with a steep low side
  const att = Math.max(1, Math.floor(attack * sr));
  for (let i = 0; i < len; i++) {
    const env = i < att ? 0.5 - 0.5 * Math.cos(Math.PI * i / att) : Math.exp(-(i - att) / (decay * sr));
    out[start + i] += amp * env * x[i];
  }
}

// One chip striking another: a click and a few inharmonic high rings.
function chipClack(out, sr, r, at, amp) {
  const f0 = between(r, 2700, 3700);
  const modes = [[1, 1, 0.020], [1.52, 0.75, 0.015], [2.13, 0.5, 0.011], [2.71, 0.32, 0.008], [3.43, 0.2, 0.006]];
  for (const [ratio, a, d] of modes) {
    ring(out, sr, { at, f: f0 * ratio * between(r, 0.97, 1.03), amp: amp * a * between(r, 0.8, 1.1), decay: d * between(r, 0.8, 1.2) });
  }
  ring(out, sr, { at, f: between(r, 950, 1350), amp: amp * 0.22, decay: 0.009 }); // the chip's body
  hiss(out, sr, r, { at, amp: amp * 1.2, attack: 0.0004, decay: 0.0012, filter: 'bandpass', f: 4500, q: 0.8 }); // the click itself
}

// A soft thud of chips or cards on felt.
function feltThump(out, sr, r, at, amp) {
  hiss(out, sr, r, { at, amp, attack: 0.002, decay: 0.018, filter: 'lowpass', f: 320, q: 0.8 });
}

// A card snapped onto the felt: a short hiss, then the tap of it landing.
function cardSnap(out, sr, r, at, amp) {
  hiss(out, sr, r, { at, amp: amp * 0.55, attack: 0.004, decay: 0.014, filter: 'bandpass', f: between(r, 2400, 3200), q: 0.9 });
  hiss(out, sr, r, { at: at + 0.012, amp: amp * 0.9, attack: 0.0008, decay: 0.006, filter: 'lowpass', f: between(r, 900, 1300), q: 0.9 });
  hiss(out, sr, r, { at: at + 0.012, amp: amp * 0.3, attack: 0.0004, decay: 0.0015, filter: 'bandpass', f: 3800, q: 0.8 });
}

// A knuckle knock on the padded rail (a check).
function knock(out, sr, r, at, amp) {
  // Pitched above 200 Hz and with a woody top, so a phone speaker still plays it.
  ring(out, sr, { at, f: between(r, 240, 280), amp, decay: 0.022, attack: 0.0015 });
  ring(out, sr, { at, f: between(r, 560, 640), amp: amp * 0.6, decay: 0.012, attack: 0.001 });
  ring(out, sr, { at, f: between(r, 1400, 1700), amp: amp * 0.3, decay: 0.005, attack: 0.0006 });
  hiss(out, sr, r, { at, amp: amp * 0.7, attack: 0.0006, decay: 0.004, filter: 'lowpass', f: 2500, q: 0.8 });
}

// A soft chime note: a pure tone with faint bell partials and a gentle start.
function chime(out, sr, at, f, amp) {
  ring(out, sr, { at, f, amp, decay: 0.18, attack: 0.006 });
  ring(out, sr, { at, f: f * 2, amp: amp * 0.12, decay: 0.08, attack: 0.004 });
  ring(out, sr, { at, f: f * 3.01, amp: amp * 0.04, decay: 0.04, attack: 0.003 });
}

// Each sound: its length (s), its loudest sample, where its top is cut (Hz), and how it's made.
const RECIPES = {
  // A bet or call: 3–5 chips dropped on a stack.
  chips: { len: 0.32, peak: 0.55, air: 9000, make(out, sr, r) {
    feltThump(out, sr, r, 0, 0.35);
    const n = 3 + Math.floor(r() * 3);
    let t = between(r, 0.002, 0.006), amp = 1;
    for (let i = 0; i < n; i++) {
      chipClack(out, sr, r, t, amp);
      t += between(r, 0.02, 0.045) + i * 0.006;
      amp *= between(r, 0.55, 0.8);
    }
  } },
  // A pot raked to the winner: chips tumbling in over a slide on the felt.
  win: { len: 0.75, peak: 0.6, air: 9000, make(out, sr, r) {
    hiss(out, sr, r, { at: 0, amp: 0.22, attack: 0.09, decay: 0.12, filter: 'bandpass', f: 1700, q: 0.6 });
    const n = 12 + Math.floor(r() * 6);
    for (let i = 0; i < n; i++) {
      const t = 0.03 + (i / n) * 0.42 + between(r, -0.012, 0.012);
      const swell = Math.sin(Math.PI * Math.min(1, (i + 1) / n));
      chipClack(out, sr, r, Math.max(0, t), (0.35 + 0.5 * swell) * between(r, 0.6, 1));
    }
    chipClack(out, sr, r, 0.5, 0.9);
    chipClack(out, sr, r, 0.5 + between(r, 0.025, 0.04), 0.5);
  } },
  // One card turned or dealt face up.
  deal: { len: 0.12, peak: 0.45, air: 7000, make(out, sr, r) { cardSnap(out, sr, r, 0, 1); } },
  // Two cards (your hand), a beat apart.
  deal2: { len: 0.2, peak: 0.45, air: 7000, make(out, sr, r) { cardSnap(out, sr, r, 0, 1); cardSnap(out, sr, r, between(r, 0.07, 0.085), 0.9); } },
  // The flop: three cards in quick order.
  flop: { len: 0.3, peak: 0.45, air: 7000, make(out, sr, r) {
    let t = 0;
    for (let i = 0; i < 3; i++) { cardSnap(out, sr, r, t, 1 - i * 0.08); t += between(r, 0.065, 0.085); }
  } },
  // A fold: the cards slid into the muck.
  fold: { len: 0.26, peak: 0.35, air: 6000, make(out, sr, r) {
    hiss(out, sr, r, { at: 0, amp: 0.7, attack: 0.025, decay: 0.045, filter: 'bandpass', f: between(r, 2000, 2600), q: 0.7 });
    hiss(out, sr, r, { at: 0.07, amp: 0.45, attack: 0.001, decay: 0.008, filter: 'lowpass', f: 800, q: 0.8 });
  } },
  // A check: two knocks on the table.
  check: { len: 0.32, peak: 0.6, make(out, sr, r) {
    knock(out, sr, r, 0, 1);
    knock(out, sr, r, between(r, 0.11, 0.13), 0.85);
  } },
  // Your turn: a soft two-note chime.
  turn: { len: 0.55, peak: 0.3, make(out, sr) { chime(out, sr, 0, 880, 1); chime(out, sr, 0.11, 1174.66, 0.85); } },
};

export const SOUND_NAMES = Object.keys(RECIPES);

// Render one sound. variant picks one of its seeded versions (same variant, same samples).
export function renderSound(name, sampleRate = 44100, variant = 0) {
  const recipe = RECIPES[name];
  if (!recipe) return null;
  const sr = sampleRate;
  const out = new Float32Array(Math.ceil(recipe.len * sr));
  let seed = 0x9E3779B9 ^ (variant * 7919);
  for (const ch of name) seed = Math.imul(seed ^ ch.charCodeAt(0), 16777619);
  recipe.make(out, sr, rng(seed));
  // Take the harsh top off (no real chip or card hisses at 15 kHz), twice for a steeper cut.
  if (recipe.air) { biquad(out, sr, 'lowpass', recipe.air); biquad(out, sr, 'lowpass', recipe.air); }
  // Loudness: scale to the sound's peak, then fade the last 8 ms so nothing clicks at the end.
  let max = 0;
  for (let i = 0; i < out.length; i++) max = Math.max(max, Math.abs(out[i]));
  const k = max > 0 ? recipe.peak / max : 0;
  const fade = Math.floor(0.008 * sr);
  for (let i = 0; i < out.length; i++) {
    const tail = out.length - i;
    out[i] *= k * (tail < fade ? tail / fade : 1);
  }
  return out;
}
