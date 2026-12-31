// Practice situations for the Trainer.
//
// Each situation drops the player into a set-up heads-up spot (the preflop
// action, earlier streets and the opponent's bet already in place), lets them
// play the hand out against the opponent brain, and grades the key decision
// (the first one they make) against an answer written for that spot.
//
// A situation template has:
//   id, group ('preflop' | 'flop' | 'turn' | 'river'), title, story
//   heroPos   'BTN' | 'BB' (heads-up: the button is the small blind)
//   stackBB   both players' stacks at the start of the hand, in big blinds
//   oppStackBB  (optional) the opponent's stack when it differs from the player's
//   otherDepths (optional) the same spot at other stack depths, so the right play
//             can change with the stacks: [{ stackBB, oppStackBB?, story, script?,
//             oppRange?, variants }]. Fields left out come from the template.
//   street    the street the player is dropped into
//   script    the action so far, after the blinds: [street, who, act, toBB]
//             who 'hero' | 'opp'; act 'bet' | 'raise' | 'call' | 'check';
//             toBB = that player's total on the street after acting (bet/raise/call)
//   oppRange  hand classes the opponent can hold ('AKs', 'QQ', 'T9o' ...)
//   variants  [{ hero, board, best, ok?, size?, sizeWhy?, why, miss?, expect?, cost? }]
//     hero    two card specs ('A:x 5:x') or a hand class ('KQo', '[76]4s', '99')
//     board   five card specs (the cards after the key street are run out later)
//     best    the right play(s): 'fold' | 'check' | 'call' | 'bet' | 'raise'
//     ok      plays that are close (graded "slightly off", not a mistake)
//     size    for a bet/raise: { pot: 0.33 } | { x: 3 } (× their bet) | { bb: 22 } | { allIn: true }
//     expect  made-hand score the hero must hold on the key street (checked by tests)
//
// Card specs: 'RANK:SUIT'. RANK is a rank ('A', 'T', '7'), a choice ('[KQJ]')
// or '*' (any rank not already on the board or in the player's hand). SUIT is a
// suit variable ('x', 'y', 'z', 'w': each stands for a different suit, shared by
// every card in the deal) or '?' (any suit; on the board, the least-used suit so
// far, so wildcards don't build flushes).
//
// Pure JS: no React, window or localStorage.

import { RANKS, SUITS, evaluateBestHand } from './handEvaluator.js';
import { BIG_BLIND, SMALL_BLIND, fmt } from './gtoLogic.js';
import { judgeBetSize } from './betSizing.js';
import { getRating } from './decisionAnalyzer.js';
import { MULTIWAY_SITUATIONS } from './situationsMultiway.js';
import { expandGenerated } from './situationsGenerated.js';
import { sampleRangeHand } from './botBrain/equity.js';

export const SITUATION_GROUPS = [
  { id: 'mix',     label: 'Mix' },
  { id: 'preflop', label: 'Preflop' },
  { id: 'flop',    label: 'Flop' },
  { id: 'turn',    label: 'Turn' },
  { id: 'river',   label: 'River' },
];

// Opponent ranges used by several spots.
const BTN_OPEN = ['AA', 'KK', 'QQ', 'JJ', 'TT', '99', '77', '55', '33', 'AKs', 'AQo', 'AJs', 'A9o', 'A5s', 'A2o', 'KQo', 'KJs', 'KTo', 'K8s', 'K5o',
  'QJs', 'QTo', 'Q9s', 'Q6o', 'JTs', 'J9o', 'J7s', 'T9s', 'T8o', '98s', '97o', '87s', '86o', '76s', '65s', '54s', '43s'];
const BB_DEFEND = ['TT', '88', '66', '44', '22', 'AQo', 'AJo', 'ATs', 'A8o', 'A6s', 'A4s', 'KJo', 'KTs', 'K9o', 'K7s', 'K4s', 'QJo', 'QTs', 'Q8o',
  'Q7s', 'JTo', 'J9s', 'J8o', 'T9o', 'T8s', 'T7s', '98o', '97s', '87o', '86s', '76o', '75s', '65o', '64s', '54o', '53s'];
const BB_3BET = ['AA', 'KK', 'QQ', 'JJ', 'AKs', 'AKo', 'AQs', 'A5s', 'A4s', 'KJs', 'K9s', 'QTs', 'J9s', '76s', '65s'];
const ANY = ['AKo', 'A9s', 'A3o', 'KTo', 'K6s', 'Q9o', 'Q4s', 'J8o', 'J3s', 'T7o', '96s', '85o', '74s', '63o', '52s', '42o', '99', '66', '33'];

