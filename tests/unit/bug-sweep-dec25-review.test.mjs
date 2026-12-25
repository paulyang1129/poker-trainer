// Unit: fixes from the 25 December review sweep (Review a hand and cloud save).
//   spotAdvisor.js — a bet bigger than your stack only counts up to what you can
//     match (pot odds, call value, grades); no raise is offered after a short
//     all-in that doesn't reopen the betting; a preflop raise far bigger than the
//     right one is a close call, not "Right move".
//   handReview.js — the Odds hand-off carries the pot you can win.
//   cloudSave.js — reviewed hands, items, graded spots, situations, practice
//     days and Sit & Go results count as progress when a device first links.
//   cloudSync.js — "Keep this device's" never writes over a newer save than the
//     one shown, a failed choice can be tried again, and Try again links a
//     device whose first contact failed.
//   storage.js — a damaged hand history doesn't stop new hands being saved.
//   evaluator/spot/savedSetup.js — damaged moves and cards are taken off when a
//     saved hand is read back.
//
// Run: node tests/unit/bug-sweep-dec25-review.test.mjs

// ── A browser-ish world (storage.js and cloudSync.js need one) ───────────────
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

const { buildSpot, defaultSetup, moneyOf } = await import('../../src/engine/spotBuilder.js');
const { adviseSpot, gradeMove } = await import('../../src/engine/spotAdvisor.js');
const { oddsHandoff, heroDecisions } = await import('../../src/engine/handReview.js');
const { makeSnapshot, isEmptySnapshot, decideOnLink } = await import('../../src/engine/cloudSave.js');
const storage = await import('../../src/platform/storage.js');
const cloud = await import('../../src/platform/cloudSync.js');
const { fakeCloudClient, fakeServer, FAKE_CODE } = await import('../../src/platform/cloudFake.js');
const { cleanSetup, validMove } = await import('../../src/components/evaluator/spot/savedSetup.js');
const { gradeText } = await import('../../src/components/evaluator/spot/words.js');

let pass = 0, fail = 0;
const ok = (cond, name) => { if (cond) { pass++; console.log(`  ok   ${name}`); } else { fail++; console.log(`  FAIL ${name}`); } };
const near = (a, b, eps = 1e-6) => Math.abs(a - b) <= eps;
const cards = str => str.split(' ').map(s => ({ rank: s[0], suit: s[1] }));
const R = (pos, to) => ({ pos, act: 'raise', to });
const C = pos => ({ pos, act: 'call' });
const X = pos => ({ pos, act: 'check' });
const wait = (ms) => new Promise(r => setTimeout(r, ms));

