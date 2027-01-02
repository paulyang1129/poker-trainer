// Help's words: how a hand works, the hand rankings with an example of each,
// positions, the words the app uses and how each tab works. Plain data (no
// React) so tests/unit/help.test.mjs can check the rankings against the hand
// evaluator. Sections open from a link with #help/<id>.

export const HELP_SECTIONS = [
  { id: 'hand', title: 'How a hand works' },
  { id: 'rankings', title: 'Hand rankings' },
  { id: 'positions', title: 'Positions' },
  { id: 'words', title: 'Words we use' },
  { id: 'tabs', title: 'How each tab works' },
  { id: 'chips', title: 'Play chips' },
  { id: 'keys', title: 'Keyboard shortcuts' },
  { id: 'contact', title: 'Contact and chat safety' },
  { id: 'feedback', title: 'Send feedback' },
];

export const HAND_STEPS = [
  'Everyone gets two cards of their own, face down. The two players left of the button post the blinds: the small blind and the big blind.',
  'Preflop: starting left of the big blind, each player folds, calls the big blind or raises.',
  'The flop: three shared cards go face up in the middle. Another round of betting starts left of the button.',
  'The turn: a fourth shared card, then betting.',
  'The river: the fifth and last shared card, then the last round of betting.',
  'Showdown: the players still in show their cards. The best five-card hand from their two cards and the five on the board wins the pot.',
  'If everyone else folds, the last player in wins the pot without showing.',
];

// Best first. cards: an example hand (rank + suit), name as the hand
// evaluator calls it.
const c = (s) => s.split(' ').map(x => ({ rank: x[0], suit: x[1] }));
export const HAND_RANKINGS = [
  { name: 'Royal Flush', what: 'A, K, Q, J and 10 of one suit.', cards: c('As Ks Qs Js Ts') },
  { name: 'Straight Flush', what: 'Five in a row, all one suit.', cards: c('9h 8h 7h 6h 5h') },
  { name: 'Four of a Kind', what: 'Four cards of the same rank.', cards: c('Qs Qh Qd Qc 7s') },
  { name: 'Full House', what: 'Three of one rank and two of another.', cards: c('Jh Jd Jc 4s 4h') },
  { name: 'Flush', what: 'Any five of one suit.', cards: c('Ad Td 8d 5d 2d') },
  { name: 'Straight', what: 'Five in a row, any suits. A-2-3-4-5 counts, with the ace low.', cards: c('9c 8d 7s 6h 5c') },
  { name: 'Three of a Kind', what: 'Three cards of the same rank.', cards: c('7h 7d 7s Kc 2d') },
  { name: 'Two Pair', what: 'Two of one rank and two of another.', cards: c('Ks Kd 6h 6c 9s') },
  { name: 'One Pair', what: 'Two cards of the same rank.', cards: c('Ah Ac 9d 6s 3h') },
  { name: 'High Card', what: 'None of the above: the highest card plays.', cards: c('Ks Jd 8h 5c 2s') },
];

// Six-handed seats in the order they act preflop, with what each means.
export const POSITIONS = [
  { id: 'UTG', name: 'Under the gun', what: 'First to act before the flop. Plays the fewest hands.' },
  { id: 'HJ', name: 'Hijack', what: 'Two seats right of the button.' },
  { id: 'CO', name: 'Cutoff', what: 'Right of the button. A good seat to open from.' },
  { id: 'BTN', name: 'Button', what: 'The dealer. Acts last after the flop, the best seat at the table.' },
  { id: 'SB', name: 'Small blind', what: 'Posts half a big blind. Acts first after the flop.' },
  { id: 'BB', name: 'Big blind', what: 'Posts one big blind. Acts last before the flop.' },
];

export const GLOSSARY = [
  { term: 'BB (big blind)', what: 'The bigger forced bet. Stacks and bets are often counted in big blinds: 100 BB means a stack of 100 big blinds.' },
  { term: 'Effective stack', what: 'The smaller of your stack and your opponent\'s. It is the most either of you can win or lose in the hand.' },
  { term: 'Pot odds', what: 'What a call costs against what you can win. Calling 25 into a pot of 75 (after your call, 100) needs you to win 25% of the time.' },
  { term: 'Equity', what: 'How often your hand would win the pot if all the cards were dealt out, against the hands your opponent might have.' },
  { term: 'VPIP', what: 'How often you put money in the pot before the flop by choice (calls and raises, not blinds).' },
  { term: 'PFR', what: 'How often you raise before the flop.' },
  { term: 'Aggression', what: 'How often you bet or raise when you put chips in, rather than call.' },
  { term: 'Open', what: 'The first raise before the flop.' },
  { term: '3-bet', what: 'A re-raise of an open raise. A raise of that is a 4-bet.' },
  { term: 'C-bet', what: 'Continuation bet: the preflop raiser bets again on the flop.' },
  { term: 'Check-raise', what: 'Checking, then raising when someone bets.' },
  { term: 'All-in', what: 'Betting every chip you have. You can only win from each player as much as you put in.' },
  { term: 'Side pot', what: 'When someone is all in for less, the extra bets go into a separate pot only the others can win.' },
  { term: 'Range', what: 'All the hands a player could have, given how they played.' },
  { term: 'Suited / offsuit', what: 'Two cards of the same suit (AKs) or of different suits (AKo).' },
  { term: 'EV', what: 'Expected value: what a play wins or loses on average. The review shows it in big blinds.' },
];

export const TAB_GUIDE = [
  { tab: 'Trainer', what: 'Practice one decision at a time. You get a real spot from a hand, make your move and play it out. Coach mode shows right away whether it was the best play and lets you try again. Your mistakes come back in the review queue.' },
  { tab: 'Review', what: 'Type in a hand you played anywhere and see the right move at each decision. Also an odds calculator, preflop charts with a quiz, and quick drills on equity and pot odds.' },
  { tab: 'Bots', what: 'Sit at a cash table with 1 to 5 bots, or play a Sit & Go tournament. Your hand history and a replayer show how you played.' },
  { tab: 'Friends', what: 'Host a private table and send the code or link to friends. Everyone plays with play chips. The host can add bots, change chips and blinds, and pause.' },
];

// Contact and chat safety (the app stores ask for published contact details and
// a way to report and block). The contact line is the legal draft's placeholder
// (legal/legalText.js CONTACT_LINE) until Paul fills it in.
export { CONTACT_LINE } from '../legal/legalText.js';
export const SAFETY_FACTS = [
  'Questions or a problem: use Send feedback below.',
  'Someone rude at a Friends table? Tap their seat: Hide this player\u2019s messages hides them on your screen, and Report this player sends us a report with the recent chat. The host can also mute or remove players.',
  'Typed chat passes through a word filter.',
];

export const CHIP_FACTS = [
  'Everything here uses play chips. There is no real money anywhere in the app, and chips can never be bought, sold or cashed out.',
  'You start with $1,000,000 in play chips. Free packages come back every hour, every 4 hours and every day in the chip shop (+ Chips).',
  'Chips you win at Bots tables can buy cosmetic items in the shop. Friends tables use their own chips, set by the host.',
];

export const KEY_SHORTCUTS = [
  { keys: 'F', what: 'Fold' },
  { keys: 'C', what: 'Check or call' },
  { keys: 'R', what: 'Raise or bet (opens the raise menu)' },
  { keys: '1 to 6', what: 'In the raise menu: pick a size, left to right' },
  { keys: 'Enter', what: 'In the raise menu: confirm' },
  { keys: 'Esc', what: 'Close the raise menu or a panel' },
  { keys: '?', what: 'Show these keys' },
];