export const SITUATIONS = [
  // ── Preflop ────────────────────────────────────────────────────────────────
  {
    id: 'pf-btn-open', group: 'preflop', title: 'Open from the button',
    story: 'Heads-up, 100 big blinds deep. You have the button and act first.',
    heroPos: 'BTN', stackBB: 100, street: 'preflop', script: [],
    oppRange: ANY,
    variants: [
      { hero: '[KQ]7o', best: ['raise'], size: { bb: 2.5 }, why: 'Heads-up the button opens most hands. A king or queen with a low kicker is ahead of the big blind’s random hand, and you have position on every street.',
        miss: { fold: 'Folding here gives away the blinds with a hand that’s ahead.', call: 'Limping lets the big blind see a free flop.' } },
      { hero: '[76]4s', best: ['raise'], size: { bb: 2.5 }, why: 'Small suited cards play well in position: you make straights and flushes, and a raise often just takes the blinds.',
        miss: { fold: 'Heads-up this hand is too good to fold from the button.', call: 'Limping gives up the chance to take the pot right away.' } },
      { hero: 'J8o', best: ['raise'], size: { bb: 2.5 }, why: 'Two connected cards with a jack are a clear open heads-up: about 50% against a random hand, plus position.',
        miss: { fold: 'Heads-up the button should play most hands; this one is comfortably in.' } },
      { hero: '[78]2o', best: ['fold'], ok: ['raise'], why: 'Unconnected offsuit trash like this is one of the few hands that loses money even from the button. Opening it now and then is fine; folding is the safer default.',
        miss: { call: 'Limping a hand this weak just invites the big blind to raise you off it.' }, cost: 0.6 },
    ],
    otherDepths: [
      {
        stackBB: 25, story: 'Heads-up, only 25 big blinds each. You have the button and act first.',
        variants: [
          { hero: '[KQ]7o', best: ['raise'], size: { bb: 2 }, sizeWhy: 'At 25 big blinds a min-raise to 2 is plenty: it risks less, takes the blinds just as often, and leaves you room to fold if they shove.',
            why: 'Still an easy open at 25 big blinds: a king or queen is ahead of a random hand. Open small, because the big blind can re-shove.',
            miss: { fold: 'Folding gives away the blinds with a hand that’s ahead.', call: 'Limping lets the big blind see a free flop or shove on you.' } },
          { hero: 'A[2-5]o', best: ['raise'], size: { bb: 2 }, sizeWhy: 'At 25 big blinds a min-raise to 2 is plenty: it risks less and keeps the shove-or-fold decision theirs.',
            why: 'Any ace opens at 25 big blinds. Min-raise: you’re happy to call a re-shove with most aces at this depth.',
            miss: { fold: 'An ace is far too strong to fold heads-up.' } },
          { hero: '[78]2o', best: ['fold'], ok: ['raise'], why: 'With 25 big blinds a raise that gets re-shoved costs you a big share of your stack, and this hand can’t call. Fold the very worst hands.',
            miss: { call: 'Limping trash this short just invites a shove.' }, cost: 0.6 },
        ],
      },
    ],
  },
  {
    id: 'pf-bb-defend', group: 'preflop', title: 'Defend your big blind',
    story: 'Heads-up, 100 big blinds. The button opens to 2.5 big blinds. You need 1.5 more to see a flop.',
    heroPos: 'BB', stackBB: 100, street: 'preflop',
    script: [['preflop', 'opp', 'raise', 2.5]],
    oppRange: BTN_OPEN,
    variants: [
      { hero: '[QJ]5o', best: ['call'], why: 'You get great odds: 1.5 to win 3.5, so you need about 30% equity, and a queen or jack with a kicker has more than that against a wide button range.',
        miss: { fold: 'Folding gives up too often; the button wins by raising any two.', raise: 'This hand doesn’t want a bigger pot out of position. Calling keeps it cheap.' } },
      { hero: 'T4s', best: ['call'], why: 'Suited hands defend easily at this price: the flush potential and position-free price make a call worth it.',
        miss: { fold: 'Suited hands are the easiest defends at these odds.' } },
      { hero: 'A[QJ]o', best: ['raise'], size: { bb: 9 }, why: 'Ace-queen and ace-jack are well ahead of a wide button range. Re-raise for value: worse aces and kings pay you.',
        miss: { call: 'Calling lets the button see a cheap flop with many worse hands that would have paid a re-raise.', fold: 'Folding a hand this strong is a big mistake.' } },
      { hero: 'A5s', best: ['raise', 'call'], size: { bb: 9 }, why: 'Ace-five suited works either way: a re-raise has blockers to the button’s best hands and makes straights and flushes when called; a call is fine too.' },
      { hero: '[78]3o', best: ['fold'], ok: ['call'], why: 'Even with a good price, unconnected low offsuit cards miss too often and win too little when they hit. Let this one go.',
        miss: { raise: 'Re-raising trash out of position burns chips.' }, cost: 0.6 },
    ],
    otherDepths: [
      {
        stackBB: 15, story: 'Heads-up, only 15 big blinds each. The button min-raises to 2 big blinds. You need 1 more.',
        script: [['preflop', 'opp', 'raise', 2]],
        variants: [
          { hero: 'A[QJ]o', best: ['raise'], size: { allIn: true }, why: 'At 15 big blinds a re-raise is an all-in. Ace-queen and ace-jack crush a wide button range, and shoving wins the 3 big blinds in the middle often.',
            miss: { call: 'Calling out of position this short wastes your hand: shove and make them decide.', fold: 'Folding a strong ace this short is a big mistake.' } },
          { hero: '55', best: ['raise'], ok: ['call'], size: { allIn: true }, why: 'A small pair is a re-shove at 15 big blinds: it’s ahead of most of a min-raising range, and folds win a pot that’s a fifth of your stack.',
            miss: { fold: 'A pocket pair this short is too strong to fold to a min-raise.' } },
          { hero: 'T4s', best: ['call'], ok: ['fold'], why: 'You pay 1 to win 3, so you need only 25%. A suited hand gets there, but it’s too weak to shove.',
            miss: { raise: 'Shoving ten-four gets called by every hand that beats it.' } },
          { hero: '[78]3o', best: ['fold'], ok: ['call'], why: 'Even at a good price, unconnected low offsuit cards miss too often. Short-stacked, every chip you waste matters more.',
            miss: { raise: 'A shove with trash gets called by better hands.' }, cost: 0.6 },
        ],
      },
    ],
  },
  {
    id: 'pf-face-3bet', group: 'preflop', title: 'Facing a 3-bet',
    story: 'Heads-up, 100 big blinds. You opened the button to 2.5 and the big blind re-raised to 9. You need 6.5 more.',
    heroPos: 'BTN', stackBB: 100, street: 'preflop',
    script: [['preflop', 'hero', 'raise', 2.5], ['preflop', 'opp', 'raise', 9]],
    oppRange: BB_3BET,
    variants: [
      { hero: '[QK][QK]', best: ['raise'], size: { bb: 22 }, why: 'Queens or kings are well ahead of a big blind 3-betting range. 4-bet to about 22 big blinds and get the money in.',
        miss: { call: 'Calling is not terrible, but you let them see a flop cheaply with hands you dominate.', fold: 'Folding a premium pair to a 3-bet is a big mistake.' } },
      { hero: '[KQ]Jo', best: ['call'], why: 'A good hand that does well in position but isn’t strong enough to 4-bet. Call and play the flop with position.',
        miss: { fold: 'This hand is too strong to fold to a 3-bet heads-up, especially in position.', raise: '4-betting turns a hand that plays well into a bluff that only gets called by better.' } },
      { hero: '[76]5s', best: ['call'], why: 'Suited connectors play well in position and you’re getting a decent price. Call and look to hit the flop.',
        miss: { fold: 'In position with a suited connector, this is a profitable call.' } },
      { hero: '99', best: ['call'], ok: ['raise'], size: { bb: 22 }, why: 'A middle pair calls: you flop sets, and you beat their bluffs. 4-betting gets called mostly by better.',
      },
      { hero: '[KQ][43]o', best: ['fold'], why: 'King or queen with a low kicker was a fine open but it’s dominated by a 3-betting range. Fold and move on.',
        miss: { call: 'Calling with a dominated hand bleeds chips when you hit top pair and they have a better kicker.', raise: 'A 4-bet bluff here has no blockers and no playability.' } },
    ],
    otherDepths: [
      {
        stackBB: 25, story: 'Heads-up, only 25 big blinds. You opened the button to 2 and the big blind re-raised to 7. You need 5 more.',
        script: [['preflop', 'hero', 'raise', 2], ['preflop', 'opp', 'raise', 7]],
        oppRange: BB_3BET,
        variants: [
          { hero: '99', best: ['raise'], size: { allIn: true }, why: 'At 25 big blinds nines are a shove against a 3-bet: you’re ahead of their bluffs and flip with their overcards. Calling leaves you an awkward stack on a scary flop.',
            miss: { call: 'Calling puts over a quarter of your stack in and you still face a bet on most flops. At this depth, shove.', fold: 'Nines are too strong to fold to a 3-bet this short.' } },
          { hero: '[QK][QK]', best: ['raise'], size: { allIn: true }, why: 'With 25 big blinds there’s no room for a small 4-bet. Just get it all in with your premium pair.',
            miss: { call: 'Calling only lets them see a cheap flop. Shove.', fold: 'Folding a premium pair is a big mistake.' } },
          { hero: '[76]5s', best: ['fold'], ok: ['call'], why: 'Suited connectors need deep stacks to pay off when they hit. At 25 big blinds you can’t win enough later to justify calling a 3-bet.',
            miss: { raise: 'A shove with a suited connector gets called by every pair and big ace.' } },
          { hero: '[KQ][43]o', best: ['fold'], why: 'A weak king or queen is dominated by a 3-betting range at any depth. Fold.',
            miss: { call: 'Calling with a dominated hand bleeds chips.', raise: 'A shove here gets called only by better.' } },
        ],
      },
      {
        stackBB: 200, story: 'Heads-up, 200 big blinds deep. You opened the button to 2.5 and the big blind re-raised to 9. You need 6.5 more.',
        variants: [
          { hero: '[2-5][2-5]', best: ['call'], why: 'At 200 big blinds a small pair is a set-mining call: you flop a set about one time in eight, and when you do their overpairs can pay off a huge pot.',
            miss: { fold: 'This deep, the money you win when you flop a set makes the call profitable.', raise: '4-betting a small pair turns it into a bluff.' } },
          { hero: '[76]5s', best: ['call'], why: 'Deep stacks are where suited connectors shine: you’re in position and the payoff when you hit is big.',
            miss: { fold: 'In position and this deep, a suited connector is a clear call.' } },
          { hero: '[QK][QK]', best: ['raise'], ok: ['call'], size: { bb: 25 }, sizeWhy: 'Deeper stacks need a slightly bigger 4-bet: about 25 big blinds.',
            why: 'Queens or kings still 4-bet at 200 deep. Go a bit bigger, to about 25 big blinds, since the stacks behind are huge.',
            miss: { fold: 'Folding a premium pair to a 3-bet is a big mistake.' } },
          { hero: '[KQ][43]o', best: ['fold'], why: 'Deep stacks make dominated hands worse, not better: top pair with a weak kicker can lose a huge pot. Fold.',
            miss: { call: 'Calling with a dominated hand this deep risks stacking off with the second-best hand.' } },
        ],
      },
    ],
  },
  {
    id: 'pf-short-shove', group: 'preflop', title: 'Short stack: shove or fold',
    story: 'Heads-up, only 12 big blinds each. You have the button and act first.',
    heroPos: 'BTN', stackBB: 12, street: 'preflop', script: [],
    oppRange: ANY,
    variants: [
      { hero: 'A[2-4]o', best: ['raise'], size: { allIn: true }, why: 'At 12 big blinds any ace is a shove from the button. You win the blinds often, and when called you have live cards.',
        miss: { fold: 'Too tight: at this depth the blinds are a big share of your stack.', call: 'Limping short-stacked invites a shove you have to fold to.' } },
      { hero: '44', best: ['raise'], size: { allIn: true }, why: 'Any pair is a shove at 12 big blinds: you’re a favorite against overcards and most calls are coin flips at worst.',
        miss: { fold: 'A pocket pair this short is a clear shove.' } },
      { hero: 'K[87]o', best: ['raise'], size: { allIn: true }, why: 'King with a middle kicker is a shove heads-up at 12 big blinds; the fold equity alone makes it profitable.',
        miss: { fold: 'At this stack size this is comfortably in the shoving range.' } },
      { hero: '[97]2o', best: ['fold'], why: 'Even short-stacked, the very worst offsuit hands fold. When called you’re a big underdog.',
        miss: { raise: 'Shoving trash gets called by everything that beats it.', call: 'Limping trash just loses the small blind slowly.' }, cost: 0.6 },
    ],
    otherDepths: [
      {
        stackBB: 3, story: 'Heads-up, only 3 big blinds each. You have the button and act first.',
        variants: [
          { hero: '[97]2o', best: ['raise'], ok: ['fold'], size: { allIn: true }, why: 'At 3 big blinds the blinds are a third of your stack, and even the worst hand has about a third of the equity when called. Shove any two cards.',
            miss: { fold: 'Waiting for a better hand this short lets the blinds eat you.', call: 'Limping lets the big blind shove you off the pot.' }, cost: 0.6 },
          { hero: 'Q[2-5]o', best: ['raise'], size: { allIn: true }, why: 'A queen at 3 big blinds is an easy shove: you’re ahead of half their hands and the blinds are a big prize.',
            miss: { fold: 'Far too tight at 3 big blinds.' } },
        ],
      },
    ],
  },
  {
    id: 'pf-call-shove', group: 'preflop', title: 'Facing an all-in',
    story: 'Heads-up, 10 big blinds each. The button shoves all in. You’re in the big blind and need 9 more to call.',
    heroPos: 'BB', stackBB: 10, street: 'preflop',
    script: [['preflop', 'opp', 'raise', 10]],
    oppRange: ['AA', 'KK', 'QQ', 'TT', '88', '66', '44', '22', 'AKo', 'AJs', 'A9o', 'A6s', 'A3o', 'KQo', 'KJs', 'KTo', 'K8s', 'K6o', 'K3s',
      'QJo', 'QTs', 'Q8o', 'Q6s', 'JTo', 'J9s', 'J7o', 'T9o', 'T8s', 'T7o', '98s', '97o', '87s', '86o', '76s', '65s', '54s'],
    variants: [
      { hero: 'K[87]o', best: ['call'], why: 'A wide 10-big-blind shove includes lots of hands you beat. You risk 9 to win 11, so you need about 45%, and a king with a middle kicker has about half.',
        miss: { fold: 'Too tight: against a wide short-stack shove this king is well worth a call.' } },
      { hero: 'A[2-4]o', best: ['call'], why: 'Any ace is a call against a 10-big-blind shove: you’re ahead of their kings, queens and small cards.',
        miss: { fold: 'Folding an ace to a short shove gives up a profitable call.' } },
      { hero: '99', best: ['call'], why: 'A middle pair is ahead of most of a wide shoving range. Call.',
        miss: { fold: 'Nines are well ahead of a 10-big-blind shoving range.' } },
      { hero: '[73]2o', best: ['fold'], why: 'Even getting a decent price, the worst hands are too far behind a shoving range. Fold and wait.',
        miss: { call: 'Calling with trash loses even against a wide range.' } },
    ],
    otherDepths: [
      {
        stackBB: 25, story: 'Heads-up, 25 big blinds each, against a tight player. The button shoves all in. You’re in the big blind and need 24 more to call.',
        script: [['preflop', 'opp', 'raise', 25]],
        oppRange: ['AA', 'KK', 'QQ', 'JJ', 'TT', '99', '88', 'AKs', 'AKo', 'AQs', 'AQo', 'AJs', 'KQs'],
        variants: [
          { hero: 'K[87]o', best: ['fold'], why: 'A deep shove from a tight player is big pairs and big aces. A king with a middle kicker is crushed: you need about 48% and have under 30%.',
            miss: { call: 'The same king that calls a 10-big-blind shove is a fold here: this range is much stronger.' } },
          { hero: 'A[2-4]o', best: ['fold'], why: 'A small ace is dominated by every big ace in their range and behind all their pairs. Fold.',
            miss: { call: 'Calling 24 big blinds with a dominated ace loses a lot.' } },
          { hero: '99', best: ['fold'], why: 'Against tens and better plus big aces, nines win only about 42%. You need about 48%, so fold, though it hurts.',
            miss: { call: 'Close, but nines are slightly behind this range. At 10 big blinds it would be a call.' }, cost: 0.6 },
          { hero: 'JJ', best: ['call'], why: 'Jacks beat their smaller pairs and are a slight favorite against big aces: about 53% overall. That’s enough to call.',
            miss: { fold: 'Jacks are ahead of enough of this range to call even a tight shove.' } },
        ],
      },
    ],
  },

  // ── Flop ───────────────────────────────────────────────────────────────────
  {
    id: 'fl-cbet-dry', group: 'flop', title: 'C-bet a dry ace-high flop',
    story: '100 big blinds deep. You opened the button to 2.5, the big blind called. They check the flop to you.',
    heroPos: 'BTN', stackBB: 100, street: 'flop',
    script: [['preflop', 'hero', 'raise', 2.5], ['preflop', 'opp', 'call', 2.5], ['flop', 'opp', 'check']],
    oppRange: BB_DEFEND,
    variants: [
      { hero: 'K:w Q:w', board: ['A:x', '7:y', '2:z', '*:?', '*:?'], best: ['bet'], ok: ['check'], size: { pot: 0.33 }, expect: 0,
        why: 'This board favors you as the raiser: you have more aces. A small bet makes many of their hands fold right away, and you still have backdoor draws.' },
      { hero: 'A:w J:?', board: ['A:x', '7:y', '2:z', '*:?', '*:?'], best: ['bet'], size: { pot: 0.33 }, expect: 1,
        why: 'Top pair, good kicker. A small bet gets called by worse aces, sevens and small pairs, and keeps them in.' },
      { hero: '[89][89]', board: ['A:x', '7:y', '2:z', '*:?', '*:?'], best: ['check'], ok: ['bet'], expect: 1,
        why: 'A pair under the ace has showdown value but few worse hands call a bet. Checking keeps the pot small and you often win at showdown.' },
    ],
  },
  {
    id: 'fl-face-cbet-draw', group: 'flop', title: 'Facing a small c-bet',
    story: '100 big blinds deep. The button opened to 2.5 and you called in the big blind. You check, and they bet a third of the pot.',
    heroPos: 'BB', stackBB: 100, street: 'flop',
    script: [['preflop', 'opp', 'raise', 2.5], ['preflop', 'hero', 'call', 2.5], ['flop', 'hero', 'check'], ['flop', 'opp', 'bet', 1.7]],
    oppRange: BTN_OPEN,
    variants: [
      { hero: 'A:x 5:x', board: ['K:x', '8:x', '3:y', '*:?', '*:?'], best: ['call', 'raise'], size: { x: 3 }, expect: 0,
        why: 'The nut flush draw is a great hand to continue: calling is easy at this price, and a check-raise to about 3× their bet wins the pot right away often enough.' },
      { hero: '9:x 7:x', board: ['K:x', '8:x', '3:y', '*:?', '*:?'], best: ['call'], ok: ['raise'], size: { x: 3 }, expect: 0,
        why: 'A flush draw against a small bet is an easy call: you need about 20% and have around 35% with two cards to come.' },
      { hero: 'T:z 8:w', board: ['K:x', '8:x', '3:y', '*:?', '*:?'], best: ['call'], expect: 1,
        why: 'Middle pair is too good to fold to a small bet and not strong enough to raise. Call and see the turn.' },
      { hero: '6:z 2:w', board: ['K:x', '9:x', '4:y', '*:?', '*:?'], best: ['fold'], expect: 0,
        why: 'No pair and no draw. Even at a good price you rarely win this pot, and a raise bluff doesn’t fold their better hands.',
        miss: { call: 'Calling with nothing just delays the fold to a turn bet.' } },
    ],
    otherDepths: [
      {
        stackBB: 20, story: 'Heads-up, only 20 big blinds. The button min-raised to 2 and you called in the big blind. You check, and they bet a third of the pot.',
        script: [['preflop', 'opp', 'raise', 2], ['preflop', 'hero', 'call', 2], ['flop', 'hero', 'check'], ['flop', 'opp', 'bet', 1.3]],
        variants: [
          { hero: 'A:x 5:x', board: ['K:x', '8:x', '3:y', '*:?', '*:?'], best: ['raise'], ok: ['call'], size: { allIn: true }, expect: 0,
            why: 'With 18 big blinds behind and 5 in the pot, a nut flush draw is a check-raise all in: they fold often, and when called you still have around 40% or more.',
            miss: { call: 'Calling is fine, but at this depth shoving wins the pot right away much of the time.', fold: 'Folding the nut flush draw is a big mistake.' } },
          { hero: '9:x 7:x', board: ['K:x', '8:x', '3:y', '*:?', '*:?'], best: ['raise', 'call'], size: { allIn: true }, expect: 0,
            why: 'A flush draw with 18 big blinds behind can shove: fold equity plus about 35% when called. Calling and seeing the turn is fine too.',
            miss: { fold: 'A flush draw is too strong to fold to a small bet.' } },
          { hero: 'T:z 8:w', board: ['K:x', '8:x', '3:y', '*:?', '*:?'], best: ['call'], ok: ['raise'], expect: 1,
            why: 'Middle pair calls a small bet. Short-stacked you can call down more often, because their bluffs have less room to push you off.',
            miss: { fold: 'Too good to fold to a small bet.' } },
          { hero: '6:z 2:w', board: ['K:x', '9:x', '4:y', '*:?', '*:?'], best: ['fold'], expect: 0,
            why: 'No pair and no draw. A shove here only gets called by better hands.',
            miss: { call: 'Calling with nothing just delays the fold.', raise: 'Shoving air into a king-high board rarely works.' } },
        ],
      },
    ],
  },
  {
    id: 'fl-face-xr', group: 'flop', title: 'Facing a check-raise',
    story: '100 big blinds deep. You opened the button, the big blind called. You bet a third of the pot on the flop and they check-raised to 6 big blinds.',
    heroPos: 'BTN', stackBB: 100, street: 'flop',
    script: [['preflop', 'hero', 'raise', 2.5], ['preflop', 'opp', 'call', 2.5], ['flop', 'opp', 'check'], ['flop', 'hero', 'bet', 1.7], ['flop', 'opp', 'raise', 6]],
    oppRange: ['88', '44', 'J8s', 'T9s', '97s', 'Q9s', 'KJo', 'J4s', '76s', 'A5s', 'K8s'],
    variants: [
      { hero: 'J:z T:w', board: ['J:x', '8:x', '4:y', '*:?', '*:?'], best: ['call'], ok: ['raise'], size: { x: 2.5 }, expect: 1,
        why: 'Top pair is too strong to fold but re-raising only gets called by hands that beat you. Call and keep their bluffs in.' },
      { hero: 'Q:x T:x', board: ['J:x', '8:x', '4:y', '*:?', '*:?'], best: ['call', 'raise'], size: { x: 2.5 }, expect: 0,
        why: 'A flush draw with a straight draw has lots of equity. Calling is fine, and re-raising as a semi-bluff works too.' },
      { hero: 'K:z 6:w', board: ['J:x', '8:x', '4:y', '*:?', '*:?'], best: ['fold'], expect: 0,
        why: 'Your c-bet didn’t work. With no pair and no draw you can’t continue against a check-raise.',
        miss: { call: 'Calling with king-high hoping to hit is too expensive here.', raise: 'Re-bluffing a check-raise with no equity is a big risk for little gain.' } },
    ],
    otherDepths: [
      {
        stackBB: 25, story: 'Heads-up, only 25 big blinds. You min-raised the button and the big blind called. You bet a third of the pot on the flop and they check-raised to 4.5 big blinds.',
        script: [['preflop', 'hero', 'raise', 2], ['preflop', 'opp', 'call', 2], ['flop', 'opp', 'check'], ['flop', 'hero', 'bet', 1.3], ['flop', 'opp', 'raise', 4.5]],
        variants: [
          { hero: 'J:z T:w', board: ['J:x', '8:x', '4:y', '*:?', '*:?'], best: ['raise'], ok: ['call'], size: { allIn: true }, expect: 1,
            why: 'At 25 big blinds top pair is a hand to get all in with: the pot is already almost half your stack, so shove and stop their draws seeing more cards.',
            miss: { call: 'Calling is close, but it leaves you facing a turn shove with a pot this big. Shove first.', fold: 'Folding top pair this short gives up far too much.' } },
          { hero: 'Q:x T:x', board: ['J:x', '8:x', '4:y', '*:?', '*:?'], best: ['raise'], ok: ['call'], size: { allIn: true }, expect: 0,
            why: 'A flush draw with a straight draw is often a favorite even against top pair. At this depth just get it in.',
            miss: { fold: 'Folding a huge draw this short is a big mistake.' } },
          { hero: 'K:z 6:w', board: ['J:x', '8:x', '4:y', '*:?', '*:?'], best: ['fold'], expect: 0,
            why: 'Your c-bet didn’t work and you have nothing. Fold.',
            miss: { call: 'Calling with king-high is too expensive.', raise: 'A shove with no equity gets called by every hand that check-raised.' } },
        ],
      },
    ],
  },
  {
    id: 'fl-overpair-wet', group: 'flop', title: 'Wet flop as the raiser',
    story: '100 big blinds deep. You opened the button, the big blind called. They check the flop to you.',
    heroPos: 'BTN', stackBB: 100, street: 'flop',
    script: [['preflop', 'hero', 'raise', 2.5], ['preflop', 'opp', 'call', 2.5], ['flop', 'opp', 'check']],
    oppRange: BB_DEFEND,
    variants: [
      { hero: '[QJ][QJ]', board: ['T:x', '9:x', '6:y', '*:?', '*:?'], best: ['bet'], size: { pot: 0.66 }, expect: 1,
        why: 'An overpair on a board full of draws wants protection. Bet about two thirds of the pot so draws pay the wrong price.',
        miss: { check: 'Checking gives straight and flush draws a free card.' } },
      { hero: '8:z 7:w', board: ['T:x', '9:x', '6:y', '*:?', '*:?'], best: ['bet'], size: { pot: 0.66 }, expect: 4,
        why: 'You flopped a straight. Bet big: their pairs and draws will call, and you don’t want a fourth card to the flush coming free.',
        miss: { check: 'Slow-playing on a draw-heavy board lets them catch up for free.' } },
      { hero: 'A:z K:w', board: ['T:x', '9:x', '6:y', '*:?', '*:?'], best: ['check'], ok: ['bet'], expect: 0,
        why: 'This board hits the big blind’s calling range hard. Ace-king with no draw is a good hand to check behind and take a free card.' },
    ],
  },

  // ── Turn ───────────────────────────────────────────────────────────────────
  {
    id: 'tn-barrel', group: 'turn', title: 'Second barrel on the turn',
    story: '100 big blinds deep. You opened the button and bet a third of the pot on the flop. The big blind called. The turn is an ace and they check.',
    heroPos: 'BTN', stackBB: 100, street: 'turn',
    script: [['preflop', 'hero', 'raise', 2.5], ['preflop', 'opp', 'call', 2.5], ['flop', 'opp', 'check'], ['flop', 'hero', 'bet', 1.7], ['flop', 'opp', 'call', 1.7], ['turn', 'opp', 'check']],
    oppRange: ['K8s', 'QJo', 'T7s', 'JTs', '98s', '76o', '88', '66', '33', 'Q7s', 'A2o', 'A7s'],
    variants: [
      { hero: 'Q:x J:x', board: ['K:x', '7:y', '2:z', 'A:x', '*:?'], best: ['bet'], size: { pot: 0.66 }, expect: 0,
        why: 'The ace is a great card for you: it’s in your range much more than theirs. With a flush draw and a straight draw, a ⅔-pot barrel can win now or improve.',
        miss: { check: 'Checking gives up on the best card in the deck for you, with a strong draw.' } },
      { hero: 'A:w 9:?', board: ['K:x', '7:y', '2:z', 'A:x', '*:?'], best: ['bet'], size: { pot: 0.66 }, expect: 1,
        why: 'You turned top pair. Bet for value: weaker aces, kings and sevens still call.',
        miss: { check: 'Checking gives a free card and misses value from their kings and sevens.' } },
      { hero: '[54][54]', board: ['K:x', '7:y', '2:z', 'A:x', '*:?'], best: ['check'], expect: 1,
        why: 'A small pair has some showdown value but nothing worse calls a bet. Check behind and see the river for free.',
        miss: { bet: 'A bet here only gets called by better hands.' }, cost: 0.8 },
    ],
  },
  {
    id: 'tn-face-bet', group: 'turn', title: 'Facing a turn bet',
    story: '100 big blinds deep. You defended your big blind and called a small flop bet. The turn is a blank. You check and the button bets two thirds of the pot.',
    heroPos: 'BB', stackBB: 100, street: 'turn',
    script: [['preflop', 'opp', 'raise', 2.5], ['preflop', 'hero', 'call', 2.5], ['flop', 'hero', 'check'], ['flop', 'opp', 'bet', 1.7], ['flop', 'hero', 'call', 1.7], ['turn', 'hero', 'check'], ['turn', 'opp', 'bet', 5.6]],
    oppRange: ['AQo', 'KQs', 'QJs', 'AA', '99', 'JTs', 'T9s', 'A5s', 'K4s', '76s', 'Q9o', '88'],
    variants: [
      { hero: 'Q:z 4:w', board: ['Q:x', '8:y', '3:z', '5:w', '*:?'], best: ['call'], expect: 1,
        why: 'Top pair with a weak kicker is a bluff-catcher: too good to fold against a wide betting range, but raising only gets called by better queens.',
        miss: { fold: 'Folding top pair here lets every bluff win.', raise: 'Raising folds out the bluffs you beat and gets called by the queens that beat you.' } },
      { hero: 'J:z 9:w', board: ['Q:x', '8:y', '3:z', '5:w', '*:?'], best: ['fold'], ok: ['call'], expect: 0,
        why: 'Jack-high with only a gutshot to a ten doesn’t have the odds to call two thirds of the pot. Let it go.',
        miss: { raise: 'A check-raise bluff here has little fold equity: they often have a queen.' }, cost: 0.8 },
      { hero: 'Q:w Q:y', board: ['Q:x', '8:y', '3:z', '5:w', '*:?'], best: ['raise', 'call'], size: { x: 2.5 }, expect: 3,
        why: 'Top set. Check-raise to build the pot while draws and one-pair hands will pay, or call to let them keep bluffing on the river.',
        miss: { fold: 'Folding a set is never right here.' } },
    ],
  },

  // ── River ──────────────────────────────────────────────────────────────────
  {
    id: 'rv-thin-value', group: 'river', title: 'Value bet or check back?',
    story: '100 big blinds deep. You opened the button and c-bet the flop; the big blind called. The turn checked through, and they check the river to you.',
    heroPos: 'BTN', stackBB: 100, street: 'river',
    script: [['preflop', 'hero', 'raise', 2.5], ['preflop', 'opp', 'call', 2.5], ['flop', 'opp', 'check'], ['flop', 'hero', 'bet', 1.7], ['flop', 'opp', 'call', 1.7],
      ['turn', 'opp', 'check'], ['turn', 'hero', 'check'], ['river', 'opp', 'check']],
    oppRange: ['K7s', 'K5o', 'QTo', '88', '66', 'T8s', '98o', 'J8s', 'A8o', '44', 'Q9s'],
    variants: [
      { hero: 'K:z T:w', board: ['K:x', '8:y', '4:z', '2:x', '6:y'], best: ['bet'], size: { pot: 0.5 }, expect: 1,
        why: 'Top pair, decent kicker. When they check twice they rarely have a better king. Half pot gets called by weaker kings and eights.',
        miss: { check: 'Checking misses value from all the weaker pairs that would call.' } },
      { hero: '9:z 9:w', board: ['K:x', '8:y', '4:z', '2:x', '6:y'], best: ['check'], expect: 1,
        why: 'Nines beat their bluffs and weak eights, but if you bet, mostly kings call. Check and win at showdown.',
        miss: { bet: 'Betting turns a hand that wins at showdown into a bluff that only gets called by kings.' }, cost: 0.8 },
    ],
  },
  {
    id: 'rv-bluff-catch', group: 'river', title: 'Bluff-catch when the draws miss',
    story: '100 big blinds deep. You defended your big blind and called a bet on the flop and the turn. The flush and straight draws missed, you check, and the button bets ¾ of the pot.',
    heroPos: 'BB', stackBB: 100, street: 'river',
    script: [['preflop', 'opp', 'raise', 2.5], ['preflop', 'hero', 'call', 2.5], ['flop', 'hero', 'check'], ['flop', 'opp', 'bet', 1.7], ['flop', 'hero', 'call', 1.7],
      ['turn', 'hero', 'check'], ['turn', 'opp', 'bet', 5.6], ['turn', 'hero', 'call', 5.6], ['river', 'hero', 'check'], ['river', 'opp', 'bet', 14.7]],
    oppRange: ['A:x Q:x', 'K:x J:x', '6:x 5:x', 'T:y 8:y', 'A:z 9:?', '9:y 8:z', 'J:z T:w', 'Q:z J:w'],
    variants: [
      { hero: '9:z 8:w', board: ['9:x', '7:x', '3:y', '2:w', 'K:y'], best: ['call'], expect: 1,
        why: 'All the missed flush and straight draws are bluffing here. Your pair of nines beats every one of those busted draws (it loses only to a king or a better nine); you need to win only about 30% to call.',
        miss: { fold: 'Folding lets every busted draw win. This is the hand you called to catch bluffs with.' } },
      { hero: '5:z 4:w', board: ['9:x', '7:x', '3:y', '2:w', 'K:y'], best: ['fold'], expect: 0,
        why: 'Your straight draw missed and five-high loses even to their bluffs. Nothing to catch here.',
        miss: { call: 'Five-high can’t beat a bluff with overcards.', raise: 'A raise bluff into a big river bet rarely folds out anything.' } },
    ],
  },
  {
    id: 'rv-missed-draw', group: 'river', title: 'Bluff or give up?',
    story: '100 big blinds deep. You opened the button, c-bet the flop and got called. You checked back the turn, and they check the river to you. The flush draw missed.',
    heroPos: 'BTN', stackBB: 100, street: 'river',
    script: [['preflop', 'hero', 'raise', 2.5], ['preflop', 'opp', 'call', 2.5], ['flop', 'opp', 'check'], ['flop', 'hero', 'bet', 1.7], ['flop', 'opp', 'call', 1.7],
      ['turn', 'opp', 'check'], ['turn', 'hero', 'check'], ['river', 'opp', 'check']],
    oppRange: ['Q9s', 'J8o', 'T8s', '98o', '87s', 'A3o', '55', 'K8o', 'QTo', '76s'],
    variants: [
      { hero: 'J:x T:x', board: ['Q:x', '8:x', '3:y', '4:z', '2:w'], best: ['bet'], size: { pot: 0.66 }, expect: 0,
        why: 'Jack-high never wins at showdown, so a bet is the only way to win. They checked twice and often hold a weak pair that folds to a ⅔-pot bet.',
        miss: { check: 'Checking guarantees a loss with jack-high.' } },
      { hero: 'A:z 8:w', board: ['Q:x', '8:x', '3:y', '4:z', '2:w'], best: ['check'], expect: 1,
        why: 'A pair of eights with an ace kicker often wins at showdown against their missed draws. Bluffing with it folds out the hands you beat.',
        miss: { bet: 'Betting a hand with showdown value mostly gets called by queens.' }, cost: 0.8 },
    ],
  },
];

