/**
 * bug-sweep-4.test.mjs — sweep 4 (D1–D10): a Bots table's share after a
 * reload, the Friends heartbeat and "heard lately", Play here instead over a
 * Sit & Go, the seat record a stolen-from tab leaves, iOS 15.0–15.3 safe
 * built-ins, cloud save conflicts between tabs, and two grading texts.
 *
 *   D1  botTableNote.noteShare / overNoteShare; BotPractice keeps `share` in its notes
 *   D2  TableSession sends its heartbeat with the tab hidden too
 *   D3  friendServer.heardLately counts from the end of the saved 10s step
 *   D4  botsSeat record carries mode 'sng'; seatModeElsewhere; the screens' texts
 *   D5  botsSeat.lose() removes this tab's record; playHereInstead clears a stale one
 *   D6  no Object.hasOwn / Array.prototype.at in src; core.js rebuilt
 *   D7  cloudSync: a row behind this browser's revision is asked about, not written over
 *   D8  cloudSync: a question another tab already answered is dropped
 *   D9  decisionAnalyzer: no "no significant draw" on the river
 *   D10 decisionAnalyzer: a turn draw's equity is the rule of 2 its outs give
 *
 * Run: node tests/unit/bug-sweep-4.test.mjs
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const G = s => `\x1b[32m${s}\x1b[0m`;
const R = s => `\x1b[31m${s}\x1b[0m`;
let passed = 0, failed = 0;
function check(label, actual, expected) {
  const good = JSON.stringify(actual) === JSON.stringify(expected);
  if (good) { passed++; console.log(G('  ✓ ') + label); }
  else      { failed++; console.log(R('  ✗ ') + `${label}\n      expected ${JSON.stringify(expected)}\n      got      ${JSON.stringify(actual)}`); }
}
const ok = (cond, label) => check(label, !!cond, true);
const root = fileURLToPath(new URL('../../', import.meta.url));
const src = (p) => readFileSync(path.join(root, 'src', p), 'utf8');
const wait = (ms) => new Promise(r => setTimeout(r, ms));

// ── A browser-ish world ──────────────────────────────────────────────────────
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
globalThis.localStorage = new MemStorage();
globalThis.sessionStorage = new MemStorage();
const realNavigator = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
const setLocks = (locks) => Object.defineProperty(globalThis, 'navigator', { value: { locks }, configurable: true, writable: true });
const noLocks = () => setLocks(undefined);
noLocks();

const storage = await import('../../src/platform/storage.js');
const { noteShare, overNoteShare } = await import('../../src/platform/botTableNote.js');
const seatMod = '../../src/platform/botsSeat.js';
const seat = await import(seatMod);

// ── D1 ───────────────────────────────────────────────────────────────────────
console.log('\nD1 a Bots table comes back with the share its note kept');
{
  // The findings' repro: a cleared cash table (stack 50,000, reserve 200,000);
  // another tab claims 100,000 free chips while this tab is discarded.
  const o = { sng: null, playerChips: 50_000, reserve: 200_000, share: 50_000 };
  const bank = 250_000 + 100_000;
  const stack = Math.min(o.playerChips, bank);
  const share = overNoteShare(o, bank, stack);
  check('cleared table: the share is the stack, not the bank less the old reserve', share, 50_000);
  check('…so writing the stack back changes the bank by 0 (was −100,000)', stack - share, 0);
  check('an over note from before the share was kept: the stack', overNoteShare({ playerChips: 50_000, reserve: 200_000 }, bank, 50_000), 50_000);
  check('never more than the bank', overNoteShare({ share: 80_000 }, 60_000, 60_000), 60_000);
  // Between hands: the stack is the share, whatever was claimed elsewhere.
  check('table note: the kept share', noteShare({ share: 120_000, reserve: 400_000 }, 520_000 + 100_000), 120_000);
  check('a purchase elsewhere comes out of the reserve, not the stack', noteShare({ share: 120_000, reserve: 400_000 }, 520_000 - 300_000), 120_000);
  check('the share is never more than the bank', noteShare({ share: 120_000 }, 90_000), 90_000);
  check('an old note (reserve only): the bank less the reserve, as before', noteShare({ reserve: 400_000 }, 520_000), 120_000);
  check('an old note whose reserve is more than the bank: 0', noteShare({ reserve: 900_000 }, 520_000), 0);
  check('a bad share falls back as an old note does (no reserve: the bank)', [noteShare(null, 1_000), noteShare({ share: 'x', reserve: 'y' }, 1_000), noteShare({ share: -5, reserve: 400 }, 1_000)], [1_000, 1_000, 600]);
  const bp = src('components/botpractice/BotPractice.jsx');
  ok(/share: t \? 0 : tableShareRef\.current,\s*sng: t,/.test(bp), 'writeNote keeps the share');
  ok(/reserve: t \? null : reserveNow\(\), share: t \? 0 : tableShareRef\.current \}/.test(bp), 'makeOverNote keeps the share');
  ok(/const commitShare = [\s\S]{0,700}noteRef\.current = \{ \.\.\.note, share: n \};\s*saveResume\(RESUME_KEY, noteRef\.current\);/.test(bp), 'every write to the bank keeps the table note\'s share with it');
  ok(/tableShareRef\.current = sng \? 0 : noteShare\(r, bank\);/.test(bp), 'resumeTable sits back down with the note\'s share');
  ok(/tableShareRef\.current = overNoteShare\(o, bank, stack\);/.test(bp), 'a cleared table sits back down with its note\'s share');
  ok(!/bank - reserve;|bank - overNoteReserve/.test(bp), 'the share is no longer rebuilt as bank − reserve');
}

// ── D2 ───────────────────────────────────────────────────────────────────────
const { handleRequest, AWAY_MS, SEEN_BUCKET_MS } = await import('../../src/engine/friendServer.js');
const { TableSession, HEARTBEAT_MS } = await import('../../src/components/friends/tableSession.js');
function server(start = 1e6) {
  const srv = { stored: null, now: start };
  srv.call = (req) => {
    const rec = srv.stored ? JSON.parse(srv.stored) : null;
    const res = handleRequest(rec, { code: 'ABCDE', ...req }, { now: srv.now, rng: Math.random });
    if (res.changed) srv.stored = JSON.stringify(res.record);
    return res;
  };
  srv.rec = () => JSON.parse(srv.stored);
  return srv;
}
function table(ids = ['A']) {
  const srv = server();
  srv.call({ op: 'open', playerId: 'H', name: 'Hank' });
  ids.forEach((id, i) => {
    srv.call({ op: 'hello', playerId: id, name: id });
    srv.call({ op: 'do', playerId: id, m: { t: 'sit', seat: i + 1 } });
  });
  return srv;
}

console.log('\nD2 a hidden tab still sends its heartbeat');
{
  const srv = table(['A']);
  const calls = [];
  const net = {
    name: 'fake',
    async call(req) { calls.push(req); return srv.call(req).reply; },
    listen: () => () => {},
    presence: () => ({ set() {}, list: () => [], close() {} }),
  };
  const s = new TableSession({ net, me: { playerId: 'H', name: 'Hank' }, onView() {}, onError() {}, onClosed() {}, onChat() {} });
  s.code = 'ABCDE';
  s.pres = net.presence();
  await s.request({ op: 'hello', name: 'Hank' });
  document.visibilityState = 'hidden';
  calls.length = 0;
  s.heardAt = Date.now();               // pushes still arrive in a hidden tab
  s.sentAt -= HEARTBEAT_MS;
  s.checkQuiet();
  await wait(0);
  check('hidden, nothing sent for 8s: a heartbeat tick goes out', calls.map(c => c.op), ['tick']);
  document.visibilityState = 'visible';
  s.finish?.();
}

// ── D3 ───────────────────────────────────────────────────────────────────────
console.log('\nD3 a host whose heartbeats arrive on time is never judged gone');
{
  // The findings' repro (hostgone.mjs): the row is written only when changed.
  let rec = null;
  const call = (req, now) => { const res = handleRequest(rec, { code: 'ABCDE', ...req }, { now, rng: Math.random }); if (res.changed) rec = res.record; return res; };
  call({ op: 'open', playerId: 'p-host', name: 'Host', settings: {} }, 0);
  call({ op: 'hello', playerId: 'p-two', name: 'Two' }, 1000);
  call({ op: 'do', playerId: 'p-two', m: { t: 'sit', seat: 1 } }, 1100);
  const r1 = call({ op: 'tick', playerId: 'p-host' }, 9_900);
  check('a tick inside the same 10s step isn\'t saved (why seen lags)', r1.changed, false);
  call({ op: 'away', playerId: 'p-two', m: { seats: [] } }, 20_100);
  check('an away report at 20.1s leaves the host (was handed to p-two)', rec.hostId, 'p-host');
  // A host who really is gone is still handed over.
  call({ op: 'away', playerId: 'p-two', m: { seats: [] } }, 9_999 + AWAY_MS + SEEN_BUCKET_MS + 1);
  check('a host gone past AWAY_MS from the end of its step is handed over', rec.hostId, 'p-two');
  const fs = src('engine/friendServer.js');
  ok(/Math\.floor\(\(p\.seen \|\| 0\) \/ SEEN_BUCKET_MS\)/.test(fs), 'the fingerprint and heardLately share SEEN_BUCKET_MS');
  ok(HEARTBEAT_MS + 4_000 < AWAY_MS, 'a heartbeat (checked every 4s) comes well inside AWAY_MS');
}

// ── D4 ───────────────────────────────────────────────────────────────────────
console.log('\nD4 the seat record says when the table there is a Sit & Go');
{
  localStorage.clear();
  noLocks();
  const A = await import(`${seatMod}?tab=d4a`);
  const B = await import(`${seatMod}?tab=d4b`);
  check('nobody sits: no mode elsewhere', B.seatModeElsewhere(), null);
  check('A sits', await A.claimSeat({}), true);
  A.writeSeatShare(0, 'sng');
  check('the record says sng', seat.parseSeat(localStorage.getItem(seat.SEAT_KEY)).mode, 'sng');
  check('B sees a Sit & Go open in A', B.seatModeElsewhere(), 'sng');
  check('A sees no other table', A.seatModeElsewhere(), null);
  A.writeSeatShare(0);
  check('a write without a mode keeps it', B.seatModeElsewhere(), 'sng');
  A.releaseSeat();
  check('A stood up: nothing elsewhere', B.seatModeElsewhere(), null);
  await A.claimSeat({});
  A.writeSeatShare(300_000, 'cash');
  check('a cash table: cash (and no mode in the record)', [B.seatModeElsewhere(), seat.parseSeat(localStorage.getItem(seat.SEAT_KEY)).mode], ['cash', undefined]);
  A.releaseSeat();
  check('parseSeat keeps mode only for sng', [seat.parseSeat({ tab: 'x', ts: 1, share: 0, mode: 'sng' }).mode, seat.parseSeat({ tab: 'x', ts: 1, share: 0, mode: 'odd' }).mode], ['sng', undefined]);
  const bp = src('components/botpractice/BotPractice.jsx');
  ok(/writeSeatShare\(tableShareRef\.current, sngRef\.current \? 'sng' : 'cash'\)/.test(bp), 'sitting down writes the table\'s mode');
  ok(/data-testid="seat-elsewhere-sng"[\s\S]{0,200}Playing here ends the Sit & Go open there: you finish in the worst place left\./.test(bp), 'the "open in another tab" screen warns about a Sit & Go there');
  ok(/setSeatNote\(wasSng \? 'movedSng' : 'moved'\)/.test(bp), 'a Sit & Go taken over gets its own note');
  ok(/'You sat down in another tab, so your Sit & Go here ended \(you finished in the worst place left\)\.'/.test(bp), '…which doesn\'t say the chips are in the bank');
}

// ── D5 ───────────────────────────────────────────────────────────────────────
function fakeLocks() {
  const held = new Map();
  const queue = new Map();
  const abortErr = () => Object.assign(new Error('aborted'), { name: 'AbortError' });
  const next = (name) => { const q = queue.get(name) || []; const g = q.shift(); if (g) g(); };
  return {
    held,
    query: async () => ({ held: [...held.keys()].map(name => ({ name })), pending: [] }),
    request(name, opts, cb) {
      return new Promise((resolve, reject) => {
        const grant = () => {
          const me = { reject };
          held.set(name, me);
          Promise.resolve(cb({ name })).then((v) => {
            if (held.get(name) === me) { held.delete(name); next(name); }
            resolve(v);
          }, reject);
        };
        if (opts.steal) {
          const h = held.get(name);
          if (h) { held.delete(name); h.reject(abortErr()); }
          grant();
          return;
        }
        if (!held.has(name)) { grant(); return; }
        if (opts.ifAvailable) { Promise.resolve(cb(null)).then(resolve, reject); return; }
        const q = queue.get(name) || [];
        queue.set(name, q);
        q.push(grant);
        opts.signal?.addEventListener('abort', () => {
          const i = q.indexOf(grant);
          if (i >= 0) { q.splice(i, 1); reject(abortErr()); }
        });
      });
    },
  };
}

console.log('\nD5 a tab the seat was taken from leaves no record behind');
{
  localStorage.clear();
  setLocks(fakeLocks());
  const A = await import(`${seatMod}?tab=d5a`);
  const B = await import(`${seatMod}?tab=d5b`);
  let lostA = 0;
  await A.claimSeat({ lost: () => { lostA++; } });
  A.writeSeatShare(250_000);
  const stolen = B.claimSeat({ steal: true });   // B's record is written at once…
  A.writeSeatShare(260_000);                     // …and A writes over it before it hears
  check('(the race: the record is A\'s)', seat.parseSeat(localStorage.getItem(seat.SEAT_KEY)).tab, A.TAB_ID);
  await stolen;
  B.releaseSeat();                               // Play here instead lets go at once
  await wait(5);
  check('A heard it lost the seat', lostA, 1);
  check('A\'s record went with it (other tabs\' shops no longer count 260,000)', localStorage.getItem(seat.SEAT_KEY), null);
  // A record left anyway (written by a page that then went) is cleared once nobody holds the seat.
  localStorage.setItem(seat.SEAT_KEY, JSON.stringify({ tab: 'gone', ts: Date.now() - 10, share: 5 }));
  await B.clearStaleSeat();
  check('clearStaleSeat clears it', localStorage.getItem(seat.SEAT_KEY), null);
  noLocks();
  const ss = src('platform/botsSeat.js');
  ok(/function lose\(\) \{[\s\S]{0,500}removeOwnRecord\(\);/.test(ss), 'lose() removes this tab\'s record');
  const bp = src('components/botpractice/BotPractice.jsx');
  ok(/const playHereInstead = \(\) => \{[\s\S]{0,500}releaseSeat\(\);[\s\S]{0,300}clearStaleSeat\(\)/.test(bp), 'Play here instead clears a stale record after letting go');
}

// ── D6 ───────────────────────────────────────────────────────────────────────
console.log('\nD6 nothing newer than iOS 15.0 in src');
{
  const files = [];
  const walk = (d) => { for (const f of readdirSync(d)) { const p = path.join(d, f); if (statSync(p).isDirectory()) walk(p); else if (/\.(js|jsx)$/.test(f)) files.push(p); } };
  walk(path.join(root, 'src'));
  const strip = (t) => t.replace(/\/\/.*$/gm, '');
  const hasOwn = files.filter(f => /Object\.hasOwn\(/.test(strip(readFileSync(f, 'utf8'))));
  const at = files.filter(f => /\.at\(-?\d+\)/.test(strip(readFileSync(f, 'utf8'))));
  check('no Object.hasOwn (Safari 15.4+)', hasOwn.map(f => path.relative(root, f)), []);
  check('no Array.prototype.at (Safari 15.4+)', at.map(f => path.relative(root, f)), []);
  const core = readFileSync(path.join(root, 'supabase/functions/friends-table/core.js'), 'utf8');
  ok(!/Object\.hasOwn\(/.test(core), 'core.js has none either');
  const r = spawnSync(process.execPath, [path.join(root, 'scripts/build-friend-server.mjs'), '--check'], { encoding: 'utf8' });
  check('core.js is current', r.status, 0);
  // own() still refuses inherited names.
  const { createFriendTable, viewFor } = await import('../../src/engine/friendTable.js');
  const t = createFriendTable({});
  let threw = null;
  try { viewFor(t, '__proto__'); viewFor(t, 'constructor'); } catch (e) { threw = e.message; }
  check('a view for an inherited name doesn\'t throw', threw, null);
}

// ── D7, D8 ───────────────────────────────────────────────────────────────────
const { fakeCloudClient, fakeServer, FAKE_CODE } = await import('../../src/platform/cloudFake.js');
const BANK = 'poker-trainer-botpractice-chips';
const reloads = new Map();
async function linkTab(mod, server) {
  mod.setReloadForTests(() => { reloads.set(mod, (reloads.get(mod) || 0) + 1); });
  mod.resetCloudForTests();
  mod.useCloudClientForTests(fakeCloudClient({ server }));
  await mod.startCloud({ timeoutMs: 300 });
  await mod.sendSignInLink('paul@example.com');
  await mod.verifySignInCode('paul@example.com', FAKE_CODE);
  await wait(20);
}

console.log('\nD7 a cloud row behind this browser\'s revision is asked about');
{
  localStorage.clear(); sessionStorage.clear();
  noLocks();
  const server = fakeServer();
  const tab = await import('../../src/platform/cloudSync.js?tab=d7');
  storage.saveBotChips(1_000_000);
  await linkTab(tab, server);
  const row = () => server.rows['user-paul-example-com'];
  storage.saveBotChips(1_100_000, 'table'); await tab.push({ now: true });
  storage.saveBotChips(1_200_000, 'table'); await tab.push({ now: true });
  ok(storage.loadCloudMeta().rev >= 2, '(this browser is at rev 2 or later)');
  // Another device deleted the save and started again: rev 1, its own data.
  row().rev = 1;
  row().data = { ...row().data, items: { ...row().data.items, [BANK]: JSON.stringify({ player: 5_000_000 }) } };
  storage.saveBotChips(1_250_000, 'table');
  await tab.push({ now: true });
  check('the player is asked (was: written over without asking)', tab.cloudState().status, 'newer');
  check('the other device\'s save is untouched', [row().rev, JSON.parse(row().data.items[BANK]).player], [1, 5_000_000]);
  tab.resetCloudForTests();
}

console.log('\nD8 a "newer save" question another tab answered is dropped');
{
  localStorage.clear(); sessionStorage.clear();
  noLocks();
  const server = fakeServer();
  const tabA = await import('../../src/platform/cloudSync.js?tab=d8a');
  const tabB = await import('../../src/platform/cloudSync.js?tab=d8b');
  storage.saveBotChips(1_000_000);
  await linkTab(tabA, server);
  await linkTab(tabB, server);
  const row = () => server.rows['user-paul-example-com'];
  // Another device saves; both tabs then try to send a change and are asked.
  row().rev += 1;
  row().data = { ...row().data, items: { ...row().data.items, [BANK]: JSON.stringify({ player: 2_000_000 }) } };
  const otherRev = row().rev;
  storage.saveBotChips(1_300_000, 'table');
  await tabA.push({ now: true });
  await tabB.push({ now: true });
  check('both tabs ask', [tabA.cloudState().status, tabB.cloudState().status], ['newer', 'newer']);
  await tabA.resolveChoice('device');
  check('tab A keeps this device\'s save', [tabA.cloudState().status, row().rev, JSON.parse(row().data.items[BANK]).player], ['synced', otherRev + 1, 1_300_000]);
  await tabB.resolveChoice('cloud');
  check('tab B\'s stale "use cloud" does nothing: synced, no reload', [tabB.cloudState().status, tabB.cloudState().choice ?? null, reloads.get(tabB) || 0], ['synced', null, 0]);
  check('…the bank stays the one tab A kept (was: the other device\'s old 2,000,000)', storage.loadBotChips().player, 1_300_000);
  check('…and this browser stays at the row\'s revision', storage.loadCloudMeta().rev, row().rev);
  // A question nobody answered elsewhere still acts.
  row().rev += 1;
  row().data = { ...row().data, items: { ...row().data.items, [BANK]: JSON.stringify({ player: 3_000_000 }) } };
  storage.saveBotChips(1_350_000, 'table');
  await tabB.push({ now: true });
  check('a new save from another device: asked again', tabB.cloudState().status, 'newer');
  await tabB.resolveChoice('cloud');
  check('…and "use cloud" takes it', [storage.loadBotChips().player, reloads.get(tabB) || 0], [3_000_000, 1]);
  for (const t of [tabA, tabB]) t.resetCloudForTests();
}

// ── D9, D10 ──────────────────────────────────────────────────────────────────
const { evaluateDecision } = await import('../../src/engine/decisionAnalyzer.js');
const c = (r, s) => ({ rank: r, suit: s });
const ctx = (pot, toCall) => ({ pot, toCall, tableBet: toCall, bigBlind: 200, stack: 20_000 });

console.log('\nD9 the river has no draws to speak of');
{
  const g = evaluateDecision('river', 'raise', [c('Q', 'd'), c('4', 'd')], [c('7', 'd'), c('6', 'd'), c('2', 'c'), c('K', 's'), c('3', 'c')], 'BTN', ctx(1_000, 0));
  const fold = evaluateDecision('river', 'fold', [c('Q', 'd'), c('4', 'd')], [c('7', 'd'), c('6', 'd'), c('2', 'c'), c('K', 's'), c('3', 'c')], 'BTN', ctx(1_000, 800));
  ok(![g, fold].some(x => /significant draw/.test(x.feedback + ' ' + x.shortFeedback)), 'river air: no "no significant draw"');
  ok(/[Nn]o pair \(~\d+% equity\)/.test(fold.feedback), 'river air still says "no pair (~N% equity)"');
  const flop = evaluateDecision('flop', 'fold', [c('Q', 'c'), c('4', 'h')], [c('9', 'd'), c('8', 's'), c('2', 'c')], 'BTN', ctx(1_000, 800));
  ok(/no significant draw/.test(flop.feedback), 'the flop still says it');
}

console.log('\nD10 a turn draw\'s equity is what its outs give');
{
  const hole = [c('A', 'h'), c('5', 'h')];
  const board = [c('K', 'h'), c('9', 'h'), c('2', 'c'), c('7', 's')];
  const g = evaluateDecision('turn', 'call', hole, board, 'BTN', ctx(1_000, 200));
  ok(/9 outs \(flush draw, ~18% equity, one street left\)/.test(g.feedback), '9 outs on the turn: ~18% (rule of 2), was ~14%');
  const steep = evaluateDecision('turn', 'fold', hole, board, 'BTN', ctx(1_000, 240));   // needs 19%
  check('a bet needing 19% is a close call, not a plain fold (was ["fold"] at ~14%)', steep.correctActions, ['call', 'fold']);
  check('a bet needing 10% is a call', evaluateDecision('turn', 'call', hole, board, 'BTN', ctx(1_000, 110)).correctActions, ['call']);
  const flop = evaluateDecision('flop', 'call', hole, board.slice(0, 3), 'BTN', ctx(1_000, 200));
  ok(/9 outs \(flush draw, ~32% equity, two streets left\)/.test(flop.feedback), 'the flop keeps its 4-point cut (the rule of 4 overstates two cards)');
}

if (realNavigator) Object.defineProperty(globalThis, 'navigator', realNavigator);
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
