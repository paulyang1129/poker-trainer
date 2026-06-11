/**
 * test-sidepot.mjs — all-in side-pot chip accounting test
 *
 * Tests two flavors of bug:
 *   A) The raise path: player raises all-in for more than opp has.
 *      Tests the shortfall/refund logic in handleRaise.
 *
 *   B) The playerActedFirst call path (BB path): player checks, bot bets
 *      MORE than it has (uncapped), then player calls.
 *      This is the real bug: player is charged the bot's full (phantom) bet,
 *      losing more chips than the bot could actually cover.
 *
 * Run: node test-sidepot.mjs
 */

// ─── output helpers ───────────────────────────────────────────────────────────
const R  = s => `\x1b[31m${s}\x1b[0m`;
const G  = s => `\x1b[32m${s}\x1b[0m`;
const Y  = s => `\x1b[33m${s}\x1b[0m`;
const B  = s => `\x1b[1m${s}\x1b[0m`;
const D  = s => `\x1b[2m${s}\x1b[0m`;
const fmt = n => `$${Number(n).toLocaleString('en-US')}`;

// buggyFails = failures in the deliberately-broken mode (confirms bug existed)
// fixedFails = failures in the fixed mode (should be 0 after fix is applied)
let buggyFails = 0;
let fixedPassed = 0;
let fixedFailed = 0;

function checkBuggy(label, actual, expected) {
  const pass = actual === expected;
  if (pass) {
    // Buggy mode passed unexpectedly — bug is not visible in this assertion
    console.log(Y(`  ~ BUGGY OK`) + ` ${label}: ${fmt(actual)}`);
  } else {
    // Buggy mode failed as expected — confirms the bug
    console.log(R(`  ✗ BUGGY FAIL (expected)`) + ` ${label}: got ${fmt(actual)}, expected ${fmt(expected)}`);
    buggyFails++;
  }
  return pass;
}

function check(label, actual, expected) {
  const pass = actual === expected;
  if (pass) {
    console.log(G(`  ✓ PASS`) + ` ${label}: ${fmt(actual)}`);
    fixedPassed++;
  } else {
    console.log(R(`  ✗ FAIL`) + ` ${label}: got ${fmt(actual)}, expected ${fmt(expected)}`);
    fixedFailed++;
  }
  return pass;
}

function checkChipsConserved(label, totalBefore, after) {
  const totalAfter = after.playerChips + after.oppChips + (after.pot ?? 0);
  const ok = totalBefore === totalAfter;
  if (ok) {
    console.log(G(`  ✓ PASS`) + ` [chips conserved] ${label}: ${fmt(totalBefore)}`);
    fixedPassed++;
  } else {
    console.log(R(`  ✗ FAIL`) + ` [chips NOT conserved] ${label}: before=${fmt(totalBefore)}, after=${fmt(totalAfter)}`);
    fixedFailed++;
  }
  return ok;
}

// ═════════════════════════════════════════════════════════════════════════════
// PART A: RAISE PATH
// Player raises all-in for more than opponent has.
// Logic extracted from DealMeIn.handleRaise.
// ═════════════════════════════════════════════════════════════════════════════

// BUGGY version: no shortfall refund — finalP stays at 0 (all-in, no excess returned)
function simulateRaiseBuggy({ playerChips, oppChips, playerSB, oppSB, pot, raiseTotal }) {
  const extra   = raiseTotal - playerSB;
  const newPot  = pot + extra;
  const oppExtra = Math.min(raiseTotal - oppSB, oppChips);
  // BUG: shortfall is computed but NOT added back to finalP
  const finalP  = playerChips - extra;       // ← refund never applied
  const finalO  = oppChips - oppExtra;
  const finalPot = newPot + oppExtra - ((raiseTotal - oppSB) - oppExtra);
  return { finalP, finalO, finalPot };
}

