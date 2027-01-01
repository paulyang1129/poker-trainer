// The Settings sheet's choices (components/settings/SettingsSheet.jsx): how
// cards and amounts look, how fast tables move, coaching and sounds. Saved as
// one object under SETTINGS_KEY (platform/storage.js) and cloud-synced. The
// live copy is ui/settings.js. Pure JS: no React, window or localStorage.

export const SETTINGS_KEY = 'poker-trainer-settings';

export const ANIM_SPEEDS = [
  { id: 'normal', label: 'Normal' },
  { id: 'fast', label: 'Fast' },
  { id: 'off', label: 'Off' },
];

// Trainer difficulty (Basics / Standard / Advanced), see engine/difficulty.js.
export const DIFFICULTIES = ['basics', 'standard', 'advanced'];

// automated: a browser driven by the end-to-end suite. Coaching pauses and
// sounds stay off there unless a test asks for them, so the existing tests
// keep the timings they were written for.
export function defaultSettings({ automated = false } = {}) {
  return {
    fourColor: false,      // free four-color suits on any card design
    bbAmounts: false,      // table amounts in big blinds instead of chips
    animSpeed: 'normal',   // normal | fast | off
    coach: !automated,     // Trainer coach mode: the verdict right after the key decision
    sound: !automated,     // table sounds
    volume: 0.6,           // 0..1
    haptics: true,         // a short buzz on phones at your turn
    difficulty: 'standard',
    reminders: false,      // a once-a-day notice when review spots are due (off until turned on)
    mixed: false,          // Trainer: in close spots either good play counts (shown as how often each is played)
    runItTwice: 'twice',   // Friends tables with run it twice on: 'twice' | 'once' (your own choice)
  };
}

const bool = (v, d) => (typeof v === 'boolean' ? v : d);

// Saved settings can be old, damaged or from a newer app: each field that
// isn't the right shape falls back to its default.
export function normalizeSettings(raw, opts) {
  const d = defaultSettings(opts);
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return d;
  const vol = Number(raw.volume);
  return {
    fourColor: bool(raw.fourColor, d.fourColor),
    bbAmounts: bool(raw.bbAmounts, d.bbAmounts),
    animSpeed: ANIM_SPEEDS.some(s => s.id === raw.animSpeed) ? raw.animSpeed : d.animSpeed,
    coach: bool(raw.coach, d.coach),
    sound: bool(raw.sound, d.sound),
    volume: Number.isFinite(vol) ? Math.min(1, Math.max(0, vol)) : d.volume,
    haptics: bool(raw.haptics, d.haptics),
    difficulty: DIFFICULTIES.includes(raw.difficulty) ? raw.difficulty : d.difficulty,
    reminders: bool(raw.reminders, d.reminders),
    mixed: bool(raw.mixed, d.mixed),
    runItTwice: raw.runItTwice === 'once' ? 'once' : 'twice',
  };
}

// How much the tables' pauses (bot actions, the result before the next hand)
// are scaled: Fast halves them, Off (no animations) shortens them further.
export function speedFactor(settings) {
  const s = settings?.animSpeed;
  return s === 'fast' ? 0.5 : s === 'off' ? 0.35 : 1;
}

// Table amounts: chips as money ($1,500) or, with bbAmounts on and a big
// blind known, big blinds ("1.5 BB", "12 BB", "150 BB").
export function formatTableAmount(n, { bb = 0, inBB = false } = {}) {
  const v = Math.round(n || 0);
  if (inBB && bb > 0) {
    const x = v / bb;
    const a = Math.abs(x);
    const s = a >= 100 ? String(Math.round(a)) : a >= 10 ? String(+a.toFixed(1)) : String(+a.toFixed(2));
    return `${x < 0 ? '−' : ''}${s} BB`;
  }
  return (v < 0 ? '−' : '') + '$' + Math.abs(v).toLocaleString('en-US');
}
