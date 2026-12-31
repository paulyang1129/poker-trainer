// Table sounds, made on the fly with Web Audio (no sound files to load, so
// they work offline in the native shells too): a card dealt, chips into the
// pot, a check, your turn, a win. Quiet and short. Each follows the Settings
// sheet (sound on/off, volume) and plays nothing in a browser without Web
// Audio. haptic() buzzes a phone briefly where the browser allows it.
import { getSettings } from './settings.js';

let ctx = null;
function audio() {
  if (ctx) return ctx;
  try {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    ctx = new AC();
  } catch { ctx = null; }
  return ctx;
}

// A short tone: frequency (Hz), length (s), start offset (s), wave, loudness.
function tone(ac, out, { f, len = 0.08, at = 0, type = 'sine', gain = 1, slide = 0 }) {
  const t0 = ac.currentTime + at;
  const o = ac.createOscillator();
  const g = ac.createGain();
  o.type = type;
  o.frequency.setValueAtTime(f, t0);
  if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(40, f + slide), t0 + len);
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(gain, t0 + 0.005);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + len);
  o.connect(g).connect(out);
  o.start(t0);
  o.stop(t0 + len + 0.02);
}

// A burst of soft noise (a card sliding).
function noise(ac, out, { len = 0.06, at = 0, gain = 0.6, hz = 2400 }) {
  const t0 = ac.currentTime + at;
  const buf = ac.createBuffer(1, Math.max(1, Math.floor(ac.sampleRate * len)), ac.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length);
  const src = ac.createBufferSource();
  src.buffer = buf;
  const filt = ac.createBiquadFilter();
  filt.type = 'bandpass';
  filt.frequency.value = hz;
  const g = ac.createGain();
  g.gain.value = gain;
  src.connect(filt).connect(g).connect(out);
  src.start(t0);
}

export const SOUNDS = {
  deal:  (ac, o) => noise(ac, o, { len: 0.05, gain: 0.5, hz: 3200 }),
  chips: (ac, o) => { tone(ac, o, { f: 2200, len: 0.04, type: 'triangle', gain: 0.35 }); tone(ac, o, { f: 2600, len: 0.04, at: 0.045, type: 'triangle', gain: 0.3 }); },
  check: (ac, o) => { tone(ac, o, { f: 180, len: 0.06, type: 'sine', gain: 0.7, slide: -60 }); tone(ac, o, { f: 180, len: 0.06, at: 0.09, type: 'sine', gain: 0.6, slide: -60 }); },
  fold:  (ac, o) => noise(ac, o, { len: 0.09, gain: 0.35, hz: 1400 }),
  turn:  (ac, o) => { tone(ac, o, { f: 660, len: 0.12, gain: 0.35 }); tone(ac, o, { f: 880, len: 0.16, at: 0.11, gain: 0.35 }); },
  win:   (ac, o) => { [523, 659, 784, 1047].forEach((f, i) => tone(ac, o, { f, len: 0.18, at: i * 0.08, type: 'triangle', gain: 0.3 })); },
};

// The same sound twice inside this gap plays once (a whole flop is one deal sound,
// several bets landing together one chip sound).
const GAP_MS = 140;
const lastPlayed = {};

// Play a sound by name if sounds are on. Never throws.
export function playSound(name) {
  const s = getSettings();
  if (!s.sound || !(s.volume > 0) || !SOUNDS[name]) return false;
  const now = Date.now();
  if (lastPlayed[name] && now - lastPlayed[name] < GAP_MS) return false;
  lastPlayed[name] = now;
  const ac = audio();
  if (!ac) return false;
  try {
    if (ac.state === 'suspended') ac.resume().catch(() => {});
    const out = ac.createGain();
    out.gain.value = 0.5 * s.volume;
    out.connect(ac.destination);
    SOUNDS[name](ac, out);
    return true;
  } catch { return false; }
}

// A short buzz (your turn) on phones that allow it, if haptics are on.
export function haptic(ms = 18) {
  if (!getSettings().haptics) return false;
  try { return !!navigator.vibrate?.(ms); } catch { return false; }
}

// The sound and buzz for your turn.
export function yourTurnCue() { playSound('turn'); haptic(); }
