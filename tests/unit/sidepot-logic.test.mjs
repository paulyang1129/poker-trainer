/**
 * test-sidepot-logic.mjs — STEP 1 & 2: Side Pot Logic + Chip Conservation
 *
 * Tests the buildSidePots / findPotWinners logic in isolation (no browser).
 * Imports the shipped code from src/engine/sidePots.js.
 *
 * Scenarios tested:
 *   - Main-pot-only (equal stacks)
 *   - Three-way with short-stack bot (short stack can only win main pot)
 *   - Three-way with short-stack player
 *   - Five-way mixed stacks
 *   - CRITICAL BUG PROBE: multi-bot all-in at different sizes + player calls short
 *     (demonstrates the incorrect refund in handleAction call path)
 *
 * Run: node tests/unit/sidepot-logic.test.mjs
 */

import { buildSidePots, pickWinners, splitPot } from '../../src/engine/sidePots.js';

const G  = s => `\x1b[32m${s}\x1b[0m`;
const R  = s => `\x1b[31m${s}\x1b[0m`;
const Y  = s => `\x1b[33m${s}\x1b[0m`;
const B  = s => `\x1b[1m${s}\x1b[0m`;
const D  = s => `\x1b[2m${s}\x1b[0m`;
const fmt = n => `$${Number(n).toLocaleString('en-US')}`;

let passed = 0, failed = 0;

function check(label, actual, expected) {
  if (actual === expected) {
    console.log(G('  ✓') + ` ${label}: ${fmt(actual)}`);
    passed++;
  } else {
    console.log(R(`  ✗ ${label}: got ${fmt(actual)}, expected ${fmt(expected)}`));
    failed++;
  }
  return actual === expected;
}

function checkBool(label, actual) {
  if (actual) {
    console.log(G('  ✓') + ` ${label}`);
    passed++;
  } else {
    console.log(R(`  ✗ ${label}`));
    failed++;
  }
  return actual;
}

// ─── The real pot logic from src/engine/sidePots.js ──────────────────────────
// Hand strength is injected as a numeric .score (higher = better) so payouts are
// deterministic; pickWinners is the same tie/win rule findPotWinners uses.

const findPotWinners = (eligible) =>
  pickWinners(eligible, (a, b) => a.score > b.score ? 'win' : a.score === b.score ? 'split' : 'lose');

// Run a full payout simulation given participants (with .score for hand strength).
// Returns { winnings } map of id→chips won. Same as BotPractice.doEndHand:
// participants are in seat order (index = seat), and a split pot's odd chips go
// one at a time to the winners left of the button (dealer = the button's seat).
function simulatePayout(participants, dealer = 0) {
  const sidePots = buildSidePots(participants);
  const winnings = Object.fromEntries(participants.map(p => [p.id, 0]));
  const n = participants.length;
  const fromButton = (w) => (participants.indexOf(w) - dealer - 1 + n * 2) % n;
  for (const sp of sidePots) {
    const winners = findPotWinners(sp.eligible);
    if (winners.length === 0) continue;
    const shares = splitPot(sp.amount, winners, fromButton);
    winners.forEach((w, i) => { winnings[w.id] += shares[i]; });
  }
  return winnings;
}

function totalInvested(participants) {
  return participants.reduce((s, p) => s + p.investment, 0);
}

function totalWinnings(winnings) {
  return Object.values(winnings).reduce((s, v) => s + v, 0);
}

// ═════════════════════════════════════════════════════════════════════════════
console.log(B('\n══ STEP 2-A: equal stacks — no side pot needed ══'));
// ═════════════════════════════════════════════════════════════════════════════
{
  const participants = [
    { id: 'player', investment: 200_000, folded: false, score: 5 },
    { id: 'bot0',   investment: 200_000, folded: false, score: 3 },
  ];
  const winnings = simulatePayout(participants);
  const total    = totalInvested(participants);
  check('pot conserved (equal stacks)', totalWinnings(winnings), total);
  check('player wins all (higher score)', winnings['player'], total);
  check('bot wins 0', winnings['bot0'], 0);
}

