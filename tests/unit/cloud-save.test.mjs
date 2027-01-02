/**
 * cloud-save.test.mjs — cloud save (src/platform/cloudSync.js, rules in
 * src/engine/cloudSave.js) against the in-memory Supabase stand-in
 * (src/platform/cloudFake.js). Two "devices" share one server: each has its
 * own localStorage and its own sign-in.
 *
 * Run: node tests/unit/cloud-save.test.mjs
 */
import assert from 'node:assert/strict';

// ── A browser-ish world: localStorage, window events, document visibility ────
class MemStorage {
  constructor() { this.m = new Map(); }
  getItem(k) { return this.m.has(k) ? this.m.get(k) : null; }
  setItem(k, v) { this.m.set(k, String(v)); }
  removeItem(k) { this.m.delete(k); }
  clear() { this.m.clear(); }
}
const win = new EventTarget();
win.location = { origin: 'https://poker.example', pathname: '/', hash: '', search: '', reload() {} };
globalThis.window = win;
globalThis.document = Object.assign(new EventTarget(), { visibilityState: 'visible' });

const {
  SYNCED_KEYS, makeSnapshot, isEmptySnapshot, decideOnLink, summarize, fitSnapshot, snapshotBytes, normalizeSnapshot,
} = await import('../../src/engine/cloudSave.js');
const cloudSaveRules = await import('../../src/engine/cloudSave.js');
const storage = await import('../../src/platform/storage.js');
const cloud = await import('../../src/platform/cloudSync.js');
const { fakeCloudClient, fakeServer, FAKE_CODE } = await import('../../src/platform/cloudFake.js');

const wait = (ms) => new Promise(r => setTimeout(r, ms));
let passed = 0;
async function test(name, fn) {
  await fn();
  passed++;
  console.log(`  ✓ ${name}`);
}

// ── Engine rules ─────────────────────────────────────────────────────────────
const chipsItem = (n) => JSON.stringify({ player: n });
const statsItem = (hands) => JSON.stringify({ modes: { bots: { hands } } });

await test('a fresh device counts as empty; name and table picks alone do not count as progress', () => {
  assert.equal(isEmptySnapshot(makeSnapshot({})), true);
  assert.equal(isEmptySnapshot(makeSnapshot({ playerName: 'Paul', 'poker-trainer-botCount': '3', 'poker-trainer-botpractice-chips': chipsItem(1_000_000) })), true);
  assert.equal(isEmptySnapshot(makeSnapshot({ 'poker-trainer-botpractice-chips': chipsItem(950_000) })), false);
  assert.equal(isEmptySnapshot(makeSnapshot({ 'poker-trainer-player-stats': statsItem(1) })), false);
  assert.equal(isEmptySnapshot(makeSnapshot({ 'poker-trainer-chip-shop': JSON.stringify({ claims: { p100k: 1 } }) })), false);
});

await test('linking: empty cloud takes the device, empty device takes the cloud, both with progress asks', () => {
  const busy = makeSnapshot({ 'poker-trainer-botpractice-chips': chipsItem(2_000_000), 'poker-trainer-player-stats': statsItem(40) });
  const other = makeSnapshot({ 'poker-trainer-botpractice-chips': chipsItem(300_000), 'poker-trainer-player-stats': statsItem(5) });
  assert.equal(decideOnLink(busy, null), 'upload');
  assert.equal(decideOnLink(busy, makeSnapshot({})), 'upload');
  assert.equal(decideOnLink(makeSnapshot({}), busy), 'download');
  assert.equal(decideOnLink(busy, busy), 'same');
  assert.equal(decideOnLink(busy, other), 'ask');
  assert.deepEqual(summarize(busy), { chips: 2_000_000, hands: 40, historyHands: 0, name: '' });
});

await test('a snapshot keeps only synced keys holding strings; damaged saves read as empty', () => {
  const s = makeSnapshot({ 'poker-trainer-tab': 'bots', 'poker-trainer-friends-id': 'x', playerName: 'Paul', playerAvatar: 7 });
  assert.deepEqual(s.items, { playerName: 'Paul' });
  assert.deepEqual(normalizeSnapshot(null).items, {});
  assert.deepEqual(normalizeSnapshot({ items: 'nope' }).items, {});
  assert.ok(!SYNCED_KEYS.includes('poker-trainer-tab'));
});

