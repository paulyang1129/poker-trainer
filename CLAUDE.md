# Poker Trainer — Project Instructions

## Stack
- React (Vite) for the frontend
- Tailwind CSS for styling
- localStorage for persisting user progress (no backend needed to start)
- No TypeScript — plain JavaScript is fine

## Design Style
- Dark theme (deep green felt / casino aesthetic)
- Clean, modern UI — not cluttered
- Mobile-friendly

## Code Rules
- Keep components small and focused (one responsibility each)
- Comment complex poker logic clearly
- Don't install unnecessary packages — keep dependencies lean

## Features to Build (in order)
1. Hand Strength Evaluator — input hole cards + board, get a hand ranking
2. Scenario Trainer — random deal, user picks fold/call/raise, gets feedback
3. Pot Odds & Equity Calculator
4. Session Progress Tracker (wins/losses/accuracy stored in localStorage)

## Poker Rules
- Texas Hold'em only for now
- Standard 52-card deck, no jokers

## Current Status

### Features
| Feature | Status |
|---------|--------|
| Hand Strength Evaluator | Done — card picker, real-time hand ranking, strength meter |
| Scenario Trainer | Done — full preflop→river gameplay, opponent AI, per-decision grading |
| Pot Odds & Equity Calculator | Done (embedded) — integrated into Trainer feedback; not a standalone tab |
| Session Progress Tracker | Done — localStorage persistence, StatsPanel with per-street accuracy and trend sparkline |

### Known Issues / TODOs
- No standalone Pot Odds calculator UI; the feature lives inside Trainer feedback only
- No undo/rewind during a hand — each decision is final until the hand ends

### Test Suite Reliability (2026-08-06)
GitHub Actions runs the whole suite on every pull request (`.github/workflows/playwright.yml`,
Ubuntu runners on mains power), so the battery note below only matters for local runs.

Full-suite Playwright runs **must be on AC power**. A 10x back-to-back run on battery
(2026-08-02/03) showed cascading failures (0→43 of 102 tests) and run times up to 2.2h
against a 4.5m baseline — a macOS battery-throttling signature, not test flakiness. 5/5
reruns on AC power (with `caffeinate`, power state logged via `pmset -g batt` before/after
each run) came back clean at the original 4.4–4.8m baseline. `playwright.config.js` now
carries `retries: 1` as insurance against genuine timing-margin contention (see the `fast`
project note there — pre-action.spec.js and `@realtime`-tagged tests have the least margin),
not as a mask for the power-state issue.

**Caveat for future diagnosis:** all flake verdicts recorded before this date — CC-05, S8,
PA-07/PA-08, HH-04/HH-07, and the project-split fix in `eb1dd29` — predate power-state
checking. Don't cite them as confirmed pre-existing flakiness; the underlying runs may have
been on battery.

## File Structure

```
src/
├── App.jsx, main.jsx, index.css  # Root (tabs + Hand Evaluator screen), entry point, design tokens
│
├── engine/                 # Game rules and bots. Pure JS: no React, window or localStorage,
│   │                       # so it runs in Node tests and can be reused by a native app.
│   ├── handEvaluator.js    # Best-5-of-N hand ranking
│   ├── bettingRound.js     # Seat-ordered action loop (first to act, BB option, bot turns)
│   ├── sidePots.js         # Side pots, uncalled bets, pot winners
│   ├── botBrain/           # How bots decide: blended traits, mood/tilt, reads on players, equity, sizing (see docs/bot-brain.md)
│   ├── gtoLogic.js         # Preflop ranges, deck, positions, fmt; scripted test bots (only for e2e bot hooks)
│   ├── decisionAnalyzer.js # Decision grading, EV delta, feedback text
│   ├── ranges.js           # 13x13 range data for the range grid
│   ├── handHistory.js      # Hand-history record model (saving is in platform/storage.js)
│   ├── constants.js        # STREETS, blinds, STARTING_CHIPS, delays + re-exports from gtoLogic
│   └── testOverrides.js    # The ONLY reader of window.__POKER_TEST_OVERRIDES__ (dev builds only)
│
├── platform/
│   └── storage.js          # Every localStorage read/write: stats, chip bank, hand history, prefs
│
├── ui/                     # Visual helpers with no React: seatLayout.js (seat geometry), theme.js
│
└── components/
    ├── evaluator/          # Card picker, slots, hand result, strength meter
    ├── trainer/            # DealMeIn.jsx (heads-up Trainer screen) + Scorecard, StatsPanel, RangeGrid...
    ├── botpractice/        # BotPractice.jsx (1–5 bot table) + HandHistoryPanel
    └── shared/             # Card, PlayerSeat, PokerTable, ActionButtons, RaiseMenu, ChipStack...

tests/
├── unit/                   # Node scripts (npm run test:unit); each *.test.mjs exits non-zero on failure
└── e2e/                    # Playwright specs (npx playwright test); run against `npm run dev`

scripts/
├── ci/                     # Used by GitHub Actions: capture-layout.mjs (screenshots), soak.mjs (random hands), chip-probe.mjs (stray chips)
└── dev/                    # sim-bots.mjs: prints bot stats from simulated hands (not run by CI)

android/, ios/, capacitor.config.json   # Capacitor native shells (see docs/mobile.md)
docs/mobile.md                          # Plan for shipping to iOS/Android
```

## Conventions

### Naming
- Component files: PascalCase (e.g., `PlayingCard.jsx`, `DealMeIn.jsx`)
- Utility files: camelCase (e.g., `handEvaluator.js`, `decisionAnalyzer.js`)
- All components are default exports

### Components
- All functional components — no class components
- Hooks used: `useState`, `useEffect`, `useMemo`, `useCallback`
- No custom hooks yet — game flow still lives in DealMeIn.jsx / BotPractice.jsx; rules live in `src/engine/`
- No global state (no Redux/Zustand/Context) — props passed down, callbacks invoked up

### Styling
- Tailwind utility classes inline in JSX
- `index.css` for design tokens (CSS custom properties), keyframe animations, and custom scrollbar styles
- Inline `style={{}}` only for dynamic values (e.g., percentage widths)
- No CSS modules

### Logic Organization
- Poker rules, bot behavior and evaluation belong in `src/engine/`, not in components.
  Engine files must not touch `window`, `document`, `localStorage` or React
  (`tests/unit/engine-portable.test.mjs` enforces this). Use `.js` extensions on engine imports.
- Test hooks: read overrides only through `testOverrides()`; it returns `{}` in production builds.
- All saved data goes through `src/platform/storage.js` (one file to swap for native storage).
- Pure visual math (seat positions, colors) goes in `src/ui/`.