// ═════════════════════════════════════════════════════════════════════════════
console.log(B('\n══ STEP 2-B: short-stack bot (3-way) ══'));
// ═════════════════════════════════════════════════════════════════════════════
//
// Bot A all-in for 200 (short), Bot B investment 500, Player investment 500.
// Bot A has BEST hand. Bot B has second-best. Player has worst.
//
// Expected:
//   Main pot: 200×3 = 600 (all eligible)  → Bot A wins → 600
//   Side pot: 300×2 = 600 (Bot B, Player) → Bot B wins → 600
//   Bot A wins 600, Bot B wins 600, Player wins 0.
{
  const participants = [
    { id: 'player', investment: 500, folded: false, score: 1 },  // worst
    { id: 'botA',   investment: 200, folded: false, score: 9 },  // short stack, BEST hand
    { id: 'botB',   investment: 500, folded: false, score: 5 },  // second-best
  ];
  const winnings = simulatePayout(participants);
  const total    = totalInvested(participants); // 1200

  console.log(D(`  investments: player=500 botA=200 botB=500  total=${fmt(total)}`));
  check('pot conserved', totalWinnings(winnings), total);
  check('botA wins exactly main pot (200×3=600)', winnings['botA'], 600);
  check('botB wins side pot (300×2=600)', winnings['botB'], 600);
  check('player wins 0', winnings['player'], 0);
  checkBool('botA (short) cannot win more than main pot', winnings['botA'] <= 200 * 3);
}

// ═════════════════════════════════════════════════════════════════════════════
console.log(B('\n══ STEP 2-C: short-stack player (3-way) ══'));
// ═════════════════════════════════════════════════════════════════════════════
//
// Player short (100), Bot A investment 500, Bot B investment 500.
// Player has best hand.
// Expected:
//   Main pot: 100×3 = 300 (all eligible) → Player wins → 300
//   Side pot: 400×2 = 800 (Bot A, Bot B) → Bot A or Bot B wins
//   Player can win at most 300 (main pot), not the side pot.
{
  const participants = [
    { id: 'player', investment: 100, folded: false, score: 9 },  // best hand, short
    { id: 'botA',   investment: 500, folded: false, score: 5 },
    { id: 'botB',   investment: 500, folded: false, score: 3 },
  ];
  const winnings = simulatePayout(participants);
  const total    = totalInvested(participants); // 1100

  check('pot conserved', totalWinnings(winnings), total);
  check('player wins only main pot (100×3=300)', winnings['player'], 300);
  check('botA wins side pot (400×2=800)', winnings['botA'], 800);
  check('botB wins 0', winnings['botB'], 0);
  checkBool('player cannot win more than 3×investment', winnings['player'] <= 100 * 3);
}

