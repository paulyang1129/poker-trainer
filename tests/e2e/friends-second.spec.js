// Friends tables, second gap review (Dec 31): your turn under sheets (#3),
// watcher moderation (#2), Hands for the host during a hand (#10), and the
// others that change the Friends server. Tabs of one browser with ?net=local,
// as in friends.spec.js.
import { test, expect } from '@playwright/test';

test.afterEach(async ({ page }, info) => {
  if (info.status === info.expectedStatus) return;
  for (const p of page.context().pages()) {
    const trace = await p.evaluate(() => (window.__friendsTrace || []).join('\n')).catch(() => '(page gone)');
    console.log(`--- trace of ${p.url()}\n${trace}`);
  }
});

async function hostTable(page, name = 'Paul', stack = 100000) {
  await page.goto('/?net=local');
  await page.getByRole('button', { name: 'Friends', exact: true }).click();
  await page.getByTestId('friends-name').fill(name);
  await page.getByTestId('friends-stack').fill(String(stack));
  await page.getByTestId('friends-host-btn').click();
  const code = (await page.getByTestId('friends-table-code').textContent()).trim();
  expect(code).toMatch(/^[A-Z2-9]{5}$/);
  return code;
}

async function joinTable(page, code, name, seat) {
  await page.goto(`/?net=local&table=${code}`);
  await page.getByTestId('friends-name').fill(name);
  await page.getByTestId('friends-join-btn').click();
  await expect(page.getByTestId('friends-table-code')).toHaveText(code);
  await page.getByTestId(`friends-sit-${seat}`).click();
  const dialog = page.getByTestId('friends-buyin-dialog');
  const mine = page.getByTestId(`friends-seat-${seat}`);
  await expect(mine.or(dialog).first()).toBeVisible();
  if (await dialog.isVisible()) await page.getByTestId('friends-buyin').click();
  await expect(mine).toContainText(`${name} (you)`);
}

async function watch(page, code, name) {
  await page.goto(`/?net=local&table=${code}`);
  await page.getByTestId('friends-name').fill(name);
  await page.getByTestId('friends-join-btn').click();
  await expect(page.getByTestId('friends-table-code')).toHaveText(code);
}

async function setTurnClock(page, secs) {
  await page.getByTestId('friends-host-open').click();
  await page.getByTestId('friends-host-timing').getByTestId('friends-host-turn').locator(`[data-value="${secs}"]`).click();
  await expect(page.getByTestId('friends-host-turn').locator(`[data-value="${secs}"]`)).toHaveAttribute('aria-checked', 'true');
  await page.getByTestId('friends-host-close').click();
}

test('FS-01 your turn under sheets: the strip counts down, Back to the table closes, Invite closes when your turn comes', async ({ page }) => {
  const code = await hostTable(page);
  const sam = await page.context().newPage();
  await joinTable(sam, code, 'Sam', 3);
  await setTurnClock(page, 15);

  // Nobody's turn: no strip.
  await page.getByTestId('friends-invite').click();
  await expect(page.getByTestId('friends-invite-sheet')).toBeVisible();
  await expect(page.getByTestId('your-turn-strip')).toHaveCount(0);
  await page.getByTestId('friends-invite-sheet-close').click();

  await page.getByTestId('friends-deal').click();
  await expect(page.getByTestId('friends-status')).toContainText('Your turn');

  // Sam (waiting) opens Invite; no strip on Sam's screen.
  await sam.getByTestId('friends-invite').click();
  await expect(sam.getByTestId('friends-invite-sheet')).toBeVisible();
  await expect(sam.getByTestId('your-turn-strip')).toHaveCount(0);

  // Paul opens Invite on his turn: the strip shows and counts down.
  await page.getByTestId('friends-invite').click();
  const strip = page.getByTestId('your-turn-strip');
  await expect(strip).toBeVisible();
  await expect(page.getByTestId('your-turn-strip-text')).toHaveText(/Your turn · 1[0-5]s/);
  const first = Number((await page.getByTestId('your-turn-strip-text').textContent()).match(/(\d+)s/)[1]);
  await page.waitForTimeout(2200);
  const later = Number((await page.getByTestId('your-turn-strip-text').textContent()).match(/(\d+)s/)[1]);
  expect(later).toBeLessThan(first);
  await page.getByTestId('your-turn-back').click();
  await expect(page.getByTestId('friends-invite-sheet')).toHaveCount(0);

  // Paul calls: Sam's turn starts and Sam's Invite closes by itself.
  await page.getByTestId('friends-screen').getByTestId('action-call').click();
  await expect(sam.getByTestId('friends-status')).toContainText('Your turn');
  await expect(sam.getByTestId('friends-invite-sheet')).toHaveCount(0);

  // The chat is a sheet too: the strip shows there on Sam's turn.
  await sam.getByTestId('friends-chat-open').click();
  await expect(sam.getByTestId('friends-chat-panel').getByTestId('your-turn-strip')).toBeVisible();
  await sam.getByTestId('your-turn-back').click();
  await expect(sam.getByTestId('friends-chat-panel')).toHaveCount(0);
});

