# App readiness check — Jan 2, 2027

Final check of the Poker Trainer website (main `fcc2b73`) before the mobile app build.
Branch `fix/app-readiness`. Bug fixes only; features and larger changes are listed, not built.

## Verdict: READY AFTER THESE ITEMS

*Jan 2 update:* blockers 2 and 3 are fixed in the code and blocker 5 is partly done (see the status table below). What's left is in Paul's hands: PR #84, the three Supabase migrations and the friends-table redeploy, and the legal review with a real contact address.

The game itself is ready: rules, side pots, all-ins, turn order, hidden cards and the Friends
server held up under every check that ran (details below). Nothing in the game logic or the
database needs rework before the app starts. What's left is a short list of things that are
cheaper before the first app version ships than after, because an app version in people's
phones can't be taken back: an API version check, the chat safety the stores require, the
two database migrations already written, and the legal pages.

## Blockers, in order

**Status after the blocker fix run (Jan 2 2027, branch `fix/readiness-blockers`, details in "Blocker fix run" below):**

| # | Status | What's left |
|---|--------|-------------|
| 1 | **Open** | PR #84 (Cloud save task) was still open when this run started; not touched here. |
| 2 | **Done in the code** | Live once Paul redeploys the `friends-table` Edge Function (the live server is still v9 and ignores the version). Nobody is turned away today (`MIN_PROTOCOL` 1). |
| 3 | **Done in the code** | Word filter, Hide and Report built. Live once Paul applies `20270102120000_friend_reports.sql` **and** redeploys `friends-table` (apply the migration first). Someone has to read the reports (Supabase dashboard, table `friend_reports`). |
| 4 | **Open** | Paul approves Supabase's prompt for the two migrations (list below). |
| 5 | **Partly done** | The draft now has the contact line (placeholder), the delete steps and "adults (18+)". Paul still reviews the whole text, fills in the contact address and turns `LEGAL_DRAFT` off. |

| # | Item | Why before the app | Effort |
|---|------|--------------------|--------|
| 1 | **Sign-in sheet fixes from the Cloud save task** (Google always asks which account; a real "Create account" path). Open as PR #84 in that task. | Paul reported both on Jan 2. The app reuses this sheet, so it should be settled first. Owned by the Cloud save task, not changed here. | S (in progress) |
| 2 | **API version check.** Every request to the Friends server and every cloud save carries the app's version; the server can answer "please update" to versions it no longer supports, and the app shows that. | Today nothing says which version is calling, so once old app versions are on phones there is no way to turn one away or to change the protocol safely. This has to be in app version 1 or it can never be relied on. | S |
| 3 | **Chat safety the stores ask for** (Apple 1.2, Google UGC policy): a word filter on typed chat, "Report this player" (needs a small table or server op to receive reports), and "Hide this player's messages" on your own screen; plus contact details in the app. Or, the cheap path: the app ships with quick messages and emotes only (no typed chat), which needs none of this. | Reports need a server table and op: adding them after the app ships means a second server change and an app update. The decision (full chat safety or quick messages only) shapes the app's first review. | M (full) / S (quick messages only) |
| 4 | **Apply the two migrations already written** (`…_feedback_limit.sql`, `…_client_errors.sql`). | With an app the feedback form and error reports get more traffic. Today feedback has no rate limit and error reports go nowhere. Needs Paul to approve Supabase's prompt (not done here). | S |
| 5 | **Final privacy policy and terms** (Paul reviews the draft, `LEGAL_DRAFT` off), with the age line matching the store rating (see store risks: likely 18+ on iOS, not 13), a contact address, and the account-deletion steps. | Both stores require a public privacy policy URL; Google's sign-in consent screen already links the draft; the store rating and the policy must agree. | S (Paul's review) |

Everything else in "With app" below is part of the app build itself.

## Blocker fix run (Jan 2 2027)

