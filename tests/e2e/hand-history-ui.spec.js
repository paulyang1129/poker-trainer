/**
 * hand-history-ui.spec.js — Hand History panel UI tests
 *
 *   UI-01: List view shows correct rows after 2 scripted hands
 *   UI-02: Detail view shows action log and inline grades
 *   UI-03: Corrupt record renders error row, panel stays open
 *   UI-04: Empty state and clear-history flow
 *   UI-05: Mobile 380px layout
 *   UI-06: Live-refresh — new hand appears in open panel without close/reopen
 *   UI-07: Bet-sizing suggestion in the review, open without a tap, with a verdict on the player's size
 *   UI-08: Big wins and losses (20 BB or more) are highlighted; Big hands filter
 */
import { test, expect } from '@playwright/test';

const HISTORY_KEY = '__POKER_HAND_HISTORY__';

// ─── Helpers ─────────────────────────────────────────────────────────────────

async function gs(page) {
  return page.evaluate(() => window.__POKER_STATE__);
}

async function waitFor(page, fn, timeout = 20_000) {
  await page.waitForFunction(fn, null, { timeout });
}

async function goToBots(page) {
  await page.locator('button', { hasText: 'Bots' }).click();
  await expect(page.locator('button', { hasText: 'Start Playing' })).toBeVisible({ timeout: 8_000 });
}

async function startGame(page, { botCount = 1 } = {}) {
  await page.locator('button').filter({ hasText: new RegExp(`^${botCount}$`) }).click();
  await page.locator('button', { hasText: 'Start Playing' }).click();
  await waitFor(page, () => window.__POKER_STATE__?.phase !== 'setup', 10_000);
}

async function waitForMyTurn(page, timeout = 30_000) {
  const fold = page.locator('[data-testid="main-action-buttons"]').locator('button', { hasText: 'Fold' });
  await expect(fold).toBeEnabled({ timeout });
}

async function waitForHistory(page, minLen, timeout = 15_000) {
  await page.waitForFunction(
    (args) => {
      try { return JSON.parse(localStorage.getItem(args.key) || '[]').length >= args.n; }
      catch { return false; }
    },
    { key: HISTORY_KEY, n: minLen },
    { timeout }
  );
}

async function openHistoryPanel(page) {
  const btn = page.locator('[data-testid="history-btn"]');
  await expect(btn).toBeVisible({ timeout: 5_000 });
  await btn.click();
  await expect(page.locator('[data-testid="history-panel"]')).toBeVisible({ timeout: 5_000 });
}

// ─── Setup ────────────────────────────────────────────────────────────────────

test.beforeEach(async ({ page }) => {
  await page.addInitScript((key) => {
    delete window.__POKER_TEST_OVERRIDES__;
    delete window.__POKER_LAST_RESULT__;
    localStorage.removeItem(key);
    localStorage.removeItem('poker-trainer-botpractice-chips');
    localStorage.setItem('poker-trainer-tab', 'bots');
  }, HISTORY_KEY);
});

// ═════════════════════════════════════════════════════════════════════════════
//  UI-01: List view — 2 scripted hands, verify rows, cards, result, grade dot
// ═════════════════════════════════════════════════════════════════════════════

