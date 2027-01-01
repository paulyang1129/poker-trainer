// Play with friends: a host and two friends at one table, in three tabs of one
// browser. ?net=local runs the table's server code (engine/friendServer.js) in
// the tabs against IndexedDB, with BroadcastChannel in place of Supabase
// Realtime, so these tests need no outside service.
import { test, expect } from '@playwright/test';

// When a test fails, print what each tab last sent to and heard from the table
// (TableSession keeps a short trace under ?net=local), to see where it stalled.
test.afterEach(async ({ page }, info) => {
  if (info.status === info.expectedStatus) return;
  for (const p of page.context().pages()) {
    const trace = await p.evaluate(() => (window.__friendsTrace || []).join('\n')).catch(() => '(page gone)');
    console.log(`--- trace of ${p.url()}\n${trace}`);
  }
});

async function hostTable(page, name = 'Paul', stack = null) {
  await page.goto('/?net=local');
  await page.getByRole('button', { name: 'Friends', exact: true }).click();
  await page.getByTestId('friends-name').fill(name);
  if (stack !== null) await page.getByTestId('friends-stack').fill(String(stack));
  await page.getByTestId('friends-host-btn').click();
  const code = (await page.getByTestId('friends-table-code').textContent()).trim();
  expect(code).toMatch(/^[A-Z2-9]{5}$/);
  return code;
}

// Taking a seat asks for a buy-in (the whole starting stack unless buyIn is given).
async function joinTable(page, code, name, seat, buyIn = null) {
  await page.goto(`/?net=local&table=${code}`);
  await expect(page.getByTestId('friends-lobby')).toContainText(`You're invited to table ${code}`);
  await page.getByTestId('friends-name').fill(name);
  await page.getByTestId('friends-join-btn').click();
  await expect(page.getByTestId('friends-table-code')).toHaveText(code);
  await page.getByTestId(`friends-sit-${seat}`).click();
  // Someone coming back to the table sits straight down with their old stack;
  // a newcomer picks a buy-in first.
  const mine = page.getByTestId(`friends-seat-${seat}`);
  const dialog = page.getByTestId('friends-buyin-dialog');
  await expect(mine.or(dialog).first()).toBeVisible();
  if (await dialog.isVisible()) {
    if (buyIn !== null) await page.getByTestId('friends-buyin-amount').fill(String(buyIn));
    await page.getByTestId('friends-buyin').click();
  }
  await expect(mine).toContainText(`${name} (you)`);
}

// Whoever has action buttons checks or calls, until the hand's result shows.
async function checkDown(pages, steps = 40) {
  for (let step = 0; step < steps; step++) {
    const status = await pages[0].getByTestId('friends-status').textContent();
    if (/wins? /.test(status)) return status;
    let acted = false;
    for (const p of pages) {
      const check = p.getByTestId('friends-screen').getByTestId('action-check');
      const call = p.getByTestId('friends-screen').getByTestId('action-call');
      // The turn can move on between the look and the click (the turn clock), so a
      // click that can't land in 2s just means "look again", not a hang.
      const tap = (b) => b.click({ timeout: 2_000 }).then(() => true, (e) => {
        // Say why a click couldn't land (helps when a run is slow).
        console.log(`checkDown: click didn't land: ${String(e.message).split('\n').filter(l => /waiting|not stable|intercept|detached|disabled|visible/i.test(l)).slice(-3).join(' | ')}`);
        return false;
      });
      // While it isn't your turn the buttons show too, greyed out under the
      // "queue next action" strip, so only an enabled button is a turn.
      // isEnabled waits for its button, and Check and Call swap as the betting
      // moves on (a bot acts, a street is dealt), so it gets a short timeout:
      // without one a button that just went away stalls the whole loop.
      const ready = async (b) => (await b.isVisible()) && b.isEnabled({ timeout: 500 }).catch(() => false);
      if (await ready(check)) { acted = await tap(check); break; }
      if (await ready(call)) { acted = await tap(call); break; }
    }
    if (!acted) await pages[0].waitForTimeout(150);
  }
  throw new Error('hand did not finish');
}

test('FR-01 host opens a table; friends join by link, sit and play a hand to showdown', async ({ page }) => {
  const code = await hostTable(page);
  const sam = await page.context().newPage();
  const jo = await page.context().newPage();
  await joinTable(sam, code, 'Sam', 2);
  await joinTable(jo, code, 'Jo', 4);

  // Everyone sees all three players.
  for (const p of [page, sam, jo]) {
    await expect(p.getByTestId('friends-seat-0')).toContainText('Paul');
    await expect(p.getByTestId('friends-seat-2')).toContainText('Sam');
    await expect(p.getByTestId('friends-seat-4')).toContainText('Jo');
  }
  // Only the host can deal.
  await expect(sam.getByTestId('friends-deal')).toHaveCount(0);
  await page.getByTestId('friends-deal').click();

  // Each player sees two cards of their own.
  for (const p of [page, sam, jo]) await expect(p.getByTestId('friends-my-cards')).toHaveAttribute('data-cards', '2');
  // First hand: Paul is the button and acts first three-handed.
  await expect(page.getByTestId('friends-status')).toContainText('Your turn');
  await expect(sam.getByTestId('friends-status')).toContainText('Waiting for Paul');

  const result = await checkDown([page, sam, jo]);
  expect(result).toMatch(/wins? [\d,]+/);
  await expect(page.getByTestId('friends-board').locator('> *')).toHaveCount(5);
  await expect(sam.getByTestId('friends-board').locator('> *')).toHaveCount(5);
  // The next hand deals by itself.
  await expect(page.getByTestId('friends-status')).toContainText(/Your turn|Waiting for/, { timeout: 15_000 });
});

