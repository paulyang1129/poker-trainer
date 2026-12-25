// Multiway practice situations for the Trainer: three to six players at the
// table, each with their own stack, so the right play depends on how many
// players are in, the pot they've built and the stacks behind.
//
// Same shape as the heads-up templates in situations.js, with these differences:
//   multiway  true
//   players   everyone dealt in, by position: [{ pos, stackBB, hero? }]
//             pos     'BTN' | 'SB' | 'BB' | 'UTG' | 'MP' | 'CO' (the names
//                     friendBots.tablePositions uses: 3 players BTN SB BB, then
//                     UTG, then CO, then MP)
//             stackBB a number, or [lo, hi] for a player whose exact stack doesn't
//                     change the answer (dealt in steps of 5 big blinds)
//             hero    the player's seat (always a fixed stack)
//   heroPos   the player's position
//   script    the action so far, after the blinds: [street, pos, act, toBB]
//             act 'fold' | 'check' | 'call' | 'bet' | 'raise' | 'allin'
//             Every action in seat order, folds included, up to the player's turn
//             (multiway-spots.test.mjs replays it on a real table).
//   ranges    { [pos]: hand classes } for each opponent still in when the player
//             acts (anyone without one gets a random hand)
// Stacks, ranges and the script can change per depth (otherDepths), as in
// situations.js. The pot, the stacks and the action are played on a friends-table
// state machine (friendTable.js) by multiwaySpots.js, and the rest of the hand
// plays out against bot brains.
//
// Pure data: no imports, so situations.js can load it.

const UTG_OPEN = ['AA', 'KK', 'QQ', 'JJ', 'TT', '99', '88', 'AKs', 'AKo', 'AQs', 'AQo', 'AJs', 'ATs', 'KQs', 'KJs', 'QJs', 'JTs'];
const UTG_SHOVE_9 = ['AA', 'KK', 'QQ', 'JJ', 'TT', '99', '88', '77', '66', '55', 'AKs', 'AKo', 'AQs', 'AQo', 'AJs', 'AJo', 'ATs', 'ATo', 'A9s', 'A8s', 'A5s', 'KQs', 'KQo', 'KJs', 'QJs'];
const CO_FLAT = ['TT', '99', '88', '77', '66', '55', 'AQs', 'AJs', 'ATs', 'KQs', 'KJs', 'QJs', 'JTs', 'T9s', '98s'];
const CO_OPEN = ['AA', 'KK', 'QQ', 'JJ', 'TT', '99', '77', '55', '33', 'AKo', 'AQs', 'AJo', 'ATs', 'A8s', 'A5s', 'KQo', 'KJs', 'KTs', 'QJo', 'QTs', 'JTs', 'J9s', 'T9s', '98s', '87s', '76s'];
const BTN_FLAT = ['JJ', 'TT', '99', '88', '77', '66', '55', '44', '22', 'AQo', 'AJs', 'ATs', 'A5s', 'KQs', 'KJs', 'KTs', 'QJs', 'QTs', 'JTs', 'J9s', 'T9s', '98s', '87s', '76s', '65s'];
const BB_DEFEND = ['TT', '88', '66', '44', '22', 'AJo', 'ATs', 'A8o', 'A6s', 'A4s', 'KJo', 'KTs', 'K9o', 'K7s', 'QJo', 'QTs', 'Q8s', 'JTo', 'J9s', 'J8o', 'T9o', 'T8s', '98o', '97s', '87o', '86s', '76s', '65s', '54s'];
const LIMP = ['77', '66', '55', '44', '33', '22', 'A9o', 'A7s', 'A4s', 'KTo', 'K9s', 'QTo', 'Q9s', 'J9o', 'J8s', 'T9o', 'T8s', '98o', '97s', '87s', '76o', '65s', '54s'];
const ANY = ['AKo', 'A9s', 'A3o', 'KTo', 'K6s', 'Q9o', 'Q4s', 'J8o', 'J3s', 'T7o', '96s', '85o', '74s', '63o', '52s', '42o', '99', '66', '33'];
const SHORT_JAM = ['QQ', 'JJ', 'AA', 'KK', 'A:? T:?', 'K:? T:?', 'Q:? T:?', 'J:? T:?', 'T:? 9:?', '8:? 8:?', '7:? 7:?', '9:? 8:?', 'A:? J:?'];