test('UI-01 · list view: rows match played hands (count, hole cards, net, grade dot)', async ({ page }) => {
  test.setTimeout(330_000);
  await page.addInitScript((key) => {
    localStorage.setItem('poker-trainer-botpractice-chips', JSON.stringify({ player: 500_000 }));
    window.__POKER_TEST_OVERRIDES__ = {
      chips:             [500_000],
      botCall:           true,
      botActionDelay:    10,
      commitResultDelay: 0,
      nextHandDelay:     10,
      // Pocket aces so folding is always a mistake (for grade dot)
      playerHoleCards:  [{ suit: 'H', rank: 'A' }, { suit: 'S', rank: 'A' }],
    };
    localStorage.removeItem(key);
    localStorage.setItem('poker-trainer-tab', 'bots');
  }, HISTORY_KEY);

  await page.goto('/');
  await goToBots(page);
  await startGame(page, { botCount: 1 });

  // Hand 1: fold AA preflop (mistake → grade dot should appear).
  // waitForHistory replaces waitForResult+waitForHistory: localStorage polling is
  // CPU-cheap and doesn't require React to re-render __POKER_STATE__.
  await waitForMyTurn(page, 60_000);
  await page.locator('[data-testid="main-action-buttons"]').locator('button', { hasText: 'Fold' }).click();
  await waitForHistory(page, 1, 60_000);

  // Hand 2: single long wait absorbs result phase → nextHandDelay → bot acts → our turn.
  await waitForMyTurn(page, 120_000);
  await page.locator('[data-testid="main-action-buttons"]').locator('button', { hasText: 'Fold' }).click();
  await waitForHistory(page, 2, 60_000);

  // Open history panel
  await openHistoryPanel(page);

  const panel = page.locator('[data-testid="history-panel"]');
  const rows  = panel.locator('[data-testid="history-row"]');
  await expect(rows).toHaveCount(2, { timeout: 5_000 });

  // Newest first: row 0 = hand 2, row 1 = hand 1
  const row0 = rows.nth(0);
  const row1 = rows.nth(1);

  // Each row should display face-up cards (AA)
  const faceUpCards0 = row0.locator('[data-face-up="true"]');
  await expect(faceUpCards0).toHaveCount(2, { timeout: 3_000 });

  // Net result should show a loss (player folded → negative)
  const netText0 = await row0.textContent();
  expect(netText0).toMatch(/−\$\d|\$0/); // fmt() produces e.g. −$500 or −$1,000

  // Grade dot should appear (folding AA = mistake → red dot)
  const dot0 = row0.locator('[data-testid="grade-dot"]');
  await expect(dot0).toBeVisible({ timeout: 3_000 });

  // Second row also has 2 cards + loss + grade dot
  await expect(row1.locator('[data-face-up="true"]')).toHaveCount(2);
  await expect(row1.locator('[data-testid="grade-dot"]')).toBeVisible();

  console.log('\nUI-01 · rows:', await rows.count(), '  row0 text:', await row0.textContent());
});

// ═════════════════════════════════════════════════════════════════════════════
//  UI-02: Detail view — action log text + inline grade badge
// ═════════════════════════════════════════════════════════════════════════════

test('UI-02 · detail view: action log text and inline grade badge', async ({ page }) => {
  test.setTimeout(120_000);
  await page.addInitScript((key) => {
    localStorage.setItem('poker-trainer-botpractice-chips', JSON.stringify({ player: 500_000 }));
    window.__POKER_TEST_OVERRIDES__ = {
      chips:             [500_000],
      botCall:           true,
      botActionDelay:    10,
      commitResultDelay: 0,
      nextHandDelay:     10,
      playerHoleCards:  [{ suit: 'H', rank: 'A' }, { suit: 'S', rank: 'A' }], // pocket aces
    };
    localStorage.removeItem(key);
    localStorage.setItem('poker-trainer-tab', 'bots');
  }, HISTORY_KEY);

  await page.goto('/');
  await goToBots(page);
  await startGame(page, { botCount: 1 });

  // Fold AA preflop — generates a graded fold action
  await waitForMyTurn(page);
  await page.locator('[data-testid="main-action-buttons"]').locator('button', { hasText: 'Fold' }).click();
  await waitForHistory(page, 1);

  // Open history, click the row to open detail
  await openHistoryPanel(page);
  const rows = page.locator('[data-testid="history-row"]');
  await expect(rows).toHaveCount(1, { timeout: 5_000 });
  await rows.first().click();

  // Detail view should be visible
  const detail = page.locator('[data-testid="history-detail"]');
  await expect(detail).toBeVisible({ timeout: 5_000 });

  // Action log should contain the blind posts and fold
  const actions = detail.locator('[data-testid="history-detail-action"]');
  await expect(actions.first()).toBeVisible({ timeout: 5_000 });

  const allText = await detail.textContent();
  console.log('\nUI-02 · detail text snippet:', allText?.slice(0, 300));

  // Must contain "fold" text for the player's action
  expect(allText?.toLowerCase()).toContain('fold');

  // Blind posts should appear
  expect(allText).toMatch(/posts?\s+\$\d/i);

  // The fold action must carry the grade badge (folding AA = mistake)
  const gradeBadge = detail.locator('[data-testid="grade-badge"]');
  await expect(gradeBadge).toBeVisible({ timeout: 3_000 });

  // The grade badge shows a negative EV (≤0.0bb or negative number)
  const badgeText = await gradeBadge.textContent();
  console.log('\nUI-02 · grade badge text:', badgeText);
  expect(badgeText).toMatch(/-\d+\.\d+bb|±0\.0bb/);

  // Back button returns to list
  await page.locator('[data-testid="history-back-btn"]').click();
  await expect(page.locator('[data-testid="history-row"]')).toBeVisible({ timeout: 3_000 });
  await expect(page.locator('[data-testid="history-detail"]')).not.toBeVisible();
});