test('FR-02 a raise, a fold and a call move the chips the same on every screen', async ({ page }) => {
  const code = await hostTable(page, 'Paul', 100000);
  const sam = await page.context().newPage();
  await joinTable(sam, code, 'Sam', 3);
  await page.getByTestId('friends-deal').click();
  // Heads-up: the button (Paul) is the small blind (500 of 500/1,000) and acts first.
  await expect(page.getByTestId('friends-status')).toContainText('Your turn');
  const paul = page.getByTestId('friends-screen');
  await paul.getByTestId('action-raise').click();
  await expect(paul.getByTestId('raise-confirm')).toHaveText('Raise to $2,000');
  await paul.getByTestId('raise-confirm').click();
  const samScreen = sam.getByTestId('friends-screen');
  await expect(samScreen.getByTestId('action-call')).toContainText('1,000');
  await samScreen.getByTestId('action-fold').click();
  await expect(page.getByTestId('friends-status')).toContainText('You win 2,000'); // the 1,000 Sam didn't call comes back first
  await expect(sam.getByTestId('friends-status')).toContainText('Paul wins 2,000');
  // Same chip counts on both screens once the pot has landed.
  await expect(page.getByTestId('friends-seat-0')).toContainText('101,000');
  await expect(page.getByTestId('friends-seat-3')).toContainText('99,000');
  await expect(sam.getByTestId('friends-seat-0')).toContainText('101,000');
  await expect(sam.getByTestId('friends-seat-3')).toContainText('99,000');
});

test('FR-03 a wrong code says so; leaving the table frees the seat', async ({ page }) => {
  const code = await hostTable(page);
  const sam = await page.context().newPage();
  await sam.goto('/?net=local');
  await sam.getByRole('button', { name: 'Friends', exact: true }).click();
  await sam.getByTestId('friends-join-code').fill('ZZZZZ');
  await sam.getByTestId('friends-join-btn').click();
  await expect(sam.getByTestId('friends-toast')).toContainText('No open table has that code');
  await joinTable(sam, code, 'Sam', 1);
  await sam.getByTestId('friends-leave').click();
  await expect(sam.getByTestId('friends-lobby')).toBeVisible();
  await expect(page.getByTestId('friends-sit-1')).toHaveCount(0);
  await expect(page.getByTestId('friends-seat-1')).toHaveCount(0);
  // Closing the table tells the guests. With someone else seated, the host confirms first.
  await joinTable(sam, code, 'Sam', 2);
  await page.getByTestId('friends-leave').click();
  await expect(page.getByTestId('leave-confirm')).toContainText('Close this table?');
  await page.getByTestId('leave-confirm-yes').click();
  await expect(sam.getByTestId('friends-closed')).toContainText('The host closed the table.');
});

test('FR-04 the host sets everyone\'s stack; 100,000 when left alone; nine seats', async ({ page }) => {
  // Left alone, a table starts everyone at 100,000.
  await page.goto('/?net=local');
  await page.getByRole('button', { name: 'Friends', exact: true }).click();
  await expect(page.getByTestId('friends-stack')).toHaveValue('100,000');
  // Typed amounts get commas; too small says what it will use.
  await page.getByTestId('friends-stack').fill('500');
  await expect(page.getByTestId('friends-stack-note')).toContainText('The smallest stack is 10,000');
  await page.getByTestId('friends-stack').fill('250000');
  await expect(page.getByTestId('friends-stack')).toHaveValue('250,000');
  await expect(page.getByTestId('friends-stack-note')).toContainText('Blinds 1,250/2,500');
  await page.getByTestId('friends-name').fill('Paul');
  await page.getByTestId('friends-host-btn').click();
  const code = (await page.getByTestId('friends-table-code').textContent()).trim();
  await expect(page.getByTestId('friends-seat-0')).toContainText('250,000');
  await expect(page.getByTestId('friends-table-stack')).toContainText('Stacks $250,000');
  // Blinds follow the buy-in: 100 big blinds.
  await expect(page.getByTestId('friends-table-stack')).toContainText('$1,250/$2,500');
  await expect(page.getByTestId('friends-status')).toContainText(`Share code ${code}`);

  // A friend sees the host's stack, nine seats (eight open) and gets the same stack.
  const sam = await page.context().newPage();
  await sam.goto(`/?net=local&table=${code}`);
  await sam.getByTestId('friends-name').fill('Sam');
  await sam.getByTestId('friends-join-btn').click();
  await expect(sam.getByTestId('friends-table-stack')).toContainText('Stacks $250,000');
  await expect(sam.locator('[data-testid^="friends-sit-"]')).toHaveCount(8);
  await sam.getByTestId('friends-sit-8').click();
  await sam.getByTestId('friends-buyin').click();
  await expect(sam.getByTestId('friends-seat-8')).toContainText('250,000');
  await expect(page.getByTestId('friends-seat-8')).toContainText('Sam');
});

