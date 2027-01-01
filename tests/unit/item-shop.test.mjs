/**
 * item-shop.test.mjs — the item shop (src/engine/cosmetics.js): buying with
 * play chips, what you wear, saved data that is old or damaged, what a Friends
 * table keeps of a look (friendTable.js), how a look travels from a guest to
 * everyone at the table (friendSession.js), and that the shop only spends chips
 * that aren't at a Bots table (platform/tableChips.js).
 *
 * Run: node tests/unit/item-shop.test.mjs
 */
import assert from 'node:assert/strict';
import {
  SHOP_ITEMS, ITEM_KINDS, itemById, itemsOfKind, buyItem, equipItem, lookOf, cleanLook, normalizeCollection,
  emptyCollection, titleOf, sameLook, unlockAllItems,
} from '../../src/engine/cosmetics.js';
import { createFriendTable, sitDown, setLook, viewFor, cleanHandoffTable, tableForHandoff, addBot } from '../../src/engine/friendTable.js';
import { HostSession, GuestSession } from '../../src/components/friends/friendSession.js';
import { setReserveReader, spendableChips } from '../../src/platform/tableChips.js';
import { SYNCED_KEYS } from '../../src/engine/cloudSave.js';
import { readFileSync } from 'node:fs';
import { CARD_DESIGNS } from '../../src/ui/cardDesigns.js';

let passed = 0;
async function test(name, fn) {
  try { await fn(); passed++; console.log(`  ✓ ${name}`); }
  catch (e) { console.error(`  ✗ ${name}\n${e.stack}`); process.exit(1); }
}

await test('catalog: unique ids, every kind stocked, whole-chip prices, cheapest first', () => {
  assert.equal(new Set(SHOP_ITEMS.map(i => i.id)).size, SHOP_ITEMS.length);
  for (const k of ITEM_KINDS) {
    const list = itemsOfKind(k.id);
    assert.ok(list.length >= 5, `${k.id} has items`);
    assert.ok(list.every(i => i.id.startsWith(`${k.id}-`)), 'ids start with their kind');
    assert.deepEqual(list.map(i => i.price), [...list.map(i => i.price)].sort((a, b) => a - b), 'sorted by price');
  }
  assert.ok(SHOP_ITEMS.every(i => Number.isInteger(i.price) && i.price > 0 && i.name));
  // Something for a fresh 1M bank, and something to aim for past the top level buy-in.
  assert.ok(SHOP_ITEMS.some(i => i.price <= 150_000));
  assert.ok(SHOP_ITEMS.some(i => i.price >= 40_000_000));
});

await test('every item has art (frames, table items, felts in Cosmetics.jsx; card designs in ui/cardDesigns.js)', () => {
  const src = readFileSync(new URL('../../src/components/shared/Cosmetics.jsx', import.meta.url), 'utf8')
    + readFileSync(new URL('../../src/ui/cardDesigns.js', import.meta.url), 'utf8');
  for (const i of SHOP_ITEMS.filter(x => x.kind !== 'title')) assert.ok(src.includes(`'${i.id}'`), `${i.id} drawn`);
  assert.deepEqual(ITEM_KINDS.map(k => k.id), ['frame', 'title', 'table', 'cards', 'felt']);
});

await test('a bigger shop: at least 7 of every kind, a few under 200K and goals past 50M', () => {
  for (const k of ITEM_KINDS) assert.ok(itemsOfKind(k.id).length >= 7, `${k.id}: ${itemsOfKind(k.id).length} items`);
  assert.ok(SHOP_ITEMS.length >= 70, `${SHOP_ITEMS.length} items`);
  assert.ok(SHOP_ITEMS.filter(i => i.price <= 200_000).length >= 5, 'cheap items for a new bank');
  assert.ok(SHOP_ITEMS.some(i => i.price >= 75_000_000), 'something to aim for');
  // No two items of a kind share a name.
  for (const k of ITEM_KINDS) {
    const names = itemsOfKind(k.id).map(i => i.name);
    assert.equal(new Set(names).size, names.length, `${k.id} names unique`);
  }
});

