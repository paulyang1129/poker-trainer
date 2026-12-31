// Sit & Go tournaments against the Bots table's bots. Pure rules: no React or
// browser APIs.
//
// How a Sit & Go works here:
// - You and 1–5 bots each pay the same entry from the chip bank (the bots'
//   entries are play money too). The entry is the table level's minimum cash
//   buy-in (100K Beginner, 500K Casual, 2M Regulars, 10M Sharks, 50M Pros), and
//   the level also picks how tough the bots are.
// - Everyone starts with the same tournament stack (SNG_START_STACK). Tournament
//   chips are not bank chips: they only decide who finishes where.
// - The blinds go up every few hands (the speed), so stacks get short: with
//   3,000 chips you start at 60 big blinds, and after a dozen levels everyone is
//   down to push-or-fold depth.
// - There's no rebuy. A player with no chips left is out; the last player with
//   chips wins. Players knocked out in the same hand finish in the order of the
//   chips they started that hand with (more chips = better place), and players
//   who started it level share those places' prizes.
// - Prizes come from the pool (entry × players): winner takes all with 2 or 3
//   players, 65% / 35% for 1st and 2nd with 4 to 6.
import { levelById, minBuyIn } from './botLevels.js';

export const SNG_START_STACK = 3000;

// The blind levels: [small blind, big blind]. After the last one the blinds
// keep doubling.
export const SNG_BLINDS = [
  [25, 50], [50, 100], [75, 150], [100, 200], [150, 300], [200, 400],
  [300, 600], [400, 800], [500, 1000], [600, 1200], [800, 1600],
  [1000, 2000], [1500, 3000], [2000, 4000], [3000, 6000], [5000, 10000],
];

// Antes from this level on (300/600): every player puts one eighth of a big
// blind into the pot before the cards, as in most tournaments' late levels. The
// ante goes straight into the pot (not toward a call), and a stack too short for
// it goes all in.
export const ANTE_FROM_LEVEL = 7;
export const anteFor = (level, bb) => (level >= ANTE_FROM_LEVEL ? Math.round(bb / 8) : 0);

// How many hands each blind level lasts.
export const SNG_SPEEDS = [
  { id: 'regular', name: 'Regular', handsPerLevel: 8, blurb: 'Blinds go up every 8 hands' },
  { id: 'turbo',   name: 'Turbo',   handsPerLevel: 4, blurb: 'Blinds go up every 4 hands' },
];
export const DEFAULT_SNG_SPEED = 'regular';

export function speedById(id) {
  return SNG_SPEEDS.find(s => s.id === id) || SNG_SPEEDS.find(s => s.id === DEFAULT_SNG_SPEED);
}

// The blinds for the next hand after `handsPlayed` hands have been dealt.
// level is 1-based; handsLeft counts this hand (1 = the last hand at these blinds).
export function blindsAt(handsPlayed, speedId) {
  const per = speedById(speedId).handsPerLevel;
  const idx = Math.floor(Math.max(0, handsPlayed) / per);
  let sb, bb;
  if (idx < SNG_BLINDS.length) [sb, bb] = SNG_BLINDS[idx];
  else {
    const [lsb, lbb] = SNG_BLINDS[SNG_BLINDS.length - 1];
    const doubled = 2 ** (idx - SNG_BLINDS.length + 1);
    sb = lsb * doubled; bb = lbb * doubled;
  }
  return { level: idx + 1, sb, bb, ante: anteFor(idx + 1, bb), handsLeft: per - (Math.max(0, handsPlayed) % per) };
}

// The entry for a table level: its minimum cash buy-in (100 big blinds).
export function sngEntry(levelId) {
  return minBuyIn(levelById(levelId));
}

// Share of the prize pool for each paid place, best first.
export function payoutShares(players) {
  return players <= 3 ? [1] : [0.65, 0.35];
}

// Prize for each paid place in chips, best first. The pool is entry × players;
// rounding leftovers go to 1st so the prizes add up to the pool exactly.
export function payouts(entry, players) {
  const pool = entry * players;
  const shares = payoutShares(players);
  const prizes = shares.map(s => Math.floor(pool * s));
  prizes[0] += pool - prizes.reduce((a, b) => a + b, 0);
  return prizes;
}

// Prize for finishing in `place` (1-based); 0 outside the paid places.
export function prizeFor(entry, players, place) {
  return payouts(entry, players)[place - 1] ?? 0;
}

