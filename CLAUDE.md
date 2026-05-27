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
- `src/lib/rangeData.js` exists but is unused — placeholder for a future range visualization feature
- No standalone Pot Odds calculator UI; the feature lives inside Trainer feedback only
- No undo/rewind during a hand — each decision is final until the hand ends
- Playwright is configured but no test files exist yet

## File Structure

```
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
│   │   ├── DealMeIn.jsx        # Main game orchestrator (largest file ~18 KB)
│   │   ├── ActionButtons.jsx   # Fold/Check/Call/Raise buttons
│   │   ├── RaiseMenu.jsx       # Raise amount selector
│   │   ├── StreetIndicator.jsx # Preflop/Flop/Turn/River progress display
│   │   ├── Scorecard.jsx       # Post-hand review with grade and EV delta
│   │   ├── DecisionFeedback.jsx# Per-decision inline rating badge
│   │   ├── RangeGrid.jsx       # GTO position/action overlay
│   │   ├── StatsPanel.jsx      # Session stats and accuracy tracker
│   │   └── GameOver.jsx        # End-of-session rebuy screen
│   │
│   └── shared/
│       ├── PlayingCard.jsx     # Card rendering (sm/md/lg sizes)
│       ├── CardBack.jsx        # Card back face
│       └── ChipStack.jsx       # Clay chip stack visualization
│
└── lib/
    ├── handEvaluator.js        # Best-5-of-N hand ranking algorithm
    ├── gtoLogic.js             # Opponent AI, GTO ranges, deck utils, board texture
    ├── decisionAnalyzer.js     # Decision grading, EV delta, feedback generation
    ├── storage.js              # localStorage wrapper for stats and chip counts
    └── rangeData.js            # Unused placeholder for range visualization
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