// ── Stack depths ───────────────────────────────────────────────────────────────
//
// Each template is normalized so `depths` lists every stack depth it plays at
// (the template's own first) and `variants` is one flat list in that order, each
// variant carrying `depth` (its index in `depths`). The flat order keeps the
// template's own variants first, so 'spot-id#n' test overrides stay put.

const DEPTH_FIELDS = ['stackBB', 'oppStackBB', 'story', 'script', 'oppRange', 'players', 'ranges', 'oppModels', 'facing', 'lineBB'];

function normalizeTemplate(t) {
  const { otherDepths = [], ...base } = t;
  const all = [{ ...pickFields(base), variants: base.variants }, ...otherDepths];
  const depths = all.map(d => {
    const at = { ...pickFields(base), ...pickFields(d) };
    // A multiway spot lists every player's stack: the depth is the player's own
    // stack against the biggest stack still in the hand (the effective stack).
    if (at.players) Object.assign(at, multiwayStacks(at));
    const effBB = Math.min(at.stackBB, at.oppStackBB ?? at.stackBB);
    return { ...at, effBB, kind: kindOf(at, base, effBB) };
  });
  // Generated variants write their explanation when it's first read, so they
  // are tagged in place rather than copied (a copy would write them all now).
  const variants = all.flatMap((d, di) => d.variants.map(v => (v.generated ? Object.assign(v, { depth: di }) : { ...v, depth: di })));
  return { ...base, depths, variants };
}

