// Addresses that open the app (docs/mobile.md "Links into the app"):
//   com.paulyang.pokertrainer://auth?code=…   a sign-in coming back (cloud save)
//   https://poker-trainer-opal.vercel.app/?table=ABCDE   an invite link, opened
//     in the app by Android App Links / iOS Universal Links
// parseAppUrl is plain so the unit test can check it; nativeStart.js acts on it.
import { APP_SCHEME, PUBLIC_SITE } from './native.js';
import { cleanTableCode, isTableCode } from './friendNet.js';

const SITE_HOST = new URL(PUBLIC_SITE).host;

// { kind: 'auth', url } | { kind: 'table', code } | { kind: 'site' } | null
export function parseAppUrl(raw) {
  let u;
  try { u = new URL(String(raw || '')); } catch { return null; }
  if (u.protocol === `${APP_SCHEME}:`) {
    // com.paulyang.pokertrainer://auth?… parses with host 'auth' (or a path of //auth).
    const where = (u.host || u.pathname.replace(/^\/+/, '')).split('/')[0];
    return where === 'auth' ? { kind: 'auth', url: u.href } : null;
  }
  if (u.protocol !== 'https:' || u.host !== SITE_HOST) return null;
  const code = cleanTableCode(u.searchParams.get('table'));
  if (isTableCode(code)) return { kind: 'table', code };
  return { kind: 'site' };
}

// An invite link in the app: the public site address, never window.location
// (https://localhost inside the app, which means nothing to a friend).
export function publicInviteLink(code, { local = false } = {}) {
  const url = new URL(PUBLIC_SITE);
  url.pathname = '/';
  url.searchParams.set('table', code);
  if (local) url.searchParams.set('net', 'local');
  return url.toString();
}
