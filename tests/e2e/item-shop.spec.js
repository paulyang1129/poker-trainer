/**
 * Item shop (profile → Shop, or + Chips → Items): frames, titles, table items
 * and card designs bought with play chips (rules in engine/cosmetics.js).
 *
 * IS-01: buying takes the price off the bank, puts the item on, and the
 *        profile, header and a reload all keep it; Wear / Take off.
 * IS-02: an item you can't afford says how much more you need; + Chips opens
 *        Free chips and the Items tab is one tap away.
 * IS-03: at a Bots table only the chips off the table can be spent, the bought
 *        frame and card design show on your seat, and standing up banks the
 *        stack on top of what's left (no chips made or lost).
 * IS-04: at a Friends table the other player sees your frame and table item,
 *        taps your seat for your title, and sees a change at once. Your card
 *        design is used for every card on your screen (theirs and the board
 *        too), not on theirs.
 * IS-05: on a short phone screen the shop's Done button stays on screen while
 *        the list scrolls, and closes the shop.
 * IS-07: the shop button on your own avatar at a table (Bots on a phone, and
 *        Friends) opens the shop on Table items; what you buy shows on your
 *        seat straight away and you're still at the table. The button is grey.
 * IS-08: a table felt bought at the table turns the felt that color at once,
 *        stays after a reload, and Take off brings the green back.
 * IS-09: a felt with a design (Argyle) draws its pattern on the table and on
 *        its shop swatch.
 * IS-10: a scenic card design (Cosmos) paints the bots' backs with its night
 *        sky and keeps your faces plain; a scenic felt (Lava) draws its glows.
 */
import { test, expect } from '@playwright/test';

const ITEMS_KEY = 'poker-trainer-items';

async function seed(page, { bank, items = null, tab = 'trainer', overrides = {} }) {
  await page.addInitScript(({ bank, items, tab, overrides, key }) => {
    if (!sessionStorage.getItem('is-seeded')) {
      localStorage.setItem('poker-trainer-botpractice-chips', JSON.stringify({ player: bank }));
      if (items) localStorage.setItem(key, JSON.stringify(items)); else localStorage.removeItem(key);
      localStorage.removeItem('poker-trainer-botLevel');
      sessionStorage.setItem('is-seeded', '1');
    }
    localStorage.setItem('poker-trainer-tab', tab);
    window.__POKER_TEST_OVERRIDES__ = { defaultBuyInBB: 100, ...overrides };
  }, { bank, items, tab, overrides, key: ITEMS_KEY });
}

async function openItems(page) {
  await page.getByRole('button', { name: 'Profile' }).click();
  await page.getByTestId('open-item-shop').click();
  await expect(page.getByTestId('item-shop')).toBeVisible();
}

async function buy(page, id) {
  await page.getByTestId(`item-${id}-buy`).click();
  await expect(page.getByTestId(`item-${id}`)).toContainText('Spend');
  await page.getByTestId(`item-${id}-confirm`).click();
  await expect(page.getByTestId(`item-${id}`)).toHaveAttribute('data-worn', 'true');
}

