/**
 * native-app.test.mjs — the iPhone and Android app's own code (APP_BUILD.md):
 * native storage mirrors localStorage into Preferences and brings it back,
 * links that open the app (sign-in coming back, invite links), invite links
 * use the public site, the screen stays awake only while asked, push tokens
 * never carry the raw player id, the delete-account request, the new page,
 * the "Reconnecting…" flag after a slow answer, and none of it runs on the
 * website (isNativeApp is false in Node).
 *
 * Run: node tests/unit/native-app.test.mjs
 */
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { startNativeStorage, readAllPrefs } from '../../src/platform/nativeStorage.js';
import { parseAppUrl, publicInviteLink } from '../../src/platform/appLinks.js';
import { isNativeApp, AUTH_REDIRECT, PUBLIC_SITE } from '../../src/platform/native.js';
import { keepAwake } from '../../src/ui/wakeLock.js';
import { tokenRow, playerHash, pushAvailable } from '../../src/platform/push.js';
import { looksLikeEmail, deleteRequestText } from '../../src/components/legal/deleteRequest.js';
import { pageOf } from '../../src/ui/route.js';
import { TableSession, SLOW_MS } from '../../src/components/friends/tableSession.js';

let passed = 0, failed = 0;
const t = async (name, fn) => {
  try { await fn(); passed++; console.log(`  ok   ${name}`); }
  catch (e) { failed++; console.log(`  FAIL ${name}\n       ${e.stack?.split('\n').slice(0, 3).join('\n       ')}`); }
};

// A localStorage stand-in whose methods live on a prototype, like the real one.
function fakeStorage(init = {}) {
  class FakeStorage {
    constructor() { this.m = new Map(Object.entries(init)); }
    get length() { return this.m.size; }
    key(i) { return [...this.m.keys()][i] ?? null; }
    getItem(k) { return this.m.has(k) ? this.m.get(k) : null; }
    setItem(k, v) { if (String(v).length > 1000) throw new Error('QuotaExceededError'); this.m.set(String(k), String(v)); }
    removeItem(k) { this.m.delete(String(k)); }
    clear() { this.m.clear(); }
  }
  const storage = new FakeStorage();
  return { storage, proto: FakeStorage.prototype, other: new FakeStorage() };
}
// Capacitor Preferences stand-in (async, like the plugin).
function fakePrefs(init = {}) {
  const m = new Map(Object.entries(init));
  return {
    m,
    keys: async () => ({ keys: [...m.keys()] }),
    get: async ({ key }) => ({ value: m.has(key) ? m.get(key) : null }),
    set: async ({ key, value }) => { m.set(key, value); },
    remove: async ({ key }) => { m.delete(key); },
    clear: async () => { m.clear(); },
  };
}

console.log('\nnative app');

await t('not the app in Node (the website): nothing native runs', () => {
  assert.equal(isNativeApp(), false);
  assert.equal(pushAvailable(), false);
});

await t('native storage: Preferences wins, localStorage-only keys are copied across', async () => {
  const { storage, proto } = fakeStorage({ 'poker-trainer-bank': '500', 'only-here': 'x' });
  const prefs = fakePrefs({ 'poker-trainer-bank': '900', 'only-in-prefs': 'y' });
  const s = await startNativeStorage({ prefs, storage, proto });
  try {
    assert.equal(storage.getItem('poker-trainer-bank'), '900');
    assert.equal(storage.getItem('only-in-prefs'), 'y');
    await s.flush();
    assert.equal(prefs.m.get('only-here'), 'x');
    assert.deepEqual(s.copied, ['only-here']);
  } finally { s.stop(); }
});

await t('native storage: iOS wiped localStorage, everything comes back', async () => {
  const { storage, proto } = fakeStorage({});
  const prefs = fakePrefs({ a: '1', 'poker-trainer-friends-id': 'p-abc' });
  const s = await startNativeStorage({ prefs, storage, proto });
  try {
    assert.equal(storage.getItem('a'), '1');
    assert.equal(storage.getItem('poker-trainer-friends-id'), 'p-abc');
    assert.deepEqual(s.restored.sort(), ['a', 'poker-trainer-friends-id']);
  } finally { s.stop(); }
});