test('FR-05 the host adds bots; friends and bots play hands with the same chips on every screen', async ({ page }) => {
  await page.addInitScript(() => { window.__POKER_TEST_OVERRIDES__ = { friendBotDelay: 150 }; });
  const code = await hostTable(page, 'Paul', 100000);
  // Alone at the table, the host is told they can add a bot.
  await expect(page.getByTestId('friends-status')).toContainText('add a bot');
  // One bot from the seat itself, one from the button under the table.
  await page.getByTestId('friends-add-bot-4').click();
  await expect(page.getByTestId('friends-seat-4')).toHaveAttribute('data-bot', 'true');
  await page.getByTestId('friends-add-bot').click();
  await expect(page.locator('[data-bot="true"]')).toHaveCount(2);

  const sam = await page.context().newPage();
  await joinTable(sam, code, 'Sam', 6);
  // Sam sees both bots, tagged, and can't add or remove them.
  await expect(sam.locator('[data-testid^="friends-bot-tag-"]')).toHaveCount(2);
  await expect(sam.locator('[data-testid^="friends-add-bot"]')).toHaveCount(0);
  await expect(sam.locator('[data-testid^="friends-remove-bot-"]')).toHaveCount(0);
  await expect(page.locator('[data-testid^="friends-remove-bot-"]')).toHaveCount(2);

  await page.getByTestId('friends-deal').click();
  const chipsOn = async (p, mine) => {
    const out = {};
    for (const seat of [0, 1, 4, 6]) {
      const id = seat === mine ? 'chip-player' : `chip-bot-${seat}`;
      const el = p.getByTestId('friends-screen').getByTestId(id).first();
      out[seat] = (await el.count()) ? (await el.textContent()).replace(/\D/g, '') : null;
    }
    return out;
  };
  for (let hand = 1; hand <= 3; hand++) {
    const result = await checkDown([page, sam], 300);
    expect(result).toMatch(/wins? [\d,]+/);
    // Once the pot has landed, both screens show the same stacks and no chips
    // are missing (while it flies, the winner's stack doesn't count it yet).
    await expect.poll(async () => {
      const mine = await chipsOn(page, 0), theirs = await chipsOn(sam, 6);
      const total = Object.values(mine).reduce((t, v) => t + Number(v || 0), 0);
      return JSON.stringify(mine) === JSON.stringify(theirs) && total >= 400000;
    }, { timeout: 8_000 }).toBe(true);
    // Anyone who went broke gets the add-chips pop-up (never an automatic top-up)
    // and adds a full stack, then the next hand deals by itself.
    const stacks = await chipsOn(page, 0);
    for (const [p, seat] of [[page, 0], [sam, 6]]) {
      if (stacks[seat] !== '0') continue;
      await expect(p.getByTestId('friends-rebuy-dialog')).toBeVisible({ timeout: 5_000 });
      await p.getByTestId('friends-rebuy').click();
    }
    await expect(page.getByTestId('friends-status')).not.toContainText(/wins? /, { timeout: 15_000 });
  }

  // The host takes a bot off: it folds now (if it's in a hand) and is gone for
  // Sam too once the hand is over and the next one deals.
  await page.getByTestId('friends-remove-bot-4').click();
  await expect(page.locator('[data-testid^="friends-remove-bot-"]')).toHaveCount(1);
  if (!/wins? /.test(await page.getByTestId('friends-status').textContent())) await checkDown([page, sam], 300);
  await expect(sam.getByTestId('friends-seat-4')).toHaveCount(0, { timeout: 20_000 });
  await expect(page.getByTestId('friends-add-bot-4')).toBeVisible();
});