test('IS-01 · buying takes the chips, puts the item on, and it stays after a reload', async ({ page }) => {
  await seed(page, { bank: 1_500_000 });
  await page.goto('/');
  await openItems(page);
  await expect(page.getByTestId('shop-spendable')).toHaveText('1,500,000');
  await expect(page.getByTestId('shop-held')).toHaveCount(0);

  // Buy asks once more before it spends.
  await page.getByTestId('item-frame-gold-buy').click();
  await page.getByTestId('item-frame-gold-cancel').click();
  await expect(page.getByTestId('chip-shop-bank')).toHaveText('1,500,000');
  await buy(page, 'frame-gold');
  await expect(page.getByTestId('chip-shop-bank')).toHaveText('1,000,000');
  await expect(page.getByTestId('shop-preview').locator('[data-frame="frame-gold"]')).toBeVisible();

  await page.getByTestId('item-kind-title').click();
  await buy(page, 'title-grinder');
  await expect(page.getByTestId('shop-preview-title')).toHaveText('Grinder');
  await page.getByTestId('item-kind-table').click();
  await buy(page, 'table-coffee');
  await expect(page.getByTestId('shop-preview').getByTestId('seat-table-item')).toHaveAttribute('data-item', 'table-coffee');
  await page.getByTestId('item-kind-cards').click();
  await buy(page, 'cards-crimson');
  await expect(page.getByTestId('shop-preview').locator('[data-design="cards-crimson"]').first()).toBeVisible();
  await expect(page.getByTestId('chip-shop-bank')).toHaveText('0');
  await page.getByTestId('chip-shop-close').click();

  // The header avatar wears the frame; the profile shows the title.
  await expect(page.locator('header [data-frame="frame-gold"]')).toBeVisible();
  await page.reload();
  await page.getByRole('button', { name: 'Profile' }).click();
  await expect(page.getByTestId('profile-title')).toHaveText('Grinder');
  await expect(page.getByTestId('open-item-shop')).toContainText('4 owned');

  // Take off and wear again: owned items cost nothing.
  await page.getByTestId('open-item-shop').click();
  await page.getByTestId('item-frame-gold-off').click();
  await expect(page.getByTestId('item-frame-gold')).not.toHaveAttribute('data-worn', 'true');
  await expect(page.locator('header [data-frame]')).toHaveCount(0);
  await page.getByTestId('item-frame-gold-wear').click();
  await expect(page.locator('header [data-frame="frame-gold"]')).toBeVisible();
  await expect(page.getByTestId('chip-shop-bank')).toHaveText('0');
});

test('IS-02 · too dear says how much more; + Chips opens Free chips beside Items', async ({ page }) => {
  await seed(page, { bank: 300_000 });
  await page.goto('/');
  await page.getByTestId('add-chips').click();
  await expect(page.getByTestId('chip-package-beginner')).toBeVisible();
  await expect(page.getByTestId('shop-tab-chips')).toHaveAttribute('aria-selected', 'true');
  await page.getByTestId('shop-tab-items').click();
  await expect(page.getByTestId('item-frame-gold-buy')).toBeDisabled();
  await expect(page.getByTestId('item-frame-gold-buy')).toHaveText('Need 200K');
  await expect(page.getByTestId('item-frame-silver-buy')).toBeEnabled();
  // A free package makes it affordable.
  await page.getByTestId('shop-tab-chips').click();
  await page.getByTestId('chip-package-casual-claim').click();
  await page.getByTestId('shop-tab-items').click();
  await expect(page.getByTestId('item-frame-gold-buy')).toBeEnabled();
});

test('IS-03 · at a Bots table only chips off the table can be spent', async ({ page }) => {
  await seed(page, { bank: 1_000_000, tab: 'bots', overrides: { botFold: true, botActionDelay: 10 } });
  await page.goto('/');
  await expect(page.locator('button', { hasText: 'Start Playing' })).toBeVisible({ timeout: 8_000 });
  await page.locator('button').filter({ hasText: /^1$/ }).click();
  await page.locator('button', { hasText: 'Start Playing' }).click();
  await page.waitForFunction(() => window.__POKER_STATE__?.phase && window.__POKER_STATE__.phase !== 'setup', null, { timeout: 10_000 });

  await openItems(page);
  // 100,000 bought in at Beginner: 900,000 left to spend.
  await expect(page.getByTestId('shop-spendable')).toHaveText('900,000');
  await expect(page.getByTestId('shop-held')).toBeVisible();
  await buy(page, 'frame-silver');
  await expect(page.getByTestId('shop-spendable')).toHaveText('750,000');
  // The ruby frame (1M) is within the bank but not within what's off the table.
  await expect(page.getByTestId('item-frame-ruby-buy')).toBeDisabled();
  await page.getByTestId('item-kind-cards').click();
  await expect(page.getByTestId('item-cards-midnight-buy')).toBeDisabled();
  await buy(page, 'cards-classic-blue');
  await expect(page.getByTestId('shop-spendable')).toHaveText('250,000');
  await page.getByTestId('chip-shop-close').click();

  // Your seat wears it: the frame, and the classic blue design on your cards.
  const seat = page.locator('[data-mode="bots"] [data-testid="hero-seat"]');
  await expect(seat.locator('[data-frame="frame-silver"]')).toBeVisible();
  await expect(seat.locator('[data-design="cards-classic-blue"]').first()).toBeAttached({ timeout: 10_000 });

  // Stand up: the stack (about 100,000, the bots fold) goes back on top of the 250,000 left.
  await page.getByTestId('stand-up-btn').click();
  const yes = page.getByTestId('leave-confirm-yes');
  if (await yes.isVisible().catch(() => false)) await yes.click();
  await expect(page.locator('button', { hasText: 'Start Playing' })).toBeVisible({ timeout: 10_000 });
  const bank = await page.evaluate(() => JSON.parse(localStorage.getItem('poker-trainer-botpractice-chips')).player);
  expect(bank).toBeGreaterThan(250_000 + 90_000);
  expect(bank).toBeLessThan(250_000 + 200_000);
  // The shop sees the whole bank again.
  await openItems(page);
  await expect(page.getByTestId('shop-spendable')).toHaveText(bank.toLocaleString('en-US'));
});

