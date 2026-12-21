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

1. **Fonts offline:** `index.html` loads Barlow Condensed from Google Fonts, which fails
   with no connection. Bundle the font files in the app.
2. **Notch and home bar:** add `viewport-fit=cover` to the viewport tag and pad the header,
   bottom tabs and action bar with `env(safe-area-inset-*)`.
3. **Touch:** a few controls react to mouse hover or mousedown only; switch them to pointer
   events and keep tap targets at 44px or more (part of the UI polish work).
4. **Native storage:** iOS can clear a web view's localStorage when the phone runs low on
   space. Back `storage.js` with `@capacitor/preferences`, loading everything into memory at
   startup so the screens keep their current synchronous calls.
5. **Game flow out of the screens:** `BotPractice.jsx` and `DealMeIn.jsx` still run the hand
   (deal, streets, showdown, payout) inside React components. Moving that into hooks or plain
   modules makes it testable without a browser. This waits until the UI changes merge.
6. **App polish:** icon and splash art, portrait lock, status bar color, keep the screen
   awake during a hand, optional haptics on actions.
7. **Stores:** Apple Developer and Google Play accounts, test on real phones through
   TestFlight and Play internal testing. The store age-rating forms ask about simulated
   gambling, and a poker trainer counts.

## Day-to-day

```bash
npm run cap:sync      # build the web app and copy it into both native projects
npm run cap:ios       # ...and open Xcode
npm run cap:android   # ...and open Android Studio
```