test('FR-06 all-in: the board comes out one street at a time on every screen, then the showdown', async ({ page }) => {
  const code = await hostTable(page, 'Paul', 100000);
  const sam = await page.context().newPage();
  await joinTable(sam, code, 'Sam', 3);
  await page.getByTestId('friends-deal').click();
  await expect(page.getByTestId('friends-status')).toContainText('Your turn');
  const paul = page.getByTestId('friends-screen');
  await paul.getByTestId('action-raise').click();
  await paul.getByRole('button', { name: 'All In' }).click();
  await sam.getByTestId('friends-screen').getByTestId('action-call').click();

  const board = (p) => p.getByTestId('friends-board').locator('> *');
  // Right after the call: only the flop, and both screens say the board is running out.
  for (const p of [page, sam]) {
    await expect(p.getByTestId('friends-status')).toContainText('All in · running out the board');
    await expect(board(p)).toHaveCount(3);
  }
  // Then the turn, the river and the result, each after a pause.
  const t0 = Date.now();
  await expect(board(sam)).toHaveCount(4, { timeout: 5_000 });
  const tTurn = Date.now();
  await expect(board(page)).toHaveCount(4);
  await expect(sam.getByTestId('friends-status')).toContainText('running out the board');
  await expect(board(sam)).toHaveCount(5, { timeout: 5_000 });
  const tRiver = Date.now();
  await expect(sam.getByTestId('friends-status')).toContainText('running out the board');
  await expect(sam.getByTestId('friends-status')).toContainText(/wins? [\d,]+|split|tie/i, { timeout: 5_000 });
  const tResult = Date.now();
  expect(tTurn - t0).toBeGreaterThan(600);
  expect(tRiver - tTurn).toBeGreaterThan(1_000);
  expect(tResult - tRiver).toBeGreaterThan(1_000);
  await expect(page.getByTestId('friends-status')).toContainText(/wins? [\d,]+|split|tie/i);
  await expect(board(page)).toHaveCount(5);
});

test('FR-07 while it isn\'t your turn you can queue a move, as on the Bots table; no hand-strength label', async ({ page }) => {
  const code = await hostTable(page);
  const sam = await page.context().newPage();
  const jo = await page.context().newPage();
  await joinTable(sam, code, 'Sam', 2);
  await joinTable(jo, code, 'Jo', 4);
  await page.getByTestId('friends-deal').click();
  // Three-handed: Paul has the button and acts first, Sam is the small blind.
  await expect(page.getByTestId('friends-status')).toContainText('Your turn');
  const samScreen = sam.getByTestId('friends-screen');
  const strip = samScreen.getByTestId('pre-action-buttons');
  await expect(strip).toBeVisible();
  await expect(samScreen.getByTestId('action-call')).toBeDisabled();
  await expect(page.getByTestId('friends-screen').getByTestId('pre-action-buttons')).toHaveCount(0);
  await strip.getByRole('button', { name: /Call \$500/ }).click();
  await expect(strip).toContainText('AUTO ✓');
  // Paul calls; Sam's queued call plays by itself and the turn goes to Jo.
  await page.getByTestId('friends-screen').getByTestId('action-call').click();
  await expect(jo.getByTestId('friends-status')).toContainText('Your turn');
  await expect(page.getByTestId('friends-seat-2')).toContainText(/Call/);
  // A queued call is dropped if the price goes up: Sam queues a check, Jo raises.
  await expect(strip).toBeVisible();
  await strip.getByRole('button', { name: /Check/ }).click();
  const joScreen = jo.getByTestId('friends-screen');
  await joScreen.getByTestId('action-raise').click();
  await joScreen.getByTestId('raise-confirm').click();
  await page.getByTestId('friends-screen').getByTestId('action-call').click();
  await expect(sam.getByTestId('friends-status')).toContainText('Your turn');
  await expect(samScreen.getByTestId('action-call')).toBeEnabled();
  // Your own seat never names your hand (One Pair, Flush and so on).
  await samScreen.getByTestId('action-call').click();
  await expect(page.getByTestId('friends-board').locator('> *')).toHaveCount(3, { timeout: 8_000 });
  for (const p of [page, sam, jo]) {
    await expect(p.getByTestId('friends-my-cards')).not.toContainText(/High Card|One Pair|Two Pair|Three of a Kind|Straight|Flush|Full House|Four of a Kind/);
  }
});

test('FR-08 a player can sit out and come back; sitting out is shown to everyone', async ({ page }) => {
  const code = await hostTable(page);
  const sam = await page.context().newPage();
  const jo = await page.context().newPage();
  await joinTable(sam, code, 'Sam', 2);
  await joinTable(jo, code, 'Jo', 4);
  await jo.getByTestId('friends-sit-out').click();
  await expect(jo.getByTestId('friends-back')).toBeVisible();
  await expect(page.getByTestId('friends-seat-4')).toContainText('Sitting out');
  await page.getByTestId('friends-deal').click();
  await expect(page.getByTestId('friends-status')).toContainText(/Your turn|Waiting/);
  await expect(jo.getByTestId('friends-my-cards')).toHaveAttribute('data-cards', '0');
  await jo.getByTestId('friends-back').click();
  await expect(jo.getByTestId('friends-back')).toHaveCount(0);
  await expect(page.getByTestId('friends-seat-4')).not.toContainText('Sitting out');
  // Dealt in from the next hand.
  await checkDown([page, sam], 60);
  await expect(jo.getByTestId('friends-my-cards')).toHaveAttribute('data-cards', '2', { timeout: 15_000 });
});

