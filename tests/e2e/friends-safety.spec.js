/**
 * friends-safety.spec.js — the app-readiness blockers fixed on Jan 2 2027
 * (APP_READINESS.md), in the browser with ?net=local (the server's own code in
 * the tabs, as in friends-chat.spec.js).
 *
 * SF-01 typed chat goes through the server's word filter: everyone sees the starred text
 * SF-02 Hide this player's messages: their lines and bubbles leave your screen only; Show brings them back
 * SF-03 Report this player: one more tap sends it with the recent chat; after 3 reports a plain refusal; nobody is told
 * SF-04 the contact line in Help; the terms and privacy drafts: contact, delete steps, adults only, Draft tags
 * SF-05 an old copy of the app (server's minimum protocol raised) is asked to update: hosting and an invite link say so
 */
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

async function say(page, text) {
  await page.getByTestId('friends-chat-open').click();
  await page.getByTestId('friends-chat-input').fill(text);
  await page.getByTestId('friends-chat-send').click();
  await expect(page.getByTestId('friends-chat-input')).toHaveValue('');
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('friends-chat-input')).toHaveCount(0);
}

async function chatLines(page) {
  await page.getByTestId('friends-chat-open').click();
  const lines = await page.getByTestId('friends-chat-line').allTextContents();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('friends-chat-input')).toHaveCount(0);
  return lines;
}

const seatBubble = (p, seat) => p.locator(`[data-testid="friends-seat-bubble"][data-seat="${seat}"][data-placed="true"]`);

test('SF-01 typed chat goes through the word filter; everyone sees the starred text', async ({ page }) => {
  const code = await hostTable(page);
  const sam = await page.context().newPage();
  await joinTable(sam, code, 'Sam', 2);
  await say(sam, 'what a fucking river, class act');
  await expect(seatBubble(page, 2)).toHaveText('what a ******* river, class act');
  expect(await chatLines(page)).toContain('Samwhat a ******* river, class act');
  expect(await chatLines(sam)).toContain('Youwhat a ******* river, class act');
  // Quick messages and ordinary words are untouched.
  await sam.getByTestId('friends-chat-open').click();
  await sam.getByTestId('friends-chat-quick-gg').click();
  await expect(sam.getByTestId('friends-chat-line').last()).toHaveText('YouGood game');
});

test('SF-02 Hide this player\'s messages hides their lines and bubbles on your screen only', async ({ page }) => {
  const code = await hostTable(page);
  const sam = await page.context().newPage();
  await joinTable(sam, code, 'Sam', 2);
  const val = await page.context().newPage();
  await joinTable(val, code, 'Val', 4);

  await say(sam, 'first line');
  await expect(seatBubble(val, 2)).toHaveText('first line');

  // Val taps Sam's seat: the card has Hide and Report.
  await val.getByTestId('friends-seat-2').click();
  const card = val.getByTestId('friends-player-card');
  await expect(card).toContainText('Sam');
  await expect(val.getByTestId('friends-hide-player')).toHaveText('Hide this player\u2019s messages');
  await val.getByTestId('friends-hide-player').click();
  await expect(val.getByTestId('friends-hide-player')).toHaveAttribute('aria-pressed', 'true');
  await expect(val.getByTestId('friends-hide-note')).toBeVisible();
  // Tapping the card itself doesn't close it; outside does.
  await card.getByText('Sam').first().click();
  await expect(card).toBeVisible();
  await val.keyboard.press('Escape');
  await expect(card).toHaveCount(0);

  // Sam's old and new lines are gone from Val's screen, and no bubble comes from Sam.
  await say(sam, 'second line');
  await expect(seatBubble(page, 2)).toHaveText('second line');     // Paul still sees it
  await page.waitForTimeout(600);
  await expect(seatBubble(val, 2)).toHaveCount(0);
  const valLines = await chatLines(val);
  expect(valLines.some(l => /first line|second line/.test(l))).toBe(false);
  expect(await chatLines(page)).toEqual(expect.arrayContaining(['Samfirst line', 'Samsecond line']));
  await expect(val.getByTestId('friends-chat-unread')).toHaveCount(0);
  // Val's own lines and Paul's still show for Val.
  await say(page, 'paul here');
  await expect(seatBubble(val, 0)).toHaveText('paul here');
  // Kept on this device, for this table only.
  const kept = await val.evaluate(() => JSON.parse(localStorage.getItem('poker-trainer-chat-hidden') || '{}'));
  expect(Object.keys(kept)).toEqual([code]);
  expect(kept[code]).toHaveLength(1);
  expect(kept[code][0]).not.toContain('Sam');

  // Show again: Sam's lines come back.
  await val.getByTestId('friends-seat-2').click();
  await expect(val.getByTestId('friends-hide-player')).toHaveText('Show this player\u2019s messages');
  await val.getByTestId('friends-hide-player').click();
  await val.keyboard.press('Escape');
  expect(await chatLines(val)).toEqual(expect.arrayContaining(['Samfirst line', 'Samsecond line']));
  await say(sam, 'third line');
  await expect(seatBubble(val, 2)).toHaveText('third line');
});