// What the player faces at the decision, from the action on its street:
//   'first'  nobody has bet (before the flop: nobody has raised)
//   'bet'    one bet or raise to answer (before the flop: an open, or an open and calls)
//   'raise'  a raise over the player's own bet or raise (a 3-bet, a check-raise)
//   'allin'  an all-in to call
function kindOf(at, base, effBB) {
  const street = base.street;
  const hero = base.heroPos;
  const isHero = who => who === 'hero' || who === hero;
  const acts = (at.script ?? []).filter(a => a[0] === street);
  const aggr = acts.filter(a => ['bet', 'raise', 'allin'].includes(a[2]));
  if (!aggr.length) return 'first';
  const last = aggr[aggr.length - 1];
  if (isHero(last[1])) return 'first';
  const stackOf = who => {
    if (who === 'opp') return at.oppStackBB ?? at.stackBB;
    const p = (at.players ?? []).find(x => x.pos === who);
    return p ? (Array.isArray(p.stackBB) ? p.stackBB[0] : p.stackBB) : Infinity;
  };
  if (last[2] === 'allin' || putIn(at, hero, last[1]) >= stackOf(last[1]) - 1e-9) return 'allin';
  return aggr.some(a => isHero(a[1])) ? 'raise' : 'bet';
}
// Big blinds a player has in the pot after the script, every street counted
// (a bet's size is that street's total only, so a river bet that is the rest of
// a stack is all in though it's smaller than the stack). Heads-up the button
// posts the small blind; at a bigger table the SB and BB seats post.
function putIn(at, heroPos, who) {
  const id = w => (w === 'hero' ? heroPos : w);
  const heads = !at.players;
  const blinds = heads
    ? { [heroPos]: heroPos === 'BTN' ? 0.5 : 1, opp: heroPos === 'BTN' ? 1 : 0.5 }
    : { SB: 0.5, BB: 1 };
  const streets = {};
  for (const [st, w, act, to] of at.script ?? []) {
    const on = (streets[st] ??= st === 'preflop' ? { ...blinds } : {});
    const k = id(w);
    if (act === 'bet' || act === 'raise' || act === 'allin') on[k] = Math.max(on[k] ?? 0, to ?? 0);
    else if (act === 'call') on[k] = Math.max(0, ...Object.values(on));
  }
  return Object.values(streets).reduce((n, on) => n + (on[id(who)] ?? 0), 0);
}
// For a multiway depth: the player's stack (stackBB) and the biggest stack among
// the others still in the hand when the player acts (oppStackBB). A stack given
// as a range [lo, hi] counts at its low end, so the depth shown is never deeper
// than the deal.
const lowBB = st => (Array.isArray(st) ? st[0] : st);
function multiwayStacks(at) {
  const hero = at.players.find(p => p.hero);
  const folded = new Set((at.script ?? []).filter(a => a[2] === 'fold').map(a => a[1]));
  const live = at.players.filter(p => !p.hero && !folded.has(p.pos));
  return { stackBB: lowBB(hero.stackBB), oppStackBB: Math.max(...live.map(p => lowBB(p.stackBB))) };
}
function pickFields(o) {
  return Object.fromEntries(DEPTH_FIELDS.filter(k => o[k] !== undefined).map(k => [k, o[k]]));
}