// ═════════════════════════════════════════════════════════════════════════════
//  UI-03: Corrupt record — panel opens, error row shown, valid rows unaffected
// ═════════════════════════════════════════════════════════════════════════════

test('UI-03 · corrupt record: error row shown, panel stays open', async ({ page }) => {
  test.setTimeout(120_000);
  await page.addInitScript((key) => {
    // Pre-populate with one valid record and one corrupt record
    const validRecord = {
      handNum: 1,
      timestamp: Date.now(),
      playerPosition: 'BTN',
      blinds: { sb: 500, bb: 1000 },
      startingStacks: { player: 500_000, bots: [{ id: 0, name: 'Alex', chips: 500_000 }] },
      playerHoleCards: [{ suit: 'H', rank: 'A' }, { suit: 'S', rank: 'K' }],
      botHoleCards: {},
      board: [],
      actions: [
        { actor: 'player', action: 'blind', amount: 500, street: 'preflop' },
        { actor: 'player', action: 'fold', amount: 0, street: 'preflop' },
      ],
      result: { pot: 1500, won: false, message: 'You folded', playerNet: -500, handName: null },
    };
    // Corrupt record: null (will fail schema check)
    const corruptRecord = null;
    localStorage.setItem(key, JSON.stringify([validRecord, corruptRecord]));
    localStorage.setItem('poker-trainer-botpractice-chips', JSON.stringify({ player: 500_000 }));
    localStorage.setItem('poker-trainer-tab', 'bots');
  }, HISTORY_KEY);

  await page.goto('/');
  await goToBots(page);
  await startGame(page, { botCount: 1 });

  // Open history panel (game in progress behind it — that's fine)
  await openHistoryPanel(page);

  const panel = page.locator('[data-testid="history-panel"]');
  await expect(panel).toBeVisible();

  // Should show 1 valid row + 1 error row (total 2 items rendered)
  const validRows  = panel.locator('[data-testid="history-row"]');
  const errorRows  = panel.locator('[data-testid="history-error-row"]');

  await expect(validRows).toHaveCount(1, { timeout: 5_000 });
  await expect(errorRows).toHaveCount(1, { timeout: 5_000 });

  // Error row must contain warning text
  const errorText = await errorRows.first().textContent();
  console.log('\nUI-03 · error row text:', errorText);
  expect(errorText?.toLowerCase()).toContain("couldn't load");

  // Valid row is still functional — clicking it opens detail without crash
  await validRows.first().click();
  const detail = page.locator('[data-testid="history-detail"]');
  await expect(detail).toBeVisible({ timeout: 5_000 });
  expect(await detail.textContent()).toContain('Hand #1');
});

// ═════════════════════════════════════════════════════════════════════════════
//  UI-04: Empty state + clear-history flow
// ═════════════════════════════════════════════════════════════════════════════

// ═════════════════════════════════════════════════════════════════════════════
//  UI-05: Mobile viewport (380px) — panel opens and list renders without overflow
// ═════════════════════════════════════════════════════════════════════════════

test('UI-05 · mobile 380px: panel opens, list visible, action buttons not blocked', async ({ page }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 380, height: 812 });

  await page.addInitScript((key) => {
    localStorage.setItem('poker-trainer-botpractice-chips', JSON.stringify({ player: 500_000 }));
    window.__POKER_TEST_OVERRIDES__ = {
      chips: [500_000], botCall: true, botActionDelay: 10,
      commitResultDelay: 0, nextHandDelay: 10,
    };
    localStorage.removeItem(key);
    localStorage.setItem('poker-trainer-tab', 'bots');
  }, HISTORY_KEY);

  await page.goto('/');
  await goToBots(page);
  await startGame(page, { botCount: 1 });

  // Play one hand
  await waitForMyTurn(page);
  await page.locator('[data-testid="main-action-buttons"]').locator('button', { hasText: 'Fold' }).click();
  await waitForHistory(page, 1);

  // Advance to next hand
  await waitFor(page, () => {
    const s = window.__POKER_STATE__;
    return s && s.phase !== 'result' && s.phase !== 'setup';
  }, 8_000);

  // Open panel at 380px
  await openHistoryPanel(page);
  const panel = page.locator('[data-testid="history-panel"]');
  await expect(panel).toBeVisible();

  // Panel should not overflow the viewport width
  const panelBox = await panel.boundingBox();
  expect(panelBox.width).toBeLessThanOrEqual(380);

  // Row is visible and clickable
  const row = panel.locator('[data-testid="history-row"]').first();
  await expect(row).toBeVisible();

  // Close panel — action buttons behind it should be accessible again
  await page.locator('[data-testid="history-panel"]').locator('button', { hasText: '✕' }).click();
  await expect(panel).not.toBeVisible({ timeout: 3_000 });

  // Action buttons are still enabled after closing
  const foldBtn = page.locator('[data-testid="main-action-buttons"]').locator('button', { hasText: 'Fold' });
  await expect(foldBtn).toBeEnabled({ timeout: 5_000 });

  console.log('\nUI-05 · panel width at 380px:', panelBox.width);
});

