// Buy-in rules for the Bots table's setup screen.
import { BIG_BLIND } from '../../engine/constants';
import { loadPref } from '../../platform/storage';
import { testOverrides } from '../../engine/testOverrides';
import { isAutomatedBrowser } from '../../ui/automation';

export const TABLE_MIN = 100_000; // 100 big blinds — realistic minimum buy-in
// Buy-in quick picks, in big blinds ('max' = the whole bank).
export const BUY_IN_PICKS = [100, 200, 500, 'max'];

// The buy-in the setup screen starts on: the last pick (100 BB the first time),
// never more than the bank. Automated test browsers keep the old default (the
// whole bank) unless a test sets defaultBuyInBB.
// The last buy-in quick pick: a number of big blinds or 'max' (100 BB the first time).
function savedBuyInPick() {
  const v = loadPref('poker-trainer-buyInBB', '100');
  return v === 'max' ? 'max' : (Number(v) || 100);
}

export function defaultBuyIn(bank) {
  const testBB = testOverrides().defaultBuyInBB;
  const pick = testBB ?? (isAutomatedBrowser() ? 'max' : savedBuyInPick());
  const want = pick === 'max' ? bank : pick * BIG_BLIND;
  return Math.max(TABLE_MIN, Math.min(want, bank));
}