await test('card decks and felts cost more than frames and table items (Dec 25)', () => {
  const cheapest = (k) => Math.min(...itemsOfKind(k).map(i => i.price));
  const dearest = (k) => Math.max(...itemsOfKind(k).map(i => i.price));
  for (const k of ['cards', 'felt']) {
    assert.ok(cheapest(k) >= 500_000, `${k} start at 500K or more`);
    assert.ok(cheapest(k) > cheapest('frame') && cheapest(k) > cheapest('table'), `${k} start above frames and table items`);
    assert.ok(dearest(k) >= 75_000_000, `${k} top out at 75M or more`);
  }
  // Items bought at the old prices stay yours and stay worn: a collection
  // keeps item ids, never what was paid.
  const old = { owned: ['cards-crimson', 'felt-blue'], equipped: { cards: 'cards-crimson', felt: 'felt-blue' } };
  assert.deepEqual(normalizeCollection(old), old);
  assert.deepEqual(lookOf(old), { cards: 'cards-crimson', felt: 'felt-blue' });
  assert.equal(buyItem(10_000_000, 10_000_000, old, 'cards-crimson').error, 'owned');
});

await test('a table felt is worn like any item, travels in the look and draws on every table', async () => {
  let c = buyItem(1_000_000, 1_000_000, emptyCollection(), 'felt-blue').collection;
  assert.deepEqual(lookOf(c), { felt: 'felt-blue' });
  c = equipItem(c, 'felt', null);
  assert.deepEqual(lookOf(c), {});
  assert.deepEqual(cleanLook({ felt: 'felt-red', cards: 'felt-red' }), { felt: 'felt-red' });
  // Every felt has its colors, and the table reads the worn felt.
  const cos = readFileSync(new URL('../../src/components/shared/Cosmetics.jsx', import.meta.url), 'utf8');
  for (const i of itemsOfKind('felt')) assert.match(cos, new RegExp(`'${i.id}':\\s*\\{\\s*\\n?\\s*colors: \\['#[0-9a-f]{6}'`), `${i.id} colors`);
  const table = readFileSync(new URL('../../src/components/shared/PokerTable.jsx', import.meta.url), 'utf8');
  assert.match(table, /feltStyle\(feltId\)/);
  const { getFeltDesign, setFeltDesign, subscribeFeltDesign } = await import('../../src/ui/feltDesign.js');
  let calls = 0;
  const off = subscribeFeltDesign(() => calls++);
  setFeltDesign('felt-teal'); setFeltDesign('felt-teal');
  assert.equal(getFeltDesign(), 'felt-teal');
  setFeltDesign(undefined);
  assert.equal(getFeltDesign(), null);
  assert.equal(calls, 2, 'only real changes tell the tables');
  off();
});

await test('felts with designs: at least 6, priced above the plain ones they sit beside, faint enough to read cards on', () => {
  const cos = readFileSync(new URL('../../src/components/shared/Cosmetics.jsx', import.meta.url), 'utf8');
  const start = cos.indexOf('export const FELT_DESIGNS');
  const body = cos.slice(start, cos.indexOf('\n};', start));
  const patterned = itemsOfKind('felt').filter(i => new RegExp(`'${i.id}':\\s*\\{[^}]*\\n\\s*pattern:`).test(body));
  assert.ok(patterned.length >= 6, `${patterned.length} patterned felts`);
  assert.ok(patterned.every(i => i.price >= 3_000_000), 'designed felts from 3M');
  // Every white or gold line in a pattern is under 10% opaque (the nebulas and
  // stars of Galaxy aside, which are soft blurs or single dots).
  const alphas = [...body.slice(0, body.indexOf("'felt-galaxy'")).matchAll(/rgba\((?:255,255,255|250,204,21|220,38,38),([0-9.]+)\)/g)].map(m => Number(m[1]));
  assert.ok(alphas.length > 5 && alphas.every(a => a < 0.13), `pattern alphas ${alphas}`);
});

// WCAG contrast ratio between two #rrggbb colors.
function contrast(a, b) {
  const lum = (hex) => {
    const [r, g, b2] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255)
      .map(c => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b2;
  };
  const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m);
  return (x + 0.05) / (y + 0.05);
}

