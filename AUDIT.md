# Full bug audit — started Dec 30, 2026

Branch `fix/full-audit`, from `main` at da1501c. One push to `main` at the end, only when
every check below passes. This file is the checklist and the bug log; it is kept up to date
as the audit runs.

## How the audit runs (assumptions, logged)

| # | Assumption | Why |
|---|------------|-----|
| A1 | The real browser is Chromium in GitHub Actions on this branch, against the local dev server (`npm run dev`). | This container has no Playwright browsers, and installing them is an install the project lists. Branches named `fix/**` run CI and make no Vercel deploys (`vercel.json` deploys only `main` and `preview/**`), so pushing the branch uses no deploys. |
| A2 | Friends tests use `?net=local`: the real server code (`friendServer.js`, the same code bundled into the Supabase function) runs in the tabs against IndexedDB. | Test data only; no production tables are touched. |
| A3 | Cloud save is tested with the built-in fake (`cloudFake`), not real accounts. | No accounts are made on production. Real sign-in is "Not tested". |
| A4 | The project has no type checker and no linter set up. They are recorded as "Not set up" and not added. | Adding tooling is a new feature. A syntax check of every source file (`node --check`) stands in. |
| A5 | Hands shown at showdown are public: every player still in at the showdown has their cards turned up for everyone. | That is how the app's rules already work, and the standard rule; folded hands are never shown. |
| A6 | Player identity at a friends table is a 96-bit random id kept in the player's own browser. The server never sends one player's id to another (views, chat and presence carry seat numbers only). | This is the existing design. The audit checks the id never leaks. |
| A7 | Database work is read-only: migrations and policies are read, not changed. | No destructive changes. |

## Map