// ═════════════════════════════════════════════════════════════════════════════
console.log(B('\n══ STEP 2-D: 5-way mixed stacks (maximum complexity) ══'));
// ═════════════════════════════════════════════════════════════════════════════
//
// Player=150k, Bot0=50k, Bot1=200k, Bot2=100k, Bot3=300k
// All contest the pot. Bot0 has best hand (9), Player second (8), etc.
//
// Side pot levels:
//   Tier 1 (0-50k):    50k×5=250k, all 5 eligible.   Bot0 wins → 250k
//   Tier 2 (50k-100k): 50k×4=200k, P/B1/B2/B3 elig.  Player wins → 200k
//   Tier 3 (100k-150k):50k×3=150k, P/B1/B3 eligible. Player wins → 150k
//   Tier 4 (150k-200k):50k×2=100k, B1/B3 eligible.   Bot1 wins → 100k
//   Tier 5 (200k-300k):100k×1=100k, B3 only eligible. Bot3 wins → 100k
//   Total = 800k ✓
//   Player wins tiers 2+3 = 200k+150k = 350k.
{
  const participants = [
    { id: 'player', investment: 150_000, folded: false, score: 8 },
    { id: 'bot0',   investment:  50_000, folded: false, score: 9 },  // best, shortest
    { id: 'bot1',   investment: 200_000, folded: false, score: 5 },
    { id: 'bot2',   investment: 100_000, folded: false, score: 3 },
    { id: 'bot3',   investment: 300_000, folded: false, score: 2 },
  ];
  const total = totalInvested(participants); // 800k

  const winnings = simulatePayout(participants);

  console.log(D(`  investments: P=150k B0=50k B1=200k B2=100k B3=300k  total=${fmt(total)}`));
  console.log(D(`  winnings: P=${fmt(winnings['player'])} B0=${fmt(winnings['bot0'])} B1=${fmt(winnings['bot1'])} B2=${fmt(winnings['bot2'])} B3=${fmt(winnings['bot3'])}`));

  check('pot conserved (5-way)', totalWinnings(winnings), total);
  check('bot0 wins main pot (50k×5=250k)', winnings['bot0'], 250_000);
  check('player wins tiers 2+3 (350k)', winnings['player'], 350_000);
  check('bot1 wins tier 4 (100k)', winnings['bot1'], 100_000);
  check('bot3 wins tier 5 (100k)', winnings['bot3'], 100_000);
  check('bot2 wins 0', winnings['bot2'], 0);
  checkBool('bot0 (short) cannot win more than 50k×5', winnings['bot0'] <= 50_000 * 5);
}

// ═════════════════════════════════════════════════════════════════════════════
console.log(B('\n══ STEP 2-E: folded player\'s chips go to pot (dead money) ══'));
// ═════════════════════════════════════════════════════════════════════════════
//
// Bot C folds after contributing 300 (dead money goes to main pot).
// Bot A all-in 200, Bot B all-in 500, Player 500.
{
  const participants = [
    { id: 'botC',   investment: 300, folded: true,  score: 0 },  // folded
    { id: 'botA',   investment: 200, folded: false, score: 9 },  // wins
    { id: 'player', investment: 500, folded: false, score: 3 },
    { id: 'botB',   investment: 500, folded: false, score: 5 },
  ];
  const total = totalInvested(participants); // 1500

  const winnings = simulatePayout(participants);

  console.log(D(`  investments: botC=300(folded) botA=200 player=500 botB=500  total=${fmt(total)}`));
  console.log(D(`  winnings: botC=${fmt(winnings['botC'])} botA=${fmt(winnings['botA'])} player=${fmt(winnings['player'])} botB=${fmt(winnings['botB'])}`));

  check('pot conserved (with dead money)', totalWinnings(winnings), total);
  check('folded botC wins nothing', winnings['botC'], 0);
  checkBool('botA (short, best hand) cannot win more than 200×4 from main', winnings['botA'] <= 200 * 4);
}

// ═════════════════════════════════════════════════════════════════════════════
console.log(B('\n══ STEP 2-F: split pot — two winners share a side pot ══'));
// ═════════════════════════════════════════════════════════════════════════════
{
  const participants = [
    { id: 'player', investment: 500, folded: false, score: 9 },
    { id: 'botA',   investment: 500, folded: false, score: 9 },  // tie with player
    { id: 'botB',   investment: 500, folded: false, score: 3 },
  ];
  const total = totalInvested(participants); // 1500
  const winnings = simulatePayout(participants);

  check('pot conserved (split)', totalWinnings(winnings), total);
  check('player wins half of 1500', winnings['player'], 750);
  check('botA wins half of 1500', winnings['botA'], 750);
  check('botB wins 0', winnings['botB'], 0);
}

