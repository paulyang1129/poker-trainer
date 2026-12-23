/**
 * table-chat.test.mjs — chat at a friends table: the rules (engine/tableChat.js)
 * and messages travelling through the host (friendSession.js) over an
 * in-memory transport: typed and quick messages reach everyone, a joining
 * player gets the recent lines, only seated people chat, the host can mute and
 * unmute, mutes carry over to a new host, and a flood is slowed down.
 *
 * Run: node tests/unit/table-chat.test.mjs
 */
import assert from 'node:assert/strict';
import {
  cleanChatText, chatEntry, chatAllowed, addChatLine, mergeChat, cleanChatLine, quickMessage,
  QUICK_MESSAGES, CHAT_MAX_LEN, CHAT_LOG_MAX, CHAT_BURST, CHAT_WINDOW_MS, ChatError, MUTED_MSG, SEAT_TO_CHAT_MSG, SLOW_DOWN_MSG,
} from '../../src/engine/tableChat.js';
import { HostSession, GuestSession } from '../../src/components/friends/friendSession.js';

let passed = 0;
async function test(name, fn) {
  try { await fn(); passed++; console.log(`  ✓ ${name}`); }
  catch (e) { console.error(`  ✗ ${name}\n${e.stack}`); process.exit(1); }
}

// ── Rules ────────────────────────────────────────────────────────────────────

await test('typed text is cleaned: no line breaks or control characters, spaces squashed, length capped', () => {
  assert.equal(cleanChatText('  nice\n\thand \u0007 mate  '), 'nice hand mate');
  assert.equal(cleanChatText('a\u202eb'), 'a b');
  assert.equal(cleanChatText('   '), '');
  assert.equal(cleanChatText(42), '');
  assert.equal([...cleanChatText('x'.repeat(500))].length, CHAT_MAX_LEN);
  // An emoji is never cut in half at the limit.
  const emo = cleanChatText('🙂'.repeat(CHAT_MAX_LEN + 5));
  assert.equal([...emo].length, CHAT_MAX_LEN);
  assert.ok([...emo].every(c => c === '🙂'));
});

await test('quick messages include nice hand and good bluff, and go by id', () => {
  const texts = QUICK_MESSAGES.map(q => q.text);
  assert.ok(texts.includes('Nice hand'));
  assert.ok(texts.includes('Good bluff'));
  assert.equal(new Set(QUICK_MESSAGES.map(q => q.id)).size, QUICK_MESSAGES.length);
  assert.equal(quickMessage('bluff').text, 'Good bluff');
  assert.equal(quickMessage('nope'), null);
  assert.deepEqual(chatEntry({ quick: 'nh' }, { seat: 2, name: 'Sam' }), { seat: 2, name: 'Sam', text: 'Nice hand', quick: 'nh' });
  assert.throws(() => chatEntry({ quick: 'made-up' }, { seat: 2, name: 'Sam' }), ChatError);
});

await test('only seated, unmuted players chat, and an empty message is refused', () => {
  assert.throws(() => chatEntry({ text: 'hi' }, { seat: -1, name: 'W' }), { message: SEAT_TO_CHAT_MSG });
  assert.throws(() => chatEntry({ text: 'hi' }, { seat: 1, name: 'W', muted: true }), { message: MUTED_MSG });
  assert.throws(() => chatEntry({ text: ' \n ' }, { seat: 1, name: 'W' }), ChatError);
  assert.deepEqual(chatEntry({ text: ' gl all ' }, { seat: 1, name: 'W' }), { seat: 1, name: 'W', text: 'gl all' });
});

await test('flood guard: a burst is allowed, the next is held until the window passes', () => {
  let times = [];
  for (let i = 0; i < CHAT_BURST; i++) { const r = chatAllowed(times, 1000 + i); assert.ok(r.ok); times = r.times; }
  assert.equal(chatAllowed(times, 1000 + CHAT_BURST).ok, false);
  assert.ok(chatAllowed(times, 1000 + CHAT_WINDOW_MS).ok);
});