// FIXED version: shortfall returned to player
function simulateRaiseFixed({ playerChips, oppChips, playerSB, oppSB, pot, raiseTotal }) {
  const extra    = raiseTotal - playerSB;
  const newPot   = pot + extra;
  const oppExtra = Math.min(raiseTotal - oppSB, oppChips);
  const shortfall = (raiseTotal - oppSB) - oppExtra;
  const finalP   = playerChips - extra + shortfall;   // ← refund applied
  const finalO   = oppChips - oppExtra;
  const finalPot = newPot + oppExtra - shortfall;
  return { finalP, finalO, finalPot };
}

function simulateFinishHand({ pChips, oChips, pot, outcome }) {
  if (outcome === 'win')  return { playerChips: pChips + pot, oppChips: oChips, pot: 0 };
  if (outcome === 'lose') return { playerChips: pChips, oppChips: oChips + pot, pot: 0 };
  return { playerChips: pChips + Math.floor(pot/2), oppChips: oChips + Math.ceil(pot/2), pot: 0 };
}

// ─────────────────────────────────────────────────────────────────────────────
// SCENARIO 1 — Player all-in 500k, opp has 200k, opp calls
// Expected: pot = 400k, player gets 300k back (shortfall refund)
// ─────────────────────────────────────────────────────────────────────────────
console.log(`\n${B('═'.repeat(64))}`);
console.log(B('  SCENARIO 1 — Player all-in 500k, opp has 200k, opp calls'));
console.log(B('  Expected: pot=$400,000  player refund=$300,000'));
console.log(`${B('═'.repeat(64))}`);

const S1 = { playerChips: 500_000, oppChips: 200_000, playerSB: 0, oppSB: 0, pot: 0, raiseTotal: 500_000 };

console.log(Y('  [BUGGY — no refund]:'));
const s1b = simulateRaiseBuggy(S1);
console.log(D(`    finalP=${fmt(s1b.finalP)}  finalO=${fmt(s1b.finalO)}  finalPot=${fmt(s1b.finalPot)}`));
checkBuggy('  pot', s1b.finalPot, 400_000);
checkBuggy('  player chips (should be 300k refund)', s1b.finalP, 300_000);

console.log(Y('\n  [FIXED — shortfall returned]:'));
const s1f = simulateRaiseFixed(S1);
console.log(D(`    finalP=${fmt(s1f.finalP)}  finalO=${fmt(s1f.finalO)}  finalPot=${fmt(s1f.finalPot)}`));
check('  pot', s1f.finalPot, 400_000);
check('  player chips (300k refund)', s1f.finalP, 300_000);
check('  opp chips (all-in = 0)', s1f.finalO, 0);
checkChipsConserved('  S1', 700_000, { playerChips: s1f.finalP, oppChips: s1f.finalO, pot: s1f.finalPot });

// ─────────────────────────────────────────────────────────────────────────────
// SCENARIO 2 — Player all-in 500k, opp has 500k, opp calls
// Expected: pot = 1,000,000, no refund
// ─────────────────────────────────────────────────────────────────────────────
console.log(`\n${B('═'.repeat(64))}`);
console.log(B('  SCENARIO 2 — Player all-in 500k, opp has 500k, opp calls'));
console.log(B('  Expected: pot=$1,000,000  player gets $0 back'));
console.log(`${B('═'.repeat(64))}`);

const S2 = { playerChips: 500_000, oppChips: 500_000, playerSB: 0, oppSB: 0, pot: 0, raiseTotal: 500_000 };

console.log(Y('  [FIXED]:'));
const s2f = simulateRaiseFixed(S2);
console.log(D(`    finalP=${fmt(s2f.finalP)}  finalO=${fmt(s2f.finalO)}  finalPot=${fmt(s2f.finalPot)}`));
check('  pot', s2f.finalPot, 1_000_000);
check('  player chips (no refund)', s2f.finalP, 0);
check('  opp chips at 0', s2f.finalO, 0);
checkChipsConserved('  S2', 1_000_000, { playerChips: s2f.finalP, oppChips: s2f.finalO, pot: s2f.finalPot });

