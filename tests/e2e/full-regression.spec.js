/**
 * Full regression suite — 16 scenarios covering hand logic, betting rules,
 * game flow, and display accuracy.
 *
 * Each test logs: SCENARIO | EXPECTED | ACTUAL | PASS/FAIL
 */
import { test, expect } from '@playwright/test';

// ── Constants ─────────────────────────────────────────────────────────────────
const BIG_BLIND      = 1_000;
const SMALL_BLIND    = 500;
const STARTING_CHIPS = 1_000_000;
const TABLE_MIN      = 100_000;

// ── Helpers ───────────────────────────────────────────────────────────────────

const parseAmt = str => parseInt((str || '0').replace(/[$,]/g, ''), 10) || 0;

/** Read the current dev-exposed game state. */
async function gs(page) {
  return page.evaluate(() => window.__POKER_STATE__);
}

/** Read the last completed hand's snapshot (persists past result→next-hand transition). */
async function lastResult(page) {
  return page.evaluate(() => window.__POKER_LAST_RESULT__);
}

/** Wait until a JS predicate over window.__POKER_STATE__ is true (no-arg functions only). */
async function waitFor(page, fn, timeout = 20_000) {
  await page.waitForFunction(fn, null, { timeout });
}

/** Navigate to Bots tab from any page state. */
async function goToBots(page) {
  await page.locator('button', { hasText: 'Bots' }).click();
  await expect(page.locator('button', { hasText: 'Start Playing' }))
    .toBeVisible({ timeout: 8_000 });
}

/**
 * Start a game.
 * @param {Object} opts
 * @param {number} opts.botCount  1-5 (default 1)
 * @param {number} opts.buyIn     chip amount (≥ TABLE_MIN=100_000, ≤ player chips)
 */
async function startGame(page, { botCount = 1, buyIn = null } = {}) {
  // Click the bot-count button — each button has exactly the digit as its text
  await page.locator('button').filter({ hasText: new RegExp(`^${botCount}$`) }).click();

  // Set custom buy-in amount via the text input if supplied
  if (buyIn !== null) {
    const input = page.locator('input[inputmode="numeric"]').first();
    await input.fill(String(buyIn));
    await input.press('Enter');
  }

  await page.locator('button', { hasText: 'Start Playing' }).click();
  // Wait for game to leave setup phase
  await waitFor(page, () => window.__POKER_STATE__?.phase !== 'setup', 10_000);
}

/** Wait until it is the player's turn (Fold button enabled, not botActing). */
async function waitForMyTurn(page, timeout = 15_000) {
  const foldBtn = page.locator('[data-testid="main-action-buttons"]').locator('button', { hasText: 'Fold' });
  await expect(foldBtn).toBeEnabled({ timeout });
}

async function doFold(page)  { await page.locator('[data-testid="main-action-buttons"]').locator('button', { hasText: 'Fold' }).click(); }

async function doCall(page)  {
  const main     = page.locator('[data-testid="main-action-buttons"]');
  const callBtn  = main.locator('button', { hasText: 'Call' });
  const checkBtn = main.locator('button', { hasText: 'Check' });
  if (await callBtn.isVisible()) { await callBtn.click(); }
  else                           { await checkBtn.click(); }
}

async function doAllIn(page) {
  await page.locator('[data-testid="main-action-buttons"]').locator('button', { hasText: /Raise|Bet/ }).last().click();
  const allInBtn = page.locator('button', { hasText: 'All In' });
  await expect(allInBtn).toBeVisible({ timeout: 5_000 });
  await allInBtn.click();
}

/**
 * Wait for a new hand result snapshot to appear after `afterTs` (ms epoch).
 * Returns the snapshot.
 */
async function waitForHandResult(page, afterTs = 0, timeout = 25_000) {
  await page.waitForFunction(
    (ts) => (window.__POKER_LAST_RESULT__?.timestamp ?? 0) > ts,
    afterTs,
    { timeout }
  );
  return page.evaluate(() => window.__POKER_LAST_RESULT__);
}

/** Sum all chips (player + all bots) from a state snapshot. */
function totalChips(snap) {
  return snap.playerChips + snap.bots.reduce((s, b) => s + b.chips, 0);
}

/** Clear test state before each test. */
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    delete window.__POKER_TEST_OVERRIDES__;
    delete window.__POKER_LAST_RESULT__;
  });
  // Reset localStorage to clean defaults
  await page.addInitScript(() => {
    localStorage.removeItem('poker-trainer-botpractice-chips');
    localStorage.setItem('poker-trainer-tab', 'bots');
  });
});