// ═════════════════════════════════════════════════════════════════════════════
console.log(B('\n══ STEP 2-F2: split pot odd chips go left of the button ══'));
// ═════════════════════════════════════════════════════════════════════════════
{
  // 1001 split two ways (a folded seat's 1 chip is dead money in it).
  const parts = () => [
    { id: 'player', investment: 500, folded: false, score: 9 },
    { id: 'botA',   investment: 500, folded: false, score: 9 },
    { id: 'botB',   investment: 1,   folded: true,  score: 0 },
  ];
  // Button on botA (seat 1): left of it is botB (folded), then the player.
  let w = simulatePayout(parts(), 1);
  check('button botA: pot conserved', totalWinnings(w), 1001);
  check('button botA: the player (first winner left of the button) gets the odd chip', w['player'], 501);
  check('button botA: botA gets 500', w['botA'], 500);
  // Button on the player (seat 0): botA is left of it and gets the odd chip,
  // not the player (it always went to the player before).
  w = simulatePayout(parts(), 0);
  check('button player: botA gets the odd chip', w['botA'], 501);
  check('button player: the player gets 500', w['player'], 500);
}
{
  // Three winners, two odd chips: one each to the first two winners left of the button.
  const parts = [
    { id: 'player', investment: 334, folded: false, score: 7 },
    { id: 'botA',   investment: 334, folded: false, score: 7 },
    { id: 'botB',   investment: 334, folded: false, score: 7 },
    { id: 'botC',   investment: 2,   folded: true,  score: 0 },   // 2 dead chips: 1004 in all
  ];
  const w = simulatePayout(parts, 0); // button = player: order botA, botB, botC, player
  check('three-way split: pot conserved', totalWinnings(w), 1004);
  check('three-way split: botA +1', w['botA'], 335);
  check('three-way split: botB +1', w['botB'], 335);
  check('three-way split: player (on the button) gets no odd chip', w['player'], 334);
}

// ═════════════════════════════════════════════════════════════════════════════
console.log(B('\n══ STEP 2-G: CRITICAL BUG PROBE ══'));
console.log(B('  handleAction call path: refund collapses bot-vs-bot side pot'));
// ═════════════════════════════════════════════════════════════════════════════
//
// Setup: Bot A all-in for 300, Bot B all-in for 500, Player calls 250 (all-in).
//
// CORRECT side pots:
//   Main pot:  250×3 = 750  (player, botA, botB eligible)
//   Side pot:  50×2  = 100  (botA, botB eligible; player is out)
//   Uncontested tier: 200   (botB only → refund to botB)
//
// WHAT THE CODE DOES (bug):
//   effectiveBet = 250
//   botA refund  = 300-250 = 50  → botA.chips = 50, investment reduced to 250
//   botB refund  = 500-250 = 250 → botB.chips = 250, investment reduced to 250
//   All three investments become 250 → single pot 750, no side pot between bots.
//
// Consequence: if botA wins, they get 750 (code) vs 850 (correct);
//              botB has 250 (code) vs 200 (correct) — botB pockets 50 extra chips.

console.log(D('\n  Simulating CORRECT payout (as buildSidePots computes):'));
{
  // Correct investments: botA=300, botB=500, player=250
  const participantsCorrect = [
    { id: 'player', investment: 250, folded: false, score: 1 },
    { id: 'botA',   investment: 300, folded: false, score: 9 },  // botA has best hand
    { id: 'botB',   investment: 500, folded: false, score: 5 },
  ];
  const totalCorrect = totalInvested(participantsCorrect); // 1050
  const winnersCorrect = simulatePayout(participantsCorrect);

  console.log(D(`  investments: player=250 botA=300 botB=500  total=${fmt(totalCorrect)}`));
  console.log(D(`  winnings: player=${fmt(winnersCorrect['player'])} botA=${fmt(winnersCorrect['botA'])} botB=${fmt(winnersCorrect['botB'])}`));

  check('pot conserved (correct)', totalWinnings(winnersCorrect), totalCorrect);
  check('botA wins main+side (750+100=850)', winnersCorrect['botA'], 850);
  // buildSidePots correctly creates a tier for botB's uncontested 200 (count=1, eligible=[botB]).
  // botB "wins" those 200 chips back automatically.
  check('botB wins uncontested tier (200)', winnersCorrect['botB'], 200);
  check('player wins 0', winnersCorrect['player'], 0);
}

