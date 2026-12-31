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
| Hand rankings, kickers, ties, wheel, steel wheel | Pass | audit-rules R1, R2 |
| Three evaluators agree with an independent reference (60,000 pairs) | Pass | audit-rules R1 |
| Side pots, multiple all-ins, folded money | Pass | audit-rules R3, friend-table, sidepot-logic |
| Split pots and odd chips (left of the button) | Pass | audit-rules R4 |
| Uncalled bets returned | Pass | audit-rules R5, friend-rules |
| Minimum raise, re-raise size | Pass | friend-table "minimum raise" |
| Short all-in doesn't reopen betting | Pass | friend-rules (3 tests) |
| Blinds, button movement, heads-up order, turn order | Pass | friend-table, betting-order, hu-postflop-order.spec |
| Showdown | Pass | friend-table, side-pot-correctness.spec |
| No duplicate cards | Pass | audit-server-sim S5, shuffle |
| 10,000+ hands: chips never change, no stuck hand | Pass | audit-server-sim (10,500 hands) |

### Friends server and data
| Item | Status | Evidence |
|------|--------|----------|
| Hole cards only to their owner, in every reply and push (10,500 hands) | Pass | audit-server-sim S3 |
| Hole cards never reach another browser (real tabs) | Pass | audit-sweep AU-03 |
| Out-of-turn, other-seat and illegal moves refused (server) | Pass | audit-server-sim S4 |
| Same, sent from a modified browser | Pass | audit-sweep AU-04 |
| Host-only buttons refused for guests | Pass | audit-server-sim S4, AU-04 |
| Simultaneous taps, double taps | Pass | AU-05, rapid-input.spec |
| Invite link, join, leave, wrong code | Pass | friends.spec FR-01, FR-03 |
| Refresh mid-hand (host, guest) | Pass | FR-12, AU-06 |
| Disconnect, reconnect, host leaves | Pass | FR-12, friend-reconnect |
| Turn timeouts | Pass | friend-server (unit), audit-server-sim |
| Sync: same chips on every screen | Pass | FR-02, FR-05 |
| Cloud save (fake account), conflicts | Pass | cloud-save.spec, cloud-save unit |
| Database row-level security | Pass | migrations read; live project: both tables have row-level security on (list_tables), Supabase security advisor shows only the intended "no policies" note on friend_tables |
| Real sign-up, log-in, log-out, expired session | Not tested | A3: no accounts made on production; cloud save tested with the fake account only |
| Bots never see other players' cards | Not tested | read in code only (friendBotSituation and tableBots give a bot its own two cards and the dealt board); no test written |
| Slow network, browser Back button | Not tested | not covered by any test in this run |

### Trainer and Bots
| Item | Status | Evidence |
|------|--------|----------|
| Trainer deal, act, grade, result | Pass | trainer-mode, trainer-situations, AU-01/02 |
| Bots cash table, Sit & Go, rebuy, buy back | Pass | full-regression, sit-and-go, buy-back |
| Bots chip conservation | Pass | chip-conservation, soak, chip probe |

### Interface
| Item | Status | Evidence |
|------|--------|----------|
| Every tab and dialog at 390px and 1440px: no console, page or network errors | Pass | AU-01, AU-02 |
| Nothing wider than the screen | Pass | AU-01, AU-02, layout step |
| Every control has a name, images have alt text | Pass | AU-01, AU-02 |
| Keyboard: Tab reaches controls with a visible focus ring | Pass | AU-01, AU-02 |
| Text contrast at least 3:1 | Pass | AU-01, AU-02 (measured from real pixels; text between 3:1 and 4.5:1 and text dimmed on purpose, such as folded players, is listed in the log, not failed) |
| Layout across phone, landscape, tablet, computer sizes | Pass | CI layout screenshots |

## Bug log