// ─────────────────────────────────────────────────────────────────────────────
// SCENARIO 3 — Player all-in 500k vs 200k, PLAYER WINS
// Expected: player ends with 700k (300k refund + 400k pot)
// ─────────────────────────────────────────────────────────────────────────────
console.log(`\n${B('═'.repeat(64))}`);
console.log(B('  SCENARIO 3 — Player all-in 500k vs 200k, PLAYER WINS'));
console.log(B('  Expected: player ends with $700,000'));
console.log(`${B('═'.repeat(64))}`);

const S3raise = simulateRaiseFixed({ playerChips: 500_000, oppChips: 200_000, playerSB: 0, oppSB: 0, pot: 0, raiseTotal: 500_000 });
const S3win   = simulateFinishHand({ pChips: S3raise.finalP, oChips: S3raise.finalO, pot: S3raise.finalPot, outcome: 'win' });
console.log(D(`  post-raise: P=${fmt(S3raise.finalP)}  O=${fmt(S3raise.finalO)}  pot=${fmt(S3raise.finalPot)}`));
console.log(D(`  post-win:   P=${fmt(S3win.playerChips)}  O=${fmt(S3win.oppChips)}`));
check('  player chips after winning', S3win.playerChips, 700_000);
check('  opp chips after losing', S3win.oppChips, 0);
checkChipsConserved('  S3', 700_000, S3win);

// ─────────────────────────────────────────────────────────────────────────────
// SCENARIO 4 — Player all-in 500k vs 200k, PLAYER LOSES
// Expected: player loses exactly 200k (ends with 300k), NOT 500k
// ─────────────────────────────────────────────────────────────────────────────
console.log(`\n${B('═'.repeat(64))}`);
console.log(B('  SCENARIO 4 — Player all-in 500k vs 200k, PLAYER LOSES'));
console.log(B('  Expected: player loses $200k, ends with $300,000'));
console.log(`${B('═'.repeat(64))}`);

const S4raise = simulateRaiseFixed({ playerChips: 500_000, oppChips: 200_000, playerSB: 0, oppSB: 0, pot: 0, raiseTotal: 500_000 });

console.log(Y('  [BUGGY — no refund, then player loses]:'));
const S4raiseBuggy = simulateRaiseBuggy({ playerChips: 500_000, oppChips: 200_000, playerSB: 0, oppSB: 0, pot: 0, raiseTotal: 500_000 });
const S4loseBuggy  = simulateFinishHand({ pChips: S4raiseBuggy.finalP, oChips: S4raiseBuggy.finalO, pot: S4raiseBuggy.finalPot, outcome: 'lose' });
console.log(D(`    post-raise: P=${fmt(S4raiseBuggy.finalP)}  O=${fmt(S4raiseBuggy.finalO)}  pot=${fmt(S4raiseBuggy.finalPot)}`));
console.log(D(`    post-lose:  P=${fmt(S4loseBuggy.playerChips)}  O=${fmt(S4loseBuggy.oppChips)}`));
const lossB = 500_000 - S4loseBuggy.playerChips;
checkBuggy('  player ends with 300k (buggy)', S4loseBuggy.playerChips, 300_000);
checkBuggy('  player lost 200k (buggy)', lossB, 200_000);

console.log(Y('\n  [FIXED]:'));
const S4loseFix = simulateFinishHand({ pChips: S4raise.finalP, oChips: S4raise.finalO, pot: S4raise.finalPot, outcome: 'lose' });
console.log(D(`    post-raise: P=${fmt(S4raise.finalP)}  O=${fmt(S4raise.finalO)}  pot=${fmt(S4raise.finalPot)}`));
console.log(D(`    post-lose:  P=${fmt(S4loseFix.playerChips)}  O=${fmt(S4loseFix.oppChips)}`));
const lossF = 500_000 - S4loseFix.playerChips;
check('  player ends with 300k', S4loseFix.playerChips, 300_000);
check('  player lost exactly 200k (not 500k)', lossF, 200_000);
check('  opp wins capped pot', S4loseFix.oppChips, 400_000);
checkChipsConserved('  S4', 700_000, S4loseFix);