await test('keys a newer app saved are picked out and carried along; this version\'s own keys win', () => {
  const { unknownItems, withUnknownItems } = cloudSaveRules;
  const raw = { items: { playerName: 'Old', 'poker-trainer-new-thing': '{"a":1}', 'bad key!': 'x', 'poker-trainer-num': 5 } };
  assert.deepEqual(unknownItems(raw), { 'poker-trainer-new-thing': '{"a":1}' });
  assert.deepEqual(unknownItems(null), {});
  const sent = withUnknownItems(makeSnapshot({ playerName: 'Paul' }), { ...unknownItems(raw), playerName: 'Old' });
  assert.deepEqual(sent.items, { 'poker-trainer-new-thing': '{"a":1}', playerName: 'Paul' });
});

await test('an oversized save drops its oldest history hands first', () => {
  const hands = Array.from({ length: 100 }, (_, i) => ({ id: i, pad: 'x'.repeat(2000) }));
  const snap = makeSnapshot({ '__POKER_HAND_HISTORY__': JSON.stringify(hands), playerName: 'Paul' });
  const fit = fitSnapshot(snap, 60_000);
  assert.ok(snapshotBytes(fit) <= 60_000);
  const kept = JSON.parse(fit.items['__POKER_HAND_HISTORY__']);
  assert.ok(kept.length > 0 && kept.length < 100);
  assert.equal(kept[kept.length - 1].id, 99, 'newest hand kept');
  assert.equal(fit.items.playerName, 'Paul');
});

// ── Devices against one server ───────────────────────────────────────────────
const server = fakeServer();
const devices = {};
let reloads = 0;
cloud.setReloadForTests(() => { reloads++; });

// Switch the world to a device: its storage, its client, a fresh app start.
async function boot(name, { timeoutMs = 500 } = {}) {
  if (!devices[name]) devices[name] = { store: new MemStorage(), client: fakeCloudClient({ server }) };
  const d = devices[name];
  globalThis.localStorage = d.store;
  cloud.resetCloudForTests();
  cloud.useCloudClientForTests(d.client);
  reloads = 0;
  await cloud.startCloud({ timeoutMs });
  await wait(20);
  return d;
}
const status = () => cloud.cloudState().status;
const bank = () => storage.loadBotChips().player;
const row = (email = 'paul@example.com') => server.rows[`user-${email.replace(/[^a-z0-9]/g, '-')}`];
async function signIn(email = 'paul@example.com') {
  await cloud.sendSignInLink(email);
  await cloud.verifySignInCode(email, FAKE_CODE);
  await wait(20);
}

await test('device A with progress signs in: its progress becomes the cloud save', async () => {
  await boot('A');
  assert.equal(status(), 'signed-out');
  storage.saveBotChips(1_250_000);
  storage.savePref('playerName', 'Paul');
  storage.savePref('poker-trainer-tab', 'bots');
  await signIn();
  assert.equal(status(), 'synced');
  assert.equal(row().rev, 1);
  assert.equal(JSON.parse(row().data.items['poker-trainer-botpractice-chips']).player, 1_250_000);
  assert.equal(row().data.items.playerName, 'Paul');
  assert.equal(row().data.items['poker-trainer-tab'], undefined, 'the open tab stays on the device');
  assert.equal(reloads, 0, 'nothing on A changed, no restart');
});

await test('a fresh device B signs in and takes the cloud save (then restarts to show it)', async () => {
  await boot('B');
  assert.equal(bank(), 1_000_000);
  await signIn();
  assert.equal(bank(), 1_250_000);
  assert.equal(storage.loadPref('playerName'), 'Paul');
  assert.equal(reloads, 1);
  assert.deepEqual(storage.loadCloudMeta(), { userId: 'user-paul-example-com', rev: 1, dirty: false });
});