test('FR-09 whoever busts picks how much to add (no automatic top-up); the other player is told', async ({ page }) => {
  const code = await hostTable(page, 'Paul', 10000);
  const sam = await page.context().newPage();
  await joinTable(sam, code, 'Sam', 3);
  await page.getByTestId('friends-deal').click();
  const screens = { 0: page, 3: sam };
  for (let hand = 0; hand < 4; hand++) {
    // Heads-up: the button acts first preflop and shoves, the other calls. Paul
    // has the button on the first hand; after a split pot it moves to Sam.
    const turn = (p) => p.getByTestId('friends-status').filter({ hasText: 'Your turn' });
    await expect.poll(async () => (await turn(page).count()) + (await turn(sam).count()), { timeout: 15_000 }).toBeGreaterThan(0);
    const [first, second] = (await turn(page).count()) ? [page, sam] : [sam, page];
    await first.getByTestId('friends-screen').getByTestId('action-raise').click();
    await first.getByRole('button', { name: /^All In/ }).click();
    await second.getByTestId('friends-screen').getByTestId('action-call').click();
    await expect(page.getByTestId('friends-status')).toContainText(/wins? /, { timeout: 15_000 });
    const chips = async (seat) => (await page.getByTestId(`friends-seat-${seat}`).getByTestId(seat === 0 ? 'chip-player' : `chip-bot-${seat}`).first().textContent()).replace(/\D/g, '');
    await page.waitForTimeout(2_000); // the pot lands on the winner
    const broke = (await chips(0)) === '0' ? 0 : (await chips(3)) === '0' ? 3 : -1;
    if (broke < 0) continue; // a split pot: shove again
    const loser = screens[broke], winner = screens[broke === 0 ? 3 : 0];
    await expect(loser.getByTestId('friends-rebuy-dialog')).toBeVisible({ timeout: 5_000 });
    await expect(winner.getByTestId('friends-rebuy-dialog')).toHaveCount(0);
    // Nothing is added by itself: the next hand doesn't deal while they choose.
    await expect(winner.getByTestId('friends-status')).toContainText(/wins? /);
    await loser.getByTestId('friends-rebuy-amount').fill('20000');
    await expect(loser.getByTestId('friends-rebuy-note')).toContainText('The most you can add is 10,000');
    await expect(loser.getByTestId('friends-rebuy')).toBeDisabled();
    await loser.getByTestId('friends-rebuy-amount').fill('2500');
    await loser.getByTestId('friends-rebuy').click();
    await expect(loser.getByTestId('friends-rebuy-dialog')).toHaveCount(0);
    await expect(winner.getByTestId('friends-note')).toContainText(`${broke === 0 ? 'Paul' : 'Sam'} added 2,500 chips`);
    await expect(page.getByTestId(`friends-seat-${broke}`)).toContainText('2,500');
    return;
  }
  throw new Error('nobody went broke in four all-in hands');
});

test('FR-10 a friend picks a buy-in up to the starting stack; leaving and coming back keeps the stack', async ({ page }) => {
  const code = await hostTable(page, 'Paul', 100000);
  const sam = await page.context().newPage();
  await sam.goto(`/?net=local&table=${code}`);
  await sam.getByTestId('friends-name').fill('Sam');
  await sam.getByTestId('friends-join-btn').click();
  await sam.getByTestId('friends-sit-3').click();
  await sam.getByTestId('friends-buyin-amount').fill('150000');
  await expect(sam.getByTestId('friends-buyin-note')).toContainText('The most you can bring is 100,000');
  await expect(sam.getByTestId('friends-buyin')).toBeDisabled();
  await sam.getByTestId('friends-buyin-amount').fill('40000');
  await sam.getByTestId('friends-buyin').click();
  await expect(page.getByTestId('friends-seat-3')).toContainText('40,000');
  // Leave, rejoin: straight back in with the same 40,000, no buy-in asked.
  await sam.getByTestId('friends-leave').click();
  await expect(page.getByTestId('friends-seat-3')).toHaveCount(0);
  await sam.goto(`/?net=local&table=${code}`);
  await sam.getByTestId('friends-name').fill('Sam');
  await sam.getByTestId('friends-join-btn').click();
  await sam.getByTestId('friends-sit-5').click();
  await expect(sam.getByTestId('friends-buyin-dialog')).toHaveCount(0);
  await expect(page.getByTestId('friends-seat-5')).toContainText('40,000');
});