async function hostTable(page, name) {
  await page.goto('/?net=local');
  await page.getByRole('button', { name: 'Friends', exact: true }).click();
  await page.getByTestId('friends-name').fill(name);
  await page.getByTestId('friends-host-btn').click();
  return (await page.getByTestId('friends-table-code').textContent()).trim();
}

test('IS-04 · at a Friends table the other player sees what you wear', async ({ page }) => {
  // The host wears a frame, a crown, neon cards and a title. Both tabs share
  // storage, so the guest's tab reads no items (it can't clear them: tabs of one
  // browser now follow each other's items, and the host would take them off).
  await seed(page, {
    bank: 1_000_000, tab: 'friends',
    items: { owned: ['frame-gold', 'table-crown', 'cards-neon', 'title-shark'], equipped: { frame: 'frame-gold', table: 'table-crown', cards: 'cards-neon', title: 'title-shark' } },
  });
  const code = await hostTable(page, 'Paul');
  const mine = page.locator('[data-mode="friends"] [data-testid="friends-my-cards"]');
  await expect(mine.locator('[data-frame="frame-gold"]')).toBeVisible();

  const sam = await page.context().newPage();
  await sam.addInitScript((key) => {
    const get = Storage.prototype.getItem;
    Storage.prototype.getItem = function (k) { return k === key ? null : get.call(this, k); };
  }, ITEMS_KEY);
  await sam.goto(`/?net=local&table=${code}`);
  await sam.getByTestId('friends-name').fill('Sam');
  await sam.getByTestId('friends-join-btn').click();
  await expect(sam.getByTestId('friends-table-code')).toHaveText(code);
  await sam.getByTestId('friends-sit-3').click();
  const dialog = sam.getByTestId('friends-buyin-dialog');
  await expect(sam.getByTestId('friends-seat-3').or(dialog).first()).toBeVisible();
  if (await dialog.isVisible()) await sam.getByTestId('friends-buyin').click();
  await expect(sam.getByTestId('friends-seat-3')).toContainText('Sam (you)');

  const paulSeat = sam.getByTestId('friends-seat-0');
  await expect(paulSeat.locator('[data-frame="frame-gold"]')).toBeVisible();
  await expect(paulSeat.getByTestId('seat-table-item')).toHaveAttribute('data-item', 'table-crown');
  // Sam wears nothing.
  await expect(page.getByTestId('friends-seat-3').locator('[data-frame]')).toHaveCount(0);

  // Paul's neon design: every card on Paul's screen, Sam's backs included;
  // none on Sam's screen, where the standard deck is Sam's choice.
  await page.getByTestId('friends-deal').click();
  await expect(page.getByTestId('friends-seat-3').locator('[data-design="cards-neon"]').first()).toBeVisible();
  await expect(page.locator('[data-testid="friends-my-cards"] [data-design="cards-neon"]').first()).toBeVisible();
  await expect(sam.getByTestId('friends-my-cards')).toHaveAttribute('data-cards', '2');
  await expect(sam.locator('[data-mode="friends"] [data-design]')).toHaveCount(0);

  // Sam taps Paul's seat: his card with the title.
  await paulSeat.click();
  await expect(sam.getByTestId('friends-player-card')).toContainText('Paul');
  await expect(sam.getByTestId('friends-player-title')).toHaveText('Shark');
  await sam.keyboard.press('Escape');
  await expect(sam.getByTestId('friends-player-card')).toHaveCount(0);

  // Paul takes the frame off mid-table: Sam sees it go. (Sam's tab cleared the
  // shared storage before it loaded, so Paul's items go back first.)
  await page.evaluate((key) => localStorage.setItem(key, JSON.stringify({
    owned: ['frame-gold', 'table-crown', 'cards-neon', 'title-shark'],
    equipped: { frame: 'frame-gold', table: 'table-crown', cards: 'cards-neon', title: 'title-shark' },
  })), ITEMS_KEY);
  await openItems(page);
  await page.getByTestId('item-frame-gold-off').click();
  await page.getByTestId('chip-shop-close').click();
  await expect(paulSeat.locator('[data-frame]')).toHaveCount(0);
  await expect(paulSeat.getByTestId('seat-table-item')).toHaveAttribute('data-item', 'table-crown');
});

