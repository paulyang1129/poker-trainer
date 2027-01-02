// Table sounds: chips on a bet, a pot raked in, cards snapped onto the felt, a
// fold, a check knock, a soft chime for your turn. Made from numbers in
// soundSynth.js (no sound files to load, so they work offline in the native
// shells too) and played with Web Audio. Each follows the Settings sheet (sound
// on/off, volume) and plays nothing in a browser without Web Audio. haptic()
// buzzes a phone briefly where the browser allows it.
import { getSettings } from './settings.js';
import { renderSound, SOUND_NAMES } from './soundSynth.js';
import { isNativeApp } from '../platform/native.js';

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

// Each sound has a few versions, rendered the first time it plays, so the same
// bet twice in a row doesn't sound copied.
const VARIANTS = 4;
const buffers = {};
function bufferFor(ac, name) {
  const list = buffers[name] || (buffers[name] = []);
  const v = Math.floor(Math.random() * VARIANTS);
  if (!list[v]) {
    const samples = renderSound(name, ac.sampleRate, v);
    const buf = ac.createBuffer(1, samples.length, ac.sampleRate);
    buf.getChannelData(0).set(samples);
    list[v] = buf;
  }
  return list[v];
}

export const SOUNDS = Object.fromEntries(SOUND_NAMES.map(n => [n, true]));

// Sounds that count as one for the gap below (a flop and a single card landing
// together are one card sound).
const GROUP = { deal: 'cards', deal2: 'cards', flop: 'cards' };
// The same sound twice inside this gap plays once (a whole flop is one deal sound,
// several bets landing together one chip sound).
const GAP_MS = 140;
const lastPlayed = {};

// Play a sound by name if sounds are on. Never throws.
export function playSound(name) {
  const s = getSettings();
  if (!s.sound || !(s.volume > 0) || !SOUNDS[name]) return false;
  const key = GROUP[name] || name;
  const now = Date.now();
  if (lastPlayed[key] && now - lastPlayed[key] < GAP_MS) return false;
  lastPlayed[key] = now;
  const ac = audio();
  if (!ac) return false;
  try {
    if (ac.state === 'suspended') ac.resume().catch(() => {});
    const src = ac.createBufferSource();
    src.buffer = bufferFor(ac, name);
    const out = ac.createGain();
    out.gain.value = 0.8 * s.volume;
    src.connect(out).connect(ac.destination);
    src.start();
    return true;
  } catch { return false; }
}

// A short buzz (your turn) on phones that allow it, if haptics are on. In the
// iPhone and Android app it's a light tap from the phone's own haptics
// (@capacitor/haptics; iPhones ignore navigator.vibrate).
let nativeHaptics = null;
export function haptic(ms = 18) {
  if (!getSettings().haptics) return false;
  if (isNativeApp()) {
    nativeHaptics ||= import('@capacitor/haptics').catch(() => null);
    nativeHaptics.then(m => m?.Haptics.impact({ style: m.ImpactStyle.Light })).catch(() => {});
    return true;
  }
  try { return !!navigator.vibrate?.(ms); } catch { return false; }
}

// The sound and buzz for your turn.
export function yourTurnCue() { playSound('turn'); haptic(); }