await test('every card design reads clearly: rank ink at least 4.5:1 against the face, everywhere on it', () => {
  const ids = itemsOfKind('cards').map(i => i.id);
  assert.ok(ids.length >= 20, `${ids.length} card designs`);
  for (const id of ids) {
    const d = CARD_DESIGNS[id];
    assert.ok(d?.face && d?.back, `${id} has a face and a back`);
    const bgs = d.face.bg.match(/#[0-9a-f]{6}/gi);
    assert.ok(bgs?.length, `${id} face background is solid colors`);
    const inks = d.face.ink ? Object.values(d.face.ink) : [d.face.red, d.face.black];
    for (const ink of inks) for (const bg of bgs) {
      const c = contrast(ink, bg);
      assert.ok(c >= 4.5, `${id}: ink ${ink} on ${bg} is only ${c.toFixed(2)}:1`);
    }
    // No pattern, image or glow on a face, only a flat fill or a two-color gradient.
    assert.ok(!/radial|repeating|url\(/.test(d.face.bg), `${id} face stays plain`);
  }
});

await test('scenic felts in the style of Galaxy: at least 7 more, soft glows and small lights, dark in the middle', () => {
  const cos = readFileSync(new URL('../../src/components/shared/Cosmetics.jsx', import.meta.url), 'utf8');
  const start = cos.indexOf("'felt-galaxy'");
  const after = cos.slice(start, cos.indexOf('\n};', start));
  const scenic = itemsOfKind('felt').filter(i => i.id !== 'felt-galaxy' && after.includes(`'${i.id}'`));
  assert.ok(scenic.length >= 7, `${scenic.length} scenic felts`);
  assert.ok(scenic.every(i => i.price >= 15_000_000), 'scenic felts from 15M');
  for (const i of scenic) {
    const block = after.slice(after.indexOf(`'${i.id}'`));
    const own = block.slice(0, block.indexOf('\n  },') + 4);
    assert.ok((own.match(/radial-gradient\(ellipse/g) || []).length >= 1, `${i.id} has a soft glow`);
    assert.ok(/size:/.test(own), `${i.id} has small lights`);
    // The glows sit away from the middle (where the board is) or stay faint there.
    for (const m of own.matchAll(/ellipse [0-9]+% [0-9]+% at ([0-9]+)% ([0-9]+)%, rgba\([0-9,]+,([0-9.]+)\)/g)) {
      const [x, y, a] = [Number(m[1]), Number(m[2]), Number(m[3])];
      const central = Math.abs(x - 50) < 20 && Math.abs(y - 50) < 20;
      assert.ok(a <= 0.4 && (!central || a <= 0.12), `${i.id}: glow at ${x}% ${y}% is ${a}`);
    }
  }
});

await test('the shop button at the table is grey, not gold', () => {
  const css = readFileSync(new URL('../../src/index.css', import.meta.url), 'utf8');
  const rule = css.slice(css.indexOf('.seat-shop-btn {'), css.indexOf('}', css.indexOf('.seat-shop-btn {')));
  assert.match(rule, /background: #6b7280;/);
  const bag = readFileSync(new URL('../../src/components/shared/SeatShop.jsx', import.meta.url), 'utf8');
  assert.ok(!/#fde68a|#78350f|#f59e0b|#b45309/.test(rule + bag), 'no gold left on the button');
});

await test('a card design is worn like any item and travels in the look', () => {
  let c = buyItem(3_000_000, 3_000_000, emptyCollection(), 'cards-four-color').collection;
  assert.deepEqual(lookOf(c), { cards: 'cards-four-color' });
  c = buyItem(1_000_000, 1_000_000, c, 'cards-crimson').collection;
  assert.equal(lookOf(c).cards, 'cards-crimson', 'one design at a time: the new one goes on');
  assert.deepEqual(cleanLook({ cards: 'cards-neon', frame: 'cards-neon' }), { cards: 'cards-neon' });
});

await test('buying takes the price from the bank and puts the item on', () => {
  const r = buyItem(1_000_000, 1_000_000, emptyCollection(), 'frame-gold');
  assert.equal(r.bank, 500_000);
  assert.deepEqual(r.collection.owned, ['frame-gold']);
  assert.equal(r.collection.equipped.frame, 'frame-gold');
  const r2 = buyItem(r.bank, r.bank, r.collection, 'title-grinder');
  assert.equal(r2.bank, 400_000);
  assert.deepEqual(lookOf(r2.collection), { frame: 'frame-gold', title: 'title-grinder' });
  assert.equal(titleOf(lookOf(r2.collection)), 'Grinder');
});

await test('no buying twice, nothing unknown, never past what you can spend', () => {
  const have = buyItem(1_000_000, 1_000_000, emptyCollection(), 'frame-gold').collection;
  assert.deepEqual(buyItem(5_000_000, 5_000_000, have, 'frame-gold'), { error: 'owned' });
  assert.deepEqual(buyItem(5_000_000, 5_000_000, have, 'frame-made-up'), { error: 'unknown' });
  assert.deepEqual(buyItem(499_999, 499_999, emptyCollection(), 'frame-gold'), { error: 'short' });
  assert.equal(buyItem(500_000, 500_000, emptyCollection(), 'frame-gold').bank, 0, 'the exact price is enough');
  // 3M in the bank but 2.5M of it on a Bots table: only 500K to spend.
  assert.deepEqual(buyItem(3_000_000, 500_000, emptyCollection(), 'frame-ruby'), { error: 'short' });
  assert.equal(buyItem(3_000_000, 500_000, emptyCollection(), 'frame-gold').bank, 2_500_000);
  // Spendable can't be more than the bank, whatever it says.
  assert.deepEqual(buyItem(100_000, 9e9, emptyCollection(), 'frame-gold'), { error: 'short' });
  assert.deepEqual(buyItem(0, NaN, emptyCollection(), 'title-grinder'), { error: 'short' });
});

await test('wear and take off: only items you own, one of each kind', () => {
  let c = buyItem(10_000_000, 10_000_000, emptyCollection(), 'table-coffee').collection;
  c = buyItem(10_000_000, 10_000_000, c, 'table-coin').collection;
  assert.equal(c.equipped.table, 'table-coin', 'the newest buy goes on');
  c = equipItem(c, 'table', 'table-coffee');
  assert.equal(c.equipped.table, 'table-coffee');
  assert.equal(equipItem(c, 'table', 'table-crown').equipped.table, 'table-coffee', 'not owned: no change');
  assert.equal(equipItem(c, 'frame', 'table-coin').equipped.frame, undefined, 'wrong kind: no change');
  c = equipItem(c, 'table', null);
  assert.equal(c.equipped.table, undefined);
  assert.deepEqual(c.owned, ['table-coffee', 'table-coin'], 'taking off keeps it');
  assert.deepEqual(lookOf(c), {});
});

await test('saved data that is old or damaged comes back clean', () => {
  assert.deepEqual(normalizeCollection(null), emptyCollection());
  assert.deepEqual(normalizeCollection('x'), emptyCollection());
  assert.deepEqual(normalizeCollection({ owned: 'frame-gold' }), emptyCollection());
  const c = normalizeCollection({
    owned: ['frame-gold', 'frame-gold', 'gone-item', 42, 'title-shark'],
    equipped: { frame: 'frame-gold', title: 'title-legend', table: 'frame-gold', hat: 'x' },
  });
  assert.deepEqual(c, { owned: ['frame-gold', 'title-shark'], equipped: { frame: 'frame-gold' } });
});

await test('a look from the network keeps only known items of the right kind', () => {
  assert.deepEqual(cleanLook({ frame: 'frame-neon', title: 'frame-neon', table: '<script>', extra: 1 }), { frame: 'frame-neon' });
  assert.deepEqual(cleanLook(null), {});
  assert.deepEqual(cleanLook(['frame-neon']), {});
  assert.ok(sameLook({}, { frame: undefined }));
  assert.ok(!sameLook({ frame: 'frame-gold' }, {}));
});

await test('items are cloud-saved with the rest of your progress', () => {
  assert.ok(SYNCED_KEYS.includes('poker-trainer-items'));
});

await test('Friends table: a seat keeps its look, everyone sees it, a handoff carries it', () => {
  let t = createFriendTable({ bigBlind: 100, startingStack: 10_000 });
  t = sitDown(t, 0, { playerId: 'H', name: 'Host', avatar: 'fox', look: { frame: 'frame-gold', table: 'table-crown', junk: 'x' } });
  t = sitDown(t, 3, { playerId: 'A', name: 'Ann', avatar: 'owl' });
  t = addBot(t, 5, { playerId: 'bot-1', name: 'Bot', avatar: 'robot' });
  assert.deepEqual(t.seats[0].look, { frame: 'frame-gold', table: 'table-crown' });
  assert.deepEqual(t.seats[3].look, {});
  const v = viewFor(t, 'A');
  assert.deepEqual(v.seats[0].look, { frame: 'frame-gold', table: 'table-crown' }, 'others see it');
  t = setLook(t, 'A', { title: 'title-shark' });
  assert.equal(titleOf(viewFor(t, 'H').seats[3].look), 'Shark');
  assert.equal(setLook(t, 'A', { title: 'title-shark' }), t, 'same look: same state');
  assert.equal(setLook(t, 'nobody', { title: 'title-shark' }), t, 'not seated: no change');
  assert.equal(setLook(t, 'bot-1', { frame: 'frame-gold' }), t, 'bots wear nothing');
  const back = cleanHandoffTable(JSON.parse(JSON.stringify(tableForHandoff(t, 'H'))));
  assert.deepEqual(back.seats[0].look, { frame: 'frame-gold', table: 'table-crown' });
  assert.deepEqual(back.seats[3].look, { title: 'title-shark' });
  const forged = JSON.parse(JSON.stringify(tableForHandoff(t, 'H')));
  forged.seats[3].look = { frame: 'frame-diamond', table: { evil: true } };
  assert.deepEqual(cleanHandoffTable(forged).seats[3].look, { frame: 'frame-diamond' });
});

// A small in-memory network, as in friend-session.test.mjs.
function memoryTransport() {
  let hostLink = null;
  let n = 0;
  const pair = () => {
    const a = { msg: [], close: [] }, b = { msg: [], close: [] };
    const end = (mine, theirs, id) => ({
      id, send: (m) => queueMicrotask(() => theirs.msg.forEach(f => f(JSON.parse(JSON.stringify(m))))),
      onMessage: (f) => mine.msg.push(f), onClose: (f) => mine.close.push(f), close() {},
    });
    const id = `c${n++}`;
    return [end(a, b, id), end(b, a, id)];
  };
  return {
    async host() { hostLink = { cbs: [] }; return { onConnect: (f) => hostLink.cbs.push(f), close() {} }; },
    async join() { const [h, g] = pair(); hostLink.cbs.forEach(f => f(h)); return g; },
  };
}
const tick = (ms = 5) => new Promise(r => setTimeout(r, ms));

await test('Friends session: looks travel with hello and sit, and a change mid-table reaches everyone', async () => {
  const net = memoryTransport();
  const views = { host: null, a: null };
  const host = new HostSession({
    transport: net, me: { playerId: 'H', name: 'Host', avatar: 'fox', look: { frame: 'frame-ruby' } },
    settings: { bigBlind: 100, startingStack: 10_000 }, onView: (v) => { views.host = v; },
  });
  const code = await host.start();
  host.hostDo({ t: 'sit', seat: 0 });
  const a = new GuestSession({ transport: net, code, me: { playerId: 'A', name: 'Ann', avatar: 'owl', look: { table: 'table-coffee', bogus: 1 } }, onView: (v) => { views.a = v; } });
  await a.start(); await tick();
  a.send({ t: 'sit', seat: 2 }); await tick();
  assert.deepEqual(views.a.seats[0].look, { frame: 'frame-ruby' }, 'the guest sees the host\'s frame');
  assert.deepEqual(views.host.seats[2].look, { table: 'table-coffee' }, 'the host sees the guest\'s coffee');
  a.send({ t: 'look', look: { table: 'table-trophy', title: 'title-captain' } }); await tick();
  assert.deepEqual(views.host.seats[2].look, { table: 'table-trophy', title: 'title-captain' });
  host.hostDo({ t: 'look', look: {} }); await tick();
  assert.deepEqual(views.a.seats[0].look, {}, 'the host took the frame off');
  host.stop();
});

await test('the shop spends only chips not on a Bots table', () => {
  assert.equal(spendableChips(2_000_000), 2_000_000, 'no table open: the whole bank');
  let reserve = 300_000;
  setReserveReader(() => reserve);
  assert.equal(spendableChips(2_000_000), 300_000, 'seated: the reserve only');
  reserve = 5_000_000;
  assert.equal(spendableChips(2_000_000), 2_000_000, 'never more than the bank');
  setReserveReader(() => null);
  assert.equal(spendableChips(2_000_000), 2_000_000, 'back at the setup screen');
  setReserveReader(null);
  assert.equal(spendableChips(1), 1);
});

await test('itemById', () => {
  assert.equal(itemById('title-legend').name, 'Felt Legend');
  assert.equal(itemById('nope'), null);
});

await test('the items code makes every item yours, free, and keeps what you wear', () => {
  const before = buyItem(1_000_000, 1_000_000, emptyCollection(), 'frame-gold').collection;
  const c = unlockAllItems(before);
  assert.equal(c.all, true);
  assert.deepEqual([...c.owned].sort(), SHOP_ITEMS.map(i => i.id).sort(), 'every item is owned');
  assert.deepEqual(c.equipped, { frame: 'frame-gold' }, 'what you wear stays on');
  assert.equal(buyItem(0, 0, c, 'felt-galaxy').error, 'owned', 'nothing left to buy, even with no chips');
  const worn = equipItem(c, 'felt', 'felt-galaxy');
  assert.equal(worn.equipped.felt, 'felt-galaxy', 'any item can be worn');
  assert.equal(worn.all, true, 'wearing keeps the unlock');
  // Saved and loaded again (and an item added to the shop later): still all.
  const saved = normalizeCollection(JSON.parse(JSON.stringify({ owned: ['frame-gold'], equipped: {}, all: true })));
  assert.equal(saved.owned.length, SHOP_ITEMS.length);
  assert.equal(normalizeCollection({ owned: [], equipped: {}, all: 'yes' }).owned.length, 0, 'only a real true unlocks');
});

console.log(`\nitem-shop: ${passed} passed`);
