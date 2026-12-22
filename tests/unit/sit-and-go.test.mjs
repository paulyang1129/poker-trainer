// Unit: Sit & Go tournaments (src/engine/sitAndGo.js): the blind schedule,
// entries and prizes per table level, finishing places when several players
// go out in one hand, leaving early, and whole tournaments played out by the
// bot brains with rising blinds (chips add up, one winner, places settle).
import {
  SNG_START_STACK, SNG_BLINDS, blindsAt, sngEntry, payouts, prizeFor, bustPlaces, sharedPrize,
  createSitAndGo, afterHand, leaveSitAndGo, ordinal, speedById, sngRecord,
} from '../../src/engine/sitAndGo.js';
import { BOT_LEVELS, minBuyIn } from '../../src/engine/botLevels.js';
import { simulate } from '../../src/engine/botBrain/simTable.js';

let pass = 0, fail = 0;
const ok = (cond, name) => { if (cond) { pass++; console.log(`  ok   ${name}`); } else { fail++; console.log(`  FAIL ${name}`); } };

// ── Blinds ──────────────────────────────────────────────────────────────────
ok(SNG_START_STACK / SNG_BLINDS[0][1] === 60, 'everyone starts with 60 big blinds');
ok(blindsAt(0, 'regular').bb === 50 && blindsAt(7, 'regular').bb === 50 && blindsAt(8, 'regular').bb === 100, 'regular: up every 8 hands');
ok(blindsAt(3, 'turbo').bb === 50 && blindsAt(4, 'turbo').bb === 100 && blindsAt(4, 'turbo').level === 2, 'turbo: up every 4 hands');
ok(blindsAt(0, 'regular').handsLeft === 8 && blindsAt(7, 'regular').handsLeft === 1, 'hands left at these blinds');
ok(SNG_BLINDS.every(([sb, bb], i) => sb * 2 === bb && (i === 0 || bb > SNG_BLINDS[i - 1][1])), 'each level: sb is half the bb, and the bb rises');
const past = blindsAt(SNG_BLINDS.length * 8, 'regular');
ok(past.bb === 2 * SNG_BLINDS.at(-1)[1] && past.sb * 2 === past.bb, 'after the last level the blinds keep doubling');
ok(speedById('nope').id === 'regular', 'unknown speed falls back to regular');

// ── Entries and prizes ──────────────────────────────────────────────────────
ok(BOT_LEVELS.every(L => sngEntry(L.id) === minBuyIn(L)), 'entry is each level\'s minimum buy-in');
ok(BOT_LEVELS.map(L => sngEntry(L.id)).join() === '100000,500000,2000000,10000000,50000000', 'entries 100K, 500K, 2M, 10M, 50M');
ok(payouts(100_000, 2).join() === '200000', 'heads-up: winner takes 200K');
ok(payouts(100_000, 3).join() === '300000', '3 players: winner takes all');
ok(payouts(100_000, 4).join() === '260000,140000', '4 players: 65/35');
ok(payouts(100_000, 6).join() === '390000,210000', '6 players: 390K and 210K');
for (const n of [2, 3, 4, 5, 6]) for (const L of BOT_LEVELS) {
  const e = sngEntry(L.id);
  if (payouts(e, n).reduce((a, b) => a + b, 0) !== e * n) ok(false, `prizes add up to the pool (${L.id}, ${n})`);
}
ok(true, 'prizes add up to the pool at every level and size');
ok(prizeFor(100_000, 6, 3) === 0, '3rd of 6 pays nothing');

// ── Places ──────────────────────────────────────────────────────────────────
const two = bustPlaces(6, [{ id: 'a', startChips: 500 }, { id: 'b', startChips: 900 }]);
ok(two.find(p => p.id === 'b').place === 5 && two.find(p => p.id === 'a').place === 6, 'two out in one hand: the bigger stack finishes higher');
const tie = bustPlaces(3, [{ id: 'a', startChips: 700 }, { id: 'player', startChips: 700 }]);
ok(tie.every(p => p.place === 2 && p.tied === 2), 'same starting stacks share the place');
ok(sharedPrize(100_000, 4, 2, 2) === Math.floor((140_000 + 0) / 2), 'a shared place splits those places\' prizes');
ok(ordinal(1) === '1st' && ordinal(2) === '2nd' && ordinal(3) === '3rd' && ordinal(4) === '4th' && ordinal(11) === '11th' && ordinal(22) === '22nd', 'ordinals');

