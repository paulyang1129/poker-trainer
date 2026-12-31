/**
 * should-haves.test.mjs — the Should-have and Nice-to-have features of
 * docs/FEATURE_GAPS.md that have pure logic to test (the screens are covered by
 * the browser tests):
 *
 *   S11 Progress over time: weeks start on Monday, the eight-week series, the
 *       trend line, accuracy by skill and the weakest area.
 *   S14 Keyboard keys: which keys act, and never while typing or a panel is open.
 *   S15 Friends hands and ledger: a finished hand from the table view, each
 *       player's net, the last 30 hands, the ledger, and the hand turned into a
 *       Bots-style record that opens in Review a hand.
 *   S17 Share a hand: the text for a Bots hand, a Friends hand and a Trainer spot.
 *   N21 Sit & Go review: this tournament's hands only, the decision count, the
 *       worst mistakes first, the biggest pots.
 *   N24 Badges: each badge's rule, the longest streak, once earned they stay,
 *       the New mark.
 *   N28 Antes in a Sit & Go's late levels: the schedule; a hand with antes in
 *       the history, the replay, Review a hand, the copied text and what the
 *       bots remember; whole tournaments with antes keep every chip.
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
import { createFriendTable, sitDown, startHand, act, viewFor, legalActions } from '../../src/engine/friendTable.js';
import { friendHandRecord, addFriendHand, friendLedger, friendToRecord, MAX_HANDS } from '../../src/engine/friendHands.js';
import { handText, trainerHandText, cardText } from '../../src/engine/handText.js';
import { handToSpot } from '../../src/engine/handToSpot.js';
import { sngSummary, MAX_MISTAKES } from '../../src/engine/sngReview.js';
import { blindsAt, anteFor, ANTE_FROM_LEVEL, SNG_START_STACK, createSitAndGo, afterHand } from '../../src/engine/sitAndGo.js';
import { buildReplay } from '../../src/engine/handReplay.js';
import { recordToHistory } from '../../src/engine/botBrain/tableBots.js';
import { simulate } from '../../src/engine/botBrain/simTable.js';
import { ACHIEVEMENTS, metAchievements, updateAchievements, achievementList, bestStreak, normalizeAchievements } from '../../src/engine/achievements.js';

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

console.log('\nS15 · Friends hands and ledger');
function playHand(seed = 0.3) {
  let t = createFriendTable({ bigBlind: 100, startingStack: 10_000 });
  ['Ann', 'Bo', 'Cy'].forEach((n, i) => { t = sitDown(t, i * 2, { playerId: `p${i}`, name: n }); });
  t = startHand(t, () => seed);
  for (let g = 0; t.hand && !t.hand.result && g < 60; g++) {
    const seat = t.hand.toAct;
    const l = legalActions(t, seat);
    const raise = t.hand.street === 'preflop' && l.canRaise && seat === t.hand.dealer;
    t = act(t, t.seats[seat].playerId, raise ? { type: 'raise', amount: 300 } : { type: l.canCheck ? 'check' : 'call' });
  }
  return t;
}
const t1 = playHand();
const rec1 = friendHandRecord(viewFor(t1, 'p0'), 0, 1000);
test('a finished hand: every seat, start and end chips, nets adding to zero', () => {
  assert.equal(friendHandRecord({ hand: { ...viewFor(t1, 'p0').hand, result: null } }, 0), null, 'a running hand is not recorded');
  assert.equal(rec1.seats.length, 3);
  assert.equal(rec1.seats.reduce((a, x) => a + x.net, 0), 0);
  for (const x of rec1.seats) { assert.equal(x.start, 10_000); assert.equal(x.end - x.start, x.net); }
  assert.deepEqual([rec1.sb, rec1.bb], [50, 100], 'blind amounts, not the blinds’ seats');
  assert.equal(rec1.myHole.length, 2);
  assert.equal(rec1.seats.find(x => x.me).name, 'Ann');
});
test('hands are kept once each, the last 30; the ledger adds up by player', () => {
  let list = addFriendHand([], rec1);
  list = addFriendHand(list, rec1);
  assert.equal(list.length, 1);
  for (let i = 2; i < 40; i++) list = addFriendHand(list, { ...rec1, num: i });
  assert.equal(list.length, MAX_HANDS);
  assert.equal(list[0].num, 10);
  const ledger = friendLedger([rec1, { ...rec1, num: 2 }]);
  assert.deepEqual(ledger.map(r => [r.name, r.hands]), ledger.map(r => [r.name, 2]));
  assert.equal(ledger.reduce((a, r) => a + r.net, 0), 0);
  assert.ok(ledger[0].net >= ledger[ledger.length - 1].net, 'biggest winner first');
  assert.equal(ledger.find(r => r.name === 'Ann').me, true);
});
test('a Friends hand opens in Review a hand from your seat, with every move', () => {
  const setup = handToSpot(friendToRecord(rec1));
  assert.ok(setup, 'the hand converts');
  assert.equal(setup.players, 3);
  assert.equal(setup.hero, 'BTN', 'Ann had the button in this hand');
  assert.deepEqual(setup.actions[0], { pos: 'BTN', act: 'raise', to: 3 });
  assert.equal(setup.actions.filter(a => a.act === 'call').length, 2);
  assert.deepEqual(setup.blinds, { sb: 50, bb: 100 });
  const watcher = friendHandRecord(viewFor(t1, 'nobody'), -1, 1000);
  assert.equal(watcher.myHole, null);
  assert.equal(handToSpot(friendToRecord(watcher)), null, 'a watcher has no cards to review');
});

console.log('\nS17 · share a hand as text');
test('a Friends hand as text: blinds, your cards, each street, the winner', () => {
  const text = handText(friendToRecord(rec1));
  const lines = text.split('\n');
  assert.equal(lines[0], 'Hand #1 · blinds $50/$100 · 3 players');
  assert.match(lines[1], /^You \(BTN\): \S+ \S+$/);
  assert.match(text, /Preflop: Bo \(SB\) posts \$50, Cy \(BB\) posts \$100, You raise to \$300, Bo calls \$250, Cy calls \$200/);
  assert.match(text, /\nFlop .+ \(\$900\): Bo checks, Cy checks, You check/);
  assert.match(text, /won \$900/);
  assert.equal(lines[lines.length - 1], 'Shared from Poker Trainer');
});
test('a Bots hand that ended preflop shows no board', () => {
  const rec = {
    handNum: 4, blinds: { sb: 50, bb: 100 }, playerHoleCards: [{ rank: 'A', suit: 's' }, { rank: 'T', suit: 'd' }],
    board: [{ rank: '2', suit: 'c' }, { rank: '3', suit: 'c' }, { rank: '4', suit: 'c' }, { rank: '5', suit: 'c' }, { rank: '6', suit: 'c' }],
    players: [{ id: 'player', name: 'You', position: 'BTN' }, { id: '1', name: 'Kai', position: 'SB' }, { id: '2', name: 'Ola', position: 'BB' }],
    actions: [
      { actor: '1', action: 'blind', amount: 50, street: 'preflop' }, { actor: '2', action: 'blind', amount: 100, street: 'preflop' },
      { actor: 'player', action: 'raise', amount: 250, street: 'preflop' }, { actor: '1', action: 'fold', amount: 0, street: 'preflop' },
      { actor: '2', action: 'fold', amount: 0, street: 'preflop' },
    ],
    result: { playerNet: 150 },
  };
  const text = handText(rec);
  assert.match(text, /You \(BTN\): A♠ 10♦/);
  assert.match(text, /You raise to \$250, Kai folds, Ola folds/);
  assert.doesNotMatch(text, /Flop/);
  assert.match(text, /You won \$150\./);
});
test('a Trainer spot as text, with each decision graded', () => {
  const text = trainerHandText({
    spot: { title: 'Facing a c-bet', group: 'Flop' }, holeCards: [{ rank: 'K', suit: 'h' }, { rank: 'Q', suit: 'h' }],
    board: [{ rank: 'T', suit: 'h' }, { rank: '7', suit: 'c' }, { rank: '2', suit: 'h' }],
    decisions: [{ street: 'flop', action: 'fold', isCorrect: false, correctActions: ['call', 'raise'], position: 'BB' }],
    result: 'You folded',
  });
  assert.equal(text.split('\n')[0], 'Trainer spot: Facing a c-bet (Flop)');
  assert.match(text, /You \(BB\): K♥ Q♥/);
  assert.match(text, /Flop: you chose Fold\. Better: Call or Raise\./);
  assert.equal(cardText({ rank: 'T', suit: 's' }), '10♠');
});

console.log('\nN21 · Sit & Go review');
test('only this tournament’s hands; worst mistakes first; biggest pots', () => {
  const g = (verdict, evDelta, correct = []) => ({ verdict, evDelta, isCorrect: verdict === 'optimal', correctActions: correct });
  const hand = (n, ts, pot, acts) => ({ handNum: n, timestamp: ts, result: { pot, playerNet: n % 2 ? pot / 2 : -pot / 2 },
    actions: acts.map(([action, grade]) => ({ actor: 'player', action, street: 'flop', amount: 0, grade })) });
  const records = [
    hand(9, 50, 99_999, [['call', g('mistake', -9)]]),            // before the tournament
    hand(1, 100, 600, [['call', g('mistake', -1.2, ['fold'])], ['check', g('optimal', 0)]]),
    hand(2, 200, 4000, [['raise', g('optimal', 0)]]),
    hand(3, 300, 1500, [['fold', g('mistake', -3.5, ['call', 'raise'])], ['call', g('slightly-off', -0.3)]]),
    hand(4, 400, 0, [['fold', null]]),
  ];
  const sum = sngSummary(records, 100);
  assert.equal(sum.hands, 4);
  assert.equal(sum.decisions, 5);
  assert.equal(sum.good, 2);
  assert.equal(sum.mistakeCount, 2);
  assert.deepEqual(sum.mistakes.map(m => [m.handNum, m.action, m.better]), [[3, 'fold', ['Call', 'Raise']], [1, 'call', ['Fold']]]);
  assert.deepEqual(sum.biggest.map(b => b.handNum), [2, 3, 1]);
  assert.equal(sngSummary(records, undefined).hands, 0, 'an older tournament with no start time shows no review');
  assert.ok(MAX_MISTAKES >= 3);
});

console.log('\nN24 · badges');
test('the longest run of days that met the goal', () => {
  const days = { '2026-12-01': 10, '2026-12-02': 12, '2026-12-03': 9, '2026-12-04': 10, '2026-12-05': 10, '2026-12-06': 10 };
  assert.equal(bestStreak(days), 3);
  assert.equal(bestStreak({ '2026-12-28': 10, '2026-12-29': 10, '2026-12-30': 10, '2026-12-31': 10, '2027-01-01': 10, '2027-01-02': 10, '2027-01-03': 10 }), 7, 'across a year end');
});
test('each badge from what is saved', () => {
  assert.deepEqual(metAchievements({}), []);
  const stats = { modes: { bots: { hands: 100 }, friends: { hands: 1 } } };
  const ids = metAchievements({ practiceDays: { '2026-12-01': 100 }, sngResults: [{ place: 2 }, { place: 1 }], playerStats: stats, quizBest: 10 });
  assert.deepEqual(ids, ['first-spot', 'spots-100', 'quiz-10', 'bots-100', 'sng-win', 'friends-first']);
  assert.equal(ACHIEVEMENTS.length, 8, 'seven, and the weekly challenge badge (second gap review #14)');
});
test('a badge once earned stays, with when; New until seen', () => {
  let { saved, newIds } = updateAchievements(null, { practiceDays: { '2026-12-01': 1 } }, 500);
  assert.deepEqual(newIds, ['first-spot']);
  ({ saved, newIds } = updateAchievements(saved, { practiceDays: {} }, 900));
  assert.deepEqual(newIds, []);
  assert.equal(saved.earned['first-spot'], 500, 'kept with its first time');
  let list = achievementList(saved);
  assert.equal(list[0].id, 'first-spot');
  assert.equal(list[0].unseen, true);
  list = achievementList({ ...saved, seen: 600 });
  assert.equal(list[0].unseen, false);
  assert.deepEqual(normalizeAchievements({ earned: { bogus: 1, 'sng-win': 'x' }, quizBest: -3 }), { earned: {}, quizBest: 0, seen: 0 });
});

console.log('\nN28 · antes in late Sit & Go levels');
test('no ante before level 7, then an eighth of the big blind', () => {
  assert.equal(ANTE_FROM_LEVEL, 7);
  assert.equal(blindsAt(0, 'regular').ante, 0);
  assert.equal(blindsAt(6 * 8 - 1, 'regular').ante, 0, 'level 6 (200/400)');
  assert.deepEqual([blindsAt(6 * 8, 'regular').bb, blindsAt(6 * 8, 'regular').ante], [600, 75]);
  assert.equal(anteFor(9, 1000), 125);
  assert.equal(anteFor(16, 10000), 1250);
});
const anteHand = {
  handNum: 50, blinds: { sb: 300, bb: 600 }, playerPosition: 'BTN',
  startingStacks: { player: 6000, bots: [{ id: 1, name: 'Kai', chips: 6000, position: 'SB' }, { id: 2, name: 'Ola', chips: 6000, position: 'BB' }] },
  playerHoleCards: [{ rank: 'A', suit: 's' }, { rank: 'A', suit: 'h' }],
  board: [{ rank: '2', suit: 'c' }, { rank: '7', suit: 'd' }, { rank: '9', suit: 's' }, { rank: 'K', suit: 'c' }, { rank: '3', suit: 'h' }],
  players: [
    { id: 'player', name: 'You', position: 'BTN', start: 6000 },
    { id: '1', name: 'Kai', position: 'SB', start: 6000 },
    { id: '2', name: 'Ola', position: 'BB', start: 6000 },
  ],
  actions: [
    { actor: 'player', action: 'ante', amount: 75, street: 'preflop' },
    { actor: '1', action: 'ante', amount: 75, street: 'preflop' },
    { actor: '2', action: 'ante', amount: 75, street: 'preflop' },
    { actor: '1', action: 'blind', amount: 300, street: 'preflop' },
    { actor: '2', action: 'blind', amount: 600, street: 'preflop' },
    { actor: 'player', action: 'raise', amount: 1500, street: 'preflop' },
    { actor: '1', action: 'fold', amount: 0, street: 'preflop' },
    { actor: '2', action: 'call', amount: 900, street: 'preflop' },
    { actor: '2', action: 'check', amount: 0, street: 'flop' },
    { actor: 'player', action: 'bet', amount: 2000, street: 'flop' },
    { actor: '2', action: 'fold', amount: 0, street: 'flop' },
  ],
  result: { pot: 5525, playerNet: 1925 },
};
test('an ante is not a bet: Review a hand gets the raise to 1,500 and the ante in big blinds', () => {
  const setup = handToSpot(anteHand);
  assert.ok(setup);
  assert.equal(setup.ante, 0.125);
  assert.deepEqual(setup.actions[0], { pos: 'BTN', act: 'raise', to: 1500 / 600 });
  assert.deepEqual(setup.actions[2], { pos: 'BB', act: 'call' });
});
test('the replay puts the antes in the pot and starts the street bets at the blinds', () => {
  const frames = buildReplay(anteHand);
  assert.match(frames[0].text, /Antes: \$75 each \(\$225\)\./);
  assert.equal(frames[0].pot, 225 + 900);
  const bb = frames[0].seats.find(x => x.id === '2');
  assert.equal(bb.streetBet, 600);
  assert.equal(bb.stack, 6000 - 75 - 600);
  const raise = frames.find(f => f.actor === 'player' && f.action === 'raise');
  assert.match(raise.text, /raise to \$1,500/);
});
test('the copied text and the bots’ memory leave the ante out of the bets', () => {
  const text = handText(anteHand);
  assert.match(text, /Preflop: antes \$225, Kai \(SB\) posts \$300, Ola \(BB\) posts \$600, You raise to \$1,500/);
  assert.match(text, /Flop .+ \(\$3,525\): Ola checks, You bet \$2,000, Ola folds/);
  const hist = recordToHistory(anteHand.actions);
  assert.equal(hist.length, 8);
  assert.deepEqual(hist[0], { street: 'preflop', id: '1', action: 'post', total: 300 });
  assert.deepEqual(hist[2], { street: 'preflop', id: 'player', action: 'raise', total: 1500 });
});
test('whole turbo tournaments into the ante levels keep every chip', () => {
  for (const [seed, n] of [[21, 6], [22, 3]]) {
    let sng = createSitAndGo({ levelId: 'beginner', speedId: 'turbo', players: n });
    let reachedAnte = false;
    const res = simulate({
      players: Array.from({ length: n }, () => ({ level: 'beginner' })), hands: 2000, seed, iterations: 30,
      startChips: SNG_START_STACK, rebuy: false,
      blindsFor: (h) => { const b = blindsAt(h, 'turbo'); if (b.ante) reachedAnte = true; return b; },
      onHand: ({ bots, stackBefore }) => {
        const live = bots.filter(b => stackBefore[b.id] > 0);
        const hero = live.find(b => b.id === 'p0');
        if (hero) sng = afterHand(sng, { hero: { startChips: stackBefore.p0, chips: hero.chips }, bots: live.filter(b => b.id !== 'p0').map(b => ({ id: b.id, name: b.name, startChips: stackBefore[b.id], chips: b.chips })) });
      },
    });
    assert.deepEqual(res.problems, []);
    assert.equal(res.bots.filter(b => b.chips > 0).length, 1);
    assert.equal(res.bots.reduce((a, b) => a + b.chips, 0), n * SNG_START_STACK);
    assert.ok(reachedAnte, `seed ${seed} reached the ante levels`);
  }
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