| # | Severity | Where | What happens | Cause | Fix | Regression test |
|---|----------|-------|--------------|-------|-----|-----------------|
| B1 | Medium | Friends server | Every bot the host ever added stayed in the table's saved record, with notes on every player ever dealt in. A table where bots come and go grows without end (about 500 bytes a bot; 105 KB after 80 bots), and every move reads and writes the whole record, so the table gets slower. | `addBotAt` made a bot brain and `friendHandFinished` kept reads, but nothing removed them when the bot or player left. | `Table.forgetGone()` keeps brains only for seated bots and reads only for seated or known people, run on every table change. | audit-fixes B1 (fails before the fix, passes after); chaos fuzz seed 7: record 105 KB → brains 1.5 KB |
| B2 | Low | Profile menu, Bots setup, action bar, Hand strength, Odds, Review a hand, Trainer street bar | Small text read at under 3:1 contrast on the dark background or the felt (measured from real pixels in the browser): profile headings, stat labels and hints, avatar names and the cloud-save note (2.3–2.9:1), the Bots tagline (2.25:1) and Reserve (2.3:1), table-level blinds (2.5:1), "Your action" (2.4:1), Hand strength's empty-state words (2.5:1, dimmed by the box's opacity), gold "Your hand"/"The Board"/street labels on the felt (2.7–3.0:1), the strength scale ends, and the yellow words on the amber Raise/Bet button (2.4:1, in every game). | Colours a step too dark for the dark theme (#555, gray-600) and gold at 80% strength on green. | Raised to the theme's own muted grey (`--lobby-muted`) or gray-400, gold at full strength, opacity moved from the words to the card picture, Raise/Bet words light cream. No layout change. | audit-sweep AU-01/AU-02 contrast check |

## Destructive database changes needed

None.

## Settings for Paul (not changed)

- Supabase Auth: leaked-password protection is off (security advisor warning). Turning it on is an account-security setting, so it's left for you.

## Runs

| When | Commit | What ran | Result |
|------|--------|----------|--------|
| Dec 30 00:46Z | ff892c6 | Full CI: unit, 206 e2e, layout, soak, chip probe | 203 e2e passed; AU-01/02 and AU-06 failed from mistakes in the new test (Review tools are tabs, not buttons; reload resume is off in test browsers unless asked). AU-03 (no card leaks, 12 messages over 4 hands), AU-04 (10 bad moves, all refused), AU-05 pass. Layout: no problems. Soak: 0 problems. Chip probe: 0 findings. |
| Dec 30 01:20Z | 4f0d4cc | Full CI | 204 e2e passed; AU-01/02 failed on contrast only (no console, network, overflow, naming or keyboard problems on any screen at 390 or 1440). AU-06 passed (guest reload keeps seat and cards). Fixed in B2; the check now waits for animations to end and lists text dimmed on purpose (folded players) apart. |
| Dec 30 02:20Z | 0259e34 | Full CI | 203 e2e passed, 1 flaky (full-regression 11, passed on retry: it acts once per street and can miss a bot's bet, a known weakness of that test). Layout: no problems. Soak: 0 problems. Chip probe: 0 findings. AU-01/02 still flagged the Raise/Bet button's yellow words (2.4:1, real; fixed in B2) and text cut by the screen's edge (a fault in the check: only whole lines on screen are measured now, and the page is scrolled to check each screenful). |
| Dec 30 03:40Z | 590fbf5 | Full CI | 204 e2e passed, 0 flaky. Layout: no problems. Soak: 0 problems. Chip probe: 0 findings. AU-01/02: every screen clean except avatar names and two profile/cloud-save labels in #666 (2.9:1, real; fixed in B2) and text the check measured under something on top of it (the card picker on Review a hand, a bar on the Trainer result): a fault in the check, which now skips covered text. |
| Dec 30 04:30Z | 35b80a5 | Full CI | **Pass.** Unit: all pass (audit-rules 14/14, audit-fixes 1/1, audit-server-sim 10,500 hands). e2e: 230 passed, 2 flaky (chip-linger W and full-regression 11, both passed on retry; both flaky before this audit), 0 failed. AU-01/02: every screen clean at 390 and 1440. AU-03..06 pass. Layout: no problems. Soak: 0 problems. Chip probe: 0 findings. This is the first run where the slow and Friends projects ran too (earlier failures in the fast project made Playwright skip them). |
| Dec 30 local | b29e4b6 | Server chaos fuzz (12 seeds × 60,000 random requests incl. host buttons, leave, kick, hand-off) and junk-input fuzz (5 × 40,000 requests with bad types) | No crashes, no bad stacks, no stuck hands after B1; B1 found here |

---

# Second audit — Dec 31, 2026 (main be4a623)

An independent pass that didn't read this file until its own testing was done. Branch
`fix/second-audit`. Aimed at the 28 features added Dec 31, unusual stacks, 3+ way all-ins,
players leaving mid-hand, reloads, and whether the tests would notice broken code.

## What ran
| Check | Result | Evidence |
|-------|--------|----------|
| Unit tests on be4a623 | Pass | all files |
| Friends rules fuzz: 24,000 hands, 2–9 seats, stacks from 1 big blind to 400, run it twice on 60% of tables, 3+ way all-ins, players leaving mid-hand, rebuys | Pass | chips conserved every hand, no stuck hand, both run-it-twice boards have 5 distinct cards, the best hand on each board wins on that run |
| Time bank on the server (15 s turn, 30 s bank) | Pass | bank starts when the clock runs out, used time comes off, empty bank checks/folds and sits out |
| Live site, phone (500 px) and desktop: Trainer coach and Try again, keys K and 3, River filter; Friends table with an odd stack (12,345 → blinds 60/120), 15 s clock with the time bank, reload mid-hand, all-ins, invite sheet and QR, closed-table invite link, 404, privacy | Pass except the bugs below | browser session |
| Live database: feedback insert as an anonymous visitor (in a transaction that was rolled back), row-level security on all three tables, delete-account function deployed with JWT check, cloud_saves rows cascade on account delete | Pass | SQL and function source |
| Mutation check: do the tests notice broken run-it-twice code? | **Fail** (T1) | see below |
| First audit "Not tested": bots never see other players' cards | Pass (new test) | `tests/unit/bot-cards-private.test.mjs` |
| First audit "Not tested": browser Back button | Fail (gap) | Back with Help open leaves the page instead of closing Help; tabs aren't in history |
| First audit "Not tested": real sign-up, slow network | Not tested | no production accounts made; this browser can't throttle the network |

## Bug log
| # | Severity | Where | What happens | Fix | Test |
|---|----------|-------|--------------|-----|------|
| T1 | Medium (tests) | Run it twice tests | With run 2 replacing the cards already seen (`twiceFrom = 0`) or both halves judged on board 1, every Friends test passed once the Edge Function bundle was rebuilt. | New test checks run 2 keeps the cards seen before the all-in, each run goes to the best hand on its own board, odd chip to run 1 (400 hands, odd stacks, 2–6 players). Catches all three planted bugs. | friends-extras |
| S1 | Medium | Trainer review after Try again | The review graded only the practice moves (e.g. "Mistake, D, 0/1") while the records counted the first try (which was right). The first try wasn't shown anywhere. | The review now says "Your first try counted: Bet, Best play" and that the grades are for the practice moves. | e2e SA-01 |
| S2 | Low | Trainer lobby | "Your next spot" always said "Any street" whatever street was picked (since Dec 28). | Passes the picked street. | e2e SA-02 |
| S3 | Low | Welcome sheet | Players with saved hands saw the first-visit welcome after the Dec 31 update. | Not shown once any hand has been played. | e2e SA-04 |
| S4 | Low | Privacy, Terms, 404 | The tab bar still marked the last tab as open. | No tab is marked off the lobby. | e2e SA-03 |

Found, not changed (listed as gaps in the Dec 31 feature gap review): Back button; sheets over a running turn clock
(the invite sheet ran a turn into the time bank); the host can't mute or remove a watcher, who can now chat;
the host sees Hands only between hands; feedback inserts have no rate limit; a 54 MB Playwright wheel and a
greenlet wheel sit in the repo root since b5e671f.