// ═════════════════════════════════════════════════════════════════════════════

test('UI-04 · empty state and clear-history flow', async ({ page }) => {
  test.setTimeout(120_000);
  await page.addInitScript((key) => {
    localStorage.setItem('poker-trainer-botpractice-chips', JSON.stringify({ player: 500_000 }));
    window.__POKER_TEST_OVERRIDES__ = {
      chips:            [500_000],
      botCall:          true,
      botActionDelay:   10,
      commitResultDelay: 0,
      nextHandDelay:    10,
    };
    localStorage.removeItem(key);
    localStorage.setItem('poker-trainer-tab', 'bots');
  }, HISTORY_KEY);

  await page.goto('/');
  await goToBots(page);
  await startGame(page, { botCount: 1 });

  // 4a: Open panel before any hand → empty state
  await openHistoryPanel(page);
  const panel = page.locator('[data-testid="history-panel"]');
  const emptyState = panel.locator('[data-testid="history-empty"]');
  await expect(emptyState).toBeVisible({ timeout: 5_000 });
  console.log('\nUI-04a · empty state visible ✓');

  // Close panel
  await page.locator('[data-testid="history-panel"]').locator('button', { hasText: '✕' }).click();
  await expect(panel).not.toBeVisible({ timeout: 3_000 });

  // 4b: Play one hand
  await waitForMyTurn(page);
  await page.locator('[data-testid="main-action-buttons"]').locator('button', { hasText: 'Fold' }).click();
  await waitForHistory(page, 1);

  // 4c: Open panel → 1 row visible
  await openHistoryPanel(page);
  await expect(panel.locator('[data-testid="history-row"]')).toHaveCount(1, { timeout: 5_000 });

  // 4d: Click "Clear" → confirm step appears
  const clearBtn = panel.locator('[data-testid="history-clear-btn"]');
  await expect(clearBtn).toBeVisible({ timeout: 3_000 });
  await clearBtn.click();

  const confirmBtn = panel.locator('[data-testid="history-clear-confirm"]');
  await expect(confirmBtn).toBeVisible({ timeout: 3_000 });
  console.log('\nUI-04c · confirm button visible ✓');

  // 4e: Confirm → history cleared → empty state again
  await confirmBtn.click();
  await expect(emptyState).toBeVisible({ timeout: 5_000 });
  await expect(panel.locator('[data-testid="history-row"]')).toHaveCount(0);

  // localStorage should be cleared
  const remaining = await page.evaluate((key) => {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : [];
  }, HISTORY_KEY);
  expect(remaining).toHaveLength(0);
  console.log('\nUI-04e · localStorage cleared ✓');
});

// ═════════════════════════════════════════════════════════════════════════════
//  UI-06: Live-refresh — new hand appears in the open panel without close/reopen
//
//  Verifies the 'poker-history-updated' CustomEvent fix: same-tab localStorage
//  writes don't trigger the 'storage' event, so the panel used to require a
//  close/reopen to show newly completed hands.
// ═════════════════════════════════════════════════════════════════════════════