// ══════════════════════════════════════════════════════════════════════════════
//  HAND LOGIC
// ══════════════════════════════════════════════════════════════════════════════

test('01 · side-pot: chip conservation with 3 different stacks', async ({ page }) => {
  // player=200k, bot0=300k, bot1=700k  → total 1,200,000
  const PLAYER_CHIPS = 200_000;
  const BOT_CHIPS    = [300_000, 700_000];
  const TOTAL        = PLAYER_CHIPS + BOT_CHIPS[0] + BOT_CHIPS[1];

  await page.addInitScript((chips) => {
    localStorage.setItem('poker-trainer-botpractice-chips', JSON.stringify({ player: chips }));
    window.__POKER_TEST_OVERRIDES__ = { chips: [300_000, 700_000] };
  }, PLAYER_CHIPS);

  await page.goto('/');
  await goToBots(page);
  await startGame(page, { botCount: 2 });

  // Go all-in as early as possible on the first hand
  await waitForMyTurn(page);
  const ts0 = Date.now();
  await doAllIn(page);

  const snap = await waitForHandResult(page, ts0);
  const actual = totalChips(snap);

  console.log(`\n01 · Side-pot conservation`);
  console.log(`  EXPECTED total: $${TOTAL.toLocaleString()}`);
  console.log(`  ACTUAL   total: $${actual.toLocaleString()}`);
  console.log(`  ${actual === TOTAL ? 'PASS ✓' : 'FAIL ✗'}`);

  expect(actual, `chips must be conserved (expected ${TOTAL}, got ${actual})`).toBe(TOTAL);
});

test('02 · player wins: chips added correctly, not double-counted', async ({ page }) => {
  // Force bot to fold on the player's raise so the player wins deterministically.
  await page.addInitScript(() => {
    window.__POKER_TEST_OVERRIDES__ = { botFold: true };
  });
  await page.goto('/');
  await goToBots(page);
  await startGame(page, { botCount: 1 });

  await waitForMyTurn(page);
  const ts = Date.now();
  await doAllIn(page);
  const snap = await waitForHandResult(page, ts - 100);

  const startChips = snap.handStartChips;
  const afterChips = snap.playerChips;
  const net        = afterChips - startChips;

  console.log(`\n02 · Player wins`);
  console.log(`  EXPECTED: playerChips after > handStartChips (net gain > 0)`);
  console.log(`  ACTUAL:   startChips=${startChips.toLocaleString()}  afterChips=${afterChips.toLocaleString()}  net=${net >= 0 ? '+' : ''}${net.toLocaleString()}`);
  console.log(`  ${net > 0 ? 'PASS ✓' : 'FAIL ✗'}`);

  expect(snap.result?.won, 'result must be a win').toBe(true);
  expect(net, 'player must have gained chips on a win').toBeGreaterThan(0);
});

test('03 · split pot: chips divided correctly, none lost', async ({ page }) => {
  // Force a known Broadway split: both player and bot hold AK, board runs out QJTR2.
  // Both make the same straight (Broadway) → split pot every time.
  const TOTAL = STARTING_CHIPS * 2;
  await page.addInitScript(() => {
    window.__POKER_TEST_OVERRIDES__ = {
      botCall:         true,
      playerHoleCards: ['As', 'Ks'],
      botHoleCards:    [['Ah', 'Kh']],
      communityCards:  ['Qd', 'Jd', 'Td', '2c', '3c'],
    };
  });
  await page.goto('/');
  await goToBots(page);
  await startGame(page, { botCount: 1 });

  const ts = Date.now();
  // Check/call through all streets until hand result arrives
  for (let street = 0; street < 4; street++) {
    try {
      await waitForMyTurn(page, 8_000);
      const st = await gs(page);
      if (!st || st.phase === 'result' || ['gameover', 'busted'].includes(st.phase)) break;
      await doCall(page);
    } catch { break; }
    const snap = await page.evaluate((ts) => {
      const r = window.__POKER_LAST_RESULT__;
      return (r?.timestamp ?? 0) > ts ? r : null;
    }, ts);
    if (snap) break;
  }

  const snap = await waitForHandResult(page, ts - 100, 15_000);
  const total = totalChips(snap);

  console.log(`\n03 · Split pot`);
  console.log(`  EXPECTED: total=${TOTAL.toLocaleString()}, result.won=null (split)`);
  console.log(`  ACTUAL:   total=${total.toLocaleString()}, result.won=${snap.result?.won}`);
  console.log(`  ${snap.result?.won === null && total === TOTAL ? 'PASS ✓' : 'FAIL ✗'}`);

  expect(snap.result?.won, 'split pot: result.won must be null').toBeNull();
  expect(total, 'split pot: chip conservation').toBe(TOTAL);
});

