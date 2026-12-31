# Poker Trainer: feature gap review

Date: December 30, 2026. Code read at `main` a3373ce (paulyang1129/poker-trainer). Live app: https://poker-trainer-opal.vercel.app, tried at 500px (phone) and 1440px (desktop) on December 30.

This is research only. No app code was changed, nothing was pushed, nothing was deployed, and no account or table was created on the live site.

## Assumptions (logged, not asked)

| # | Assumption | Why |
|---|---|---|
| A1 | This file lives in the project's shared folder (`poker-trainer-review/FEATURE_GAPS.md`), not in the repo. | Nothing may be pushed. The build prompt at the end tells Claude Code to copy it into the repo on its branch. |
| A2 | "Missing" means missing for a **play-money training app**. Anything that only makes sense with real money (cashier, rake, KYC, rakeback, real-money leaderboards) is left out entirely, not listed as rejected. | Paul's brief. |
| A3 | The live check used the project's shared cloud browser, which already held test data from earlier sessions (bank 411K, 22 hands). It was **not** signed in to cloud save, so nothing synced to an account. A true first visit was judged from the code (`STARTING_BANK` 1,000,000, empty records). | Clearing that browser's storage could break other sessions' work. |
| A4 | I did not host a live Friends table, because that writes a row to the production `friend_tables` table. Friends was checked in code, through an invite link with a made-up code, and against the notes of the Dec 25 bug sweeps, which played Friends tables on previews. | Brief: don't change data on the live site. |
| A5 | Competitor features come from live pages fetched today: store listings, vendor posts and recent reviews. Paid features behind logins (GTO Wizard, DTO) were not used first-hand. | No accounts may be made. |
| A6 | "Effort" assumes one Claude Code run on this codebase: S = under half a day, M = about a day, L = several days or a backend change. | Rough sizing only. |
| A7 | A free "four-color suits" setting is added beside the existing 2.5M shop design, not in place of it. Owners keep the item. | Colour-blind players shouldn't need 2.5M chips to tell suits apart, and nobody loses what they bought. |

---

## 1. What exists today