test('FR-11 the host gives and takes chips, changes the blinds and removes a player; friends see each change', async ({ page }) => {
  const code = await hostTable(page, 'Paul', 10000);
  const sam = await page.context().newPage();
  const jo = await page.context().newPage();
  await joinTable(sam, code, 'Sam', 2);
  await joinTable(jo, code, 'Jo', 4);

  // Guests have no host controls.
  await expect(sam.getByTestId('friends-host-open')).toHaveCount(0);

  // Tapping Sam's seat opens the host controls on Sam.
  await page.getByTestId('friends-seat-2').click();
  await expect(page.getByTestId('friends-host-player-2')).toBeVisible();
  await page.getByTestId('friends-host-amount').fill('2500');
  await page.getByTestId('friends-host-give').click();
  await expect(page.getByTestId('friends-host-chips-2')).toHaveText('12,500');
  await expect(sam.getByTestId('friends-note')).toContainText('The host gave you 2,500 chips');
  await expect(jo.getByTestId('friends-note')).toContainText('The host gave Sam 2,500 chips');
  await expect(jo.getByTestId('friends-seat-2')).toContainText('12,500');

  await page.getByTestId('friends-host-amount').fill('500');
  await page.getByTestId('friends-host-take').click();
  await expect(page.getByTestId('friends-host-chips-2')).toHaveText('12,000');
  await expect(sam.getByTestId('friends-note')).toContainText('The host took 500 chips from you');

  // A tapped seat shows just that player; the whole list and the table settings are one tap away.
  await expect(page.getByTestId('friends-host-row-4')).toHaveCount(0);
  await page.getByTestId('friends-host-all').click();

  // New blinds and starting stack, shown in everyone's table bar.
  await page.getByTestId('friends-host-bb').fill('200');
  await page.getByTestId('friends-host-stack').fill('20000');
  await page.getByTestId('friends-host-save-settings').click();
  await expect(sam.getByTestId('friends-table-stack')).toContainText('$20,000 · $100/$200');

  // Remove Jo: two taps, then Jo's screen says so and Jo's seat is free.
  await page.getByTestId('friends-host-row-4').click();
  await page.getByTestId('friends-host-kick').click();
  await page.getByTestId('friends-host-kick-confirm').click();
  await expect(jo.getByTestId('friends-closed')).toContainText('The host removed you from this table.');
  await expect(page.getByTestId('friends-host-row-4')).toHaveCount(0);
  await page.getByTestId('friends-host-close').click();
  await expect(sam.getByTestId('friends-seat-4')).toHaveCount(0);

  // A hand plays with the new blinds.
  await page.getByTestId('friends-deal').click();
  await expect(page.getByTestId('friends-pot')).toContainText('$300');
});

test('FR-11b the host taps a player to set an exact stack and move them to another seat', async ({ page }) => {
  const code = await hostTable(page, 'Paul', 10000);
  const sam = await page.context().newPage();
  const jo = await page.context().newPage();
  await joinTable(sam, code, 'Sam', 2);
  await joinTable(jo, code, 'Jo', 4);
  await expect(page.getByTestId('friends-host-hint')).toContainText('Tap a player');

  // Exact stack for Sam.
  await page.getByTestId('friends-seat-2').click();
  await page.getByTestId('friends-host-amount').fill('25000');
  await page.getByTestId('friends-host-set').click();
  await expect(page.getByTestId('friends-host-chips-2')).toHaveText('25,000');
  await expect(sam.getByTestId('friends-note')).toContainText('The host set your stack to 25,000');
  await expect(jo.getByTestId('friends-note')).toContainText('The host set Sam’s stack to 25,000');

  // Move Sam: the empty seats say Move here; Sam lands in seat 6 with the chips.
  await page.getByTestId('friends-host-move').click();
  await expect(page.getByTestId('friends-host-panel')).toHaveCount(0);
  await expect(page.getByTestId('friends-move-banner')).toContainText('Tap an empty seat for Sam');
  await page.getByTestId('friends-move-to-6').click();
  await expect(page.getByTestId('friends-move-banner')).toHaveCount(0);
  await expect(jo.getByTestId('friends-seat-6')).toContainText('25,000');
  await expect(jo.getByTestId('friends-seat-2')).toHaveCount(0);
  await expect(sam.getByTestId('friends-note')).toContainText('The host moved you to a new seat');

  // The host's own avatar opens the host's own controls.
  await page.getByTestId('friends-manage-me').click();
  await expect(page.getByTestId('friends-host-player-0')).toBeVisible();
  await page.getByTestId('friends-host-close').click();

  // During a hand a move waits for the hand to end, and the stack can't be set exactly.
  await page.getByTestId('friends-deal').click();
  await expect(page.getByTestId('friends-pot')).toBeVisible();
  await page.getByTestId('friends-seat-4').click();
  await expect(page.getByTestId('friends-host-set')).toBeDisabled();
  await page.getByTestId('friends-host-move').click();
  await page.getByTestId('friends-move-to-8').click();
  await expect(jo.getByTestId('friends-note')).toContainText('You move to a new seat when this hand ends');
  await expect(jo.getByTestId('friends-seat-4')).toBeVisible();
});

