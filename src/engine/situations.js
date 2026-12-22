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
  },

  // ── Flop ───────────────────────────────────────────────────────────────────
  {
    id: 'fl-cbet-dry', group: 'flop', title: 'C-bet a dry ace-high flop',
    story: 'You opened the button to 2.5, the big blind called. They check the flop to you.',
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
    id: 'fl-face-cbet-draw', group: 'flop', title: 'Facing a c-bet with a draw',
    story: 'The button opened to 2.5 and you called in the big blind. You check, and they bet a third of the pot.',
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
  },
  {
    id: 'fl-face-xr', group: 'flop', title: 'Facing a check-raise',
    story: 'You opened the button, the big blind called. You bet a third of the pot on the flop and they check-raised to 6 big blinds.',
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
  },
  {
    id: 'fl-overpair-wet', group: 'flop', title: 'Overpair on a wet board',
    story: 'You opened the button, the big blind called. They check the flop to you.',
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
    story: 'You opened the button and bet a third of the pot on the flop. The big blind called. The turn is an ace and they check.',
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
    id: 'tn-face-bet', group: 'turn', title: 'Facing a turn bet with top pair',
    story: 'You defended your big blind and called a small flop bet. The turn is a blank. You check and the button bets two thirds of the pot.',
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
    id: 'rv-thin-value', group: 'river', title: 'Thin value on the river',
    story: 'You opened the button and c-bet the flop; the big blind called. The turn checked through, and they check the river to you.',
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
    story: 'You defended your big blind and called a bet on the flop and the turn. The flush and straight draws missed, you check, and the button bets ¾ of the pot.',
    heroPos: 'BB', stackBB: 100, street: 'river',
    script: [['preflop', 'opp', 'raise', 2.5], ['preflop', 'hero', 'call', 2.5], ['flop', 'hero', 'check'], ['flop', 'opp', 'bet', 1.7], ['flop', 'hero', 'call', 1.7],
      ['turn', 'hero', 'check'], ['turn', 'opp', 'bet', 5.6], ['turn', 'hero', 'call', 5.6], ['river', 'hero', 'check'], ['river', 'opp', 'bet', 14.7]],
    oppRange: ['A:x Q:x', 'K:x J:x', '6:x 5:x', 'T:y 8:y', 'A:z 9:?', '9:y 8:z', 'J:z T:w', 'Q:z J:w'],
    variants: [
      { hero: '9:z 8:w', board: ['9:x', '7:x', '3:y', '2:w', 'K:y'], best: ['call'], expect: 1,
        why: 'All the missed flush and straight draws are bluffing here. Top pair on the flop beats every one of them; you need to win only about 30% to call.',
        miss: { fold: 'Folding lets every busted draw win. This is the hand you called to catch bluffs with.' } },
      { hero: '5:z 4:w', board: ['9:x', '7:x', '3:y', '2:w', 'K:y'], best: ['fold'], expect: 0,
        why: 'Your straight draw missed and five-high loses even to their bluffs. Nothing to catch here.',
        miss: { call: 'Five-high can’t beat a bluff with overcards.', raise: 'A raise bluff into a big river bet rarely folds out anything.' } },
    ],
  },
  {
    id: 'rv-missed-draw', group: 'river', title: 'Missed draw: bluff or give up?',
    story: 'You opened the button, c-bet the flop and got called. You checked back the turn. The river misses your draw and they check.',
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
        miss: { bet: 'Betting a hand with showdown value only gets called by queens.' }, cost: 0.8 },
    ],
  },
];

export const SITUATION_BY_ID = Object.fromEntries(SITUATIONS.map(s => [s.id, s]));

export function situationsInGroup(group) {
  return group && group !== 'mix' ? SITUATIONS.filter(s => s.group === group) : SITUATIONS;
}