Status key: **Working**, **Partial** (what's missing is noted), **Stubbed** (leads nowhere), **Unreachable** (built but not reachable from the interface). File paths are under `src/` unless noted.

### App shell and lobby
| Feature | Status | Evidence |
|---|---|---|
| Four tabs: Review, Trainer, Bots, Friends. Header pills on desktop, bottom bar on phones, dot on a tab with a live hand, reload returns to the same tab | Working | `App.jsx:50-67, 566-587, 722-743`; seen live at both sizes |
| Lobby look (charcoal, red tab, gold chips, red pills) on every tab | Working | `index.css` lobby tokens; seen live |
| Header chip balance and + Chips (opens chip shop) | Working | `App.jsx:595-619` |
| Trainer start screen as lobby: filter menu, Deal strip, Quick spots (6), accuracy, leaks, "More ways to play" banners | Working | `DealMeIn.jsx:1122-1182`, `QuickSpots.jsx:7-14`, `PlayModes.jsx`. Banners are `<a href="#">`, not buttons (`PlayModes.jsx:60`) |
| Invite link `?table=CODE` opens Friends | Working | `App.jsx:63,70`; tried live |
| Error screen ("Something went wrong", Reload) | Partial: one app-wide boundary, logs to the console only, no report | `main.jsx:13`, `shared/ErrorBoundary.jsx` |
| Unknown paths (e.g. `/privacy`) | Partial: load the app on the last tab, no 404 page | `vercel.json` rewrites all paths; tried `/privacy` live |
| Reload resumes every screen (hands, setup, shop, scroll) | Working | `platform/storage.js` resume notes; CLAUDE.md "A reload comes back to where you were" |

### Trainer
| Feature | Status | Evidence |
|---|---|---|
| About 7,300 practice spots: 14 hand-written heads-up, 8 multiway, 147 generated templates. Preflop 1,644, flop 2,279, turn 1,698, river 1,686 | Working | `engine/situations.js`, `situationsMultiway.js`, `situationsGenerated.js`; counted with `handsIn` |
| Filters: street (with your record), what you face, stacks, table size, seat; saved | Working | `SituationPicker.jsx`, `situations.js:519-549`. Only group and stack are cloud-synced (`cloudSave.js:30-31`) |
| Heads-up spot played out against the bot brain, with "How the hand got here" | Working | `DealMeIn.jsx:1240-1420`, `SpotHistory.jsx`; played live |
| Multiway spots (3-6 players) on the friends-table engine | Working | `MultiwaySpot.jsx`, `multiwaySpots.js`; played live (5-handed, two limpers) |
| Review after the hand: key decision verdict, best play, why, pot odds, letter grade, EV vs optimal, rest of the hand graded | Working | `Scorecard.jsx`, `DecisionAdvice`; seen live |
| Feedback right after a decision | Absent: you only learn after the whole hand. Live, I raised K4o (graded a mistake), then played flop and turn before seeing it | `Scorecard.jsx` only renders at hand end; `DecisionFeedback.jsx` (an inline per-decision badge) is imported nowhere |
| Retry the same spot after a mistake | Absent: Next Situation or Customize only | `Scorecard.jsx:318`; seen live |
| Range grid in the review | Partial: only for later decisions in heads-up spots, only BTN/BB charts, frequencies hover-only (no tap on phones) | `Scorecard.jsx:300-308`, `ranges.js:215-245`, `RangeGrid.jsx:66-67` |
| Accuracy panel (overall, by street, last 5 hands) | Partial: snapshot only, no history over time (CLAUDE.md's "sparkline" is 5 tiles) | `StatsPanel.jsx` |
| Leak finder (top 3 leaks with evidence, Practice deals that leak's spots) | Working | `LeakFinder.jsx`, `leakFinder.js:314-364` |
| Daily goal (10 spots) and day streak | Working: goal fixed at 10, no reminder | `DailyGoal.jsx`, `dailyPractice.js:10` |
| Set summary every 10 spots with "Drill this spot" | Working | `SetSummary.jsx`, `DealMeIn.jsx:172, 1194` |
| Trainer "Game over / Rebuy 1,000,000" screen and "Deal Again" | Unreachable: every hand is a drill, so `!drill` never holds | `DealMeIn.jsx:1070, 1188-1189, 1206` |
| `DecisionFeedback.jsx` | Unreachable (imported nowhere) | grep |
| `resetDrillStats` | Unreachable (no UI) | `storage.js:336` |
| Overall grade vs key decision | Partial: a key-decision Mistake still showed "B, good play with a few small leaks, -0.6bb" live, which undersells the main lesson | `situations.js:947` fixed costs (1.5 BB per hand-written miss) |

### Review tab
| Feature | Status | Evidence |
|---|---|---|
| Review a hand: build any hand (2-9 players, stacks, ante, legal moves), get the right move, every option scored, preflop 169-hand chart, equity by street, saved hands (20) | Working | `evaluator/spot/*`, `spotAdvisor.js`, `handReview.js` |
| Odds calculator (up to 6 hands, exact or 20k samples, pot odds panel) | Working: opponents can be exact cards or "any", not a range | `odds/OddsCalculator.jsx`, `oddsCalculator.js` |
| Hand strength tool | Working, basic: the meter is a fixed per-category percentage, not equity | `App.jsx:100-215`, `StrengthMeter.jsx` |
| Bots history → Review hand-off | Working: only from Bots history; Trainer review and Friends have no "Review this hand" | `HandHistoryPanel.jsx:99, 524`, `ui/reviewHandoff.js` |

### Bots
| Feature | Status | Evidence |
|---|---|---|
| Cash tables: 5 levels (Beginner to Pros), 1-5 bots, buy-in 100-500 BB with presets, slider and typed amount | Working | `LevelPicker.jsx`, `botLevels.js:26-77`, `BotPractice.jsx:2259-2456`; seen live |
| Levels unlock by chip bank | Working, but gates practice: with 411K, Casual and up were locked live ("win 89K more to unlock") | `botLevels.js`; seen live |
| Bots always sit with 1,000 BB; effective stack is always yours | Working (no short- or deep-table choice) | `botLevels.js:77`; seen live ($1,000,000 bots vs $100,000) |
| Quick seat "Play now / Change table" | Working | `BotPractice.jsx:2259-2287`; used live |
| Buy back in after busting (with free 100K package when short) | Working | `BuyBackDialog.jsx`, `botLevels.js:112` |
| Sit & Go: 2-6 players, Regular/Turbo, 3,000 chips at 25/50, prizes, record | Working: no review summary after; no antes | `SitAndGoSetup.jsx`, `sitAndGo.js`, `SitAndGoResult.jsx`; seen live |
| Session summary (net, hands, biggest win, mistakes, Review hands) | Working | `BotPractice.jsx:2204-2247`; seen live after Stand Up |
| Every action graded silently; grades in history and replayer only | Partial: nothing at the table ("Casual play with no coaching"); uses `decisionAnalyzer`, while Review uses `spotAdvisor`, so the two can disagree | `BotPractice.jsx:1807-1961, 2254` |
| Hand history (100 hands, by sitting, Mistakes / Big hands filters, chip flows) | Working: Bots only; no export or share | `HandHistoryPanel.jsx`, `storage.js:239` |
| Hand replayer (step, play, street chips, skip to your decision, arrow keys) | Working | `HandReplayer.jsx:222-332` |
| Bot styles (gto, calling station, nit, maniac, LAG, tilting) | Partial: blended per level; pick a style only via the `botStyle` test override; no style shown at the table | `botBrain/profile.js:24-46`, `botTable.js:36-43` |
| Speed settings (`botActionDelay`, `nextHandDelay`) | Unreachable (test overrides only); next hand auto-deals after 1.5s | `BotPractice.jsx:64, 295, 397, 814` |
| Sit out, top-up, action timer at Bots | Absent | grep |

### Shared table
| Feature | Status | Evidence |
|---|---|---|
| Raise menu: 2×/3×/Pot/All-in facing a bet, ½/⅔/Pot/All-in into an unbet pot, typed amount, ±1 BB, slider, BB and % of pot | Working: no ⅓, ¾ or 2.5× presets; not customisable | `RaiseMenu.jsx`, `raisePresets.js:37-48`; seen live |
| Pre-actions (Fold, Check/Call, Raise) | Partial: no Check/Fold or Call any | `PreActionButtons.jsx:10-14`; seen live |
| Animations (deal, flip, fold toss, chip flights, win moment) honouring reduced motion | Working | `index.css:145-497`, `ui/winMoment.js` |
| Four-color deck | Partial: only a 2.5M shop card design; a new 1M player can't afford it | `cosmetics.js:88`, `ui/cardDesigns.js:22` |
| Sounds and haptics | Absent | no Audio/AudioContext anywhere |
| Keyboard shortcuts at tables | Absent (replayer arrows and Esc on panels only) | no keydown in `ActionButtons.jsx`, `RaiseMenu.jsx` |
| Screen reader: cards | Partial: cards are unnamed images (live snapshot shows `img` with no label) | `Card.jsx` |

### Friends
| Feature | Status | Evidence |
|---|---|---|
| Host a table (stack, blinds = stack/100), 5-letter code, invite link, share sheet on phones, copy on desktop | Working | `FriendsTable.jsx:262-414, 636` |
| Server-run table (Supabase Edge Function, rev-checked row), refresh = same seat and cards | Working | `engine/friendServer.js`, `supabase/functions/friends-table/` |
| Up to 9 seats, buy-in dialog, banked chips on return | Working | `FriendsFelt.jsx:229`, `friendTable.js:153` |
| Host controls: chips give/take/set, move seat, sit out, kick (banned), mute, blinds and stack, bots, deal, pause after hand, close, hand off | Working | `HostPanel.jsx`, `friendServer.js:225` |
| Automatic host handoff | Working | `friendServer.js:308-314` |
| Chat: 9 quick messages, typed (120 chars), bubbles, unread count, mute | Working: seated players only | `TableChat.jsx`, `tableChat.js` |
| Emotes / reactions | Absent | grep |
| Spectating | Partial: anyone not seated watches (up to 20) but there's no watcher count, label or chat | `friendServer.js:75, 590-610`, `FriendsFelt.jsx:301` |
| Reconnecting, away after 20s, I'm back, Rejoin | Working | `tableSession.js:36,85-90`, `FriendsTable.jsx:314-317, 666-671` |
| Rebuys | Working | `RebuyDialog.jsx` |
| Turn timer | Partial: fixed 30s, no time bank, host can't change it | `friendServer.js:61` |
| Pause | Partial: between hands only | `FriendsTable.jsx:679-688` |
| Hand history at Friends tables | Absent: `view.hand.log` feeds stats only | `friendTable.js:1019`, `FriendsTable.jsx:518` |
| Rising blinds / Sit & Go with friends | Absent | `changeSettings` takes BB and stack only (`friendTable.js:479`) |
| Max seats setting, bot difficulty at Friends | Unreachable / absent: `maxSeats` is an engine option never exposed | `friendTable.js:88`, `friendBots.js:19` |
| Invite arrival screen | Partial: shows the code, Join and also "Host a table"; no host name, blinds or player count before joining; a bad code only fails after Join | Tried live with `?table=QWXYZ` |
| Old host-run `HostSession`/`GuestSession` and peer transports | Unreachable (unit tests only) | `friendSession.js:114, 628`, `friendNet.js:72, 352` |

### Profile, account and shops
| Feature | Status | Evidence |
|---|---|---|
| Name (18 chars) and 8 avatars | Working: the Friends lobby has its own name box (16) that isn't saved back | `App.jsx:489-510`, `FriendsTable.jsx:92,363` |
| Lifetime stats with All/Trainer/Bots/Friends tabs, play style | Working | `ProfileStats.jsx`; seen live |
| Cloud save by emailed link/code (Google behind an env flag), keep-device-or-cloud choice, sign out | Working (passwordless, so no password reset needed) | `cloudSync.js:416-442`, `CloudSave.jsx`, `CloudChoice.jsx` |
| Chip shop (free 100K/500K/2M on timers, chip code) | Working | `ChipShop.jsx`, `chipShop.js:17` |
| Item shop (92 items: frames, titles, table items, felts, card designs) | Working | `ItemShop.jsx`, `cosmetics.js:15` |
| Account deletion / data export | Absent from the UI (the database already lets a user delete their own row) | `supabase/migrations/20261222170000_cloud_save.sql:23` |
| Settings screen | Absent: settings are scattered (chat pop-ups inside chat, Trainer filters, card design as a shop item) | grep; profile seen live |
| Help, rules, hand rankings, glossary, onboarding | Absent (native `title` hints only) | grep for help/tutorial/welcome/rules |
| Privacy policy, terms | Absent | grep; `/privacy` loads the app |
| Feedback / bug report | Absent | grep |
| Analytics | Absent | no analytics package or script |
| Favicon, link preview (Open Graph), web manifest | Absent: `index.html` has only charset, viewport and title; there is no `public/` folder | `index.html` |
| Leaderboards, achievements, notifications, friends list, XP | Absent | grep |

---

## 2. How it compares (live sources)

| Area | What current apps and sites do | This app |
|---|---|---|
| **Trainer: instant feedback and retry** | GTO Wizard's trainer has a **Learning Mode that pauses after a mistake**, **Flashback** to replay a decision, scored decisions with EV and strategy charts mid-session, a **timebank**, and **custom drills** ([PokerNews, GTO Wizard Trainer](https://www.pokernews.com/poker-tools/gto-wizard/trainer.htm)). DTO grades every hand with "immediate feedback" and a Virtual Coach ([DTO MTT, App Store](https://apps.apple.com/us/app/dto-mtt-gto-poker-trainer/id1458491856)). | Feedback only after the hand. No retry. No timer. |
| **Trainer: difficulty** | GTO Wizard offers **Standard, Grouped and Simple** ([PokerNews, five levels](https://www.pokernews.com/strategy/five-levels-trainer-mastery-gto-wizard-46528.htm)). | Filters by street, stack, seat and table; no beginner/advanced level. |
| **Trainer: preflop charts** | PokerCoaching has preflop GTO charts by position and stack, push/fold charts and **rapid-fire preflop quizzes**, plus a "Clear the Charts" game ([Poker Coaching, App Store](https://apps.apple.com/us/app/poker-coaching/id1444569705?uo=4)). GTO Wizard's Study mode shows preflop matrices by position and stack ([VIP-Grinders review](https://www.vip-grinders.com/poker-tools/gto-wizard-review/)). | Charts only inside a review, BTN/BB only; no browser, no quiz. |
| **Trainer: spaced repetition** | Live Poker Theory's preflop trainer uses a "proprietary spaced-repetition algorithm" with flashcards and highlights wrong answers ([App Store](https://apps.apple.com/app/id6504085713)). | Leak practice re-deals missed spots half the time; no schedule, no mistakes list. |
| **Trainer: progress** | GTO Wizard shows a stats dashboard: GTO score, EV loss per 100, counts of perfect/good/inaccurate/mistake ([VIP-Grinders](https://www.vip-grinders.com/poker-tools/gto-wizard-review/)). DTO shows performance per spot and daily bronze/silver/gold streaks ([App Store](https://apps.apple.com/us/app/dto-mtt-gto-poker-trainer/id1458491856)). | Snapshot accuracy, leaks and a daily streak; no history over time. |
| **Trainer: equity and pot odds** | PokerCoaching's 1,500+ hand quizzes walk each street with explanations ([App Store](https://apps.apple.com/us/app/poker-coaching/id1444569705?uo=4)). | Pot odds in explanations and a calculator; no quick drill. |
| **Bots / play vs AI** | GTO Wizard's PokerArena plays heads-up and **analyzes every hand after the match**, with ranked monthly seasons ([VIP-Grinders](https://www.vip-grinders.com/poker-tools/gto-wizard-review/)). Replay Poker runs ring games "from heads-up to full-ring", sit & gos and MTTs, with free top-ups ([Casino.org Replay Poker](https://www.casino.org/replaypoker/free-poker-games)). | Strong engine, 5 levels, cash and Sit & Go; no live coaching, no stack-depth choice, levels locked by bank. |
| **Friends** | PokerNow hosts can pause, set players away, remove players, set min/max buy-ins, **edit decision and showdown times and time banks**, create blind levels, and see a **live ledger** ([PokerNow club features](https://pokernow.beehiiv.com/p/club-features)). PokerNow added **Run it Twice** and a **Spectator Mode** with hole cards visible, plus a "show in big blinds" toggle ([PokerNow post](https://buymeacoffee.com/pokernow/run-twice-spectator-mode-released)). PokerStars Home Games run club tournaments with blind levels, rebuys and time banks that grow ([PokerNews](https://www.pokernews.com/news/2020/06/pokerstars-home-games-now-on-mobile-mixed-games-added-37465.htm)). | Very good host controls and reconnects; fixed 30s timer, no time bank, no ledger or hand history, no rising blinds, no spectator mode. |
| **Table** | Standard interface: slider with ½, ⅔ or 75%, Pot, Min and All-in presets, typed amount, action timer plus **time bank**, auto-actions **Check/Fold, Call Any**, notes, hand histories with **export**, **four-color deck and BB stack display**, all-in confirm ([BetterPoker interface guide](https://betterpoker.vercel.app/learn/absolute-beginner/positions-and-table-mechanics/online-interface-basics)). PokerStars lets you set slider increments and up to four presets preflop and postflop, shows all-in equity, and shares hands through its replayer ([PokerNews](https://www.pokernews.com/strategy/using-pokerstars-tools-to-your-advantage-26485.htm)). | Good raise menu and replayer; presets fixed; no Check/Fold or Call any; four-color is paid; no BB display; no export; no sounds or shortcuts. |
| **Lobby and stats** | GGPoker PokerCraft: results by position and starting hand, EV chart, session filters, hand search, replayer with image share and "Hand Moments" sharing ([World Poker Deals](https://worldpokerdeals.com/blog/ggpoker-pokercraft-review)). GGPoker's Smart HUD shows VPIP beside each player with notes ([World Poker Deals](https://worldpokerdeals.com/blog/the-good-game-network-launched-a-built-in-hud)). PokerStars Play has weekly leaderboards and trophies ([App Store](https://apps.apple.com/bg/app/id1206905163)). | Good lifetime stats; no charts, filters by position, share, leaderboards or achievements. |
| **Essentials** | Apple: "Apps submitted to the App Store that support account creation must also let people initiate deletion of their account within the app" ([Apple App Review 5.1.1(v)](https://developer.apple.com/help/app-review/guideline-reference/5-1-1-account-deletion)). The repo already has iOS and Android shells (`ios/`, `android/`, `docs/mobile.md`). | No deletion, privacy page, terms, help, settings, feedback or 404. |

---

## 3. Walking through as real users

### A complete beginner (phone)
1. Opens the app and lands on the Trainer lobby: "Your next spot", Deal hand, filters headed STREET / YOU FACE / STACKS / TABLE / YOUR SEAT. **"What's a street? What's BTN, UTG, 100 BB effective?"** Nothing explains them and there is no help button.
2. Taps Deal. The spot shows "SB posts 0.5 BB · BB posts 1 BB · UTG calls 1 BB · CO calls 1 BB" and Fold / Call / Raise. **"Which hand beats which?"** No hand rankings anywhere except the two ends of the strength meter in Review.
3. Raises, then plays two more streets before learning the raise was the mistake. **They can't link the lesson to the moment.** The review then says "Overall grade B, good play", which contradicts the red "Mistake" above it.
4. Wants to try the spot again the right way. **"Where is retry?"** Only Next Situation.
5. Goes to Bots and sits with $100,000 against bots holding $1,000,000. Nothing at the table helps ("Casual play with no coaching"). No sound, nothing to tap while waiting.
6. Color-blind? The four-color deck costs 2.5M chips; they start with 1M.

**Stuck points:** jargon with no help, no rules or rankings, late feedback, no retry, no coaching at Bots.

### An improving player (desktop)
1. Wants to drill BTN opens and BB defence at 40 BB. **"Where are the charts?"** Only inside a review, and only BTN/BB heads-up.
2. Wants to re-drill the spots they got wrong last week. **"Where is my list of mistakes?"** Grades are kept (last 200 with spot id and variant) but there's no list and no "due again" queue.
3. Wants to see accuracy over the last month and by skill. Only a snapshot.
4. Wants tougher bots, but Casual and up are locked until the bank grows ("win 89K more to unlock"). **No way to practise against Sharks without grinding chips.**
5. Wants to practise short-stack play against bots. Bots always have 1,000 BB; no 20 BB or 40 BB table.
6. Plays Bots hands, finds one interesting, wants to send it to a friend. **No copy-as-text or share.**
7. Prefers the keyboard. No F/C/R keys.

**Stuck points:** no chart study or quiz, no mistakes queue, no progress over time, levels gated by bank, no stack-depth choice, no export, no shortcuts.

### A friend joining from an invite link on a phone
1. Taps the link in a chat app. **The link preview is blank**: no title, image or description (no Open Graph tags, no favicon).
2. Lands on "Play with friends" with an empty name box, "You're invited to table QWXYZ" with Join, and a full "Host a table" card under it. **"Do I host or join? Whose table is this?"** It doesn't say who invited them, the blinds or who's there.
3. Taps Join. If the host has already closed the table, they only learn it now (live: "No open table has that code").
4. Watches the table, picks a seat, picks a buy-in. **"How long do I have to act? What's the time limit?"** Not shown until it counts down.
5. Leaves after the game. **"Who won the night?"** No ledger or results summary for the table; no hand history to look back at.

**Stuck points:** blank link preview, confusing arrival screen, no table info before joining, no table ledger or history.

### A returning user (a week later)
1. Opens the app. Same lobby. **"What's new for me today?"** Daily goal and streak reset; nothing says "5 mistakes are due for review" or "your weakest skill is river calls".
2. Accuracy shows "46%" with no trend, so they can't tell if they improved.
3. No notifications or reminders brought them back (none exist, which is fine for a web app; a review queue gives the reason to return instead).
4. Signs in on a new device. Chips and stats follow (cloud save works), but **some Trainer filters (table size, what you face, seat) don't sync**.
5. Wants to delete their account or see the privacy policy. **"Where is it?"** Nowhere.

**Stuck points:** no reason to come back beyond the streak, no trend, no account controls.

---

## 4. Filter notes

Re-searched in code before calling anything missing (grep for synonyms):
- range chart browser or quiz: only `RangeGrid` in `Scorecard.jsx` and the unused `DecisionFeedback.jsx`, plus the advisor chart in `SpotAdvice.jsx`.
- quiz, equity drill: no hits.
- time bank: no hits (Friends has a fixed 30s turn clock).
- emote, reaction: no hits.
- clipboard: only the Friends invite copy.
- notification, leaderboard, achievement: no hits.
- settings: only Friends table settings (blinds and stack).
- help, rules, tutorial, welcome, onboarding: only code comments.
- spaced repetition, due dates: no hits.
- keydown: App (Esc for the profile), TableChat, PlayerCard, ChipShop, HandReplayer, HandHistoryPanel. None at the action buttons.

Already present under other names, so **not** listed as missing: streaks (DailyGoal), leak drills (Leak finder Practice), hand replayer, pre-actions (as "Queue next action"), spectating (watching before sitting), rebuys (RebuyDialog / BuyBackDialog), quick start (Play now, Quick spots), free chips (chip shop packages).

---

## 5. Missing features

Impact is for a play-money training app. Effort: S / M / L (A6).

| # | Feature | Tab | Who it helps | Evidence | Impact | Effort | Depends on |
|---|---|---|---|---|---|---|---|
| 1 | **Coach mode in the Trainer**: show the verdict right after the key decision (best play, why, cost in BB), with Continue and **Try again** (re-deal the same spot from the decision). On by default, switchable | Trainer | Beginner, improving | Feedback only at hand end; `DecisionFeedback.jsx` unused; GTO Wizard Learning Mode and Flashback | High | M | none |
| 2 | **Mistakes list and review queue** (spaced repetition): every graded miss goes into a queue, due again after 1, 3, 7 and 21 days; a right answer moves it up, a miss starts it over; "N due" on the lobby and a Deal due spots button | Trainer | Improving, returning | Grades stored with `id`, `vi`, `bb` (`leakFinder.js:54`) but no list or schedule | High | M | `dealSituation(sit, { variantIndex, depthBB })` |
| 3 | **Welcome and Help**: first-visit welcome (new to poker / know the rules / play with friends), a Help button in the header with how a hand works, hand rankings with cards, positions, glossary of the app's terms (BB, effective, VPIP, pot odds, equity), and how each tab works | All | Beginner, friend joining | No help, rules or rankings anywhere | High | M | none |
| 4 | **Preflop chart browser and chart quiz**: charts by seat (first in, and vs one open) at 100, 40 and 20 BB, built from the same advisor the app grades with; quiz deals a seat and a hand, you pick Fold/Call/Raise, instant answer, streak, misses go to the review queue | Review (new "Charts" tool) | Improving | Charts only inside reviews, BTN/BB only; PokerCoaching charts and quizzes | High | M | `spotAdvisor.adviseSpot` preflop chart; #2 for misses |
| 5 | **Invite link polish**: favicon, description and Open Graph tags (title, image) for a link preview; a web manifest; arrival screen shows only the invite first (name, avatar, Join), the host card folded below; after joining, a banner with blinds, starting stack and 30s turn time | Friends | Friend joining on a phone | Blank `index.html` head; live arrival screen | High | S | none |
| 6 | **Settings sheet**: four-color suits (free, A7), show amounts in big blinds at tables, animation speed (normal / fast / off), Trainer coach mode (#1), chat pop-ups (moved here), show tips again | Header / Profile | Everyone, colour-blind players | No settings screen; four-color is 2.5M | High | M | #1 |
| 7 | **Privacy, terms, account deletion, data download, 404**: `/privacy` and `/terms` pages, Delete account (signed in: removes the cloud save and the sign-in; signed out: erase this device's data), Download my data (JSON), a 404 page for unknown paths | Profile | Everyone; needed for the iOS/Android shells | None exist; Apple 5.1.1(v); DB delete policy exists | High | M | Supabase function for deleting the sign-in (see build prompt) |
| 8 | Bots **coach option**: a "Hint" button at your turn (the advisor's move) and a one-line grade after each hand; off by default | Bots | Improving | Grades already computed silently (`BotPractice.jsx:1807-1961`) | High | M | Settings (#6) |
| 9 | Practise any Bots level without the bank gate ("practice table": any level, chips not counted) | Bots | Improving | Levels locked live | Med | S | none |
| 10 | Bots stack depth: short (20-40 BB), standard (100 BB), deep (200 BB) tables where bots sit with the same depth | Bots | Improving | Bots fixed at 1,000 BB (`botLevels.js:77`) | Med | S | none |
| 11 | Progress over time: accuracy by week and by skill (street, what you face, stack) as a small chart | Trainer / Profile | Improving, returning | Snapshot only; grades have timestamps | Med | M | none |
| 12 | Equity and pot-odds quick drill (guess equity vs a range / is this call profitable?, scored) | Trainer | Beginner, improving | No drill; calculator exists | Med | M | `oddsCalculator.js` |
| 13 | Sounds (deal, chips, your turn, win) with volume and mute in Settings; haptic tick on phones | All tables | Everyone | No audio code | Med | M | #6 |
| 14 | Keyboard shortcuts at tables (F fold, C check/call, R raise, 1-4 presets, Enter confirm, ? shows keys) | All tables | Desktop players | No keydown at action buttons | Med | S | none |
| 15 | Friends **table ledger and hand history**: who's up and down since the table opened, the last 30 hands with replay | Friends | Friends, host | `view.hand.log` used for stats only | Med | M | Replayer reuse |
| 16 | Friends host timing: turn time (15/30/60s) and a time bank per player | Friends | Host | Fixed 30s | Med | S-M | Edge function redeploy |
| 17 | Share a hand as text (copy) and "Review this hand" from Trainer and Friends | Bots, Friends, Trainer | Improving | No export; Review hand-off from Bots only | Med | S | none |
| 18 | Pre-actions Check/Fold and Call any; ⅓ and ¾ pot presets | All tables | Regular players | `PreActionButtons.jsx:10-14`, `raisePresets.js:37-48` | Med | S | none |
| 19 | Send feedback (mailto or GitHub issue link) from Help and the error screen | All | Paul (learning what breaks) | No feedback path | Med | S | #3 |
| 20 | Accessibility pass: card names for screen readers, focus inside dialogs, visible focus rings, pre-action contrast (about 2:1 today) | All | Screen-reader and keyboard users | `Card.jsx`, `PreActionButtons.jsx:42-49` | Med | M | none |
| 21 | Sit & Go review summary (mistakes, biggest pots, Review hands) | Bots | Improving | `SitAndGoResult.jsx` has none | Low | S | none |
| 22 | Sync the remaining Trainer filters to the cloud | Trainer | Returning | `cloudSave.js:30-31` | Low | S | none |
| 23 | Trainer difficulty (Basics / Standard / Advanced: basics = preflop first-in and clear-cut postflop spots) | Trainer | Beginner | No level | Med | M | #3 |
| 24 | Achievements / badges (first 100 spots, 7-day streak, clear a chart, win a Sit & Go) | Profile | Returning | None | Low | M | #2, #4 |
| 25 | Emotes at Friends tables (a few tap reactions on avatars) | Friends | Friends | None | Low | S-M | Edge function redeploy |
| 26 | QR code for the invite | Friends | In-person games | None | Low | S | none |
| 27 | Spectator label, watcher count and watcher chat | Friends | Friends | Partial spectating | Low | M | Edge function redeploy |
| 28 | Antes in Sit & Go late levels; push/fold charts | Bots, Review | Tournament players | No antes outside Review | Low | M | #4 |
| 29 | Run it twice at Friends tables (host option) | Friends | Friends | None; PokerNow has it | Low | M | Edge function redeploy |
| 30 | Bot style tags at the table (e.g. "loose", "tight") and quick notes | Bots | Improving | Styles hidden | Low | S | none |
| 31 | Install as an app (PWA, offline shell) | All | Returning on phones | No manifest or service worker | Low | M | #5 |
| 32 | Privacy-friendly usage analytics (page views only) | All | Paul | None | Low | S | #7 (disclose it) |

---

## 6. Must have, Should have, Nice to have

**Paul's decision (Dec 30, 06:23Z):** "No to 8,9,10,30. Build everything else." So 28 features are in scope: all 7 Must haves, Should haves #11-#20, and Nice to haves #21-#29, #31 and #32. Not building: #8 Bots coach option, #9 practice any level, #10 Bots stack depths, #30 bot style tags. The build prompt in section 10 covers only the 7 Must haves; the other 21 need their own specs from the table in section 5.

**Must have (7)**
1. Coach mode with Try again (#1)
2. Mistakes list and review queue (#2)
3. Welcome and Help (#3)
4. Preflop chart browser and quiz (#4)
5. Invite link polish and arrival screen (#5)
6. Settings sheet with free four-color suits and BB display (#6)
7. Privacy, terms, account deletion, data download and 404 (#7)

**Should have (13)**: Bots coach option (#8), practice any level (#9), Bots stack depths (#10), progress over time (#11), equity and pot-odds drill (#12), sounds (#13), keyboard shortcuts (#14), Friends ledger and hand history (#15), Friends turn time and time bank (#16), share a hand and Review from anywhere (#17), Check/Fold, Call any and more presets (#18), send feedback (#19), accessibility pass (#20).

**Nice to have (12)**: Sit & Go review summary (#21), sync remaining filters (#22), Trainer difficulty (#23), achievements (#24), emotes (#25), QR invite (#26), spectator label and chat (#27), antes and push/fold charts (#28), run it twice (#29), bot style tags (#30), install as an app (#31), analytics (#32).

---

## 7. The 5 to build first, in order

1. **Coach mode with Try again.** It turns every Trainer hand into a lesson at the moment it matters, fixes the most confusing moment in the beginner walk-through (raise, play two streets, then learn it was wrong), and reuses grading that already exists. Medium effort, no backend.
2. **Mistakes list and review queue.** The app already saves every graded decision with the spot id, variant and depth, so re-dealing a miss is cheap. This is the main reason to come back each day and pairs with the existing streak.
3. **Welcome and Help.** Every beginner stuck point traces back to jargon (BTN, effective stack, VPIP) and no hand rankings. It's also where Send feedback and the privacy links live.
4. **Preflop chart browser and quiz.** Every serious trainer has it (PokerCoaching charts and quizzes, GTO Wizard Study). The app already computes a 169-hand chart per spot in `spotAdvisor`, so the charts match the grader.
5. **Invite link polish.** Friends is the social hook, and the first thing a friend sees is a blank link preview and a confusing screen. Small effort, no server change.

Settings (#6) and Privacy/deletion (#7) are also Must haves and are in the build prompt; they rank just after because they matter most once the app goes into the app stores, and #7 needs a Supabase function deploy.

---

## 8. Ideas rejected

| Idea | Why not |
|---|---|
| Global chip leaderboard | Chips come from free timers and a chip code up to 1T, so a chip ranking means nothing. A Trainer accuracy ranking among friends could come later. |
| Public lobby of open Friends tables | Tables are private by design; a public list invites strangers into friends' games and needs moderation. |
| Push or email notifications | Needs a service worker, consent and an email sender. The review queue (#2) gives a reason to return without nagging. |
| Multi-table tournaments with many humans | Needs registration, scheduling and table balancing for a small audience. Sit & Go vs bots plus Friends covers practice. |
| HUD with opponent stats on humans | Friends play casually; a HUD there changes the feel. Bot style tags (#30) cover the useful part. |
| Solver features (custom solves, node locking, aggregated flop reports) | Out of scope for a self-contained web app; the advisor already scores options. |
| Other games (Omaha, Stud) | CLAUDE.md: Texas Hold'em only for now. |
| Light theme | Paul chose one dark lobby theme for every tab. |
| Straddle, rabbit hunt, bomb pots | Home-game extras with little training value. |
| Multi-tabling | Hard on phones; little training value. |
| Real-money anything | Left out entirely (A2). |
| #8 Bots coach option, #9 practice any level, #10 Bots stack depths, #30 bot style tags | Paul said no on Dec 30. |

---

## 9. Anything I couldn't check

- **A live Friends table** as host and guest on two devices. I didn't host one, because that writes to the production database (A4). Checked in code and against the Dec 25 sweep notes instead.
- **A true first visit.** The shared browser had earlier test data (A3); first-run was read from the code.
- **Real cloud sign-in** (emailed link, Google), because no account may be made.
- **Paid competitor features** first-hand (GTO Wizard, DTO, PokerCoaching). Taken from store listings and reviews; some pages were cached copies from October to December 2026.
- **The iOS and Android shells.** Only the web app was tried.
- **Screen readers.** Judged from the accessibility snapshot (unnamed card images) and code, not with VoiceOver or TalkBack.
- **The test suite.** Not run: this was a read-only review, and the container has no Playwright browsers.
- **Bots levels above Beginner live**, because the shared browser's bank (411K) keeps them locked.

---

## 10. Build prompt (paste into Claude Code)

```text
Build the seven Must-have features from FEATURE_GAPS.md in paulyang1129/poker-trainer, in one run, on one branch, with one merge and one deploy at the end.

SETUP
- Start from the latest main. Create ONE branch named fix/must-haves (fix/** runs the full Playwright CI on every push and makes no Vercel deploy; vercel.json deploys only main and preview/**). Never push to a preview/ branch.
- Copy FEATURE_GAPS.md (from the poker-trainer-review folder in the project files, or paste it in) into docs/FEATURE_GAPS.md on the branch.
- Read CLAUDE.md first and follow it: rules in src/engine (no window/localStorage/React there; engine-portable test enforces it), all saved data through src/platform/storage.js, add new synced keys to SYNCED_KEYS in engine/cloudSave.js, test hooks only through testOverrides(), small focused components, plain JavaScript.
- No new npm packages. If something truly needs one, stop and ask first.
- Make sensible assumptions without stopping to ask; log each one in docs/FEATURE_GAPS.md under a "Build assumptions" heading.

THEME (every new screen)
- One poker-lobby theme, the same as today: charcoal page (--page-bg), black header, solid .lobby-panel panels with the --lobby-line hairline, red pill buttons (.lobby-btn, .lobby-btn-outline), gold for money (--lobby-gold), green for counts (.lobby-pill-green), .lobby-title section titles, bundled Roboto.
- No gradients. No emoji and no glyph characters (♠ ↩ ≡ ▶ ✕) as button icons; use text or the existing inline SVG icons.
- Bottom sheets on phones, side panels or dialogs on computer screens (DESK_QUERY), like the profile and shop sheets.
- Every new dialog: role="dialog", aria-label, Esc closes, focus moves in and returns on close, visible focus ring.

FEATURE 1: Coach mode with Try again (Trainer)
- Pref poker-trainer-coach (default on, cloud-synced). Toggle in the Trainer side menu and in Settings.
- When on, right after the key decision is graded (gradeSituationDecision / the multiway equivalent), pause play and show a coach panel over the action area: verdict (Best / Close / Mistake), Best play, Why, Pot odds line, cost in BB, and two buttons: Continue (plays the hand on) and Try again.
- Try again re-deals the same spot (same situation, variantIndex, depthBB and seed) back to the key decision, without counting the first attempt again. The retry's grade is shown but does not change records, streak or leak data.
- Revive or replace the unused DecisionFeedback.jsx; delete dead code you don't reuse (also GameOver/handleRebuy/Deal Again in DealMeIn.jsx, which can't be reached).
- The hand-end review states the key decision first; the overall grade can't read "Good play" when the key decision was a Mistake (cap it at C, and say why).
- Reload during the coach panel brings the panel back (resume note).
Acceptance: with coach on, a forced mistake spot (trainerSituation override) shows the panel before the next street; Try again returns to the same cards and board at the decision; Continue finishes the hand; off = today's behaviour.
Tests: unit for the grade cap and the "retry doesn't count" rule; e2e trainer-coach.spec.js covering on, off, Try again and reload.

FEATURE 2: Mistakes list and review queue (Trainer)
- Engine: src/engine/reviewQueue.js (pure). Each item: { id, vi, bb, box, due, lastTs, misses }. A miss adds or resets the item to box 0 (due in 1 day); a right answer moves it up a box (boxes due after 1, 3, 7, 21 days); right in the last box removes it. Keep at most 200 items. Use the day boundaries in engine/dailyPractice.js.
- Feed it from recordSpotGrade (Trainer key decisions) and from the chart quiz (feature 4).
- Storage: key poker-trainer-review-queue, cloud-synced.
- UI: a "Review queue" panel on the Trainer lobby: "N due today", the next few spots in words (street, what you face, depth), Deal due spots (deals only due items, in due order, with a running score), and "Your mistakes" list (newest first, each with Retry).
- Due spots count toward the daily goal.
Acceptance: getting a forced spot wrong adds it, due tomorrow; faking the clock (test override for "now") makes it due; a right retry moves it up and off "due today".
Tests: unit tests for every box move, the cap, damaged saved data; e2e review-queue.spec.js.

FEATURE 3: Welcome and Help (all tabs)
- First visit (pref poker-trainer-welcomed missing): a welcome sheet with three choices: "I'm new to poker" (opens Help at How a hand works, then Trainer with Basics-friendly filters: preflop, first in), "I know the rules" (Trainer), "Play with friends" (Friends). Skipped for invite links (?table=) and automated browsers unless a test override asks.
- A Help button in the header (text "Help" or a "?" SVG icon with aria-label) opens a Help sheet with sections: How a hand works, Hand rankings (all ten, drawn with the app's Card component, best first), Positions (a small table diagram with UTG to BB), Words we use (BB, effective stack, pot odds, equity, VPIP, PFR, aggression, c-bet, 3-bet, all-in, side pot), How each tab works, Play chips (no real money; how free chips work), Send feedback (mailto link to an address you set in one constant; leave a TODO if unknown) and links to Privacy and Terms.
- Each Help section is deep-linkable (#help/rankings) so other screens can link to it; add small "What's this?" links beside jargon on the Trainer filters and the spot banner.
Acceptance: fresh profile shows the welcome once; Help opens from every tab on phone and desktop; every section reachable; hand rankings render correctly.
Tests: unit test that the rankings list matches handEvaluator's order; e2e help.spec.js; add help and welcome to capture-layout.

FEATURE 4: Preflop chart browser and quiz (Review tab, new "Charts" tool)
- Add a fourth Review tool "Charts" beside Review a hand / Odds / Hand strength (pref poker-trainer-evaluator-mode gains 'charts').
- Charts come from the same advisor the app grades with: build each spot with spotBuilder (6-handed, everyone folds to the seat for "first in"; one open from a chosen seat for "vs an open") and read the 169-hand chart from spotAdvisor.adviseSpot (advice.chart). Precompute or memoize; the screen must stay responsive on a phone.
- Pick: situation (First in / Vs an open), your seat, opener's seat (vs an open), stack (100 / 40 / 20 BB). Show the 13x13 grid with the lobby colours, a legend, and per-cell details on tap (works on phones, not hover-only).
- Quiz mode: deals a random seat, situation, depth and hand; the player taps Fold / Call / Raise (or Jam where the chart says all-in); instant right/wrong with the chart cell highlighted; streak and score; misses go into the review queue (feature 2) as chart items.
Acceptance: the chart for BTN first in at 100 BB matches what Review a hand recommends for the same spot; quiz answers match the chart; tapping a cell shows its action.
Tests: unit test comparing a sample of chart cells with adviseSpot answers; e2e charts.spec.js for browse and quiz.

FEATURE 5: Invite link polish (Friends)
- Add a public/ folder with favicon.svg (red spade on charcoal, matching the header logo), an og-image.png (1200x630, lobby style, "Poker Trainer"), manifest.webmanifest (name, short_name, theme_color #141416, background_color, icons).
- index.html: description, theme-color, Open Graph and Twitter card tags (title "Poker Trainer", description "Practice poker spots, play bots, or host a private play-chips table with friends.", image).
- Arrival from ?table=CODE: show only the invite card first: "You're invited to table CODE", the name box (prefilled from the profile and saved back to the profile name), the avatar picker inline, and Join table. The Host card collapses under "Or host your own table". A wrong or closed code shows its message in the card.
- After joining as a watcher: a one-time banner with blinds, starting stack, turn time ("30 seconds a turn") and "Tap an open seat to sit down".
- Host share text includes the blinds and starting stack.
Acceptance: link preview tags present in the built index.html; arrival screen on a 380px phone shows the invite card above the fold with nothing else competing; name typed there shows in the profile.
Tests: unit or build check that index.html has og:title, og:image and the manifest link; e2e in friends.spec.js using ?net=local for the arrival flow and banner.

FEATURE 6: Settings sheet
- Settings opens from the profile menu and from Help. Prefs saved through storage.js and cloud-synced:
  - Four-color suits (free): recolours suit ink on any card design (spades black, hearts red, diamonds blue, clubs green) with ink contrast at least 4.5:1 (reuse the card-design contrast test). The 2.5M shop design stays and owners keep it.
  - Show amounts in big blinds at tables (seat stacks, bets, pot, call and raise buttons, history amounts). Do it through one formatting helper, not per component.
  - Animation speed: Normal / Fast / Off (Off also respects prefers-reduced-motion; Fast halves chip, deal and next-hand delays at Bots).
  - Trainer coach mode (feature 1).
  - Chat pop-ups at Friends tables (move the existing pref here; keep the in-chat toggle pointing to it).
  - Show welcome tips again.
Acceptance: each setting changes the table live without a reload and survives a reload and a cloud sync.
Tests: unit tests for the BB formatter and four-color contrast; e2e settings.spec.js toggling each one.

FEATURE 7: Privacy, terms, account deletion, data download, 404
- /privacy and /terms as in-app pages (simple path routing in App.jsx; vercel.json keeps rewriting to index.html). Write plain-English drafts from what the code actually does: play chips only, no real money, no ads; email used only for cloud-save sign-in through Supabase Auth; what's stored (the SYNCED_KEYS list in words); Friends tables stored on Supabase until closed, cleared after 2 days unused; no analytics; how to delete. Mark both pages "Draft, to be reviewed" in a comment and in the build summary so Paul reviews the wording before relying on it.
- Profile → Your data: Download my data (a JSON file of every SYNCED_KEYS value), Delete account.
  - Signed in: confirm by typing DELETE, then delete the cloud_saves row (RLS policy cloud_saves_delete_own exists), sign out, clear local data, reload as a new player. Deleting the sign-in itself needs the service role: add a Supabase Edge Function delete-account that deletes the calling user (auth.admin.deleteUser on the verified JWT's user id) and call it first. If you can't deploy it with the Supabase CLI in this run, ship the client with a clear fallback message and list the deploy as the one remaining step.
  - Signed out: Erase this device's data (same confirm).
- Unknown paths show a 404 panel in the lobby style with "Back to the lobby".
- Links to Privacy and Terms in Help, in the profile, and under the cloud-save sign-in.
Acceptance: download contains every synced key; delete leaves no local data and no cloud row (cloudFake in e2e); /nope shows the 404; /privacy and /terms render on phone and desktop.
Tests: unit test for the export builder; e2e account-data.spec.js with the cloudSave override.

FINISHING
- Update CLAUDE.md: feature table rows, file structure, new prefs and storage keys, the review queue rules, the Charts tool.
- Run node tests/unit/run.mjs and npm run build locally; push the branch and wait for CI (unit, build, the full Playwright suite and capture-layout) to pass. Fix anything red. Keep pushes few: each push reruns the 70-minute suite.
- Check capture-layout screenshots for every new screen at phone upright and sideways, tablet and desktop: nothing clipped or overlapping.
- When everything is green: squash-merge fix/must-haves into main once (one production deploy). Then check the Vercel production deployment is READY and the live site loads, and open each new feature once on the live site.
- If the Friends server code changed (it shouldn't for these seven), rebuild core.js with node scripts/build-friend-server.mjs and deploy the friends-table function separately; Vercel doesn't deploy it.
- Report: what was built, assumptions made, anything left (for example the delete-account function deploy or the feedback email address), and links to the merge and the deployment.
```

---

## Build assumptions (Dec 31, branch fix/feature-build)

- Coach mode is a Settings switch, on by default for people and off in automated browsers (so the existing Trainer tests play as before). A Try again hand is practice: it records no stats, grades, leak data or queue result.
- The hand grade can't read better than C when the key decision was a mistake.
- Review queue boxes are 1, 3, 7 and 21 days; a right answer moves an item up a box, a miss sends it back to the first; at most 200 items.
- Difficulty: Basics deals preflop spots 70% of the time on Mix and only clear-cut variants (best move at least 2.5 BB ahead); Advanced deals close spots (under 1 BB apart) where it can.
- Charts are built from the same advisor that grades Review a hand, at 100, 40 and 20 BB, plus push/fold at 10, 7 and 5 BB; Jam shows where the advisor's raise is all in.
- Amounts in BB apply at the tables (Trainer, Bots, Friends); the bank, the shop and the profile stay in chips.
- The privacy and terms pages are draft text for Paul to review. They mention Supabase, Vercel and Vercel Web Analytics.
- Account deletion calls a `delete-account` Edge Function; until it's deployed the app deletes the cloud save row and signs out, and says the sign-in itself wasn't deleted.
- Feedback goes to a new insert-only `feedback` table (migration in the branch, not applied).
- Analytics is Vercel Web Analytics (page views only, no cookies), loaded only in production over https.
- Install as an app: a small service worker (network first for pages, cache first for built assets), only in production over https and never inside the native shells.
- Pre-actions: "Call any" was added beside the existing Check/Call; the existing Fold already checks when nothing is bet, so "Check/Fold" is that button (its label says "check if free"). Facing a bet the raise sizes stay 2×, 3×, Pot, All In (a unit test pins them); ⅓ and ¾ pot are added into an unbet pot only.
- Keyboard: F, C (or K), R (or B), 1 to 9 for raise sizes, Enter, Esc, ?. Keys never act while typing or with a dialog open.
- Sounds are made with Web Audio (no sound files), on by default for people and off in automated browsers.
- Progress over time keeps weekly counts (26 weeks) so it outlives the last-200 grade list; by-skill rows use the last 200 grades.
- Friends ledger and hand history are kept by each player's browser tab from the hands it saw (the table server keeps no history), last 30 hands. Review this hand needs your own cards, so a watcher's hands can be copied but not reviewed.
- Share a hand copies plain text; the Trainer's review copies the spot and your graded decisions (the Trainer already reviews each decision on the spot, so it has no separate Review hand-off).
- Antes start at Sit & Go level 7 (300/600) at an eighth of the big blind, rounded.
- Badges: First spot, 100 spots, 7-day streak, Chart sharp (10 quiz hands right in a row), 100 hands vs bots, Sit & Go winner, Game night (a Friends hand).
- Friends turn clock: 15, 30 or 60 seconds (30 stays the default). Time bank: off (default), 30 or 60 seconds, used once its turn clock runs out, not refilled during the table; the host setting it again refills everyone's.
- Emotes are six short words (Nice!, Wow, Ha!, Ouch, GG, Hmm…), not pictures, from seated players only, not kept in the chat, at most 4 in 10 seconds.
- Watchers: counted from who's online without a seat; they can chat at the server-run tables, and their lines say "watching".
- Run it twice is a host switch (off by default) that applies to every all-in before the river; the players aren't asked one by one. Each pot splits in two, the odd chip to the first run.
- #16, #25, #27 and #29 change the Friends table server: its bundle (`supabase/functions/friends-table/core.js`) was rebuilt, and the `friends-table` Edge Function has to be redeployed when this goes live.