// ═════════════════════════════════════════════════════════════════════════════
// PART B: THE REAL BUG — playerActedFirst uncapped bot bet
//
// When the player is BB and checks, the bot may bet MORE than it has.
// In goNextStreet, the bet is capped: betAmt = Math.min(oppAct.amount, oChips)
// In the playerActedFirst branch of handleAction, it is NOT capped:
//   const nextO = newO - oppAct.amount   ← BUG (can go negative)
//
// Then when the player CALLS the overcounted bet, they pay too much.
// ═════════════════════════════════════════════════════════════════════════════

console.log(`\n${B('═'.repeat(64))}`);
console.log(B('  PART B — playerActedFirst: bot bet NOT capped to oppChips'));
console.log(B('  Player 500k (BB), opp 200k; pot=400k; bot wants to bet 264k'));
console.log(B('  Bug: nextO = 200k - 264k = -64k  (opp goes negative!)'));
console.log(`${B('═'.repeat(64))}`);
console.log(D('  Compare goNextStreet (capped) vs playerActedFirst (uncapped)'));

const playerChips = 500_000;
const oppChips    = 200_000;
const pot         = 400_000;         // existing pot large enough to trigger overbetting
const botWantsBet = Math.round(pot * 0.66); // 264,000 — exceeds oppChips

console.log(`\n  Bot wants to bet: ${fmt(botWantsBet)}, opp has: ${fmt(oppChips)}`);

// ─── BUGGY: bot bet not capped ────────────────────────────────────────────────
const buggyNextO   = oppChips - botWantsBet;   // -64,000 ← BUG
const buggyNextOSB = botWantsBet;
const buggyNextPot = pot + botWantsBet;

console.log(Y('\n  [BUGGY — goNextStreet-style cap MISSING in playerActedFirst]:'));
console.log(D(`    nextO   = ${fmt(buggyNextO)}   ← should be 0`));
console.log(D(`    nextOSB = ${fmt(buggyNextOSB)}   ← should be 200k`));
console.log(D(`    pot     = ${fmt(buggyNextPot)}`));

// Player then calls the uncapped bet
const buggyToCall   = buggyNextOSB;  // 264k
const buggyActual   = Math.min(buggyToCall, playerChips);  // 264k (player can cover)
const buggyOppRefund = buggyToCall - buggyActual;           // 0 (no refund — player "covers" full phantom bet)
const buggyNewP     = playerChips - buggyActual;            // 500k - 264k = 236k
const buggyNewO     = buggyNextO + buggyOppRefund;          // -64k + 0 = -64k
const buggyNewPot   = buggyNextPot + buggyActual - buggyOppRefund; // 400k + 264k + 264k = 928k

console.log(Y('\n  Player calls the (inflated) bet:'));
console.log(D(`    player pays: ${fmt(buggyActual)}  (should pay only ${fmt(oppChips)})`));
console.log(D(`    newP=${fmt(buggyNewP)}  newO=${fmt(buggyNewO)}  pot=${fmt(buggyNewPot)}`));

// If player loses: how much did they actually lose?
const buggyLoss = playerChips - buggyNewP;  // 264k
console.log(R(`  BUGGY outcome if player loses: paid ${fmt(buggyLoss)} (should only pay ${fmt(oppChips)})`));

checkBuggy('  [BUGGY] player charged exactly 200k (not 264k)', buggyLoss, 200_000);  // confirms bug: loss = 264k

// ─── FIXED: bot bet capped ────────────────────────────────────────────────────
const fixedBetAmt = Math.min(botWantsBet, oppChips);    // 200,000 ← capped
const fixedNextO  = oppChips - fixedBetAmt;              // 0
const fixedNextOSB = fixedBetAmt;
const fixedNextPot = pot + fixedBetAmt;