test('SF-03 Report this player sends the recent chat; three at most; nobody is told', async ({ page }) => {
  const code = await hostTable(page);
  const sam = await page.context().newPage();
  await joinTable(sam, code, 'Sam', 2);
  const val = await page.context().newPage();
  await joinTable(val, code, 'Val', 4);
  await say(sam, 'you are all idiots');

  const report = async () => {
    await val.getByTestId('friends-seat-2').click();
    await val.getByTestId('friends-report-player').click();
    await expect(val.getByTestId('friends-report-confirm')).toContainText('The last 20 chat messages go with it');
    await val.getByTestId('friends-report-send').click();
    const res = val.getByTestId('friends-report-result');
    await expect(res).toBeVisible();
    const out = { ok: await res.getAttribute('data-ok'), text: await res.textContent() };
    await val.keyboard.press('Escape');
    await expect(val.getByTestId('friends-player-card')).toHaveCount(0);
    return out;
  };
  // Cancel sends nothing.
  await val.getByTestId('friends-seat-2').click();
  await val.getByTestId('friends-report-player').click();
  await val.getByTestId('friends-report-cancel').click();
  await expect(val.getByTestId('friends-report-player')).toBeVisible();
  await val.keyboard.press('Escape');
  expect(await val.evaluate(() => (window.__friendReports || []).length)).toBe(0);

  const first = await report();
  expect(first.ok).toBe('1');
  expect(first.text).toMatch(/report was sent/);
  const stored = await val.evaluate(() => window.__friendReports);
  expect(stored).toHaveLength(1);
  expect(stored[0].table_code).toBe(code);
  expect(stored[0].reported_name).toBe('Sam');
  expect(stored[0].chat.map(l => l.text)).toContain('you are all idiots');
  expect(stored[0].reporter_key).toMatch(/^w[a-z0-9]+$/);

  expect((await report()).ok).toBe('1');
  expect((await report()).ok).toBe('1');
  const fourth = await report();
  expect(fourth.ok).toBe('0');
  expect(fourth.text).toMatch(/most reports allowed/);
  expect(await val.evaluate(() => window.__friendReports.length)).toBe(3);

  // Nobody at the table is told: no note in Sam's or Paul's chat.
  for (const p of [sam, page]) expect((await chatLines(p)).some(l => /report/i.test(l))).toBe(false);
  // Your own seat and bots have no Hide or Report.
  await page.getByTestId('friends-seat-2').click();           // the host gets Host controls instead
  await expect(page.getByTestId('friends-report-player')).toHaveCount(0);
});

test('SF-04 contact line in Help; the legal drafts carry contact, delete steps and adults only', async ({ page }) => {
  await page.goto('/', { waitUntil: 'networkidle' });
  await page.getByTestId('open-help').click();
  const btn = page.getByTestId('help-section-contact');
  if ((await btn.getAttribute('aria-expanded')) !== 'true') await btn.click();
  await expect(page.getByTestId('help-contact-line')).toHaveText('Contact: [Paul to fill in]');
  await expect(page.locator('#help-body-contact')).toContainText('Report this player');
  await page.keyboard.press('Escape');

  await page.goto('/terms', { waitUntil: 'networkidle' });
  const terms = page.getByTestId('page-terms');
  await expect(terms).toContainText('(draft)');
  await expect(terms).toContainText('Contact: [Paul to fill in]');
  await expect(terms).toContainText('Tap Delete account and confirm');
  await expect(terms).toContainText('adults (18 and over)');
  expect(await page.getByTestId('legal-draft-tag').count()).toBeGreaterThanOrEqual(4);

  await page.goto('/privacy', { waitUntil: 'networkidle' });
  const privacy = page.getByTestId('page-privacy');
  await expect(privacy).toContainText('Poker Trainer is for adults (18 and over)');
  await expect(privacy).not.toContainText('under 13');
  await expect(privacy).toContainText('Contact: [Paul to fill in]');
  await expect(privacy).toContainText('the last 20 chat messages');
});

test('SF-05 an old copy of the app is asked to update', async ({ page }) => {
  const code = await hostTable(page);                                // a table made by this copy
  const old = await page.context().newPage();
  await old.addInitScript(() => { window.__POKER_TEST_OVERRIDES__ = { ...(window.__POKER_TEST_OVERRIDES__ || {}), friendMinProtocol: 3 }; });
  // An invite link says so before asking for a name.
  await old.goto(`/?net=local&table=${code}`);
  await expect(old.getByTestId('friends-invite-gone')).toContainText('Please update Poker Trainer to keep playing.');
  // Hosting says so too, and stays said in the lobby.
  await old.goto('/?net=local');
  await old.getByRole('button', { name: 'Friends', exact: true }).click();
  await old.getByTestId('friends-name').fill('Old');
  await old.getByTestId('friends-host-btn').click();
  await expect(old.getByTestId('friends-join-error').first()).toHaveText('Please update Poker Trainer to keep playing.');
  // The table this copy made plays on for the up-to-date copy.
  await expect(page.getByTestId('friends-table-code')).toHaveText(code);
});