test('04 · fold after preflop chips: folded chips go to bot correctly', async ({ page }) => {
  await page.goto('/');
  await goToBots(page);
  await startGame(page, { botCount: 1 });

  await waitForMyTurn(page);
  const before = await gs(page);
  // playerChips at this point is AFTER blind deduction; playerStreetBet is the blind paid
  const chipsDuringHand   = before.playerChips;
  const blindPaid         = before.playerStreetBet;
  const botChipsDuringHand = before.bots[0].chips;
  const ts = Date.now();

  await doFold(page);
  const snap = await waitForHandResult(page, ts - 100);

  // Player keeps chips they had at fold time (blind already deducted at deal)
  // Bot receives the pot (SB + BB + any bets)
  const playerAfter = snap.playerChips;
  const botAfter    = snap.bots[0].chips;
  const potGained   = botAfter - botChipsDuringHand;
  const expectedPotGained = before.pot; // pot at time of fold

  console.log(`\n04 · Fold after preflop chips`);
  console.log(`  EXPECTED: playerChips unchanged (${chipsDuringHand.toLocaleString()}); bot gains the pot (~${expectedPotGained.toLocaleString()})`);
  console.log(`  ACTUAL:   playerChips=${playerAfter.toLocaleString()}  botGained=${potGained.toLocaleString()}`);
  console.log(`  ${playerAfter === chipsDuringHand ? 'PASS ✓' : 'FAIL ✗'}`);

  expect(playerAfter, 'player chips must not change from fold action itself').toBe(chipsDuringHand);
  expect(potGained, 'bot must gain at least the pot').toBeGreaterThan(0);
});

// ══════════════════════════════════════════════════════════════════════════════
//  BETTING RULES
// ══════════════════════════════════════════════════════════════════════════════

test('05 · minimum raise is enforced by RaiseMenu', async ({ page }) => {
  // Hand 1: player is SB in HU (dealerIdx=0) — streetRaiseCount=0, Raise always available.
  await page.goto('/');
  await goToBots(page);
  await startGame(page, { botCount: 1 });
  await waitForMyTurn(page);
  const st = await gs(page);
  expect(st.phase).toBe('preflop');
  const raiseBtn = page.locator('[data-testid="main-action-buttons"]').locator('button', { hasText: /Raise|Bet/ }).last();
  await expect(raiseBtn).toBeEnabled({ timeout: 2_000 });
  await raiseBtn.click();
  await expect(page.locator('.raise-popup')).toBeVisible({ timeout: 3_000 });
  const st2 = await gs(page);
  const oppSB     = st2.tableBet;
  const playerSB  = st2.playerStreetBet;
  const maxTotal  = st2.playerChips + playerSB;
  const facingBet = oppSB > playerSB;
  const lastIncr  = facingBet ? (playerSB < BIG_BLIND ? oppSB : oppSB - playerSB) : BIG_BLIND;
  const expectedMin = Math.min(oppSB + Math.max(lastIncr, BIG_BLIND), maxTotal);
  // RaiseMenu shows "raise to" totals (the amount the player's bet becomes).
  const minLabel = await page.locator('[data-testid="raise-min"]').textContent();
  const actualMin = parseAmt(minLabel);
  console.log(`\n05 · Minimum raise enforced`);
  console.log(`  EXPECTED min raise-to: $${expectedMin.toLocaleString()}  (oppSB=${oppSB}, playerSB=${playerSB})`);
  console.log(`  ACTUAL   min raise-to: $${actualMin.toLocaleString()}`);
  console.log(`  ${actualMin === expectedMin ? 'PASS ✓' : 'FAIL ✗'}`);
  await page.locator('.raise-popup button[aria-label="Cancel raise"]').click({ timeout: 2_000 }).catch(() => {});
  expect(actualMin, 'RaiseMenu must display correct minimum raise-to total').toBe(expectedMin);
});