await test('the log keeps the newest lines; a screen merges lines without repeats or junk', () => {
  let log = [];
  for (let i = 0; i < CHAT_LOG_MAX + 7; i++) log = addChatLine(log, { id: `0-${i}`, seat: 0, name: 'A', text: `m${i}`, at: i });
  assert.equal(log.length, CHAT_LOG_MAX);
  assert.equal(log[0].text, 'm7');
  const mine = mergeChat([], log.slice(0, 3));
  const again = mergeChat(mine, [...log.slice(0, 5), { id: 'x', seat: 99, text: 'bad seat' }, { id: '', text: 'no id' }, null]);
  assert.deepEqual(again.map(l => l.text), ['m7', 'm8', 'm9', 'm10', 'm11']);
  // A quick line shows the app's own words, whatever text came with it.
  assert.equal(cleanChatLine({ id: 'q', seat: 1, name: 'B', quick: 'bluff', text: 'something else' }).text, 'Good bluff');
  assert.equal(cleanChatLine({ id: 'n', note: true, text: 'The host muted B.' }).note, true);
});

// ── Through the host ─────────────────────────────────────────────────────────

function memoryTransport() {
  let hostLink = null;
  let n = 0;
  const pair = () => {
    const a = { msg: [], close: [] }, b = { msg: [], close: [] };
    let closed = false;
    const close = () => { if (closed) return; closed = true; a.close.forEach(f => f()); b.close.forEach(f => f()); };
    const end = (mine, theirs, id) => ({
      id, send: (m) => { if (!closed) queueMicrotask(() => theirs.msg.forEach(f => f(JSON.parse(JSON.stringify(m))))); },
      onMessage: (f) => mine.msg.push(f), onClose: (f) => mine.close.push(f), close,
    });
    const id = `c${n++}`;
    return [end(a, b, id), end(b, a, id)];
  };
  return {
    async host() { hostLink = { cbs: [] }; return { onConnect: (f) => hostLink.cbs.push(f), close() {} }; },
    async join() {
      if (!hostLink) throw new Error('no table');
      const [hostEnd, guestEnd] = pair();
      hostLink.cbs.forEach(f => f(hostEnd));
      return guestEnd;
    },
  };
}
const tick = (ms = 5) => new Promise(r => setTimeout(r, ms));

async function setup({ now } = {}) {
  const net = memoryTransport();
  const got = { host: [], a: [], b: [], w: [] };
  const errs = { host: [], a: [], b: [], w: [] };
  let views = { host: null, a: null, b: null };
  const host = new HostSession({
    transport: net, me: { playerId: 'H', name: 'Host', avatar: 'fox' },
    settings: { bigBlind: 100, startingStack: 10_000 }, ...(now ? { now } : {}),
    onView: (v, m) => { views.host = { v, m }; }, onError: (e) => errs.host.push(e), onChat: (lines) => got.host.push(...lines),
  });
  const code = await host.start();
  host.hostDo({ t: 'sit', seat: 0 });
  const guest = (id, key) => new GuestSession({
    transport: net, code, me: { playerId: id, name: id, avatar: 'owl' },
    onView: (v, m) => { views[key] = { v, m }; }, onError: (e) => errs[key].push(e), onChat: (lines) => got[key].push(...lines),
  });
  const a = guest('Ann', 'a'), b = guest('Ben', 'b');
  await a.start(); await b.start(); await tick();
  a.send({ t: 'sit', seat: 2 }); b.send({ t: 'sit', seat: 4 }); await tick();
  return { net, host, a, b, got, errs, views, code, guest };
}

await test('a typed message and a quick message reach everyone, with the sender\'s seat and name', async () => {
  const { host, a, got } = await setup();
  a.send({ t: 'chat', text: 'hi all\nready?' });
  await tick();
  host.hostDo({ t: 'chat', quick: 'nh' });
  await tick();
  for (const k of ['host', 'a', 'b']) {
    assert.deepEqual(got[k].map(l => [l.seat, l.name, l.text]), [[2, 'Ann', 'hi all ready?'], [0, 'Host', 'Nice hand']], k);
  }
  assert.equal(got.b[1].quick, 'nh');
  assert.notEqual(got.b[0].id, got.b[1].id);
  host.stop();
});