// Stack filters on the Trainer's start screen. A spot's depth is its effective
// stack (the smaller of the two).
export const STACK_FILTERS = [
  { id: 'any',   label: 'Any stacks' },
  { id: 'short', label: 'Short ≤ 25 BB', test: bb => bb <= 25 },
  { id: 'deep',  label: 'Deep 100+ BB',  test: bb => bb >= 100 },
];
// Table size filter: heads-up spots, multiway spots (three or more players at
// the table with different stacks) or both.
export const PLAYER_FILTERS = [
  { id: 'any',   label: 'Any table' },
  { id: 'hu',    label: 'Heads-up',  test: s => !s.multiway },
  { id: 'multi', label: 'Multiway',  test: s => !!s.multiway },
];
export const knownPlayers = p => (PLAYER_FILTERS.some(x => x.id === p) ? p : 'any');

// What the player faces (a depth's kind, see kindOf).
export const KIND_FILTERS = [
  { id: 'any',   label: 'Any spot' },
  { id: 'first', label: 'First in',   hint: 'Nobody has bet yet: open, bet or check' },
  { id: 'bet',   label: 'Vs a bet',   hint: 'One bet or open to answer' },
  { id: 'raise', label: 'Vs a raise', hint: 'Your bet or raise got raised' },
  { id: 'allin', label: 'Vs all-in',  hint: 'An all-in to call or fold' },
];
// The player's seat.
export const POSITION_FILTERS = [
  { id: 'any',    label: 'Any seat' },
  { id: 'early',  label: 'Early',  seats: ['UTG', 'MP'] },
  { id: 'late',   label: 'Late',   seats: ['CO', 'BTN'] },
  { id: 'blinds', label: 'Blinds', seats: ['SB', 'BB'] },
];
// The flop's texture (second gap review #5): Dry (no pair, rainbow, not
// connected), Wet (two of a suit, or the three cards within five ranks),
// Paired, Monotone (all one suit). A spot with no flop yet (preflop) has none.
export const TEXTURE_FILTERS = [
  { id: 'any',      label: 'Any flop' },
  { id: 'dry',      label: 'Dry',      hint: 'Rainbow, no pair, spread out' },
  { id: 'wet',      label: 'Wet',      hint: 'Two of a suit or close together' },
  { id: 'paired',   label: 'Paired',   hint: 'Two cards of a rank' },
  { id: 'monotone', label: 'Monotone', hint: 'All three of one suit' },
];
export const knownTexture = t => (TEXTURE_FILTERS.some(x => x.id === t) ? t : 'any');
const TEX_RANKS = '23456789TJQKA';
// board: a variant's board spec (['K:x', '8:x', '3:y', …], suits by variable) or
// dealt cards ([{ rank, suit }, …]). The texture of its first three cards, or
// null when they aren't all known.
export function flopTexture(board) {
  if (!Array.isArray(board) || board.length < 3) return null;
  const cards = board.slice(0, 3).map(c => (typeof c === 'string' ? { rank: c.split(':')[0], suit: c.split(':')[1] } : c));
  if (cards.some(c => !c || !TEX_RANKS.includes(c.rank) || !c.suit || c.suit === '?' || c.suit === '*')) return null;
  const ranks = cards.map(c => TEX_RANKS.indexOf(c.rank));
  if (new Set(ranks).size < 3) return 'paired';
  const suits = new Set(cards.map(c => c.suit)).size;
  if (suits === 1) return 'monotone';
  // Connected: within five ranks (an ace also counts low, A-2-4).
  const span = (xs) => Math.max(...xs) - Math.min(...xs);
  const connected = span(ranks) <= 4 || span(ranks.map(r => (r === 12 ? -1 : r))) <= 4;
  return suits === 2 || connected ? 'wet' : 'dry';
}
const textureOf = (v) => (v._tex === undefined ? (v._tex = flopTexture(v.board)) : v._tex);
export const textureFits = (v, tex) => !tex || tex === 'any' || textureOf(v) === tex;
const anyTextureAt = (sit, depthIndex, tex) => !tex || tex === 'any' || sit.variants.some(v => (v.depth ?? 0) === depthIndex && textureFits(v, tex));