test('UI-06 · live-refresh: completed hand appears in open panel without close/reopen', async ({ page }) => {
  test.setTimeout(120_000);
  await page.addInitScript((key) => {
    localStorage.removeItem(key);
    localStorage.setItem('poker-trainer-botpractice-chips', JSON.stringify({ player: 500_000 }));
    window.__POKER_TEST_OVERRIDES__ = {
      chips:             [500_000],
      botActionDelay:    10,
      commitResultDelay: 0,
      nextHandDelay:     200,
    };
    localStorage.setItem('poker-trainer-tab', 'bots');
  }, HISTORY_KEY);

  await page.goto('/');
  await goToBots(page);
  await startGame(page, { botCount: 1 });

  // Open the panel while the hand is in progress — empty state (no completed hands yet)
  await openHistoryPanel(page);
  const panel = page.locator('[data-testid="history-panel"]');
  await expect(panel.locator('[data-testid="history-empty"]')).toBeVisible({ timeout: 5_000 });

  // Wait for our turn, then fold behind the open panel.
  // click({ force:true }) still routes through the browser's hit-test and lands
  // on the z-50 overlay, not the button underneath. dispatchEvent dispatches
  // directly on the element via element.dispatchEvent(), bypassing hit-testing.
  // React's root-level event delegation receives the bubbled event and fires onClick.
  // This exercises the real saveHandToHistory → 'poker-history-updated' path —
  // the test would FAIL if the dispatch line in saveHandToHistory were deleted.
  const foldBtn = page.locator('[data-testid="main-action-buttons"]').locator('button', { hasText: 'Fold' });
  await expect(foldBtn).toBeEnabled({ timeout: 20_000 });
  await foldBtn.dispatchEvent('click');

  // saveHandToHistory dispatches 'poker-history-updated'; panel must auto-refresh
  // without being closed and reopened
  const row = panel.locator('[data-testid="history-row"]');
  await expect(row).toHaveCount(1, { timeout: 8_000 });
  await expect(panel.locator('[data-testid="history-empty"]')).not.toBeVisible();

  const rowText = await row.first().textContent();
  expect(rowText).toContain('#1');
  console.log('\nUI-06 · live-refresh: real hand fold triggered row in open panel without close/reopen ✓');
});

// ═════════════════════════════════════════════════════════════════════════════
//  UI-07: Bet-sizing suggestion — AA min-raised preflop; the review suggests
//  a raise size and gives a verdict on the player's own size.
// ═════════════════════════════════════════════════════════════════════════════

test('UI-07 · review shows a bet-sizing suggestion and judges the player size', async ({ page }) => {
  test.setTimeout(120_000);
  await page.addInitScript((key) => {
    localStorage.setItem('poker-trainer-botpractice-chips', JSON.stringify({ player: 500_000 }));
    window.__POKER_TEST_OVERRIDES__ = {
      chips:             [500_000],
      botFold:           true,
      botActionDelay:    10,
      commitResultDelay: 0,
      nextHandDelay:     10,
      playerHoleCards:  [{ suit: 'H', rank: 'A' }, { suit: 'S', rank: 'A' }], // pocket aces
    };
    localStorage.removeItem(key);
    localStorage.setItem('poker-trainer-tab', 'bots');
  }, HISTORY_KEY);

  await page.goto('/');
  await goToBots(page);
  await startGame(page, { botCount: 1 });

  // Min-raise AA: open the raise menu and confirm its smallest size.
  await waitForMyTurn(page);
  await page.locator('[data-testid="main-action-buttons"]').locator('button', { hasText: /Raise|Bet/ }).click();
  await page.locator('[data-testid="raise-confirm"]').click();
  await waitForHistory(page, 1);

  await openHistoryPanel(page);
  // Open the AA hand itself. Rows run newest first, and with nextHandDelay 10 the
  // next hand can already be over (the bot folds its small blind to your big blind,
  // so that hand has no decision of yours and no grade to open). The AA hand was
  // the first played, so it is the last row.
  await page.locator('[data-testid="history-row"]').last().click();
  const detail = page.locator('[data-testid="history-detail"]');
  await expect(detail).toBeVisible({ timeout: 5_000 });
  await expect(detail).toContainText('Hand #1');

  // The advice is open without a tap: best play with its size, then the size verdict.
  await expect(detail.locator('[data-testid="advice-best"]').first()).toContainText(/Raise to \$\d|All in/);
  const tip = detail.locator('[data-testid="sizing-tip"]').first();
  await expect(tip).toBeVisible({ timeout: 3_000 });
  console.log('\nUI-07 · best play:', await detail.locator('[data-testid="advice-best"]').first().textContent());
  console.log('UI-07 · sizing:', await tip.textContent());
  // A min-raise is 2 big blinds against a suggested 2.5 to 3: judged small or about right.
  await expect(detail.locator('[data-testid="sizing-yours"]').first()).toContainText(/small|about right/);
});