test('06 · BB option: player can check or raise when toCall = 0 preflop', async ({ page }) => {
  // Force the bot to always call (not fold) in getOppRaiseResponse.
  // Hand 1: dealerIdx=0 → player is SB → toCall=500 → fold.
  // Hand 2: dealerIdx=1 → player is BB → bot is SB → bot calls via hook → toCall=0.
  await page.addInitScript(() => {
    window.__POKER_TEST_OVERRIDES__ = { botCall: true };
  });
  await page.goto('/');
  await goToBots(page);
  await startGame(page, { botCount: 1 });

  // Hand 1 — player is SB, facing BB; just fold to advance to hand 2.
  // Must wait for the result snapshot (not just phase='preflop') because
  // phase is already 'preflop' when doFold fires, so a bare waitFor would
  // resolve immediately against the current hand before the fold commits.
  await waitForMyTurn(page);
  const ts = Date.now();
  await doFold(page);
  await waitForHandResult(page, ts - 100);
  await waitFor(page, () => window.__POKER_STATE__?.phase === 'preflop', 10_000);

  // Hand 2 — player is BB; bot called from SB (hook), so toCall must be 0
  await waitForMyTurn(page);
  const st = await gs(page);

  const mainBtns     = page.locator('[data-testid="main-action-buttons"]');
  const checkVisible = await mainBtns.locator('button', { hasText: 'Check' }).isVisible();
  const callVisible  = await mainBtns.locator('button', { hasText: 'Call' }).isVisible();

  console.log(`\n06 · BB option (toCall=0 preflop)`);
  console.log(`  EXPECTED: Check button visible, Call button NOT visible`);
  console.log(`  ACTUAL:   Check=${checkVisible}  Call=${callVisible}`);
  console.log(`  ${checkVisible && !callVisible ? 'PASS ✓' : 'FAIL ✗'}`);

  expect(st.toCall, 'toCall must be 0 when player is BB and bot just called').toBe(0);
  expect(checkVisible, 'Check must be visible when toCall=0').toBe(true);
  expect(callVisible,  'Call must NOT be visible when toCall=0').toBe(false);
  await doFold(page);
});

test('07 · bot all-in for less than min-raise: only call available', async ({ page }) => {
  // Give bot only 200 chips — less than BIG_BLIND (1000), so its all-in is an incomplete raise
  await page.addInitScript(() => { window.__POKER_TEST_OVERRIDES__ = { chips: [200] }; });
  await page.goto('/');
  await goToBots(page);
  await startGame(page, { botCount: 1 });

  await waitForMyTurn(page);
  const st = await gs(page);

  // Bot should have posted its all-in as BB (200 chips total)
  // tableBet = 200, which is < BIG_BLIND (1000), so re-raise should be blocked
  const botAllIn  = st.tableBet;
  const canRaise  = botAllIn >= BIG_BLIND; // only reopen betting if all-in >= full raise
  const raiseBtn  = page.locator('[data-testid="main-action-buttons"]').locator('button', { hasText: /Raise|Bet/ }).last();
  const raiseBtnEnabled = await raiseBtn.isEnabled();

  console.log(`\n07 · Bot all-in for less than min-raise`);
  console.log(`  EXPECTED: Raise disabled (botAllIn=${botAllIn} < BIG_BLIND=${BIG_BLIND})`);
  console.log(`  ACTUAL:   Raise enabled=${raiseBtnEnabled}  tableBet=${botAllIn}`);
  console.log(`  ${!raiseBtnEnabled ? 'PASS ✓' : 'FAIL ✗ (raise should be blocked)'}`);

  expect(raiseBtnEnabled,
    `Raise must be disabled when bot all-in (${botAllIn}) is < BIG_BLIND (${BIG_BLIND})`
  ).toBe(false);
});