export const knownKind = k => (KIND_FILTERS.some(x => x.id === k) ? k : 'any');
export const knownPosition = p => (POSITION_FILTERS.some(x => x.id === p) ? p : 'any');
const kindFits = (d, kind) => !kind || kind === 'any' || d.kind === kind;
const posFits = (s, pos) => !pos || pos === 'any' || (POSITION_FILTERS.find(f => f.id === pos)?.seats ?? []).includes(s.heroPos);
const playersFit = (s, players) => !PLAYER_FILTERS.find(f => f.id === players)?.test || PLAYER_FILTERS.find(f => f.id === players).test(s);

// Saved Trainer prefs can hold a group or stack filter id from an older version:
// an id that isn't known means the default ('mix', 'any').
export const knownGroup = g => (SITUATION_GROUPS.some(x => x.id === g) ? g : 'mix');

// The street a practice spot's banner names while it's played: the street on the
// table (`street`), and the spot's own street when the hand has moved past it
// (null while still on it), so a preflop spot on the turn reads "Turn" with
// "Spot: Preflop" beside it, not "Preflop". A street that isn't one (between
// hands) names the spot's street.
export function bannerStreets(sit, street) {
  const label = id => SITUATION_GROUPS.find(g => g.id === id && g.id !== 'mix')?.label ?? null;
  const spot = label(sit?.street) ?? label(sit?.group);
  const now = label(street) ?? spot;
  return { now, spot: now !== spot ? spot : null };
}
export const knownStack = st => (STACK_FILTERS.some(x => x.id === st) ? st : 'any');

const depthFits = (d, stack) => !STACK_FILTERS.find(f => f.id === stack)?.test || STACK_FILTERS.find(f => f.id === stack).test(d.effBB);

// 'Short stack' / 'Mid stack' / 'Deep' / 'Very deep' for a depth in big blinds.
export function depthBand(bb) {
  if (bb <= 25) return { id: 'short', label: 'Short stack' };
  if (bb < 100) return { id: 'mid', label: 'Mid stack' };
  if (bb < 150) return { id: 'deep', label: 'Deep' };
  return { id: 'very-deep', label: 'Very deep' };
}

// The spot a variant plays at: the template with its depth's stacks, story,
// action and range.
export function spotOf(sit, variant) {
  const d = sit.depths?.[variant?.depth ?? 0];
  return d ? { ...sit, ...d, depthIndex: variant?.depth ?? 0 } : sit;
}

// Every depth of a template as a playable spot (for tests and lists).
export function spotsOf(sit) {
  return sit.depths.map((d, i) => ({ ...sit, ...d, depthIndex: i }));
}

// The hand-written spots first (their ids and variant numbers never move), then
// the generated ones (situationsGenerated.js).
SITUATIONS.splice(0, SITUATIONS.length, ...[...SITUATIONS, ...MULTIWAY_SITUATIONS, ...expandGenerated()].map(normalizeTemplate));

export const SITUATION_BY_ID = Object.fromEntries(SITUATIONS.map(s => [s.id, s]));

// The templates in a group, keeping only those with a depth that fits `stack`
// (and `kind`, what the player faces there).
// players: a PLAYER_FILTERS id ('any' | 'hu' | 'multi'); pos: a POSITION_FILTERS id.
export function situationsInGroup(group, stack = 'any', players = 'any', kind = 'any', pos = 'any', texture = 'any') {
  const g = knownGroup(group);
  const inGroup = (g !== 'mix' ? SITUATIONS.filter(s => s.group === g) : SITUATIONS).filter(s => playersFit(s, players) && posFits(s, pos));
  return inGroup.filter(s => s.depths.some((d, i) => depthFits(d, stack) && kindFits(d, kind) && anyTextureAt(s, i, texture)));
}

// The stack depths (effective, in big blinds, smallest first) a template deals
// at under the filters: the ones that fit both the stack and what you face, as
// the deal and handsIn count them.
export function depthsShown(sit, stack = 'any', kind = 'any') {
  return [...new Set((sit.depths ?? []).filter(d => depthFits(d, stack) && kindFits(d, kind)).map(d => d.effBB))].sort((x, y) => x - y);
}

// How many hands the templates hold at the depths that fit the filters.
export function handsIn(spots, stack = 'any', kind = 'any', texture = 'any') {
  let n = 0;
  for (const s of spots) {
    const fit = new Set(s.depths.map((d, i) => (depthFits(d, stack) && kindFits(d, kind) ? i : -1)).filter(i => i >= 0));
    if (!fit.size) continue;
    for (const v of s.variants) if (fit.has(v.depth ?? 0) && textureFits(v, texture)) n++;
  }
  return n;
}

// The filters the start screen shows, with the fallbacks pickSituation uses:
// a table size with no spot here deals every size; a seat with none deals every
// seat; a kind with none deals every kind; a depth with none deals every depth.
// The flop texture comes last: a texture with no spot under the other choices
// (or on Preflop) deals every flop.
export function resolveFilters(group, { stack = 'any', players = 'any', kind = 'any', pos = 'any', texture = 'any' } = {}) {
  const pl = situationsInGroup(group, 'any', players).length ? players : 'any';
  const ps = situationsInGroup(group, 'any', pl, 'any', pos).length ? pos : 'any';
  const kd = situationsInGroup(group, 'any', pl, kind, ps).length ? kind : 'any';
  const st = situationsInGroup(group, stack, pl, kd, ps).length ? stack : 'any';
  const tx = texture !== 'any' && situationsInGroup(group, st, pl, kd, ps, texture).length ? knownTexture(texture) : 'any';
  return { players: pl, pos: ps, kind: kd, stack: st, texture: tx, spots: situationsInGroup(group, st, pl, kd, ps, tx) };
}

// The next situation for a group, avoiding the ones in `recent` (newest last)
// when the group has room. rng() returns [0, 1).
// A table-size filter with no spot in the group falls back to every table size;
// a stack filter with none falls back to every depth.
export function pickSituation(group, recent = [], rng = Math.random, stack = 'any', players = 'any', kind = 'any', pos = 'any', texture = 'any') {
  const pool = resolveFilters(group, { stack, players, kind, pos, texture }).spots;
  const avoid = new Set(recent.slice(-Math.min(pool.length - 1, 4)));
  const fresh = pool.filter(s => !avoid.has(s.id));
  const from = fresh.length ? fresh : pool;
  return from[Math.floor(rng() * from.length)];
}

// ── Dealing ────────────────────────────────────────────────────────────────────

const RV = Object.fromEntries(RANKS.map((r, i) => [r, i]));
const pickOne = (arr, rng) => arr[Math.floor(rng() * arr.length)];
const key = c => c.rank + c.suit;

// '[KQ]' -> ['K','Q'], '[2-4]' -> ['2','3','4'], 'A' -> ['A'], '*' -> null (any)
function rankChoices(part) {
  if (part === '*') return null;
  if (part.startsWith('[')) {
    const inner = part.slice(1, -1);
    const m = inner.match(/^(\w)-(\w)$/);
    if (m) {
      const [a, b] = [RV[m[1]], RV[m[2]]].sort((x, y) => x - y);
      return RANKS.slice(a, b + 1);
    }
    return inner.split('');
  }
  return [part];
}

