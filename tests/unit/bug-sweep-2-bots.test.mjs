/**
 * bug-sweep-2-bots.test.mjs — the Bots table's chips, bank and reload notes
 * (src/platform/botTableNote.js, src/platform/storage.js, src/platform/tableChips.js,
 * src/platform/cloudSync.js applyCloud):
 *   - a cleared table's reload note keeps its reserve, clamped to what the bank holds
 *   - the shop counts a saved table's reserve, not the whole bank, before the
 *     Bots screen has opened in the tab
 *   - a bank change made away from the table goes to a saved cash table's reserve
 *   - the saved bank is validated on load and on save
 *   - a cloud save with another bank forgets the Bots table this tab kept
 *
 * Run: node tests/unit/bug-sweep-2-bots.test.mjs
 */

const G = s => `\x1b[32m${s}\x1b[0m`;
const R = s => `\x1b[31m${s}\x1b[0m`;
let passed = 0, failed = 0;
function check(label, actual, expected) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  if (ok) { passed++; console.log(G('  ✓ ') + label); }
  else    { failed++; console.log(R('  ✗ ') + `${label}\n      expected ${JSON.stringify(expected)}\n      got      ${JSON.stringify(actual)}`); }
}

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

const { cleanChips, overNoteReserve, savedTableReserve, noteAfterBankChange, parseBank } = await import('../../src/platform/botTableNote.js');
const storage = await import('../../src/platform/storage.js');
const { spendableChips, setReserveReader } = await import('../../src/platform/tableChips.js');
const cloud = await import('../../src/platform/cloudSync.js');
const { fakeCloudClient, fakeServer, FAKE_CODE } = await import('../../src/platform/cloudFake.js');

const cashNote = (reserve, extra = {}) => ({ mode: 'cash', levelId: 'l1', reserve, sng: null, bots: [{ id: 0, chips: 100 }], kind: 'between', heroChips: 50_000, ...extra });
const sngNote = () => ({ mode: 'sng', levelId: 'l1', reserve: 900_000, sng: { handsPlayed: 3 }, bots: [{ id: 0 }], kind: 'between' });
const freshTab = () => { globalThis.localStorage = new MemStorage(); globalThis.sessionStorage = new MemStorage(); };

// ── Pure rules ───────────────────────────────────────────────────────────────
console.log('\ncleanChips / parseBank');
check('a whole number stays', cleanChips(1500), 1500);
check('a fraction rounds down', cleanChips(1500.9), 1500);
check('a numeric string counts', cleanChips('2000'), 2000);
check('negative, NaN, Infinity, null, "", true are not chips', [-1, NaN, Infinity, null, '', true, 'abc', {}].map(cleanChips), [null, null, null, null, null, null, null, null]);
check('parseBank: a good bank', parseBank({ player: 750_000 }, 1_000_000), 750_000);
check('parseBank: damaged banks fall back to the start', [null, {}, { player: 'x' }, { player: -5 }, { player: null }, { player: Infinity }, [1]].map(p => parseBank(p, 1_000_000)),
  [1_000_000, 1_000_000, 1_000_000, 1_000_000, 1_000_000, 1_000_000, 1_000_000]);
check('parseBank: 0 is a real (empty) bank', parseBank({ player: 0 }, 1_000_000), 0);

console.log('\noverNoteReserve (A1: a cleared table keeps its reserve after a reload)');
check('the note\'s reserve comes back', overNoteReserve({ reserve: 400_000 }, 900_000, 500_000), 400_000);
check('never more than the bank holds beyond the stack', overNoteReserve({ reserve: 400_000 }, 700_000, 500_000), 200_000);
check('never below 0 (bank below the stack)', overNoteReserve({ reserve: 400_000 }, 300_000, 500_000), 0);
check('an old note without a reserve: the room the bank has', overNoteReserve({ playerChips: 500_000 }, 900_000, 500_000), 400_000);
check('a damaged reserve: the room', overNoteReserve({ reserve: 'x' }, 900_000, 500_000), 400_000);

console.log('\nsavedTableReserve (A4: the shop while the Bots screen is closed)');
check('no notes: the whole bank is yours (null)', savedTableReserve(null, null, 1_000_000), null);
check('a saved cash table: its reserve', savedTableReserve(cashNote(300_000), null, 1_000_000), 300_000);
check('a saved cash table with a damaged reserve: 0 (it would come back with none)', savedTableReserve(cashNote('x'), null, 1_000_000), 0);
check('a saved Sit & Go: the whole bank (tournament chips)', savedTableReserve(sngNote(), null, 1_000_000), null);
check('a note with no bots doesn\'t come back: the whole bank', savedTableReserve(cashNote(300_000, { bots: [] }), null, 1_000_000), null);
check('a cleared cash table on screen: its reserve', savedTableReserve(null, { sng: null, playerChips: 600_000, reserve: 400_000 }, 1_000_000), 400_000);
check('a finished Sit & Go on screen: the whole bank', savedTableReserve(null, { sng: { finish: { place: 1 } }, playerChips: 0, reserve: null }, 1_000_000), null);