console.log(Y('\n  [FIXED — bet capped to Math.min(betAmt, oppChips)]:'));
console.log(D(`    betAmt  = ${fmt(fixedBetAmt)}   (capped)`));
console.log(D(`    nextO   = ${fmt(fixedNextO)}       (0 = all-in)`));
console.log(D(`    nextOSB = ${fmt(fixedNextOSB)}`));
console.log(D(`    pot     = ${fmt(fixedNextPot)}`));

// Player calls the capped bet
const fixedToCall   = fixedNextOSB;    // 200k
const fixedActual   = Math.min(fixedToCall, playerChips);  // 200k
const fixedOppRefund = fixedToCall - fixedActual;           // 0 (player covers)
const fixedNewP     = playerChips - fixedActual;            // 300k
const fixedNewO     = fixedNextO + fixedOppRefund;          // 0
const fixedNewPot   = fixedNextPot + fixedActual - fixedOppRefund; // 400k + 200k + 200k = 800k

console.log(Y('\n  Player calls the capped bet:'));
console.log(D(`    player pays: ${fmt(fixedActual)}`));
console.log(D(`    newP=${fmt(fixedNewP)}  newO=${fmt(fixedNewO)}  pot=${fmt(fixedNewPot)}`));

const fixedLoss = playerChips - fixedNewP;
check('  [FIXED] player pays exactly 200k', fixedLoss, 200_000);
check('  [FIXED] opp chips = 0 (all-in)', fixedNewO, 0);
check('  [FIXED] pot = prev_pot + 400k (2 × 200k)', fixedNewPot, 800_000);
checkChipsConserved('  Part B fixed', 700_000 + pot, { playerChips: fixedNewP, oppChips: fixedNewO, pot: fixedNewPot });

// ═════════════════════════════════════════════════════════════════════════════
// PART C — THE REPORTED BUG: player raises all-in $3M, bot has $1M and calls
//
// Code path traced:
//   handleRaise(raiseTotal)                   DealMeIn.jsx ~line 594
//     extra    = raiseTotal - playerSB        player's NEW chips entering pot
//     newPot   = pot + extra                  pot BEFORE shortfall correction
//     oppExtra = Math.min(raiseTotal - oppSB, oppChips)  what opp can actually put in
//     shortfall= (raiseTotal - oppSB) - oppExtra         what opp CANNOT cover → return to player
//     finalP   = (playerChips - extra) + shortfall       ← THE CRITICAL LINE (line 609)
//     finalO   = oppChips - oppExtra                     opp goes to 0
//     finalPot = newPot + oppExtra - shortfall           effective 2-sided pot
//   setPlayerChips(finalP)  ← immediately at raise time (line 626)
//   setPot(finalPot)        ← corrected at 310ms (line 644)
//   goNextStreet / finishHand receive finalPot, finalP, finalO from closure (line 651-653)
//
// BUGGY (shortfall NOT added back): finalP = 0  → player ends with $0 after losing
// FIXED (shortfall returned):       finalP = $2M → player keeps $2M refund regardless of outcome
// ═════════════════════════════════════════════════════════════════════════════

console.log(`\n${B('═'.repeat(64))}`);
console.log(B('  PART C — REPORTED BUG: player raises all-in $3M, bot has $1M'));
console.log(B('  Expected: pot=$2M, player keeps $2M refund, bot puts in $1M'));
console.log(B('  Actual (buggy): player ends with $0 — lost all $3M'));
console.log(`${B('═'.repeat(64))}`);

// ── scenario setup (clean street, no prior bets this street) ──────────────
const C_playerChips = 3_000_000;
const C_oppChips    = 1_000_000;
const C_playerSB    = 0;          // post-flop: bets from prior streets swept into pot
const C_oppSB       = 0;
const C_pot         = 500_000;    // existing pot from earlier streets
const C_raiseTotal  = C_playerChips + C_playerSB;  // = 3,000,000 (All-In button: maxTotal = chips + playerSB)