// Places for the players knocked out in one hand.
//   remaining  players in the tournament when the hand was dealt (you included)
//   busted     [{ id, startChips }] the players left with no chips after it
// Returns [{ id, place, tied }] where tied is how many players share the place
// (the best of the places they cover).
export function bustPlaces(remaining, busted) {
  const sorted = [...busted].sort((a, b) => b.startChips - a.startChips);
  // The worst place left is `remaining`; the knocked-out players take the
  // bottom places, the shortest stack the very last.
  let next = remaining - busted.length + 1; // best place among them
  const out = [];
  for (let i = 0; i < sorted.length;) {
    let j = i;
    while (j + 1 < sorted.length && sorted[j + 1].startChips === sorted[i].startChips) j++;
    const tied = j - i + 1;
    for (let k = i; k <= j; k++) out.push({ id: sorted[k].id, place: next, tied });
    next += tied;
    i = j + 1;
  }
  return out;
}

// Prize for a place shared by `tied` players: they split the prizes of the
// places they cover (place .. place + tied - 1).
export function sharedPrize(entry, players, place, tied = 1) {
  let total = 0;
  for (let p = place; p < place + tied; p++) total += prizeFor(entry, players, p);
  return Math.floor(total / tied);
}

// "1st", "2nd", "3rd", "4th"…
export function ordinal(n) {
  const s = ['th', 'st', 'nd', 'rd'];
  const v = n % 100;
  return n + (s[(v - 20) % 10] || s[v] || s[0]);
}

// A new tournament: what the table needs to run it.
export function createSitAndGo({ levelId, speedId = DEFAULT_SNG_SPEED, players }) {
  const entry = sngEntry(levelId);
  return {
    levelId, speedId, players, entry,
    prizes: payouts(entry, players),
    handsPlayed: 0,
    remaining: players,   // players with chips, you included
    out: [],              // [{ id, name, place }] knocked out so far, in order
    finish: null,         // { place, tied, prize } once you're out or have won
  };
}

// After a hand: count it, knock out the players with no chips, and settle your
// finish when you're out or the last one standing.
//   hero   { startChips, chips }       your stack at the deal and now
//   bots   [{ id, name, startChips, chips }] the bots dealt into the hand
export function afterHand(sng, { hero, bots }) {
  if (sng.finish) return sng;
  const busted = bots.filter(b => b.startChips > 0 && b.chips <= 0)
    .map(b => ({ id: String(b.id), name: b.name, startChips: b.startChips }));
  const heroOut = hero.chips <= 0;
  if (heroOut) busted.push({ id: 'player', name: 'You', startChips: hero.startChips });
  const places = bustPlaces(sng.remaining, busted);
  const out = [...sng.out];
  // Worst place first, so the list reads in the order players went out.
  [...places].sort((a, b) => b.place - a.place).forEach(p => {
    if (p.id !== 'player') out.push({ id: p.id, name: busted.find(b => b.id === p.id).name, place: p.place });
  });
  const remaining = sng.remaining - busted.length;
  let finish = null;
  if (heroOut) {
    const mine = places.find(p => p.id === 'player');
    finish = { place: mine.place, tied: mine.tied, prize: sharedPrize(sng.entry, sng.players, mine.place, mine.tied) };
  } else if (remaining <= 1) {
    finish = { place: 1, tied: 1, prize: prizeFor(sng.entry, sng.players, 1) };
  }
  return { ...sng, handsPlayed: sng.handsPlayed + 1, remaining, out, finish };
}

// You leave before the end: you finish in the worst place still open (as if you
// were knocked out now), and collect that place's prize if it pays.
export function leaveSitAndGo(sng) {
  if (sng.finish) return sng;
  const place = sng.remaining;
  return { ...sng, remaining: sng.remaining - 1, finish: { place, tied: 1, prize: prizeFor(sng.entry, sng.players, place), left: true } };
}

// Your record from saved results ([{ place, entry, prize }]): tournaments
// played, won (1st), cashed (any prize) and net chips (prizes less entries).
export function sngRecord(results) {
  const list = Array.isArray(results) ? results : [];
  return {
    played: list.length,
    won: list.filter(r => r.place === 1).length,
    cashed: list.filter(r => r.prize > 0).length,
    net: list.reduce((s, r) => s + (r.prize || 0) - (r.entry || 0), 0),
  };
}
