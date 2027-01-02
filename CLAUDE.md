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
- **Lobby look** (Dec 2026, Paul's pick, the same on every tab): a poker-site lobby. Charcoal page (`--page-bg` #141416), black header (`--lobby-header`) with the open tab as a dark red block with a red rule, a gold chip balance and a red + Chips pill; solid panels (`.lobby-panel`: `--lobby-panel` with a `--lobby-line` hairline), red pill buttons (`.lobby-btn`, `.lobby-btn-outline`), gold for money (`--lobby-gold`), green for counts (`--lobby-green`, `.lobby-pill-green`), section titles `.lobby-title`. Type is the bundled Roboto. Tokens and classes in `src/index.css`. The Trainer's start screen is a lobby (`.trainer-lobby`): side menu of filters (SituationPicker), a Deal strip, Quick spots cards (QuickSpots.jsx), accuracy and leaks panels, and More ways to play banners (PlayModes.jsx, which open Bots, Sit & Go or Friends). Paul asked for no gradients and no emoji or spade glyphs as button icons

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
| Hand Strength Evaluator | Done — the **Review** tab (tab id `evaluator`; it replaced the Evaluator and Odds tabs, so the bar has four tabs and a saved `odds` tab opens Review on Odds) has three tools (`EvaluatorTab.jsx`, last choice saved as pref `poker-trainer-evaluator-mode`): **Review a hand** (default), **Odds** and **Hand strength** (card picker, real-time hand ranking, strength meter). Review a hand and Odds stay mounted once opened (`data-tool="spot"` / `data-tool="odds"`) |
| Review a hand (Review tab) | Type in a hand you played, in the app or any other game, and see the odds and the right move at each of your decisions. Amounts in big blinds or in the game's own chips (`units: 'chips'` with `blinds {sb, bb}`; `moneyOf`/`setBlinds` in `engine/spotBuilder.js`; changing the blinds keeps the chip amounts typed). At your turn you enter what you did: the grade, **the odds here** (equity against their likely hands, what a call needs, pot odds, whether the price alone pays) and the reasons show, then *Carry on*. `engine/handReview.js` grades every one of your moves (the hand cut back to just before it) for **How you played it** (each decision, its grade, big blinds given up; tap one for its answer), your equity against the cards they showed street by street, and the Odds hand-off (a decision opens in Odds with its cards, board, pot and call). Quick entry: Fold round to me / Check round to me. *New hand* keeps the last one in **Hands you've reviewed** (pref `poker-trainer-reviewed-hands`, newest 20, cloud-synced). Underneath it builds any spot and gives the right move (`components/evaluator/spot/`): 2–9 players, your seat, one stack for everyone or one per seat (BB), an ante, your cards and the board, then everyone's moves in turn (only legal moves are offered: `engine/spotBuilder.js` replays them with blinds, minimum raises, short all-ins that don't reopen the betting, streets and heads-up order; moves that stop fitting after a table change are taken off). At your decision you pick what you'd do (graded best / close / mistake) or just ask; `engine/spotAdvisor.js` answers with the bots' solid regular (`gto` archetype) with the randomness taken out: before the flop its ranges (open, call, 3-bet, 4-bet, push/fold by seat, raise size and stack), pure pot odds when a call ends the betting, and a chart of the move with all 169 starting hands; after the flop every check, bet size, fold, call and raise is scored in big blinds from equity against each opponent's likely range (narrowed by their actions), fold equity and stack depth. Seeded, so a spot always gets the same answer. Optional: their real cards, for your equity against what they held. The setup is saved (pref `poker-trainer-evaluator-spot`) |
| Scenario Trainer | Done — Deal Hand drops you into a practice situation: 22 hand-written spots (14 heads-up, 8 multiway with three to six players at different stacks) plus about 7,000 generated ones (`engine/situationsGenerated.js`, see Practice situations below) across every seat, street, stack depth and kind of decision. Filters: street (Mix / Preflop / Flop / Turn / River), what you face (Any / First in / Vs a bet / Vs a raise / Vs all-in), stack (Any / Short / Deep), table (Any / Heads-up / Multiway) and your seat (Any / Early / Late / Blinds). Dealt at stack depths from 3 to 200 big blinds so the right play changes with the stacks; you play it out against the opponent brain, and the review grades the key decision against the spot's own answer, then the rest of the hand. The Trainer deals situations only (no fresh random hands) |
| Pot Odds & Equity Calculator | Done — the Odds tool in the Review tab (`components/odds/`, maths in `engine/oddsCalculator.js`): pick your hand, the board (0–5 cards) and up to five opponents (empty slots = any hand) to see each player's equity, win and tie; exact when every deal can be counted quickly (known hands, or one random hand on the turn/river), otherwise 20,000 sampled deals. Enter the pot (including the bet you face) and your call to see the equity you need, the pot odds ratio and whether the call pays (EV of this call only). Pot odds also show inside Trainer feedback |
| Session Progress Tracker | Done — localStorage persistence, StatsPanel with per-street accuracy and trend sparkline |
| Bot difficulty levels | Bots tab setup picks a Table Level: Beginner 500/1,000, Casual 2,500/5,000, Regulars 10,000/20,000, Sharks 50,000/100,000, Pros 250,000/500,000 (`engine/botLevels.js`). Buy-in 100 to 500 BB of the level (min 100K, 500K, 2M, 10M, 50M; max 500K, 2.5M, 10M, 50M, 250M; quick picks 100/200/300 BB and Max; no max in automated browsers unless the `buyInCap` test override is set); a level opens when the bank covers it (a 1M bank opens the first two); `LevelPicker.jsx` draws each level as a colored chip with an unlock progress bar; tougher bot mixes and traits at higher levels (docs/bot-brain.md). Automated browsers start at Beginner unless the `botLevel` test override names one |
| Buy back in (Bots cash table) | Busting at a cash table no longer ends it: the result stays on the table and `BuyBackDialog.jsx` opens (phase `busted`). You buy back in from the bank's reserve, 100 BB up to the table maximum or the reserve (`buyBackRange` in `engine/botLevels.js`; starts on your first buy-in; quick picks 100/200/300 BB and Max), keep your seat and the bots keep theirs; the sitting's summary counts the new chips as brought in. Leave table goes to setup with the session summary. When the bank can't cover 100 BB it offers only the smallest free package, 100K (App passes `freeChips` {amount, readyAt} and `onClaimFreeChips`; claiming it turns the dialog into a buy-in; while it waits the button reads "Free $100,000 in 45m"; Paul asked that nothing bigger is offered there) or leaving. The chip shop's own Free chips tab is unchanged. Clearing every bot still ends the table (gameover); Sit & Go has no rebuys. Tests: `tests/unit/buy-back.test.mjs`, `tests/e2e/buy-back.spec.js` (BB-01..04); e2e loops treat `busted` like `gameover` |
| Chip shop | Header + Chips opens the shop sheet on Free chips (`components/shop/ChipShop.jsx`, rules in `engine/chipShop.js`): free play-money packages, one per lower level's buy-in (100K every hour, 500K every 4 hours, 2M every day; claim times saved by `platform/storage.js`) and a chip-code box. No free refill, and the profile has no Reset progress: a busted bank waits for the next package. A valid code opens an amount box that adds any amount up to 1T. The code is checked against a salted PBKDF2 hash in `platform/chipCode.js` (the code itself is not in the repo); tests swap in their own with the `chipCode` test override. The same box takes a second code, the **items code** (Paul asked Jan 1 2027; also only a hash in the repo, `ITEMS_CODE`, test override `itemsCode`): it makes every item in the item shop yours for free (`unlockAllItems` in `engine/cosmetics.js` saves the collection with `all: true`, so items added later are owned too; no chips taken, what you wear stays), shows "Code accepted" and a See items button (`items-code-ok`, e2e CS-05). No real payments anywhere |
| Item shop | Profile menu → **Shop** (or + Chips → Items, or the small grey bag on the corner of your own avatar at a Bots, Sit & Go or Friends table: `shared/SeatShop.jsx`, PlayerSeat `onShop`, App `openShopAtTable` opens it on Table items, and you stay at the table) opens the Items side of the shop sheet (`components/shop/ItemShop.jsx`, rules and prices in `engine/cosmetics.js`, art in `components/shared/Cosmetics.jsx`): avatar **frames**, **titles**, **table items** (a drink, card guard, trophy… drawn on the felt beside your avatar), **felts** (the table's felt at every table, on your screen only: plain colors and, from 3M, designs woven in (pinstripe, argyle, tartan, ripple, sunburst, galaxy) as faint CSS layers over the spotlight, and from 15M scenes like Galaxy (northern lights, deep sea, lava, rose nebula, firefly forest, frost, twilight: soft glows and small lights, kept dark in the middle), `FELT_DESIGNS`/`feltStyle` in Cosmetics.jsx, the pick in `ui/feltDesign.js`, which `PokerTable` reads, `data-felt`) and **card designs** (backs and faces of every card you see: yours, the board and everyone else's; designs live in `ui/cardDesigns.js`; some backs are painted scenes (Cosmos, Aurora, Ember, Deep sea: `plain` leaves the lattice off); each design has its own plain face, rank ink at least 4.5:1 against it (unit-tested): background, ink and rank lettering, a thin inner border on md/lg cards; small table cards keep the standard bold lettering, and no patterns, glows or rings so faces read cleanly when dealt; the pick lives in `ui/cardDesign.js`, which `Card` reads unless given `design`) bought with play chips from the bank, 100K to 100M (92 items, at least 7 of each kind; card designs 500K to 100M and felts 1M to 75M, dearer than frames and table items as Paul asked). Buy asks once more, an item is yours for good, one of each kind worn at a time (Wear / Take off). Saved by `platform/storage.js` (`loadItems`/`saveItems`, key `poker-trainer-items`, cloud-synced, `poker-items-changed` event). Only chips off a Bots table can be spent: BotPractice registers its reserve with `platform/tableChips.js` (`spendableChips`), and the buy is a `'shop'` bank change that comes off the reserve. `SeatAvatar` takes `look` ({ frame, table }); your look (`lookOf`) goes to the Trainer, Bots and Friends seats. At a Friends table a seat carries `look` (`sitDown`, `setLook`, `viewFor`, `cleanHandoffTable`, all through `cleanLook`); a guest sends `{ t: 'look' }` when it changes, so everyone sees it at once (card designs stay on each player's own screen); a non-host taps a person's seat for their card (`PlayerCard.jsx`: name, title, items), the host sees titles in Host controls. Tests: `tests/unit/item-shop.test.mjs`, `tests/e2e/item-shop.spec.js` (IS-01..10), capture-layout `itemShop` |
| Sit & Go tournaments | Bots tab setup switches between Cash table and Sit & Go (`TableModeSwitch.jsx`, pref `poker-trainer-botMode`). You and 1–5 bots each pay the level's minimum buy-in as the entry (100K, 500K, 2M, 10M, 50M; the level also sets the bots' toughness), everyone starts on 3,000 tournament chips at 25/50 (60 BB), blinds rise every 8 hands (Regular) or 4 (Turbo) through `SNG_BLINDS`, no rebuys. Prize pool = entry × players: winner takes all with 2–3 players, 65%/35% with 4–6. Players out in the same hand finish by their stack at the deal (ties share). Leaving early finishes you in the worst open place (paid if it's in the money). Rules in `engine/sitAndGo.js` (tests/unit/sit-and-go.test.mjs also plays whole tournaments with `simTable` and rising blinds); screens `SitAndGoSetup.jsx` / `SitAndGoResult.jsx`; BotPractice runs the hands (tournament chips never touch the bank; the entry leaves the bank at Start and the prize goes in when you finish). Results saved by `recordSngResult` (key `poker-trainer-sng-results`, last 50). A reload mid-tournament brings back the hand being played (see the reload note below). e2e: `sngStack` test override sets every starting stack (tests/e2e/sit-and-go.spec.js) |
| Player stats (profile) | The profile menu shows lifetime stats from every hand you play, with All / Trainer / Bots / Friends tabs: hands, hands won %, net in big blinds, plays hands (VPIP), raises preflop (PFR), aggression (bets+raises out of bets, raises and calls), sees the flop, showdowns won, biggest win, Trainer grade, and a play style word after 20 hands. Rules and per-table hand summaries in `engine/playerStats.js` (a Trainer spot's set-up action doesn't count as yours); saved by `platform/storage.js` (`recordPlayerHand`, key `poker-trainer-player-stats`) with no reset; drawn by `components/profile/ProfileStats.jsx`. Friends views carry the hand's public action log (`view.hand.log`) so every player's browser can count its own hands |
| Hand replayer | Bots tab Hand History → a hand → "Replay this hand" steps through it one move at a time (Back / Play / Next, arrow keys, street chips, "Skip to your next decision"), with the board, pot, every seat's stack and bet as they were. At each of your decisions it shows what you faced (amount to call, pot) and the advice saved with the hand. Play stops at each of your decisions. Frames built by `engine/handReplay.js` (pure); drawn by `components/botpractice/HandReplayer.jsx`; the grade badge and advice rows live in `botpractice/gradeView.jsx` |
| Leak finder | The Trainer's start screen lists your worst leaks, at most three (`components/trainer/LeakFinder.jsx`, rules in `engine/leakFinder.js`): four kinds of mistake from what you did in each graded spot (folding too often, calling when you should fold, checking or calling when you should bet, betting at the wrong time), streets and single spots you keep getting wrong (drill stats), short-stack spots that go worse than deep ones, and table-play style from the profile stats of Bots + Friends hands (too tight, too loose, calling instead of raising, passive, losing showdowns). Each leak gives the evidence in words and a Practice button: Deal Hand then deals only that leak's spots (half the time ones you got wrong) with a running score, until Stop. Every graded spot is saved by `platform/storage.js` (`recordSpotGrade`, key `poker-trainer-spot-grades`, last 200) |
| Cloud save | Profile menu → Cloud save: sign in with an emailed link (or the 6-digit code in it) or Google, and your chips, chip-shop claims, lifetime and Trainer stats, spot results and leak-finder grades, Bots hand history, Sit & Go record, name, avatar and table picks follow your account between devices (`platform/cloudSync.js`, rules in `engine/cloudSave.js`, UI `components/profile/CloudSave.jsx` and `CloudChoice.jsx`). One row per account in Supabase table `cloud_saves` (`supabase/migrations/…_cloud_save.sql`, Row Level Security: own row only) holding a snapshot of the synced localStorage keys (`SYNCED_KEYS`; storage.js fires `poker-saved-data-changed` on each change) and a revision. First sign-in on a device: empty cloud takes the device's progress, an empty device takes the cloud's, both with progress → the player picks one. Changes are sent ~2s later, each building on the last revision it saw; if another device saved in between nothing is overwritten and the player is offered the newer save. A linked device loads a newer save before the app draws (`startCloud` in main.jsx). Google button shows when Vercel env `VITE_GOOGLE_SIGNIN=1`. Keys in a cloud save that this version doesn't know (a newer app version saved them) are kept from each row read (`unknownItems`, storage `poker-trainer-cloud-unknown`) and sent back with every save (`withUnknownItems`), so an older app version or an old open tab never deletes them (Jan 2 2027, APP_READINESS.md R1). e2e: the `cloudSave` test override swaps in `platform/cloudFake.js` (code 123456), see tests/e2e/cloud-save.spec.js |
| Play with friends | Friends tab — host a table, friends join by 5-letter code (tap to copy) or invite link (?table=CODE), up to 9 seats, host sets everyone's starting stack (100,000 by default), blinds 1/100 of the stack (blindsForStack: 100,000 → 500/1,000), drawn with the Bots table's components (FriendsFelt.jsx), play chips only; the host can put bots in empty seats |

### Feature gap build (Dec 2026, docs/FEATURE_GAPS.md)
Paul picked 28 of the 32 gaps (not #8 Bots coach hints, #9 practice any level, #10 Bots stack depths, #30 bot style tags). What each added, and where:
- **Settings** (header gear or Profile → Settings, `components/settings/SettingsSheet.jsx`; rules `engine/settings.js`, live store `ui/settings.js`, key `poker-trainer-settings`, synced): four-color suits, amounts in BB (`formatTableAmount`, `shared/useMoney.js`, `ui/tableMoney.js`), animation speed (`data-motion` on html), coach mode, sounds + volume, haptics, Trainer difficulty. Automated browsers default coach and sound off.
- **Coach mode** (`trainer/CoachPanel.jsx`, grading words `engine/trainerGrade.js`): stops at the key decision with the verdict, the pot odds line and Try again / Continue. A retry is practice: nothing is recorded for it. The hand grade is capped at C when the key decision was a mistake.
- **Review queue** (`engine/reviewQueue.js`, `trainer/ReviewQueue.jsx`, key `poker-trainer-review-queue`, synced): misses come back after 1, 3, 7, 21 days; Deal due spots runs them with a score; chart-quiz misses go in too.
- **Help and welcome** (`components/help/`): sections with ids (`#help/<id>` opens one), positions diagram, rankings, keys, feedback form (`platform/cloudSync.sendFeedback`, table `feedback`, applied Dec 31: anyone may insert, nobody may read from the app), the first-visit welcome.
- **Charts** (Review → Charts, `engine/charts.js`, `evaluator/ChartsTool.jsx`): first-in and vs-open charts from `spotAdvisor` at 100/40/20 BB, quiz, push/fold at 10/7/5 BB. **Drills** (`engine/oddsDrill.js`, `evaluator/DrillsTool.jsx`): pot odds, equity guess, call or fold.
- **Invite** (`friends/InviteSheet.jsx`, QR code by `engine/qrCode.js`), link previews and icons in index.html/public, the invited lobby with avatar pick.
- **Your data, privacy, terms, 404** (`profile/YourData.jsx`, `legal/`, `ui/route.js`): download everything (`engine/dataExport.js`), erase this device, delete the account (`supabase/functions/delete-account`, deployed Dec 31). The legal text is a draft (`LEGAL_DRAFT`) for Paul to review.
- **Pre-actions**: Fold (checks when free), Check/Call (called off if the bet grows), **Call any** (calls any bet), Raise. Unbet raise sizes ⅓, ½, ⅔, ¾ and Pot; facing a bet still 2×, 3×, Pot, All In (a unit test pins those).
- **Keys** (`ui/shortcuts.js`): F fold, C/K check or call, R/B raise, 1–9 raise sizes, Enter confirm, Esc close, ? Help at the keys. Nothing acts while typing or with a dialog (`[aria-modal]`) open.
- **Sounds** (`ui/sound.js` plays them with Web Audio; `ui/soundSynth.js` builds them from numbers, no files, so they work offline; `shared/useTableSounds.js`): chips on a bet (a few clay chips clacking on a stack), cards snapped on the felt (one card, your two, a flop's three), fold (cards slid into the muck), check (two knocks), your turn (a soft two-note chime, + haptic), win (the pot raked in). Each has 4 seeded versions so repeats don't sound copied. Jan 2027, Paul asked for sounds like a normal poker site (the old ones were oscillator beeps). Only for the table on screen. Test: `tests/unit/table-sounds.test.mjs`.
- **Progress over time** (`engine/progress.js`, `trainer/ProgressCard.jsx`, key `poker-trainer-progress`, synced): spots and right answers per week (26 weeks kept, built from the grades the first time), the 8-week chart, the trend, accuracy by street / what you face / stack, the weakest area.
- **Friends hands and ledger** (`engine/friendHands.js`, `friends/TableHandsSheet.jsx`): each finished hand this tab saw (sessionStorage `poker-friends-hands-<code>`, last 30), nets by player, copy, Review this hand (`friendToRecord` → `handToSpot`). The server keeps no history.
- **Share a hand** (`engine/handText.js`, `shared/CopyHandButton.jsx`): Bots history, Friends hands and the Trainer review copy a hand as text.
- **Sit & Go review** (`engine/sngReview.js`, in `SitAndGoResult.jsx`): this tournament's hands (by `sng.startedAt`), decisions, worst mistakes, biggest pots, each with Review.
- **Antes**: from Sit & Go level 7 (300/600) an ante of 1/8 BB (`anteFor`, `blindsAt().ante`). Recorded as `action: 'ante'`: straight into the pot, never part of a street bet (handReplay, handToSpot → `setup.ante`, handText, `recordToHistory` and the history panel all skip it as a bet). `simTable` plays antes too.
- **Friends turn clock and time bank** (server, `engine/friendServer.js`): the host picks 15/30/60 seconds a turn (`TURN_SECS`, record `turnSecs`) and a time bank of 0/30/60 (`BANK_SECS`, `bankSecs`, used ms in `banks`); a turn that runs out goes on to the bank (`inBank`, meta `inBank`, `myBankMs`); used time is gone for the table; setting the bank again refills everyone's. Host panel → Turns (`HostPanel.jsx` TimingSettings).
- **Emotes** (`EMOTES` in `engine/tableChat.js`): words, not pictures; `{ t: 'emote', e }` from a seated player, pushed as `{ t: 'emote', seat, e, at }`, not kept, 4 per 10 s; shown as a seat bubble for `EMOTE_MS`; buttons in the chat panel.
- **Watchers**: the count comes from presence (seat -1, `tableSession` meta `watchers`), shown on the table bar; a watcher can chat at server tables (lines `seat: -1, watching: true`; the old host-run `HostSession` still refuses).
- **Run it twice** (`setRunTwice`, `settings.runTwice`): a second board is dealt at the start (`hand.board2`); an all-in before the river marks `twice`/`twiceFrom`; `showdownTwice` splits each pot in two (odd chip to run 1); `result.runs`; views carry `board2`; the felt shows Run 2 under the board and the result lists both runs.
- These four change the Friends server: `supabase/functions/friends-table/core.js` was rebuilt (`node scripts/build-friend-server.mjs`) and the Edge Function has to be redeployed for the live site.
- **Badges** (`engine/achievements.js`, `profile/Badges.jsx`, key `poker-trainer-achievements`, synced): 7 badges worked out from saved data, kept once earned, New until the profile shows them.
- **Accessibility**: card names (`role="img"`), gold focus ring, `shared/useDialogFocus.js` (focus in, Tab kept inside, focus back) on the dialogs, pre-action text at 6.8:1 or better with `aria-pressed`.
- **Install as an app and analytics** (`platform/webApp.js`, `public/sw.js`, `public/manifest.webmanifest`): the service worker and Vercel Web Analytics load only in production over https, not in Capacitor or automated browsers. Web Analytics has to be turned on in Vercel.
- App readiness (Jan 2 2027): `APP_READINESS.md` (verdict, blockers, store rules, Capacitor recommended); `tests/unit/readiness-sim.test.mjs` plays the Friends server with run it twice, rabbit hunt, a watcher, refreshes and Friends Sit & Gos and checks chips, stuck hands and hidden cards.
- **Readiness blockers fixed (Jan 2 2027, APP_READINESS.md blockers 2, 3, 5):**
  - **Version check** (`engine/protocol.js`): `PROTOCOL_VERSION` (2: the first copy that sends a version; a request with none counts as 1) and the server's `MIN_PROTOCOL` (1, so nobody is turned away yet). Every Friends request carries `{ protocol, app }` (`platform/appVersion.js` `withVersion`, added in both `friendServerNet` calls; `app` is `__APP_VERSION__`). `handleRequest` answers `{ t: 'upgrade', msg: UPDATE_MSG }` ("Please update Poker Trainer to keep playing.") before anything else to a protocol below `MIN_PROTOCOL` (tests pass `ctx.minProtocol`; e2e override `friendMinProtocol` in ?net=local). `TableSession` turns it into a closed table with that message (open, join, a reply or push); the invite check and the lobby show it. To turn old copies away: raise `MIN_PROTOCOL`, rebuild core.js, redeploy friends-table. Raise `PROTOCOL_VERSION` when requests change in a way an older copy can't follow.
  - Cloud save rows carry `app`, `protocol` and `minProtocol` (`stampSave`, `CLOUD_MIN_PROTOCOL` 1) next to `v` and `items`. A row whose `minProtocol` is above this copy's protocol (`saveNeedsUpdate`) is neither loaded nor written: cloud status `upgrade` (sticky until sign-out), shown by `CloudSave.jsx` with the update line.
  - **Word filter** (`filterChatWords` in `engine/tableChat.js`, via `cleanChatText(text, { filter: true })` in `chatEntry`, so only typed chat on the server): a short built-in list of slurs and sexual terms, whole words only, letter swaps (0→o, 1→i, 3→e, 4→a, 5→s, 7→t, @, $), dots/dashes inside a word and stretched letters (never fewer letters than the word has, so "Niger" and "cons" pass); replaced by asterisks of the same length. Names, notes, quick messages and lines arriving at a screen are not filtered.
  - **Hide this player's messages** (non-host `PlayerCard.jsx`, other people only): chat lines carry `key` = `watcherKey(code, playerId)` (a hash, never the id) and `meta.seatKeys` gives each seat's key; `TableScreen` keeps hidden keys per table in `poker-trainer-chat-hidden` (storage `loadHiddenChat`/`saveHiddenChat`, this device, never synced, newest 20 tables) and filters lines, bubbles, unread and emotes with `visibleChat`. Notes always show.
  - **Report this player** (same card, one more tap): server op `report` `{ m: { seat } }` → reply `reported: { name, msg, left }` and `res.reports` rows `{ table_code, reported_name, reported_key, reporter_key, chat (last REPORT_CHAT_LINES = 20), created_at }`; `REPORTS_PER_PLAYER` 3 per reporter per table (`record.reportCounts`, by hash); no push, nobody told. `index.ts` inserts the rows into `friend_reports` (migration `20270102120000_friend_reports.sql`: RLS on, no policies, no grants) before replying; ?net=local puts them in `window.__friendReports`. The host has no card (Host controls mute and remove instead).
  - **Contact and legal draft**: Help → Contact and chat safety (`SAFETY_FACTS`, `CONTACT_LINE`); `legalText.js` adds draft sections (`draft: true` shows a Draft tag): Contact (`CONTACT_LINE` "Contact: [Paul to fill in]"), How to delete your account (`DELETE_STEPS`), Adults only (18+, replacing the under-13 line), Reports on players, Chat and reports. `LEGAL_DRAFT` stays true.
  - Tests: `tests/unit/readiness-blockers.test.mjs`; e2e `friends-safety.spec.js` (SF-01..05, friends project), HP-01 covers the new Help section.
- Tests: `tests/unit/must-haves.test.mjs`, `tests/unit/should-haves.test.mjs`, `tests/unit/friends-extras.test.mjs` (run it twice: run 2 keeps the cards already seen, each run goes to the best hand on its own board, the odd chip to run 1), `tests/unit/bot-cards-private.test.mjs` (a Friends bot's move doesn't change when only cards it can't see change); e2e `trainer-coach`, `review-queue`, `help`, `charts`, `settings`, `account-data`, `should-haves`, FR-20/FR-21/FR-22 in `friends.spec.js`, PA-12 in `pre-action.spec.js`.

### Second gap build (Dec 31 2026, poker-trainer-review/second-audit/FEATURE_GAPS.md, all 16)
- **Back button** (`ui/backStack.js`, `shared/useBackClose.js`): every sheet and dialog (Sheet.jsx, profile, shop, host panel, chat, player card, hand history and its hand and replay, LeaveConfirm, table hands' replay) takes a history entry; Back closes the top one, its own button gives the entry back (a push made while a back is on its way waits for it). Tab changes push `{ ptTab }` entries (no `?tab=` in the address); under the first sits a `ptFloor` entry: Back onto it during a hand asks "Leave Poker Trainer?", else goes on out. Ids only grow (microseconds), so entries from before a reload are skipped. Tests: unit back-button, e2e back-button (BK-01..06).
- **Your turn under sheets** (`ui/yourTurn.js`, `shared/YourTurnStrip.jsx`): the Friends table publishes your turn's seconds; every sheet shows "Your turn · 12s · Back to the table" (the button closes the sheet and opens the Friends tab, `OPEN_TAB_EVENT`). Invite and Table hands close when your turn starts; at 5 seconds the your-turn sound and buzz play again (`crossedWarning`). Bots tables have no clock, so no strip there.
- **Watchers** (server): host-only `muteWatcher {watcherKey, on}`, `removeWatcher {watcherKey}` (banned like a kick), table setting `watcherChat` (default on; off refuses watchers with `WATCHER_CHAT_OFF_MSG`). The host's `meta.watcherList` names watchers with `watcherKey(code, id)` (a hash), never an id; `meta.meMuted`. Host controls → Watchers; the host's "N watching" button opens it. Tests: unit watchers.
- **Hands and ledger** for the host during a hand: a button in Host controls.
- **Reminders** (`engine/reminders.js`, `platform/reminders.js`, `public/sw.js` periodicsync + notificationclick): Settings → Trainer → Remind me when spots are due (`settings.reminders`, off by default; asks the browser). One notice a day, 9 AM–10 PM, while the app is open; an installed app with periodic sync gets it from the service worker, which reads the cache `poker-trainer-meta` (kept on activate). Test override `reminders` keeps notices in `window.__reminders`.
- **Flop textures and saved drills**: `TEXTURE_FILTERS` / `flopTexture` in situations.js (Dry, Wet, Paired, Monotone from the variant's board spec) threaded through `situationsInGroup`, `handsIn`, `resolveFilters` (texture falls back last), `pickSituation`, `pickVariantIndex`, `dealSituation`/`dealMultiway`, `difficulty.variantsFor`; pref `poker-trainer-situation-texture`. "Save these filters as a drill" (`engine/customDrills.js`, pref `poker-trainer-custom-drills`, 8 at most) shows them first in Quick spots.
- **Results graph** (`engine/results.js`, storage `recordResultHand`, key `poker-trainer-results`, last 500; `profile/ResultsGraph.jsx`): each Bots and Friends hand adds big blinds won; heads-up all-ins before the river with both hands shown add the all-in EV (seeded equity) to the dashed line. Sit & Go hands are left out.
- **Friends replayer**: Table hands → a hand → Replay this hand (HandReplayer on `friendToRecord`).
- **Error reports** (`engine/errorReport.js`, `platform/errorReports.js`, table `client_errors`, migration `…_client_errors.sql`): the error screen, script errors and unhandled rejections send message, own-file stack lines, screen, version (`__APP_VERSION__` from Vercel's commit), and a random browser id (`platform/visitor.js`); emails and long numbers blanked; one per message, five per load; built app only (override `errorReports` keeps them in `window.__clientErrors`). Database trigger caps 10 an hour per visitor or IP hash, 2,000 a day.
- **Feedback limit** (migration `…_feedback_limit.sql`): trigger refuses 3 a minute or 20 a day per visitor (and IP hash) and 500 a day in all with `rate_limited`; the form says to try later. The IP is only kept as an md5 hash.
- **Invite check**: server op `peek` (saves nothing) — an invite link to a closed, unknown or banned table says so before asking for a name (`friends-invite-gone`).
- **Run it twice, your choice**: Settings → Run it twice at friends tables (`settings.runItTwice` 'twice'|'once'), sent as `{ t: 'runPref', twice }` (seated only; `state.runPrefs` keeps "once"). With the host's run it twice on, an all-in runs twice only when everyone still in wants it, else `hand.runOnce`.
- **Rabbit hunt**: host setting `rabbitHunt` (`setRabbitHunt`); after a hand that ended before the river, `view.hand.rabbit` holds the cards that would have come (never during the hand).
- **Friends Sit & Go** (`engine/friendSng.js`, `state.sng`): Host controls → Sit & Go (Regular / Turbo) between hands: everyone seated and playing (bots too) starts on the table's starting stack, blinds on the Bots schedule scaled to the stack (3,000 = 25/50) before each deal, no rebuys, no newcomers, no bots added or removed and no chip changes while on; places by `bustPlaces`; when one is left (or only bots), prizes (`payouts`) become the stacks, the table's own blinds come back and dealing pauses. Every chip is kept (tested). View `sng` (no ids); stop and clear are host moves.
- **Weekly challenges** (`engine/challenges.js`, key `poker-trainer-challenges`, `trainer/WeeklyChallenges.jsx`): three a week from a fixed list, picked by the week; progress from this week's spot grades; met ones kept; badge `challenge-1`.
- **Mixed strategies** (Settings → Trainer, `settings.mixed`): `gradeSituationDecision(deal, action, raiseTo, { mixed })` counts a variant's `ok` play as right in a close spot and adds `mix` (the written answer about 70%, the close play `MIX_SECOND_PCT`).
- Server changes (watchers, peek, runPref, rabbit hunt, Sit & Go): core.js rebuilt; the Edge Function needs a redeploy. Unit tests: second-gaps, watchers, back-button. E2E: back-button, second-gaps (SG-01..06), friends-second (FS-01..05, in the friends project).

- **Live state (Jan 2 2027):** the readiness-blocker fixes are on main, but the live Friends server is still v9 until Paul redeploys `friends-table` (core.js now has the version check, word filter, chat keys and the report op; until then the live server ignores the version, doesn't filter, and answers Report with an error). `…_friend_reports.sql` is written and **not applied**, like the two below.
- **Live state (Jan 1 2027):** the app and Friends server v9 are live. The two migrations (`…_feedback_limit.sql`, `…_client_errors.sql`) are **not applied yet** (Paul chose to go live without them). Until they are, `sendFeedback` retries without the `visitor` column and `sendClientError` stops after the first "no such table" answer (`platform/cloudSync.js`), so nothing breaks; feedback has no rate limit and error reports go nowhere. Friends server v9's `index.ts` imports `core.js` from jsDelivr at commit 198c8ae (the repo copy imports `./core.js`; either works, the bundle is made at deploy).

### iPhone and Android app (Jan 2 2027, APP_BUILD.md, branch fix/capacitor-app)
- Capacitor 8, bundled (no `server.url`). App-only code asks `isNativeApp()` (`platform/native.js`, reads `window.Capacitor`); the website loads no plugin. Plugins: `@capacitor/preferences`, `app`, `haptics`, `status-bar`, `push-notifications`, imported with `import()` on first use.
- `main.jsx` runs `startNativeApp()` (`platform/nativeStart.js`) before cloud save: native storage (`platform/nativeStorage.js`: every localStorage write also goes to Preferences, loaded back before the app draws), `appUrlOpen` (sign-in `com.paulyang.pokertrainer://auth` → `cloudSync.finishAppSignIn`; invite links → restart on `?table=`; `platform/appLinks.js`), `resume` → `APP_RESUME_EVENT` (tableSession resync, friendNet wake, cloud checkForNewer), status bar, push (`platform/push.js`, off until `VITE_PUSH=1`, asked once at the first Friends seat, token saved with a SHA-256 of the player id to `push_tokens`, migration not applied).
- In the app: Supabase auth uses PKCE with `AUTH_REDIRECT`; Sign in with Apple on iOS (`profile/AppleSignIn.jsx`, in CloudSave.jsx until PR #84 lands); invite links use `PUBLIC_SITE`; haptics via `@capacitor/haptics`; screen awake during a hand (`ui/wakeLock.js`, `shared/useKeepAwake.js` in App); `html[data-native-app]` CSS (bet slider `.bet-slider`, no tap flash). Header has `.app-header` (top safe area, everywhere).
- Tables: `meta.slow` → "Reconnecting…" (`friends-slow`) after `SLOW_MS` 3 s without an answer.
- `/delete-account` page (`legal/DeleteAccountPage.jsx`, `deleteRequest.js`; feedback kind `other`, page `delete-account`).
- Universal/App Links files in `public/.well-known/` (placeholders for Team ID and signing fingerprint); vercel.json serves the AASA as JSON.
- Paul's steps: OWNER_STEPS.md. Store drafts: STORE_LISTING.md. Tests: `tests/unit/native-app.test.mjs`.

### Play with friends (how it works)
- A server runs the table, not anyone's browser: `engine/friendServer.js` (`handleRequest(record, req, ctx)`, pure: the
  rules of `engine/friendTable.js` plus clocks, bots, chat and host checks) inside the Supabase Edge Function
  `supabase/functions/friends-table` (`index.ts` loads `core.js`, the bundle `node scripts/build-friend-server.mjs` makes
  from src/engine; commit it after changing the rules, tests/unit/friend-server.test.mjs fails if it's stale). The function
  is deployed to Supabase on its own (not by a Vercel build). Each table is one row of `friend_tables` (migration
  `…_friend_tables.sql`, RLS on with no policies: only the function's service role reads it), saved with a rev check so
  two moves at once never overwrite each other. Every browser only ever gets `viewFor(state, itsId)` (own cards + what's
  public). A refresh, the host's included, is just `hello` again: same seat, same cards, the hand goes on.
- Browser side: `components/friends/tableSession.js` (`TableSession`: open/join, send moves, `detach` / `leaveSeat` /
  `close`) over `platform/friendServerNet.js` (`call` = POST to the function with `x-region: us-west-2`, next to the
  database; pushes arrive on Realtime channel `ptp-<CODE>-<hash of code+player id>`, which only that player can name;
  presence on `ptt-<CODE>` says who's online, `meta.connected`). The server has no timers: clocks are deadlines in the
  record and `meta.dueMs` says when the next is due; the lowest online seat sends `{ op: 'tick' }` then, the others 1.2s
  later each in case it's gone. A seat offline 20s (presence) that the server hasn't heard from is reported (`op 'away'`)
  and sat out; only a seated player may report, and so the server always hears from a seated player whose tab is open,
  `TableSession` sends a heartbeat `tick` whenever it has sent nothing for 8s (`HEARTBEAT_MS`), hidden tab or not
  (the server saves `seen` to 10s steps, `SEEN_BUCKET_MS`, so "heard from" counts from the end of the saved step). A table gone quiet (a
  missed push) is asked for again with `hello` (12s in a hand, 30s between), and so is one whose `meta.chatSeq` is ahead
  of the chat this screen has. Each move carries `turn` (`actTurnKey`: hand, street, seat, actions so far); the server
  refuses a move whose turn has moved on. Player ids are letters, digits, `-` and `_` only (`cleanPlayerId`; never a name
  objects already have, like `__proto__`); `?player=NAME` (a fixed id, for testing) only works with `?net=local` or in
  development. At most 20 people who aren't seated get each change (`MAX_WATCHERS`, most recently seen first). A closed
  table's row stays as `{ closed: true }` until it's cleared, so a late visitor is told the host closed it. Needs Vercel env vars `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` (see .env.example).
  `?net=local` runs the same server code in the tabs against IndexedDB (one request at a time by Web Locks) with
  BroadcastChannel for pushes and presence (tests/e2e/friends*.spec.js). Request round trips: `window.__friendsRoundTrips`.
- `components/friends/friendSession.js` still holds the old host-run `HostSession`/`GuestSession` (and friendNet.js its
  transports, with their unit tests); the Friends screen no longer uses them, only `preActionMove` and `closeNeedsConfirm`.
- Bots: the host taps "+ Bot" on an empty seat (or "+ Add a bot" between hands) and "BOT ✕" to take one off. The
  server runs them with the same brains as the Bots tab (`engine/botBrain/friendBots.js`; brains and reads live in the record),
  each acting after 0.7–1.5s. Bots are never away, take a fresh stack at the next deal when they bust, and a hand only deals
  while at least one person is dealt in. Guests can't add bots or use a `bot-` id.
- Host controls: the host taps "Host" in the table bar for `HostPanel.jsx` (every player, then the table settings), or
  taps a player's seat (their own avatar for themselves) for just that player, with "All players and table settings" to
  widen it. A hint under Deal says "Tap a player to change their chips or seat". Per player: give or take chips
  (`adjustChips`), set the stack to an exact amount (`setChips`; not while that player is still in the hand being played,
  and it replaces a give/take waiting for the hand to end), move them to an empty seat (`moveSeat`: the panel closes, the
  empty seats on the felt say "Move here", Cancel in the banner; with no hand on it happens now and clears the last
  hand's cards off the felt, during a hand it waits until just before the next deal (`state.pendingMoves`, the seat is
  kept free, `view.seats[i].movingTo`, "Stay here" calls it off); the button stays where it was; everyone gets a note
  from `lastMove`), sit a player out (`hostSitOut`), remove a player for good (`kickPlayer`: their screen closes with
  "The host removed you from this table." and they can't sit at that table again; a bot is just taken off), and change the
  big blind / starting stack (`changeSettings`; small blind is half, stack at least 10 big blinds). Nothing touches a hand
  being played: a chip change for someone still in the hand lands when it ends (`state.pendingChips`), new settings start
  with the next deal (`state.nextSettings`). Everyone gets a note for each change (`lastAdjust`, `lastSettings`). These are
  host-only messages: the server checks the sender is the table's host (`record.hostId`) and refuses anyone else.
- Turn clock 30s for everyone, dropped players included (nobody plays for a person): when it runs out the table checks or folds that turn.
  Running out of time, losing the connection or tapping "Sit out" sits a player out (`sittingOut`); they aren't dealt in again,
  even after reconnecting, until they tap "I'm back". Next hand deals 5s after a result.
- A person keeps their stack when they leave: a refresh or dropped connection keeps the seat (sitting out); tapping Leave frees
  the seat and banks the chips (`state.banked[playerId]`), which come back when they sit down again. Lives until the host closes
  the table (tables nobody touched for 2 days are cleared when someone opens a new one).
- Taking a seat asks for a buy-in: any amount from one big blind up to the starting stack (`sitDown`'s `buyIn`; the host sits
  with the full stack). Someone with banked chips sits straight down with those instead (`view.myBanked`).
- Busted people are never topped up: they sit out and get a pop-up (RebuyDialog.jsx) to add any amount from one big blind up to
  the starting stack; everyone else gets a note saying who added how much (`lastRebuy`). Busted bots still take a fresh stack.
- While it isn't your turn the Bots table's "queue next action" strip (PreActionButtons) shows; the queued move plays when your turn
  comes and only counts for the betting round it was picked in. No hand-strength label at a friends table.
- All-in run-outs: when at most one player can still bet, nobody acts and the host deals the rest of the board one street
  every 1.6s (`RUNOUT_STREET_MS`, `dealRunout` in the engine; `hand.runout` is true meanwhile), then the showdown.
- The table outlives the host's tab: it's on the server. The host leaving (closing the tab, "Leave, keep it going") keeps
  the table and the host's seat; the host's turns run out like anyone's. "Leave, keep it going" also hands the host's
  powers on (`{ t: 'handoff' }`), and so does the host being gone (sat out as away, or their turn ran out, and the server
  hasn't heard from them for 20s): the next person clockwise who is there becomes host (a chat note says so), and the old
  host comes back as a player. Close table ends it for everyone. A clock step that fails (a bug) is logged and the table
  moves on: a turn is checked or folded, else the hand is called off with everyone's chips given back (`callOffHand`).
- Chat (`components/friends/TableChat.jsx`, rules and quick messages in `engine/tableChat.js`): the speech-bubble button in
  the table bar (a red count of new messages) opens the chat: the conversation, one-tap quick messages (Nice hand, Good
  bluff, Well played…, sent by id) and a box to type up to 120 characters. The panel drops from the top (left half when the
  phone is sideways, at the right under the table bar on a computer) so your cards and the action buttons stay usable.
  Every line says who sent it ("You" for yours). Each new message, yours too, pops up for 4s in a bubble from the sender's
  avatar (`SeatChatBubbles`; avatars carry `data-chat-anchor`): `ui/chatBubble.js` `placeBubble` puts it above, beside or
  below the avatar, wherever it covers no card (`data-card` on every Card), action bar, open chat or other bubble; the
  table's notes (mutes) show over the table bar. Taps go through bubbles; "Show new messages over the table" (pref
  `poker-trainer-chat-popups`) turns them off. Messages go through the host (`{ t: 'chat', text | quick }` → `{ t: 'chat', line }`; a
  joining player gets the last 50 as `chatLog`); only seated people send, at most 5 in 10s. The host mutes or unmutes a
  player from the host controls (`{ t: 'mute', seat, on }`, host only; everyone gets a note line; `meta.chatMuted`). Chat
  lives in the table's record on the server and goes when the table closes. Typed lines pass the server's word filter;
  anyone can hide a player's lines on their own screen or report them from the player's card (see Readiness blockers). No chat at Bots
  tables (nobody to talk to). Tests: tests/unit/table-chat.test.mjs, tests/e2e/friends-chat.spec.js.
- Limits: free Supabase projects pause after a week unused. Free plan: 500K function calls and 2M Realtime messages a month
  (a move or tick is one call, and each open seated tab sends a heartbeat tick about every 8s when it has sent nothing
  else; each change is one message per player).

### Known Issues / TODOs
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

## Deploys (Vercel Hobby: 100 deployments a day)
- Only `main` deploys on its own (to production). Other branches and pull requests get **no** Vercel preview
  (`vercel.json` → `git.deploymentEnabled`), because previews of every push used up the daily limit and blocked production.
- Tests don't need a preview: GitHub Actions runs unit tests, the build and Playwright against a local server.
- Need a preview to look at on a phone (e.g. a Friends table across devices)? Push the branch to a `preview/` name once:
  `git push origin HEAD:preview/<short-name>` and delete it afterwards (`git push origin :preview/<short-name>`).
  Each push there is one deployment, so push it when you want to look, not on every commit.
- Squash-merge PRs so each merge is one production deployment.

## File Structure

```
src/
├── App.jsx, main.jsx, index.css  # Root (tabs + Hand Evaluator screen), entry point, design tokens
├── fonts.css, assets/fonts/      # Barlow Condensed bundled with the app (works offline in the native shells)
│
├── engine/                 # Game rules and bots. Pure JS: no React, window or localStorage,
│   │                       # so it runs in Node tests and can be reused by a native app.
│   ├── handEvaluator.js    # Best-5-of-N hand ranking
│   ├── oddsCalculator.js   # Odds (Review tab): equity (exact or sampled) for 2-6 hands, pot odds, call EV
│   ├── bettingRound.js     # Seat-ordered action loop (first to act, BB option, bot turns)
│   ├── sidePots.js         # Side pots, uncalled bets, pot winners
│   ├── botTable.js         # Bots table seats (makeBot) and each bot's decider for the betting loop
│   ├── botLevels.js        # Bots table difficulty levels: blinds, min buy-in, bot mix and trait shifts
│   ├── sitAndGo.js         # Sit & Go rules: blind schedule, entries, prizes, finishing places
│   ├── handNames.js        # "Ace-King suited" style names for starting hands
│   ├── situations.js       # Trainer practice situations: spot templates, dealing them, grading the key decision
│   ├── situationsMultiway.js # Multiway spot templates (3–6 players, different stacks); multiwaySpots.js plays them on a friends table
│   ├── spotHistory.js      # A dealt situation's action so far, street by street (for "How the hand got here")
│   ├── cloudSave.js        # Cloud save rules: synced keys, snapshots, which save wins when a device links
│   ├── playerStats.js      # Lifetime profile stats: one hand from each table → totals, percentages, play style
│   ├── leakFinder.js       # Leak finder: spot grades + drill stats + profile stats → ranked leaks and the spots that practise them
│   ├── spotBuilder.js      # Evaluator hand builder: replays a hand set up by hand (players, stacks, ante, moves) with the betting rules
│   ├── spotAdvisor.js      # Evaluator: the right move for that hand (the bots' solid regular, no randomness), option scores, grading
│   ├── handReview.js       # Review a hand: every one of your moves graded, equity vs the cards shown by street, the Odds hand-off
│   ├── friendTable.js      # Play with friends: table state machine (seats, turns, raises, showdown, per-player views)
│   ├── tableChat.js        # Friends table chat: quick messages, cleaning typed text, word filter, flood guard, the kept log, hiding a player
│   ├── protocol.js         # App/protocol version on every Friends request and cloud save; MIN_PROTOCOL; "please update"
│   ├── botBrain/           # How bots decide: blended traits, mood/tilt, reads on players, equity, sizing (see docs/bot-brain.md)
│   ├── gtoLogic.js         # Preflop ranges, deck, positions, fmt; scripted test bots (only for e2e bot hooks)
│   ├── decisionAnalyzer.js # Decision grading, EV delta, feedback text
│   ├── ranges.js           # 13x13 range data for the range grid
│   ├── handHistory.js      # Hand-history record model (saving is in platform/storage.js)
│   ├── handReplay.js       # Saved hand → replay frames (board, pot, stacks at each step; your decisions with their grade)
│   ├── constants.js        # STREETS, blinds, STARTING_CHIPS, delays + re-exports from gtoLogic
│   └── testOverrides.js    # The ONLY reader of window.__POKER_TEST_OVERRIDES__ (dev builds only)
│
├── platform/
│   ├── storage.js          # Every localStorage read/write: stats, chip bank, hand history, prefs
│   ├── cloudSync.js        # Cloud save: Supabase Auth sign-in and the cloud_saves row (cloudFake.js: test stand-in)
│   └── friendNet.js        # Friends-table transports: Supabase Realtime (real) and BroadcastChannel (?net=local, tests)
│
├── ui/                     # Visual helpers with no React: seatLayout.js (seat geometry for the Bots and Friends tables:
│                           #   fits the screen's width and height, picks seat styles top/side/row/mini),
│                           # botSeats.js (Bots table seat/chip styles), chipFlight.js, winMoment.js, theme.js
│
└── components/
    ├── evaluator/          # EvaluatorTab = the Review tab (Review a hand / Odds / Hand strength), card picker, slots, hand result, strength meter;
    │                       # spot/: SpotBuilder (hand review), TableSetup, SpotTable, MoveControls, SpotAdvice, HandReviewPanel, SavedHands, AmountInput, words.js
    ├── trainer/            # DealMeIn.jsx (heads-up Trainer screen) + SituationPicker, TrainerBadges, Scorecard, StatsPanel, RangeGrid...
    ├── botpractice/        # BotPractice.jsx (1–5 bot table) + buyIn.js (setup-screen rules), LevelPicker.jsx, HandHistoryPanel, HandReplayer,
    │                       # TableModeSwitch.jsx, SitAndGoSetup.jsx, SitAndGoResult.jsx (Sit & Go)
    ├── profile/            # ProfileStats.jsx (lifetime stats in the profile menu)
    ├── odds/               # OddsCalculator.jsx (Odds tool in Review; takes a decision handed over from a review), PlayerHand.jsx (a hand + its equity), PotOddsPanel.jsx
    ├── friends/            # FriendsTable.jsx (lobby, table bar, actions), FriendsFelt.jsx (the table, drawn like Bots), TableChat.jsx (chat) and friendSession.js
    └── shared/             # PlayerAvatars (avatar choices + SeatAvatar), Card, PlayerSeat, PokerTable, ActionButtons...
                            # useTableFit.js: the room a table has on screen (useTableRoom) and phones held
                            # sideways (useSideLayout: the table on the left, your seat and buttons in a column)

tests/
├── unit/                   # Node scripts (npm run test:unit); each *.test.mjs exits non-zero on failure
└── e2e/                    # Playwright specs (npx playwright test); run against `npm run dev`

scripts/
├── ci/                     # Used by GitHub Actions: capture-layout.mjs (screenshots), soak.mjs (random hands), chip-probe.mjs (stray chips)
└── dev/                    # sim-bots.mjs / sim-levels.mjs: bot stats and level-vs-level results from simulated hands (not run by CI)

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
- Tables fit the screen both ways up: Bots and Friends size the table and seats to the room left on
  screen (fitSeatLayout + useTableRoom); short screens get a one-row hero seat and shorter action
  buttons (index.css, max-height 780px); phones held sideways (landscape, max-height 500px) put
  your seat and the buttons beside the table (.table-screen-side). scripts/ci/capture-layout.mjs
  checks every table at phone sizes upright and sideways, tablet and desktop.
- Computer screens (`DESK_QUERY` in useTableFit.js: at least 1024px wide and 600px tall, mirrored in index.css):
  the page widens to up to 1600px, `.desk-cols` puts a screen's two parts side by side (Trainer start and review,
  Bots setup, Friends lobby, Evaluator), `.desk-hand` puts the Trainer's situation story in a narrow column on the left (an empty one the same width on the right keeps the table centred), the Bots
  and Friends tables grow to `DESK_TABLE_MAX_W` x `DESK_TABLE_HS` (seatLayout.js), board md from 240px tall (`bigCards`)
  (feltSpots keeps board and pot centred) but never wider than `DESK_TABLE_ASPECT` (2.2) x their height, with fully
  round ends (`maxAspect` / `roundEnds` in fitSeatLayout; the Trainer table too), so every computer-screen table is a
  centred oval rather than a strip across the page. The whole table scene (table, seats, chips, cards, your seat) is
  drawn larger by `SceneScale` (a CSS transform, `useDeskScale`: 1.15 over 780px tall, 1.3 from 900, 1.4 from 1050,
  1 on short windows) so everything keeps the phone's proportions; measured chip flights divide by `sceneScaleOf`
  (ui/sceneScale.js) and useTableRoom gives the fit the height in the scene's own pixels, and the action buttons stay 760px wide. Phones never match it.
- `index.css` for design tokens (CSS custom properties), keyframe animations, and custom scrollbar styles
- Inline `style={{}}` only for dynamic values (e.g., percentage widths)
- No CSS modules

### Logic Organization
- Poker rules, bot behavior and evaluation belong in `src/engine/`, not in components.
  Engine files must not touch `window`, `document`, `localStorage` or React
  (`tests/unit/engine-portable.test.mjs` enforces this). Use `.js` extensions on engine imports.
- Test hooks: read overrides only through `testOverrides()`; it returns `{}` in production builds.
- All saved data goes through `src/platform/storage.js` (one file to swap for native storage).
- A reload comes back to where you were. The tab is saved (`poker-trainer-tab`, and per browser tab in sessionStorage);
  each screen keeps a note for this browser tab with `loadResume`/`saveResume` (storage.js, sessionStorage keys
  `poker-trainer-resume-*`): Review's Odds and Hand strength cards (`odds`, `hand-strength`; Review a hand has its own pref);
  the Trainer spot (`trainer`: each spot is dealt from a seed with `seededRng`, so `{ deal, review, leak }` re-deals the same
  cards; `turn` is the heads-up table at your last move, with the opponent's brain and log (`createTrainerOpponent({ brain })`),
  and `then` the move you made from it, played again after the reload; `mw` is a multiway hand's whole friends-table state,
  bot brains and reads, passed back to MultiwaySpot as `deal.resume`; a finished hand reopens its review without counting it
  again); the Bots table and Sit & Go (`bots`, kinds: `hand` = a hand is on, `between` = a result showing (shown again,
  `show`) or the buy-back offer, then the next hand at the same table) with, beside it, the hand itself (`bots-hand`, rules
  in `engine/botHandResume.js`). The hand note is written the moment anything is decided, before it is drawn: in
  `animateEvents`, once the bots' moves are worked out, with what comes next (`then`: null = your turn or the run-out,
  `advance` = deal the next street, `end` = settle, `watch` = you folded and the bots play on); in `doEndHand`, the worked-out
  result (`ended`, paid and saved to history once by `restoreHand`). So a reload never re-deals a hand, never takes back
  your move and never re-asks a bot for one it made (a re-asked bot could answer differently). While a won pot is moving
  the bank already holds it (bank effect). `checkHandNote` refuses a note from another hand, for other bots, with a card
  dealt twice or whose chips don't add up; the next hand is then dealt (yours counts as a fold, the bots get their deal
  stacks back). Tested with random reloads in a jsdom harness: every chip and every hand accounted for; a Friends table
  (`friends`: code; every reload, the host's included, is just `hello` again: back in the seat the server kept, same cards,
  the hand goes on; a player who was playing is dealt in again (`back`); the knock is retried for up to 10s, and if it still
  fails the lobby says why: the table's own words when it said no (closed, removed), else "Could not reach the table"). Also kept: the open profile and shop with its tab
  (`overlay`), the page's scroll (`scroll`), Review a hand's pick at your decision (`review-hand`), Odds opened from a review
  (`odds-from-review`), the Trainer's set summary, the Bots setup screen (`bots-setup`: buy-in, Play now or full setup, last
  sitting's summary, hand history open), the hand open in Hand History and its replayer (`hand-history`), a busted cash table
  (back with the buy-back offer), a finished Sit & Go's result (`bots-over`), a cloud sign-in waiting for its code
  (`cloud-sign-in`, never the code) and the Friends lobby's typing (`friends-lobby`). A Bots `between` note carries `show` (the result, cards, board) so the result shows again before the next deal (`countedRef` keeps it from counting twice); a move queued while bots or the Trainer's opponent act rides on the note as `queued` and is queued again after the replay. Bots `turn` notes have a `key` from table state, so a queued move played when the bots finish keeps its `then`. Automated browsers start fresh unless the `resume` test override is on (`ui/automation.js`
  `resumeOn`); tests/e2e/resume.spec.js covers it.
- Pure visual math (seat positions, colors) goes in `src/ui/`.

### Practice situations (Trainer)
- Templates live in `engine/situations.js`: each has a group, story, hero position, stack depth, the action so far
  (`script`, in big blinds), an opponent range and variants (hero cards, board, best play, size, why).
- Stack depth is part of the spot: a template can list `otherDepths` (the same spot at 3–200 big blinds, each with its own
  story, script, range and variants), so the same hand can have a different answer short and deep (king-seven calls a
  10 BB shove but folds to a tight 25 BB one). Templates are normalized at load: `depths` lists every depth, `variants`
  is one flat list with the template's own variants first (each has `depth`), `spotOf(sit, v)` gives the spot at that
  depth. A deal picks the depth first, then a variant. `oppStackBB` lets the two stacks differ.
- The start screen has a stack filter (Any / Short ≤ 25 BB / Deep 100+ BB, saved pref `poker-trainer-situation-stack`);
  the banner and the review show a `StackBadge` with the depth. Raising is locked while the opponent is all in.
- A mid-hand spot (anything after the blinds in its `script`) shows "How the hand got here" (`SpotHistory.jsx`, built by
  `engine/spotHistory.js` from the same script as the table): one row per street with the board cards that came, the pot at
  the street's start and every action with positions and sizes in big blinds ("Big blind 3-bets to 9 BB", "Button bets
  5.6 BB (⅔ pot)"), then "Your decision: pot …, … to call". Shown under the banner with every street on tall screens;
  below 860px tall it starts with a short version, the last street on one line plus "Your decision", so your cards stay
  above the buttons, and a "How it got here" pill beside the stack badge (or a tap on the box) shows every street. In a
  computer's column beside the table (`.desk-aside`) it shows every street again (index.css). In full in the review.
  While you play, the banner shows the spot's street but not its name (the name, like "Value bet or check back?", hints at
  the answer; the review shows it), and a mid-hand spot drops its written story since the history covers it. A spot with no
  action yet (first to act preflop) keeps its one-line story. `tests/unit/spot-history.test.mjs` checks it ends on the
  dealt pot, stacks and board for every variant.
- Later decisions in a spot (after the key one) and every Bots decision are graded by the spot advisor, like the key
  decisions and the Review tab: `engine/handAdvice.js` turns the hand so far into a spotBuilder setup (`setupFromTable` for
  multiway, `setupFromHeadsUp` from the opponent's log, `handToSpot` for a Bots hand record) and `adviseMove` grades the move
  with `gradeMove` (Why: the verdict and the price/equity line; More: the advisor's reasons). If the advisor can't read the
  hand, `evaluateDecision` is the fallback; it is told what the table allows (`ctx.canRaise`, `ctx.callEndsBetting`, see
  `fitToTable`). Before the flop a re-raise all in is read as wide as its stack is short (`engine/shoveRange.js`, used by the
  advisor and the fallback), and spotBuilder allows no raise when everyone else still in is all in.
  Tests: `tests/unit/hand-advice.test.mjs`, `tests/unit/trainer-legal-advice.test.mjs`.
- When a Trainer hand ends (fold or showdown) the opponent's cards turn face up on the table, and the review shows
  their hand ("Opponent's hand · after your fold").
- e2e override also takes a depth: `'spot-id@25'` deals that spot at 25 big blinds.
  Card specs use suit variables (`'A:x 5:x'` with a `'K:x 8:x 3:y'` board is the nut flush draw) so spots deal with random suits.
- `tests/unit/situations.test.mjs` deals every variant many times and checks the hero holds the intended hand (`expect`),
  chips add up and grading matches the written answer. Add a variant there by adding it to the template.
- Each spot uses its own stacks; the Trainer's starting stacks wait and come back on "Customize situations" (back to the picker).
  Per-spot results are saved by `platform/storage.js` (`recordDrill`) and shown on the group buttons.
- e2e: `window.__POKER_TEST_OVERRIDES__.trainerSituation = 'spot-id#variant'` forces a spot (tests/e2e/trainer-situations.spec.js).
- Generated spots (ids `g-*`, after the hand-written ones so their ids and variant numbers never move): built by
  `node scripts/gen-situations/gen.mjs` (about five minutes; seeded, so a re-run gives the same file) into
  `engine/situationsGenerated.data.js`. `jobs.mjs` lists every line: a spot type (first in, vs an open, vs a 3-bet / 4-bet,
  squeeze, vs an all-in, c-bet, facing a c-bet, check-raised, turn barrel / facing one, delayed turn, river after two bets,
  facing a river bet, river after a checked turn, 3-bet pots, 3-way pots) at a set of positions (heads-up table or
  six-handed), a stack depth and a bet size, built on the real betting rules with `spotBuilder`. `work.mjs` deals each
  postflop line on a spread of flop textures, picks hands that fit the player's own line (preflop: the advisor's chart at
  each earlier decision; after the flop: an earlier call must beat folding, a bet must be about as good as checking) and
  grades each with `spotAdvisor` (the solid regular, seeded, 5,000 run-outs). Only realistic raise sizes count after the
  flop (a bet up to the pot on the flop, 1.25× turn, 1.6× river; a raise up to 1.3× the pot after calling; all in when the
  stack is under 2.5 pots). Best / close / mistake come from the advisor's scores; a mistake's cost (`v.costs`, big blinds)
  is its EV gap after the flop and an estimate before it (how far the hand is from one that plays that way). Hands where
  every move is fine are dropped. `situationsGenerated.js` expands the data into normal templates (two players: the
  heads-up engine; six: the multiway engine), writes each story from the action and each explanation when first read
  (made hand and draws, equity, each opponent's line and range, the price, the winning move and what the next best gives
  up). Opponents' cards are dealt from the advisor's model (`sampleRangeHand` in `botBrain/equity.js`: range width plus
  their line on this board). Every depth has a `kind` (`first` / `bet` / `raise` / `allin`, `kindOf` in situations.js)
  for the "What you face" filter (pref `poker-trainer-situation-kind`); the seat filter is pref
  `poker-trainer-situation-position`. `resolveFilters` gives the picker and the deal the same fallbacks. The data is its
  own Vite chunk (`trainer-spots`). `tests/unit/generated-situations.test.mjs` deals and grades a sample of every
  template and re-checks a sample against the advisor (a change to the advisor or the bot brain fails it: re-run the
  generator).
- Multiway spots (`engine/situationsMultiway.js`, ids `mw-*`): three to six players, each with their own stack (`players:
  [{ pos, stackBB | [lo, hi], hero? }]`, ranges dealt in steps of 5 BB), a script by position with every fold
  (`[street, 'UTG', 'raise', 2.5]`, act `allin` too) and a range per live opponent. `engine/multiwaySpots.js` deals them onto
  a friends-table state (`friendTable.js` rules: turns, side pots, showdown) and plays the script there; `dealSpot` deals
  either kind. The depth is the effective stack (yours against the biggest live stack). The key decision is graded against
  the written answer with the multiway price added ("Pot odds: call 3 BB to win 14 BB, so you need 18% to call.");
  later ones by `evaluateDecision`. `MultiwaySpot.jsx` draws it with FriendsFelt (`mode="trainer"`), the bots are
  friends-table bots, and once it's over every card turns face up; the review lists everyone's hands (`others`) and the
  banner/review show every stack (`SpotStacks.jsx`). The picker has a table-size filter (Any table / Heads-up / Multiway,
  pref `poker-trainer-situation-players`); automated browsers start on Heads-up unless the `trainerPlayers` override or a
  saved choice says otherwise. e2e overrides: `fastMultiway` (quick bots and hold), `multiwayBotsCall` (bots only check/call).
  `tests/unit/multiway-spots.test.mjs` replays every script on a real table and plays every spot out with bots.
