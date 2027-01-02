# Going mobile

## Recommendation: Capacitor

The repo already has Capacitor 8 set up (`capacitor.config.json`, `android/`, `ios/`,
app id `com.paulyang.pokertrainer`). Capacitor runs this same React app inside a native
shell, so every screen, the engine and the tests carry over, and one codebase serves the
web, iOS and Android.

React Native would mean rewriting every screen. Only `src/engine/` would carry over,
which is why the engine is kept free of browser code either way.

## Done in the code

- Game rules, bots and grading live in `src/engine/` with no `window`, `document`,
  `localStorage` or React. `tests/unit/engine-portable.test.mjs` fails the build if
  that slips.
- Test hooks (`window.__POKER_TEST_OVERRIDES__`) only work in dev builds, so they can't
  change a shipped app.
- **The app build (Jan 2 2027, APP_BUILD.md):** everything app-only asks
  `isNativeApp()` (`src/platform/native.js`) first, so the website is unchanged.
  - **Native storage:** `platform/nativeStorage.js` mirrors every localStorage write
    into Capacitor Preferences and loads it back before the app draws
    (`platform/nativeStart.js`, called first in `main.jsx`).
  - **Sign-in:** the app's Supabase client uses PKCE and comes back to
    `com.paulyang.pokertrainer://auth` (`AUTH_REDIRECT`); `appUrlOpen` →
    `cloudSync.finishAppSignIn`. Sign in with Apple on iOS (`profile/AppleSignIn.jsx`).
  - **Links into the app:** `platform/appLinks.js` (`parseAppUrl`,
    `publicInviteLink`); `public/.well-known/assetlinks.json` and
    `apple-app-site-association` (placeholders), Android intent filters, iOS URL scheme.
  - **Resume:** `APP_RESUME_EVENT` → Friends `hello`, realtime reconnect, cloud save
    check; "Reconnecting…" after 3 s without an answer (`tableSession` `meta.slow`).
  - **Native touches:** status bar, icon and splash (`scripts/make-app-icons.py`),
    haptics (`ui/sound.js` `haptic`), screen awake during a hand (`ui/wakeLock.js`,
    `shared/useKeepAwake.js`), header top safe area (`.app-header`), app-only CSS under
    `html[data-native-app]` (bet slider, no tap flash).
  - **Push:** `platform/push.js`, off until `VITE_PUSH=1`; token table migration
    `20270102180000_push_tokens.sql` (not applied).
  - Tests: `tests/unit/native-app.test.mjs`.

## Left to do

What needs Paul (accounts, signing, Supabase, store forms) is in `OWNER_STEPS.md`;
store drafts in `STORE_LISTING.md`. Still open in code: the push sender in
friends-table (needs Paul's keys), moving the Apple button into the sign-in sheet
after PR #84, and everything on a real phone (Not tested: no Xcode or Android SDK
where the app was built).

## Day-to-day

```bash
npm run cap:sync      # build the web app and copy it into both native projects
npm run cap:ios       # ...and open Xcode
npm run cap:android   # ...and open Android Studio
python3 scripts/make-app-icons.py   # redraw the placeholder icon and splashes
```

The app needs the site's public settings at build time (`.env.local` with
`VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `VITE_GOOGLE_SIGNIN`; OWNER_STEPS.md 5).
