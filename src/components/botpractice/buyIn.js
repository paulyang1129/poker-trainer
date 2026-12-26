// Buy-in rules for the Bots table's setup screen. Every level's minimum buy-in
// is 100 of its big blinds (engine/botLevels.js).
import { loadPref } from '../../platform/storage';
import { testOverrides } from '../../engine/testOverrides';
import { isAutomatedBrowser } from '../../ui/automation';
import { BOT_LEVELS, DEFAULT_LEVEL_ID, MIN_BUY_IN_BB, MAX_BUY_IN_BB, playableLevelId } from '../../engine/botLevels.js';

// The smallest buy-in at a table with this big blind (100 BB).
export const tableMin = bigBlind => MIN_BUY_IN_BB * bigBlind;
// The most you can sit down with (500 BB). Automated test browsers have no
// cap unless a test sets buyInCap, so suites that sit with the whole bank
// (1,000,000 at 500/1,000) keep their stacks.
export function tableMax(bigBlind) {
  const to = testOverrides();
  if (isAutomatedBrowser() && !to.buyInCap) return Infinity;
  return MAX_BUY_IN_BB * bigBlind;
}
// Buy-in quick picks, in big blinds ('max' = the table maximum, or the whole
// bank when that's less).
export const BUY_IN_PICKS = [100, 200, 300, 'max'];

// The last buy-in quick pick: a number of big blinds or 'max' (100 BB the first time).
function savedBuyInPick() {
  const v = loadPref('poker-trainer-buyInBB', '100');
  return v === 'max' ? 'max' : (Number(v) || 100);
}

// The buy-in the setup screen starts on: the last pick (100 BB the first time),
// never more than the bank or the table maximum. Automated test browsers keep
// the old default (the whole bank) unless a test sets defaultBuyInBB.
export function defaultBuyIn(bank, bigBlind) {
  const testBB = testOverrides().defaultBuyInBB;
  const pick = testBB ?? (isAutomatedBrowser() ? 'max' : savedBuyInPick());
  const top = Math.min(bank, tableMax(bigBlind));
  const want = pick === 'max' ? top : pick * bigBlind;
  return Math.max(tableMin(bigBlind), Math.min(want, top));
}

// The level the setup screen starts on: the last one played (Beginner the first
// time), stepped down to one the bank can afford. Automated test browsers start
// at Beginner (blinds 500/1,000, as before levels) unless a test sets botLevel.
export function defaultLevelId(bank) {
  const testLevel = testOverrides().botLevel;
  if (testLevel && BOT_LEVELS.some(l => l.id === testLevel)) return testLevel;
  const saved = isAutomatedBrowser() ? DEFAULT_LEVEL_ID : loadPref('poker-trainer-botLevel', DEFAULT_LEVEL_ID);
  return playableLevelId(saved, bank);
}

// Short chip amounts for the level picker: 500, 1K, 2.5K, 100K, 1M, 2M.
// One decimal below 100 of a unit (49.6M, not a rounded-up 50M; 12.5K, not
// 13K), none above; 999,999 reads 1M rather than 1000K.
export function shortChips(n) {
  const short = (v, unit) => `${+(v).toFixed(v < 100 ? 1 : 0)}${unit}`;
  if (n >= 999_950) return short(n / 1_000_000, 'M');
  if (n >= 1_000) return short(n / 1_000, 'K');
  return String(n);
}

// Play now: once you've sat at a cash table, the setup opens on one Play now
// button with your last table (level, opponents, buy-in), and the full setup
// sits behind "Change table". The first visit shows the full setup. Automated
// test browsers always get the full setup unless a test sets quickSeat.
export function quickSeatFirst() {
  if (isAutomatedBrowser()) return !!testOverrides().quickSeat;
  return loadPref('poker-trainer-botsPlayed', '0') === '1';
}
