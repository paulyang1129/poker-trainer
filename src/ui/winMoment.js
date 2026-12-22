// The moment when the player wins a pot at showdown: the cards stay up with the
// pot in the middle for a beat, a banner names the winning hand, and the chips
// travel to the player more slowly. Only for a person watching (automated test
// runs keep the short timings their checks are written for).
import { isAutomatedBrowser } from './automation';

export const SHOWDOWN_HOLD_MS = 900;   // pause on the revealed cards before the pot moves
export const WIN_FLIGHT_MS    = 1300;  // the pot's flight to the player (normal: 800)
// When the last bets of a hand are swept into the pot, the winnings wait this long
// so they leave an empty middle: the sweep runs 0.48s from its first paint, which
// can lag its timer by a few frames, and the ghosts clear themselves at 550ms.
export const COLLECT_LANDED_MS = 600;
// When a sweep's piles are taken off the table (and the pot shows its new amount).
export const COLLECT_CLEAR_MS = 550;

export function slowWinMoment() {
  return !isAutomatedBrowser();
}