// A hand class ('AKs', 'Q7o', '99', '[KQ]7o', '[QK][QK]', 'A[2-4]o') -> two rank
// choices and 's' | 'o' | ''. Returns null when it's not a hand class.
function parseClass(str) {
  if (typeof str !== 'string' || str.includes(':')) return null;
  const tokens = str.match(/\[[^\]]+\]|[2-9TJQKA]/g);
  if (!tokens || tokens.length !== 2) return null;
  const rest = str.replace(/\[[^\]]+\]|[2-9TJQKA]/g, '');
  if (!['', 's', 'o'].includes(rest)) return null;
  return { a: rankChoices(tokens[0]), b: rankChoices(tokens[1]), kind: rest };
}

// Deals one spot from a situation (a variant picked at random unless given).
// Returns null if no valid deal was found (shouldn't happen for the built-in list).
//   variantIndex  index into the flat variant list (any depth)
//   depthBB       play at this stack depth (its variants only), when the spot has it
//   stack         a STACK_FILTERS id: pick among the depths that fit
// Without a variant, the depth is picked first (each equally likely), then a
// variant at that depth, so a spot with more variants at one depth still deals
// its other depths as often.
export function dealSituation(sit, { rng = Math.random, variantIndex, depthBB, stack = 'any', kind = 'any', texture = 'any' } = {}) {
  const vi = pickVariantIndex(sit, { rng, variantIndex, depthBB, stack, kind, texture });
  const v = sit.variants[vi];
  const spot = spotOf(sit, v);
  for (let attempt = 0; attempt < 200; attempt++) {
    const d = tryDeal(spot, v, rng);
    if (d) return { ...d, ...buildState(spot), situation: spot, variant: v, variantIndex: vi };
  }
  return null;
}

// Which variant to deal (see dealSituation's options). Shared with multiway spots.
export function pickVariantIndex(sit, { rng = Math.random, variantIndex, depthBB, stack = 'any', kind = 'any', texture = 'any' } = {}) {
  let vi = variantIndex;
  if (vi === undefined) {
    const depths = sit.depths ?? [{}];
    // Depths with no hands (none kept by the generator) are never picked.
    let choices = depths.map((d, i) => i).filter(i => sit.variants.some(v => (v.depth ?? 0) === i));
    // A flop texture keeps the depths that have a flop of it (when any does).
    const textured = choices.filter(i => anyTextureAt(sit, i, texture));
    if (textured.length) choices = textured;
    const exact = choices.filter(i => depths[i].stackBB === depthBB);
    const both = choices.filter(i => depthFits(depths[i], stack) && kindFits(depths[i], kind));
    const fitting = both.length ? both : choices.filter(i => depthFits(depths[i], stack));
    choices = depthBB !== undefined && exact.length ? exact : fitting.length ? fitting : choices;
    const di = choices[Math.floor(rng() * choices.length)];
    const inDepth = sit.variants.map((v, i) => i).filter(i => (sit.variants[i].depth ?? 0) === di);
    const inTexture = inDepth.filter(i => textureFits(sit.variants[i], texture));
    const from = inTexture.length ? inTexture : inDepth;
    vi = from[Math.floor(rng() * from.length)];
  }
  return vi;
}

// The cards for one deal: the player's hand and the board from the variant, and
// an opponent hand from each range around them. sit.oppRanges (multiway: one
// range per opponent still in the hand) or sit.oppRange (heads-up).
// Returns { holeCards, oppHoleCards (the first opponent's), oppHoles, board } or
// null when this try didn't fit.
export function tryDeal(sit, v, rng) {
  const used = new Set();
  const suitVars = {};
  const freeSuits = [...SUITS];
  const varSuit = name => {
    if (!suitVars[name]) {
      const s = pickOne(freeSuits.filter(x => !Object.values(suitVars).includes(x)), rng);
      if (!s) return null;
      suitVars[name] = s;
    }
    return suitVars[name];
  };
  const take = c => { if (!c || used.has(key(c))) return null; used.add(key(c)); return c; };

  // Specs with a suit variable first, then the wildcards, so '?' can avoid them.
  const heroSpec = Array.isArray(v.hero) ? v.hero : v.hero.includes(':') ? v.hero.split(' ') : null;
  const boardSpec = v.board ?? [];
  const ranksTaken = new Set();
  boardSpec.concat(heroSpec ?? []).forEach(s => { const r = s.split(':')[0]; if (/^[2-9TJQKA]$/.test(r)) ranksTaken.add(r); });

  const board = new Array(5).fill(null);
  const boardSuitCount = () => { const n = {}; board.forEach(c => c && (n[c.suit] = (n[c.suit] || 0) + 1)); return n; };

  const place = (spec, onBoard) => {
    const [rp, sp] = spec.split(':');
    let ranks = rankChoices(rp);
    if (!ranks) ranks = RANKS.filter(r => !ranksTaken.has(r));
    const rank = pickOne(ranks, rng);
    ranksTaken.add(rank);
    let suit;
    if (sp === '?') {
      let options = SUITS.filter(s => !used.has(rank + s));
      if (onBoard) {
        const n = boardSuitCount();
        const least = Math.min(...options.map(s => n[s] || 0));
        options = options.filter(s => (n[s] || 0) === least);
      }
      suit = pickOne(options, rng);
    } else suit = varSuit(sp);
    return take(suit ? { rank, suit } : null);
  };

  // Board: suit-variable cards, then wildcard suits.
  const order = boardSpec.map((s, i) => [s, i]).sort((a, b) => (a[0].endsWith(':?') ? 1 : 0) - (b[0].endsWith(':?') ? 1 : 0));
  // Hero cards with suit variables go before the board wildcards too.
  let hero = null;
  if (heroSpec) {
    for (const [s, i] of order.filter(([s]) => !s.endsWith(':?'))) { board[i] = place(s, true); if (!board[i]) return null; }
    hero = heroSpec.filter(s => !s.endsWith(':?')).map(s => place(s, false));
    for (const [s, i] of order.filter(([s]) => s.endsWith(':?'))) { board[i] = place(s, true); if (!board[i]) return null; }
    hero = [...hero, ...heroSpec.filter(s => s.endsWith(':?')).map(s => place(s, false))];
    // keep the hero's written order
    if (heroSpec[0].endsWith(':?') && !heroSpec[1].endsWith(':?')) hero.reverse();
  } else {
    for (const [s, i] of order) { board[i] = place(s, true); if (!board[i]) return null; }
    hero = dealClass(parseClass(v.hero), used, rng);
  }
  if (!hero || hero.some(c => !c)) return null;

  // Opponents: a hand from each range that fits around the dealt cards. A
  // generated spot has the advisor's model of each opponent (how wide their
  // range is and their line since the flop) and deals from it the same way.
  const oppHoles = [];
  if (sit.oppModels) {
    const usedIds = new Uint8Array(52);
    const idOf = c => RV[c.rank] * 4 + SUITS.indexOf(c.suit);
    used.forEach(k => { usedIds[idOf({ rank: k[0], suit: k[1] })] = 1; });
    const seen = board.slice(0, VISIBLE[sit.street]).filter(Boolean).map(idOf);
    for (const m of sit.oppModels) {
      const pair = sampleRangeHand(m, usedIds, seen, rng);
      if (!pair) return null;
      const opp = pair.map(id => take({ rank: RANKS[id >> 2], suit: SUITS[id & 3] }));
      if (opp.some(c => !c)) return null;
      pair.forEach(id => { usedIds[id] = 1; });
      oppHoles.push(opp);
    }
  }
  for (const range of sit.oppModels ? [] : sit.oppRanges ?? [sit.oppRange]) {
    const oppSpec = pickOne(range, rng);
    let opp;
    if (oppSpec.includes(':')) {
      opp = oppSpec.split(' ').map(s => {
        const [rp, sp] = s.split(':');
        const rank = pickOne(rankChoices(rp) ?? RANKS, rng);
        const suit = sp === '?' ? pickOne(SUITS.filter(x => !used.has(rank + x)), rng) : varSuit(sp);
        return take(suit ? { rank, suit } : null);
      });
    } else opp = dealClass(parseClass(oppSpec), used, rng);
    if (!opp || opp.some(c => !c)) return null;
    oppHoles.push(opp);
  }

  // Preflop spots have no written board, and a generated spot writes only the
  // cards up to its street: run the rest out from the deck.
  if (!v.board || board.some(c => !c)) {
    const rest = RANKS.flatMap(r => SUITS.map(s => ({ rank: r, suit: s }))).filter(c => !used.has(key(c)));
    for (let i = 0; i < 5; i++) if (!board[i]) { board[i] = rest.splice(Math.floor(rng() * rest.length), 1)[0]; used.add(key(board[i])); }
  }

  if (v.expect !== undefined && heroScore(hero, board, sit.street) !== v.expect) return null;
  return { holeCards: hero, oppHoleCards: oppHoles[0], oppHoles, board };
}

