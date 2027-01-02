# App readiness check — Jan 2, 2027

Final check of the Poker Trainer website (main `fcc2b73`) before the mobile app build.
Branch `fix/app-readiness`. Bug fixes only; features and larger changes are listed, not built.

## Verdict: READY AFTER THESE ITEMS

The game itself is ready: rules, side pots, all-ins, turn order, hidden cards and the Friends
server held up under every check that ran (details below). Nothing in the game logic or the
database needs rework before the app starts. What's left is a short list of things that are
cheaper before the first app version ships than after, because an app version in people's
phones can't be taken back: an API version check, the chat safety the stores require, the
two database migrations already written, and the legal pages.

## Blockers, in order

| # | Item | Why before the app | Effort |
|---|------|--------------------|--------|
| 1 | **Sign-in sheet fixes from the Cloud save task** (Google always asks which account; a real "Create account" path). Open as PR #84 in that task. | Paul reported both on Jan 2. The app reuses this sheet, so it should be settled first. Owned by the Cloud save task, not changed here. | S (in progress) |
| 2 | **API version check.** Every request to the Friends server and every cloud save carries the app's version; the server can answer "please update" to versions it no longer supports, and the app shows that. | Today nothing says which version is calling, so once old app versions are on phones there is no way to turn one away or to change the protocol safely. This has to be in app version 1 or it can never be relied on. | S |
| 3 | **Chat safety the stores ask for** (Apple 1.2, Google UGC policy): a word filter on typed chat, "Report this player" (needs a small table or server op to receive reports), and "Hide this player's messages" on your own screen; plus contact details in the app. Or, the cheap path: the app ships with quick messages and emotes only (no typed chat), which needs none of this. | Reports need a server table and op: adding them after the app ships means a second server change and an app update. The decision (full chat safety or quick messages only) shapes the app's first review. | M (full) / S (quick messages only) |
| 4 | **Apply the two migrations already written** (`…_feedback_limit.sql`, `…_client_errors.sql`). | With an app the feedback form and error reports get more traffic. Today feedback has no rate limit and error reports go nowhere. Needs Paul to approve Supabase's prompt (not done here). | S |
| 5 | **Final privacy policy and terms** (Paul reviews the draft, `LEGAL_DRAFT` off), with the age line matching the store rating (see store risks: likely 18+ on iOS, not 13), a contact address, and the account-deletion steps. | Both stores require a public privacy policy URL; Google's sign-in consent screen already links the draft; the store rating and the policy must agree. | S (Paul's review) |

Everything else in "With app" below is part of the app build itself.

## What was checked

### Build and tests (ran here, Node 22, locked dependencies via `npm ci`)

| Check | Result | Evidence |
|-------|--------|----------|
| Production build (`npx vite build`) | Pass | exit 0; one warning: main chunk 1,073 KB (345 KB gzipped) |
| Type check | Not set up | plain JavaScript project, no TypeScript (same as earlier audits) |
| Lint | Not set up | no linter in the project; `node --check` on every tracked .js/.mjs stands in |
| Syntax check of every .js/.mjs | Pass | 0 failures |
| Friends server bundle current | Pass | `build-friend-server.mjs --check`: "core.js is current" |
| Unit tests, all files (before fixes) | Pass | `npm run test:unit`: "All unit tests passed", 4m44s |
| Unit tests after fixes | Pass | GitHub Actions and locally after merging main (a6fdd55): "All unit tests passed"; readiness-sim 6,000 hands |
| Playwright e2e (Chromium) | Pass | GitHub Actions run 53258020730 on 4637f01: 290 passed, 0 failed, 0 flaky (19.3 min) |
| Layout screenshots (phone upright and sideways, tablet, desktop) | Pass | "No layout problems found" |
| Soak (random hands, invariants, console) | Pass | 0 problems (bots 1/3/5, Trainer heads-up and multiway, phone and desktop) |
| Chip probe (stray chips) | Pass | 0 chip findings |

### New checks written for this run