await test('B plays: the change reaches the cloud a couple of seconds later, grouped into one save', async () => {
  storage.saveBotChips(1_200_000, 'table');
  storage.saveBotChips(1_180_000, 'table');
  assert.equal(storage.loadCloudMeta().dirty, true);
  assert.equal(row().rev, 1, 'not sent straight away');
  await wait(cloud.PUSH_DELAY_MS + 100);
  assert.equal(row().rev, 2);
  assert.equal(JSON.parse(row().data.items['poker-trainer-botpractice-chips']).player, 1_180_000);
  assert.equal(storage.loadCloudMeta().dirty, false);
  assert.equal(status(), 'synced');
});

await test('A starts again: it loads the newer save before the app draws (no restart needed)', async () => {
  await boot('A');
  assert.equal(bank(), 1_180_000);
  assert.equal(reloads, 0);
  assert.equal(storage.loadCloudMeta().rev, 2);
  assert.equal(storage.loadPref('poker-trainer-tab'), 'bots', 'device-only keys untouched');
});

await test('two devices change at once: the second send overwrites nothing and offers the newer save', async () => {
  storage.saveBotChips(1_500_000, 'table');            // A wins a pot
  await cloud.push({ now: true });
  assert.equal(row().rev, 3);
  await boot('B');                                     // B was at rev 2 and…
  // …B's start loaded rev 3 already (not dirty). Make B fall behind: A saves again.
  const bMeta = storage.loadCloudMeta();
  assert.equal(bMeta.rev, 3);
  globalThis.localStorage = devices.A.store;
  // A's module state was reset by B's boot; send A's change straight to the server.
  server.rows['user-paul-example-com'].rev = 4;
  server.rows['user-paul-example-com'].data.items['poker-trainer-botpractice-chips'] = chipsItem(1_600_000);
  globalThis.localStorage = devices.B.store;
  storage.saveBotChips(900_000, 'table');              // B loses at the same time
  await cloud.push({ now: true });
  assert.equal(status(), 'newer');
  assert.deepEqual(cloud.cloudState().choice.cloud.chips, 1_600_000);
  assert.deepEqual(cloud.cloudState().choice.local.chips, 900_000);
  assert.equal(row().rev, 4, 'cloud untouched');
  // While the question is up nothing is sent.
  storage.saveBotChips(890_000, 'table');
  await cloud.push({ now: true });
  assert.equal(row().rev, 4);
  // B keeps its own: it replaces the cloud copy.
  await cloud.resolveChoice('device');
  assert.equal(status(), 'synced');
  assert.equal(row().rev, 5);
  assert.equal(JSON.parse(row().data.items['poker-trainer-botpractice-chips']).player, 890_000);
});

await test('loading the newer save instead takes the cloud copy and restarts', async () => {
  server.rows['user-paul-example-com'].rev = 6;
  server.rows['user-paul-example-com'].data.items['poker-trainer-botpractice-chips'] = chipsItem(2_000_000);
  storage.saveBotChips(880_000, 'table');
  await cloud.push({ now: true });
  assert.equal(status(), 'newer');
  reloads = 0;
  await cloud.resolveChoice('cloud');
  assert.equal(bank(), 2_000_000);
  assert.equal(reloads, 1);
  assert.equal(storage.loadCloudMeta().rev, 6);
});

await test('a device with its own progress signs in to an account with a save: the player picks', async () => {
  await boot('C');
  storage.saveBotChips(400_000);
  storage.recordPlayerHand('bots', null);              // no summary: no-op
  await signIn();
  assert.equal(status(), 'choose');
  assert.equal(cloud.cloudState().choice.local.chips, 400_000);
  assert.equal(cloud.cloudState().choice.cloud.chips, 2_000_000);
  assert.equal(storage.loadCloudMeta(), null, 'not linked until the player picks');
  await cloud.resolveChoice('cloud');
  assert.equal(bank(), 2_000_000);
  assert.equal(status(), 'synced');
});