function dealClass(cls, used, rng) {
  if (!cls) return null;
  const ra = pickOne(cls.a, rng);
  // A pair ('99', '[QJ][QJ]') uses one rank twice; other classes two different ranks.
  const rb = cls.kind === '' ? (cls.b.includes(ra) ? ra : null) : pickOne(cls.b.filter(r => r !== ra), rng);
  if (!rb) return null;
  const free = r => SUITS.filter(s => !used.has(r + s));
  let sa, sb;
  if (cls.kind === 's') {
    const both = free(ra).filter(s => free(rb).includes(s));
    sa = sb = pickOne(both, rng);
  } else {
    sa = pickOne(free(ra), rng);
    sb = pickOne(free(rb).filter(s => s !== sa), rng);
  }
  if (!sa || !sb) return null;
  const a = { rank: ra, suit: sa }, b = { rank: rb, suit: sb };
  if (key(a) === key(b)) return null;
  used.add(key(a)); used.add(key(b));
  return [a, b];
}

const VISIBLE = { preflop: 0, flop: 3, turn: 4, river: 5 };
export function heroScore(hero, board, street) {
  return evaluateBestHand([...hero, ...board.slice(0, VISIBLE[street])])?.score ?? 0;
}

// Pot, stacks and street bets from the template's action script, in chips,
// plus the opponent brain's history log.
export function buildState(sit) {
  const chips = bb => Math.round(bb * BIG_BLIND);
  const stack = chips(sit.stackBB);
  const oppStack = chips(sit.oppStackBB ?? sit.stackBB);
  const heroBTN = sit.heroPos === 'BTN';
  const total = { hero: 0, opp: 0 };     // committed this hand
  const onStreet = { hero: 0, opp: 0 };  // committed this street
  let street = 'preflop';
  const log = [];
  const post = (who, amt) => { total[who] += amt; onStreet[who] = amt; log.push({ street: 'preflop', id: who === 'hero' ? 'player' : 'opp', action: 'post', total: amt }); };
  post(heroBTN ? 'hero' : 'opp', SMALL_BLIND);
  post(heroBTN ? 'opp' : 'hero', BIG_BLIND);

  let lastOpp = null;
  for (const [st, who, act, toBB] of sit.script) {
    if (st !== street) { street = st; onStreet.hero = 0; onStreet.opp = 0; lastOpp = null; }
    let to = onStreet[who];
    if (act === 'bet' || act === 'raise') to = chips(toBB);
    else if (act === 'call') to = Math.max(onStreet.hero, onStreet.opp);
    total[who] += to - onStreet[who];
    onStreet[who] = to;
    log.push({ street: st, id: who === 'hero' ? 'player' : 'opp', action: act, total: to });
    if (who === 'opp') lastOpp = { act, to };
  }
  if (street !== sit.street) { onStreet.hero = 0; onStreet.opp = 0; lastOpp = null; }

  const oppAction = !lastOpp ? null
    // raise: the badge reads "Raise to" (a raise, or any preflop bet: an open
    // raises the big blind); the action stays 'bet' for everything that reads it.
    : lastOpp.act === 'bet' || lastOpp.act === 'raise' ? { action: 'bet', amount: lastOpp.to, raise: lastOpp.act === 'raise' || sit.street === 'preflop' }
    : { action: lastOpp.act, amount: lastOpp.to };
  // The big blind acts first after the flop: nothing has happened yet on this street.
  const heroActsFirst = !heroBTN && sit.street !== 'preflop' && !log.some(e => e.street === sit.street);
  return {
    street: sit.street,
    position: sit.heroPos,
    pot: total.hero + total.opp,
    playerChips: stack - total.hero,
    oppChips: oppStack - total.opp,
    playerStreetBet: onStreet.hero,
    oppStreetBet: onStreet.opp,
    oppAction,
    heroActsFirst,
    stackStart: stack,
    oppStackStart: oppStack,
    stackBB: sit.stackBB,
    oppStackBB: sit.oppStackBB ?? sit.stackBB,
    effBB: Math.min(sit.stackBB, sit.oppStackBB ?? sit.stackBB),
    history: log,
  };
}

// ── Grading the key decision ───────────────────────────────────────────────────

const norm = a => (a === 'bet' ? 'raise' : a);

// The suggested size for the key decision, as a raise-to total in chips.
function suggestedSize(deal) {
  const { variant: v } = deal;
  if (!v.size) return null;
  const tableBet = Math.max(deal.oppStreetBet, deal.playerStreetBet);
  const cap = deal.playerChips + deal.playerStreetBet; // all in
  const round = n => Math.max(BIG_BLIND, Math.round(n / 100) * 100);
  let to, label;
  if (v.size.allIn)      { to = cap; label = 'all in'; }
  else if (v.size.bb)    { to = round(v.size.bb * BIG_BLIND); label = `${v.size.bb} big blinds`; }
  else if (v.size.x)     { to = round(v.size.x * tableBet); label = `${v.size.x}× their bet`; }
  else if (v.size.pot)   {
    to = round(deal.pot * v.size.pot);
    label = { 0.33: '⅓ pot', 0.5: '½ pot', 0.66: '⅔ pot', 0.75: '¾ pot' }[v.size.pot] ?? `${Math.round(v.size.pot * 100)}% pot`;
  }
  if (to >= cap) return { to: cap, label: 'all in', allIn: true };
  return { to, label };
}

// Grades the player's first decision in a dealt situation.
//   action   'fold' | 'check' | 'call' | 'raise' (as the Trainer records it)
//   raiseTo  the raise-to total when action is 'raise'
// Returns the same shape evaluateDecision does, so the review shows it the same way.
// opts.mixed (Settings → Mixed strategies, second gap review #15): in a close
// spot (one with a second good play) either play counts as right, and the
// grade carries how often each is played (mix: [{ action, pct }], best first).
export const MIX_SECOND_PCT = 30;
const MIX_WORD = { fold: 'Fold', check: 'Check', call: 'Call', raise: 'Raise', bet: 'Bet', allin: 'All in' };
export function gradeSituationDecision(deal, action, raiseTo = 0, opts = {}) {
  const v = deal.variant;
  const toCall = Math.max(0, deal.oppStreetBet - deal.playerStreetBet);
  const fix = a => { const n = norm(a); return toCall === 0 && n === 'call' ? 'check' : n; };
  const did = fix(action);
  const bestOnly = v.best.map(fix).filter((a, i, l) => l.indexOf(a) === i);
  const ok = (v.ok ?? []).map(fix).filter(a => !bestOnly.includes(a));
  const mixedSpot = !!opts.mixed && ok.length > 0;
  const best = mixedSpot ? [...bestOnly, ...ok.filter((a, i, l) => l.indexOf(a) === i)] : bestOnly;
  const isCorrect = best.includes(did);
  const close = !isCorrect && ok.includes(did);
  // The mix: the written answer most of the time, the close play the rest
  // (MIX_SECOND_PCT split between the close plays, the best ones share the rest).
  const mix = mixedSpot ? (() => {
    const okU = ok.filter((a, i, l) => l.indexOf(a) === i);
    const each2 = Math.round(MIX_SECOND_PCT / okU.length);
    const each1 = Math.round((100 - each2 * okU.length) / bestOnly.length);
    return [...bestOnly.map(a => ({ action: a, pct: each1 })), ...okU.map(a => ({ action: a, pct: each2 }))];
  })() : null;
  // A generated spot knows what each mistake gives up (v.costs, big blinds).
  const evDelta = isCorrect ? 0 : close ? -0.3 : -(v.costs?.[did] ?? v.cost ?? 1.5);

  const missText = v.miss?.[action] ?? v.miss?.[did] ?? (did === 'raise' ? v.miss?.bet : null);
  const mixText = mix ? `A mixed spot: ${mix.map(x => `${MIX_WORD[x.action] ?? x.action} about ${x.pct}%`).join(', ')} of the time. Both count. ` : '';
  const why = isCorrect ? `${mixText}${v.why}`
    : close ? `Close. ${v.why}`
    : [missText, mixText.trim() || null, v.why].filter(Boolean).join(' ');

  let sizing = null;
  if (best.includes('raise')) {
    const s = suggestedSize(deal);
    if (s) {
      const facing = toCall > 0 || deal.street === 'preflop';
      sizing = {
        ...s,
        verb: facing ? 'Raise' : 'Bet',
        why: v.sizeWhy ?? (s.allIn ? `At ${depthText(deal)}, all in is the standard play.` : `About ${s.label} is the standard size in this spot.`),
        yours: did === 'raise' && raiseTo > 0 ? judgeBetSize(raiseTo, s) : null,
      };
    }
  }

  return {
    isCorrect, correctActions: best, evDelta, rating: getRating(evDelta), ...(mix ? { mix } : {}),
    shortFeedback: why, feedback: why, sizing, keySpot: true,
    depth: depthInfo(deal),
  };
}

// '25 big blinds' (or '25 big blinds effective' when the stacks differ).
function depthText(deal) {
  const eff = deal.effBB ?? deal.situation?.stackBB;
  const same = (deal.stackBB ?? eff) === (deal.oppStackBB ?? eff);
  return `${eff} big blinds${same ? '' : ' effective'}`;
}

// What the review and the banner show about the stacks.
export function depthInfo(deal) {
  const bb = deal.effBB ?? deal.situation?.stackBB ?? 100;
  const band = depthBand(bb);
  const you = deal.stackBB ?? bb, them = deal.oppStackBB ?? bb;
  return {
    bb, band: band.id, bandLabel: band.label,
    label: you === them ? `${bb} BB stacks` : `You ${you} BB · them ${them} BB`,
  };
}

// "+3.5 BB" style result for a spot.
export function bbText(chips) {
  const n = Math.round((chips / BIG_BLIND) * 10) / 10;
  return `${n > 0 ? '+' : ''}${n} BB`;
}

export { fmt };