await test('someone joining gets the recent lines; a watcher without a seat can read but not send', async () => {
  const { host, a, got, errs, guest } = await setup();
  a.send({ t: 'chat', quick: 'gl' }); await tick();
  const w = guest('Wes', 'w');
  await w.start(); await tick();
  assert.deepEqual(got.w.map(l => l.text), ['Good luck']);
  w.send({ t: 'chat', text: 'can I play?' }); await tick();
  assert.deepEqual(errs.w, [SEAT_TO_CHAT_MSG]);
  assert.equal(got.a.length, 1);
  host.stop();
});

await test('the host mutes a player: everyone sees a note, their messages go nowhere, unmute lets them back', async () => {
  const { host, a, b, got, errs, views } = await setup();
  host.hostDo({ t: 'mute', seat: 2, on: true }); await tick();
  assert.equal(views.a.m.chatMuted[2], true);
  assert.equal(views.host.m.chatMuted[2], true);
  assert.equal(views.b.m.chatMuted[4], false);
  assert.deepEqual(got.b.map(l => [!!l.note, l.text]), [[true, 'The host muted Ann.']]);
  a.send({ t: 'chat', text: 'spam' }); await tick();
  assert.deepEqual(errs.a, [MUTED_MSG]);
  assert.equal(got.b.length, 1);
  // A guest can't mute anyone (the message isn't a guest's to send).
  b.send({ t: 'mute', seat: 0, on: true }); await tick();
  assert.equal(views.b.m.chatMuted[0], false);
  host.hostDo({ t: 'mute', seat: 2, on: false }); await tick();
  a.send({ t: 'chat', text: 'sorry' }); await tick();
  assert.deepEqual(got.b.map(l => l.text), ['The host muted Ann.', 'The host unmuted Ann.', 'sorry']);
  // The host can't mute themselves or a bot.
  host.hostDo({ t: 'mute', seat: 0, on: true });
  host.hostDo({ t: 'addBot', seat: 6 });
  host.hostDo({ t: 'mute', seat: 6, on: true });
  assert.equal(errs.host.length, 2);
  host.stop();
});

await test('a flood is slowed down', async () => {
  let t = 0;
  const { host, a, got, errs } = await setup({ now: () => t });
  for (let i = 0; i < CHAT_BURST + 2; i++) { a.send({ t: 'chat', text: `m${i}` }); await tick(); }
  assert.equal(got.host.length, CHAT_BURST);
  assert.deepEqual(errs.a, [SLOW_DOWN_MSG, SLOW_DOWN_MSG]);
  t += CHAT_WINDOW_MS;
  a.send({ t: 'chat', text: 'later' }); await tick();
  assert.equal(got.host.at(-1).text, 'later');
  host.stop();
});

await test('a mute carries over when the table moves to a new host (by hashed id)', async () => {
  const { host, got } = await setup();
  host.hostDo({ t: 'mute', seat: 4, on: true }); await tick(50);
  // Wait for the handoff pack to be worked out and sent.
  for (let i = 0; i < 100 && !(host.pack?.muted?.length); i++) await tick(20);
  assert.equal(host.pack.muted.length, 1);
  assert.match(host.pack.muted[0], /^h-/);   // nobody learns Ben's id from the pack
  // A new host built from the pack starts with the same (hashed) mute.
  const next = new HostSession({ transport: memoryTransport(), me: { playerId: 'Ann', name: 'Ann' }, settings: host.pack.table.settings, code: 'ABCDE', handoff: host.pack, onView: () => {} });
  assert.ok(next.muted.has(host.pack.muted[0]));
  assert.equal(got.a.at(-1).text, 'The host muted Ben.');
  host.stop();
});

console.log(`\n${passed} table chat checks passed.`);