console.log('\nnoteAfterBankChange (A2/A4: chips added or spent away from the table go to the reserve)');
check('a purchase comes off the reserve', noteAfterBankChange(cashNote(300_000), -50_000).reserve, 250_000);
check('free chips go to the reserve', noteAfterBankChange(cashNote(300_000), 100_000).reserve, 400_000);
check('never below 0', noteAfterBankChange(cashNote(30_000), -50_000).reserve, 0);
check('the stack and the rest of the note stay', (({ reserve, ...rest }) => rest)(noteAfterBankChange(cashNote(300_000), -1)), (({ reserve, ...rest }) => rest)(cashNote(0)));
{
  const s = sngNote();
  check('a Sit & Go note is left alone', noteAfterBankChange(s, -50_000) === s, true);
  const n = cashNote(300_000);
  check('no change: the same note', noteAfterBankChange(n, 0) === n, true);
  const o = { sng: { finish: {} }, playerChips: 0, reserve: null };
  check('a finished Sit & Go note is left alone', noteAfterBankChange(o, 10) === o, true);
  check('nothing saved: nothing to change', noteAfterBankChange(null, 10), null);
}

// ── Storage ──────────────────────────────────────────────────────────────────
console.log('\nloadBotChips / saveBotChips (A5)');
{
  freshTab();
  check('no bank yet: the starting bank', storage.loadBotChips().player, 1_000_000);
  for (const [raw, want, label] of [
    ['{"player":"abc"}', 1_000_000, 'a word'],
    ['{"player":-200}', 1_000_000, 'negative'],
    ['{"player":null}', 1_000_000, 'null'],
    ['{"player":1234.75}', 1234, 'a fraction (rounded down)'],
    ['{"player":"5000"}', 5000, 'a numeric string'],
    ['not json', 1_000_000, 'not JSON'],
    ['[]', 1_000_000, 'a list'],
  ]) {
    localStorage.setItem(storage.BOT_CHIPS_KEY, raw);
    check(`a stored bank that is ${label} reads as ${want}`, storage.loadBotChips().player, want);
  }
  storage.saveBotChips(42_000, 'table');
  check('a good bank saves', storage.loadBotChips().player, 42_000);
  let events = 0;
  const on = () => { events++; };
  window.addEventListener('poker-chips-changed', on);
  for (const bad of [NaN, Infinity, -1, undefined, 'abc']) storage.saveBotChips(bad, 'table');
  window.removeEventListener('poker-chips-changed', on);
  check('NaN, Infinity, negative, undefined and words are refused', storage.loadBotChips().player, 42_000);
  check('…and tell nobody', events, 0);
  storage.saveBotChips(1000.6, 'table');
  check('a fraction saves rounded down', storage.loadBotChips().player, 1000);
}

console.log('\nsaveBotChips moves an outside change to the saved table\'s reserve');
{
  freshTab();
  storage.saveBotChips(1_000_000, 'table');            // reserve 700,000 + stack 300,000
  storage.saveResume('bots', cashNote(700_000, { heroChips: 300_000 }));
  storage.saveBotChips(950_000, 'shop');               // a 50,000 item from the reserve
  check('the shop\'s spend comes off the table note\'s reserve', storage.loadResume('bots').reserve, 650_000);
  storage.saveBotChips(1_050_000, 'other');            // free chips
  check('free chips land in the reserve', storage.loadResume('bots').reserve, 750_000);
  storage.saveBotChips(900_000, 'table');              // the table's own save (it lost 150,000)
  check('the table\'s own saves leave the note to the table', storage.loadResume('bots').reserve, 750_000);

  storage.saveResume('bots', sngNote());
  storage.saveBotChips(800_000, 'shop');
  check('a Sit & Go note keeps its reserve (the bank is all reserve there)', storage.loadResume('bots').reserve, 900_000);

  storage.clearResume('bots');
  storage.saveBotChips(1_000_000, 'table');
  storage.saveResume('bots-over', { sng: null, playerChips: 600_000, reserve: 400_000 });
  storage.saveBotChips(980_000, 'shop');
  check('a cleared table on screen: the spend comes off its reserve', storage.loadResume('bots-over').reserve, 380_000);
  check('…its stack stays', storage.loadResume('bots-over').playerChips, 600_000);
}

