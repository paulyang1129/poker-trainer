/**
 * bug-sweep-6.test.mjs — sweep 6, every section on phone and desktop:
 *
 *   F1  Trainer: the opponent's badge says "All in" when the raise was all in.
 *   F2  Level picker amounts: one decimal below 100 of a unit, never "1000K".
 *   F3  Bots: the status names the one bot left, and says "Hand over" at the end.
 *   F4  Bots: the pot counts your chips as soon as you bet, raise or call.
 *   F5  Bots history: a showdown you won reads as won, not "Lost to You".
 *   F6  Grading on the river doesn't say "and draws" call a value bet.
 *   F7  Replayer: an uncalled bet everyone folded to isn't in the result pot.
 *   F8  Replayer: losses use the minus sign.
 *   F9  Review: a size between two scored sizes is scored between them.
 *   F10 Review: a fold-win's pot leaves out the winner's uncalled bet.
 *   F11 Review: an all-in far above every scored size says so.
 *   F12 Review: the opponent story joins the last two actions with "and".
 *   F13 Odds: tapping a pot odds box puts the card picker away.
 *   F14 Cloud save: a button that can't be pressed looks dimmed.
 *   F15 Shop: three figures, the next unit at 1000, "Need" rounds up.
 *   F16 Bots header: "bots in", counting only bots with cards.
 *   F17 Raise menu: the slider ends at your whole stack; a capped All In says it covers all.
 *   F18 Fold with no bet says staying is free.
 *   F19 Friends bar: "Copy", and on narrow phones the buttons drop a word so the code fits on one row.
 *   F20 Friends seats: "Raise to 19,200".
 *   F21 Friends: a closed table's code leaves the Join box.
 *   F22 Sit & Go result: "Back to Bot Practice".
 *   F23 Seat layout: a seat beside your own seat keeps clear of its shop button.
 *
 * Run: node tests/unit/bug-sweep-6.test.mjs
 */
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { buildReplay } from '../../src/engine/handReplay.js';
import { gradeMove } from '../../src/engine/spotAdvisor.js';
import { shortAmount } from '../../src/engine/chipShop.js';
import { raiseSizing } from '../../src/components/shared/raisePresets.js';

let passed = 0, failed = 0;
const t = (name, fn) => {
  try { fn(); passed++; console.log(`  ok   ${name}`); }
  catch (e) { failed++; console.log(`  FAIL ${name}\n       ${e.message}`); }
};
const src = p => readFileSync(new URL(`../../${p}`, import.meta.url), 'utf8');
const C = (rank, suit) => ({ rank, suit });
// buyIn.js imports the app's storage (Vite paths), so its shortChips is read out of the file.
const shortChips = new Function(`${src('src/components/botpractice/buyIn.js').match(/export function shortChips\(n\) \{[\s\S]*?\n\}/)[0].replace('export ', '')}; return shortChips;`)();

// ── F1 ──────────────────────────────────────────────────────────────────────
t('F1 the Trainer badge reads All in for an all-in', () => {
  const b = src('src/components/trainer/TrainerBadges.jsx');
  assert.match(b, /export function oppActionText\(oppAction, allIn = false\)/);
  assert.match(b, /All in/);
  assert.match(src('src/components/trainer/DealMeIn.jsx'), /<OppActionBadge[^>]*allIn=\{oppChips === 0\}/);
});

// ── F2 ──────────────────────────────────────────────────────────────────────
t('F2 shortChips: one decimal below 100, no 1000K', () => {
  assert.equal(shortChips(49_589_020), '49.6M');
  assert.equal(shortChips(12_500), '12.5K');
  assert.equal(shortChips(999_999), '1M');
  assert.equal(shortChips(1_489_020), '1.5M');
  assert.equal(shortChips(250_000), '250K');
  assert.equal(shortChips(950), '950');
});

// ── F3, F4, F16 ─────────────────────────────────────────────────────────────
const bp = src('src/components/botpractice/BotPractice.jsx');
t('F3 Bots status names the one bot left and says Hand over at the end', () => {
  assert.match(bp, /const liveBotNames = bots\.filter\(b => !b\.folded && b\.holeCards\?\.length && b\.chips > 0\)/);
  assert.match(bp, /handEnding \? 'Hand over'/);
  assert.match(bp, /Waiting for \$\{liveBotNames\[0\]\}…/);
});
t('F4 Bots pot counts your chips as soon as you act', () => {
  assert.match(bp, /setPlayerStreetBet\(newPlayerStreetBet\);\s*\n(\s*\/\/.*\n)?\s*setPot\(newPot\);/);
  assert.match(bp, /setPot\(runningPot\);\s*\n\s*runningPot \+= r\.potAdded;/);
});
t('F16 Bots header counts bots still in with cards', () => {
  assert.match(bp, /bots\.filter\(b => !b\.folded && b\.holeCards\?\.length\)\.length\}\/\{bots\.length\} bots in/);
  assert.match(src('src/index.css'), /\.bots-in-count \{ display: none; \}/);
});