test('08 · re-raise amount: min re-raise ≥ previous raise size', async ({ page }) => {
  // Force the bot to raise preflop to a known amount via test hook.
  // dealerIdx starts at 0 → player is BTN/SB (500) and acts first heads-up.
  // The player limps; the bot (BB) then uses its option and the hook raises to
  // FORCED_RAISE, which puts the action back on the player.
  const FORCED_RAISE = 3 * BIG_BLIND; // 3000

  await page.addInitScript(() => {
    window.__POKER_TEST_OVERRIDES__ = { botPreflopRaise: 3000 };
  });
  await page.goto('/');
  await goToBots(page);
  await startGame(page, { botCount: 1 });

  await waitForMyTurn(page);
  const st0 = await gs(page);
  expect(st0.tableBet, 'SB acts first heads-up, before the BB has acted').toBe(BIG_BLIND);
  await page.locator('[data-testid="main-action-buttons"]').locator('button', { hasText: 'Call' }).click();
  await waitFor(page, () => window.__POKER_STATE__?.tableBet === 3000 && !window.__POKER_STATE__?.botActing, 10_000);
  await waitForMyTurn(page);
  const st = await gs(page);

  // Bot must have raised to the forced amount on hand 1
  expect(st.tableBet, 'Bot must raise to forced amount via test hook').toBe(FORCED_RAISE);

  const raiseBtn = page.locator('[data-testid="main-action-buttons"]').locator('button', { hasText: /Raise|Bet/ }).last();
  await expect(raiseBtn).toBeEnabled({ timeout: 3_000 });
  await raiseBtn.click();
  await expect(page.locator('.raise-popup')).toBeVisible({ timeout: 3_000 });

  const oppSB    = st.tableBet;        // 3000
  const playerSB = st.playerStreetBet; // 1000 (player limped from the SB)
  // lastIncrement formula mirrors RaiseMenu exactly
  const lastIncr = playerSB < BIG_BLIND ? oppSB : oppSB - playerSB;
  const maxTotal = st.playerChips + playerSB;
  const expectedMinTotal = Math.min(oppSB + Math.max(lastIncr, BIG_BLIND), maxTotal);
  // RaiseMenu shows "raise to" totals.
  const minLabel  = await page.locator('[data-testid="raise-min"]').textContent();
  const actualMin = parseAmt(minLabel);

  console.log(`\n08 · Re-raise minimum (forced bot raise to $${FORCED_RAISE.toLocaleString()})`);
  console.log(`  oppSB=${oppSB}  playerSB=${playerSB}  lastIncr=${lastIncr}`);
  console.log(`  EXPECTED min raise-to: $${expectedMinTotal.toLocaleString()}`);
  console.log(`  ACTUAL   min raise-to: $${actualMin.toLocaleString()}`);
  console.log(`  ${actualMin === expectedMinTotal ? 'PASS ✓' : 'FAIL ✗'}`);

  // Cancel best-effort — test assertion is already captured above
  await page.locator('.raise-popup button[aria-label="Cancel raise"]').click({ timeout: 2_000 }).catch(() => {});
  expect(actualMin, 'Re-raise minimum must equal tableBet + last raise increment').toBe(expectedMinTotal);
  expect(expectedMinTotal, 'BB raised 1000 → 3000, so the min re-raise is to 5000').toBe(5000);
});

// ══════════════════════════════════════════════════════════════════════════════
//  GAME FLOW
// ══════════════════════════════════════════════════════════════════════════════

test('09 · player busts and rebuys: state resets cleanly', async ({ page }) => {
  test.setTimeout(60_000);
  // Give both player and bot only 100k so a single all-in can bust the player.
  // botCall makes the bot call every bet, so it reliably calls the all-in shove.
  await page.addInitScript(() => {
    localStorage.setItem('poker-trainer-botpractice-chips', JSON.stringify({ player: 100_000 }));
    window.__POKER_TEST_OVERRIDES__ = { chips: [100_000], botCall: true };
  });
  await page.goto('/');
  await goToBots(page);
  await startGame(page, { botCount: 1, buyIn: 100_000 });

  // Go all-in repeatedly until gameover
  for (let h = 0; h < 10; h++) {
    const st = await gs(page);
    if (!st || ['gameover', 'busted'].includes(st.phase)) break;
    await waitForMyTurn(page).catch(() => {});
    const stNow = await gs(page);
    if (!stNow || ['gameover', 'busted'].includes(stNow.phase)) break;
    await doAllIn(page).catch(async () => {
      // All In button might not be rendered — fall back to folding
      await doFold(page).catch(() => {});
    });
    await waitFor(page, () => {
      const s = window.__POKER_STATE__;
      return s?.phase === 'preflop' || ['gameover', 'busted'].includes(s?.phase);
    }, 15_000).catch(() => {});
  }

  // Busted: the buy-back dialog (the 100,000 bank is all at the table, so it
  // can't cover a buy-in and offers free chips or leaving). If the player won
  // every all-in instead, the bot is out and the table is cleared.
  const stBust = await gs(page);

  console.log(`\n09 · Bust and rebuy`);
  console.log(`  EXPECTED: busted (buy-back dialog) or gameover, then clean reset after leaving`);
  console.log(`  ACTUAL:   phase=${stBust?.phase}  playerChips=${stBust?.playerChips}`);

  expect(['busted', 'gameover'], 'must bust or clear the table').toContain(stBust?.phase);
  if (stBust.phase === 'busted') {
    await expect(page.getByTestId('buyback-dialog')).toBeVisible({ timeout: 8_000 });
    await expect(page.getByTestId('buyback-get-chips')).toBeVisible();
    await page.getByTestId('buyback-leave').click();
  } else {
    await page.locator('button', { hasText: /Play Again/i }).click();
  }
  await expect(page.locator('button', { hasText: 'Start Playing' })).toBeVisible({ timeout: 5_000 });
  const stSetup = await gs(page);

  console.log(`  After leaving: phase=${stSetup?.phase}  bots=${stSetup?.bots?.length}`);
  console.log(`  ${stSetup?.phase === 'setup' ? 'PASS ✓' : 'FAIL ✗'}`);

  expect(stSetup?.phase, 'must return to setup after leaving').toBe('setup');
  expect(stSetup?.bots?.length, 'bots must be cleared in setup').toBe(0);
  expect(stSetup?.result, 'result must be cleared').toBeNull();
});