await t('native storage: writes go to both, in order; other storages are left alone', async () => {
  const { storage, proto, other } = fakeStorage({});
  const prefs = fakePrefs({});
  const s = await startNativeStorage({ prefs, storage, proto });
  try {
    storage.setItem('k', 1);
    storage.setItem('k', 2);
    storage.setItem('gone', 'x');
    storage.removeItem('gone');
    other.setItem('session-only', 'z');
    assert.equal(storage.getItem('k'), '2'); // synchronous, as before
    await s.flush();
    assert.equal(prefs.m.get('k'), '2');
    assert.equal(prefs.m.has('gone'), false);
    assert.equal(prefs.m.has('session-only'), false);
    storage.clear();
    await s.flush();
    assert.equal(prefs.m.size, 0);
  } finally { s.stop(); }
});

await t('native storage: a full quota still throws to the caller and nothing is mirrored', async () => {
  const { storage, proto } = fakeStorage({});
  const prefs = fakePrefs({});
  const s = await startNativeStorage({ prefs, storage, proto });
  try {
    assert.throws(() => storage.setItem('big', 'x'.repeat(2000)), /Quota/);
    await s.flush();
    assert.equal(prefs.m.has('big'), false);
  } finally { s.stop(); }
});

await t('native storage: Preferences failing never blocks the app', async () => {
  const { storage, proto } = fakeStorage({ a: '1' });
  const broken = { keys: async () => { throw new Error('no'); }, get: async () => ({}), set: async () => { throw new Error('no'); }, remove: async () => {}, clear: async () => {} };
  const s = await startNativeStorage({ prefs: broken, storage, proto });
  try {
    storage.setItem('b', '2');
    await s.flush();
    assert.equal(storage.getItem('b'), '2');
  } finally { s.stop(); }
  assert.deepEqual(await readAllPrefs(fakePrefs({ x: '1' })), { x: '1' });
});

await t('links into the app: sign-in coming back, invites, anything else ignored', () => {
  assert.equal(AUTH_REDIRECT, 'com.paulyang.pokertrainer://auth');
  assert.deepEqual(parseAppUrl('com.paulyang.pokertrainer://auth?code=abc'), { kind: 'auth', url: 'com.paulyang.pokertrainer://auth?code=abc' });
  assert.equal(parseAppUrl('com.paulyang.pokertrainer://auth#error=access_denied').kind, 'auth');
  assert.equal(parseAppUrl('com.paulyang.pokertrainer://other'), null);
  assert.deepEqual(parseAppUrl(`${PUBLIC_SITE}/?table=abcde`), { kind: 'table', code: 'ABCDE' });
  assert.deepEqual(parseAppUrl(`${PUBLIC_SITE}/?table=AB`), { kind: 'site' });
  assert.equal(parseAppUrl('https://evil.example/?table=ABCDE'), null);
  assert.equal(parseAppUrl('http://poker-trainer-opal.vercel.app/?table=ABCDE'), null);
  assert.equal(parseAppUrl('not a url'), null);
  assert.equal(parseAppUrl(undefined), null);
});

await t('invite links in the app point at the public site', () => {
  assert.equal(publicInviteLink('ABCDE'), 'https://poker-trainer-opal.vercel.app/?table=ABCDE');
  assert.equal(publicInviteLink('ABCDE', { local: true }), 'https://poker-trainer-opal.vercel.app/?table=ABCDE&net=local');
  assert.deepEqual(parseAppUrl(publicInviteLink('HJKMN')), { kind: 'table', code: 'HJKMN' });
});

await t('screen stays awake while asked, asks again after the background, lets go at the end', async () => {
  const listeners = {};
  const doc = { visibilityState: 'visible', addEventListener: (e, f) => { listeners[e] = f; }, removeEventListener: (e) => { delete listeners[e]; } };
  let held = 0, asked = 0;
  const nav = { wakeLock: { request: async () => { asked++; held++; return { release: async () => { held--; }, addEventListener: () => {} }; } } };
  assert.equal(typeof keepAwake(false, { nav, doc }), 'function');
  assert.equal(asked, 0);
  const stop = keepAwake(true, { nav, doc });
  await new Promise(r => setTimeout(r, 0));
  assert.equal(asked, 1);
  assert.ok(listeners.visibilitychange);
  stop();
  await new Promise(r => setTimeout(r, 0));
  assert.equal(held, 0);
  assert.equal(listeners.visibilitychange, undefined);
  // No wake lock in this web view: nothing happens, nothing throws.
  keepAwake(true, { nav: {}, doc })();
});