test('FS-02 watcher moderation: the host mutes, turns watcher chat off and removes a watcher', async ({ page }) => {
  const code = await hostTable(page);
  const sam = await page.context().newPage();
  await joinTable(sam, code, 'Sam', 3);
  const wes = await page.context().newPage();
  await watch(wes, code, 'Wes');

  // A watcher can chat.
  await wes.getByTestId('friends-chat-open').click();
  await wes.getByTestId('friends-chat-input').fill('hello table');
  await wes.getByTestId('friends-chat-send').click();
  await sam.getByTestId('friends-chat-open').click();
  await expect(sam.getByTestId('friends-chat-line').filter({ hasText: 'hello table' })).toBeVisible();
  await sam.getByTestId('friends-chat-close').click();

  // The host's watcher count opens the watchers; Mute.
  await expect(page.getByTestId('friends-watchers')).toContainText('1 watching', { timeout: 10_000 });
  await page.getByTestId('friends-watchers').click();
  const row = page.getByTestId('friends-host-watcher').filter({ hasText: 'Wes' });
  await expect(row).toBeVisible();
  await row.getByTestId('friends-host-watcher-mute').click();
  await expect(row).toContainText('muted');
  await expect(wes.getByTestId('friends-chat-muted')).toBeVisible({ timeout: 10_000 });

  // Unmute, then watcher chat off: Wes is refused, Sam still chats.
  await row.getByTestId('friends-host-watcher-mute').click();
  await expect(row).not.toContainText('muted');
  await page.getByTestId('friends-host-watcher-chat').locator('[data-value="false"]').click();
  await expect(wes.getByTestId('friends-chat-muted')).toContainText('turned off chat for watchers', { timeout: 10_000 });
  await sam.getByTestId('friends-chat-open').click();
  await sam.getByTestId('friends-chat-input').fill('seated still talks');
  await sam.getByTestId('friends-chat-send').click();
  await expect(wes.getByTestId('friends-chat-line').filter({ hasText: 'seated still talks' })).toBeVisible();

  // Remove: Wes's screen closes with the removed message, and coming back is refused.
  await row.getByTestId('friends-host-watcher-remove').click();
  await row.getByTestId('friends-host-watcher-remove-confirm').click();
  await expect(wes.getByText('The host removed you from this table.')).toBeVisible({ timeout: 10_000 });
  await expect(page.getByTestId('friends-host-watcher')).toHaveCount(0);
  // The invite link asks first, so the card says so and offers no Join.
  await wes.goto(`/?net=local&table=${code}`);
  await expect(wes.getByTestId('friends-invite-gone')).toContainText('The host removed you from this table.', { timeout: 15_000 });
  await expect(wes.getByTestId('friends-join-btn')).toHaveCount(0);
});