test('IS-05 · on a short phone screen Done stays on screen while the list scrolls', async ({ page }) => {
  // About what an iPhone SE shows with Safari's bars in view.
  await page.setViewportSize({ width: 375, height: 520 });
  await seed(page, { bank: 1_000_000 });
  await page.goto('/');
  await openItems(page);
  const done = page.getByTestId('chip-shop-close');
  const onScreen = async () => {
    const b = await done.boundingBox();
    return !!b && b.y >= 0 && b.y + b.height <= 520 && b.x >= 0 && b.x + b.width <= 375;
  };
  expect(await onScreen()).toBe(true);
  const sheet = await page.getByTestId('chip-shop').locator('> div').boundingBox();
  expect(sheet.y).toBeGreaterThanOrEqual(0);
  expect(sheet.y + sheet.height).toBeLessThanOrEqual(520);
  // Scroll the list to the bottom (the Diamond frame) and back: Done never moves off.
  const body = page.getByTestId('chip-shop-body');
  await body.evaluate((el) => { el.scrollTop = el.scrollHeight; });
  await expect(page.getByTestId('item-frame-diamond')).toBeInViewport();
  expect(await onScreen()).toBe(true);
  await page.mouse.move(187, 400);
  await page.mouse.wheel(0, -2000);
  expect(await onScreen()).toBe(true);
  // The page behind doesn't scroll while the shop is open.
  expect(await page.evaluate(() => getComputedStyle(document.documentElement).overflow)).toBe('hidden');
  await done.click();
  await expect(page.getByTestId('chip-shop')).toHaveCount(0);
  expect(await page.evaluate(() => getComputedStyle(document.documentElement).overflow)).not.toBe('hidden');
});

test('IS-06 · your card design is used for the board and the bots\' cards too', async ({ page }) => {
  await seed(page, {
    bank: 1_000_000, tab: 'bots', overrides: { botCall: true, botActionDelay: 10 },
    items: { owned: ['cards-gold'], equipped: { cards: 'cards-gold' } },
  });
  await page.goto('/');
  await page.locator('button').filter({ hasText: /^1$/ }).click();
  await page.locator('button', { hasText: 'Start Playing' }).click();
  const bots = page.locator('[data-mode="bots"]');
  // The bot's face-down cards wear the gold backs.
  await expect(bots.locator('[data-testid^="bot-seat-"] [data-design="cards-gold"]').first()).toBeVisible({ timeout: 10_000 });
  // Call to the flop: the board cards wear it too.
  const call = page.locator('[data-testid="main-action-buttons"]').locator('button', { hasText: /Call|Check/ }).first();
  await expect(call).toBeEnabled({ timeout: 15_000 });
  await call.click();
  // Your two cards plus the flop face up.
  const faces = bots.locator('[data-face-up="true"]');
  await expect.poll(() => faces.count(), { timeout: 15_000 }).toBeGreaterThanOrEqual(5);
  expect(await bots.locator('[data-face-up="true"]:not([data-design="cards-gold"])').count()).toBe(0);
  // Taking the design off puts every card back to the standard deck.
  await openItems(page);
  await page.getByTestId('item-kind-cards').click();
  await page.getByTestId('item-cards-gold-off').click();
  await page.getByTestId('chip-shop-close').click();
  await expect(bots.locator('[data-design]')).toHaveCount(0);
});