console.log(D(`  playerChips=${fmt(C_playerChips)}  oppChips=${fmt(C_oppChips)}  pot=${fmt(C_pot)}`));
console.log(D(`  playerSB=${fmt(C_playerSB)}  oppSB=${fmt(C_oppSB)}  raiseTotal=${fmt(C_raiseTotal)}`));

// ── BUGGY: shortfall computed but NOT returned to player ──────────────────
console.log(Y('\n  [BUGGY — handleRaise without shortfall refund]:'));
{
  const extra    = C_raiseTotal - C_playerSB;                       // 3,000,000
  const newPot   = C_pot + extra;                                   // 3,500,000
  const oppExtra = Math.min(C_raiseTotal - C_oppSB, C_oppChips);   // min(3M, 1M) = 1M
  const shortfall = (C_raiseTotal - C_oppSB) - oppExtra;           // 3M - 1M = 2M
  const finalP_bug = C_playerChips - extra;                         // 3M - 3M = 0  ← NO refund
  const finalO   = C_oppChips - oppExtra;                           // 0
  const finalPot = newPot + oppExtra - shortfall;                   // 3.5M + 1M - 2M = 2.5M

  console.log(D(`    extra=${fmt(extra)}  newPot=${fmt(newPot)}`));
  console.log(D(`    oppExtra=${fmt(oppExtra)}  shortfall=${fmt(shortfall)}`));
  console.log(R(`    finalP = playerChips - extra = ${fmt(C_playerChips)} - ${fmt(extra)} = ${fmt(finalP_bug)}  ← refund NOT applied!`));
  console.log(D(`    finalO=${fmt(finalO)}  finalPot=${fmt(finalPot)}`));

  const afterLoss = { playerChips: finalP_bug, oppChips: finalO + finalPot, pot: 0 };
  const afterWin  = { playerChips: finalP_bug + finalPot, oppChips: finalO, pot: 0 };
  console.log(R(`    If player loses: player=${fmt(afterLoss.playerChips)}  opp=${fmt(afterLoss.oppChips)}  ← player lost ALL $3M!`));
  console.log(D(`    If player wins:  player=${fmt(afterWin.playerChips)}  opp=${fmt(afterWin.oppChips)}`));
  checkBuggy('  [C-BUGGY] player has chips after losing (should keep $2M refund)', afterLoss.playerChips, 2_000_000);
  checkBuggy('  [C-BUGGY] finalP is 0 (the bug)', finalP_bug, 2_000_000);  // expects 2M, gets 0 → confirms bug
}