**Tabs**: Review (Review a hand, Odds, Hand strength), Trainer (Deal Hand, spots, leak finder,
daily practice, play modes), Bots (Cash table, Sit & Go), Friends (lobby, host, join, table).
**Profile menu**: cloud save, chip shop, item shop, stats.
**Dialogs**: LeaveConfirm, RebuyDialog, BuyBackDialog, CloudChoice, TableChat, PlayerCard,
HandHistoryPanel, HostPanel, ChipShop, ItemShop.
**Friends server** (`src/engine/friendServer.js` → `supabase/functions/friends-table/core.js`):
ops `open`, `hello`, `do`, `tick`, `away`, `close`; moves `act`, `sit`, `leave`, `back`,
`sitOut`, `rebuy`, `look`, `chat`; host only `addBot`, `removeBot`, `adjustChips`,
`setChips`, `move`, `hostSitOut`, `kick`, `mute`, `settings`, `deal`, `pause`, `handoff`.
**Data**: Supabase tables `cloud_saves` (row-level security: own row only) and
`friend_tables` (row-level security, no policies: only the function's service key reads it).
Realtime channels `ptp-<code>-<hash of code and player id>` (each player's own pushes) and
`ptt-<code>` (presence: seat number only).
**URL options**: `net=local`, `player=` (only with `net=local` or in development), `table=`.

## Baseline (main da1501c)

| Check | Result | Evidence |
|-------|--------|----------|
| Build (`npx vite build`) | Pass | exit 0, one chunk-size warning |
| Type check | Not set up | no TypeScript in the project (A4) |
| Lint | Not set up | no linter in the project (A4) |
| Syntax check of every .js/.jsx/.mjs (`node --check`) | Pass | no errors |
| Edge function bundle current (`build-friend-server.mjs --check`) | Pass | "core.js is current" |
| Unit tests (58 files) | Pass | "All unit tests passed." exit 0 |
| CI on main da1501c (e2e, layout, soak, chip probe) | Pass | GitHub Actions success |

## Checklist

Legend: Pass (ran, passed), Fail (ran, failed: see bug log), Not tested (with reason).

### Poker rules
| Item | Status | Evidence |
|------|--------|----------|
| Hand rankings, kickers, ties, wheel, steel wheel | | audit-rules R1, R2 |
| Three evaluators agree with an independent reference (60,000 pairs) | | audit-rules R1 |
| Side pots, multiple all-ins, folded money | | audit-rules R3, friend-table, sidepot-logic |
| Split pots and odd chips (left of the button) | | audit-rules R4 |
| Uncalled bets returned | | audit-rules R5, friend-rules |
| Minimum raise, re-raise size | | friend-table "minimum raise" |
| Short all-in doesn't reopen betting | | friend-rules (3 tests) |
| Blinds, button movement, heads-up order, turn order | | friend-table, betting-order, hu-postflop-order.spec |
| Showdown | | friend-table, side-pot-correctness.spec |
| No duplicate cards | | audit-server-sim S5, shuffle |
| 10,000+ hands: chips never change, no stuck hand | | audit-server-sim (10,500 hands) |

### Friends server and data
| Item | Status | Evidence |
|------|--------|----------|
| Hole cards only to their owner, in every reply and push (10,500 hands) | | audit-server-sim S3 |
| Hole cards never reach another browser (real tabs) | | audit-sweep AU-03 |
| Out-of-turn, other-seat and illegal moves refused (server) | | audit-server-sim S4 |
| Same, sent from a modified browser | | audit-sweep AU-04 |
| Host-only buttons refused for guests | | audit-server-sim S4, AU-04 |
| Simultaneous taps, double taps | | AU-05, rapid-input.spec |
| Invite link, join, leave, wrong code | | friends.spec FR-01, FR-03 |
| Refresh mid-hand (host, guest) | | FR-12, AU-06 |
| Disconnect, reconnect, host leaves | | FR-12, friend-reconnect |
| Turn timeouts | | friend-server (unit), audit-server-sim |
| Sync: same chips on every screen | | FR-02, FR-05 |
| Cloud save (fake account), conflicts | | cloud-save.spec, cloud-save unit |
| Database row-level security | | read of migrations |

### Trainer and Bots
| Item | Status | Evidence |
|------|--------|----------|
| Trainer deal, act, grade, result | | trainer-mode, trainer-situations, AU-01/02 |
| Bots cash table, Sit & Go, rebuy, buy back | | full-regression, sit-and-go, buy-back |
| Bots chip conservation | | chip-conservation, soak, chip probe |

### Interface
| Item | Status | Evidence |
|------|--------|----------|
| Every tab and dialog at 390px and 1440px: no console, page or network errors | | AU-01, AU-02 |
| Nothing wider than the screen | | AU-01, AU-02, layout step |
| Every control has a name, images have alt text | | AU-01, AU-02 |
| Keyboard: Tab reaches controls with a visible focus ring | | AU-01, AU-02 |
| Text contrast at least 3:1 | | AU-01, AU-02 |
| Layout across phone, landscape, tablet, computer sizes | | CI layout screenshots |

## Bug log

| # | Severity | Where | What happens | Cause | Fix | Regression test |
|---|----------|-------|--------------|-------|-----|-----------------|
| B1 | Medium | Friends server | Every bot the host ever added stayed in the table's saved record, with notes on every player ever dealt in. A table where bots come and go grows without end (about 500 bytes a bot; 105 KB after 80 bots), and every move reads and writes the whole record, so the table gets slower. | `addBotAt` made a bot brain and `friendHandFinished` kept reads, but nothing removed them when the bot or player left. | `Table.forgetGone()` keeps brains only for seated bots and reads only for seated or known people, run on every table change. | audit-fixes B1 (fails before the fix, passes after); chaos fuzz seed 7: record 105 KB → brains 1.5 KB |
| B2 | Low | Profile menu, Bots setup, action bar, Hand strength, Odds, Review a hand, Trainer street bar | Small text read at under 3:1 contrast on the dark background or the felt (measured from real pixels in the browser): profile headings, stat labels and hints, avatar names and the cloud-save note (2.3–2.9:1), the Bots tagline (2.25:1) and Reserve (2.3:1), table-level blinds (2.5:1), "Your action" (2.4:1), Hand strength's empty-state words (2.5:1, dimmed by the box's opacity), gold "Your hand"/"The Board"/street labels on the felt (2.7–3.0:1), the strength scale ends, and the yellow words on the amber Raise/Bet button (2.4:1, in every game). | Colours a step too dark for the dark theme (#555, gray-600) and gold at 80% strength on green. | Raised to the theme's own muted grey (`--lobby-muted`) or gray-400, gold at full strength, opacity moved from the words to the card picture, Raise/Bet words light cream. No layout change. | audit-sweep AU-01/AU-02 contrast check |

## Destructive database changes needed

None so far.

## Runs

| When | Commit | What ran | Result |
|------|--------|----------|--------|
| Dec 30 00:46Z | ff892c6 | Full CI: unit, 206 e2e, layout, soak, chip probe | 203 e2e passed; AU-01/02 and AU-06 failed from mistakes in the new test (Review tools are tabs, not buttons; reload resume is off in test browsers unless asked). AU-03 (no card leaks, 12 messages over 4 hands), AU-04 (10 bad moves, all refused), AU-05 pass. Layout: no problems. Soak: 0 problems. Chip probe: 0 findings. |
| Dec 30 01:20Z | 4f0d4cc | Full CI | 204 e2e passed; AU-01/02 failed on contrast only (no console, network, overflow, naming or keyboard problems on any screen at 390 or 1440). AU-06 passed (guest reload keeps seat and cards). Fixed in B2; the check now waits for animations to end and lists text dimmed on purpose (folded players) apart. |
| Dec 30 02:20Z | 0259e34 | Full CI | 203 e2e passed, 1 flaky (full-regression 11, passed on retry: it acts once per street and can miss a bot's bet, a known weakness of that test). Layout: no problems. Soak: 0 problems. Chip probe: 0 findings. AU-01/02 still flagged the Raise/Bet button's yellow words (2.4:1, real; fixed in B2) and text cut by the screen's edge (a fault in the check: only whole lines on screen are measured now, and the page is scrolled to check each screenful). |
| Dec 30 03:40Z | 590fbf5 | Full CI | 204 e2e passed, 0 flaky. Layout: no problems. Soak: 0 problems. Chip probe: 0 findings. AU-01/02: every screen clean except avatar names and two profile/cloud-save labels in #666 (2.9:1, real; fixed in B2) and text the check measured under something on top of it (the card picker on Review a hand, a bar on the Trainer result): a fault in the check, which now skips covered text. |
| Dec 30 local | b29e4b6 | Server chaos fuzz (12 seeds × 60,000 random requests incl. host buttons, leave, kick, hand-off) and junk-input fuzz (5 × 40,000 requests with bad types) | No crashes, no bad stacks, no stuck hands after B1; B1 found here |
