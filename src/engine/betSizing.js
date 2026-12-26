// Bet-sizing advice for hand reviews: what size a bet or raise should be in a spot,
// and how the player's own size compares. Pure logic (no DOM), used by the decision
// analyzer so both the Trainer's review and Bot Practice's hand history can show it.
//
// Sizes are "raise to" totals for the street, the number the raise menu shows.

import { BIG_BLIND, fmt } from './gtoLogic.js';

const round100 = n => Math.max(100, Math.round(n / 100) * 100);

// The suggested size for a bet or raise.
//   street      'preflop' | 'flop' | 'turn' | 'river'
//   pot         chips in the pot before this action
//   tableBet    the highest bet on this street so far (0 = nobody has bet)
//   stack       the player's chips behind before acting (optional: caps at all-in)
//   inPosition  true when the player acts last after the flop (the button)
//   score       made-hand score from evaluateBestHand (0 high card … 8 straight flush)
//   isWet       the board has flush or straight draws
//   drawEq      equity from draws alone (0 when no draw)
//   bigBlind    the table's big blind (BIG_BLIND by default; the Bots table's level sets it)
// Returns { to, label, why } or null when there is no sensible bet size.
export function suggestBetSize({ street, pot = 0, tableBet = 0, stack = Infinity, inPosition = false, score = 0, isWet = false, drawEq = 0, bigBlind = BIG_BLIND }) {
  let to, label, why;

  if (street === 'preflop') {
    if (tableBet <= bigBlind) {
      const bbs = inPosition ? 2.5 : 3;
      to    = bigBlind * bbs;
      label = `${bbs} big blinds`;
      why   = inPosition
        ? 'From the button a smaller open risks less and still takes the blinds often.'
        : 'An open of about 3 big blinds folds out weak hands without bloating the pot when you get called.';
    } else {
      const mult = inPosition ? 3 : 3.5;
      to    = tableBet * mult;
      label = `${mult}× their raise`;
      why   = inPosition
        ? 'A re-raise to about 3× their raise builds the pot while you have the better hand and position.'
        : 'Out of position, re-raise a bit bigger (about 3.5×) so they can’t call cheaply and outplay you after the flop.';
    }
  } else if (tableBet > 0) {
    // Draws matter only while cards are to come: on the river there's nothing
    // left to chase, so the raise is sized for value alone.
    const drawsLive = isWet && street !== 'river';
    const mult = drawsLive ? 3 : 2.5;
    to    = tableBet * mult;
    label = `${mult}× their bet`;
    why   = drawsLive
      ? 'On a board with draws, raise to about 3× their bet so chasing a flush or straight costs too much.'
      : street === 'river'
        ? 'On the river, about 2.5× their bet gets value from the worse hands that called.'
        : 'On a dry board, about 2.5× their bet gets value from worse hands without scaring them all away.';
  } else {
    const river = street === 'river';
    let frac;
    if (score >= 3) {
      frac  = isWet || river ? 0.75 : 0.66;
      why   = river
        ? 'With a strong hand on the river, bet big: worse hands that call pay you the most.'
        : isWet
          ? 'With a strong hand on a board with draws, bet big so draws pay the wrong price.'
          : 'With a strong hand on a dry board, a solid bet builds the pot while worse hands still call.';
    } else if (score === 2) {
      frac = 0.66;
      why  = river
        ? 'Two pair on the river: about ⅔ pot gets value from worse hands.'
        : 'Two pair is strong but can be outdrawn: bet about ⅔ pot for value and protection.';
    } else if (score === 1) {
      frac = 0.5;
      // No draws are left to call on the river (only worse pairs and bluff-catchers).
      why  = river
        ? 'With one pair on the river, a half-pot bet gets called by worse pairs without risking much when you’re behind.'
        : 'With one pair, a half-pot bet gets called by worse pairs and draws without risking much when you’re behind.';
    } else if (drawEq > 0 && !river) {
      frac = 0.66;
      why  = 'Semi-bluffing a draw at about ⅔ pot gives them a real reason to fold, and you can still hit when they call.';
    } else {
      frac = 0.5;
      why  = 'A half-pot bet is enough to make weak hands fold.';
    }
    to    = pot * frac;
    label = frac === 0.75 ? '¾ pot' : frac === 0.66 ? '⅔ pot' : '½ pot';
  }

  to = round100(Math.max(to, bigBlind, tableBet * 2));
  // When the size would commit most of the stack anyway, going all in is the cleaner play.
  if (Number.isFinite(stack) && stack > 0 && to >= stack * 0.6) {
    return { to: stack, label: 'all in', allIn: true, why: `${why} At this stack size that size commits you anyway, so all in is simplest.` };
  }
  return { to, label, why };
}

// How the player's raise-to amount compares with the suggestion.
// Returns { verdict: 'good' | 'small' | 'big', text }.
export function judgeBetSize(actualTo, suggestion) {
  if (!suggestion || !(actualTo > 0)) return null;
  const target = suggestion.to;
  const r = actualTo / target;
  const yours = fmt(actualTo), better = `${fmt(target)} (${suggestion.label})`;
  if (r >= 0.75 && r <= 1.4 || (suggestion.allIn && r >= 0.95)) {
    return { verdict: 'good', text: `Your size, ${yours}, was about right.` };
  }
  if (r < 0.75) {
    return { verdict: 'small', text: `Your ${yours} was on the small side; about ${better} is better.` };
  }
  return { verdict: 'big', text: `Your ${yours} was bigger than it needed to be; about ${better} risks less for the same result.` };
}