// ── 1. A bet bigger than your stack: only what you can match counts ──────────
console.log('short stack facing a big bet');
{
  // Heads-up, you're the BB with 10 BB; the button goes all in for 100.
  const s = { ...defaultSetup(2), hero: 'BB', stackBB: 100, stacks: { BB: 10 }, heroCards: cards('7c 2d'), actions: [R('BTN', 100)] };
  const sp = buildSpot(s);
  ok(near(sp.pot, 101) && near(sp.options.toCall, 9), `the table pot is 101 BB, a call 9 BB (${sp.pot}, ${sp.options.toCall})`);
  const a = adviseSpot(s, { iterations: 3000 });
  ok(near(a.pot, 11), `the pot you can win is 11 BB: your 1 and 10 of theirs (${a.pot})`);
  ok(near(a.potOdds, 9 / 20), `a call needs 45%, not 8% (${a.potOdds.toFixed(3)})`);
  const call = a.options.find(o => o.act === 'call');
  ok(near(call.value, a.equity * 20 - 9, 1e-9), `the call is worth equity × 20 − 9 (${call.value.toFixed(2)})`);
  ok(a.best.act === 'fold' && call.value < 0, '7-2 offsuit folds: about a third of a 20 BB pot is short of 9 BB');
  ok(gradeMove(a, { act: 'call' }).tier === 'mistake', 'calling is graded a mistake');
  ok(near(gradeMove(a, { act: 'call' }).loss, -call.value, 1e-9) && gradeMove(a, { act: 'call' }).loss < 5,
    `…that gives up a few big blinds, not 26 (${gradeMove(a, { act: 'call' }).loss.toFixed(2)})`);
  ok(a.reasons.some(r => r.startsWith('Calling 9 BB into 20 BB needs 45% equity')), 'the reasons say 9 into 20 needs 45%');
  ok(oddsHandoff(s, sp, a.liveOpponents).pot === 11, 'the Odds hand-off gets the 11 BB pot too');
}
{
  // 2 BB in the BB: 1 more to win 4. 7-2 offsuit has the equity.
  const s = { ...defaultSetup(2), hero: 'BB', stackBB: 100, stacks: { BB: 2 }, heroCards: cards('7c 2d'), actions: [R('BTN', 100)] };
  const a = adviseSpot(s, { iterations: 3000 });
  ok(near(a.potOdds, 0.25), `1 to call into 3: needs 25% (${a.potOdds})`);
  ok(a.best.act === 'call', `with 2 BB, 7-2 offsuit calls (${a.best.label})`);
  ok(gradeMove(a, { act: 'call' }).tier === 'best' && gradeMove(a, { act: 'fold' }).tier !== 'best', 'call is right, fold isn\u2019t');
  // Same answer as a button that shoved only 2.
  const same = adviseSpot({ ...s, actions: [R('BTN', 2)] }, { iterations: 3000 });
  ok(same.best.act === a.best.act && near(same.potOdds, a.potOdds), 'same price and move as a shove the size of your stack');
}
{
  // After the flop: you check, the button shoves 97 into you with 5 behind.
  const s = { ...defaultSetup(2), hero: 'BB', stackBB: 100, stacks: { BB: 8 }, heroCards: cards('Ah 5c'), board: [...cards('Kd 8s 2h'), null, null],
    actions: [R('BTN', 3), C('BB'), X('BB'), R('BTN', 97)] };
  const a = adviseSpot(s, { iterations: 3000 });
  ok(near(a.pot, 11) && near(a.potOdds, 5 / 16), `flop: 5 to call into 11 needs 31% (${a.pot}, ${a.potOdds.toFixed(3)})`);
  const call = a.options.find(o => o.act === 'call');
  ok(Math.abs(call.value - (a.equity * 16 - 5)) < 0.3, `the call scores about equity × 16 − 5 (${call.value.toFixed(2)})`);
  ok(Math.abs(call.value) < 3, 'a near break-even call, not +29 BB');
  ok(a.spr != null && a.spr < 1, 'stack to pot counts the pot you can win');
}
{
  // Nothing above your stack: the pot is the table pot, as before.
  const s = { ...defaultSetup(6), hero: 'BTN', heroCards: cards('Ac Kd'), actions: [R('UTG', 3), { pos: 'MP', act: 'fold' }, { pos: 'CO', act: 'fold' }] };
  const sp = buildSpot(s);
  const a = adviseSpot(s, { iterations: 800 });
  ok(near(a.pot, sp.pot) && near(oddsHandoff(s, sp, a.liveOpponents).pot, sp.pot), 'covered bets: advice and hand-off use the whole pot');
}

// ── 2. No raise after a short all-in that doesn't reopen the betting ─────────
console.log('short all-in after the flop');
{
  // 3-way limped pot; SB bets 5, the BB (8 behind) goes all in for 7: not a full raise.
  const pre = [C('BTN'), C('SB'), X('BB')];
  const s = { ...defaultSetup(3), hero: 'SB', stackBB: 100, stacks: { BB: 8 }, heroCards: cards('Ah Ad'), board: [...cards('As Kd 2c'), null, null],
    actions: [...pre, R('SB', 5), R('BB', 7), C('BTN')] };
  const sp = buildSpot(s);
  ok(sp.toAct === 'SB' && sp.options.canRaise === false, 'the SB can only call or fold');
  const a = adviseSpot(s, { iterations: 2000 });
  ok(!a.options.some(o => o.act === 'raise'), `no raise is offered (${a.options.map(o => o.label).join(', ')})`);
  ok(a.best.act === 'call', `the best move is the call (${a.best.label})`);
  const next = { ...s, actions: [...s.actions, { pos: 'SB', act: a.best.act }] };
  ok(!buildSpot(next).error, 'the advised move replays');
}

