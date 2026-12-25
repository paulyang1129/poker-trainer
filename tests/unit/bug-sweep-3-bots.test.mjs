/**
 * bug-sweep-3-bots.test.mjs — sweep 3 (A1–A7): the Bots bank with two tabs,
 * the hand history's all-in line, Review advice and later board cards, the
 * fold play-out's uncalled bets, Sit & Go hands in the profile, the Sit & Go
 * blinds line, and cloud save between two tabs of one browser.
 *
 *   A1  storage.addBotChips (bank changes written as deltas), platform/botsSeat.js
 *       (one Bots seat per browser: Web Locks, or a localStorage record),
 *       tableChips.spendableChips (another tab's table), cloudSync.applyCloud
 *       (bank epoch), BotPractice wiring (source checks)
 *   A2  HandHistoryPanel: "goes all in for <street total>"
 *   A3  spotAdvisor: later board cards don't change a decision's advice
 *   A4  BotPractice.continueWatching refunds a bot's uncalled bet
 *   A5  playerStats: Sit & Go hands stay out of biggest win and chip totals
 *   A6  BotPractice: Sit & Go blinds in short numbers
 *   A7  cloudSync: two tabs sending at once don't show "another device"
 *
 * Run: node tests/unit/bug-sweep-3-bots.test.mjs
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const G = s => `\x1b[32m${s}\x1b[0m`;
const R = s => `\x1b[31m${s}\x1b[0m`;
let passed = 0, failed = 0;
function check(label, actual, expected) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  if (ok) { passed++; console.log(G('  ✓ ') + label); }
  else    { failed++; console.log(R('  ✗ ') + `${label}\n      expected ${JSON.stringify(expected)}\n      got      ${JSON.stringify(actual)}`); }
}
const ok = (cond, label) => check(label, !!cond, true);
const src = (p) => readFileSync(fileURLToPath(new URL(`../../src/${p}`, import.meta.url)), 'utf8');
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
const { spendableChips, setReserveReader } = await import('../../src/platform/tableChips.js');
const seatMod = '../../src/platform/botsSeat.js';
const seat = await import(seatMod);                    // "this tab" (tableChips uses this one)
const { buyItem, SHOP_ITEMS } = await import('../../src/engine/cosmetics.js');
const { CHIP_PACKAGES, claimPackage } = await import('../../src/engine/chipShop.js');

// The table's side of the delta writes, as BotPractice does it (commitShare).
function table() {
  let share = 0;
  return {
    sit(n) { share = n; },                                 // the bank doesn't change
    commit(stack) { const d = stack - share; share = stack; storage.addBotChips(d, 'table'); },
    reserve: () => Math.max(0, storage.loadBotChips().player - share),
    get share() { return share; },
  };
}

// ── A1: deltas ───────────────────────────────────────────────────────────────
console.log('\nA1 addBotChips');
{
  localStorage.clear();
  storage.saveBotChips(1_000, 'other');
  check('+250 from the saved bank', storage.addBotChips(250, 'table'), 1_250);
  check('−300', storage.addBotChips(-300, 'table'), 950);
  check('never below 0', storage.addBotChips(-5_000, 'table'), 0);
  storage.saveBotChips(1_000, 'other');
  check('0, NaN and words change nothing', [storage.addBotChips(0), storage.addBotChips(NaN), storage.addBotChips('x')], [1_000, 1_000, 1_000]);
  check('a fraction moves by its whole part', storage.addBotChips(10.9, 'table'), 1_010);
  let heard = null;
  const on = (e) => { heard = e.detail; };
  window.addEventListener('poker-chips-changed', on);
  storage.addBotChips(-10, 'table');
  window.removeEventListener('poker-chips-changed', on);
  check('tells the screens, with its source', heard, { player: 1_000, source: 'table' });
}

console.log('\nA1 two tabs, one bank (the findings\' repros)');
{
  // Free item: tab A sits with 500,000 of a 1,000,000 bank; tab B buys a
  // 500,000 item; tab A's next hand writes only what its stack did.
  localStorage.clear(); sessionStorage.clear();
  storage.saveBotChips(1_000_000, 'other');
  const a = table();
  a.sit(500_000);
  const item = SHOP_ITEMS.find(i => i.price === 500_000) || SHOP_ITEMS.find(i => i.price <= 500_000);
  const bank = storage.loadBotChips().player;
  const done = buyItem(bank, bank - 500_000, storage.loadItems(), item.id);   // B may spend only A's reserve
  storage.saveBotChips(done.bank, 'shop'); storage.saveItems(done.collection);
  a.commit(500_000);                                   // A's next hand: +0
  check('the purchase stays paid for (was 1,000,000: a free item)', storage.loadBotChips().player, 1_000_000 - item.price);
  a.commit(520_000);                                   // A wins 20,000
  check('…and A\'s win adds on top', storage.loadBotChips().player, 1_000_000 - item.price + 20_000);
  check('A\'s reserve is the bank less its stack', a.reserve(), 1_000_000 - item.price + 20_000 - 520_000);

  // Free chips lost: tab A pays a 100K Sit & Go entry, tab B claims 100K, A wins 200K.
  storage.saveBotChips(1_000_000, 'other');
  storage.addBotChips(-100_000, 'table');              // startSng
  const claimed = claimPackage(storage.loadBotChips().player, CHIP_PACKAGES[0], {}, Date.now());
  storage.saveBotChips(claimed.bank, 'shop'); storage.saveShopClaims(claimed.claims);
  storage.addBotChips(200_000, 'table');               // payOutSng
  check('a Sit & Go prize adds to free chips claimed meanwhile (was 1,100,000)', storage.loadBotChips().player, 1_000_000 - 100_000 + CHIP_PACKAGES[0].chips + 200_000);

  // Write order no longer matters: two writers' deltas both count.
  storage.saveBotChips(1_000_000, 'other');
  const t1 = table(); t1.sit(300_000);
  t1.commit(250_000);                                  // lost 50,000
  storage.addBotChips(100_000, 'other');               // free chips elsewhere
  t1.commit(400_000);                                  // won 150,000
  check('deltas from both sides add up, whatever the order', storage.loadBotChips().player, 1_000_000 - 50_000 + 100_000 + 150_000);
}

// ── A1: the seat (no Web Locks: the localStorage record) ─────────────────────
console.log('\nA1 botsSeat rules (pure)');
{
  const now = 1_000_000_000;
  check('parseSeat: a good record', seat.parseSeat(JSON.stringify({ tab: 'x', ts: 5, share: 300.7 })), { tab: 'x', ts: 5, share: 300 });
  check('parseSeat: junk is no record', [null, 'nope', '{}', '{"tab":3}', '[]'].map(seat.parseSeat), [null, null, null, null, null]);
  check('parseSeat: a bad share is 0', seat.parseSeat({ tab: 'x', ts: 1, share: -4 }).share, 0);
  const rec = { tab: 'other', ts: now - 1000, share: 400 };
  check('another tab\'s fresh record: held there', seat.heldElsewhere(rec, 'me', now), true);
  check('my own record: not elsewhere', seat.heldElsewhere({ ...rec, tab: 'me' }, 'me', now), false);
  check('a record older than 90 s is free (no locks)', seat.heldElsewhere({ ...rec, ts: now - seat.STALE_MS - 1 }, 'me', now), false);
  check('…but 60 s (a throttled background tab) still holds', seat.heldElsewhere({ ...rec, ts: now - 60_000 }, 'me', now), true);
  check('with locks the record is trusted, however old', seat.heldElsewhere({ ...rec, ts: 0 }, 'me', now, { trustRecord: true }), true);
  check('otherTableShare: the other tab\'s share', seat.otherTableShare(rec, 'me', now), 400);
  check('otherTableShare: none for my own or no record', [seat.otherTableShare({ ...rec, tab: 'me' }, 'me', now), seat.otherTableShare(null, 'me', now)], [0, 0]);
}

console.log('\nA1 one seat per browser, without Web Locks');
{
  localStorage.clear();
  noLocks();
  const A = await import(`${seatMod}?tab=a1`);
  const B = await import(`${seatMod}?tab=b1`);
  ok(A.TAB_ID !== B.TAB_ID, 'each page load has its own id');
  let lostA = 0;
  check('tab A sits', await A.claimSeat({ lost: () => { lostA++; } }), true);
  A.writeSeatShare(250_000);
  check('the record names A and its share', seat.parseSeat(localStorage.getItem(seat.SEAT_KEY)), { tab: A.TAB_ID, ts: seat.parseSeat(localStorage.getItem(seat.SEAT_KEY)).ts, share: 250_000 });
  check('tab B can\'t (the table is open in another tab)', await B.claimSeat({}), false);
  check('B didn\'t touch A\'s record', seat.parseSeat(localStorage.getItem(seat.SEAT_KEY)).tab, A.TAB_ID);
  check('A sitting again is a no-op yes', await A.claimSeat({}), true);
  // Play here instead: B steals. A hears it from the storage event.
  check('B takes the seat over', await B.claimSeat({ steal: true }), true);
  const ev = Object.assign(new Event('storage'), { key: seat.SEAT_KEY, newValue: localStorage.getItem(seat.SEAT_KEY) });
  B.releaseSeat();                                     // B lets it go at once (setup screen)
  window.dispatchEvent(ev);
  check('A is told it lost the seat (once)', lostA, 1);
  check('A no longer holds it', A.holdsSeat(), false);
  check('B let go: the record is gone', localStorage.getItem(seat.SEAT_KEY), null);
  check('A\'s writes after losing don\'t bring a record back', (A.writeSeatShare(9), localStorage.getItem(seat.SEAT_KEY)), null);
  // A record left by a page that crashed is free after 90 s.
  localStorage.setItem(seat.SEAT_KEY, JSON.stringify({ tab: 'crashed', ts: Date.now() - seat.STALE_MS - 5, share: 1 }));
  check('a stale record doesn\'t keep the seat', await A.claimSeat({}), true);
  A.releaseSeat();
  localStorage.setItem(seat.SEAT_KEY, JSON.stringify({ tab: 'crashed', ts: Date.now() - seat.STALE_MS - 5, share: 1 }));
  await A.clearStaleSeat();
  check('clearStaleSeat removes it', localStorage.getItem(seat.SEAT_KEY), null);
}

// ── A1: the seat with Web Locks (a stand-in lock manager) ────────────────────
function fakeLocks() {
  const held = new Map();     // name → { reject }
  const queue = new Map();    // name → [grant]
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

console.log('\nA1 one seat per browser, with Web Locks');
{
  localStorage.clear();
  const locks = fakeLocks();
  setLocks(locks);
  const A = await import(`${seatMod}?tab=a2`);
  const B = await import(`${seatMod}?tab=b2`);
  let lostA = 0;
  check('tab A sits', await A.claimSeat({ lost: () => { lostA++; } }), true);
  ok(locks.held.has('poker-trainer-bots-seat'), 'A holds the lock');
  A.writeSeatShare(300_000);
  const t0 = Date.now();
  check('tab B waits, then hears no', await B.claimSeat({ waitMs: 30 }), false);
  ok(Date.now() - t0 >= 25, '…after waiting for a seat being let go');
  // Stand Up just before Play again: the seat comes free while B waits.
  const pending = B.claimSeat({ waitMs: 500 });
  setTimeout(() => A.releaseSeat(), 20);
  check('a seat let go while waiting is taken', await pending, true);
  check('A wasn\'t told it lost anything (it let go)', lostA, 0);
  B.releaseSeat();
  // A takes it back; B steals it (Play here instead).
  check('A sits again', await A.claimSeat({ lost: () => { lostA++; } }), true);
  check('B takes it over', await B.claimSeat({ steal: true }), true);
  await wait(5);
  check('A is told (the lock was stolen)', lostA, 1);
  check('A doesn\'t hold it now', A.holdsSeat(), false);
  B.writeSeatShare(123_000);
  check('B\'s record', seat.parseSeat(localStorage.getItem(seat.SEAT_KEY)).share, 123_000);
  // clearStaleSeat leaves a held seat's record alone…
  await A.clearStaleSeat();
  ok(localStorage.getItem(seat.SEAT_KEY), 'a held seat keeps its record');
  B.releaseSeat();
  await wait(5);
  // …and removes one nobody holds (a tab that crashed).
  localStorage.setItem(seat.SEAT_KEY, JSON.stringify({ tab: 'crashed', ts: Date.now() - 10, share: 5 }));
  await A.clearStaleSeat();
  check('a record with no lock behind it is cleared', localStorage.getItem(seat.SEAT_KEY), null);
  noLocks();
}

// ── A1: the shop in a tab that isn't at the table ────────────────────────────
console.log('\nA1 spendableChips with a table open in another tab');
{
  localStorage.clear(); sessionStorage.clear();
  setReserveReader(null);
  check('no table anywhere: the whole bank', spendableChips(1_000_000), 1_000_000);
  localStorage.setItem(seat.SEAT_KEY, JSON.stringify({ tab: 'other-tab', ts: Date.now(), share: 500_000 }));
  check('another tab\'s table holds 500,000: only the rest (was the whole bank)', spendableChips(1_000_000), 500_000);
  setReserveReader(() => null);
  check('this tab\'s Bots screen at setup says null: still not the other table\'s chips', spendableChips(1_000_000), 500_000);
  setReserveReader(null);
  storage.saveResume('bots', { mode: 'cash', levelId: 'l1', reserve: 200_000, bots: [{ id: 0 }], kind: 'between' });
  check('and a table noted in this tab too: the smaller', spendableChips(1_000_000), 200_000);
  storage.clearResume('bots');
  check('never below 0', spendableChips(400_000), 0);
  localStorage.setItem(seat.SEAT_KEY, JSON.stringify({ tab: seat.TAB_ID, ts: Date.now(), share: 500_000 }));
  check('this tab\'s own record isn\'t another table', spendableChips(1_000_000), 1_000_000);
  localStorage.setItem(seat.SEAT_KEY, JSON.stringify({ tab: 'other-tab', ts: Date.now() - seat.STALE_MS - 1, share: 500_000 }));
  check('a stale record (no locks) counts for nothing', spendableChips(1_000_000), 1_000_000);
  localStorage.removeItem(seat.SEAT_KEY);
}

// ── A1: the screens' side (source checks) ────────────────────────────────────
console.log('\nA1 BotPractice and App wiring');
{
  const bp = src('components/botpractice/BotPractice.jsx');
  ok(!/saveBotChips\(/.test(bp), 'BotPractice never writes the bank as a total');
  ok(!/reserveChipsRef/.test(bp), 'no reserve kept in memory: it is the bank less the table\'s share');
  ok(/const reserveNow = \(\) => Math\.max\(0, loadBotChips\(\)\.player - tableShareRef\.current\)/.test(bp), 'the reserve is read fresh');
  ok(/if \(d\) addBotChips\(d, 'table'\)/.test(bp), 'commitShare writes the change in the stack');
  ok(/const startCash = \(\) => takeSeat\(/.test(bp) && /const startSng = \(again = false\) => takeSeat\(/.test(bp) && /takeSeat\(\(\) => resumeTable\(r\)/.test(bp), 'sitting, a Sit & Go and a reload all take the seat');
  ok(/addBotChips\(-entry, 'table'\)/.test(bp) && /addBotChips\(t\.finish\.prize, 'table'\)/.test(bp), 'a Sit & Go pays its entry and prize as deltas');
  ok(/data-testid="seat-elsewhere"/.test(bp) && /This table is open in another tab/.test(bp) && /data-testid="seat-play-here"/.test(bp) && />\s*Play here instead\s*</.test(bp), 'the "open in another tab" screen with Play here instead');
  ok(/claimSeat\(\{ steal: true \}\)/.test(bp), 'Play here instead takes the seat over');
  ok(/onAgain=\{\(\) => startSng\(true\)\}/.test(bp) && /if \(again === true\) \{ returnToSetup\(\{ keepSeat: true \}\); exitSng\(\); \}/.test(bp), 'Play again keeps the seat it takes (no setup screen in between)');
  ok(/seatLostRef\.current = \(\) => \{[\s\S]{0,200}handleLeave\(\)/.test(bp), 'losing the seat stands up as Stand Up does');
  ok(/e\.key === BANK_EPOCH_KEY/.test(bp), 'a cloud save loaded elsewhere closes the table');
  ok(/const onStorage = \(e\) => \{[\s\S]{0,900}setBankTick\(t => t \+ 1\);\s*rewriteTableNotes\(\);/.test(bp), 'the storage listener works at a table too');
  const app = src('App.jsx');
  ok(/addEventListener\('storage', onStorage\)/.test(app) && /e\.key === BOT_CHIPS_KEY\) setHeaderChips\(loadBotChips\(\)\.player\)/.test(app), 'App: the header bank follows other tabs');
  ok(/e\.key === ITEMS_KEY\) setItems\(loadItems\(\)\)/.test(app), 'App: items bought in another tab show');
  const cs = src('platform/cloudSync.js');
  ok(/clearBotsResume\(\); bumpBankEpoch\(\);/.test(cs), 'applyCloud tells other tabs the bank was replaced');
}

// ── A2: hand history all-in line ─────────────────────────────────────────────
console.log('\nA2 history: all in for the street total');
{
  const panel = src('components/botpractice/HandHistoryPanel.jsx');
  ok(/case 'all-in': return `\$\{name\} \$\{isPlayer \? 'go' : 'goes'\} all in for \$\{fmt\(to \?\? amount\)\}`/.test(panel), 'reads "goes all in for $total", like the replayer');
  ok(!/all-in \(\$\{fmt\(amount\)\}\)/.test(panel), 'the chips-added wording is gone');
}

// ── A3: advice doesn't depend on later board cards ───────────────────────────
console.log('\nA3 spotAdvisor: turn and river typed in later');
{
  const { adviseSpot } = await import('../../src/engine/spotAdvisor.js');
  const { defaultSetup } = await import('../../src/engine/spotBuilder.js');
  const c = (r, s) => ({ rank: r, suit: s });
  const base = {
    ...defaultSetup(2), hero: 'BB', heroCards: [c('Q', 'h'), c('9', 'h')],
    actions: [{ pos: 'BTN', act: 'raise', to: 2.5 }, { pos: 'BB', act: 'call' }, { pos: 'BB', act: 'check' }, { pos: 'BTN', act: 'raise', to: 3 }],
    board: [c('K', 'h'), c('7', 'd'), c('2', 'h'), null, null],
  };
  const sig = (a) => JSON.stringify({ best: a.best, equity: a.equity, options: a.options.map(o => [o.act, o.to, o.value]) });
  const flopOnly = sig(adviseSpot(base, { iterations: 1500 }));
  const later = [[c('3', 'c'), c('4', 's')], [c('5', 'c'), c('6', 's')], [c('J', 'c'), c('8', 's')]]
    .map(([t, r]) => sig(adviseSpot({ ...base, board: [...base.board.slice(0, 3), t, r] }, { iterations: 1500 })));
  check('the flop decision gets the same advice with any turn and river entered', later.every(s => s === flopOnly), true);
  const turnSpot = { ...base, actions: [...base.actions, { pos: 'BB', act: 'call' }, { pos: 'BB', act: 'check' }, { pos: 'BTN', act: 'raise', to: 6 }] };
  const tA = sig(adviseSpot({ ...turnSpot, board: [...base.board.slice(0, 3), c('3', 'c'), null] }, { iterations: 1500 }));
  const tB = sig(adviseSpot({ ...turnSpot, board: [...base.board.slice(0, 3), c('3', 'c'), c('J', 's')] }, { iterations: 1500 }));
  check('a turn decision ignores the river entered later', tA, tB);
  const tC = sig(adviseSpot({ ...turnSpot, board: [...base.board.slice(0, 3), c('J', 'c'), null] }, { iterations: 1500 }));
  ok(tC !== tA, 'a different turn card is a different spot');
}

// ── A4: the fold play-out refunds an uncalled bot bet ────────────────────────
console.log('\nA4 continueWatching');
{
  const bp = src('components/botpractice/BotPractice.jsx');
  const body = bp.slice(bp.indexOf('const continueWatching = ('), bp.indexOf('// ── dealHand'));
  ok(/const back = refundBotUncalled\(playerBetNow, curBots\);\s*curBots = back\.bots;\s*potNow -= back\.refunded;/.test(body), 'the round\'s uncalled bot bet goes back before the next street or the end');
  ok(body.indexOf('refundBotUncalled') < body.indexOf('doEndHand('), '…before the hand ends too');
  const { refundBotUncalled } = await import('../../src/engine/bettingRound.js');
  const bots = [
    { id: 0, chips: 90_000, streetBet: 10_000, folded: false },   // bets 10k
    { id: 1, chips: 0, streetBet: 4_000, folded: false },         // calls all in for 4k
    { id: 2, chips: 50_000, streetBet: 0, folded: true },
  ];
  const back = refundBotUncalled(0, bots);
  check('A\'s 6k over B\'s all-in comes back', [back.refunded, back.bots[0].chips, back.bots[0].streetBet], [6_000, 96_000, 4_000]);
  check('a second pass changes nothing (a reload brings the play-out back)', refundBotUncalled(0, back.bots).refunded, 0);
}

// ── A5: Sit & Go hands in the profile ────────────────────────────────────────
console.log('\nA5 playerStats: tournament chips');
{
  const { addHand, emptyPlayerStats, botsHandSummary } = await import('../../src/engine/playerStats.js');
  const rec = (mode, net) => ({
    mode, blinds: { sb: 25, bb: 50 }, result: { playerNet: net, won: net > 0 },
    players: [{ id: 'player' }, { id: '0', foldedOn: 'preflop' }],
    actions: [{ actor: 'player', action: 'raise', amount: 150, street: 'preflop' }, { actor: '0', action: 'fold', amount: 0, street: 'preflop' }],
  });
  const sng = botsHandSummary(rec('sng', 3_000));
  check('a Sit & Go hand\'s summary says so', sng.tournament, true);
  check('a cash hand\'s doesn\'t', botsHandSummary(rec('cash', 3_000)).tournament, undefined);
  check('an old record (no mode) counts as cash', botsHandSummary(rec(undefined, 3_000)).tournament, undefined);
  let s = addHand(emptyPlayerStats(), 'bots', sng);
  const b = s.modes.bots;
  check('a Sit & Go win: no biggest win, no chip net (was $3,000)', [b.biggestWin, b.net], [0, 0]);
  check('…but it counts as a hand won, in big blinds, with its play', [b.hands, b.handsWon, b.netBB, b.vpip, b.pfr], [1, 1, 60, 1, 1]);
  s = addHand(s, 'bots', botsHandSummary(rec('cash', 1_200)));
  check('a cash win still counts', [s.modes.bots.biggestWin, s.modes.bots.net], [1_200, 1_200]);
  const bp = src('components/botpractice/BotPractice.jsx');
  ok(/handRecordRef\.current\.mode = sngRef\.current \? 'sng' : 'cash'/.test(bp), 'BotPractice marks each hand cash or Sit & Go');
}

// ── A6: Sit & Go blinds line ─────────────────────────────────────────────────
console.log('\nA6 Sit & Go blinds in short numbers');
{
  // buyIn.js imports the storage module without its extension (Vite): take the
  // function itself from its source.
  const fnSrc = src('components/botpractice/buyIn.js').match(/export function shortChips\(n\) \{[\s\S]*?\n\}/)[0].replace('export ', '');
  const shortChips = new Function(`${fnSrc}; return shortChips;`)();
  const { SNG_BLINDS } = await import('../../src/engine/sitAndGo.js');
  const longest = Math.max(...SNG_BLINDS.map(([sb, bb]) => `Blinds ${shortChips(sb)}/${shortChips(bb)} · up in 10`.length),
    `Blinds ${shortChips(20_000)}/${shortChips(40_000)} · up in 10`.length);
  ok(longest <= 26, `the longest line is short (${longest} characters; "Blinds 20,000/40,000 · up in 10" was 31)`);
  check('early levels read as before', `${shortChips(25)}/${shortChips(50)}`, '25/50');
  check('late levels shorten', [`${shortChips(1500)}/${shortChips(3000)}`, `${shortChips(5000)}/${shortChips(10000)}`], ['1.5K/3K', '5K/10K']);
  const bp = src('components/botpractice/BotPractice.jsx');
  ok(/Blinds \{shortChips\(smallBlind\)\}\/\{shortChips\(bigBlind\)\}/.test(bp), 'the table\'s top row uses them');
}

// ── A7: two tabs sending the save at once ────────────────────────────────────
console.log('\nA7 cloud save: two tabs of one browser');
{
  const { fakeCloudClient, fakeServer, FAKE_CODE } = await import('../../src/platform/cloudFake.js');
  const server = fakeServer();
  localStorage.clear(); sessionStorage.clear();
  noLocks();
  const tabA = await import('../../src/platform/cloudSync.js?tab=a');
  const tabB = await import('../../src/platform/cloudSync.js?tab=b');
  for (const t of [tabA, tabB]) { t.setReloadForTests(() => {}); t.resetCloudForTests(); t.useCloudClientForTests(fakeCloudClient({ server })); }
  storage.saveBotChips(1_250_000);
  await tabA.startCloud({ timeoutMs: 300 });
  await tabA.sendSignInLink('paul@example.com');
  await tabA.verifySignInCode('paul@example.com', FAKE_CODE);
  await wait(20);
  await tabB.startCloud({ timeoutMs: 300 });
  await tabB.sendSignInLink('paul@example.com');
  await tabB.verifySignInCode('paul@example.com', FAKE_CODE);
  await wait(20);
  check('both tabs are linked', [tabA.cloudState().status, tabB.cloudState().status], ['synced', 'synced']);
  const row = () => server.rows['user-paul-example-com'];
  const rev0 = row().rev;
  // A change both tabs hear (one localStorage), sent by both at the same moment.
  storage.saveBotChips(1_300_000, 'table');
  await Promise.all([tabA.push({ now: true }), tabB.push({ now: true })]);
  check('neither tab says another device saved newer progress', [tabA.cloudState().status, tabB.cloudState().status], ['synced', 'synced']);
  check('the cloud has the change', JSON.parse(row().data.items['poker-trainer-botpractice-chips']).player, 1_300_000);
  check('…once (one new revision)', row().rev, rev0 + 1);
  check('this browser matches it', storage.loadCloudMeta().rev, row().rev);

  // Another real device still gets asked about.
  row().rev += 1;
  row().data.items['poker-trainer-botpractice-chips'] = JSON.stringify({ player: 2_000_000 });
  storage.saveBotChips(1_310_000, 'table');
  await tabA.push({ now: true });
  check('a save from another device: the player is asked', tabA.cloudState().status, 'newer');

  const cs = src('platform/cloudSync.js');
  ok(/pushing = withPushLock\(/.test(cs), 'sends take a lock so tabs send one at a time');
  // The cloud-save test's other tab-scoped instances get their timers cleared.
  for (const t of [tabA, tabB]) t.resetCloudForTests();
}

if (realNavigator) Object.defineProperty(globalThis, 'navigator', realNavigator);
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
