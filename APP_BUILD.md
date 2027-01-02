# iPhone and Android app build (started Jan 2 2027)

Branch: `fix/capacitor-app`. Approach: **Capacitor 8, the whole React app bundled
into the download** (APP_READINESS.md "Recommended app approach"), never a shell
that loads the website. Same Supabase backend, accounts, cloud save and Friends
server as the website. What needs Paul is in [OWNER_STEPS.md](OWNER_STEPS.md);
store drafts are in [STORE_LISTING.md](STORE_LISTING.md).

## Plan

1. Check the readiness blockers first (APP_READINESS.md "Blockers").
2. App-only code behind `isNativeApp()` (`src/platform/native.js`), so the website
   never loads a plugin and looks the same.
3. Native storage, sign-in coming back to the app, Sign in with Apple, invite links
   that open the app, resume after the background, haptics, screen awake, safe
   areas, a thumb-sized bet slider, icon and splash.
4. Push for "your turn", asked only at your first seat; off until Apple push and
   Firebase are set up.
5. Google's web page for deleting an account.
6. Store drafts from what the app actually does.
7. Unit tests for every new file; build, full CI (unit, e2e, layout, soak, chip
   probe) on this branch; merge once everything passes.

## Checklist

| # | Item | State |
|---|------|-------|
| 0 | Readiness blockers | None left that code can fix: PR #84 (sign-in sheet) belongs to the Cloud save task; the 3 migrations, the friends-table redeploy, the contact line and the legal text are Paul's (OWNER_STEPS.md 1–4) |
| 1 | Bundled app, `isNativeApp()` | Done: `platform/native.js`; `webApp.js` uses it (no service worker or analytics in the app); `capacitor.config.json` has no `server.url` (a unit test pins that) |
| 2 | Native storage | Done: `platform/nativeStorage.js` mirrors every localStorage write into Capacitor Preferences and loads it back before the app draws (`nativeStart.js`, from `main.jsx`). The Friends player id and the sign-in are in it too |
| 3 | Sign-in in the app | Done in code: the app's Supabase client uses PKCE; emailed link, Google and Apple come back to `com.paulyang.pokertrainer://auth`; `appUrlOpen` hands the code to `finishAppSignIn` (`cloudSync.js`). The 6-digit code still works. Needs the redirect added in Supabase (OWNER_STEPS.md 6) |
| 4 | Sign in with Apple | Done in code, iOS only: `profile/AppleSignIn.jsx` (in the Cloud save panel until PR #84 is in, then it moves into `SignInSheet.jsx`), `signInWithApple()`. Needs Apple and Supabase setup (OWNER_STEPS.md 7) |
| 5 | Invite links | Done: in the app `inviteLink()` uses https://poker-trainer-opal.vercel.app; `public/.well-known/assetlinks.json` and `apple-app-site-association` (placeholders for the signing fingerprint and Team ID), Android App Links intent filter, iOS URL scheme; an opened link reopens the app on that table (`appLinks.js`, `nativeStart.js`) |
| 6 | Resume and background | Done: `@capacitor/app` resume fires `poker-app-resume`; Friends tables ask again (`hello`), the realtime socket reconnects, cloud save checks for newer. "Reconnecting…" shows when a table takes over 3 s to answer (`meta.slow`) |
| 7 | Native touches | Done: status bar light on the black header; icon and splash drawn from the site's spade (`scripts/make-app-icons.py`, placeholder art); haptics through `settings.haptics` (`@capacitor/haptics`); screen kept on during a hand (Wake Lock API); header under the notch (`.app-header` top safe area); portrait and landscape both allowed; bigger bet slider and no tap flash in the app only (`html[data-native-app]`) |
| 8 | /delete-account | Done: steps plus a request form (feedback table, kind `other`, page `delete-account`); linked from the privacy and terms pages |
| 9 | Push notifications | Client done and dormant (`platform/push.js`, build flag `VITE_PUSH=1`), token table migration written, not applied (`20270102180000_push_tokens.sql`). Sending "your turn" from friends-table is designed below, not built (needs Paul's Apple key and Firebase project) |
| 10 | Docs | This file, OWNER_STEPS.md, STORE_LISTING.md, docs/mobile.md, CLAUDE.md, APP_READINESS.md |
| 11 | Packages | Done on Paul's OK (Jan 2 10:13): locked packages (`npm ci`) plus `@capacitor/preferences` 8.0.2, `@capacitor/app` 8.1.3, `@capacitor/haptics` 8.0.3, `@capacitor/status-bar` 8.0.6, `@capacitor/push-notifications` 8.1.4; `npx cap sync` added them to both native projects |
| 12 | Checks | Done: local build, syntax check of every .js/.mjs and every unit test (new `native-app.test.mjs`, 14 cases) pass; `dist/.well-known/` has both link files; the full GitHub Actions suite passed (Runs) |
| 13 | Native builds | **Not tested**: no Xcode or Android SDK here. Steps in OWNER_STEPS.md 9–12 |

## Assumptions (logged, per Paul's brief)

| # | Assumption | Why |
|---|------------|-----|
| B1 | Kept the readiness report's approach (Capacitor, bundled) and the existing `android/` and `ios/` projects. | Paul's brief: use the report's recommended approach. |
| B2 | Native storage mirrors at the localStorage level (every `setItem`/`removeItem`/`clear` on `window.localStorage`), not only inside `storage.js`. | Fifteen files call localStorage directly (engine caches, cloud sign-in, visitor id); mirroring at one place catches them all and keeps every call synchronous. |
| B3 | `isNativeApp()` reads `window.Capacitor` (which the app's native side puts on the page first) instead of importing `@capacitor/core`. | Same object; keeps the file loadable in Node unit tests. |
| B4 | The sign-in sheet (`SignInSheet.jsx`) is untouched because PR #84 is still open; the Apple button sits in the Cloud save panel meanwhile. | The build prompt: don't touch SignInSheet.jsx while #84 is open. Apple 4.8 is met either way (it sits on the Cloud save panel that opens the sheet). Move it into the sheet after #84. |
| B5 | Google and Apple open in the phone's browser (Capacitor sends outside addresses there) and come back through the app's scheme. | Google refuses sign-in inside web views; no extra browser plugin needed. |
| B6 | An invite link opened in the app restarts the page on `?table=CODE`, as a browser does. | One path for the website and the app; a Bots hand in progress comes back after a restart (resume notes). |
| B7 | The delete request uses feedback kind `other` with page `delete-account`. | The feedback table only takes idea/problem/other; a `delete` kind needs a migration (Paul's). |
| B8 | Push is off until `VITE_PUSH=1`. | On Android, asking Firebase for a token without `google-services.json` closes the app. |
| B9 | Push permission is asked once, at the player's first seat at a Friends table in the app. | Paul: ask only when relevant; turn alerts are only relevant at a table. |
| B10 | No push for invites. | Invites are links a player sends by message; the app has no friend list or account-to-player link to push to. A friends list would come first (APP_READINESS.md Later 2). |
| B11 | Icon and splash are placeholder art from the site's spade mark. | No designed icon in the repo; `assets/icon.png` and `assets/splash.png` are the sources for `@capacitor/assets` later. |
| B12 | The bet slider, tap flash and text selection change only in the app (`html[data-native-app]`). | The website's layout tests and look stay exactly as they are. |
| B13 | Screen wake lock, no plugin; iOS web views before 18.4 just don't hold it. | Build prompt: Screen Wake Lock API, no community plugin. |
| B14 | Android's back button keeps Capacitor's default (history back, leave the app at the start). | The app's back stack (`ui/backStack.js`) is built on history, so Back closes sheets and asks "Leave Poker Trainer?" during a hand, as on the website. |
| B15 | Keyboard: Capacitor's default (the web view shrinks for the keyboard). | No keyboard plugin; chat and sign-in fields stay visible in the default mode. Check on a real phone (Not tested). |
| B17 | "Type check and lint": the project has no TypeScript or linter, so the checks are the build, a syntax check of every .js/.mjs and the test suites. | No tsconfig or ESLint in the repo; adding one isn't part of the app. |
| B16 | Store rules are the pages read for APP_READINESS.md this morning (Jan 2 2027), linked in STORE_LISTING.md; not re-read in this run. | Read the same day; re-check before submitting. |

## Push notifications (design; client built, server not)

- **Token:** the app asks at the first seat (`askForTurnAlerts`), registers, and saves
  `{ token, platform, player_hash = SHA-256(Friends player id), app }` to
  `push_tokens` (insert only; nobody reads it from the app). Tokens register again at
  each start when allowed.
- **Who sends "your turn":** the friends-table Edge Function, when a hand's turn moves
  to a seat whose player has no open connection (presence says gone, or the app is in
  the background) and hasn't acted for 5 s: hash that seat's player id, look up its
  tokens, send one notification per turn ("Your turn at ABCDE", data `{ table }`)
  through Apple's APNs (key from Paul) and Firebase Cloud Messaging (service account
  from Paul), stored as Supabase secrets. A tap opens that table (`push.js`).
  Drop a token that Apple or Google says is gone.
- **Due-spot reminders:** the same tokens, from a daily scheduled function that counts
  due review spots. That needs the review queue on the server (today it's only in the
  cloud save), so it waits.
- **Not built:** the sending side (needs Paul's keys and the migration applied).

## Runs

| When (UTC) | Commit | What ran | Result |
|------------|--------|----------|--------|
| Jan 2 10:20 | working tree on 191b04b | `node tests/unit/native-app.test.mjs` and every other unit test, no packages installed | native-app 14/14 pass; all others pass except `friend-server` and `bug-sweep-4`'s "core.js is current", which need esbuild from the packages |
| Jan 2 10:20 | 5e6be39 | `npm ci`, build, syntax check, every unit test, `npx cap sync` | Pass (plugins load only in the app: each is its own small chunk) |
| Jan 2 10:21–11:40 | 5e6be39 | GitHub Actions run 53283962614 on `fix/capacitor-app`: unit, Playwright e2e, layout, soak, chip probe | **Pass**: all unit tests; 296 e2e passed, 0 failed; no layout problems; soak and chip probe passed |
| Jan 2 11:45 | docs only (this file, APP_READINESS.md) | squash-merged to main (one production deploy) | see the deploy check in the build task |