// ── 3. A preflop raise far bigger than the right one ─────────────────────────
console.log('preflop raise sizes');
{
  const s = { ...defaultSetup(6), hero: 'UTG', stackBB: 100, heroCards: cards('8c 8d'), actions: [] };
  const a = adviseSpot(s, { iterations: 600 });
  ok(a.best.act === 'raise' && a.best.to === 3, `88 opens to 3 from UTG (${a.best.label})`);
  ok(a.maxRaiseTo === 100, 'the advice knows the all-in size');
  const shove = gradeMove(a, { act: 'raise', to: 100 });
  ok(shove.tier === 'close' && shove.oversized, `a 100 BB shove is a close call, not right (${shove.tier})`);
  ok(/far bigger/.test(shove.text) && /3 BB/.test(shove.text), `…and says so: ${shove.text}`);
  ok(gradeMove(a, { act: 'raise', to: 9 }).tier === 'close', 'a raise to 9 (3 times the size) is close too');
  ok(gradeMove(a, { act: 'raise', to: 3.5 }).tier === 'best', 'a raise to 3.5 is right');
  ok(gradeMove(a, { act: 'raise', to: 7 }).tier === 'best', 'a raise to 7 (under 2.5 times) is still right, with a size note');
  ok(/size to aim for is 3 BB/.test(gradeMove(a, { act: 'raise', to: 7 }).text), '…which names the size');
  // In chips the oversize sentence is written in chips.
  const chips = { ...s, units: 'chips', blinds: { sb: 1, bb: 2 } };
  const t = gradeText(shove, a, { act: 'raise', to: 100 }, buildSpot(chips), moneyOf(chips));
  ok(!/BB/.test(t) && /far bigger/.test(t), `chips: ${t}`);
}
{
  // 15 BB: a shove instead of a small raise is normal at this depth.
  const s = { ...defaultSetup(6), hero: 'UTG', stackBB: 15, heroCards: cards('8c 8d'), actions: [] };
  const a = adviseSpot(s, { iterations: 600 });
  ok(a.best.act === 'raise' && !a.best.allIn, `15 BB: 88 still raises small (${a.best.label})`);
  ok(gradeMove(a, { act: 'raise', to: 15 }).tier === 'best', 'an all-in for 15 BB is still right');
}
{
  // Best is the all-in: every raise maps onto it.
  const s = { ...defaultSetup(6), hero: 'UTG', stackBB: 12, heroCards: cards('Ac Kd'), actions: [] };
  const a = adviseSpot(s, { iterations: 600 });
  ok(a.best.allIn, `12 BB: AK goes all in (${a.best.label})`);
  ok(gradeMove(a, { act: 'raise', to: 12 }).tier === 'best', 'and the all-in grades right');
}