test('FS-03 the host opens Hands and ledger from Host controls during a hand', async ({ page }) => {
  const code = await hostTable(page);
  const sam = await page.context().newPage();
  await joinTable(sam, code, 'Sam', 3);
  await page.getByTestId('friends-deal').click();
  await expect(page.getByTestId('friends-status')).toContainText('Your turn');
  await expect(page.getByTestId('friends-hands')).toHaveCount(0);
  await page.getByTestId('friends-host-open').click();
  await page.getByTestId('friends-host-hands').click();
  await expect(page.getByTestId('table-hands')).toBeVisible();
  await expect(page.getByTestId('friends-host-panel')).toHaveCount(0);
});

test('FS-04 rabbit hunt after a fold, then Replay this hand from Table hands', async ({ page }) => {
  const code = await hostTable(page);
  const sam = await page.context().newPage();
  await joinTable(sam, code, 'Sam', 3);
  await page.getByTestId('friends-host-open').click();
  await page.getByTestId('friends-host-rabbit').locator('[data-value="true"]').click();
  await expect(page.getByTestId('friends-host-rabbit').locator('[data-value="true"]')).toHaveAttribute('aria-checked', 'true');
  await page.getByTestId('friends-host-close').click();
  await page.getByTestId('friends-deal').click();
  await expect(page.getByTestId('friends-status')).toContainText('Your turn');
  await expect(page.getByTestId('friends-rabbit')).toHaveCount(0);
  await page.getByTestId('friends-screen').getByTestId('action-fold').click();
  await expect(sam.getByTestId('friends-rabbit').locator('[data-card]')).toHaveCount(5);
  await expect(page.getByTestId('friends-rabbit').locator('[data-card]')).toHaveCount(5);

  // The hand steps through like Bots history.
  await sam.getByTestId('friends-hands').click();
  const sheet = sam.getByTestId('table-hands');
  await sheet.getByTestId('table-hands-tab-hands').click();
  const hand = sheet.getByTestId('table-hand').first();
  await hand.locator('button').first().click();
  await hand.getByTestId('table-hand-replay').click();
  await expect(sam.getByTestId('hand-replayer')).toBeVisible();
  await expect(sam.getByTestId('replay-step')).toBeVisible();
  // Back closes the replay, not the sheet.
  await sam.goBack();
  await expect(sam.getByTestId('hand-replayer')).toHaveCount(0);
  await expect(sam.getByTestId('table-hands')).toBeVisible();
});

test('FS-05 a Sit & Go with bots: rising blinds shown on the table, no add-bot, the host can stop it', async ({ page }) => {
  await page.addInitScript(() => { window.__POKER_TEST_OVERRIDES__ = { friendBotDelay: 150 }; });
  await hostTable(page, 'Paul', 30000);
  await page.getByTestId('friends-add-bot-4').click();
  await page.getByTestId('friends-add-bot').click();
  await expect(page.locator('[data-bot="true"]')).toHaveCount(2);
  await page.getByTestId('friends-host-open').click();
  const sng = page.getByTestId('friends-host-sng');
  await sng.getByTestId('friends-host-sng-speed').locator('[data-value="turbo"]').click();
  await sng.getByTestId('friends-host-sng-start').click();
  await expect(sng.getByTestId('friends-host-sng-status')).toContainText('Level 1');
  await page.getByTestId('friends-host-close').click();
  const bar = page.getByTestId('friends-sng-bar');
  await expect(bar).toContainText('Sit & Go · level 1 · blinds 250/500');
  await expect(bar).toContainText('3 of 3 left');
  await expect(page.locator('[data-testid^="friends-add-bot"]')).toHaveCount(0);
  await expect(page.getByTestId('friends-chat-open')).toBeVisible();
  // Stop it between hands.
  await page.getByTestId('friends-host-open').click();
  await expect(page.getByTestId('friends-host-sng-stop')).toBeVisible();
  await page.getByTestId('friends-host-sng-stop').click();
  await expect(page.getByTestId('friends-sng-bar')).toHaveCount(0);
});
