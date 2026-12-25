/**
 * bug-sweep-5.test.mjs — sweep 5, found playing the round 3+4 preview:
 *
 *   E1 Bots: two bots that tie and split a pot you lost are both named
 *      ("Blake and Ellis win!", "Lost to Blake and Ellis at showdown"), not one.
 *   E2 Review: the hand builder's card picker is pinned to the bottom of the
 *      screen in one column (it could only stick inside the action panel, so on
 *      a phone just its Close tab showed above the tab bar).
 *   E3 Bots: the last-session tiles read "1 hand" / "1 mistake".
 *   E4 Bots: sitting down writes a bank never saved yet (round 3 wrote only
 *      changes, so a new player's bank stayed unsaved until the first hand).
 *
 * Run: node tests/unit/bug-sweep-5.test.mjs
 */
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { joinNames } from '../../src/components/botpractice/joinNames.js';

let passed = 0, failed = 0;
const t = (name, fn) => {
  try { fn(); passed++; console.log(`  ok   ${name}`); }
  catch (e) { failed++; console.log(`  FAIL ${name}\n       ${e.message}`); }
};
const src = p => readFileSync(new URL(`../../${p}`, import.meta.url), 'utf8');

// ── E1 ──────────────────────────────────────────────────────────────────────
t('E1 joinNames: one, two and three names', () => {
  assert.equal(joinNames([]), '');
  assert.equal(joinNames(['Blake']), 'Blake');
  assert.equal(joinNames(['Blake', 'Ellis']), 'Blake and Ellis');
  assert.equal(joinNames(['Alex', 'Blake', 'Ellis']), 'Alex, Blake and Ellis');
  assert.equal(joinNames(['Blake', '', null, 'Ellis']), 'Blake and Ellis');
});
const bp = src('src/components/botpractice/BotPractice.jsx');
t('E1 BotPractice names every bot that ties the best hand', () => {
  assert.match(bp, /const winners\s*=\s*activeBots\.filter\(/);
  assert.match(bp, /=== 'split'\)/);
  assert.match(bp, /\$\{names\} \$\{plural \? 'win' : 'wins'\}! −/);
  assert.match(bp, /import \{ joinNames \} from '\.\/joinNames'/);
});
t('E1 history: "X and Y win!" reads as a loss to both', () => {
  const h = src('src/components/botpractice/HandHistoryPanel.jsx');
  assert.match(h, /msg\.match\(\/\^\(\.\+\?\) wins\?!\/\)/);
  const re = /^(.+?) wins?!/;
  assert.equal('Blake and Ellis win! −$1,000'.match(re)[1], 'Blake and Ellis');
  assert.equal('Blake wins! −$1,000'.match(re)[1], 'Blake');
});

// ── E2 ──────────────────────────────────────────────────────────────────────
const css = src('src/index.css');
const sb  = src('src/components/evaluator/spot/SpotBuilder.jsx');
t('E2 the spot picker is fixed to the bottom outside the two-column layout', () => {
  assert.match(css, /\.spot-picker \{ position: fixed; left: 0; right: 0; bottom: 0; \}/);
  assert.match(css, /\.spot-builder-picking \{ padding-bottom: 300px; \}/);
  // Desktop two columns: sticky in its column again.
  const desk = css.slice(css.indexOf('.spot-builder-picking { padding-bottom: 300px; }'));
  assert.match(desk, /@media \(min-width: 1024px\) and \(min-height: 600px\) \{\s*\.spot-picker \{ position: sticky;/);
  // Sideways phones: scrolls with the page.
  assert.match(desk, /@media \(max-height: 500px\) \{\s*\.spot-picker \{ position: static; \}/);
});
t('E2 SpotBuilder drops the sticky class and adds room while picking', () => {
  assert.ok(sb.includes('<div className="spot-picker z-30">'));
  assert.ok(!sb.includes('spot-picker sticky'));
  assert.match(sb, /spot-builder-picking/);
});

// ── E3 ──────────────────────────────────────────────────────────────────────
t('E3 last-session tiles use the singular for one', () => {
  assert.ok(bp.includes("lastSession.hands === 1 ? 'hand' : 'hands'"));
  assert.ok(bp.includes("lastSession.mistakes === 1 ? 'mistake' : 'mistakes'"));
});

// ── E4 ──────────────────────────────────────────────────────────────────────
{
  const store = new Map();
  globalThis.localStorage = {
    getItem: k => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: k => store.delete(k),
  };
  globalThis.window = { dispatchEvent() {}, addEventListener() {} };
  globalThis.CustomEvent = class { constructor(t, o) { this.type = t; this.detail = o?.detail; } };
  const { addBotChips, BOT_CHIPS_KEY } = await import('../../src/platform/storage.js');
  t('E4 addBotChips(0) writes a bank that was never saved', () => {
    assert.equal(localStorage.getItem(BOT_CHIPS_KEY), null);
    assert.equal(addBotChips(0, 'table'), 1_000_000);
    assert.equal(JSON.parse(localStorage.getItem(BOT_CHIPS_KEY)).player, 1_000_000);
  });
  t('E4 addBotChips(0) leaves a saved bank as it is', () => {
    localStorage.setItem(BOT_CHIPS_KEY, JSON.stringify({ player: 777 }));
    assert.equal(addBotChips(0, 'table'), 777);
    assert.equal(JSON.parse(localStorage.getItem(BOT_CHIPS_KEY)).player, 777);
    assert.equal(addBotChips(23, 'table'), 800);
  });
  t('E4 commitShare always goes through addBotChips', () => {
    assert.match(bp, /^\s*addBotChips\(d, 'table'\);/m);
  });
}

console.log(`\nbug-sweep-5: ${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