// ── 4. Cloud save: what counts as progress on the first link ─────────────────
console.log('cloud save: progress');
{
  const reviewed = JSON.stringify([{ id: 'h1', savedAt: 1, title: 'AK', setup: { players: 6, actions: [], board: [], heroCards: [] } }]);
  const cases = {
    'reviewed hands': { 'poker-trainer-reviewed-hands': reviewed },
    'an item bought': { 'poker-trainer-items': JSON.stringify({ owned: ['x'], equipped: {} }) },
    'graded spots': { 'poker-trainer-spot-grades': JSON.stringify([{ a: 1 }]) },
    'situation results': { 'poker-trainer-situations': JSON.stringify({ s1: { played: 1, correct: 1 } }) },
    'practice days': { 'poker-trainer-practice-days': JSON.stringify({ '2026-12-24': 3 }) },
    'Sit & Go results': { 'poker-trainer-sng-results': JSON.stringify([{ place: 1, entry: 100 }]) },
  };
  for (const [name, items] of Object.entries(cases)) ok(!isEmptySnapshot(makeSnapshot(items)), `${name} count as progress`);
  ok(isEmptySnapshot(makeSnapshot({
    'poker-trainer-reviewed-hands': '[]', 'poker-trainer-items': JSON.stringify({ owned: [], equipped: {} }),
    'poker-trainer-spot-grades': '[]', 'poker-trainer-situations': '{}', 'poker-trainer-practice-days': '{}', 'poker-trainer-sng-results': '[]',
    'poker-trainer-v1-stats': 'not json',
  })), 'empty lists and records still read as a fresh device');
  const local = makeSnapshot(cases['reviewed hands']);
  const cloudSnap = makeSnapshot({ 'poker-trainer-botpractice-chips': JSON.stringify({ player: 2_500_000 }) });
  ok(decideOnLink(local, cloudSnap) === 'ask', 'a device with reviewed hands asks before taking the cloud save');
  ok(decideOnLink(cloudSnap, local) === 'ask', '…and before sending over a cloud save that holds them');
}

// ── 5 & 6. Cloud sync: keeping this device's save ────────────────────────────
console.log('cloud sync: keeping this device\u2019s save');
{
  const server = fakeServer();
  const devices = {};
  cloud.setReloadForTests(() => {});
  const boot = async (name) => {
    if (!devices[name]) devices[name] = { store: new MemStorage(), client: fakeCloudClient({ server }) };
    globalThis.localStorage = devices[name].store;
    cloud.resetCloudForTests();
    cloud.useCloudClientForTests(devices[name].client);
    await cloud.startCloud({ timeoutMs: 300 });
    await wait(20);
  };
  const signIn = async () => { await cloud.sendSignInLink('paul@example.com'); await cloud.verifySignInCode('paul@example.com', FAKE_CODE); await wait(20); };
  const status = () => cloud.cloudState().status;
  const row = () => server.rows['user-paul-example-com'];
  const chipsIn = r => JSON.parse(r.data.items['poker-trainer-botpractice-chips']).player;

  // The account's save, from device A.
  await boot('A');
  storage.saveBotChips(2_000_000);
  await signIn();
  ok(status() === 'synced' && row().rev === 1, 'A made the save (rev 1)');

  // Device C has its own progress: the question comes up with rev 1.
  await boot('C');
  storage.saveBotChips(400_000);
  await signIn();
  ok(status() === 'choose' && cloud.cloudState().choice.cloud.chips === 2_000_000, 'C is asked which to keep');
  // Meanwhile another device saves rev 2.
  row().rev = 2;
  row().data.items['poker-trainer-botpractice-chips'] = JSON.stringify({ player: 3_000_000 });
  await cloud.resolveChoice('device');
  ok(row().rev === 2 && chipsIn(row()) === 3_000_000, 'keeping C\u2019s does not write over the newer save it never saw');
  ok(status() === 'newer' && cloud.cloudState().choice.cloud.chips === 3_000_000, 'C is shown the newer save instead');
  await cloud.resolveChoice('device');
  ok(status() === 'synced' && row().rev === 3 && chipsIn(row()) === 400_000, 'asked again, C keeps its own (rev 3)');

  // Device D: its choice fails offline, then works once the cloud is back.
  await boot('D');
  storage.saveBotChips(500_000);
  await signIn();
  ok(status() === 'choose', 'D is asked which to keep');
  server.offline = true;
  await cloud.resolveChoice('device');
  ok(status() === 'choose' && cloud.cloudState().choice?.error, 'offline: the question comes back with a note');
  ok(row().rev === 3 && storage.loadCloudMeta() === null, 'nothing written, the device not linked');
  server.offline = false;
  await cloud.resolveChoice('device');
  ok(status() === 'synced' && row().rev === 4 && chipsIn(row()) === 500_000, 'trying again saves D\u2019s progress');
  ok(!cloud.cloudState().choice, 'the question is gone');

  // Device E: the first contact fails, Try again links it.
  await boot('E');
  storage.saveBotChips(600_000);
  await cloud.sendSignInLink('paul@example.com');
  server.offline = true;                     // gone by the time the code is typed
  await cloud.verifySignInCode('paul@example.com', FAKE_CODE);
  await wait(20);
  ok(status() === 'offline' && storage.loadCloudMeta() === null, 'offline at sign-in: not linked');
  server.offline = false;
  await cloud.push({ now: true });
  ok(status() === 'offline', 'a plain push can\u2019t link the device');
  await cloud.retryCloud();
  ok(status() === 'choose' && cloud.cloudState().choice.cloud.chips === 500_000, 'Try again links it: the question comes up');
  await cloud.resolveChoice('cloud');
  ok(status() === 'synced' && storage.loadBotChips().player === 500_000, 'and the cloud save loads');

  // A linked device that went offline: Try again sends its changes.
  server.offline = true;
  storage.saveBotChips(510_000, 'table');
  await cloud.push({ now: true });
  ok(status() === 'offline', 'offline while linked');
  server.offline = false;
  await cloud.retryCloud();
  ok(status() === 'synced' && chipsIn(row()) === 510_000, 'Try again sends the change');
  cloud.resetCloudForTests();
}