test('FR-12 the host reloads mid-hand: same cards, the hand carries on; closing the tab leaves the table to the others', async ({ page }) => {
  test.setTimeout(150_000);
  // Reloads put you back where you were (off by default in test browsers).
  await page.context().addInitScript(() => { window.__POKER_TEST_OVERRIDES__ = { ...(window.__POKER_TEST_OVERRIDES__ || {}), resume: true }; });
  const code = await hostTable(page);
  const sam = await page.context().newPage();
  const jo = await page.context().newPage();
  await joinTable(sam, code, 'Sam', 2);
  await joinTable(jo, code, 'Jo', 4);
  await page.getByTestId('friends-deal').click();
  await expect(page.getByTestId('friends-my-cards')).toHaveAttribute('data-cards', '2');
  const cards = await page.getByTestId('friends-my-cards').textContent();
  const samCards = await sam.getByTestId('friends-my-cards').textContent();

  // The server holds the deck, so the host's reload loses nothing.
  await page.reload({ waitUntil: 'networkidle' });
  await expect(page.getByTestId('friends-table-code')).toHaveText(code, { timeout: 15_000 });
  await expect(page.getByTestId('friends-seat-0')).toContainText('Paul (you)');
  await expect(page.getByTestId('friends-host-open')).toBeVisible();
  await expect(page.getByTestId('friends-my-cards')).toHaveAttribute('data-cards', '2');
  expect(await page.getByTestId('friends-my-cards').textContent()).toBe(cards);
  expect(await sam.getByTestId('friends-my-cards').textContent()).toBe(samCards);
  const status = await checkDown([page, sam, jo]);
  expect(status).toMatch(/wins? /);

  // The host's tab goes away: the table stays, with the same code and seats.
  await page.goto('about:blank');
  await sam.waitForTimeout(4_000);
  for (const p of [sam, jo]) {
    await expect(p.getByTestId('friends-table-code')).toHaveText(code);
    await expect(p.getByTestId('friends-seat-0')).toContainText('Paul');
    await expect(p.getByTestId('friends-seat-2')).toContainText('Sam');
    await expect(p.getByTestId('friends-seat-4')).toContainText('Jo');
    await expect(p.getByTestId('friends-host-open')).toHaveCount(0);
  }
  // Once the server hasn't heard from the host for a while (20s), the next person
  // clockwise who is there (Sam) gets the host's powers, so the table can't get stuck.
  await expect(sam.getByTestId('friends-host-open')).toBeVisible({ timeout: 45_000 });
  await expect(jo.getByTestId('friends-host-open')).toHaveCount(0);
});

test('FR-20 an invite link shows only the invite; the name typed there is the profile name; a closed code says so in the card', async ({ page }) => {
  const code = await hostTable(page, 'Paul', 100000);
  // The host's Invite opens a sheet with the link, a QR code and the share text.
  await page.getByTestId('friends-invite').click();
  await expect(page.getByTestId('friends-invite-sheet')).toBeVisible();
  await expect(page.getByTestId('friends-qr')).toBeVisible();
  await expect(page.getByTestId('friends-invite-sheet')).toContainText('Blinds 500/1,000, starting stack 100,000');
  await expect(page.getByTestId('friends-invite-link')).toContainText(`table=${code}`);
  await page.getByTestId('friends-invite-sheet-close').click();

  const sam = await page.context().newPage();
  await sam.setViewportSize({ width: 380, height: 760 });
  await sam.goto(`/?net=local&table=${code}`);
  const card = sam.getByTestId('friends-invite-card');
  await expect(card).toContainText(`You're invited to table ${code}`);
  await expect(sam.getByTestId('friends-host-btn')).toHaveCount(0);
  await expect(sam.getByTestId('friends-join-btn')).toBeInViewport();
  await sam.getByTestId('friends-avatar-owl').click();
  expect(await sam.evaluate(() => localStorage.getItem('playerAvatar'))).toBe('owl');
  await sam.getByTestId('friends-name').fill('Sam');
  expect(await sam.evaluate(() => localStorage.getItem('playerName'))).toBe('Sam');
  // Hosting folds away underneath.
  await sam.getByTestId('friends-host-toggle').click();
  await expect(sam.getByTestId('friends-host-btn')).toBeVisible();
  // Joining as a watcher: a one-time note with the blinds, stack and turn time.
  await sam.getByTestId('friends-join-btn').click();
  await expect(sam.getByTestId('friends-watch-note')).toContainText('500/1,000');
  await expect(sam.getByTestId('friends-watch-note')).toContainText('30 seconds a turn');
  await sam.getByTestId('friends-sit-3').click();
  await sam.getByTestId('friends-buyin').click();
  await expect(sam.getByTestId('friends-watch-note')).toHaveCount(0);

  // A table that has closed says so in the invite card.
  await page.getByTestId('friends-leave').click();
  await page.getByTestId('leave-confirm-yes').click();
  const ann = await page.context().newPage();
  await ann.goto(`/?net=local&table=${code}`);
  // The link checks the table first (second gap review #11): closed, before any name.
  await expect(ann.getByTestId('friends-invite-gone')).toContainText('The host closed the table.');
  await expect(ann.getByTestId('friends-name')).toHaveCount(0);
});