await t('push token rows carry a SHA-256 of the player id, never the id', async () => {
  const row = await tokenRow('t'.repeat(64), 'ios', 'p-secret-id', 'abc1234');
  assert.equal(row.platform, 'ios');
  assert.match(row.player_hash, /^[0-9a-f]{64}$/);
  assert.ok(!JSON.stringify(row).includes('p-secret-id'));
  assert.equal(row.player_hash, await playerHash('p-secret-id'));
  assert.equal(await tokenRow('', 'ios', 'p'), null);
  assert.equal(await tokenRow('x'.repeat(30), 'web', 'p'), null);
  assert.equal(await tokenRow('x'.repeat(30), 'android', ''), null);
  const sql = readFileSync('supabase/migrations/20270102180000_push_tokens.sql', 'utf8');
  assert.match(sql, /enable row level security/);
  assert.match(sql, /grant insert on public\.push_tokens to anon, authenticated/);
  assert.ok(!/grant select/i.test(sql));
});

await t('delete-account page: the route, the request text', () => {
  assert.equal(pageOf('/delete-account'), 'delete-account');
  assert.equal(pageOf('/delete-account/'), 'delete-account');
  assert.equal(pageOf('/privacy'), 'privacy');
  assert.equal(pageOf('/nope'), 'notfound');
  assert.ok(looksLikeEmail(' a@b.co '));
  assert.ok(!looksLikeEmail('a@b'));
  assert.equal(deleteRequestText(' a@b.co ', ''), 'Delete my account. Account email: a@b.co');
  assert.equal(deleteRequestText('a@b.co', ' bye '), 'Delete my account. Account email: a@b.co\nNote: bye');
});

await t('a table that takes too long to answer says "Reconnecting…", then stops', async () => {
  assert.equal(SLOW_MS, 3000);
  let release;
  const net = { name: 'test', call: () => new Promise(r => { release = r; }) };
  const metas = [];
  const s = new TableSession({ net, me: { playerId: 'p1' }, onView: (v, m) => metas.push(m) });
  s.code = 'ABCDE';
  s.view = { seats: [], mySeat: -1 };
  s.slowMs = 30;
  const done = s.request({ op: 'hello' }, true);
  await new Promise(r => setTimeout(r, 60));
  assert.equal(metas.at(-1)?.slow, true);
  release({ t: 'noop' });
  await done;
  assert.equal(metas.at(-1)?.slow, false);
  s.finish();
});

await t('app files: URL scheme, App Links, site association, no server.url', () => {
  const cap = JSON.parse(readFileSync('capacitor.config.json', 'utf8'));
  assert.equal(cap.appId, 'com.paulyang.pokertrainer');
  assert.equal(cap.webDir, 'dist');
  assert.equal(cap.server?.url, undefined, 'the app is bundled, it never loads the live site');
  assert.match(readFileSync('ios/App/App/Info.plist', 'utf8'), /<string>com\.paulyang\.pokertrainer<\/string>\s*<\/array>/);
  const manifest = readFileSync('android/app/src/main/AndroidManifest.xml', 'utf8');
  assert.match(manifest, /android:scheme="com\.paulyang\.pokertrainer" android:host="auth"/);
  assert.match(manifest, /android:autoVerify="true"/);
  assert.ok(existsSync('public/.well-known/assetlinks.json'));
  const aasa = JSON.parse(readFileSync('public/.well-known/apple-app-site-association', 'utf8'));
  assert.ok(aasa.applinks.details[0].appIDs[0].endsWith('.com.paulyang.pokertrainer'));
  const vercel = JSON.parse(readFileSync('vercel.json', 'utf8'));
  assert.ok(vercel.headers.some(h => h.source === '/.well-known/apple-app-site-association'));
});

await t('the website stays the same: the app-only CSS and code ask first', () => {
  const css = readFileSync('src/index.css', 'utf8');
  for (const m of css.matchAll(/([^{}]*\.bet-slider[^{}]*)\{/g)) assert.match(m[1], /html\[data-native-app\]/, m[1]);
  const start = readFileSync('src/platform/nativeStart.js', 'utf8');
  assert.match(start, /if \(!isNativeApp\(\)\) return;/);
  const wake = readFileSync('src/components/shared/useKeepAwake.js', 'utf8');
  assert.match(wake, /isNativeApp\(\) \? keepAwake/);
});

console.log(`\n${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