console.log('\nclearBotsResume');
{
  freshTab();
  for (const k of storage.BOTS_RESUME_KEYS) storage.saveResume(k, { x: 1 });
  storage.saveResume('trainer', { spot: 1 });
  storage.clearBotsResume();
  check('every Bots note is gone', storage.BOTS_RESUME_KEYS.map(k => storage.loadResume(k)), [null, null, null]);
  check('other screens\' notes stay', storage.loadResume('trainer'), { spot: 1 });
}

// ── The shop's spendable chips ───────────────────────────────────────────────
console.log('\nspendableChips (A4)');
{
  freshTab();
  setReserveReader(null);
  check('no table anywhere: the whole bank', spendableChips(1_000_000), 1_000_000);
  storage.saveResume('bots', cashNote(250_000));
  check('Bots screen not open yet, a cash table saved in this tab: only its reserve', spendableChips(1_000_000), 250_000);
  check('never more than the bank', spendableChips(100_000), 100_000);
  storage.saveResume('bots', sngNote());
  check('a saved Sit & Go: the whole bank', spendableChips(1_000_000), 1_000_000);
  storage.clearResume('bots');
  storage.saveResume('bots-over', { sng: null, playerChips: 600_000, reserve: 400_000 });
  check('a cleared table saved: its reserve', spendableChips(1_000_000), 400_000);
  storage.saveResume('bots', cashNote(250_000));
  setReserveReader(() => null);
  check('the Bots screen open at setup says null: the whole bank, notes or not', spendableChips(1_000_000), 1_000_000);
  setReserveReader(() => 123_000);
  check('the Bots screen open at a table: its reserve', spendableChips(1_000_000), 123_000);
  setReserveReader(null);
}

// ── Cloud save replacing the bank (A6) ───────────────────────────────────────
console.log('\napplyCloud forgets the Bots table when the bank changes');
{
  const server = fakeServer();
  const devices = {};
  cloud.setReloadForTests(() => {});
  const wait = (ms) => new Promise(r => setTimeout(r, ms));
  async function boot(name) {
    if (!devices[name]) devices[name] = { store: new MemStorage(), tab: new MemStorage(), client: fakeCloudClient({ server }) };
    const d = devices[name];
    globalThis.localStorage = d.store;
    globalThis.sessionStorage = d.tab;
    cloud.resetCloudForTests();
    cloud.useCloudClientForTests(d.client);
    await cloud.startCloud({ timeoutMs: 500 });
    await wait(20);
    return d;
  }
  async function signIn(email = 'paul@example.com') {
    await cloud.sendSignInLink(email);
    await cloud.verifySignInCode(email, FAKE_CODE);
    await wait(20);
  }
  await boot('A');
  storage.saveBotChips(1_250_000);
  await signIn();
  await boot('B');
  await signIn();                                        // B takes A's save
  check('B has the cloud bank', storage.loadBotChips().player, 1_250_000);

  // B plays on and sends; A's tab still has a table from its old bank.
  storage.saveBotChips(2_000_000, 'table');
  await cloud.push({ now: true });
  devices.A.tab.setItem('poker-trainer-resume-bots', JSON.stringify(cashNote(1_000_000, { heroChips: 250_000 })));
  devices.A.tab.setItem('poker-trainer-resume-bots-hand', JSON.stringify({ handNum: 3 }));
  devices.A.tab.setItem('poker-trainer-resume-bots-over', JSON.stringify({ sng: null, playerChips: 1, reserve: 1 }));
  devices.A.tab.setItem('poker-trainer-resume-trainer', JSON.stringify({ spot: 1 }));
  await boot('A');                                       // loads the newer save before drawing
  check('A loaded the new bank', storage.loadBotChips().player, 2_000_000);
  check('A\'s old Bots table notes are gone', storage.BOTS_RESUME_KEYS.map(k => storage.loadResume(k)), [null, null, null]);
  check('other screens\' notes stay', storage.loadResume('trainer'), { spot: 1 });

  // Same bank in the cloud (another key changed): the table is still good.
  const row = server.rows['user-paul-example-com'];
  row.rev += 1;
  row.data.items.playerName = 'Paul';
  devices.A.tab.setItem('poker-trainer-resume-bots', JSON.stringify(cashNote(1_500_000, { heroChips: 500_000 })));
  await boot('A');
  check('A took the newer save', storage.loadPref('playerName'), 'Paul');
  check('the same bank: A\'s table note stays', storage.loadResume('bots')?.reserve, 1_500_000);
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
