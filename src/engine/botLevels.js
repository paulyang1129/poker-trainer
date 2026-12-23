// Difficulty levels for the Bots table. Each level is a table with its own
// blinds and minimum buy-in (100 big blinds), and its own kind of opponents:
// the higher the stakes, the tougher the bots. Each level's buy-in is 4–5
// times the one below (100K, 500K, 2M, 10M, 50M), so moving up is something
// you win your way to. Pure data and helpers: no React
// or browser APIs.
//
// How a level shapes its bots (see botBrain/profile.js):
//   mix    how likely each player type is when a bot's blend is drawn
//          (ARCHETYPES ids; a bot is a blend of two of them)
//   shift  changes to the drawn traits. A number adds to the trait; an object
//          { scale, add, toward, by } scales it, adds to it or pulls it part of
//          the way ('by', 0..1) toward a target value.
//   chip   the level's chip colors for the level picker (casino-style: white,
//          red, green, black, purple as the stakes rise)
//   equityScale  how many simulated run-outs the bot uses to judge its chances
//          (1 = the usual 220): fewer means rougher guesses and worse calls.
//
// Weak levels: calling stations and loose players who make more "off" choices
// (noise), barely notice how you play (adapt) and tilt easily (discipline).
// Strong levels: regulars and loose-aggressive players who make fewer careless
// choices, adjust to you, keep their cool and don't give their hand away with
// their bet size. (Some randomness stays on purpose: a bot that never mixes its
// play is easy to read.) scripts/dev/sim-levels.mjs checks the ladder.

export const BOT_LEVELS = [
  {
    id: 'beginner', name: 'Beginner', sb: 500, bb: 1000,
    chip: { rim: '#e5e7eb', ins: '#9ca3af', name: 'White' },
    equityScale: 0.35,
    blurb: 'Loose and passive. They call too much and rarely bluff.',
    mix: { callingStation: 0.5, tilting: 0.2, nit: 0.15, maniac: 0.15 },
    shift: {
      noise: 0.15, adapt: { scale: 0.25 }, discipline: -0.2,
      threeBet: -0.15, bluff: -0.12, sticky: 0.12, sizeTell: 0.25, aggression: -0.1,
    },
  },
  {
    id: 'casual', name: 'Casual', sb: 2500, bb: 5000,
    chip: { rim: '#dc2626', ins: '#fecaca', name: 'Red' },
    equityScale: 0.6,
    blurb: 'A mixed home game: some sticky callers, a wild one or two.',
    mix: { callingStation: 0.25, gto: 0.25, tilting: 0.15, nit: 0.15, maniac: 0.1, lag: 0.1 },
    shift: { noise: 0.05, adapt: { scale: 0.6 }, discipline: -0.1, sizeTell: 0.1 },
  },
  {
    // Today's mix (the table before levels existed).
    id: 'regulars', name: 'Regulars', sb: 10000, bb: 20000,
    chip: { rim: '#15803d', ins: '#bbf7d0', name: 'Green' },
    equityScale: 1,
    blurb: 'Club regulars. Solid on average, each with a leak to find.',
    mix: { gto: 0.3, lag: 0.18, nit: 0.17, callingStation: 0.17, tilting: 0.1, maniac: 0.08 },
    shift: {},
  },
  {
    id: 'sharks', name: 'Sharks', sb: 50000, bb: 100000,
    chip: { rim: '#111827', ins: '#fbbf24', name: 'Black' },
    equityScale: 1.3,
    blurb: 'Tight-aggressive and alert. They notice how you play.',
    mix: { gto: 0.45, lag: 0.35, nit: 0.1, tilting: 0.1 },
    shift: { noise: { scale: 0.6 }, adapt: 0.1, discipline: 0.1, sizeTell: { scale: 0.4 } },
  },
  {
    id: 'pros', name: 'Pros', sb: 250000, bb: 500000,
    chip: { rim: '#7e22ce', ins: '#e9d5ff', name: 'Purple' },
    equityScale: 1.3,
    blurb: 'Solid, aggressive pros. They adapt fast and never tilt.',
    mix: { gto: 0.7, lag: 0.3 },
    shift: {
      noise: { scale: 0.6 }, adapt: { toward: 0.95, by: 0.5 }, discipline: { toward: 0.95, by: 0.6 },
      sizeTell: { scale: 0 },
    },
  },
];

export const DEFAULT_LEVEL_ID = 'beginner';
export const MIN_BUY_IN_BB = 100;   // every level's minimum buy-in, in its big blinds
export const MAX_BUY_IN_BB = 500;   // and its maximum: nobody sits deeper than 500 big blinds
export const BOT_STACK_BB = 1000;   // bots sit with 1,000 big blinds (1,000,000 at Beginner)

export function levelById(id) {
  return BOT_LEVELS.find(l => l.id === id) || BOT_LEVELS.find(l => l.id === DEFAULT_LEVEL_ID);
}

// 1 for the first level, 5 for the last.
export function levelRank(id) {
  return BOT_LEVELS.indexOf(levelById(id)) + 1;
}

export function minBuyIn(level) {
  return MIN_BUY_IN_BB * level.bb;
}

export function maxBuyIn(level) {
  return MAX_BUY_IN_BB * level.bb;
}

// A level is open when the bank covers its minimum buy-in.
export function levelUnlocked(level, bank) {
  return bank >= minBuyIn(level);
}

// The level to show at the setup screen: the wanted one when the bank covers it,
// otherwise the highest level the bank can afford (the first level when none).
export function playableLevelId(wantedId, bank) {
  const wanted = levelById(wantedId);
  if (levelUnlocked(wanted, bank)) return wanted.id;
  const open = BOT_LEVELS.filter(l => levelUnlocked(l, bank));
  return (open[open.length - 1] || BOT_LEVELS[0]).id;
}

// Buying back in after you bust at a cash table (you keep your seat and the
// bots keep theirs). The amount comes from the bank's reserve, between the
// table minimum (100 BB) and the table maximum (500 BB, or the reserve when
// that's less). `want` is the amount to start on (your first buy-in): it is
// clamped into that range. canBuy is false when the reserve can't cover the
// minimum; then top is the reserve and the player can only leave or get chips.
//   reserve  chips in the bank that aren't at the table
//   bigBlind the table's big blind
//   tableMax the most anyone may sit with (Infinity for no cap)
export function buyBackRange(reserve, bigBlind, tableMax = MAX_BUY_IN_BB * bigBlind, want = MIN_BUY_IN_BB * bigBlind) {
  const bank = Math.max(0, Math.floor(Number(reserve) || 0));
  const min = MIN_BUY_IN_BB * bigBlind;
  const top = Math.min(bank, tableMax);
  const canBuy = top >= min;
  const start = canBuy ? Math.max(min, Math.min(Math.floor(Number(want) || min), top)) : 0;
  return { min, top, canBuy, start, short: canBuy ? 0 : min - bank };
}

// Apply a level's shift to one trait value.
export function shiftTrait(value, rule) {
  if (rule == null) return value;
  if (typeof rule === 'number') return value + rule;
  let v = value;
  if (rule.scale != null) v *= rule.scale;
  if (rule.add != null) v += rule.add;
  if (rule.toward != null) v += (rule.toward - v) * (rule.by ?? 1);
  return v;
}
