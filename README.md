# Poker Trainer

A Texas Hold'em trainer built with React, Vite and Tailwind.

- **Hand Evaluator:** pick hole cards and a board, see the best hand and its strength.
- **Trainer:** heads-up hands against a bot, with every decision graded and reviewed.
- **Bot Practice:** a table with 1 to 5 bots, each its own blend of habits with moods and reads on you, side pots and hand history.

Progress is saved in the browser. There is no backend.

## Run it

```bash
npm ci          # install (Node 20+)
npm run dev     # http://localhost:5173
npm run build   # production build in dist/
```

## Tests

```bash
npm run test:unit          # engine tests in Node, under a minute (bot soak included)
npx playwright install chromium
npx playwright test        # full browser suite, starts the dev server itself
```

GitHub Actions runs the unit tests and a build on every push (`ci.yml`), and the full
Playwright suite plus layout screenshots and a random-hand soak test on every pull
request (`playwright.yml`).

## Layout

| Folder | What's in it |
|---|---|
| `src/engine/` | Game rules, betting order, side pots, bots and decision grading. Plain JavaScript with no browser code. |
| `src/platform/` | Saving and loading (localStorage today). |
| `src/ui/` | Seat geometry and theme constants. |
| `src/components/` | React screens and shared pieces, by mode. |
| `tests/unit/`, `tests/e2e/` | Node unit tests and Playwright specs. |
| `scripts/ci/`, `scripts/dev/` | Scripts CI runs, and a bot simulation tool. |
| `android/`, `ios/` | Capacitor native projects. |

`CLAUDE.md` has the full file map and coding conventions.

## Deploy

Vercel builds and deploys `main` automatically (`vercel.json` sends every path to
`index.html`). Other branches don't deploy, to stay under the Hobby plan's daily
deployment limit; push a branch to `preview/<name>` to get a preview. See CLAUDE.md → Deploys.

## Mobile

The app is already wrapped with Capacitor for iOS and Android:

```bash
npm run cap:ios       # build, sync, open Xcode
npm run cap:android   # build, sync, open Android Studio
```

See [docs/mobile.md](docs/mobile.md) for what's left before a store release.