test('IS-07 · the shop button by your seat opens the shop on Table items', async ({ page }) => {
  await page.setViewportSize({ width: 393, height: 760 });
  await seed(page, { bank: 1_000_000, tab: 'bots', overrides: { botFold: true, botActionDelay: 10 } });
  await page.goto('/');
  await page.locator('button').filter({ hasText: /^1$/ }).click();
  await page.locator('button', { hasText: 'Start Playing' }).click();
  await page.waitForFunction(() => window.__POKER_STATE__?.phase && window.__POKER_STATE__.phase !== 'setup', null, { timeout: 10_000 });

  const seat = page.locator('[data-mode="bots"] [data-testid="hero-seat"]');
  const btn = seat.getByTestId('seat-shop');
  await expect(btn).toBeVisible();
  // Grey, not gold.
  expect(await btn.evaluate(el => getComputedStyle(el).backgroundImage)).toContain('rgb(156, 163, 175)');
  // On screen and big enough to tap.
  const box = await btn.boundingBox();
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.width).toBeGreaterThanOrEqual(20);
  await btn.click();
  await expect(page.getByTestId('item-shop')).toBeVisible();
  await expect(page.getByTestId('item-kind-table')).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByTestId('shop-spendable')).toHaveText('900,000');
  await buy(page, 'table-coffee');
  await page.getByTestId('chip-shop-close').click();
  await expect(seat.getByTestId('seat-table-item')).toHaveAttribute('data-item', 'table-coffee');
  // Still seated at the table.
  expect(await page.evaluate(() => window.__POKER_STATE__.phase)).not.toBe('setup');

  // A Friends table: the same button by your own avatar (here the host, not dealt in yet).
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.getByTestId('stand-up-btn').click();
  const yes = page.getByTestId('leave-confirm-yes');
  if (await yes.isVisible().catch(() => false)) await yes.click();
  await hostTable(page, 'Paul');
  const friendsBtn = page.locator('[data-mode="friends"]').getByTestId('seat-shop');
  await expect(friendsBtn).toBeVisible();
  // The host's own avatar still opens their seat controls.
  await expect(page.getByTestId('friends-manage-me')).toBeVisible();
  await friendsBtn.click();
  await expect(page.getByTestId('item-kind-table')).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByTestId('item-table-coffee')).toHaveAttribute('data-worn', 'true');
  await page.getByTestId('chip-shop-close').click();
  await expect(page.getByTestId('friends-host-panel')).toHaveCount(0);
});

test('IS-08 · a table felt changes the table at once and stays after a reload', async ({ page }) => {
  await page.setViewportSize({ width: 393, height: 760 });
  await seed(page, { bank: 5_000_000, tab: 'bots', overrides: { botFold: true, botActionDelay: 10 } });
  await page.goto('/');
  await page.locator('button').filter({ hasText: /^1$/ }).click();
  await page.locator('button', { hasText: 'Start Playing' }).click();
  await page.waitForFunction(() => window.__POKER_STATE__?.phase && window.__POKER_STATE__.phase !== 'setup', null, { timeout: 10_000 });

  const table = page.locator('[data-mode="bots"] [data-testid="poker-table"]');
  await expect(table).not.toHaveAttribute('data-felt', /./);
  await page.locator('[data-mode="bots"] [data-testid="hero-seat"]').getByTestId('seat-shop').click();
  await page.getByTestId('item-kind-felt').click();
  await expect(page.getByTestId('item-felt-blue')).toBeVisible();
  await buy(page, 'felt-blue');
  await page.getByTestId('chip-shop-close').click();
  await expect(table).toHaveAttribute('data-felt', 'felt-blue');
  expect(await table.evaluate(el => getComputedStyle(el).backgroundImage)).toContain('rgb(47, 111, 209)');

  // A reload (automated browsers come back to the table setup): the felt is still worn.
  await page.reload();
  await page.locator('button').filter({ hasText: /^1$/ }).click();
  await page.locator('button', { hasText: 'Start Playing' }).click();
  await expect(page.locator('[data-mode="bots"] [data-testid="poker-table"]')).toHaveAttribute('data-felt', 'felt-blue');

  await openItems(page);
  await page.getByTestId('item-kind-felt').click();
  await page.getByTestId('item-felt-blue-off').click();
  await page.getByTestId('chip-shop-close').click();
  await expect(page.locator('[data-mode="bots"] [data-testid="poker-table"]')).not.toHaveAttribute('data-felt', /./);
});

