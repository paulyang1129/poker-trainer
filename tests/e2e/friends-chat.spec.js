// Chat at a friends table: typed and one-tap quick messages reach everyone,
// a new message pops up in a bubble from the sender's avatar (yours too) and
// counts on the Chat button, every line in the chat says who sent it, the open chat leaves your cards and the action buttons free on a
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

const seatBubble = (p, seat) => p.locator(`[data-testid="friends-seat-bubble"][data-seat="${seat}"][data-placed="true"]`);

// No bubble on screen covers a card, the action bar or another bubble.
async function bubblesClear(p) {
  const bad = await p.evaluate(() => {
    const box = (n) => n.getBoundingClientRect();
    const hit = (a, b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
    const bubbles = [...document.querySelectorAll('[data-testid="friends-seat-bubble"][data-placed="true"]')];
    const things = [...document.querySelectorAll('[data-card], [data-testid="action-bar"]')];
    const out = [];
    bubbles.forEach((b, i) => {
      things.forEach(t => { if (hit(box(b), box(t))) out.push(`bubble ${b.dataset.seat} covers ${t.dataset.testid || 'a card'}`); });
      bubbles.slice(i + 1).forEach(o => { if (hit(box(b), box(o))) out.push(`bubbles ${b.dataset.seat} and ${o.dataset.seat} overlap`); });
    });
    return out;
  });
  expect(bad).toEqual([]);
}

test('FC-01 a quick message and a typed one reach the table; new ones pop up from the sender and count on the Chat button', async ({ page }) => {
  const code = await hostTable(page);
  const sam = await page.context().newPage();
  await joinTable(sam, code, 'Sam', 2);

  // Sam taps Good bluff: it pops up from Sam's avatar on both screens, and
  // Paul gets a 1 on Chat.
  await sam.getByTestId('friends-chat-open').click();
  await expect(sam.getByTestId('friends-chat-quick-nh')).toHaveText('Nice hand');
  await sam.getByTestId('friends-chat-quick-bluff').click();
  await expect(sam.getByTestId('friends-chat-line')).toHaveText('YouGood bluff');
  await expect(sam.getByTestId('friends-chat-from')).toHaveText('You');
  await expect(seatBubble(page, 2)).toHaveText('Good bluff');
  await expect(seatBubble(sam, 2)).toHaveText('Good bluff');
  await expect(page.getByTestId('friends-chat-bubble')).toHaveCount(0);
  await expect(page.getByTestId('friends-chat-unread')).toHaveText('1');
  // The bubble lets taps through and sits next to Sam's avatar.
  await expect(seatBubble(page, 2)).toHaveCSS('pointer-events', 'none');
  const av = await page.locator('[data-chat-anchor="2"]').boundingBox();
  const bub = await seatBubble(page, 2).boundingBox();
  const gap = Math.max(bub.x - (av.x + av.width), av.x - (bub.x + bub.width), bub.y - (av.y + av.height), av.y - (bub.y + bub.height));
  expect(gap).toBeLessThan(40);
  await bubblesClear(page);
  // It goes after a few seconds.
  await expect(seatBubble(page, 2)).toHaveCount(0, { timeout: 8_000 });

  // Paul opens the chat (the count clears) and types back.
  await page.getByTestId('friends-chat-open').click();
  await expect(page.getByTestId('friends-chat-unread')).toHaveCount(0);
  await expect(page.getByTestId('friends-chat-line')).toContainText(['SamGood bluff']);
  await expect(page.getByTestId('friends-chat-from')).toHaveText(['Sam']);
  await page.getByTestId('friends-chat-input').fill('  ha, you got me\nthis time ');
  await page.getByTestId('friends-chat-send').click();
  await expect(page.getByTestId('friends-chat-input')).toHaveValue('');
  await expect(page.getByTestId('friends-chat-line').last()).toHaveText('Youha, you got me this time');
  // Your own message pops up from your own avatar too.
  await expect(seatBubble(page, 0)).toHaveText('ha, you got me this time');
  await expect(page.getByTestId('friends-chat-line').last()).toHaveAttribute('data-mine', 'true');
  // Sam has the chat open, so it lands in the conversation, not as a pop-up.
  await expect(sam.getByTestId('friends-chat-line').last()).toHaveText('Paulha, you got me this time');
  await expect(seatBubble(sam, 0)).toHaveText('ha, you got me this time');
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
  await expect(seatBubble(sam, 0)).toHaveText('Good luck');
  await page.getByTestId('friends-chat-close').click();
  // Mid-hand on a phone, the bubbles from both seats stay off every card and the buttons.
  await sam.getByTestId('friends-chat-open').click();
  await sam.getByTestId('friends-chat-quick-nh').click();
  await expect(seatBubble(page, 2)).toHaveText('Nice hand');
  await page.getByTestId('friends-chat-open').click();
  await page.getByTestId('friends-chat-quick-ty').click();
  await page.getByTestId('friends-chat-close').click();
  await expect(seatBubble(page, 0)).toHaveText('Thanks');
  await bubblesClear(page);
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
