// How a Trainer practice situation got to the spot the player is dropped into.
//
// A situation that starts mid-hand (facing a 3-bet, on the flop, turn or river)
// has an action script in situations.js. This turns that script, plus the dealt
// board, into a street-by-street story the Trainer shows above the table and in
// the review: who acted, in which position, what they did and for how much (in
// big blinds), the pot at the start of each street and the cards that came.
//
// It walks the same script buildState() does, so the pot and stacks it ends on
// are the ones on the table (tests/unit/spot-history.test.mjs checks this).
//
// Pure JS: no React, window or localStorage.

import { BIG_BLIND, SMALL_BLIND } from './gtoLogic.js';

export const STREET_ORDER = ['preflop', 'flop', 'turn', 'river'];
const STREET_LABEL = { preflop: 'Preflop', flop: 'Flop', turn: 'Turn', river: 'River' };
// The board cards that arrive on each street.
const STREET_CARDS = { preflop: [0, 0], flop: [0, 3], turn: [3, 4], river: [4, 5] };
const POS_NAME = { BTN: 'Button', BB: 'Big blind' };

// Chips → big blinds, to one decimal place: 2500 → 2.5, 1700 → 1.7.
export const toBB = chips => Math.round((chips / BIG_BLIND) * 10) / 10;
const bbStr = chips => `${toBB(chips)} BB`;

// A bet as a share of the pot it went into, when it's a usual size.
const POT_SHARES = [[1 / 3, '⅓ pot'], [1 / 2, '½ pot'], [2 / 3, '⅔ pot'], [3 / 4, '¾ pot'], [1, 'pot']];
function potShare(bet, pot) {
  if (pot <= 0) return null;
  const r = bet / pot;
  const hit = POT_SHARES.find(([x]) => Math.abs(r - x) <= 0.04);
  return hit ? hit[1] : null;
}

// '3-bet' for the second raise preflop (the big blind counts as the first bet).
const ORDINAL_BET = n => `${n}-bet`;

/**
 * The action so far in a dealt situation.
 *
 * @param deal  what dealSituation() returned (needs .situation and .board), or
 *              a situation spot with a board: { situation, board }
 * @returns {
 *   midHand,        true when anything happened after the blinds
 *   heroPos, oppName ('Button' | 'Big blind'),
 *   streets: [{ street, label, cards, potBB (at the street's start),
 *               actions: [{ who: 'hero'|'opp', pos, act, kind, toBB, addBB, allIn, text }] }],
 *   now: { street, potBB, toCallBB, heroBehindBB, oppBehindBB, text },
 * }
 * kind: 'post' | 'open' | 'raise' | 'n-bet' | 'bet' | 'check-raise' | 'call' | 'check' | 'all-in'
 */
