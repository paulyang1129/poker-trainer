/**
 * should-haves.test.mjs — the Should-have and Nice-to-have features of
 * docs/FEATURE_GAPS.md that have pure logic to test (the screens are covered by
 * the browser tests):
 *
 *   S11 Progress over time: weeks start on Monday, the eight-week series, the
 *       trend line, accuracy by skill and the weakest area.
 *   S14 Keyboard keys: which keys act, and never while typing or a panel is open.
 *   S18 Pre-actions: Call any calls any bet (checks when free); the unbet raise
 *       sizes add ⅓ and ¾ pot; the facing-bet sizes stay 2× / 3× / Pot / All In.
 *
 * Run: node tests/unit/should-haves.test.mjs
 */
import assert from 'node:assert/strict';
import { shortcutAllowed, actionKey } from '../../src/ui/shortcuts.js';
import { preActionMove } from '../../src/components/friends/friendSession.js';
import { raiseSizing } from '../../src/components/shared/raisePresets.js';
import { weekKey, addToWeeks, normalizeWeeks, weeksFromGrades, weeklySeries, trendText, skillBreakdown, MAX_WEEKS } from '../../src/engine/progress.js';
import { SYNCED_KEYS } from '../../src/engine/cloudSave.js';

let passed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log(`  ✓ ${name}`); }
  catch (e) { console.error(`  ✗ ${name}\n    ${e.message}`); process.exitCode = 1; }
}

console.log('\nS11 · progress over time');
const at = (y, m, d, h = 12) => new Date(y, m - 1, d, h).getTime();
test('a week starts on Monday (Sunday belongs to the week before)', () => {
  assert.equal(weekKey(at(2026, 12, 28)), '2026-12-28'); // Monday
  assert.equal(weekKey(at(2026, 12, 31)), '2026-12-28'); // Thursday
  assert.equal(weekKey(at(2027, 1, 3, 23)), '2026-12-28'); // Sunday night
  assert.equal(weekKey(at(2027, 1, 4, 0)), '2027-01-04');
});
test('each graded spot counts in its week; damaged data is dropped; only 26 weeks kept', () => {
  let w = addToWeeks({}, at(2026, 12, 29), true);
  w = addToWeeks(w, at(2026, 12, 30), false);
  assert.deepEqual(w, { '2026-12-28': { played: 2, right: 1 } });
  assert.deepEqual(normalizeWeeks({ bad: 1, '2026-01-05': { played: 2, right: 9 }, '2026-01-12': { played: -1 } }), { '2026-01-05': { played: 2, right: 2 } });
  assert.deepEqual(normalizeWeeks(null), {});
  let many = {};
  for (let i = 0; i < 40; i++) many = addToWeeks(many, at(2026, 1, 5) + i * 7 * 864e5, true);
  assert.equal(Object.keys(many).length, MAX_WEEKS);
});
test('weeks are rebuilt from saved grades for earlier practice', () => {
  const w = weeksFromGrades([{ ts: at(2026, 12, 21), correct: true }, { ts: at(2026, 12, 22), correct: true }, { ts: at(2026, 12, 29), correct: false }, { nots: 1 }]);
  assert.deepEqual(w, { '2026-12-21': { played: 2, right: 2 }, '2026-12-28': { played: 1, right: 0 } });
});
test('the chart shows the last 8 weeks oldest first, empty weeks included', () => {
  const s = weeklySeries({ '2026-12-21': { played: 4, right: 3 } }, at(2026, 12, 31));
  assert.equal(s.length, 8);
  assert.equal(s[7].key, '2026-12-28');
  assert.equal(s[7].current, true);
  assert.equal(s[7].rate, null);
  assert.deepEqual([s[6].label, s[6].rate, s[6].played], ['Dec 21', 75, 4]);
});
test('the trend compares the last two weeks with the two before, once both have 5 spots', () => {
  const mk = (rates) => rates.map(([played, right]) => ({ played, right }));
  assert.equal(trendText(mk([[0, 0], [0, 0], [5, 2], [5, 3], [5, 4], [5, 4]])), 'Up 30 points on the two weeks before.');
  assert.equal(trendText(mk([[5, 5], [5, 5], [5, 4], [5, 4]])), 'Down 20 points on the two weeks before.');
  assert.equal(trendText(mk([[5, 4], [5, 4], [5, 4], [5, 4]])), 'Level with the two weeks before.');
  assert.equal(trendText(mk([[2, 1], [1, 1], [5, 4], [5, 4]])), null);
});
test('accuracy by street, what you face and stack; the weakest area needs 5 spots and under 70%', () => {
  const g = (group, facing, bb, correct) => ({ group, facing, bb, correct });
  const grades = [
    ...Array.from({ length: 6 }, (_, i) => g('river', true, 100, i < 2)),
    ...Array.from({ length: 4 }, () => g('preflop', false, 20, false)),
    g('flop', false, 40, true),
  ];
  const { sections, weakest } = skillBreakdown(grades);
  const street = sections.find(s => s.id === 'street').rows;
  assert.deepEqual(street.map(r => [r.id, r.played, r.rate]), [['preflop', 4, 0], ['flop', 1, 100], ['river', 6, 33]]);
  assert.deepEqual(sections.find(s => s.id === 'facing').rows.map(r => [r.id, r.played]), [['unbet', 5], ['bet', 6]]);
  assert.deepEqual(sections.find(s => s.id === 'stack').rows.map(r => [r.id, r.played]), [['short', 4], ['mid', 1], ['deep', 6]]);
  assert.equal(weakest.id, 'unbet', 'preflop has only 4 spots; unbet is 1 of 5');
  assert.equal(skillBreakdown([]).weakest, null);
});
test('the weekly progress syncs with the cloud save', () => {
  assert.ok(SYNCED_KEYS.includes('poker-trainer-progress'));
});