// ── 7. Reading a saved hand back ─────────────────────────────────────────────
console.log('saved hands read back');
{
  ok(cleanSetup(null) === null && cleanSetup({ players: 6, actions: 'x', board: [], heroCards: [] }) === null, 'not a setup: null');
  const bad = { ...defaultSetup(6), actions: [R('UTG', 3), null, { pos: 'CO', act: 'fold' }] };
  let crashed = false;
  try { buildSpot(cleanSetup(bad)); } catch { crashed = true; }
  ok(!crashed, 'a null move no longer crashes the replay');
  ok(cleanSetup(bad).actions.length === 1, 'moves after the damaged one are taken off');
  ok(!validMove({ pos: 'UTG', act: 'jump' }) && !validMove({ pos: 'UTG', act: 'raise' }) && !validMove({ act: 'fold' }), 'unknown acts, raises with no size and moves with no seat are damaged');
  ok(validMove({ pos: 'UTG', act: 'raise', to: 3 }) && validMove({ pos: 'BB', act: 'check' }), 'good moves pass');
  const cardsBad = cleanSetup({ ...defaultSetup(6), heroCards: ['As', { rank: 'K', suit: 'd' }], board: [5, null, null, null, null] });
  ok(cardsBad.heroCards[0] === null && cardsBad.heroCards[1].rank === 'K' && cardsBad.board[0] === null, 'damaged cards are emptied');
  ok(heroDecisions(cleanSetup(bad)).length === 0, 'the review replays it too');
}

// ── 8. A damaged hand history ────────────────────────────────────────────────
console.log('hand history');
{
  globalThis.localStorage = new MemStorage();
  localStorage.setItem(storage.HISTORY_KEY, JSON.stringify({ not: 'a list' }));
  storage.saveHandToHistory({ id: 1 });
  ok(JSON.stringify(storage.loadHandHistory()) === '[{"id":1}]', 'a history that isn\u2019t a list starts over');
  localStorage.setItem(storage.HISTORY_KEY, '{broken');
  storage.saveHandToHistory({ id: 2 });
  ok(JSON.stringify(storage.loadHandHistory()) === '[{"id":2}]', 'unreadable history starts over too');
  storage.saveHandToHistory({ id: 3 });
  ok(storage.loadHandHistory().length === 2, 'and later hands keep saving');
}

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
