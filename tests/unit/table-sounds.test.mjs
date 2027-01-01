/**
 * table-sounds.test.mjs — the table's sounds (src/ui/soundSynth.js) are real
 * poker-room sounds, not beeps: short, quiet enough, no clicks at either end,
 * chips and cards noisy and bright, the check a low knock, and every name the
 * app plays has a sound.
 *
 * Run: node tests/unit/table-sounds.test.mjs
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { renderSound, SOUND_NAMES } from '../../src/ui/soundSynth.js';

let passed = 0, failed = 0;
const t = (name, fn) => {
  try { fn(); passed++; console.log(`  ok   ${name}`); }
  catch (e) { failed++; console.log(`  FAIL ${name}\n       ${e.stack?.split('\n').slice(0, 3).join('\n       ')}`); }
};

const SR = 44100;
const peak = (x) => x.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
// Seconds until the sound has died to 1% of its peak.
const audible = (x) => { const p = peak(x); let last = 0; x.forEach((v, i) => { if (Math.abs(v) > p * 0.01) last = i; }); return last / SR; };
// Sign changes per second: high for noisy chips and cards, low for a knock or a tone.
const crossings = (x) => { let n = 0; for (let i = 1; i < x.length; i++) if ((x[i - 1] < 0) !== (x[i] < 0)) n++; return n / (x.length / SR); };

console.log('\ntable sounds');
t('every sound the app plays is there', () => {
  for (const n of ['deal', 'deal2', 'flop', 'chips', 'check', 'fold', 'turn', 'win']) assert.ok(SOUND_NAMES.includes(n), n);
  const used = [
    readFileSync('src/components/shared/useTableSounds.js', 'utf8'),
    readFileSync('src/components/shared/ActionButtons.jsx', 'utf8'),
    readFileSync('src/components/shared/WinBanner.jsx', 'utf8'),
    readFileSync('src/components/settings/SettingsSheet.jsx', 'utf8'),
    readFileSync('src/ui/sound.js', 'utf8'),
  ].join('\n');
  for (const m of used.matchAll(/playSound\('(\w+)'\)/g)) assert.ok(SOUND_NAMES.includes(m[1]), m[1]);
});
t('short, under full scale, silent at both ends', () => {
  for (const n of SOUND_NAMES) {
    const x = renderSound(n, SR, 0);
    assert.ok(x.every(Number.isFinite), n);
    assert.ok(peak(x) <= 0.6 + 1e-6 && peak(x) > 0.2, `${n} peak ${peak(x)}`);
    assert.ok(x.length / SR <= 0.8, `${n} length`);
    assert.ok(Math.abs(x[0]) < 0.01 && Math.abs(x[x.length - 1]) < 0.001, `${n} ends`);
  }
  assert.ok(audible(renderSound('chips', SR)) < 0.25, 'a bet is quick');
  assert.ok(audible(renderSound('deal', SR)) < 0.1, 'a card is quicker');
});
t('chips and cards are noisy clacks and snaps, not tones', () => {
  for (const n of ['chips', 'win', 'deal', 'flop', 'fold']) assert.ok(crossings(renderSound(n, SR)) > 2500, n);
  assert.ok(crossings(renderSound('check', SR)) < 2500, 'a check is a low knock');
});
t('seeded: the same version twice is the same, other versions differ', () => {
  for (const n of SOUND_NAMES) {
    const a = renderSound(n, SR, 2), b = renderSound(n, SR, 2);
    assert.ok(a.every((v, i) => v === b[i]), n);
  }
  const a = renderSound('chips', SR, 0), c = renderSound('chips', SR, 1);
  assert.ok(a.some((v, i) => v !== c[i]));
  assert.equal(renderSound('nope', SR), null);
});
t('works at the usual device sample rates', () => {
  for (const sr of [22050, 44100, 48000]) for (const n of SOUND_NAMES) assert.ok(peak(renderSound(n, sr)) > 0.2, `${n} ${sr}`);
});
t('sound.js keeps the settings switch and volume', () => {
  const src = readFileSync('src/ui/sound.js', 'utf8');
  assert.ok(/!s\.sound \|\| !\(s\.volume > 0\)/.test(src));
  assert.ok(/s\.volume/.test(src.slice(src.indexOf('createGain'))));
});

console.log(`\n${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
