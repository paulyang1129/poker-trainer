/**
 * Chip frames on a Friends table: a host and two friends (tabs of one browser,
 * ?net=local) play hands with folds and check-downs while the host's screen is
 * checked every frame for stray, doubled or jumping chips (rules in
 * chip-frames.spec.js). Runs in the friends project, alone, so the frame
 * sampling isn't starved by other tests.
 */
import { test, expect } from '@playwright/test';
import { installSampler, rand, findings, describe } from './lib/chip-frames.js';

test.describe.configure({ timeout: 200_000 });

test('CF-05 · Friends table: folds and showdowns leave no stray or doubled chips', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript(installSampler);
  await page.goto('/?net=local');
  await page.getByRole('button', { name: 'Friends', exact: true }).click();
  await page.getByTestId('friends-name').fill('Paul');
  await page.getByTestId('friends-host-btn').click();
  const code = (await page.getByTestId('friends-table-code').textContent()).trim();
  const guests = [];
  for (const [name, seat] of [['Sam', 2], ['Jo', 5]]) {
    const g = await page.context().newPage();
    await g.goto(`/?net=local&table=${code}`);
    await g.getByTestId('friends-name').fill(name);
    await g.getByTestId('friends-join-btn').click();
    await g.getByTestId(`friends-sit-${seat}`).click();
    await g.getByTestId('friends-buyin').click();
    await expect(g.getByTestId(`friends-seat-${seat}`)).toContainText(`${name} (you)`);
    guests.push(g);
  }
  const pages = [page, ...guests];
  await page.getByTestId('friends-deal').click();

  let played = 0;
  const deadline = Date.now() + 150_000;
  while (played < 6 && Date.now() < deadline) {
    const status = await page.getByTestId('friends-status').textContent().catch(() => '');
    if (/wins? /.test(status)) {
      played++;
      // The next hand deals itself a few seconds after the result.
      await expect(page.getByTestId('friends-status')).not.toContainText(/wins? /, { timeout: 15_000 }).catch(() => {});
      continue;
    }
    for (const p of pages) {
      const screen = p.getByTestId('friends-screen');
      const fold = screen.getByTestId('action-fold');
      const check = screen.getByTestId('action-check');
      const call = screen.getByTestId('action-call');
      const tap = (b) => b.click({ timeout: 2_000 }).then(() => true, () => false);
      // While it isn't your turn the buttons show too, greyed out under the
      // "queue next action" strip, so only an enabled button is a turn.
      const live = async (b) => (await b.isVisible()) && b.isEnabled({ timeout: 500 }).catch(() => false);
      if (await live(fold) && rand() < 0.25) { await tap(fold); break; }
      if (await live(check)) { await tap(check); break; }
      if (await live(call)) { await tap(call); break; }
    }
    await page.waitForTimeout(120);
  }
  const finds = await findings(page);
  expect(played, 'CF-05 played enough hands').toBeGreaterThanOrEqual(4);
  expect(finds, describe(finds)).toEqual([]);
  });
