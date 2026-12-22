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
- All saving goes through `src/platform/storage.js`, so moving to native storage is a
  one-file change.
- Test hooks (`window.__POKER_TEST_OVERRIDES__`) only work in dev builds, so they can't
  change a shipped app.

## Left to do, in order

Done since the first plan: the font is bundled with the app (`src/fonts.css`), the
viewport uses `viewport-fit=cover` with safe-area padding on the bottom tabs and action
bar, and tap targets were enlarged in the UI pass.

1. **Native storage:** iOS can clear a web view's localStorage when the phone runs low on
   space. Back `storage.js` with `@capacitor/preferences`, loading everything into memory at
   startup so the screens keep their current synchronous calls.
2. **Top safe area:** check the header under the notch on a real iPhone; only the bottom
   insets are padded today.
3. **Hand flow out of the screens:** `BotPractice.jsx` and `DealMeIn.jsx` still run the hand
   (deal, streets, showdown, payout, animations) inside the components. Their helpers now
   live in `engine/botTable.js`, `ui/botSeats.js` and friends. Moving the hand flow itself
   into hooks only pays off for a React Native rewrite, which Capacitor doesn't need.
4. **Friends tables in the app:** Supabase works the same inside Capacitor; test invite
   links, which open the web site today, and decide whether they should open the app.
5. **App polish:** icon and splash art, portrait lock, status bar color, keep the screen
   awake during a hand, optional haptics on actions.
6. **Stores:** Apple Developer and Google Play accounts, test on real phones through
   TestFlight and Play internal testing. The store age-rating forms ask about simulated
   gambling, and a poker trainer counts.

## Day-to-day

```bash
npm run cap:sync      # build the web app and copy it into both native projects
npm run cap:ios       # ...and open Xcode
npm run cap:android   # ...and open Android Studio
```