test('FR-21 hands and ledger: who is up and down, each hand to copy and to open in Review', async ({ page }) => {
  const code = await hostTable(page);
  const sam = await page.context().newPage();
  await joinTable(sam, code, 'Sam', 2);
  await page.getByTestId('friends-deal').click();
  await checkDown([page, sam]);

  // Sam's screen: the ledger lists both players and adds up to zero.
  await sam.getByTestId('friends-hands').click();
  const sheet = sam.getByTestId('table-hands');
  await expect(sheet).toBeVisible();
  const rows = sheet.getByTestId('ledger-row');
  await expect(rows).toHaveCount(2);
  await expect(sheet.locator('[data-testid="ledger-row"][data-name="Sam"]')).toContainText('(you)');
  const nets = await rows.evaluateAll(trs => trs.map(tr => tr.lastElementChild.textContent));
  const toNum = (t) => (Number(t.replace(/[^\d]/g, '')) || 0) * (/[−-]/.test(t) ? -1 : 1);
  expect(nets.map(toNum).reduce((a, b) => a + b, 0)).toBe(0);

  // The hand: its text, and Review this hand opens it in Review.
  await sheet.getByTestId('table-hands-tab-hands').click();
  const hand = sheet.getByTestId('table-hand').first();
  await hand.locator('button').first().click();
  await expect(hand.getByTestId('table-hand-text')).toContainText('Hand #1 · blinds');
  await expect(hand.getByTestId('table-hand-text')).toContainText('Shared from Poker Trainer');
  await hand.getByTestId('table-hand-review').click();
  await expect(sheet).toHaveCount(0);
  await expect(sam.getByTestId('spot-builder')).toBeVisible();
});

test('FR-22 the host sets the turn clock, a time bank and run it twice; a watcher is counted and can chat; reactions pop up', async ({ page }) => {
  const code = await hostTable(page, 'Paul', 100000);
  const sam = await page.context().newPage();
  await joinTable(sam, code, 'Sam', 3);

  // Host controls: 15 seconds a turn, a 30-second bank, run it twice on.
  await page.getByTestId('friends-host-open').click();
  const timing = page.getByTestId('friends-host-timing');
  await timing.getByTestId('friends-host-turn').locator('[data-value="15"]').click();
  await expect(timing.getByTestId('friends-host-turn').locator('[data-value="15"]')).toHaveAttribute('aria-checked', 'true');
  await timing.getByTestId('friends-host-bank').locator('[data-value="30"]').click();
  await expect(timing.getByTestId('friends-host-bank').locator('[data-value="30"]')).toHaveAttribute('aria-checked', 'true');
  await timing.getByTestId('friends-host-run-twice').locator('[data-value="true"]').click();
  await expect(timing.getByTestId('friends-host-run-twice').locator('[data-value="true"]')).toHaveAttribute('aria-checked', 'true');
  await page.getByTestId('friends-host-close').click();

  // A watcher: in by the link, no seat. Told the clock; counted on the others' screens.
  const wes = await page.context().newPage();
  await wes.goto(`/?net=local&table=${code}`);
  await wes.getByTestId('friends-name').fill('Wes');
  await wes.getByTestId('friends-join-btn').click();
  await expect(wes.getByTestId('friends-table-code')).toHaveText(code);
  await expect(wes.getByTestId('friends-watch-note')).toContainText('15 seconds a turn and a 30-second time bank');
  await expect(wes.getByTestId('friends-status')).toContainText("You're watching");
  await expect(page.getByTestId('friends-watchers')).toContainText('1 watching', { timeout: 10_000 });

  // The watcher chats; Sam sees the line marked as a watcher's.
  await wes.getByTestId('friends-chat-open').click();
  await expect(wes.getByTestId('friends-chat-as-watcher')).toBeVisible();
  await expect(wes.getByTestId('friends-emotes')).toHaveCount(0);
  await wes.getByTestId('friends-chat-input').fill('nice table');
  await wes.getByTestId('friends-chat-send').click();
  await sam.getByTestId('friends-chat-open').click();
  const line = sam.getByTestId('friends-chat-line').filter({ hasText: 'nice table' });
  await expect(line).toBeVisible();
  await expect(line.getByTestId('friends-chat-watching')).toBeVisible();

  // Sam reacts: Paul sees it pop up by Sam's seat, and it isn't in the chat.
  await sam.getByTestId('friends-emote-nice').click();
  await expect(page.locator('[data-testid="friends-seat-bubble"][data-seat="3"]')).toContainText('Nice!');
  await sam.getByTestId('friends-chat-close').click();
  await page.getByTestId('friends-chat-open').click();
  await expect(page.getByTestId('friends-chat-log')).not.toContainText('Nice!');
  await page.getByTestId('friends-chat-close').click();

  // All in before the flop with run it twice on: two boards, two runs in the result.
  await page.getByTestId('friends-deal').click();
  await expect(page.getByTestId('friends-status')).toContainText('Your turn');
  await expect(page.getByTestId('friends-status')).toContainText(/1[0-5]s/);
  const paul = page.getByTestId('friends-screen');
  await paul.getByTestId('action-raise').click();
  await paul.getByRole('button', { name: 'All In' }).click();
  await sam.getByTestId('friends-screen').getByTestId('action-call').click();
  await expect(sam.getByTestId('friends-board-2').locator('[data-card]')).toHaveCount(3);
  await expect(sam.getByTestId('friends-runs').getByTestId('friends-run')).toHaveCount(2, { timeout: 10_000 });
  await expect(page.getByTestId('friends-runs').getByTestId('friends-run')).toHaveCount(2);
  await expect(wes.getByTestId('friends-runs').getByTestId('friends-run')).toHaveCount(2);
});