console.log('\nS14 · keyboard keys');
test('F folds, C and K check or call, R and B raise', () => {
  assert.equal(actionKey('f'), 'fold');
  assert.equal(actionKey('F'), 'fold');
  assert.equal(actionKey('c'), 'call');
  assert.equal(actionKey('k'), 'call');
  assert.equal(actionKey('r'), 'raise');
  assert.equal(actionKey('B'), 'raise');
  assert.equal(actionKey('x'), null);
  assert.equal(actionKey('Enter'), null);
});
test('no key acts while typing, with Ctrl/Cmd/Alt, or held down', () => {
  const key = (extra) => ({ key: 'f', target: { tagName: 'DIV' }, ...extra });
  assert.equal(shortcutAllowed(key({})), true);
  assert.equal(shortcutAllowed(key({ target: { tagName: 'INPUT', type: 'number' } })), false);
  assert.equal(shortcutAllowed(key({ target: { tagName: 'INPUT', type: 'text' } })), false);
  assert.equal(shortcutAllowed(key({ target: { tagName: 'TEXTAREA' } })), false);
  assert.equal(shortcutAllowed(key({ target: { tagName: 'DIV', isContentEditable: true } })), false);
  assert.equal(shortcutAllowed(key({ target: { tagName: 'INPUT', type: 'range' } })), true, 'a slider is not typing');
  assert.equal(shortcutAllowed(key({ ctrlKey: true })), false);
  assert.equal(shortcutAllowed(key({ metaKey: true })), false);
  assert.equal(shortcutAllowed(key({ altKey: true })), false);
  assert.equal(shortcutAllowed(key({ repeat: true })), false);
  assert.equal(shortcutAllowed(key({ defaultPrevented: true })), false);
});
test('no key acts while a panel is open over the table', () => {
  const had = globalThis.document;
  globalThis.document = { activeElement: null, querySelector: (s) => (s.includes('aria-modal') ? {} : null) };
  try { assert.equal(shortcutAllowed({ key: 'f', target: { tagName: 'BODY' } }), false); }
  finally { if (had === undefined) delete globalThis.document; else globalThis.document = had; }
});

console.log('\nS18 · pre-actions and raise sizes');
const legal = (o) => ({ canCheck: false, canRaise: true, toCall: 0, ...o });
test('Call any checks when nothing is bet and calls any bet, however big', () => {
  assert.deepEqual(preActionMove({ id: 'callAny' }, legal({ canCheck: true })), { type: 'check' });
  assert.deepEqual(preActionMove({ id: 'callAny' }, legal({ toCall: 500 })), { type: 'call' });
  assert.deepEqual(preActionMove({ id: 'callAny', callCost: 100 }, legal({ toCall: 20_000 })), { type: 'call' });
});
test('a plain Check / Call is still called off when the bet grows; Fold still checks when free', () => {
  assert.equal(preActionMove({ id: 'checkCall', callCost: 100 }, legal({ toCall: 300 })), null);
  assert.deepEqual(preActionMove({ id: 'checkCall', callCost: 300 }, legal({ toCall: 300 })), { type: 'call' });
  assert.deepEqual(preActionMove({ id: 'fold' }, legal({ canCheck: true })), { type: 'check' });
  assert.deepEqual(preActionMove({ id: 'fold' }, legal({ toCall: 100 })), { type: 'fold' });
});
test('into an unbet pot: ⅓, ½, ⅔, ¾ and full pot, then All In', () => {
  const r = raiseSizing({ pot: 1200, playerSB: 0, oppSB: 0, playerChips: 100_000, maxOppTotal: 100_000, bigBlind: 100 });
  assert.deepEqual(r.presets.map(p => [p.label, p.total]),
    [['⅓ Pot', 400], ['½ Pot', 600], ['⅔ Pot', 800], ['¾ Pot', 900], ['Pot', 1200], ['All In', 100_000]]);
  assert.ok(r.presets.every(p => p.extra > 0));
});
test('small pots drop sizes that land on the same amount (no two buttons alike)', () => {
  const r = raiseSizing({ pot: 150, playerSB: 0, oppSB: 0, playerChips: 10_000, maxOppTotal: 10_000, bigBlind: 100 });
  const totals = r.presets.map(p => p.total);
  assert.deepEqual(totals, [...new Set(totals)]);
  assert.ok(totals.every(t => t >= r.minTotal));
});
test('facing a bet: the sizes are still 2×, 3×, Pot and All In', () => {
  const r = raiseSizing({ pot: 4500, playerSB: 0, oppSB: 3000, playerChips: 101_000, maxOppTotal: 200_000, bigBlind: 100 });
  assert.deepEqual(r.presets.map(p => p.label), ['2×', '3×', 'Pot', 'All In']);
});

console.log(`\n${passed} passed`);