export function spotActionLog(deal) {
  const sit = deal.situation ?? deal;
  const board = deal.board ?? [];
  const heroBTN = sit.heroPos === 'BTN';
  const pos = { hero: sit.heroPos, opp: heroBTN ? 'BB' : 'BTN' };
  const oppName = POS_NAME[pos.opp];
  const chips = bb => Math.round(bb * BIG_BLIND);
  const start = { hero: chips(sit.stackBB), opp: chips(sit.oppStackBB ?? sit.stackBB) };
  const total = { hero: 0, opp: 0 };
  let onStreet = { hero: 0, opp: 0 };
  const checked = { hero: false, opp: false };
  let raises = 0; // bets and raises on this street (preflop the big blind counts as one)

  const streets = [];
  const openStreet = st => {
    const [a, b] = STREET_CARDS[st];
    streets.push({
      street: st, label: STREET_LABEL[st], cards: board.slice(a, b),
      potBB: toBB(total.hero + total.opp), actions: [],
    });
    onStreet = { hero: 0, opp: 0 };
    checked.hero = checked.opp = false;
    raises = st === 'preflop' ? 1 : 0;
  };
  const say = (who, you, them) => (who === 'hero' ? `You ${you}` : `${oppName} ${them}`);
  const push = (who, a) => streets[streets.length - 1].actions.push({ who, pos: pos[who], ...a });

  openStreet('preflop');
  const post = (who, amt, blind) => {
    total[who] += amt; onStreet[who] = amt;
    push(who, { act: 'post', kind: 'post', toBB: toBB(amt), addBB: toBB(amt), allIn: false,
      text: who === 'hero' ? `You post ${bbStr(amt)} (${blind} blind)` : `${oppName} posts ${bbStr(amt)}` });
  };
  post(heroBTN ? 'hero' : 'opp', SMALL_BLIND, 'small');
  post(heroBTN ? 'opp' : 'hero', BIG_BLIND, 'big');

  for (const [st, who, act, toBBArg] of sit.script ?? []) {
    // Streets with no action of their own (a check-through turn has two checks,
    // so this only fills the gap a script might leave) still show their card.
    while (streets[streets.length - 1].street !== st) openStreet(STREET_ORDER[STREET_ORDER.indexOf(streets[streets.length - 1].street) + 1]);
    const potBefore = total.hero + total.opp;
    const facing = Math.max(onStreet.hero, onStreet.opp);
    let to = onStreet[who];
    if (act === 'bet' || act === 'raise') to = chips(toBBArg);
    else if (act === 'call') to = Math.min(facing, onStreet[who] + start[who] - total[who]);
    const add = to - onStreet[who];
    total[who] += add;
    onStreet[who] = to;
    const allIn = act !== 'check' && start[who] - total[who] === 0;
    const amt = bbStr(to);

    let kind, text;
    if (act === 'check') {
      kind = 'check'; text = say(who, 'check', 'checks');
      checked[who] = true;
    } else if (act === 'call') {
      kind = 'call';
      const more = add !== to ? ` (${toBB(add)} more)` : '';
      text = allIn ? say(who, `call all in for ${bbStr(add)}`, `calls all in for ${bbStr(add)}`)
        : say(who, `call ${amt}${more}`, `calls ${amt}${more}`);
    } else if (allIn) {
      kind = 'all-in'; raises += 1;
      text = say(who, `go all in for ${amt}`, `goes all in for ${amt}`);
    } else if (st === 'preflop') {
      raises += 1;
      if (raises === 2) { kind = 'open'; text = say(who, `open to ${amt}`, `opens to ${amt}`); }
      else { kind = 'n-bet'; const n = ORDINAL_BET(raises); text = say(who, `${n} to ${amt}`, `${n}s to ${amt}`); }
    } else if (facing === 0) {
      kind = 'bet'; raises += 1;
      const share = potShare(add, potBefore);
      text = say(who, `bet ${amt}`, `bets ${amt}`) + (share ? ` (${share})` : '');
    } else {
      raises += 1;
      kind = checked[who] ? 'check-raise' : 'raise';
      text = checked[who] ? say(who, `check-raise to ${amt}`, `check-raises to ${amt}`)
        : say(who, `raise to ${amt}`, `raises to ${amt}`);
    }
    push(who, { act, kind, toBB: toBB(to), addBB: toBB(add), allIn, text });
  }
  // The street the player is dropped into, even before anyone acts on it.
  while (streets[streets.length - 1].street !== sit.street) openStreet(STREET_ORDER[STREET_ORDER.indexOf(streets[streets.length - 1].street) + 1]);

  const pot = total.hero + total.opp;
  const toCall = Math.max(0, onStreet.opp - onStreet.hero);
  const nowText = toCall > 0
    ? `Your decision: pot ${bbStr(pot)}, ${bbStr(Math.min(toCall, start.hero - total.hero))} to call`
    : `Your decision: pot ${bbStr(pot)}, nothing to call`;
  return {
    midHand: (sit.script ?? []).length > 0,
    heroPos: sit.heroPos,
    oppName,
    streets,
    now: {
      street: sit.street,
      potBB: toBB(pot),
      toCallBB: toBB(Math.min(toCall, start.hero - total.hero)),
      heroBehindBB: toBB(start.hero - total.hero),
      oppBehindBB: toBB(start.opp - total.opp),
      text: nowText,
    },
  };
}