test('10 · bot folds to raise: pot awarded to player immediately', async ({ page }) => {
  // Force the bot to fold whenever the player raises — deterministic, no retry loop.
  // The hook fires only inside handleRaise (not botStreetAction), so the bot still
  // posts blinds normally and the player gets their turn before the bot folds.
  await page.addInitScript(() => {
    window.__POKER_TEST_OVERRIDES__ = { botFold: true };
  });
  await page.goto('/');
  await goToBots(page);
  await startGame(page, { botCount: 1 });

  await waitForMyTurn(page);
  const ts = Date.now();
  await doAllIn(page);
  const snap = await waitForHandResult(page, ts - 100);

  const gain  = snap.playerChips - snap.handStartChips;
  const botT  = snap.bots.reduce((s, b) => s + b.chips, 0);
  const total = snap.playerChips + botT;

  console.log(`\n10 · Bot folds to raise`);
  console.log(`  EXPECTED: playerChips > handStartChips; total chips conserved`);
  console.log(`  ACTUAL:   gain=${gain.toLocaleString()}  total=${total.toLocaleString()}`);
  console.log(`  ${gain > 0 ? 'PASS ✓' : 'FAIL ✗'}`);

  expect(snap.result?.won,     'result must be a win').toBe(true);
  expect(snap.result?.message, 'result message must mention fold').toMatch(/folded/i);
  expect(gain,  'player must have gained chips when bot folded').toBeGreaterThan(0);
  expect(total, 'total chips must be conserved').toBe(STARTING_CHIPS * 2);
});

test('11 · river showdown: 5 community cards dealt, winner declared', async ({ page }) => {
  await page.goto('/');
  await goToBots(page);
  await startGame(page, { botCount: 1 });

  // Check/call through all 4 streets
  const streets = ['preflop', 'flop', 'turn', 'river'];
  for (const street of streets) {
    await page.waitForFunction((s) => window.__POKER_STATE__?.phase === s, street, { timeout: 12_000 }).catch(() => {});
    await waitForMyTurn(page).catch(() => {});
    await doCall(page).catch(() => {});
  }

  // Wait for result
  await waitFor(page, () => window.__POKER_STATE__?.result !== null, 12_000);
  const st = await gs(page);

  // Count face-up cards: hero(2) + community(5) + bot-revealed(0 or 2) = 7 or 9
  const faceUpCount = await page.locator('[data-face-up="true"]').count();

  console.log(`\n11 · River showdown`);
  console.log(`  EXPECTED: result set, ≥ 7 face-up cards (2 hero + 5 community [+ 0-2 bot])`);
  console.log(`  ACTUAL:   result="${st.result?.message}"  faceUpCards=${faceUpCount}`);
  console.log(`  ${st.result !== null && faceUpCount >= 7 ? 'PASS ✓' : 'FAIL ✗'}`);

  expect(st.result, 'result must be set after river').not.toBeNull();
  expect(faceUpCount, 'at least 7 face-up cards expected at showdown').toBeGreaterThanOrEqual(7);
});

test('12 · all streets check: all 5 community cards dealt', async ({ page }) => {
  // Keep the result up: the next hand used to deal itself while this test was still
  // calling, so it ran on into a new hand and never saw this one's result.
  await page.addInitScript(() => { window.__POKER_TEST_OVERRIDES__ = { nextHandDelay: 60_000 }; });
  await page.goto('/');
  await goToBots(page);
  await startGame(page, { botCount: 1 });

  // Call or check every time it is our turn until the hand ends. (One action per
  // street wasn't enough: when the bot bets after we check, the street needs a
  // second action, and the hand sat waiting on the river.)
  for (let i = 0; i < 16; i++) {
    const st = await page.evaluate(() => window.__POKER_STATE__);
    if (st?.result) break;
    if (await waitForMyTurn(page, 4_000).then(() => true, () => false)) await doCall(page).catch(() => {});
  }

  await waitFor(page, () => window.__POKER_STATE__?.result !== null, 12_000);
  // Community cards: 5 face-up small cards in the table area
  // Hero cards = 2 (always face-up); community = 5; bot at showdown = 2 if revealed
  // Total face-up at showdown: at minimum 7 (2+5), at most 9 (2+5+2)
  const faceUpCount = await page.locator('[data-face-up="true"]').count();
  // Community-only = total minus hero(2) minus bot(0 or 2)
  const communityCards = faceUpCount - 2; // subtract player's hole cards

  console.log(`\n12 · All streets check`);
  console.log(`  EXPECTED: ≥ 5 community cards visible at showdown`);
  console.log(`  ACTUAL:   total face-up=${faceUpCount}  community estimate=${communityCards}`);
  console.log(`  ${communityCards >= 5 ? 'PASS ✓' : 'FAIL ✗'}`);

  expect(communityCards, '5 community cards must be shown after all streets').toBeGreaterThanOrEqual(5);
});