// ── F5 ──────────────────────────────────────────────────────────────────────
t('F5 history checks "You win" before "<name> wins"', () => {
  const h = src('src/components/botpractice/HandHistoryPanel.jsx');
  const fn = h.slice(h.indexOf('function resultWords'));
  const you = fn.search(/\/\^You win\//), them = fn.search(/\(\.\+\?\) wins\?!/);
  assert.ok(you > 0 && them > 0 && you < them, 'the "You win" check must come first');
});

// ── F6 ──────────────────────────────────────────────────────────────────────
t('F6 river value-bet text has no draws', () => {
  const d = src('src/engine/decisionAnalyzer.js');
  assert.match(d, /called by worse pairs\$\{river \? '' : ' and draws'\}/);
  assert.match(d, /worse pairs\$\{streetsLeft > 0 \? ' and draws' : ''\} call/);
});

// ── F7, F8 ──────────────────────────────────────────────────────────────────
t('F7 replayer: a bet everyone folded to leaves the result pot', () => {
  const rec = {
    handNum: 4, playerPosition: 'SB', blinds: { sb: 500, bb: 1000 },
    startingStacks: { player: 100000, bots: [{ id: 0, name: 'Alex', chips: 100000, position: 'BB' }, { id: 1, name: 'Blake', chips: 100000, position: 'BTN' }] },
    playerHoleCards: [C('A', 'h'), C('Q', 'h')], botHoleCards: { 1: [C('K', 'c'), C('K', 'd')] },
    board: [C('K', 's'), C('8', 'h'), C('3', 'h'), C('2', 'c'), C('J', 's')],
    actions: [
      { actor: 'player', action: 'blind', amount: 500, street: 'preflop' }, { actor: '0', action: 'blind', amount: 1000, street: 'preflop' },
      { actor: '1', action: 'raise', amount: 3000, street: 'preflop' }, { actor: 'player', action: 'call', amount: 2500, street: 'preflop' },
      { actor: '0', action: 'fold', amount: 0, street: 'preflop' }, { actor: 'player', action: 'check', amount: 0, street: 'flop' },
      { actor: '1', action: 'bet', amount: 4000, street: 'flop' }, { actor: 'player', action: 'fold', amount: 0, street: 'flop' },
    ],
    result: { pot: 11000, won: false, message: 'Blake wins!', playerNet: -3000 }, players: [],
  };
  const frames = buildReplay(rec);
  assert.equal(frames.at(-1).pot, 7000);
});
t('F8 replayer losses use the minus sign', () => {
  assert.match(src('src/components/botpractice/HandReplayer.jsx'), /−/);
});

// ── F9, F11 ─────────────────────────────────────────────────────────────────
const adv = { street: 'flop', pot: 6, best: { act: 'raise', to: 2, label: 'Bet 2 BB', value: 4.152, best: true },
  options: [{ act: 'raise', to: 2, label: 'Bet 2 BB', value: 4.152, best: true, loss: 0 }, { act: 'raise', to: 3, label: 'Bet 3 BB', value: 3.864, loss: 0.288 },
    { act: 'check', label: 'Check', value: 3.75, loss: 0.402 }, { act: 'raise', to: 4.5, label: 'Bet 4.5 BB', value: 3.258, loss: 0.894 },
    { act: 'raise', to: 6, label: 'Bet 6 BB', value: 2.436, loss: 1.716 }] };
t('F9 a size between two scored sizes is scored between them', () => {
  const g = gradeMove(adv, { act: 'raise', to: 4 });
  assert.ok(g.loss > 0.288 && g.loss < 0.894, `loss ${g.loss}`);
  assert.equal(gradeMove(adv, { act: 'raise', to: 4.5 }).loss, 0.894);
  assert.equal(gradeMove(adv, { act: 'raise', to: 2.2 }).tier, 'best');
});
t('F11 an all-in far above every scored size says so', () => {
  const adv2 = { street: 'river', pot: 14, maxRaiseTo: 93, best: { act: 'raise', to: 7, label: 'Bet 7 BB', value: 10.92, best: true },
    options: [{ act: 'raise', to: 7, label: 'Bet 7 BB', value: 10.92, best: true, loss: 0 }, { act: 'raise', to: 19, label: 'Bet 19 BB', value: 8.904, loss: 2.016 }] };
  const g = gradeMove(adv2, { act: 'raise', to: 93 });
  assert.ok(g.beyond, 'beyond is set');
  assert.match(g.text, /risks far more/);
  assert.match(src('src/components/evaluator/spot/words.js'), /grade\.beyond/);
});

// ── F10, F12 ────────────────────────────────────────────────────────────────
t('F10 a fold-win pot leaves out the uncalled bet', () => {
  assert.match(src('src/engine/spotBuilder.js'), /wonPot: r1\(pot - uncalled\)/);
  assert.match(src('src/components/evaluator/spot/SpotBuilder.jsx'), /wonPot/);
  assert.match(src('src/components/evaluator/spot/SpotTable.jsx'), /wonPot/);
});
t('F12 the story joins its actions with "and"', () => {
  assert.match(src('src/engine/spotAdvisor.js'), /and since the flop \$\{joinWords\(post\)\}/);
});

// ── F13, F14 ────────────────────────────────────────────────────────────────
t('F13 a pot odds box puts the card picker away', () => {
  const p = src('src/components/odds/PotOddsPanel.jsx');
  assert.match(p, /onFocus=\{onFocus\}/);
  assert.match(src('src/components/odds/OddsCalculator.jsx'), /onFocus=\{\(\) => setActiveSlot\(null\)\}/);
});
t('F14 cloud save buttons look dimmed when they can\'t be pressed', () => {
  assert.match(src('src/index.css'), /\[data-testid="cloud-save"\] button:disabled \{ opacity: 0\.45;/);
});

// ── F15 ─────────────────────────────────────────────────────────────────────
t('F15 shop amounts: three figures, next unit at 1000, Need rounds up', () => {
  assert.equal(shortAmount(195_020), '195K');
  assert.equal(shortAmount(195_020, { up: true }), '196K');
  assert.equal(shortAmount(999_999), '1M');
  assert.equal(shortAmount(999_499, { up: true }), '1M');
  assert.equal(shortAmount(12_345), '12.3K');
  assert.equal(shortAmount(100_000), '100K');
  assert.equal(shortAmount(2_000_000), '2M');
  assert.equal(shortAmount(1e12), '1T');
  assert.equal(shortAmount(999), '999');
  assert.match(src('src/components/shop/ItemShop.jsx'), /shortAmount\(item\.price - spendable, \{ up: true \}\)/);
});

// ── F17, F18 ────────────────────────────────────────────────────────────────
t('F17 raise menu: slider end is your stack; a capped All In covers all', () => {
  const m = src('src/components/shared/RaiseMenu.jsx');
  assert.match(m, /\{fmt\(maxTotal\)\} all in/);
  assert.match(m, /label === 'All In' && total < maxTotal \? ' · covers all' : ''/);
  const s = raiseSizing({ pot: 300, playerSB: 50, oppSB: 125, playerChips: 3250, maxOppTotal: 2925, bigBlind: 50 });
  assert.equal(s.effectiveAllIn, 2925);
  assert.equal(s.maxTotal, 3300);
});
t('F18 Fold with no bet says staying is free', () => {
  assert.match(src('src/components/shared/ActionButtons.jsx'), /id === 'fold' && !facingBet \? 'staying is free'/);
});

// ── F19, F20, F21 ───────────────────────────────────────────────────────────
t('F19 Friends bar: Copy, and one row on narrow phones', () => {
  assert.match(src('src/components/friends/FriendsTable.jsx'), /\{copied === 'code' \? 'Copied' : 'Copy'\}/);
  const css = src('src/index.css');
  assert.match(css, /\.friends-bar \.bar-long, \.friends-bar \.bar-copy \{ display: none; \}/);
  assert.doesNotMatch(css, /@media \(max-width: 479px\)[^}]*flex-wrap/, 'the bar stays on one row');
});
t('F20 Friends seats say Raise to', async () => {
  const f = src('src/components/friends/FriendsFelt.jsx');
  assert.match(f, /seatActionText\(p\?\.lastAction\)/);
  const m = f.match(/export const seatActionText = \(a\) => \((.*)\);/);
  const fn = new Function('a', `return (${m[1]});`);
  assert.equal(fn('Raise 19,200'), 'Raise to 19,200');
  assert.equal(fn('Call 1,200'), 'Call 1,200');
  assert.equal(fn('All-in 5,400'), 'All-in 5,400');
  assert.equal(fn(null), null);
});
t('F21 a closed table\'s code leaves the Join box', () => {
  const f = src('src/components/friends/FriendsTable.jsx');
  assert.match(f, /const forgetCode = \(code\) =>/);
  assert.match(f, /forgetCode\(lastCodeRef\.current\); setClosedMsg/);
  assert.match(f, /s\.close\(\); forgetCode\(lastCodeRef\.current\);/);
});

// ── F22, F23 ────────────────────────────────────────────────────────────────
t('F22 Sit & Go result says Back to Bot Practice', () => {
  assert.match(src('src/components/botpractice/SitAndGoResult.jsx'), /Back to Bot Practice/);
});
t('F23 seats beside your own seat keep clear of its shop button', () => {
  const s = src('src/ui/seatLayout.js');
  assert.match(s, /export const HERO_SIDE_PAD\s+= 12;/);
  assert.match(s, /Math\.abs\(s\.cx\) - s\.hw < heroHalfW \+ HERO_SIDE_PAD/);
});

console.log(`\n${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