export const MULTIWAY_SITUATIONS = [
  // ── Preflop ────────────────────────────────────────────────────────────────
  {
    id: 'mw-squeeze', multiway: true, group: 'preflop', title: 'Squeeze or call: raise and a caller',
    story: 'Six-handed. UTG opens to 2.5 big blinds and the cutoff calls. You’re on the button with 100 big blinds, and both blinds are still to act.',
    heroPos: 'BTN', street: 'preflop',
    players: [
      { pos: 'UTG', stackBB: [70, 110] }, { pos: 'MP', stackBB: [40, 60] }, { pos: 'CO', stackBB: [120, 180] },
      { pos: 'BTN', stackBB: 100, hero: true }, { pos: 'SB', stackBB: 35 }, { pos: 'BB', stackBB: [90, 150] },
    ],
    script: [['preflop', 'UTG', 'raise', 2.5], ['preflop', 'MP', 'fold'], ['preflop', 'CO', 'call']],
    ranges: { UTG: UTG_OPEN, CO: CO_FLAT, SB: ANY, BB: ANY },
    variants: [
      { hero: 'AQs', best: ['raise'], ok: ['call'], size: { bb: 12 },
        sizeWhy: 'With a raiser and a caller in, squeeze bigger than a normal 3-bet: about 12 big blinds, so calling is expensive for both of them.',
        why: 'Ace-queen suited is ahead of the cutoff’s calling range and plays well against UTG. There are already 6.5 big blinds in the middle, so a squeeze often wins it at once, and when called you have position.',
        miss: { fold: 'Folding a hand this strong with dead money in the pot gives up too much.', call: 'Calling keeps four or five players in a bloated pot; a raise takes the lead and thins the field.' } },
      { hero: '[QJ][QJ]', best: ['raise'], size: { bb: 12 },
        sizeWhy: 'About 12 big blinds: big enough that the cutoff can’t call profitably with small pairs and suited connectors.',
        why: 'Queens or jacks want to play against one opponent, not four. Squeezing builds the pot with a hand that’s ahead of both ranges and pushes out the hands that would outdraw you multiway.',
        miss: { call: 'Calling lets both blinds in cheaply, and an overpair does worse every time another player joins.', fold: 'Folding a big pair here is a large mistake.' } },
      { hero: '76s', best: ['call'], ok: ['fold'], why: 'Seven-six suited wants a cheap multiway flop in position: you need 2.5 to see it with two players already in, and when you make a straight or a flush the deep stacks pay you.',
        miss: { raise: 'Squeezing a small suited hand into a UTG raiser has little fold equity and is a bad hand to face a 4-bet with.' }, cost: 0.6 },
      { hero: 'KJo', best: ['fold'], ok: ['call'], why: 'King-jack offsuit looks good but is dominated by UTG’s range (ace-king, king-queen, ace-jack), and against a raise and a caller it rarely wins a big pot. Fold it.',
        miss: { raise: 'Squeezing king-jack into an early raise mostly gets called or 4-bet by better hands.', call: 'Calling with a dominated hand multiway wins small pots and loses big ones.' }, cost: 0.8 },
    ],
    otherDepths: [
      {
        stackBB: 20,
        story: 'Six-handed. UTG opens to 2.5 big blinds and the cutoff calls. You have only 20 big blinds on the button, and both blinds are still to act.',
        players: [
          { pos: 'UTG', stackBB: [70, 110] }, { pos: 'MP', stackBB: [40, 60] }, { pos: 'CO', stackBB: [120, 180] },
          { pos: 'BTN', stackBB: 20, hero: true }, { pos: 'SB', stackBB: 35 }, { pos: 'BB', stackBB: [90, 150] },
        ],
        variants: [
          { hero: 'AQs', best: ['raise'], size: { allIn: true },
            why: 'With 20 big blinds, shove. The 6.5 big blinds in the middle are a third of your stack, and ace-queen suited plays fine against the hands that call an all-in.',
            miss: { call: 'Calling with 20 big blinds leaves you a stack too short to play well after the flop: shove and make them decide.', fold: 'Folding ace-queen this short is far too tight.' } },
          { hero: '[QJ][QJ]', best: ['raise'], size: { allIn: true },
            why: 'A big pair with 20 big blinds is an easy shove over a raise and a caller: you win 6.5 big blinds at once often, and you’re ahead of most calling hands.',
            miss: { call: 'Calling invites more players into a pot your stack can’t steer.', fold: 'Folding a big pair this short is a large mistake.' } },
          { hero: '76s', best: ['fold'], ok: ['call'], why: 'At 20 big blinds a suited connector loses its value: you can’t win a big pot when it hits, because your stack is small. Fold and look for a shove spot.',
            miss: { raise: 'Shoving seven-six into a raise and a caller runs into better hands too often.' }, cost: 0.6 },
          { hero: 'KJo', best: ['fold'], why: 'King-jack is too weak to shove into an early raise and a caller: the hands that call have it beaten. Fold.',
            miss: { raise: 'A shove here is called by ace-king, king-queen and big pairs: you’re crushed.', call: 'Calling with a dominated hand and a short stack loses chips.' }, cost: 0.8 },
        ],
      },
    ],
  },
  {
    id: 'mw-short-allin', multiway: true, group: 'preflop', title: 'A short stack shoves, blinds behind',
    story: 'Six-handed. UTG has only 9 big blinds and goes all in; the next two fold. You’re on the button with 60 big blinds. The blinds (25 BB and a deep big blind) are still to act.',
    heroPos: 'BTN', street: 'preflop',
    players: [
      { pos: 'UTG', stackBB: 9 }, { pos: 'MP', stackBB: [50, 80] }, { pos: 'CO', stackBB: [60, 100] },
      { pos: 'BTN', stackBB: 60, hero: true }, { pos: 'SB', stackBB: 25 }, { pos: 'BB', stackBB: [100, 160] },
    ],
    script: [['preflop', 'UTG', 'allin'], ['preflop', 'MP', 'fold'], ['preflop', 'CO', 'fold']],
    ranges: { UTG: UTG_SHOVE_9, SB: ANY, BB: ANY },
    variants: [
      { hero: 'A[QJ]o', best: ['raise', 'call'], size: { x: 2.5 },
        sizeWhy: 'Re-raise to about 2.5 times the shove: it tells the blinds to fold, so you play the short stack alone.',
        why: 'A 9 big blind shove from UTG is a wide range of aces and pairs, and you’re ahead of most of it. You can only win or lose 9 big blinds against UTG, so re-raising to keep the blinds out is best; just calling is fine too.',
        miss: { fold: 'Folding a strong ace to a 9 big blind shove is far too tight.' } },
      { hero: '[87][87]', best: ['call', 'raise'], size: { x: 2.5 },
        why: 'A middle pair is a coin flip or better against a short stack’s shove, and the price is good: 9 to win 10.5. Call, or re-raise to keep the blinds out.',
        miss: { fold: 'Folding a pair against a short, wide shove passes up a good price.' } },
      { hero: 'KTo', best: ['fold'], ok: ['call'], why: 'King-ten offsuit is behind most of a 9 big blind UTG shove (aces, pairs, king-queen), and both blinds can still wake up with a hand behind you. The price isn’t good enough: fold.',
        miss: { raise: 'Raising king-ten here only gets called by hands that beat it.' }, cost: 0.6 },
    ],
  },
  {
    id: 'mw-limpers', multiway: true, group: 'preflop', title: 'Two limpers in front',
    story: 'Five-handed. UTG and the cutoff both limp in for 1 big blind. You’re on the button with 100 big blinds; the small blind is short.',
    heroPos: 'BTN', street: 'preflop',
    players: [
      { pos: 'UTG', stackBB: 45 }, { pos: 'CO', stackBB: [120, 180] }, { pos: 'BTN', stackBB: 100, hero: true },
      { pos: 'SB', stackBB: 30 }, { pos: 'BB', stackBB: 70 },
    ],
    script: [['preflop', 'UTG', 'call'], ['preflop', 'CO', 'call']],
    ranges: { UTG: LIMP, CO: LIMP, SB: ANY, BB: ANY },
    variants: [
      { hero: '[AK][QJ]o', best: ['raise'], ok: ['call'], size: { bb: 5 },
        sizeWhy: 'Isolate bigger than a normal open: about 3 big blinds plus 1 for each limper, so 5.',
        why: 'Limpers usually hold weak or speculative hands. A strong high-card hand raises to take the pot or play it against one limper in position, instead of a five-way pot where it’s hard to win.',
        miss: { call: 'Limping behind with a strong hand lets everyone in cheap and gives up your edge.', fold: 'This hand is well ahead of limping ranges; folding is too tight.' } },
      { hero: '65s', best: ['call'], ok: ['raise'], why: 'A small suited connector likes a cheap multiway pot in position: you pay 1 big blind to see a flop, and when you hit a straight or flush the deep cutoff can pay you off.',
        miss: { fold: 'For one big blind in position with two players already in, this hand is worth a look.' }, cost: 0.5 },
      { hero: 'K4o', best: ['fold'], why: 'King-four offsuit makes weak top pairs that lose to the limpers’ better kings, and it can’t make straights or flushes. Fold, even for a cheap price.',
        miss: { call: 'Limping a weak offsuit king just builds a pot you’ll often lose.', raise: 'Raising king-four over two limpers gets called by better hands.' }, cost: 0.6 },
    ],
  },

  // ── Flop ───────────────────────────────────────────────────────────────────
  {
    id: 'mw-cbet-3way', multiway: true, group: 'flop', title: 'C-bet into two players?',
    story: 'You opened the cutoff to 2.5 big blinds with 70 behind. The button (deep) and the big blind (short, about 30 BB) called. The big blind checks the flop to you.',
    heroPos: 'CO', street: 'flop',
    players: [
      { pos: 'UTG', stackBB: [60, 100] }, { pos: 'MP', stackBB: [80, 120] }, { pos: 'CO', stackBB: 70, hero: true },
      { pos: 'BTN', stackBB: [110, 150] }, { pos: 'SB', stackBB: [40, 80] }, { pos: 'BB', stackBB: 32 },
    ],
    script: [
      ['preflop', 'UTG', 'fold'], ['preflop', 'MP', 'fold'], ['preflop', 'CO', 'raise', 2.5], ['preflop', 'BTN', 'call'],
      ['preflop', 'SB', 'fold'], ['preflop', 'BB', 'call'], ['flop', 'BB', 'check'],
    ],
    ranges: { BTN: BTN_FLAT, BB: BB_DEFEND },
    variants: [
      { hero: 'AKo', board: ['K:x', '7:y', '2:z', '*:?', '*:?'], best: ['bet'], size: { pot: 0.33 },
        sizeWhy: 'Bet about a third of the pot: on a dry board two players can each call with worse kings, sevens and pairs.',
        why: 'Top pair, top kicker on a dry king-high board is well ahead of both players. Bet small for value: with two opponents, someone often has a worse king or a pair to call with.',
        miss: { check: 'Checking top pair, top kicker multiway gives free cards and misses value from two players.' } },
      { hero: '77', board: ['K:x', '7:y', '2:z', '*:?', '*:?'], best: ['bet'], ok: ['check'], size: { pot: 0.5 },
        why: 'A set is the best hand. Bet so both players can put money in with kings and draws to backdoors; slowplaying multiway lets someone catch up for free.' },
      { hero: '[QJ][QJ]', board: ['K:x', '7:y', '2:z', '*:?', '*:?'], best: ['check'], ok: ['bet'],
        why: 'A pair under the king is a hand to check with multiway: a bet gets called by kings and folds out worse hands, and two players make it likely one of them has a king.',
        miss: { bet: 'Betting a second-best pair into two players mostly gets called by better.' }, cost: 0.6 },
      { hero: 'QTo', board: ['K:x', '7:y', '2:z', '*:?', '*:?'], best: ['check'],
        why: 'With nothing but backdoor draws, check. A bluff needs both players to fold, and two players rarely both miss a king-high flop they called preflop.',
        miss: { bet: 'A c-bet bluff into two players works far less often than heads-up: one of them usually has a piece.' }, cost: 1 },
    ],
  },
  {
    id: 'mw-draw-bet-call', multiway: true, group: 'flop', title: 'Facing a bet and a call',
    story: 'The cutoff opened to 2.5 big blinds, the button (short, 28 BB) called and you called in the big blind with 100. You check the flop, the cutoff bets 3 big blinds and the button calls.',
    heroPos: 'BB', street: 'flop',
    players: [
      { pos: 'UTG', stackBB: [60, 100] }, { pos: 'MP', stackBB: [40, 70] }, { pos: 'CO', stackBB: [80, 120] },
      { pos: 'BTN', stackBB: 28 }, { pos: 'SB', stackBB: [50, 90] }, { pos: 'BB', stackBB: 100, hero: true },
    ],
    script: [
      ['preflop', 'UTG', 'fold'], ['preflop', 'MP', 'fold'], ['preflop', 'CO', 'raise', 2.5], ['preflop', 'BTN', 'call'],
      ['preflop', 'SB', 'fold'], ['preflop', 'BB', 'call'],
      ['flop', 'BB', 'check'], ['flop', 'CO', 'bet', 3], ['flop', 'BTN', 'call'],
    ],
    ranges: { CO: CO_OPEN, BTN: BTN_FLAT },
    variants: [
      { hero: 'A:x 5:x', board: ['J:x', '8:x', '3:y', '*:?', '*:?'], best: ['call'], ok: ['raise'],
        why: 'You call 3 to win 14, so you need about 18% equity, and the nut flush draw has about 35% with two cards to come. With two players in, a call keeps them both paying when you hit.',
        miss: { fold: 'Folding the nut flush draw at a multiway price is a big mistake.' } },
      { hero: '3:? 3:?', board: ['J:x', '8:x', '3:y', '*:?', '*:?'], best: ['raise'], ok: ['call'], size: { x: 4 },
        sizeWhy: 'Raise to about 4 times the bet (12 big blinds): big enough to charge the flush draws in a 17 big blind pot.',
        why: 'Bottom set is ahead of everything, but this board has a flush draw and straight draws. Raise now: two players can pay you, and the short button will often get the rest in.',
        miss: { call: 'Just calling lets both players draw cheaply at a hand that’s winning now.', fold: 'Folding a set is a huge mistake.' } },
      { hero: '8:? 7:?', board: ['J:x', '8:x', '3:y', '*:?', '*:?'], best: ['fold'], ok: ['call'],
        why: 'Middle pair, weak kicker after a bet and a call: the bettor and the caller both often have a jack or a better eight, and you’re out of position. The price looks good but you rarely win the pot.',
        miss: { raise: 'Raising middle pair into a bettor and a caller gets called or re-raised by better.' }, cost: 0.6 },
    ],
  },
  {
    id: 'mw-short-jam-flop', multiway: true, group: 'flop', title: 'Short stack jams, a player behind',
    story: 'The cutoff (18 BB) opened to 2.5 big blinds; you called on the button with 80 and the big blind called. The big blind checks the flop and the cutoff goes all in. The big blind still acts after you.',
    heroPos: 'BTN', street: 'flop',
    players: [
      { pos: 'UTG', stackBB: [60, 100] }, { pos: 'MP', stackBB: [40, 70] }, { pos: 'CO', stackBB: 18 },
      { pos: 'BTN', stackBB: 80, hero: true }, { pos: 'SB', stackBB: [50, 90] }, { pos: 'BB', stackBB: [70, 110] },
    ],
    script: [
      ['preflop', 'UTG', 'fold'], ['preflop', 'MP', 'fold'], ['preflop', 'CO', 'raise', 2.5], ['preflop', 'BTN', 'call'],
      ['preflop', 'SB', 'fold'], ['preflop', 'BB', 'call'],
      ['flop', 'BB', 'check'], ['flop', 'CO', 'allin'],
    ],
    ranges: { CO: SHORT_JAM, BB: BB_DEFEND },
    variants: [
      { hero: 'A:? T:?', board: ['T:x', '6:y', '2:z', '*:?', '*:?'], best: ['call'], ok: ['raise'],
        why: 'You call 15.5 to win 23.5, so you need about 40%, and top pair, top kicker beats most of a short stack’s jams. The cutoff can’t take more than 15.5 from you; calling keeps the big blind’s weaker hands in behind you.',
        miss: { fold: 'Folding top pair, top kicker to a short stack’s jam is far too tight.' } },
      { hero: '[QK][QK]', board: ['T:x', '6:y', '2:z', '*:?', '*:?'], best: ['call'], ok: ['raise'],
        why: 'An overpair is well ahead of a short stack that jams with tens, draws and smaller pairs. The price is good and the cutoff can only win 15.5 big blinds from you.',
        miss: { fold: 'An overpair is a clear call against a short stack’s jam.' } },
      { hero: 'K:? Q:?', board: ['T:x', '6:y', '2:z', '*:?', '*:?'], best: ['fold'],
        why: 'Two overcards with no draw need about 40% to call, and they have less, with the big blind still to act behind you. Let this one go.',
        miss: { call: 'Calling an all-in with no pair needs better odds than this, and the big blind can still come in.', raise: 'Raising with nothing against an all-in has no fold equity on the short stack.' }, cost: 0.8 },
    ],
  },

  // ── Turn ───────────────────────────────────────────────────────────────────
  {
    id: 'mw-turn-3way', multiway: true, group: 'turn', title: 'Checked to you three-way',
    story: 'UTG (deep) opened, you called on the button with 100 big blinds and the big blind (about 50 BB) called. On the flop UTG bet 3 and you both called. The turn is a blank and both check to you.',
    heroPos: 'BTN', street: 'turn',
    players: [
      { pos: 'UTG', stackBB: [140, 200] }, { pos: 'MP', stackBB: [60, 100] }, { pos: 'CO', stackBB: [40, 80] },
      { pos: 'BTN', stackBB: 100, hero: true }, { pos: 'SB', stackBB: [50, 90] }, { pos: 'BB', stackBB: [40, 60] },
    ],
    script: [
      ['preflop', 'UTG', 'raise', 2.5], ['preflop', 'MP', 'fold'], ['preflop', 'CO', 'fold'], ['preflop', 'BTN', 'call'],
      ['preflop', 'SB', 'fold'], ['preflop', 'BB', 'call'],
      ['flop', 'BB', 'check'], ['flop', 'UTG', 'bet', 3], ['flop', 'BTN', 'call'], ['flop', 'BB', 'call'],
      ['turn', 'BB', 'check'], ['turn', 'UTG', 'check'],
    ],
    ranges: { UTG: UTG_OPEN, BB: BB_DEFEND },
    variants: [
      { hero: 'Q:? 9:?', board: ['Q:x', '9:x', '4:y', '2:z', '*:?'], best: ['bet'], size: { pot: 0.66 },
        sizeWhy: 'Bet about two thirds of the pot: big enough to charge the flush and straight draws, small enough that one-pair hands call.',
        why: 'Top two pair on a board with a flush draw: two players checked, so bet for value and protection. Queens, nines and draws from two players can all call.',
        miss: { check: 'Checking top two lets both players see the river free, and a flush card or a straight card can beat you.' } },
      { hero: 'J:x T:x', board: ['Q:x', '9:x', '4:y', '2:z', '*:?'], best: ['bet'], ok: ['check'], size: { pot: 0.66 },
        why: 'An open-ended straight draw with a flush draw has around 33% against two players even if you’re called, and both checked, so a bet can win the pot now. It’s one of the few hands that bets well multiway without a pair.',
        miss: { fold: 'There’s nothing to call: checking is free.' } },
      { hero: 'T:? 9:?', board: ['Q:x', '9:x', '4:y', '2:z', '*:?'], best: ['check'],
        why: 'Second pair is a hand to check with against two players: a bet gets called by queens and draws that have you beaten or close, and folds out the hands you beat. Take the free river.',
        miss: { bet: 'Betting second pair into two players turns a showdown hand into a bluff that gets called by queens.' }, cost: 0.7 },
    ],
  },

  // ── River ──────────────────────────────────────────────────────────────────
  {
    id: 'mw-river-overcall', multiway: true, group: 'river', title: 'A bet and a call before you',
    story: 'Four-handed. UTG opened, you called on the button with 100 big blinds and the big blind (45 BB) called. UTG bet the flop and you both called; the turn checked through. The river completes the flush: the big blind bets 9 and UTG calls.',
    heroPos: 'BTN', street: 'river',
    players: [
      { pos: 'UTG', stackBB: [90, 140] }, { pos: 'BTN', stackBB: 100, hero: true }, { pos: 'SB', stackBB: [60, 90] }, { pos: 'BB', stackBB: 45 },
    ],
    script: [
      ['preflop', 'UTG', 'raise', 2.5], ['preflop', 'BTN', 'call'], ['preflop', 'SB', 'fold'], ['preflop', 'BB', 'call'],
      ['flop', 'BB', 'check'], ['flop', 'UTG', 'bet', 3.5], ['flop', 'BTN', 'call'], ['flop', 'BB', 'call'],
      ['turn', 'BB', 'check'], ['turn', 'UTG', 'check'], ['turn', 'BTN', 'check'],
      ['river', 'BB', 'bet', 9], ['river', 'UTG', 'call'],
    ],
    ranges: { UTG: UTG_OPEN, BB: BB_DEFEND },
    variants: [
      { hero: 'A:x Q:x', board: ['K:x', '8:y', '5:x', '2:z', '9:x'], best: ['raise'], ok: ['call'], size: { x: 3 },
        sizeWhy: 'Raise to about 3 times the bet (27 big blinds): the big blind and UTG both showed they like their hands, and smaller flushes and two pair can call.',
        why: 'You have the nut flush. A bet and a call in front of you means two players with hands worth showing down: raise for value.',
        miss: { call: 'Just calling with the nuts misses a raise two players could pay.', fold: 'Never fold the nuts.' } },
      { hero: 'K:? 9:?', board: ['K:x', '8:y', '5:x', '2:z', '9:x'], best: ['call'], ok: ['fold'],
        why: 'Two pair is a fair call for 9 into 36.5 (you need about 20%), but the flush got there and two players have shown strength, so it’s a call, never a raise.',
        miss: { raise: 'Raising two pair on a flush river into a bet and a call only gets called by flushes.' } },
      { hero: 'K:? J:?', board: ['K:x', '8:y', '5:x', '2:z', '9:x'], best: ['fold'], ok: ['call'],
        why: 'One pair is too weak after a bet and a call on the river that makes a flush. The caller isn’t bluffing, so you need to beat a value hand, and top pair rarely does. Overcalling needs a stronger hand than calling alone.',
        miss: { call: 'Overcalling with one pair after a bet and a call loses more often than the price allows.', raise: 'Raising one pair here is lighting chips on fire.' }, cost: 0.8 },
    ],
  },
];