// ═════════════════════════════════════════════════════════════════════════════
//  UI-08: Big hands — wins/losses of 20 BB or more are highlighted, and the
//  "Big hands" filter shows only those.
// ═════════════════════════════════════════════════════════════════════════════

test('UI-08 · big wins and losses are highlighted and can be filtered', async ({ page }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 380, height: 812 });
  await page.addInitScript((key) => {
    const mk = (handNum, playerNet, message, won) => ({
      handNum,
      timestamp: Date.now(),
      playerPosition: 'BTN',
      blinds: { sb: 500, bb: 1000 },
      startingStacks: { player: 100_000, bots: [{ id: 0, name: 'Alex', chips: 100_000 }] },
      playerHoleCards: [{ suit: 'H', rank: 'A' }, { suit: 'S', rank: 'K' }],
      botHoleCards: {},
      board: [],
      actions: [{ actor: 'player', action: 'blind', amount: 500, street: 'preflop' }],
      result: { pot: Math.abs(playerNet) * 2, won, message, playerNet, handName: null },
    });
    // Saved oldest first: hand 1 small loss, hand 2 big win (+32 BB), hand 3 big loss (-25 BB), hand 4 just under (+19.5 BB)
    localStorage.setItem(key, JSON.stringify([
      mk(1, -500, 'You folded', false),
      mk(2, 32_000, 'You win!', true),
      mk(3, -25_000, 'Alex wins!', false),
      mk(4, 19_500, 'You win!', true),
    ]));
    localStorage.setItem('poker-trainer-botpractice-chips', JSON.stringify({ player: 500_000 }));
    localStorage.setItem('poker-trainer-tab', 'bots');
  }, HISTORY_KEY);

  await page.goto('/');
  await goToBots(page);
  await startGame(page, { botCount: 1 });
  await openHistoryPanel(page);

  const panel = page.locator('[data-testid="history-panel"]');
  const rows = panel.locator('[data-testid="history-row"]');
  await expect(rows).toHaveCount(4, { timeout: 5_000 });

  // Highlighted rows carry their kind; the others don't.
  await expect(panel.locator('[data-testid="history-row"][data-big="win"]')).toHaveCount(1);
  await expect(panel.locator('[data-testid="history-row"][data-big="loss"]')).toHaveCount(1);
  const tags = panel.locator('[data-testid="big-hand-tag"]');
  await expect(tags).toHaveCount(2);
  await expect(panel.locator('[data-big="win"] [data-testid="big-hand-tag"]')).toHaveText(/Big win · \+32 BB/i);
  await expect(panel.locator('[data-big="loss"] [data-testid="big-hand-tag"]')).toHaveText(/Big loss · -25 BB/i);

  // Filter: only the two big hands remain, and the chip shows the count.
  const filter = panel.locator('[data-testid="history-big-filter"]');
  await expect(filter).toHaveText(/Big hands 2/);
  await filter.click();
  await expect(filter).toHaveAttribute('aria-pressed', 'true');
  await expect(rows).toHaveCount(2);
  await expect(panel.locator('[data-testid="history-row"]:not([data-big])')).toHaveCount(0);

  // Filters row fits the phone width.
  const fBox = await panel.locator('[data-testid="history-filters"]').boundingBox();
  expect(fBox.width).toBeLessThanOrEqual(380);

  // Combined with Mistakes only (none graded) → empty message, then back to all.
  await panel.locator('[data-testid="history-mistakes-filter"]').click();
  await expect(rows).toHaveCount(0);
  await expect(panel.locator('[data-testid="history-filter-empty"]')).toBeVisible();
  await panel.locator('[data-testid="history-mistakes-filter"]').click();
  await expect(rows).toHaveCount(2);

  // Detail of a big hand shows the tag in its header.
  await panel.locator('[data-testid="history-row"][data-big="loss"]').click();
  const detail = page.locator('[data-testid="history-detail"]');
  await expect(detail).toBeVisible({ timeout: 5_000 });
  await expect(detail.locator('[data-testid="big-hand-tag"]')).toHaveText(/Big loss/i);

  // Back keeps the filter on; turning it off shows all 4 again.
  await page.locator('[data-testid="history-back-btn"]').click();
  await expect(rows).toHaveCount(2);
  await filter.click();
  await expect(rows).toHaveCount(4);
});