// ── A tournament step by step ───────────────────────────────────────────────
let t = createSitAndGo({ levelId: 'beginner', players: 4 });
ok(t.entry === 100_000 && t.prizes.join() === '260000,140000' && t.remaining === 4, 'new 4-player Sit & Go');
t = afterHand(t, { hero: { startChips: 3000, chips: 3400 }, bots: [
  { id: 0, name: 'Alex', startChips: 3000, chips: 0 }, { id: 1, name: 'Blake', startChips: 3000, chips: 2600 }, { id: 2, name: 'Casey', startChips: 3000, chips: 6000 }] });
ok(t.remaining === 3 && t.out[0].name === 'Alex' && t.out[0].place === 4 && !t.finish && t.handsPlayed === 1, 'a bot goes out in 4th');
t = afterHand(t, { hero: { startChips: 3400, chips: 0 }, bots: [
  { id: 1, name: 'Blake', startChips: 2600, chips: 0 }, { id: 2, name: 'Casey', startChips: 6000, chips: 12000 }] });
ok(t.finish?.place === 2 && t.finish.prize === 140_000 && t.out.at(-1).name === 'Blake' && t.out.at(-1).place === 3, 'you and a shorter bot out together: you take 2nd and 140K');
ok(afterHand(t, { hero: { startChips: 0, chips: 0 }, bots: [] }) === t, 'nothing changes once you have finished');

let w = createSitAndGo({ levelId: 'casual', players: 2 });
w = afterHand(w, { hero: { startChips: 3000, chips: 6000 }, bots: [{ id: 0, name: 'Alex', startChips: 3000, chips: 0 }] });
ok(w.finish?.place === 1 && w.finish.prize === 1_000_000, 'heads-up win at Casual pays 1M');

const l = leaveSitAndGo(createSitAndGo({ levelId: 'beginner', players: 6 }));
ok(l.finish.place === 6 && l.finish.prize === 0 && l.finish.left, 'leaving at the start finishes last with no prize');
let hu = { ...createSitAndGo({ levelId: 'beginner', players: 6 }), remaining: 2 };
ok(leaveSitAndGo(hu).finish.prize === 210_000, 'leaving heads-up takes 2nd prize');

const rec = sngRecord([{ place: 1, entry: 100, prize: 390 }, { place: 3, entry: 100, prize: 0 }, { place: 2, entry: 100, prize: 210 }]);
ok(rec.played === 3 && rec.won === 1 && rec.cashed === 2 && rec.net === 300, 'record: played, won, cashed, net');
ok(sngRecord(null).played === 0, 'no saved results');

// ── Whole tournaments played by the bots ────────────────────────────────────
// p0 stands in for you. Rising blinds, no rebuys: someone has to win.
for (const [seed, n, speed, level] of [[11, 6, 'turbo', 'beginner'], [12, 4, 'regular', 'regulars'], [13, 2, 'turbo', 'pros'], [14, 5, 'turbo', 'sharks']]) {
  let sng = createSitAndGo({ levelId: level, speedId: speed, players: n });
  const res = simulate({
    players: Array.from({ length: n }, () => ({ level })), hands: 2000, seed, iterations: 40,
    startChips: SNG_START_STACK, rebuy: false,
    blindsFor: h => blindsAt(h, speed),
    onHand: ({ bots, stackBefore }) => {
      const live = bots.filter(b => stackBefore[b.id] > 0);
      const hero = live.find(b => b.id === 'p0');
      if (!hero) return;
      sng = afterHand(sng, {
        hero: { startChips: stackBefore.p0, chips: hero.chips },
        bots: live.filter(b => b.id !== 'p0').map(b => ({ id: b.id, name: b.name, startChips: stackBefore[b.id], chips: b.chips })),
      });
    },
  });
  const alive = res.bots.filter(b => b.chips > 0);
  ok(res.problems.length === 0, `seed ${seed}: chips add up every hand (${res.problems[0] ?? 'ok'})`);
  ok(alive.length === 1 && alive[0].chips === n * SNG_START_STACK, `seed ${seed}: one player ends with every chip`);
  ok(!!sng.finish, `seed ${seed}: p0's finish settled (${sng.finish ? ordinal(sng.finish.place) : 'none'} after ${sng.handsPlayed} hands)`);
  ok(sng.finish && (sng.finish.place === 1) === (alive[0].id === 'p0'), `seed ${seed}: 1st only for the last one standing`);
  ok(sng.handsPlayed < 400, `seed ${seed}: over in a reasonable number of hands (${sng.handsPlayed})`);
}

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