- **`tests/unit/readiness-sim.test.mjs`** (new): the Friends server played for 6,000 hands through
  requests alone, with the features added since the second audit switched on: run it twice with
  players changing their own choice, rabbit hunt, a watcher who never sits, random mid-hand
  refreshes, chat, and Friends Sit & Gos started and finished between cash hands. Checks on every
  request: chips conserved (Sit & Go start and payout included), no stuck hand, no duplicate card
  (run 2's board included), and **no card in any reply or push that its receiver may not see**
  (own two cards, the board so far and run 2's so far, hands shown at showdown, rabbit cards only
  once the hand is over; the watcher gets public cards only). The full 6,000-hand run in CI: 1,941
  run-it-twice hands, 1,644 rabbit-hunt hands, 117 Sit & Gos (2,062 hands), 1,267 refreshes, 63,462
  pushes to the watcher, 191,063 pushes in all, no problems.
- **The leak check catches a real leak:** with the rabbit hunt changed to show the cards during the
  hand, the test failed at once ("S3 leak … Qc Tc 3d Th 5s"). Change reverted.

### Live site (https://poker-trainer-opal.vercel.app, production `fcc2b73`), cloud browser

| Flow | Size | Result |
|------|------|--------|
| Trainer: deal a river spot, bet ⅔ pot, coach verdict, continue, call an all-in, result and payout | 500×900 | Pass: pot 100,500 = 28,100 + 2 × 36,200; win shown as +50,500 (pot minus the 50,000 put in); two pair (aces and twos) beat kings and twos |
| Bots: Play now at Beginner, bot raise, fold, play-out | 500×900 | Pass |
| Friends (real server): host table, add a bot, deal, heads-up order (button acts first preflop), call, **refresh mid-hand** (same seat, same cards, turn clock kept at 22s), min raise 8,000 after a raise to 4,500, all in, next hand dealt, chips add up (200,000 every hand), close table with confirmation | 500×900 | Pass. Test table PWHA3, closed afterwards. |
| Profile, cloud save panel, sign-in sheet (opened, not used) | 1440×900 | Pass (looked only) |

### Earlier audit claims re-checked

- AUDIT.md's first and second audit bug fixes (B1, B2, T1, S1–S4) are covered by unit and e2e tests that passed in this run.
- The second audit's "found, not changed" list: Back button, sheets over a running clock, watcher moderation, host Hands during a hand, feedback rate limit, all built Dec 31 / Jan 1 (main `6993bf1`). The feedback rate limit is written but **not applied** (blocker 4). The 54 MB Playwright wheel and the greenlet wheel are **still in the repo root** (open item below).
- Supabase live state matches CLAUDE.md: migrations applied are cloud_save, friend_tables (+ service role) and feedback; `friends-table` function version 9 (no JWT check, by design) and `delete-account` version 1 (JWT check).

## Bugs fixed

| # | Severity | Where | What happened | Cause | Fix | Regression test |
|---|----------|-------|---------------|-------|-----|-----------------|
| R1 | Medium (data loss) | Cloud save | An older copy of the app deleted progress saved by a newer one. Each save sent only the keys that version knew, and overwrote the whole cloud row; every other device then loaded that row and removed the missing keys locally. On the web this happens with a tab left open over an update (phone browsers keep tabs for days): the Dec 31 keys (progress chart, review queue, challenges, results graph, custom drills) would be wiped by a tab from before Dec 31. With an app, older app versions would do it to every newer key, all the time. | `writeSave` built the row from this version's `SYNCED_KEYS` only; `normalizeSnapshot` dropped unknown keys. | The keys a newer version saved (`unknownItems`) are remembered from each row this device reads (`poker-trainer-cloud-unknown`, per account, cleared on sign-out) and carried along in every save (`withUnknownItems`; this version's own keys always win). Choosing "keep this device's progress" over another save drops them, as before. | `cloud-save.test.mjs`: "a save from a newer version of the app keeps the keys this version does not know" (failed before the fix: "the newer key survived"), and an engine rule test |

## Bugs still open