console.log(D('\n  Simulating BUGGY CODE payout (investments incorrectly collapsed to 250):'));
{
  // After handleAction refund: all investments appear as 250
  const participantsBuggy = [
    { id: 'player', investment: 250, folded: false, score: 1 },
    { id: 'botA',   investment: 250, folded: false, score: 9 },  // botA has best hand
    { id: 'botB',   investment: 250, folded: false, score: 5 },
  ];
  const totalBuggy = totalInvested(participantsBuggy); // 750 — but 300 extra chips are now off-table!
  const winnersBuggy = simulatePayout(participantsBuggy);

  console.log(D(`  collapsed investments: player=250 botA=250 botB=250  total=${fmt(totalBuggy)}`));
  console.log(D(`  winnings: player=${fmt(winnersBuggy['player'])} botA=${fmt(winnersBuggy['botA'])} botB=${fmt(winnersBuggy['botB'])}`));
  console.log(D(`  BUT: botA refund=50, botB refund=250 already returned to chips (300 total)`));
  console.log(D(`  Full end state: player=0, botA=${fmt(winnersBuggy['botA']+50)}, botB=${fmt(winnersBuggy['botB']+250)}`));

  // Now: 750 (pot) goes to botA (best hand). Plus chips already held: botA=50, botB=250.
  // Total end chips = 750 + 50 + 250 = 1050. ✓ conserved.
  // But distribution is wrong:
  const botAEnd = winnersBuggy['botA'] + 50;   // 750 + 50 = 800
  const botBEnd = winnersBuggy['botB'] + 250;  // 0 + 250 = 250
  const playerEnd = winnersBuggy['player'] + 0;

  const bugTotalEnd = botAEnd + botBEnd + playerEnd;
  check('chip conservation (still conserved in buggy path)', bugTotalEnd, 1050);

  // The bug: botA should have 850 but gets 800 (-50), botB should have 200 but gets 250 (+50)
  const botACorrect = 850;
  const botBCorrect = 200;
  const buggyBotADiff = botAEnd - botACorrect;
  const buggyBotBDiff = botBEnd - botBCorrect;

  console.log(Y(`\n  BUG ANALYSIS:`));
  console.log(Y(`    botA expected ${fmt(botACorrect)}, got ${fmt(botAEnd)} → short by ${fmt(-buggyBotADiff)}`));
  console.log(Y(`    botB expected ${fmt(botBCorrect)}, got ${fmt(botBEnd)} → excess of ${fmt(buggyBotBDiff)}`));
  console.log(Y(`    The side pot (100 chips) between botA and botB is lost.`));
  console.log(Y(`    50 chips that should be in the side pot are incorrectly held by botB.`));

  checkBool(
    'BUG CONFIRMED: botA underpaid by 50 (side pot not created)',
    botAEnd < botACorrect
  );
  checkBool(
    'BUG CONFIRMED: botB overpaid by 50 (got chips from collapsed side pot)',
    botBEnd > botBCorrect
  );
}

// ═════════════════════════════════════════════════════════════════════════════
console.log(B('\n══ STEP 1: chip conservation across 50 simulated payouts ══'));
// ═════════════════════════════════════════════════════════════════════════════
//
// Generates realistic poker investment scenarios.
//
// Validity constraint from poker rules:
//   For every folded participant F, at least one active (non-folded) participant A
//   must have A.investment >= F.investment. A player folds ONLY in response to a
//   bet/raise, which means at least the aggressor has matched that level.
//
// We build valid scenarios by:
//   1. Assigning stack sizes to all participants.
//   2. Choosing a random all-in amount (the final pot level).
//   3. Each participant either calls all-in (active) or folds at a random sub-level.
//   4. Ensuring at least one participant called the full level.