await test('offline: changes wait on the device and go once the cloud is back', async () => {
  server.offline = true;
  storage.saveBotChips(2_100_000, 'table');
  await cloud.push({ now: true });
  assert.equal(status(), 'offline');
  assert.equal(storage.loadCloudMeta().dirty, true);
  server.offline = false;
  await cloud.push({ now: true });
  assert.equal(status(), 'synced');
  assert.equal(JSON.parse(row().data.items['poker-trainer-botpractice-chips']).player, 2_100_000);
});

await test('each account only reaches its own save', async () => {
  await boot('D');
  storage.saveBotChips(55_000);
  await signIn('sam@example.com');
  assert.equal(status(), 'synced');
  assert.equal(JSON.parse(row('sam@example.com').data.items['poker-trainer-botpractice-chips']).player, 55_000);
  assert.equal(JSON.parse(row().data.items['poker-trainer-botpractice-chips']).player, 2_100_000, "Paul's save untouched");
  const { data } = await devices.D.client.from('cloud_saves').select('data').eq('user_id', 'user-paul-example-com').maybeSingle();
  assert.equal(data, null);
});

await test('signing out keeps the device copy and stops sending', async () => {
  await cloud.signOutCloud();
  assert.equal(status(), 'signed-out');
  assert.equal(storage.loadCloudMeta(), null);
  assert.equal(bank(), 55_000);
  const rev = row('sam@example.com').rev;
  storage.saveBotChips(10_000);
  await wait(cloud.PUSH_DELAY_MS + 100);
  assert.equal(row('sam@example.com').rev, rev);
});

await test('a save from a newer version of the app keeps the keys this version does not know', async () => {
  // A phone app a version behind the site (or a tab left open over an update)
  // must not delete what the newer version saves: it carries those keys along.
  await boot('N1');
  storage.saveBotChips(700_000);
  await signIn('newer@example.com');
  assert.equal(status(), 'synced');
  const r = row('newer@example.com');
  r.rev += 1;
  r.data.items['poker-trainer-from-a-newer-app'] = JSON.stringify({ kept: true });
  const newerRev = r.rev;
  await boot('N1');                                    // catches up with the newer save
  assert.equal(storage.loadCloudMeta().rev, newerRev);
  storage.saveBotChips(650_000, 'table');              // plays on: this version sends its save
  await cloud.push({ now: true });
  const after = row('newer@example.com');
  assert.equal(after.rev, newerRev + 1);
  assert.equal(JSON.parse(after.data.items['poker-trainer-botpractice-chips']).player, 650_000);
  assert.equal(after.data.items['poker-trainer-from-a-newer-app'], JSON.stringify({ kept: true }), 'the newer key survived');
  // A second device of this version signing in later keeps it too.
  await boot('N2');
  await signIn('newer@example.com');
  storage.saveBotChips(640_000, 'table');
  await cloud.push({ now: true });
  assert.equal(row('newer@example.com').data.items['poker-trainer-from-a-newer-app'], JSON.stringify({ kept: true }));
  // Signing out forgets them on this device.
  await cloud.signOutCloud();
  assert.equal(localStorage.getItem('poker-trainer-cloud-unknown'), null);
});

await test('a wrong code is refused and leaves the device signed out', async () => {
  await boot('E');
  await cloud.sendSignInLink('paul@example.com');
  await assert.rejects(() => cloud.verifySignInCode('paul@example.com', '000000'), (e) => /invalid/.test(e.message));
  assert.equal(status(), 'signed-out');
});

await test('a sign-in that came back with an error turns into plain words', async () => {
  const t = (q) => cloud.redirectErrorText(new URLSearchParams(q));
  assert.equal(t(''), '');
  assert.equal(t('access_token=abc'), '');
  assert.match(t('error=server_error&error_code=unexpected_failure&error_description=Unable+to+exchange+external+code%3A+4%2F0A'), /Google sign-in didn.t finish/);
  assert.match(t('error=access_denied'), /cancelled/);
  assert.match(t('error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired'), /expired/);
  assert.match(t('error=weird&error_description=Something'), /didn.t finish/);
});

console.log(`\ncloud-save: ${passed} tests passed`);
process.exit(0);
