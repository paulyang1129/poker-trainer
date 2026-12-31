/**
 * back-button.test.mjs — ui/backStack.js, the browser Back button for sheets and tabs
 * (second gap review #1). A fake history runs Back asynchronously like a browser.
 *
 * Run: node tests/unit/back-button.test.mjs
 */
import assert from 'node:assert/strict';
import { createBackStack } from '../../src/ui/backStack.js';

let passed = 0, failed = 0;
const tasks = [];
const t = async (name, fn) => {
  try { await fn(); passed++; console.log(`  ok   ${name}`); }
  catch (e) { failed++; console.log(`  FAIL ${name}\n       ${e.stack?.split('\n').slice(0, 3).join('\n       ')}`); }
};

// A browser-like history: pushState/replaceState are at once, back/go are queued
// and fire popstate when run (settle()).
function fakeWindow() {
  const entries = [{ state: null }];
  let at = 0;
  const handlers = new Set();
  const queue = [];
  const fire = () => { for (const h of [...handlers]) h({ state: entries[at].state }); };
  const history = {
    get state() { return entries[at].state; },
    get length() { return entries.length; },
    pushState(state) { entries.splice(at + 1); entries.push({ state: structuredClone(state) }); at++; },
    replaceState(state) { entries[at] = { state: structuredClone(state) }; },
    back() { queue.push(-1); },
    go(n) { queue.push(n); },
  };
  return {
    history,
    addEventListener: (k, h) => { if (k === 'popstate') handlers.add(h); },
    removeEventListener: (k, h) => { if (k === 'popstate') handlers.delete(h); },
    // The user's Back button: queued like history.back().
    pressBack() { queue.push(-1); },
    settle() {
      let n = 0;
      while (queue.length && n++ < 50) {
        const d = queue.shift();
        const to = at + d;
        if (to < 0 || to >= entries.length) continue;
        at = to; fire();
      }
    },
    get at() { return at; },
    get size() { return entries.length; },
  };
}

console.log('\nSheets');
await t('Back closes the top sheet only, and the page stays', () => {
  const w = fakeWindow(); const s = createBackStack(w);
  const closed = [];
  s.push(() => closed.push('help'));
  s.push(() => closed.push('settings'));
  assert.equal(w.size, 3);
  w.pressBack(); w.settle();
  assert.deepEqual(closed, ['settings']);
  assert.equal(s.openCount(), 1);
  w.pressBack(); w.settle();
  assert.deepEqual(closed, ['settings', 'help']);
  assert.equal(w.at, 0);
});
await t('closing a sheet with its own button gives its entry back', () => {
  const w = fakeWindow(); const s = createBackStack(w);
  let closed = 0;
  const release = s.push(() => closed++);
  assert.equal(w.at, 1);
  release(); w.settle();
  assert.equal(w.at, 0);
  assert.equal(closed, 0, "its own close isn't called again");
  assert.equal(s.openCount(), 0);
});
await t('a sheet swapped for another right away (back still on its way) keeps one entry', () => {
  const w = fakeWindow(); const s = createBackStack(w);
  const closed = [];
  const r1 = s.push(() => closed.push('help'));
  r1();                         // Help closes…
  s.push(() => closed.push('settings')); // …and Settings opens in the same moment
  w.settle();
  assert.equal(w.at, 1, 'one entry for Settings');
  assert.equal(w.history.state.ptBack > 0, true);
  w.pressBack(); w.settle();
  assert.deepEqual(closed, ['settings']);
  assert.equal(w.at, 0);
});
await t('a sheet closed under another leaves an entry that Back skips', () => {
  const w = fakeWindow(); const s = createBackStack(w);
  const closed = [];
  const r1 = s.push(() => closed.push('panel'));
  s.push(() => closed.push('card'));
  r1();                         // the panel underneath goes away by itself
  w.pressBack(); w.settle();
  assert.deepEqual(closed, ['card']);
  w.pressBack(); w.settle();    // lands on the panel's old entry: skipped on
  assert.equal(w.at, 0);
  assert.deepEqual(closed, ['card']);
});
await t('ids keep growing, so an entry from before a reload is never mistaken for a new sheet', () => {
  const w = fakeWindow(); const s1 = createBackStack(w);
  s1.push(() => {}); const old = w.history.state.ptBack;
  s1.destroy();
  const s2 = createBackStack(w);
  let closed = 0;
  s2.push(() => closed++);
  assert.ok(w.history.state.ptBack > old);
  w.pressBack(); w.settle();
  assert.equal(closed, 1);
  w.pressBack(); w.settle();     // the old entry: nothing open for it, skipped
  assert.equal(w.at, 0);
});

console.log('\nTabs');
await t('Back lands on the last tab entry and tells the listener', () => {
  const w = fakeWindow(); const s = createBackStack(w);
  w.history.replaceState({ ptFloor: true }); w.history.pushState({ ptTab: 'trainer' });
  const seen = [];
  s.listen(st => seen.push(st.ptTab || (st.ptFloor ? 'floor' : '?')));
  s.pushEntry({ ptTab: 'bots' });
  w.pressBack(); w.settle();
  assert.deepEqual(seen, ['trainer']);
  w.pressBack(); w.settle();
  assert.deepEqual(seen, ['trainer', 'floor']);
});
await t('a sheet open on a tab: Back closes the sheet before changing tab', () => {
  const w = fakeWindow(); const s = createBackStack(w);
  w.history.replaceState({ ptTab: 'trainer' });
  s.pushEntry({ ptTab: 'bots' });
  const seen = []; let closed = 0;
  s.listen(st => seen.push(st.ptTab));
  s.push(() => closed++);
  w.pressBack(); w.settle();
  assert.equal(closed, 1); assert.deepEqual(seen, []);
  w.pressBack(); w.settle();
  assert.deepEqual(seen, ['trainer']);
});
await t('a tab change made while a back is on its way waits for it', () => {
  const w = fakeWindow(); const s = createBackStack(w);
  w.history.replaceState({ ptTab: 'trainer' });
  const r = s.push(() => {});
  r();                              // the welcome closes…
  s.pushEntry({ ptTab: 'friends' }); // …and opens Friends
  w.settle();
  assert.equal(w.history.state.ptTab, 'friends');
  assert.equal(w.size, 2);
});

console.log(`\n${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
