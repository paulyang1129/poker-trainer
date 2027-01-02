// Native storage for the app (docs/mobile.md "Native storage"). iOS may clear a
// web view's localStorage when the phone runs low on space, so inside the app
// every saved key is also kept in Capacitor Preferences (UserDefaults on iOS,
// SharedPreferences on Android), which the system never clears.
//
// How it works, so every screen keeps its synchronous localStorage calls:
//   1. Before the app draws, every key in Preferences is loaded into
//      localStorage (Preferences wins: it's the copy iOS can't wipe). Keys only
//      in localStorage (an app that ran before this change) are copied across.
//   2. From then on each write to localStorage (setItem, removeItem, clear) is
//      also sent to Preferences, in order. localStorage goes first, so a full
//      quota still throws to the caller exactly as on the website.
// sessionStorage is left alone. The website never calls this.
//
// Plain functions with the storage and Preferences passed in, so the unit test
// (tests/unit/native-app.test.mjs) runs them with fakes.

// Preferences → { key: value } (a key whose read fails is skipped).
export async function readAllPrefs(prefs) {
  const out = {};
  const { keys = [] } = (await prefs.keys()) || {};
  for (const key of keys) {
    try {
      const { value } = (await prefs.get({ key })) || {};
      if (typeof value === 'string') out[key] = value;
    } catch { /* skip that key */ }
  }
  return out;
}

// Starts the mirror. storage: the localStorage object; proto: the prototype its
// methods live on (Storage.prototype in a browser). Returns { restored, copied,
// flush, stop }: restored = keys loaded from Preferences, copied = keys sent the
// other way, flush() resolves when every queued write has reached Preferences.
export async function startNativeStorage({ prefs, storage, proto }) {
  const orig = { set: proto.setItem, remove: proto.removeItem, clear: proto.clear };
  let chain = Promise.resolve();
  const queue = (fn) => { chain = chain.then(fn).catch(() => { /* next write tries again */ }); return chain; };

  // 1. Preferences → localStorage, then localStorage-only keys → Preferences.
  let saved = {};
  try { saved = await readAllPrefs(prefs); } catch { saved = {}; }
  const restored = [];
  for (const [key, value] of Object.entries(saved)) {
    try {
      if (orig.set && storage.getItem(key) !== value) { orig.set.call(storage, key, value); restored.push(key); }
    } catch { /* full: the screens fall back to defaults for this key */ }
  }
  const copied = [];
  try {
    for (let i = 0; i < storage.length; i++) {
      const key = storage.key(i);
      if (key != null && !(key in saved)) copied.push(key);
    }
  } catch { /* nothing to copy */ }
  for (const key of copied) {
    const value = storage.getItem(key);
    if (value != null) queue(() => prefs.set({ key, value }));
  }

  // 2. Every later write goes to both.
  proto.setItem = function setItem(key, value) {
    orig.set.call(this, key, value);
    if (this === storage) { const k = String(key), v = String(value); queue(() => prefs.set({ key: k, value: v })); }
  };
  proto.removeItem = function removeItem(key) {
    orig.remove.call(this, key);
    if (this === storage) { const k = String(key); queue(() => prefs.remove({ key: k })); }
  };
  proto.clear = function clear() {
    orig.clear.call(this);
    if (this === storage) queue(() => prefs.clear());
  };

  return {
    restored,
    copied,
    flush: () => chain,
    stop: () => { proto.setItem = orig.set; proto.removeItem = orig.remove; proto.clear = orig.clear; },
  };
}
