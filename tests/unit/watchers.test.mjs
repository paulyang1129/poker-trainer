/**
 * watchers.test.mjs — watcher moderation at Friends tables (second gap review #2),
 * through handleRequest: the host sees watchers by name and an opaque key, mutes
 * one, removes one for good, and turns watcher chat off; no reply or push ever
 * carries another person's player id.
 *
 * Run: node tests/unit/watchers.test.mjs
 */
import assert from 'node:assert/strict';
import { handleRequest, watcherKey } from '../../src/engine/friendServer.js';
import { MUTED_MSG, WATCHER_CHAT_OFF_MSG } from '../../src/engine/tableChat.js';
import { REMOVED_MSG } from '../../src/engine/friendTable.js';

let passed = 0;
async function test(name, fn) {
  try { await fn(); passed++; console.log(`  ✓ ${name}`); }
  catch (e) { console.error(`  ✗ ${name}\n${e.stack}`); process.exit(1); }
}
function seeded(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
function server() {
  let stored = null; const rng = seeded(3); let now = 2_000_000;
  const seen = [];
  const call = (req) => {
    const rec = stored ? JSON.parse(stored) : null;
    const res = handleRequest(rec, { code: 'WATCH', ...req }, { now, rng, timing: { botDelay: () => 1000 } });
    if (res.changed) stored = JSON.stringify(res.record);
    seen.push(res);
    now += 50;
    return res;
  };
  return { call, record: () => JSON.parse(stored), seen };
}
const me = (id, name = id) => ({ playerId: id, name, avatar: 'owl' });
function table() {
  const s = server();
  s.call({ op: 'open', ...me('host-1', 'Paul'), settings: { startingStack: 10_000 } });
  s.call({ op: 'hello', ...me('sam-2', 'Sam') });
  s.call({ op: 'do', ...me('sam-2', 'Sam'), m: { t: 'sit', seat: 1 } });
  s.call({ op: 'hello', ...me('wes-3', 'Wes') });
  return s;
}
const hostMeta = (s) => s.call({ op: 'tick', ...me('host-1', 'Paul') }).reply.meta;
const wesKey = () => watcherKey('WATCH', 'wes-3');
const chat = (s, id, text) => s.call({ op: 'do', ...me(id), m: { t: 'chat', text } });

console.log('Watcher list');
await test('the host sees each watcher by name with a key; nobody else gets the list', async () => {
  const s = table();
  const m = hostMeta(s);
  assert.deepEqual(m.watcherList, [{ key: wesKey(), name: 'Wes', muted: false }]);
  assert.equal(m.watcherChat, true);
  assert.equal(s.call({ op: 'tick', ...me('sam-2') }).reply.meta.watcherList, undefined);
  assert.equal(s.call({ op: 'hello', ...me('wes-3', 'Wes') }).reply.meta.watcherList, undefined);
});
await test('a new watcher reaches the host straight away (a state push)', async () => {
  const s = table();
  const r = s.call({ op: 'hello', ...me('val-4', 'Val') });
  const toHost = r.pushes.find(p => p.to === 'host-1');
  assert.ok(toHost, 'the host is told');
  assert.deepEqual(toHost.msg.meta.watcherList.map(w => w.name), ['Val', 'Wes']);
  // A watcher's later hellos don't push to everyone (nothing changed).
  const again = s.call({ op: 'hello', ...me('val-4', 'Val') });
  assert.equal(again.pushes.length, 0);
});
await test('keys are per table and never the id', async () => {
  assert.notEqual(watcherKey('WATCH', 'wes-3'), watcherKey('OTHER', 'wes-3'));
  assert.ok(!wesKey().includes('wes'));
});

console.log('Mute and remove');
await test('a watcher can chat; muted, their next line is refused; unmuted, it goes', async () => {
  const s = table();
  assert.equal(chat(s, 'wes-3', 'hi all').reply.t, 'state');
  assert.equal(s.call({ op: 'do', ...me('sam-2'), m: { t: 'muteWatcher', watcherKey: wesKey() } }).reply.t, 'error', 'host only');
  const r = s.call({ op: 'do', ...me('host-1', 'Paul'), m: { t: 'muteWatcher', watcherKey: wesKey(), on: true } });
  assert.equal(r.reply.t, 'state');
  assert.equal(r.reply.meta.watcherList[0].muted, true);
  const refused = chat(s, 'wes-3', 'still here');
  assert.equal(refused.reply.t, 'error'); assert.equal(refused.reply.msg, MUTED_MSG);
  assert.equal(s.call({ op: 'hello', ...me('wes-3', 'Wes') }).reply.meta.meMuted, true);
  s.call({ op: 'do', ...me('host-1', 'Paul'), m: { t: 'muteWatcher', watcherKey: wesKey(), on: false } });
  assert.equal(chat(s, 'wes-3', 'thanks').reply.t, 'state');
  const notes = s.record().chat.filter(l => l.note).map(l => l.text);
  assert.ok(notes.includes('The host muted Wes (watching).'));
});
await test('removed: closed with the removed message, and the same id is refused for good', async () => {
  const s = table();
  const r = s.call({ op: 'do', ...me('host-1', 'Paul'), m: { t: 'removeWatcher', watcherKey: wesKey() } });
  assert.equal(r.reply.t, 'state');
  const closed = r.pushes.find(p => p.to === 'wes-3' && p.msg.t === 'closed');
  assert.equal(closed?.msg.msg, REMOVED_MSG);
  assert.deepEqual(r.reply.meta.watcherList, []);
  const hello = s.call({ op: 'hello', ...me('wes-3', 'Wes') });
  assert.equal(hello.reply.t, 'closed'); assert.equal(hello.reply.msg, REMOVED_MSG);
  assert.equal(chat(s, 'wes-3', 'let me in').reply.t, 'closed');
  assert.equal(s.call({ op: 'do', ...me('wes-3'), m: { t: 'sit', seat: 2 } }).reply.t, 'closed');
  // An unknown key says so.
  assert.equal(s.call({ op: 'do', ...me('host-1', 'Paul'), m: { t: 'removeWatcher', watcherKey: 'nope' } }).reply.t, 'error');
});

console.log('Watcher chat off');
await test('off: every watcher is refused while seated players still chat; on again: watchers chat', async () => {
  const s = table();
  s.call({ op: 'hello', ...me('val-4', 'Val') });
  const r = s.call({ op: 'do', ...me('host-1', 'Paul'), m: { t: 'settings', watcherChat: false } });
  assert.equal(r.reply.meta.watcherChat, false);
  assert.equal(r.pushes.find(p => p.to === 'sam-2')?.msg.meta.watcherChat, false, 'everyone is told');
  for (const id of ['wes-3', 'val-4']) {
    const x = chat(s, id, 'hey');
    assert.equal(x.reply.t, 'error'); assert.equal(x.reply.msg, WATCHER_CHAT_OFF_MSG);
  }
  assert.equal(s.call({ op: 'hello', ...me('val-4', 'Val') }).reply.meta.meMuted, true);
  assert.equal(chat(s, 'sam-2', 'seated still talks').reply.t, 'state');
  assert.equal(chat(s, 'host-1', 'host too').reply.t, 'state');
  s.call({ op: 'do', ...me('host-1', 'Paul'), m: { t: 'settings', watcherChat: true } });
  assert.equal(chat(s, 'wes-3', 'back on').reply.t, 'state');
});

console.log('No ids out');
await test('no reply or push carries another person\'s player id', async () => {
  const s = table();
  s.call({ op: 'hello', ...me('val-4', 'Val') });
  chat(s, 'wes-3', 'hello');
  s.call({ op: 'do', ...me('host-1', 'Paul'), m: { t: 'muteWatcher', watcherKey: watcherKey('WATCH', 'val-4'), on: true } });
  s.call({ op: 'do', ...me('host-1', 'Paul'), m: { t: 'settings', watcherChat: false } });
  s.call({ op: 'do', ...me('host-1', 'Paul'), m: { t: 'removeWatcher', watcherKey: wesKey() } });
  const ids = ['host-1', 'sam-2', 'wes-3', 'val-4'];
  for (const res of s.seen) {
    const msgs = [{ to: null, msg: res.reply }, ...res.pushes];
    for (const { to, msg } of msgs) {
      const text = JSON.stringify(msg);
      for (const id of ids) {
        if (to === id) continue;
        // The caller's own reply may name the caller; nothing else may.
        if (to === null) continue;
        assert.ok(!text.includes(id), `a push to ${to} names ${id}`);
      }
    }
  }
  // Replies: a watcher's own reply never names anyone else.
  const own = s.call({ op: 'hello', ...me('val-4', 'Val') });
  for (const id of ['host-1', 'sam-2', 'wes-3']) assert.ok(!JSON.stringify(own.reply).includes(id), `Val's reply names ${id}`);
});

console.log(`\n${passed} passed`);
