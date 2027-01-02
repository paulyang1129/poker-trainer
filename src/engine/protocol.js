/**
 * protocol.js — which version of the app is talking to the Friends server or
 * writing a cloud save (pure: no window, storage or network).
 *
 * Once the phone apps ship, old copies stay on people's phones for months. Every
 * request to the Friends server and every cloud save therefore says which app
 * and which protocol it speaks, so a later server can turn an old copy away
 * with "please update" instead of misreading it (APP_READINESS.md, blocker 2).
 *
 *   PROTOCOL_VERSION  this copy's protocol. Raise it (by one) when the Friends
 *                     requests or the cloud save change in a way an older copy
 *                     can't follow.
 *   MIN_PROTOCOL      the oldest protocol the Friends server still serves.
 *                     Raise it, rebuild core.js and redeploy the friends-table
 *                     function to turn older copies away.
 *
 * Copies from before this check send no version: they count as protocol 1.
 * This copy is protocol 2, so raising MIN_PROTOCOL to 2 turns away only the
 * copies that predate the check.
 */

export const PROTOCOL_VERSION = 2;
export const MIN_PROTOCOL = 1;
// A cloud save written by this copy says the oldest protocol that may read and
// write it. A copy older than that stops syncing and asks to be updated.
export const CLOUD_MIN_PROTOCOL = 1;

export const UPDATE_MSG = 'Please update Poker Trainer to keep playing.';

// The protocol a request (or a saved row) says it speaks. None, or nonsense, is 1.
export function protocolOf(obj) {
  const v = obj && typeof obj === 'object' ? obj.protocol : undefined;
  return Number.isInteger(v) && v >= 1 && v < 1_000_000 ? v : 1;
}

// An app version as sent (Vercel's short commit, 'dev' locally): short and plain.
export function cleanAppVersion(v) {
  return typeof v === 'string' ? v.replace(/[^A-Za-z0-9._+-]/g, '').slice(0, 40) : '';
}

// What every Friends request carries.
export function versionFields(appVersion) {
  return { protocol: PROTOCOL_VERSION, app: cleanAppVersion(appVersion) || 'dev' };
}

// Is this request from a copy the server no longer serves?
export function tooOld(req, min = MIN_PROTOCOL) {
  return protocolOf(req) < min;
}

// A cloud save's data with the version of the copy that wrote it.
export function stampSave(data, appVersion) {
  return { ...data, app: cleanAppVersion(appVersion) || 'dev', protocol: PROTOCOL_VERSION, minProtocol: CLOUD_MIN_PROTOCOL };
}

// A cloud save this copy must not read or write (a newer copy said so).
export function saveNeedsUpdate(data, mine = PROTOCOL_VERSION) {
  const min = data && typeof data === 'object' ? data.minProtocol : undefined;
  return Number.isInteger(min) && min > mine;
}