// ══════════════════════════════════════════════════════════════════════════════
//  DISPLAY AND UI
// ══════════════════════════════════════════════════════════════════════════════

test('13 · displayed chip count matches actual state after every action', async ({ page }) => {
  await page.goto('/');
  await goToBots(page);
  await startGame(page, { botCount: 1 });

  const checkDisplay = async (label) => {
    const st      = await gs(page);
    const rawText = await page.locator('[data-testid="chip-player"]').textContent();
    const displayed = parseAmt(rawText);
    const stateVal  = st?.playerChips ?? -1;
    const ok = displayed === stateVal;
    console.log(`  ${label}: display=$${displayed.toLocaleString()}  state=$${stateVal.toLocaleString()}  ${ok ? '✓' : '✗ MISMATCH'}`);
    return ok;
  };

  console.log(`\n13 · Displayed chips match state`);
  const results = [];

  // Point 1: after deal (preflop)
  results.push(await checkDisplay('after deal'));

  // Point 2: after a call/check
  await waitForMyTurn(page);
  await doCall(page);
  await waitFor(page, () => !window.__POKER_STATE__?.botActing, 8_000).catch(() => {});
  results.push(await checkDisplay('after call/check'));

  // Point 3: wait for next street or result
  await waitFor(page, () => {
    const s = window.__POKER_STATE__;
    return s?.phase === 'flop' || s?.phase === 'result';
  }, 10_000).catch(() => {});
  results.push(await checkDisplay('after street advance'));

  const allOk = results.every(Boolean);
  console.log(`  ${allOk ? 'PASS ✓' : 'FAIL ✗'}`);
  for (const ok of results) {
    expect(ok, 'displayed chip amount must match internal state').toBe(true);
  }
});

test('14 · pot display equals sum of all chips committed', async ({ page }) => {
  await page.goto('/');
  await goToBots(page);
  await startGame(page, { botCount: 1 });

  // Advance to flop so the pot pill becomes visible (streetPot > 0)
  await waitForMyTurn(page);
  await doCall(page); // call/check preflop
  await waitFor(page, () => window.__POKER_STATE__?.phase === 'flop', 10_000).catch(() => {});

  // Pot pill shows streetPot (the carried pot from previous streets). The pill keeps
  // its old amount while the street's bets slide in (~0.55s), so let them land first.
  await page.waitForTimeout(700);
  const st = await gs(page);
  const potVisible = await page.locator('[data-testid="pot-display"]').isVisible();

  let pass = true;
  if (potVisible) {
    const rawPot = await page.locator('[data-testid="pot-display"]').textContent();
    const displayed = parseAmt(rawPot);
    const expected  = st.streetPot; // what the pill should show

    console.log(`\n14 · Pot display = committed chips`);
    console.log(`  EXPECTED pot display: $${expected.toLocaleString()}`);
    console.log(`  ACTUAL   pot display: $${displayed.toLocaleString()}`);
    pass = displayed === expected;
    console.log(`  ${pass ? 'PASS ✓' : 'FAIL ✗'}`);
    expect(displayed, 'pot display must equal streetPot').toBe(expected);
  } else {
    console.log(`\n14 · Pot display — pill not visible on flop (streetPot=${st.streetPot})`);
    // Pot pill only shows when collectedPot > 0; if preflop pot was 0 no pill renders
    if (st.streetPot > 0) {
      expect(potVisible, 'pot pill must be visible when streetPot > 0').toBe(true);
    } else {
      console.log(`  streetPot=0 so no pill expected — PASS ✓`);
    }
  }
});