| # | Where | What | Status |
|---|-------|------|--------|
| O1 | Sign-in sheet | "Continue with Google" signs straight into the last Google account instead of asking which one (no `prompt=select_account`). Reported by Paul Jan 2. | Being fixed in the Cloud save task (PR #84). Not changed here. |
| O2 | Sign-in sheet | No clear "create an account" path for a new player. Reported by Paul Jan 2. | Same, PR #84. |
| O3 | Repo | 53 MB `playwright-*.whl` and `greenlet-*.whl` in the repo root (since b5e671f). Not in the app build, but every clone downloads them. | Open. Removing them is a cleanup, not a bug fix; listed for the next run. |
| O4 | Build | Main chunk 1,073 KB (345 KB gzipped). Fine once bundled inside an app; slower first load on the web over mobile data. | Open (performance, not a bug). |

## Feature gaps

Paul's earlier rule stands: Bots coach hints, practice any level without the chip lock, Bots
stack-depth tables and bot style tags are not listed.

### Before app (changes accounts, API or server; later means rework)
1. **API and save version check** (blocker 2). S.
2. **Chat report and word filter on the server** (blocker 3), unless the app ships quick messages only. M.
3. **Apply the feedback-limit and client-errors migrations** (blocker 4). S, Paul's approval.

Nothing in the game logic or the card/table database needs to change before the app.

### With app (part of the mobile build)
1. **Auth redirects for the app:** `emailRedirectTo` / `redirectTo` use `window.location.origin`, which inside Capacitor is `https://localhost`, not the site. The app needs its own redirect (custom scheme or universal link) added to Supabase's redirect list, a deep-link handler that hands the URL to Supabase, and preferably the PKCE flow. ([Supabase: native mobile deep linking](https://supabase.com/docs/guides/auth/native-mobile-deep-linking), [PKCE flow](https://supabase.com/docs/guides/auth/sessions/pkce-flow)). M.
2. **Sign in with Apple** on iOS (Apple 4.8: an app offering Google sign-in must also offer a login that limits data to name and email and lets people hide their email). ([Supabase: Sign in with Apple](https://supabase.com/docs/guides/auth/social-sign-in/auth-apple)). M.
3. **Invite links from the app:** `inviteLink()` builds the link from `window.location.href`, so the app would share `https://localhost/?table=CODE`. Use the public site address, and make that link open the app (universal links / Android app links) with the site as the fallback. S–M.
4. **Native storage:** back `platform/storage.js` with `@capacitor/preferences` (iOS can clear a web view's localStorage when space is low; that also loses the Friends player id, which is what keeps someone's seat). M.
5. **Push notifications:** "your turn" at a Friends table (the turn clock keeps running while the app is in the background, and 20 s offline sits a player out) and the review-spot reminders (today a service worker feature, which Capacitor doesn't run). Needs a device-token store and a sender. M–L.
6. **Haptics, keep the screen awake during a hand, status bar, splash and icon, top safe area under the notch, orientation.** S each.
7. **Resume after background or lost signal:** the table already asks again on `visibilitychange` and `online`; check it on real phones, and add a "Reconnecting…" banner if the wait is long. S.
8. **Account deletion for the stores:** in-app deletion exists (Profile → Your data). Google also wants a web page where people can ask for deletion without the app; a short `/delete-account` page with the steps covers it. S.
9. **Store listings:** privacy labels (Apple) and Data safety (Google) must list email, the cloud save, feedback, error reports and the Vercel page-view counting if it runs in the app (it doesn't today: `webApp.js` skips it in Capacitor). S.

### Later (nice to have)
1. Server-side chip bank (the bank and cloud save are written by the player's own device, so chips can be edited). Only matters for leaderboards, prizes or selling chips; none are planned. L.
2. Friends identity tied to the account (today a random id per device; signing in on a new phone doesn't bring your Friends seats or banked chips). M.
3. Split the main bundle (faster first web load). S.
4. Move the hand flow out of `BotPractice.jsx` / `DealMeIn.jsx` into hooks (only pays off for a React Native rewrite). L.

## App readiness

| Question | Answer |
|----------|--------|
| Game logic separate from the interface? | Yes. `src/engine/` (59 files) has no React, window, document or localStorage; `engine-portable.test.mjs` enforces it. The Bots and Trainer hand flow still lives in two large components (`BotPractice.jsx` 2,928 lines, `DealMeIn.jsx` 1,737), which only matters for a rewrite. |
| Does the server control dealing, legal moves and results? | At Friends tables, yes: the Supabase function deals, checks every move (out of turn, stale turn key, illegal sizes, host-only buttons all refused), runs clocks and bots, and sends each browser only its own view. Bots and Trainer are single-player and run on the device, which is fine. |
| Login, invite links and realtime in a native app? | Realtime and the table protocol work the same inside Capacitor (plain HTTPS and websockets, re-asks on focus and reconnect). Login and invite links need the app changes in "With app" 1–3: today they'd point at `https://localhost`. |
| After backgrounding or losing signal? | The table re-syncs with `hello` when the page comes back or the network returns, and a refresh mid-hand keeps the seat and cards (checked live). While backgrounded the turn clock runs and the player is sat out after 20 s, like a closed tab; push notifications (With app 5) are the fix. |
| Old app versions after the website updates? | Not yet safe: no version check (blocker 2). Cloud save is now forward compatible (R1). The Friends protocol has only grown by adding fields so far, which old clients ignore. |

### Store rules (official pages, read Jan 2 2027)

| Topic | Apple | Google |
|-------|-------|--------|
| Account deletion | 5.1.1(v): apps that support account creation must let people delete the account in the app. [App Review Guidelines](https://developer.apple.com/app-store/review/guidelines/) | In-app path **and** a web link where deletion can be requested without the app; data deleted with the account. [Account deletion requirements](https://support.google.com/googleplay/android-developer/answer/13327111?hl=en) |
| Login options | 4.8: an app using Google sign-in must also offer an equivalent login limited to name and email, with the email kept private if wanted (Sign in with Apple does this). [Guidelines](https://developer.apple.com/app-store/review/guidelines/) | No equivalent rule. |
| Privacy disclosures | Privacy policy URL required; every data type the app or its SDKs collect must be declared. [App Privacy Details](https://developer.apple.com/app-store/app-privacy-details/) | Data safety form and a privacy policy link required for every app, SDK data included. [Data safety section](https://support.google.com/googleplay/android-developer/answer/10787469?hl=en-IN) |
| Simulated gambling, age rating | Age ratings are 4+, 9+, 13+, 16+, 18+; "Simulated Gambling" is betting without real money; infrequent → 13+, frequent → 18+. A poker app is frequent, so expect 18+. [Age ratings values and definitions](https://developer.apple.com/help/app-store-connect/reference/app-information/age-ratings-values-and-definitions/). 5.3: real-money poker needs licences; none here. | Real-money gambling policy doesn't cover play-chip games, but apps with simulated gambling may not show gambling ads, and the IARC questionnaire must be answered honestly. [Real-Money Gambling, Games, and Contests](https://support.google.com/googleplay/android-developer/answer/9877032?hl=en) |
| Chat moderation | 1.2: user content needs a filter, a way to report content with timely responses, blocking abusive users, and published contact details. [Guidelines](https://developer.apple.com/app-store/review/guidelines/) | Terms accepted before posting, in-app reporting and blocking, ongoing moderation. [User Generated Content](https://support.google.com/googleplay/android-developer/answer/9876937?hl=en) |
| Minimum functionality (website wrappers) | 4.2: the app must go beyond a repackaged website; 4.2.2: not just web clippings. [Guidelines](https://developer.apple.com/app-store/review/guidelines/) | No separate rule beyond general quality. |

### App store risks, most likely first
1. **Chat moderation (Apple 1.2):** typed chat today has a length limit and a flood guard, the host can mute or remove, but there is no word filter, no report button and no way to hide one player's messages. A likely rejection. (Blocker 3.)
2. **Sign in with Apple (4.8):** Google sign-in without Sign in with Apple is a common rejection on iOS. (With app 2.)
3. **Age rating and legal text:** the policy says "not meant for children under 13", but frequent simulated gambling rates 18+ on iOS. The draft terms/privacy must be final and agree with the rating. (Blocker 5.)
4. **Repackaged website (4.2):** low risk if the app is bundled (Capacitor serves `dist` from the device, works offline) and adds native features (push, haptics, native sign-in, share sheet). Higher if it only loads the website's URL.
5. **Account deletion page for Google:** small; needs the web page (With app 8).
6. **Play chips and the chip code:** fine as long as chips can never be bought or cashed out (today they can't; the terms say so). Selling chips later would bring in-app purchase rules and possibly gambling rules.

## Recommended app approach: Capacitor (wrapper, bundled, with native plugins)

| | Capacitor | React Native / Expo | Fully native |
|---|-----------|--------------------|--------------|
| Reuses | All 226 source files, every screen, the engine, the Playwright tests | Only `src/engine/` (and the Friends protocol); every screen rewritten | Nothing but the server; engine ported to Swift and Kotlin |
| Time to a store build | Weeks | Months | Many months, twice |
| Look and feel | The same app as the site (already tuned for phones upright and sideways) | Native controls, redo the lobby look | Best, at the highest cost |
| Native features needed here (push, haptics, deep links, Sign in with Apple, storage) | All available as plugins | All available | All available |
| Risk | Apple 4.2 if it feels like a website (answered by bundling + native features) | Two UIs to keep in step with the site | Three codebases |

Capacitor 8 is already set up (`capacitor.config.json`, `android/`, `ios/`, app id `com.paulyang.pokertrainer`, iOS 15, Android API 24–36), the engine is portable, and the UI was built for phones. React Native would only pay off if the web UI were a poor fit on phones, and it isn't. Recommendation: **Capacitor, bundled (not loading the live URL)**, with native Preferences storage, deep links, push, haptics and Sign in with Apple.

## Not tested (never marked passing)
- A real Google or email sign-in, sign-up, sign-out and expired session on production (no accounts made; the sign-in sheet is being changed in PR #84). Cloud save was tested with the built-in stand-in only.
- Two real devices at one live Friends table: this run's browser could hold only one window and this container can't reach the live server directly. Two- and three-player sync, reconnects and hidden cards across real tabs are covered by the e2e suite with the same server code (`?net=local`) and by the server simulations, not live.
- Slow network and lost signal in a real phone; backgrounding in a native shell (no Xcode or Android SDK here; the native shells were not built).
- Safari / WebKit (the e2e suite runs Chromium only).
- The two unapplied migrations (not applied, by Paul's choice).
- App Store Connect and Play Console forms (need Paul's accounts).

## Assumptions (logged, per the brief)
| # | Assumption | Why |
|---|------------|-----|
| A1 | Installed the project's locked dependencies (`npm ci`) to run the build and tests. | The brief asks for the build and all tests; nothing else was installed. |
| A2 | The browser suite runs in GitHub Actions on `fix/app-readiness` (branches named `fix/**` run it and make no Vercel deploy). | No Playwright browsers here; same as the two earlier audits. |
| A3 | Live checks used a test table (closed afterwards) and no sign-in. | "Never modify production data." |
| A4 | The Cloud save task owns the sign-in sheet; this run didn't touch it and lists its two issues as open. | Coordinator note, Jan 2. |
| A5 | The API version check, chat report/filter and native work are features, so they're listed, not built. | "Fix bugs only." |
| A6 | A Friends Sit & Go sets every entrant's stack to the starting stack (extra chips a player held are not kept). That's how the Dec 31 design reads, so it's not logged as a bug. | `friendSng.startSng`; CLAUDE.md "Friends Sit & Go". Worth a look if Paul expected stacks to come back afterwards. |

## Runs
| When (UTC) | Commit | What ran | Result |
|------------|--------|----------|--------|
| Jan 2 06:00 | fcc2b73 | build, syntax, bundle check, all unit tests | Pass |
| Jan 2 06:20 | branch | readiness-sim (1,500 hands), leak-check mutation, cloud-save with the new test (failed before the fix, passes after) | Pass |
| Jan 2 06:30 | fcc2b73 live | Trainer, Bots, Friends (host, refresh, all-in), profile at 500×900 and 1440×900 | Pass |
| Jan 2 06:41–07:10 | 4637f01 | GitHub Actions: unit (readiness-sim 6,000 hands: 1,941 run twice, 1,644 rabbit hunt, 117 Sit & Gos, 1,267 refreshes, 63,462 watcher pushes, no problems), Playwright e2e, layout, soak, chip probe | **Pass**: 290 e2e passed, 0 failed; layout no problems; soak 0 problems; chip probe 0 findings |
| Jan 2 07:15 | merge of main a6fdd55 (items code, #83, which passed its own CI; no file in common) | build, bundle check, all unit tests, locally | Pass |

## Next prompt (fixes the blockers in one run)

```
Fix the app-readiness blockers in APP_READINESS.md (poker trainer repo), in one branch, then merge and deploy once only if every check passes. Don't stop to ask questions: make the safest assumption, log it in APP_READINESS.md, and keep going.

First check main: if the Cloud save task's sign-in sheet changes (PR #84: Google always asks which account, a real Create account path) are not merged yet, leave that PR alone and build on top of main as it is.

1. API version check (blocker 2). Add an app version (from __APP_VERSION__ plus a small integer PROTOCOL_VERSION in one shared engine file) to every Friends server request and to every cloud save row's data. The server (src/engine/friendServer.js) answers { t: 'upgrade', msg } to a protocol version below MIN_PROTOCOL (start at 1, so nothing is turned away today), and the Friends screen and cloud save show "Please update Poker Trainer to keep playing" for that answer. Requests with no version count as version 1. Rebuild core.js (node scripts/build-friend-server.mjs), commit it, and say in the report that the friends-table Edge Function needs a redeploy; don't redeploy it yourself. Unit tests: an old version is refused with 'upgrade' once MIN_PROTOCOL is raised, no version is treated as 1, and the current version works.

2. Chat safety for the stores (blocker 3). Keep typed chat, and add: (a) a word filter in engine/tableChat.js cleanChatText (a short built-in list of slurs and sexual terms, matched on whole words with common letter swaps, replaced by asterisks; no package), applied on the server for chat and on nothing else; (b) "Hide this player's messages" on a player's card (PlayerCard.jsx), kept on this device per table, which hides their lines and bubbles on your screen only; (c) "Report this player" on the same card: a new server op that stores { table code, reported seat's name, the last 20 chat lines, reporter's watcherKey-style hash, time } in a new table friend_reports (write a migration with row-level security on and no policies, the function's service role inserts; do NOT apply the migration, list it for Paul), limited to 3 reports per player per table; (d) a contact line in Help and the terms. Tests for each, unit and e2e (?net=local).

3. Don't apply any migration. List in the report, for Paul to approve in Supabase: the feedback-limit and client-errors migrations already in the repo, and the new friend_reports one.

4. Legal text (blocker 5): don't change LEGAL_DRAFT or the wording Paul must review. Add to the draft, clearly marked as draft: a contact email placeholder line "Contact: [Paul to fill in]", the account deletion steps (Profile → Your data → Delete account), and change the age line to say the app is for adults (18+), matching the iOS rating for frequent simulated gambling. List the rest for Paul to review.

5. Keep CLAUDE.md up to date for each change. Run the build, syntax check, bundle check and every unit test locally, then the full GitHub Actions suite on a fix/** branch (unit, Playwright e2e, layout, soak, chip probe). Fix only what these changes break. Squash-merge to main once everything passes (one production deploy). Update APP_READINESS.md: mark blockers 2, 3 and 5 done or still open with the reason, and end with the prompt that starts the Capacitor app build.
```
