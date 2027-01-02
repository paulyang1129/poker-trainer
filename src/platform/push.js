// Push notifications in the iPhone and Android app: "It's your turn" at a
// Friends table while the app is in the background (APP_BUILD.md "Push
// notifications"). Off until Paul sets up Apple push and Firebase and builds
// with VITE_PUSH=1 (OWNER_STEPS.md): on Android, asking Firebase for a token
// without its google-services.json stops the app, so nothing here runs before.
//
// Permission is asked only when it's relevant: the first time the player takes
// a seat at a Friends table in the app, once (pref PUSH_ASKED_KEY). A phone that
// already said yes registers again at each start, since tokens change.
// The token is saved with a SHA-256 of the Friends player id, never the id.
// Tapping a notification that names a table opens it.
import { isNativeApp, nativePlatform } from './native.js';
import { loadPref, savePref } from './storage.js';
import { APP_VERSION } from './appVersion.js';

export const PUSH_ASKED_KEY = 'poker-trainer-push-asked';
const FRIENDS_ID_KEY = 'poker-trainer-friends-id';
const PUSH_ON = import.meta.env?.VITE_PUSH === '1';

export const pushAvailable = () => PUSH_ON && isNativeApp();

// SHA-256 as hex (what the friends-table function computes to find a player's phones).
export async function playerHash(id, subtle = globalThis.crypto?.subtle) {
  const bytes = await subtle.digest('SHA-256', new TextEncoder().encode(String(id)));
  return [...new Uint8Array(bytes)].map(b => b.toString(16).padStart(2, '0')).join('');
}

// The row push_tokens takes (plain, for the unit test).
export async function tokenRow(token, platform, playerId, app = APP_VERSION) {
  if (!token || !playerId || !['ios', 'android'].includes(platform)) return null;
  return { token: String(token).slice(0, 4096), platform, player_hash: await playerHash(playerId), app: String(app).slice(0, 40) };
}

let listening = false;
async function plugin() {
  const { PushNotifications } = await import('@capacitor/push-notifications');
  if (!listening) {
    listening = true;
    PushNotifications.addListener('registration', async ({ value }) => {
      const row = await tokenRow(value, nativePlatform(), loadPref(FRIENDS_ID_KEY, ''));
      if (!row) return;
      const { sendPushToken } = await import('./cloudSync.js');
      sendPushToken(row);
    });
    PushNotifications.addListener('pushNotificationActionPerformed', async (e) => {
      const table = e?.notification?.data?.table;
      if (typeof table === 'string' && table) {
        const { handleAppUrl } = await import('./nativeStart.js');
        const { publicInviteLink } = await import('./appLinks.js');
        handleAppUrl(publicInviteLink(table));
      }
    });
  }
  return PushNotifications;
}

// At start: a phone that already allowed alerts registers again.
export async function startPush() {
  if (!pushAvailable()) return;
  try {
    const P = await plugin();
    const { receive } = await P.checkPermissions();
    if (receive === 'granted') await P.register();
  } catch { /* no push on this phone */ }
}

// The first seat at a Friends table: ask once. Returns the permission.
export async function askForTurnAlerts() {
  if (!pushAvailable() || loadPref(PUSH_ASKED_KEY, '') === '1') return 'skipped';
  savePref(PUSH_ASKED_KEY, '1');
  try {
    const P = await plugin();
    let { receive } = await P.checkPermissions();
    if (receive === 'prompt' || receive === 'prompt-with-rationale') ({ receive } = await P.requestPermissions());
    if (receive === 'granted') await P.register();
    return receive;
  } catch { return 'unsupported'; }
}