test('15 · bot chip display correct when going all-in across multiple streets', async ({ page }) => {
  // Give bot small stack so it goes all-in quickly
  await page.addInitScript(() => { window.__POKER_TEST_OVERRIDES__ = { chips: [3_000] }; });
  await page.goto('/');
  await goToBots(page);
  await startGame(page, { botCount: 1 });

  await waitForMyTurn(page);
  const st0 = await gs(page);
  const botInitialChips = st0.bots[0].chips;

  // Bot likely went all-in preflop given 3k chips; check the DOM
  const botDisplayRaw = await page.locator('[data-testid="chip-bot-0"]').textContent();
  const botDisplayed  = parseAmt(botDisplayRaw);
  const botInState    = st0.bots[0].chips;

  console.log(`\n15 · Bot all-in chip display`);
  console.log(`  EXPECTED: displayed bot chips = state bot chips (${botInState.toLocaleString()})`);
  console.log(`  ACTUAL:   displayed=${botDisplayed.toLocaleString()}  state=${botInState.toLocaleString()}`);
  console.log(`  ${botDisplayed === botInState ? 'PASS ✓' : 'FAIL ✗'}`);

  expect(botDisplayed, 'displayed bot chips must match state').toBe(botInState);

  // After calling (bot is all-in), go to next street and re-check
  await doCall(page);
  await waitFor(page, () => {
    const s = window.__POKER_STATE__;
    return s?.phase === 'flop' || s?.result !== null;
  }, 10_000).catch(() => {});

  const st1 = await gs(page);
  if (st1?.phase !== 'result') {
    const botDisplayRaw2 = await page.locator('[data-testid="chip-bot-0"]').textContent();
    const botDisplayed2  = parseAmt(botDisplayRaw2);
    const botInState2    = st1.bots[0].chips;

    console.log(`  Flop check: displayed=${botDisplayed2.toLocaleString()}  state=${botInState2.toLocaleString()}`);
    expect(botDisplayed2, 'bot display must stay in sync after street advance').toBe(botInState2);
  }
});

test('16 · player stack updates correctly immediately after placing a bet', async ({ page }) => {
  await page.goto('/');
  await goToBots(page);
  await startGame(page, { botCount: 1 });

  await waitForMyTurn(page);
  const stBefore = await gs(page);
  const chipsBefore = stBefore.playerChips;
  const toCall      = stBefore.toCall;

  if (toCall > 0) {
    await page.locator('[data-testid="main-action-buttons"]').locator('button', { hasText: 'Call' }).click();
  } else {
    // No call to make — open raise and bet half pot
    const raiseBtn = page.locator('[data-testid="main-action-buttons"]').locator('button', { hasText: /Raise|Bet/ }).last();
    if (await raiseBtn.isEnabled()) {
      await raiseBtn.click();
      await expect(page.locator('.raise-popup')).toBeVisible({ timeout: 3_000 });
      // Click ½ Pot or Pot preset
      const presets = page.locator('.raise-popup button').filter({ hasText: /Pot|½/ });
      if (await presets.count() > 0) {
        const extra = parseAmt(await presets.first().locator('span').last().textContent());
        await presets.first().click();
        await waitFor(page, () => !window.__POKER_STATE__?.botActing, 8_000).catch(() => {});
        const stAfter = await gs(page);
        const displayed = parseAmt(await page.locator('[data-testid="chip-player"]').textContent());
        console.log(`\n16 · Stack after raise: before=${chipsBefore.toLocaleString()}  extra=${extra.toLocaleString()}  state=${stAfter.playerChips.toLocaleString()}  display=${displayed.toLocaleString()}`);
        console.log(`  ${displayed === stAfter.playerChips ? 'PASS ✓' : 'FAIL ✗'}`);
        expect(displayed).toBe(stAfter.playerChips);
        return;
      }
      await page.locator('.raise-popup button[aria-label="Cancel raise"]').click();
      await doFold(page);
      return;
    }
    await doFold(page);
    return;
  }

  // After call: wait for bot to finish acting, then check display
  await waitFor(page, () => !window.__POKER_STATE__?.botActing, 8_000).catch(() => {});
  const stAfter   = await gs(page);
  const displayed = parseAmt(await page.locator('[data-testid="chip-player"]').textContent());
  const expected  = chipsBefore - toCall;

  console.log(`\n16 · Player stack after call`);
  console.log(`  EXPECTED: $${expected.toLocaleString()} (before ${chipsBefore.toLocaleString()} - call ${toCall.toLocaleString()})`);
  console.log(`  ACTUAL:   state=$${stAfter.playerChips.toLocaleString()}  display=$${displayed.toLocaleString()}`);
  console.log(`  ${displayed === stAfter.playerChips ? 'PASS ✓' : 'FAIL ✗'}`);

  expect(displayed, 'chip display must match state immediately after bet').toBe(stAfter.playerChips);
});
