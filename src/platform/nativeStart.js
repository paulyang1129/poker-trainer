// What the iPhone and Android app does before it draws (main.jsx calls this
// first; on the website it returns at once and loads no plugin):
//   - native storage: Preferences loaded into localStorage (nativeStorage.js);
//   - links that open the app: sign-ins coming back and invite links
//     (appLinks.js), both when the app is already open and when a link starts it;
//   - back at the front: APP_RESUME_EVENT, so Friends tables ask the server
//     again and cloud save checks for a newer save;
//   - the status bar: light text on the black header;
//   - push: a phone that allowed turn alerts registers again (push.js).
import { isNativeApp, nativePlatform, APP_RESUME_EVENT } from './native.js';
import { startNativeStorage } from './nativeStorage.js';
import { parseAppUrl } from './appLinks.js';

let storage = null;

// Opens an invite link in the app: the page starts over on ?table=CODE, the
// same as opening the link in a browser (App opens the Friends tab on it).
function openTable(code) {
  try {
    const now = new URLSearchParams(window.location.search).get('table');
    if (now === code) return;
    window.location.assign(`/?table=${encodeURIComponent(code)}`);
  } catch { /* stay where we are */ }
}

export async function handleAppUrl(raw) {
  const link = parseAppUrl(raw);
  if (!link) return;
  if (link.kind === 'auth') {
    const { finishAppSignIn } = await import('./cloudSync.js');
    await finishAppSignIn(link.url);
  } else if (link.kind === 'table') {
    // Let pending saves reach Preferences before the page starts over.
    try { await storage?.flush(); } catch { /* go anyway */ }
    openTable(link.code);
  }
}

async function startStorage() {
  const { Preferences } = await import('@capacitor/preferences');
  storage = await startNativeStorage({ prefs: Preferences, storage: window.localStorage, proto: Object.getPrototypeOf(window.localStorage) });
}

async function startAppEvents() {
  const { App } = await import('@capacitor/app');
  App.addListener('appUrlOpen', (e) => { handleAppUrl(e?.url); });
  App.addListener('resume', () => { try { window.dispatchEvent(new CustomEvent(APP_RESUME_EVENT)); } catch { /* no window */ } });
  // Started by a link (the app wasn't running): act on it once the app is up.
  try {
    const launch = await App.getLaunchUrl();
    if (launch?.url) setTimeout(() => handleAppUrl(launch.url), 0);
  } catch { /* no launch link */ }
}

async function startStatusBar() {
  const { StatusBar, Style } = await import('@capacitor/status-bar');
  await StatusBar.setStyle({ style: Style.Dark }); // light text, for the black header
  if (nativePlatform() === 'android') await StatusBar.setBackgroundColor({ color: '#0b0b0c' }); // --lobby-header
}

// Never blocks the app for long: storage gets 3 seconds, the rest runs behind.
export async function startNativeApp() {
  if (!isNativeApp()) return;
  // CSS for the app only (index.css html[data-native-app]).
  try { document.documentElement.dataset.nativeApp = nativePlatform(); } catch { /* no document */ }
  await Promise.race([startStorage().catch(() => {}), new Promise(r => setTimeout(r, 3000))]);
  startAppEvents().catch(() => {});
  startStatusBar().catch(() => {});
  import('./push.js').then(m => m.startPush()).catch(() => {});
}
