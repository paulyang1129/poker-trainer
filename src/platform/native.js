// The iPhone and Android app (Capacitor) versus the website. Everything that
// only the app does asks isNativeApp() first, so the website never loads a
// native plugin and nothing changes there.
//
// The plugins are loaded on first use (import()), so the website's bundle
// only gains their small wrappers as separate chunks it never downloads.
//
// window.Capacitor is @capacitor/core's Capacitor object: the app's native
// side puts it on the page before any of the app's code runs. Reading it here
// (not importing @capacitor/core) keeps this file loadable in Node tests.
const cap = () => (typeof window !== 'undefined' ? window.Capacitor : undefined);

// True inside the iOS or Android app, false on the website and in tests.
export function isNativeApp() {
  try { return !!cap()?.isNativePlatform?.(); } catch { return false; }
}

// 'ios' | 'android' | 'web'
export function nativePlatform() {
  try { return (isNativeApp() && cap()?.getPlatform?.()) || 'web'; } catch { return 'web'; }
}

export const isIOSApp = () => isNativeApp() && nativePlatform() === 'ios';

// The website's public address: invite links and the emailed sign-in link
// point here from inside the app, where window.location is https://localhost.
export const PUBLIC_SITE = 'https://poker-trainer-opal.vercel.app';

// The app's own address scheme: a sign-in (emailed link, Google, Apple) comes
// back to com.paulyang.pokertrainer://auth, which opens the app. Paul adds this
// exact address to Supabase's redirect list (docs/mobile.md).
export const APP_SCHEME = 'com.paulyang.pokertrainer';
export const AUTH_REDIRECT = `${APP_SCHEME}://auth`;

// The app came back to the front (@capacitor/app 'resume'). Friends tables ask
// the server again and cloud save checks for a newer save on this event.
export const APP_RESUME_EVENT = 'poker-app-resume';