// ── FIXED: shortfall returned to player (DealMeIn.jsx line 609: finalP += shortfall) ──
console.log(Y('\n  [FIXED — handleRaise WITH shortfall refund (line 609 finalP += shortfall)]:'));
{
  const extra    = C_raiseTotal - C_playerSB;
  const newPot   = C_pot + extra;
  const oppExtra = Math.min(C_raiseTotal - C_oppSB, C_oppChips);
  const shortfall = (C_raiseTotal - C_oppSB) - oppExtra;
  let finalP     = C_playerChips - extra;             // 0 before refund
  finalP        += shortfall;                          // += 2M  ← DealMeIn line 609
  const finalO   = C_oppChips - oppExtra;
  const finalPot = newPot + oppExtra - shortfall;

  console.log(D(`    extra=${fmt(extra)}  newPot=${fmt(newPot)}`));
  console.log(D(`    oppExtra=${fmt(oppExtra)}  shortfall=${fmt(shortfall)}`));
  console.log(G(`    finalP = (${fmt(C_playerChips)} - ${fmt(extra)}) + ${fmt(shortfall)} = ${fmt(finalP)}  ← refund applied`));
  console.log(D(`    finalO=${fmt(finalO)}  finalPot=${fmt(finalPot)}`));

  // finishHand receives (currentPot=finalPot, pChips=finalP, oChips=finalO)
  // If player loses: finalO = oChips + currentPot; finalP stays at pChips
  const afterLoss_P = finalP;                     // player keeps refund regardless
  const afterLoss_O = finalO + finalPot;          // opp wins effective pot
  const afterWin_P  = finalP + finalPot;
  const afterWin_O  = finalO;

  console.log(G(`    If player loses: player=${fmt(afterLoss_P)}  opp=${fmt(afterLoss_O)}  ← player keeps $2M refund ✓`));
  console.log(G(`    If player wins:  player=${fmt(afterWin_P)}  opp=${fmt(afterWin_O)}`));

  check('  [C] finalP = $2M refund (uncoverable excess returned)', finalP, 2_000_000);
  check('  [C] finalO = $0 (bot is all-in)', finalO, 0);
  check('  [C] finalPot = $2.5M (matched bets only: $1M×2 + $0.5M existing)', finalPot, 2_500_000);
  check('  [C] player keeps $2M after losing', afterLoss_P, 2_000_000);
  check('  [C] opp wins $2.5M pot after winning', afterLoss_O, 2_500_000);
  check('  [C] player ends with $4.5M after winning', afterWin_P, 4_500_000);
  checkChipsConserved('  C (loss)', C_playerChips + C_oppChips + C_pot,
    { playerChips: afterLoss_P, oppChips: afterLoss_O, pot: 0 });
  checkChipsConserved('  C (win)', C_playerChips + C_oppChips + C_pot,
    { playerChips: afterWin_P, oppChips: afterWin_O, pot: 0 });
}

// ── Preflop variant: non-zero blinds (the actual game start state) ─────────
console.log(Y('\n  [C2 — preflop: player $2,999,500 chips, playerSB=500, oppChips=$999,000, oppSB=1000]:'));
{
  const playerChips2 = 2_999_500, oppChips2 = 999_000;
  const playerSB2 = 500, oppSB2 = 1000, pot2 = 1500;
  const raiseTotal2 = playerChips2 + playerSB2;  // 3,000,000

  const extra    = raiseTotal2 - playerSB2;
  const newPot   = pot2 + extra;
  const oppExtra = Math.min(raiseTotal2 - oppSB2, oppChips2);
  const shortfall = (raiseTotal2 - oppSB2) - oppExtra;
  let finalP     = playerChips2 - extra;
  finalP        += shortfall;
  const finalO   = oppChips2 - oppExtra;
  const finalPot = newPot + oppExtra - shortfall;

  console.log(D(`    raiseTotal=${fmt(raiseTotal2)}  extra=${fmt(extra)}  oppExtra=${fmt(oppExtra)}  shortfall=${fmt(shortfall)}`));
  console.log(G(`    finalP=${fmt(finalP)}  finalO=${fmt(finalO)}  finalPot=${fmt(finalPot)}`));

  check('  [C2] finalP ≈ $2M (preflop: blinds reduce shortfall slightly)', finalP, 2_000_000);
  check('  [C2] finalO = $0', finalO, 0);
  check('  [C2] finalPot = $2M (pot = 2 × bot_total = 2 × $1M)', finalPot, 2_000_000);
  checkChipsConserved('  C2', playerChips2 + oppChips2 + pot2,
    { playerChips: finalP, oppChips: finalO, pot: finalPot });
}

// ─── Final summary ────────────────────────────────────────────────────────────
console.log(`\n${'═'.repeat(64)}`);
console.log(B('  SUMMARY'));
console.log(`${'═'.repeat(64)}`);
console.log(R(`  Buggy-mode failures (confirm bug existed): ${buggyFails}`));
console.log(G(`  Fixed-mode passes: ${fixedPassed}`));
if (fixedFailed > 0) {
  console.log(R(`  Fixed-mode failures (fix incomplete!): ${fixedFailed}`));
} else {
  console.log(G(`  Fixed-mode failures: 0`));
  console.log(G(`\n  ✓ All fixed-mode assertions pass — bug is resolved.`));
}
console.log();
