# How the bots decide

Code: `src/engine/botBrain/`. Pure JavaScript (no window, storage or React), all
randomness through a seeded RNG so tests are repeatable.

## Who a bot is

Every bot is a **blend of two player types** (for example 70% solid regular, 30%
calling station), plus its own small variations. The types are only ingredients:
the game never shows a style label.

| Ingredient | Plays | Bets and raises | Bluffs | Folds to pressure | Tilts |
|---|---|---|---|---|---|
| Regular (`gto`) | ~25% of hands | often | balanced | sometimes | rarely |
| Calling station | ~45% | rarely | almost never | hardly ever | a bit |
| Nit | ~14% | with good hands | rarely | often | rarely |
| Loose-aggressive (`lag`) | ~33% | a lot, many 3-bets | often | sometimes | some |
| Maniac | ~55% | constantly, big sizes | constantly | rarely | easily |
| Tilter | ~26% | normal | normal | normal | very easily |

The traits (`profile.js`) are dials from 0 to 1: looseness, preflop raising,
3-bet appetite, postflop aggression, bluffing, stickiness (hates folding),
trapping (slowplays), bet-size habit, size "tell", adaptivity (uses reads),
discipline (resists tilt) and noise (how often it makes an off choice).

## Mood

After each hand (`updateMood`): losing about 25+ big blinds or 30% of the stack,
or losing a big hand at showdown, raises **tilt** (less for disciplined bots).
Tilt fades over the next hands and a big win calms the bot. While tilted a bot
plays more hands, bluffs and calls more, sizes up, traps less and pays less
attention to reads. Under about 13 big blinds a bot switches to push-or-fold.

## Reads

`reads.js` keeps table-wide counts on every player (the human is `player`):
hands played, preflop raises, 3-bets, postflop bets vs calls, folds when facing
a bet, and river bets shown down as bluffs or value. `getRead` blends these with
a typical player so a few hands don't swing it, scaled by the bot's adaptivity.
So a regular starts bluffing more into someone who folds a lot, calls lighter
against someone caught bluffing, and a calling station barely notices.

## Preflop (`preflop.js`)

Hands are ranked by percentile (Chen formula, small pairs nudged up). Each spot
sets a range width from position and players behind, the action so far
(unopened, limpers, open, 3-bet, 4-bet), the raiser's likely range (position
and reads), raise size, stack depth and the bot's dials. Hands well inside a
range are always played; hands near the edge are played some of the time.
Only passive bots limp. 3-bets and 4-bets mix value hands with some bluffs
(suited aces, suited connectors), and big all-in decisions use equity against
the raiser's range and the pot odds.

## After the flop (`postflop.js`)

1. **Read the hand against the board** (`handRead.js`): monster, strong (top pair
   good kicker, overpair, two pair), medium, weak, draw or air, with draws
   (flush, open-ended, gutshot, backdoor) and board threats.
2. **Estimate equity** (`equity.js`) by dealing each opponent a hand from their
   likely range (narrowed by what they did: a 3-bettor who bets twice holds more
   strong hands than a limper who checks) and running out the board, about 220
   times. The same simulation tells how each opponent's range splits into hand
   types, which drives how often they'd fold to a bet of a given size.
3. **Score the options**: check, bets of 1/3, 1/2, 3/4, pot and overbet (or all-in
   when stacks are short); facing a bet: fold, call (pot odds plus implied odds
   for big draws), or raise. Each option's value counts fold equity, equity when
   called, position and the risk of being raised.
4. **Add the personality**: aggressive bots like betting, bluffers like bluffing
   (less multiway), sticky bots dislike folding, passive bots rarely raise,
   trappy bots sometimes just check or call a monster on a dry board, and some
   bots size small with medium hands and big with monsters.
5. **Pick with some randomness** (a softmax over the scores), so the same spot
   doesn't always get the same answer.

Bet sizes are rounded to amounts people bet (half big blinds when small, whole
big blinds in the middle).

## In the game

- **Bot Practice**: `createTableDecider` plugs each bot's brain into the
  seat-ordered betting loop with the hand so far; `finishHandForBrains`
  updates moods and reads at the end of each hand. A new table starts fresh reads.
- **Friends tables**: the host can seat bots. `friendBots.js` turns the friends
  table state (`engine/friendTable.js`) into the brain's situation, plays the
  brain's answer as a legal table action, and after each hand updates reads (on
  people and bots) and each bot's mood. The host's browser runs it.
- **Trainer**: `createTrainerOpponent` is a heads-up brain that learns the player
  over the session (a new opponent after a rebuy). The Trainer's flow has no
  opponent re-raise or button fold yet, so there a raise becomes a call and a
  button fold becomes a limp.
- **Tests**: when an e2e test sets a scripted bot hook (`botSeq`, `botCall`,
  `bot3Bet`, `botPreflopRaise`, `botAlwaysBet`, `botNeverBet`), Bot Practice uses
  the old rule-based bots in `gtoLogic.js` so those tests stay deterministic.
  `botStyle` pins a test bot to one pure ingredient.

## Tests and tuning

- `tests/unit/bot-brain.test.mjs`: decisions in typical spots by type (folds 7-2
  under the gun, never folds aces or the nuts, slowplays sets sometimes, bluffs
  missed draws at type-appropriate rates, adapts to reads, tilts).
- `tests/unit/bot-soak.test.mjs`: thousands of bot-only hands through the real
  betting loop and side pots: chips conserved, per-type long-run stats in
  realistic bands, and bots bluffing more against a player who folds too much.
- `node scripts/dev/sim-bots.mjs [hands] [seed]` prints each type's stats.