function randomInt(lo, hi) { return Math.floor(Math.random() * (hi - lo + 1)) + lo; }

let conservationViolations = 0;
const RUNS = 50;

for (let run = 0; run < RUNS; run++) {
  const n = randomInt(2, 6); // 2-6 players
  const maxLevel = randomInt(1, 10) * 100_000; // final pot level (what the big stack bet)

  const participants = [];
  let hasActive = false;

  for (let i = 0; i < n; i++) {
    const id = i === 0 ? 'player' : `bot${i - 1}`;
    // Each player either calls all-in at maxLevel or folds at a random sub-level.
    const goesAllIn = Math.random() < 0.6 || (!hasActive && i === n - 1); // last player guaranteed active if no one else
    let investment, folded;
    if (goesAllIn) {
      // Active: commits a random amount up to maxLevel (can be short stack)
      investment = randomInt(1, 10) * Math.floor(maxLevel / 10) || maxLevel;
      investment = Math.min(investment, maxLevel);
      folded = false;
      hasActive = true;
    } else {
      // Folded: committed up to some level that must be <= the maximum active investment so far.
      // Use a fraction of maxLevel to ensure there's always someone covering them.
      investment = randomInt(1, Math.max(1, Math.floor(maxLevel / 2 / 100_000))) * 100_000;
      investment = Math.min(investment, maxLevel - 1); // strictly less than maxLevel
      folded = true;
    }
    participants.push({ id, investment, folded, score: randomInt(0, 9) });
  }

  // Guarantee at least one active participant with maximum investment.
  const maxInv = Math.max(...participants.filter(p => !p.folded).map(p => p.investment), 0);
  const anyFoldedHigher = participants.some(p => p.folded && p.investment > maxInv);
  if (anyFoldedHigher) {
    // Fix: set the highest-invested folded player as active.
    const worst = participants.reduce((a, b) => (b.folded && b.investment > (a.investment || 0)) ? b : a, { investment: -1 });
    if (worst.investment > 0) worst.folded = false;
  }

  const total    = totalInvested(participants);
  const winnings = simulatePayout(participants);
  const paidOut  = totalWinnings(winnings);

  if (paidOut !== total) {
    conservationViolations++;
    console.log(R(`  Run ${run+1}: VIOLATION! total=${fmt(total)} paidOut=${fmt(paidOut)}`));
    console.log(R(`    participants: ${JSON.stringify(participants.map(p => ({ id: p.id, inv: p.investment, folded: p.folded })))}`));
  }
}

if (conservationViolations === 0) {
  console.log(G(`  ✓ All ${RUNS} randomized valid-scenario chip-conservation runs passed.`));
  passed++;
} else {
  console.log(R(`  ✗ ${conservationViolations}/${RUNS} runs violated chip conservation!`));
  failed++;
}

// ═════════════════════════════════════════════════════════════════════════════
// Summary
// ═════════════════════════════════════════════════════════════════════════════

console.log(`\n${'═'.repeat(60)}`);
console.log(B('  SIDE POT LOGIC SUMMARY'));
console.log(`${'═'.repeat(60)}`);
console.log(G(`  Passed: ${passed}`));
if (failed > 0) {
  console.log(R(`  FAILED: ${failed}`));
} else {
  console.log(G(`  Failed: 0`));
}
console.log();
if (failed === 0) {
  console.log(G('  ✓ buildSidePots / findPotWinners: correct (when given correct investments).'));
  // (The short all-in call path in BotPractice now leaves refunds to the end of
  // the betting round: bettingRound.uncalledTopBet, tests/unit/bots-betting-rules.test.mjs.)
} else {
  process.exit(1);
}
console.log();
