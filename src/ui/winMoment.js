// The moment when the player wins a pot at showdown: the cards stay up with the
// pot in the middle for a beat, a banner names the winning hand, and the chips
// travel to the player more slowly. Only for a person watching (automated test
// runs keep the short timings their checks are written for).
import { isAutomatedBrowser } from './automation';

export const SHOWDOWN_HOLD_MS = 900;   // pause on the revealed cards before the pot moves
export const WIN_FLIGHT_MS    = 1300;  // the pot's flight to the player (normal: 800)

export function slowWinMoment() {
  return !isAutomatedBrowser();
}
