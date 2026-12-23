// Chat at a friends table: typed and one-tap quick messages reach everyone,
// a new message shows over the table for a moment and counts on the Chat
// button, the open chat leaves your cards and the action buttons free on a
// phone, and the host can mute and unmute a player. Tabs of one browser with
// ?net=local, as in friends.spec.js.
import { test, expect } from '@playwright/test';

async function hostTable(page, name = 'Paul') {
  await page.goto('/?net=local');
  await page.getByRole('button', { name: 'Friends', exact: true }).click();
  await page.getByTestId('friends-name').fill(name);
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

const overlaps = (a, b) => !!a && !!b && a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

test('FC-01 a quick message and a typed one reach the table; new ones pop up and count on the Chat button', async ({ page }) => {
  const code = await hostTable(page);
  const sam = await page.context().newPage();
  await joinTable(sam, code, 'Sam', 2);

  // Sam taps Good bluff: Paul sees it pop up over the table and a 1 on Chat.
  await sam.getByTestId('friends-chat-open').click();
  await expect(sam.getByTestId('friends-chat-quick-nh')).toHaveText('Nice hand');
  await sam.getByTestId('friends-chat-quick-bluff').click();
  await expect(sam.getByTestId('friends-chat-line')).toHaveText('Good bluff');
  await expect(page.getByTestId('friends-chat-bubble')).toHaveText('Sam: Good bluff');
  await expect(page.getByTestId('friends-chat-unread')).toHaveText('1');
  // The pop-up lets taps through to the table bar under it.
  await expect(page.getByTestId('friends-chat-bubble')).toHaveCSS('pointer-events', 'none');

  // Paul opens the chat (the count clears) and types back.
  await page.getByTestId('friends-chat-open').click();
  await expect(page.getByTestId('friends-chat-unread')).toHaveCount(0);
  await expect(page.getByTestId('friends-chat-line')).toContainText(['SamGood bluff']);
  await page.getByTestId('friends-chat-input').fill('  ha, you got me\nthis time ');
  await page.getByTestId('friends-chat-send').click();
  await expect(page.getByTestId('friends-chat-input')).toHaveValue('');
  await expect(page.getByTestId('friends-chat-line').last()).toHaveText('ha, you got me this time');
  await expect(page.getByTestId('friends-chat-line').last()).toHaveAttribute('data-mine', 'true');
  // Sam has the chat open, so it lands in the conversation, not as a pop-up.
  await expect(sam.getByTestId('friends-chat-line').last()).toHaveText('Paulha, you got me this time');
  await expect(sam.getByTestId('friends-chat-bubble')).toHaveCount(0);

  // A typed message stops at 120 characters.
  await page.getByTestId('friends-chat-input').fill('x'.repeat(200));
  await expect(page.getByTestId('friends-chat-input')).toHaveValue('x'.repeat(120));
  await expect(page.getByTestId('friends-chat-left')).toHaveText('0 characters left');
  await page.getByTestId('friends-chat-close').click();
  await expect(page.getByTestId('friends-chat-panel')).toHaveCount(0);
});

test('FC-02 on a phone the open chat leaves your cards and the action buttons free to use', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 667 });
  const code = await hostTable(page);
  const sam = await page.context().newPage();
  await joinTable(sam, code, 'Sam', 2);
  await page.getByTestId('friends-deal').click();
  await expect(page.getByTestId('friends-my-cards')).toHaveAttribute('data-cards', '2');
  await expect(page.getByTestId('friends-status')).toContainText('Your turn');

  await page.getByTestId('friends-chat-open').click();
  const panel = await page.getByTestId('friends-chat-panel').boundingBox();
  const cards = await page.getByTestId('friends-my-cards').boundingBox();
  const buttons = await page.getByTestId('action-bar').boundingBox();
  expect(overlaps(panel, cards), `chat ${JSON.stringify(panel)} covers your cards ${JSON.stringify(cards)}`).toBe(false);
  expect(overlaps(panel, buttons), `chat ${JSON.stringify(panel)} covers the buttons ${JSON.stringify(buttons)}`).toBe(false);
  // You can still play with the chat open.
  const move = page.getByTestId('friends-screen').getByTestId('action-call').or(page.getByTestId('friends-screen').getByTestId('action-check')).first();
  await move.click();
  await expect(page.getByTestId('friends-status')).toContainText('Waiting for Sam');
  await page.getByTestId('friends-chat-quick-gl').click();
  await expect(sam.getByTestId('friends-chat-bubble')).toHaveText('Paul: Good luck');
});

test('FC-03 the host mutes a player: the table is told, their messages stop, unmute lets them back', async ({ page }) => {
  const code = await hostTable(page);
  const sam = await page.context().newPage();
  const jo = await page.context().newPage();
  await joinTable(sam, code, 'Sam', 2);
  await joinTable(jo, code, 'Jo', 4);

  await page.getByTestId('friends-seat-2').click();
  await page.getByTestId('friends-host-mute').click();
  await expect(page.getByTestId('friends-host-mute')).toHaveText('Unmute Sam in chat');
  await expect(page.getByTestId('friends-host-row-2')).toContainText('muted in chat');
  await page.getByTestId('friends-host-close').click();
  await expect(jo.getByTestId('friends-chat-bubble')).toHaveText('The host muted Sam.');

  // Sam can read the chat but has nothing to send with.
  await sam.getByTestId('friends-chat-open').click();
  await expect(sam.getByTestId('friends-chat-muted')).toBeVisible();
  await expect(sam.getByTestId('friends-chat-input')).toHaveCount(0);
  await expect(sam.getByTestId('friends-chat-note')).toHaveText('The host muted Sam.');

  // Unmuted, Sam's next message reaches Jo.
  await page.getByTestId('friends-seat-2').click();
  await page.getByTestId('friends-host-mute').click();
  await page.getByTestId('friends-host-close').click();
  await expect(sam.getByTestId('friends-chat-input')).toBeVisible();
  await sam.getByTestId('friends-chat-quick-ty').click();
  await jo.getByTestId('friends-chat-open').click();
  await expect(jo.getByTestId('friends-chat-log')).toContainText('Thanks');
  await expect(jo.getByTestId('friends-chat-note')).toHaveText(['The host muted Sam.', 'The host unmuted Sam.']);
});