// The next situation for a group, avoiding the ones in `recent` (newest last)
// when the group has room. rng() returns [0, 1).
export function pickSituation(group, recent = [], rng = Math.random) {
  const pool = situationsInGroup(group);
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
export function dealSituation(sit, { rng = Math.random, variantIndex } = {}) {
  const vi = variantIndex ?? Math.floor(rng() * sit.variants.length);
  const v = sit.variants[vi];
  for (let attempt = 0; attempt < 200; attempt++) {
    const d = tryDeal(sit, v, rng);
    if (d) return { ...d, ...buildState(sit), situation: sit, variant: v, variantIndex: vi };
  }
  return null;
}

function tryDeal(sit, v, rng) {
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

  // Opponent: a hand from the range that fits around the dealt cards.
  const oppSpec = pickOne(sit.oppRange, rng);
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

  // Preflop spots have no written board: run it out from the rest of the deck.
  if (!v.board) {
    const rest = RANKS.flatMap(r => SUITS.map(s => ({ rank: r, suit: s }))).filter(c => !used.has(key(c)));
    for (let i = 0; i < 5; i++) board[i] = rest.splice(Math.floor(rng() * rest.length), 1)[0];
  }

  if (v.expect !== undefined && heroScore(hero, board, sit.street) !== v.expect) return null;
  return { holeCards: hero, oppHoleCards: opp, board };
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
    : lastOpp.act === 'bet' || lastOpp.act === 'raise' ? { action: 'bet', amount: lastOpp.to }
    : { action: lastOpp.act, amount: lastOpp.to };
  // The big blind acts first after the flop: nothing has happened yet on this street.
  const heroActsFirst = !heroBTN && sit.street !== 'preflop' && !log.some(e => e.street === sit.street);
  return {
    street: sit.street,
    position: sit.heroPos,
    pot: total.hero + total.opp,
    playerChips: stack - total.hero,
    oppChips: stack - total.opp,
    playerStreetBet: onStreet.hero,
    oppStreetBet: onStreet.opp,
    oppAction,
    heroActsFirst,
    stackStart: stack,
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
export function gradeSituationDecision(deal, action, raiseTo = 0) {
  const v = deal.variant;
  const toCall = Math.max(0, deal.oppStreetBet - deal.playerStreetBet);
  const fix = a => { const n = norm(a); return toCall === 0 && n === 'call' ? 'check' : n; };
  const did = fix(action);
  const best = v.best.map(fix).filter((a, i, l) => l.indexOf(a) === i);
  const ok = (v.ok ?? []).map(fix);
  const isCorrect = best.includes(did);
  const close = !isCorrect && ok.includes(did);
  const evDelta = isCorrect ? 0 : close ? -0.3 : -(v.cost ?? 1.5);

  const missText = v.miss?.[action] ?? v.miss?.[did] ?? (did === 'raise' ? v.miss?.bet : null);
  const why = isCorrect ? v.why
    : close ? `Close. ${v.why}`
    : [missText, v.why].filter(Boolean).join(' ');

  let sizing = null;
  if (best.includes('raise')) {
    const s = suggestedSize(deal);
    if (s) {
      const facing = toCall > 0 || deal.street === 'preflop';
      sizing = {
        ...s,
        verb: facing ? 'Raise' : 'Bet',
        why: v.sizeWhy ?? (s.allIn ? 'At this stack size, all in is the standard play.' : `About ${s.label} is the standard size in this spot.`),
        yours: did === 'raise' && raiseTo > 0 ? judgeBetSize(raiseTo, s) : null,
      };
    }
  }

  return {
    isCorrect, correctActions: best, evDelta, rating: getRating(evDelta),
    shortFeedback: why, feedback: why, sizing, keySpot: true,
  };
}

// "+3.5 BB" style result for a spot.
export function bbText(chips) {
  const n = Math.round((chips / BIG_BLIND) * 10) / 10;
  return `${n > 0 ? '+' : ''}${n} BB`;
}

export { fmt };
