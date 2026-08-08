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
- `src/lib/future/rangeData.js` exists but is unused — placeholder for a future range visualization feature
- No standalone Pot Odds calculator UI; the feature lives inside Trainer feedback only
- No undo/rewind during a hand — each decision is final until the hand ends

### Test Suite Reliability (2026-08-06)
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
scripts/                            # Dev/debug scripts — not part of the app bundle
├── e2e-allin-production.mjs        # Smoke test against production URL
├── test-hand-evaluator.mjs         # Unit: evaluateBestHand/compareHands correctness (48 assertions) — npm run test:unit
├── test-sidepot-logic.mjs          # Unit: buildSidePots/findPotWinners correctness (35 assertions) — npm run test:unit
├── test-sidepot.mjs                # Side-pot chip accounting verification
├── verify-allin.mjs                # Local all-in edge-case verification
└── walk-allin.mjs                  # Step-by-step all-in hand trace

src/
├── App.jsx                     # Root — tab switching between Evaluator and Trainer
├── main.jsx                    # React entry point
├── index.css                   # Design tokens, keyframe animations, Tailwind base
│
├── components/
│   ├── evaluator/
│   │   ├── CardPicker.jsx      # Card selector grid
│   │   ├── CardSlot.jsx        # Clickable slot for selecting a card
│   │   ├── HandResult.jsx      # Hand ranking display
│   │   └── StrengthMeter.jsx   # Equity tier visualization
│   │
│   ├── trainer/
│   │   ├── DealMeIn.jsx        # Main game orchestrator — 1v1 vs AI bot
│   │   ├── StreetIndicator.jsx # Preflop/Flop/Turn/River progress display
│   │   ├── Scorecard.jsx       # Post-hand review with grade and EV delta
│   │   ├── DecisionFeedback.jsx# Per-decision inline rating badge
│   │   ├── RangeGrid.jsx       # GTO position/action overlay
│   │   ├── StatsPanel.jsx      # Session stats and accuracy tracker
│   │   └── GameOver.jsx        # End-of-session rebuy screen
│   │
│   ├── botpractice/
│   │   └── BotPractice.jsx     # Multi-bot game mode (up to 4 bots)
│   │
│   └── shared/                 # Shared components used by both game modes
│       ├── ActionButtons.jsx   # Fold/Check/Call/Raise buttons
│       ├── Card.jsx            # Unified card — face-up or face-down (replaces PlayingCard + CardBack)
│       ├── ChipStack.jsx       # Clay chip stack visualization (hideLabel prop supported)
│       ├── PlayerSeat.jsx      # Player seat — hero / opp / top / side variants
│       ├── PokerTable.jsx      # Shared oval table shell with chip animations
│       └── RaiseMenu.jsx       # Raise amount selector
│
└── lib/
    ├── handEvaluator.js        # Best-5-of-N hand ranking algorithm
    ├── gtoLogic.js             # Opponent AI, GTO ranges, deck utils, board texture
    ├── decisionAnalyzer.js     # Decision grading, EV delta, feedback generation
    ├── storage.js              # localStorage wrapper for stats and chip counts
    │
    ├── poker/                  # Barrel re-exports + shared constants (used by both game modes)
    │   ├── gameState.js        # Re-exports from gtoLogic + STREETS, STREET_LABEL, STARTING_CHIPS, BOT_ACTION_DELAY
    │   └── theme.js            # Visual constants — TABLE, CHIP_GOLD, HERO_AVATAR, botAvatarStyle, CHIP_TEXT
    │
    └── future/
        └── rangeData.js        # Unused placeholder for a future range visualization feature

tests/
├── full-regression.spec.js     # 16-scenario Playwright regression suite
├── fold-no-reveal.spec.js      # Regression: fold must not reveal undealt community cards
└── verify-cosmetic.mjs         # Manual cosmetic-bug verification (6 UI-text/behavior checks) — node tests/verify-cosmetic.mjs, needs vite on :5174
```

## Conventions

### Naming
- Component files: PascalCase (e.g., `PlayingCard.jsx`, `DealMeIn.jsx`)
- Utility files: camelCase (e.g., `handEvaluator.js`, `decisionAnalyzer.js`)
- All components are default exports

### Components
- All functional components — no class components
- Hooks used: `useState`, `useEffect`, `useMemo`, `useCallback`
- No custom hooks — logic lives in component files or `lib/` utilities
- No global state (no Redux/Zustand/Context) — props passed down, callbacks invoked up

### Styling
- Tailwind utility classes inline in JSX
- `index.css` for design tokens (CSS custom properties), keyframe animations, and custom scrollbar styles
- Inline `style={{}}` only for dynamic values (e.g., percentage widths)
- No CSS modules

### Logic Organization
- Poker rules and evaluation logic belong in `src/lib/`, not in components
- `handEvaluator.js` — pure hand ranking (no side effects)
- `gtoLogic.js` — opponent behavior, deck management, board analysis
- `decisionAnalyzer.js` — grading and feedback (depends on handEvaluator + gtoLogic)
- `storage.js` — all localStorage reads/writes go here