One branch, `fix/readiness-blockers`, on top of main `e659bfa` (PR #84 not merged, so left alone).

### What changed
- **Version check (blocker 2).** `src/engine/protocol.js`: `PROTOCOL_VERSION = 2`, `MIN_PROTOCOL = 1`, `UPDATE_MSG` "Please update Poker Trainer to keep playing.". Every Friends request carries `{ protocol, app }` (`app` = `__APP_VERSION__`, `platform/appVersion.js`), in both the Supabase and the `?net=local` transport. `friendServer.handleRequest` answers `{ t: 'upgrade', msg }` before anything else to a protocol below `MIN_PROTOCOL`; a request with no version counts as 1. The Friends screen shows the line when hosting, joining, on an invite link and if a table turns the copy away mid-play. Cloud save rows now carry `app`, `protocol` and `minProtocol`; a row whose `minProtocol` is above this copy's protocol is neither loaded nor written, and Profile → Cloud save shows the update line. `core.js` rebuilt and committed.
- **Chat safety (blocker 3).** (a) Word filter in `engine/tableChat.js` (`filterChatWords`, used by `cleanChatText(text, { filter: true })` in `chatEntry`): whole words, common letter swaps, dots and stretched letters, asterisks of the same length, no package; runs on the server for typed chat only. (b) Hide this player's messages on the player's card (`PlayerCard.jsx`): chat lines and `meta.seatKeys` name each person by a per-table hash (`watcherKey`, never the id); hidden keys are kept per table on this device (`poker-trainer-chat-hidden`); their lines, bubbles, unread count and emotes leave your screen only. (c) Report this player on the same card: server op `report` → a row `{ table_code, reported_name, reported_key, reporter_key, chat (last 20 lines), created_at }` in `friend_reports`, 3 reports per person per table, nobody at the table told. New migration `supabase/migrations/20270102120000_friend_reports.sql` (row level security on, no policies, no grants; the function's service role inserts). (d) Help → Contact and chat safety, and a Contact section on both legal pages.
- **Legal draft (blocker 5).** `LEGAL_DRAFT` and the reviewed wording unchanged. Added, each with a visible Draft tag: Contact ("Contact: [Paul to fill in]") on both pages, How to delete your account (Profile → Your data → Delete account) on both, Adults only (18+) replacing the "under 13" line in the privacy policy and added to the terms, Reports on players (privacy), Chat and reports (terms).
- **Tests.** `tests/unit/readiness-blockers.test.mjs` (21 tests: an old version is refused with `upgrade` once `MIN_PROTOCOL` is raised, no version is treated as 1, the current version works, nothing is saved or pushed for a refused request, cloud save stamping and the stopped sync, filter hits and misses, filter only on typed chat, keys never the id, hide per table, report contents, the 3-report limit, no report on yourself/bots/strangers, the migration's lockdown, the legal text). e2e `tests/e2e/friends-safety.spec.js` SF-01..05 (`?net=local`: filter seen by everyone, hide and show, report with cancel and the limit, contact line and legal pages, an old copy asked to update), HP-01 covers the new Help section. `friends-extras.test.mjs` updated: a watcher's chat line now carries its key (the only existing test this change broke).

### For Paul: Supabase (not done here)
Apply, in Supabase's SQL editor or by approving the MCP prompt:
1. `supabase/migrations/20261231200000_feedback_limit.sql` (feedback rate limit; written Dec 31)
2. `supabase/migrations/20261231201000_client_errors.sql` (error reports table; written Dec 31)
3. `supabase/migrations/20270102120000_friend_reports.sql` (**new**: reports on players)

Then **redeploy the `friends-table` Edge Function** (`supabase functions deploy friends-table --no-verify-jwt`, or the Supabase MCP `deploy_edge_function` with `index.ts` and `core.js`). Until then the live server is v9: it ignores the version, doesn't filter chat, and answers Report with "Something went wrong." After the redeploy but before migration 3, Report answers "Could not send the report. Try again later." The site itself (Vercel) works with the old server either way.

### For Paul: legal text to review
- The whole privacy policy and terms (they were a draft before this run too), then `LEGAL_DRAFT = false` in `src/components/legal/legalText.js`.
- `CONTACT_LINE`: replace "[Paul to fill in]" with a real contact address (it shows in Help too).
- The new draft sections: Adults only, How to delete your account, Reports on players, Chat and reports, Contact.
- Not built, for the stores: Google's user content policy asks that people accept the terms before posting. Today the chat has no "I agree" step. Options: a one-time line above the chat box with a link to the terms, or accepting the terms at the store level (Google's guidance prefers in-app). Also a web page for account deletion without the app (With app 8).

### Assumptions (logged, per the brief)
| # | Assumption | Why |
|---|------------|-----|
| B1 | This copy is protocol 2, not 1. | "No version counts as 1" and MIN_PROTOCOL starts at 1. With the current copy at 2, raising MIN_PROTOCOL to 2 turns away only copies from before the check; at 1 it would turn away everyone. |
| B2 | Cloud save has no server to answer `upgrade`, so the save itself carries `minProtocol` (1 today); a copy older than that stops syncing and shows the update line. | The brief asks cloud save to show the line "for that answer"; cloud save talks to the database directly. A future save format raises `CLOUD_MIN_PROTOCOL`. |
| B3 | "3 reports per player per table" = each person may send at most 3 reports at one table (counted by their hash). | Safest reading against floods; one person can still report several players. |
| B4 | The word list covers slurs, sexual terms and the worst insults (fuck, cunt, bitch…); everyday swearing (shit, damn) passes; names, notes and quick messages aren't filtered. | The brief: slurs and sexual terms, on chat and nothing else. Whole-word matching with exact letter counts keeps "Niger", "cons", "Scunthorpe" and poker words ("A5s", "4 bet") clear. |
| B5 | Hide and Report are on the card a non-host sees; the host's tap still opens Host controls (mute, remove). Watchers have no card, so they can't be reported (the host can mute or remove them). | PlayerCard.jsx is the non-host's card; the host already has stronger tools. |
| B6 | Help's contact line shows the same placeholder as the legal draft until Paul fills it in, beside "use Send feedback". | The brief asks for a contact line in Help; no address is known, and the email on file stays private. |
| B7 | Hiding follows the person at that table (per-table hash), across seat moves and renames, not to other tables. | "Kept on this device per table". |
| B8 | A report is stored after the table record saves; if storing fails the player is told it didn't send, and that report still counts toward the 3. | Keeps the limit from being dodged by failures; the table's own state never depends on the reports table. |
| B9 | `friend_reports` also has a `status` column (new / reviewed / actioned / dismissed, default new). | So reports can be worked through in the dashboard; nothing in the app reads it. |
| B10 | The friends-table function was not redeployed and no migration was applied. | The brief. |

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
| Old app versions after the website updates? | Safe once friends-table is redeployed: every Friends request and cloud save says its protocol, and raising `MIN_PROTOCOL` (or a save's `minProtocol`) asks old copies to update (blocker 2, Jan 2). Cloud save is forward compatible (R1). |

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
1. **Chat moderation (Apple 1.2):** word filter, Report and Hide are built (Jan 2); they go live with the friends-table redeploy and the friend_reports migration. Still needed: a published contact address, someone reading reports, and (Google) terms accepted before posting. (Blocker 3.)
2. **Sign in with Apple (4.8):** Google sign-in without Sign in with Apple is a common rejection on iOS. (With app 2.)
3. **Age rating and legal text:** the draft now says adults (18+), matching frequent simulated gambling on iOS; Paul's review of the whole text is still open. (Blocker 5.)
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
| Jan 2 07:50 | `fix/readiness-blockers` (on e659bfa) | build, syntax check of every .js/.mjs, core.js current, every unit test, locally | Pass (one existing test, friends-extras' watcher line, updated for the new `key`) |
| Jan 2 07:54–09:01 | df448a3 | GitHub Actions run 53268815667: unit, Playwright e2e, layout, soak, chip probe | **Pass**: all unit tests; 296 e2e passed, 0 failed (SF-01..05 and HP-01 included); layout no problems; soak 0 problems; chip probe 0 findings |
| Jan 2 09:05 | main still e659bfa, PR #84 still open | squash-merged to main (one production deploy) | see the project copy of this report for the deploy check |

## Next prompt (starts the Capacitor app build)

Before running it: merge or close PR #84 (sign-in sheet), apply the three migrations and redeploy `friends-table` (see "For Paul: Supabase"), and fill in the contact line.

```
Start the Poker Trainer mobile app build with Capacitor (APP_READINESS.md "Recommended app approach" and "With app"), in one branch, then merge and deploy once only if every check passes. Don't stop to ask questions: make the safest assumption, log it in APP_READINESS.md, and keep going. Don't create store accounts, sign anything, upload builds or change Supabase; list what needs Paul.

First check main: the sign-in sheet (PR #84) should be merged; if not, build on main as it is and don't touch SignInSheet.jsx.

1. Bundled app, not the live URL: Capacitor 8 is already set up (capacitor.config.json, android/, ios/, app id com.paulyang.pokertrainer). Keep webDir dist and no server.url. Add an app-wide isNativeApp() in src/platform (Capacitor.isNativePlatform()) and use it where the web-only code already checks (webApp.js skips the service worker and analytics).
2. Native storage (With app 4): back src/platform/storage.js with @capacitor/preferences, loaded into memory before the app draws so every screen keeps its synchronous calls; writes go to both. Keep the Friends player id there. Unit test with a fake Preferences; on the web nothing changes.
3. Sign-in in the app (With app 1): a custom URL scheme (com.paulyang.pokertrainer://auth) and the PKCE flow for the emailed link and Google; @capacitor/app's appUrlOpen hands the URL to Supabase (exchangeCodeForSession). Keep the 6-digit code path. List the redirect URL Paul must add to Supabase's redirect list; don't change Supabase.
4. Sign in with Apple on iOS (With app 2, Apple 4.8): button in the sign-in sheet on iOS only, through Supabase's Apple provider with the OAuth redirect from step 3 (no third-party plugin; a native Apple sheet can come later with Paul's pick of plugin). List the Apple and Supabase setup Paul must do.
5. Invite links (With app 3): inviteLink() uses the public site address (https://poker-trainer-opal.vercel.app) inside the app, not window.location; add the Android App Links and iOS Universal Links files to public/ (assetlinks.json, apple-app-site-association) with placeholders for the signing fingerprint and Team ID, and an appUrlOpen handler that opens the table.
6. Resume and background (With app 7): on @capacitor/app resume, the Friends table asks again (hello) and the cloud save checks for newer; add a "Reconnecting…" line if a table takes more than 3 s to answer.
7. Native touches (With app 6): status bar style, splash and icon from one source image (@capacitor/assets, placeholders if no art), haptics through the existing settings.haptics (@capacitor/haptics), keep the screen awake while a hand is on (the Screen Wake Lock API; no community plugin), top safe area under the notch, portrait and landscape both allowed (the tables already fit both).
8. Account deletion page for Google (With app 8): /delete-account on the site with the in-app steps and a way to ask without the app (the feedback form with kind "delete").
9. Push notifications (With app 5): design only, written in APP_READINESS.md (device token table, who sends "your turn" and due-spot reminders, what Paul must set up with Apple and Firebase). Don't build it.
10. Keep CLAUDE.md and docs/mobile.md up to date. Run the build, syntax check, bundle check and every unit test locally, then `npx cap sync` and the full GitHub Actions suite on a fix/** branch (unit, Playwright e2e, layout, soak, chip probe). Native projects can't be built here: say so and list the Xcode and Android Studio steps for Paul (run on a real phone, TestFlight, Play internal testing, store listings and the privacy labels from "With app" 9). Squash-merge to main once everything passes (one production deploy). Update APP_READINESS.md: what's done, what needs Paul, and the next prompt.
```
