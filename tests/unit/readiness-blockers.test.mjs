/**
 * readiness-blockers.test.mjs — the app-readiness blockers fixed on Jan 2 2027
 * (APP_READINESS.md blockers 2, 3 and 5):
 *   - the version check: every Friends request and cloud save says which app and
 *     protocol it is; the server answers { t: 'upgrade' } below MIN_PROTOCOL; a
 *     request with no version is protocol 1; a cloud save a newer app marked as
 *     too new for this one stops syncing;
 *   - chat safety: the word filter (server, typed chat only), the per-table keys
 *     that let a screen hide one player, and the report op with its limit;
 *   - the legal draft: contact line, delete steps, adults only.
 *
 * Run: node tests/unit/readiness-blockers.test.mjs
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const read = (p) => readFileSync(path.join(root, p), 'utf8');

// A browser-ish world for the storage and cloud save parts.
class MemStorage {
  constructor() { this.m = new Map(); }
  get length() { return this.m.size; }
  key(i) { return [...this.m.keys()][i] ?? null; }
  getItem(k) { return this.m.has(k) ? this.m.get(k) : null; }
  setItem(k, v) { this.m.set(k, String(v)); }
  removeItem(k) { this.m.delete(k); }
  clear() { this.m.clear(); }
}
const win = new EventTarget();
win.location = { origin: 'https://poker.example', pathname: '/', hash: '', search: '', reload() {} };
globalThis.window = win;
globalThis.document = Object.assign(new EventTarget(), { visibilityState: 'visible' });
globalThis.localStorage = new MemStorage();
globalThis.sessionStorage = new MemStorage();

const { handleRequest, watcherKey, REPORTS_PER_PLAYER, REPORT_LIMIT_MSG, REPORT_CHAT_LINES } = await import('../../src/engine/friendServer.js');
const protocol = await import('../../src/engine/protocol.js');
const { PROTOCOL_VERSION, MIN_PROTOCOL, UPDATE_MSG, protocolOf, versionFields, stampSave, saveNeedsUpdate } = protocol;
const chatRules = await import('../../src/engine/tableChat.js');
const { filterChatWords, cleanChatText, chatEntry, cleanChatLine, visibleChat, quickMessage } = chatRules;
const storage = await import('../../src/platform/storage.js');
const legal = await import('../../src/components/legal/legalText.js');
const help = await import('../../src/components/help/helpContent.js');

let passed = 0;
async function test(name, fn) {
  try { await fn(); passed++; console.log(`  ✓ ${name}`); }
  catch (e) { console.error(`  ✗ ${name}\n${e.stack}`); process.exit(1); }
}
function seeded(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const CODE = 'RPTAB';
// A table server in memory. ver: fields added to every request (like the app's
// platform/appVersion.js withVersion); min: the server's MIN_PROTOCOL.
function server({ ver = versionFields('test'), min } = {}) {
  let stored = null; const rng = seeded(7); let now = 5_000_000;
  const call = (req, extra = {}) => {
    const rec = stored ? JSON.parse(stored) : null;
    const res = handleRequest(rec, { code: CODE, ...ver, ...req, ...extra }, { now, rng, timing: { botDelay: () => 1000 }, ...(min != null ? { minProtocol: min } : {}) });
    if (res.changed) stored = JSON.stringify(res.record);
    now += 50;
    return res;
  };
  return { call, record: () => (stored ? JSON.parse(stored) : null), skip: (ms) => { now += ms; } };
}
const me = (id, name = id) => ({ playerId: id, name, avatar: 'owl' });
function table(opts) {
  const s = server(opts);
  s.call({ op: 'open', ...me('host-1', 'Paul'), settings: { startingStack: 10_000 } });
  s.call({ op: 'hello', ...me('sam-2', 'Sam') });
  s.call({ op: 'do', ...me('sam-2', 'Sam'), m: { t: 'sit', seat: 1 } });
  s.call({ op: 'hello', ...me('val-3', 'Val') });
  s.call({ op: 'do', ...me('val-3', 'Val'), m: { t: 'sit', seat: 2 } });
  return s;
}

console.log('Version check (blocker 2)');
await test('the app speaks protocol 2; the server serves 1 and up today', () => {
  assert.equal(PROTOCOL_VERSION, 2);
  assert.equal(MIN_PROTOCOL, 1);
  assert.deepEqual(versionFields('abc1234'), { protocol: 2, app: 'abc1234' });
  assert.equal(versionFields('').app, 'dev');
  assert.equal(versionFields('bad version <x>').app, 'badversionx');
});
await test('a request with no version (or a nonsense one) counts as protocol 1', () => {
  assert.equal(protocolOf({}), 1);
  assert.equal(protocolOf({ protocol: '7' }), 1);
  assert.equal(protocolOf({ protocol: -3 }), 1);
  assert.equal(protocolOf({ protocol: 2.5 }), 1);
  assert.equal(protocolOf({ protocol: 3 }), 3);
  assert.equal(protocolOf(null), 1);
});
await test('today an old copy with no version still plays, and so does this one', () => {
  const s = table({ ver: {} });
  const r = s.call({ op: 'hello', ...me('sam-2', 'Sam') });
  assert.equal(r.reply.t, 'state');
  const s2 = table();
  assert.equal(s2.call({ op: 'hello', ...me('sam-2', 'Sam') }).reply.t, 'state');
});
await test('with MIN_PROTOCOL raised to 2, a request with no version is refused with upgrade and nothing is done', () => {
  const s = table();                                     // made by this copy
  const before = JSON.stringify(s.record());
  const old = server({ ver: {}, min: 2 });
  // Same stored table, served by a server that now wants protocol 2.
  const rec = JSON.parse(before);
  for (const req of [
    { op: 'hello', ...me('sam-2', 'Sam') },
    { op: 'do', ...me('sam-2', 'Sam'), m: { t: 'chat', text: 'hi' } },
    { op: 'tick', ...me('sam-2', 'Sam') },
    { op: 'report', ...me('sam-2', 'Sam'), m: { seat: 2 } },
    { op: 'close', ...me('host-1', 'Paul') },
    { op: 'peek', ...me('new-9', 'New') },
  ]) {
    const res = handleRequest(JSON.parse(before), { code: CODE, ...req }, { now: 6_000_000, rng: seeded(1), minProtocol: 2 });
    assert.deepEqual(res.reply, { t: 'upgrade', msg: UPDATE_MSG }, req.op);
    assert.equal(res.changed, false, `${req.op}: nothing saved`);
    assert.equal(res.pushes.length, 0, `${req.op}: nobody told`);
    assert.equal(JSON.stringify(res.record), JSON.stringify(rec), `${req.op}: the table is untouched`);
  }
  // Opening a table from an old copy: refused, no table made.
  const o = old.call({ op: 'open', ...me('old-1', 'Old') });
  assert.equal(o.reply.t, 'upgrade');
  assert.equal(old.record(), null);
  assert.equal(UPDATE_MSG, 'Please update Poker Trainer to keep playing.');
});
await test('an old version is refused once MIN_PROTOCOL is raised; the current version still works', () => {
  const rec = table().record();
  const at = (protocolNum, min) => handleRequest(JSON.parse(JSON.stringify(rec)), { code: CODE, op: 'hello', ...me('sam-2', 'Sam'), protocol: protocolNum, app: 'x' }, { now: 6_000_000, rng: seeded(2), minProtocol: min }).reply.t;
  assert.equal(at(1, 2), 'upgrade');
  assert.equal(at(2, 2), 'state', 'this copy (protocol 2) is still served');
  assert.equal(at(2, 3), 'upgrade');
  assert.equal(at(3, 3), 'state');
  assert.equal(at(PROTOCOL_VERSION, MIN_PROTOCOL), 'state');
});
await test('every Friends request from the browser carries the version (both transports), and the Friends screen says update', () => {
  const net = read('src/platform/friendServerNet.js');
  assert.match(net, /body: JSON\.stringify\(withVersion\(req\)\)/);
  assert.match(net, /localHandle\(withVersion\(req\)\)/);
  assert.match(read('src/platform/appVersion.js'), /__APP_VERSION__/);
  const ts = read('src/components/friends/tableSession.js');
  assert.ok((ts.match(/'upgrade'/g) || []).length >= 3, 'open, join and a pushed/replied upgrade');
  assert.match(read('src/components/friends/FriendsTable.jsx'), /r\?\.t === 'upgrade'/);
});

console.log('Cloud save version');
await test('a save carries the app, protocol and the oldest protocol that may sync it', () => {
  const d = stampSave({ v: 1, items: { playerName: 'Paul' } }, 'abc');
  assert.deepEqual(d, { v: 1, items: { playerName: 'Paul' }, app: 'abc', protocol: PROTOCOL_VERSION, minProtocol: 1 });
  assert.equal(saveNeedsUpdate(d), false);
  assert.equal(saveNeedsUpdate({ items: {} }), false, 'a save from before the check');
  assert.equal(saveNeedsUpdate({ items: {}, minProtocol: PROTOCOL_VERSION }), false);
  assert.equal(saveNeedsUpdate({ items: {}, minProtocol: PROTOCOL_VERSION + 1 }), true);
});
await test('cloud sync: saves are stamped; a save marked too new stops syncing and says update, without touching this device', async () => {
  const cloud = await import('../../src/platform/cloudSync.js');
  const { fakeCloudClient, fakeServer, FAKE_CODE } = await import('../../src/platform/cloudFake.js');
  const wait = (ms) => new Promise(r => setTimeout(r, ms));
  const srv = fakeServer();
  cloud.setReloadForTests(() => {});
  const client = fakeCloudClient({ server: srv });     // one device: its sign-in lasts across restarts
  const boot = async (store) => {
    globalThis.localStorage = store;
    cloud.resetCloudForTests();
    cloud.useCloudClientForTests(client);
    await cloud.startCloud({ timeoutMs: 500 });
    await wait(20);
  };
  const A = new MemStorage();
  await boot(A);
  storage.saveBotChips(1_234_000);
  await cloud.sendSignInLink('ver@example.com');
  await cloud.verifySignInCode('ver@example.com', FAKE_CODE);
  await wait(30);
  assert.equal(cloud.cloudState().status, 'synced');
  const row = srv.rows['user-ver-example-com'];
  assert.equal(row.data.protocol, PROTOCOL_VERSION);
  assert.equal(row.data.minProtocol, 1);
  assert.equal(typeof row.data.app, 'string');
  // A newer copy saves and says protocol 2 may no longer sync it.
  row.rev += 1;
  row.data = { ...row.data, minProtocol: PROTOCOL_VERSION + 1, items: { ...row.data.items, 'poker-trainer-botpractice-chips': JSON.stringify({ player: 9_000_000 }) } };
  const frozen = JSON.stringify(row);
  await boot(A);
  assert.equal(cloud.cloudState().status, 'upgrade');
  assert.equal(cloud.cloudState().error, UPDATE_MSG);
  assert.equal(storage.loadBotChips().player, 1_234_000, 'the newer save was not loaded');
  storage.saveBotChips(1_000_500, 'table');             // plays on: nothing is sent
  await cloud.push({ now: true });
  await wait(cloud.PUSH_DELAY_MS + 100);
  assert.equal(JSON.stringify(srv.rows['user-ver-example-com']), frozen, 'the newer save was not written over');
  await cloud.retryCloud();
  assert.equal(cloud.cloudState().status, 'upgrade', 'Try again does not start syncing');
  await cloud.signOutCloud();
  assert.equal(cloud.cloudState().status, 'signed-out');
  globalThis.localStorage = new MemStorage();
  cloud.resetCloudForTests();
});
await test('the cloud save panel shows the update line', () => {
  assert.match(read('src/components/profile/CloudSave.jsx'), /upgrade: cloud\.error \|\| 'Please update Poker Trainer to keep playing\.'/);
});

console.log('Word filter (blocker 3a)');
await test('blocked words are starred as whole words, through letter swaps, dots and stretched letters', () => {
  const cases = [
    ['nice hand', 'nice hand'],
    ['you fuck', 'you ****'],
    ['FUUUCK off', '****** off'],
    ['f.u.c.k this', '******* this'],
    ['f-u-c-k', '*******'],
    ['b1tch', '*****'],
    ['sh0w me your b00bs', 'sh0w me your *****'],
    ['n1gger!!', '******!!'],
    ['fucking hell', '******* hell'],
    ['sluts', '*****'],
    ['motherfucker', '************'],
    ['f4ggot', '******'],
  ];
  for (const [inp, out] of cases) assert.equal(filterChatWords(inp), out, inp);
});
await test('ordinary and poker words pass: no parts of words, no look-alikes', () => {
  for (const ok of ['class act', 'Scunthorpe', 'grape', 'therapist', 'cocktail', 'Dickens', 'analysis', 'essex', 'cumulative',
    'pros and cons', 'raccoon', 'Niger', 'A5s', 'AKo 3-bet', '4 bet', '$1,000,000', '100 chips', 'Bob', 'shoe', 'assess', 'GG wp', 'nut flush']) {
    assert.equal(filterChatWords(ok), ok, ok);
  }
});
await test('the filter runs on the server for typed chat only: not quick messages, names, notes or lines arriving at a screen', () => {
  assert.equal(cleanChatText('you fuck'), 'you fuck', 'plain cleaning leaves words alone');
  assert.equal(cleanChatText('you fuck', { filter: true }), 'you ****');
  const e = chatEntry({ text: 'shut up bitch' }, { seat: 1, name: 'Sam' });
  assert.equal(e.text, 'shut up *****');
  assert.equal(chatEntry({ quick: 'gg' }, { seat: 1, name: 'Sam' }).text, quickMessage('gg').text);
  assert.equal(chatEntry({ text: 'hi' }, { seat: 1, name: 'Sexy' }).name, 'Sexy', 'names are not filtered');
  assert.equal(cleanChatLine({ id: 's-1', seat: 1, name: 'A', text: 'fuck', at: 1 }).text, 'fuck', 'screens do not filter (the server does)');
  const s = table();
  const r = s.call({ op: 'do', ...me('sam-2', 'Sam'), m: { t: 'chat', text: 'what a fucking river' } });
  assert.equal(r.reply.chat[0].text, 'what a ******* river');
  assert.equal(s.record().chat.at(-1).text, 'what a ******* river', 'the kept log holds the starred text');
  assert.ok(r.pushes.filter(p => p.msg.t === 'chat').every(p => p.msg.line.text === 'what a ******* river'));
});

console.log('Hide this player (blocker 3b)');
await test('chat lines and meta name each person by a per-table hash, never the id', () => {
  const s = table();
  const r = s.call({ op: 'do', ...me('sam-2', 'Sam'), m: { t: 'chat', text: 'hello' } });
  const line = r.reply.chat[0];
  assert.equal(line.key, watcherKey(CODE, 'sam-2'));
  assert.ok(!line.key.includes('sam'));
  const meta = s.call({ op: 'tick', ...me('val-3', 'Val') }).reply.meta;
  assert.deepEqual(meta.seatKeys.slice(0, 3), [watcherKey(CODE, 'host-1'), watcherKey(CODE, 'sam-2'), watcherKey(CODE, 'val-3')]);
  assert.ok(meta.seatKeys.slice(3).every(k => k === null));
  assert.ok(!JSON.stringify(s.call({ op: 'tick', ...me('val-3', 'Val') }).reply).includes('sam-2'), 'no player id in a reply');
  // A screen keeps the key when the line arrives.
  assert.equal(cleanChatLine({ ...line }).key, line.key);
  assert.equal(cleanChatLine({ ...line, key: 'sam-2' }).key, undefined, 'only hash-shaped keys');
});
await test('hidden players\' lines leave the screen; notes and everyone else stay', () => {
  const lines = [
    { id: 's-1', seat: 1, name: 'Sam', text: 'a', key: 'wsam' },
    { id: 's-2', seat: 2, name: 'Val', text: 'b', key: 'wval' },
    { id: 's-3', note: true, text: 'The host muted Sam.' },
    { id: 's-4', seat: 3, name: 'Sam', text: 'moved seats', key: 'wsam' },
  ];
  assert.deepEqual(visibleChat(lines, new Set(['wsam'])).map(l => l.id), ['s-2', 's-3']);
  assert.equal(visibleChat(lines, new Set()).length, 4);
  assert.equal(visibleChat(lines, null).length, 4);
});
await test('who you hid is kept on this device, per table', async () => {
  globalThis.localStorage = new MemStorage();
  assert.deepEqual(storage.loadHiddenChat('ABCDE'), []);
  storage.saveHiddenChat('ABCDE', ['wsam1', 'wsam1', 'not a key', 'wval2']);
  assert.deepEqual(storage.loadHiddenChat('ABCDE'), ['wsam1', 'wval2']);
  assert.deepEqual(storage.loadHiddenChat('ZZZZZ'), [], 'another table shows everyone');
  storage.saveHiddenChat('ABCDE', []);
  assert.equal(localStorage.getItem('poker-trainer-chat-hidden'), null);
  for (let i = 0; i < 25; i++) storage.saveHiddenChat(`T${String(i).padStart(4, 'A')}`.slice(0, 5).replace(/\d/g, d => 'ABCDEFGHJK'[d]), [`wk${i}`]);
  assert.ok(Object.keys(JSON.parse(localStorage.getItem('poker-trainer-chat-hidden'))).length <= 20, 'only the newest tables are kept');
  assert.ok(!(await import('../../src/engine/cloudSave.js')).SYNCED_KEYS.includes('poker-trainer-chat-hidden'), 'never synced');
});

console.log('Report this player (blocker 3c)');
await test('a report stores the table code, the seat\'s name, the last 20 chat lines, the reporter\'s hash and the time; nobody is told', () => {
  const s = table();
  for (let i = 0; i < 25; i++) { s.call({ op: 'do', ...me(i % 2 ? 'sam-2' : 'val-3'), m: { t: 'chat', quick: 'nh' } }); s.skip(2_500); }
  s.call({ op: 'do', ...me('sam-2', 'Sam'), m: { t: 'chat', text: 'you are a cunt' } });
  const r = s.call({ op: 'report', ...me('val-3', 'Val'), m: { seat: 1 } });
  assert.equal(r.reply.t, 'state');
  assert.equal(r.reply.reported.name, 'Sam');
  assert.match(r.reply.reported.msg, /report was sent/);
  assert.equal(r.reports.length, 1);
  const row = r.reports[0];
  assert.deepEqual(Object.keys(row).sort(), ['chat', 'created_at', 'reported_key', 'reported_name', 'reporter_key', 'table_code']);
  assert.equal(row.table_code, CODE);
  assert.equal(row.reported_name, 'Sam');
  assert.equal(row.reported_key, watcherKey(CODE, 'sam-2'));
  assert.equal(row.reporter_key, watcherKey(CODE, 'val-3'));
  assert.ok(!Number.isNaN(Date.parse(row.created_at)));
  assert.equal(row.chat.length, REPORT_CHAT_LINES);
  assert.equal(row.chat.at(-1).text, 'you are a ****');
  assert.ok(!JSON.stringify(row).includes('sam-2') && !JSON.stringify(row).includes('val-3'), 'no player id in a report');
  assert.equal(r.pushes.length, 0, 'nobody at the table hears about it');
});
await test('at most 3 reports per person per table; then a plain refusal', () => {
  const s = table();
  for (let i = 0; i < REPORTS_PER_PLAYER; i++) {
    const r = s.call({ op: 'report', ...me('val-3', 'Val'), m: { seat: i % 2 ? 0 : 1 } });
    assert.equal(r.reply.t, 'state', `report ${i + 1}`);
    assert.equal(r.reply.reported.left, REPORTS_PER_PLAYER - i - 1);
  }
  const over = s.call({ op: 'report', ...me('val-3', 'Val'), m: { seat: 1 } });
  assert.equal(over.reply.t, 'error');
  assert.equal(over.reply.msg, REPORT_LIMIT_MSG);
  assert.equal(over.reports, undefined, 'nothing stored');
  // Someone else still can; the count is per person and per table.
  assert.equal(s.call({ op: 'report', ...me('sam-2', 'Sam'), m: { seat: 2 } }).reports.length, 1);
  assert.equal(REPORTS_PER_PLAYER, 3);
});
await test('no report on yourself, a bot or an empty seat; a stranger can\'t report; a watcher can', () => {
  const s = table();
  s.call({ op: 'do', ...me('host-1', 'Paul'), m: { t: 'addBot', seat: 4 } });
  const err = (who, seat) => s.call({ op: 'report', ...me(who), m: { seat } });
  assert.equal(err('val-3', 2).reply.t, 'error');
  assert.equal(err('val-3', 4).reply.t, 'error');
  assert.equal(err('val-3', 7).reply.t, 'error');
  assert.equal(err('val-3', 'x').reply.t, 'error');
  assert.equal(err('ghost-9', 1).reply.t, 'error', 'never said hello');
  s.call({ op: 'hello', ...me('wes-5', 'Wes') });
  assert.equal(err('wes-5', 1).reports.length, 1);
});
await test('the Edge Function stores reports before it says they were sent; the migration locks the table to the function', () => {
  const fn = read('supabase/functions/friends-table/index.ts');
  assert.match(fn, /rest\/v1\/friend_reports/);
  assert.match(fn, /res\.reports\?\.length && !\(await storeReports\(res\.reports\)\)/);
  const sql = read('supabase/migrations/20270102120000_friend_reports.sql');
  assert.match(sql, /enable row level security/);
  assert.ok(!/create policy/i.test(sql), 'no policies: only the service role');
  assert.ok(!/\bgrant\b/i.test(sql), 'no grants to the app');
  assert.match(sql, /revoke all on public\.friend_reports from anon, authenticated/);
  for (const col of ['table_code', 'reported_name', 'reported_key', 'reporter_key', 'chat', 'created_at']) assert.match(sql, new RegExp(`\\b${col}\\b`));
});

console.log('Contact line and legal draft (blockers 3d and 5)');
await test('Help and both legal pages carry the contact line; the legal text is still a draft', () => {
  assert.equal(legal.LEGAL_DRAFT, true);
  assert.equal(legal.CONTACT_LINE, 'Contact: [Paul to fill in]');
  assert.equal(help.CONTACT_LINE, legal.CONTACT_LINE);
  assert.ok(help.HELP_SECTIONS.some(s => s.id === 'contact'));
  assert.ok(help.SAFETY_FACTS.some(f => /Report this player/.test(f)) && help.SAFETY_FACTS.some(f => /Hide this player/.test(f)));
  for (const page of [legal.PRIVACY, legal.TERMS]) {
    const contact = page.find(s => s.h === 'Contact');
    assert.ok(contact?.draft && contact.p.includes(legal.CONTACT_LINE));
    const del = page.find(s => s.h === 'How to delete your account');
    assert.ok(del?.draft && del.steps.some(t => /Your data/.test(t)) && del.steps.some(t => /Delete account/.test(t)));
  }
});
await test('the age line says adults (18+), and nothing still says 13', () => {
  const p = JSON.stringify(legal.PRIVACY);
  assert.ok(/adults \(18 and over\)/.test(p));
  assert.ok(!/under 13/.test(p));
  assert.ok(legal.TERMS.some(s => s.h === 'Adults only' && s.draft));
  assert.ok(legal.PRIVACY.some(s => s.h === 'Reports on players' && s.draft), 'the policy says what a report keeps');
});

console.log(`\n${passed} passed`);
