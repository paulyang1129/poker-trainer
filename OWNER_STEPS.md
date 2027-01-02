# What needs Paul (the iPhone and Android app)

Everything here needs your own accounts, money, signing keys, secrets or your
word. The code around each step is done on `fix/capacitor-app` (APP_BUILD.md).
Nothing here has been done for you.

## Before the first test build

1. **Supabase migrations** (from APP_READINESS.md, still open): apply
   `20261231200000_feedback_limit.sql`, `20261231201000_client_errors.sql` and
   `20270102120000_friend_reports.sql`, then redeploy the `friends-table` Edge
   Function (the live server is still v9, without the version check and Report).
2. **Contact line:** fill in `CONTACT_LINE` in `src/components/legal/legalText.js`
   (shown in Help and the privacy policy). Apple asks for published contact details
   in apps with chat (1.2).
3. **Legal text:** review the privacy policy, terms and `/delete-account` wording
   (all marked Draft), then set `LEGAL_DRAFT` to false.
4. **PR #84** (sign-in sheet) merges in the Cloud save task. After it, the Apple
   button moves from the Cloud save panel into the sign-in sheet (one line).
5. **Build settings for the app:** the app is built on your computer, so it needs
   the same public settings as Vercel. Copy `VITE_SUPABASE_URL`,
   `VITE_SUPABASE_ANON_KEY` and `VITE_GOOGLE_SIGNIN` into a `.env.local` at the repo
   root (for example with `vercel env pull .env.local`). `.env.local` is ignored by
   git; never commit it.

## Sign-in in the app

6. **Supabase redirect:** Authentication → URL Configuration → Redirect URLs → add
   `com.paulyang.pokertrainer://auth` exactly. Without it the emailed link, Google
   and Apple can't come back to the app (the 6-digit code still works).
7. **Sign in with Apple** (needs the Apple Developer Program, step 9):
   - In Certificates, Identifiers & Profiles: turn on Sign in with Apple for the App
     ID `com.paulyang.pokertrainer`; make a Services ID (for example
     `com.paulyang.pokertrainer.signin`) with Sign in with Apple, domain
     `<your Supabase project ref>.supabase.co`, return URL
     `https://<project ref>.supabase.co/auth/v1/callback`; make a Sign in with Apple
     key and download it (keep the .p8 file private).
   - In Supabase: Authentication → Providers → Apple → on, with the Services ID, Team
     ID, Key ID and the key's secret (Supabase's page explains generating it from the
     .p8). Apple's secret runs out every 6 months; put a reminder in your calendar.
   - In Xcode: Signing & Capabilities → + Sign in with Apple.

## Accounts, signing and builds

8. **Apple Developer Program** ($99 a year) and **Google Play Console** ($25 once):
   sign up yourself; both ask you to accept their agreements.
9. **iPhone build (needs a Mac with Xcode):**
   1. `npm ci`, then `npm run cap:ios` (builds the site, copies it in, opens Xcode).
   2. Target App → Signing & Capabilities: pick your Team (automatic signing). Add
      **Associated Domains** with `applinks:poker-trainer-opal.vercel.app`, and
      **Push Notifications** when you turn push on (step 13).
   3. Put your Team ID into `public/.well-known/apple-app-site-association`
      (replace `REPLACE_WITH_TEAM_ID`), commit, and let the site deploy, so invite
      links open the app.
   4. Run on your own iPhone (cable, or the same Wi‑Fi) and try the test list below.
   5. Product → Archive → Distribute → App Store Connect → upload, then add testers
      in TestFlight.
10. **Android build (needs Android Studio):**
    1. `npm ci`, then `npm run cap:android` (opens Android Studio).
    2. Run on your phone with USB debugging, try the test list below.
    3. Build → Generate Signed App Bundle: make an upload key when asked. Keep the
       key file and its passwords safe and out of the repo (losing it locks you out
       of updates unless you use Play App Signing, which Play offers by default).
    4. In Play Console: create the app, upload the bundle to **Internal testing**,
       add testers by email.
    5. Setup → App signing: copy the **SHA-256 certificate fingerprint** into
       `public/.well-known/assetlinks.json` (replace the placeholder), commit, and let
       the site deploy, so invite links open the app.
11. **Version numbers:** bump `versionCode`/`versionName` in
    `android/app/build.gradle` and the Version/Build in Xcode for each upload.
12. **Icon and splash:** the ones in the projects are placeholder art drawn from the
    site's spade. For designed art, replace `assets/icon.png` (1024×1024) and
    `assets/splash.png` (2732×2732), then run `npx @capacitor/assets generate` on your
    computer.

## Push notifications ("your turn"), when you want them

13. Apple: make an APNs key (Keys → + → Apple Push Notifications service), keep the
    .p8 private. Google: make a Firebase project, add the Android app
    `com.paulyang.pokertrainer`, download `google-services.json` into
    `android/app/` (don't commit it), and add the iOS app with the APNs key.
14. Apply `20270102180000_push_tokens.sql`, put the keys in Supabase secrets, and
    build with `VITE_PUSH=1` in `.env.local`. The sending side in friends-table is
    designed (APP_BUILD.md "Push notifications") and gets built once these exist.

## Store forms (drafts in STORE_LISTING.md)

15. App Store Connect: app record, description, screenshots, privacy policy URL
    (`https://poker-trainer-opal.vercel.app/privacy`), App Privacy answers, age rating
    questionnaire, review notes, then submit for review.
16. Play Console: store listing, Data safety form, content rating (IARC)
    questionnaire, target audience (18+), account deletion URL
    (`https://poker-trainer-opal.vercel.app/delete-account`), then send the
    internal-testing build to review.

## Try on a real phone (Not tested here: no Xcode or Android SDK)

- Open the app with no signal: Trainer and Bots play; Friends says it can't reach
  the table service.
- Sign in with the emailed link, the 6-digit code, Google and (iPhone) Apple; close
  and reopen the app: still signed in; progress matches the website.
- Host a Friends table on the phone, join from the website on a computer; play a hand
  to showdown with an all-in and a side pot; lock the phone mid-hand for 10 s and come
  back: the table catches up; turn on airplane mode and off: "Reconnecting…" then back.
- Send the invite link from the phone; tap it on another phone with the app: it
  opens that table (after steps 9.3 and 10.5).
- Header under the notch, the bottom tabs above the home bar, upright and sideways,
  a small phone and a tablet; the bet slider; the haptic at your turn; the screen
  stays on during a hand; Android's Back closes sheets and asks before leaving a hand.