test('IS-09 · a felt with a design draws its pattern on the table and its swatch', async ({ page }) => {
  await page.setViewportSize({ width: 393, height: 760 });
  await seed(page, {
    bank: 1_000_000, tab: 'bots', overrides: { botFold: true, botActionDelay: 10 },
    items: { owned: ['felt-argyle'], equipped: { felt: 'felt-argyle' } },
  });
  await page.goto('/');
  await page.locator('button').filter({ hasText: /^1$/ }).click();
  await page.locator('button', { hasText: 'Start Playing' }).click();
  const table = page.locator('[data-mode="bots"] [data-testid="poker-table"]');
  await expect(table).toHaveAttribute('data-felt', 'felt-argyle');
  const bg = await table.evaluate(el => getComputedStyle(el).backgroundImage);
  // The lattice (two diagonal line layers and a stitch) over the blue spotlight.
  expect((bg.match(/repeating-linear-gradient/g) || []).length).toBeGreaterThanOrEqual(4);
  expect(bg).toContain('rgb(44, 95, 192)');

  await openItems(page);
  await page.getByTestId('item-kind-felt').click();
  const swatch = page.locator('[data-felt-swatch="felt-argyle"]');
  await expect(swatch).toBeVisible();
  expect(await swatch.evaluate(el => getComputedStyle(el).backgroundImage)).toContain('repeating-linear-gradient');
  await expect(page.getByTestId('item-felt-argyle')).toHaveAttribute('data-worn', 'true');
});

test('IS-10 · a scenic card back and a scenic felt draw at the table, faces stay plain', async ({ page }) => {
  await page.setViewportSize({ width: 393, height: 760 });
  await seed(page, {
    bank: 1_000_000, tab: 'bots', overrides: { botFold: true, botActionDelay: 10 },
    items: { owned: ['cards-cosmos', 'felt-lava'], equipped: { cards: 'cards-cosmos', felt: 'felt-lava' } },
  });
  await page.goto('/');
  await page.locator('button').filter({ hasText: /^1$/ }).click();
  await page.locator('button', { hasText: 'Start Playing' }).click();
  const bots = page.locator('[data-mode="bots"]');
  const table = bots.locator('[data-testid="poker-table"]');
  await expect(table).toHaveAttribute('data-felt', 'felt-lava');
  expect(await table.evaluate(el => getComputedStyle(el).backgroundImage)).toContain('radial-gradient');
  const back = bots.locator('[data-testid^="bot-seat-"] [data-design="cards-cosmos"]').first();
  await expect(back).toBeVisible({ timeout: 10_000 });
  // The night sky: nebula glows in the back's own background.
  expect(await back.evaluate(el => getComputedStyle(el).backgroundImage)).toContain('radial-gradient');
  // Your own cards: a plain face (no glow or pattern), the design's dark ink.
  const face = bots.locator('[data-testid="hero-seat"] [data-face-up="true"][data-design="cards-cosmos"]').first();
  await expect(face).toBeVisible({ timeout: 10_000 });
  expect(await face.evaluate(el => getComputedStyle(el).backgroundImage)).not.toContain('radial-gradient');
});
