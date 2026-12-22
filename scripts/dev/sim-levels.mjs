/**
 * sim-levels.mjs — checks that each bot difficulty level beats the one below it.
 *   node scripts/dev/sim-levels.mjs [hands per match] [seeds]
 * Each match seats three bots of a level against three of the next level up
 * (6-max, 100 BB stacks, re-buys) and prints each level's result in big blinds
 * per 100 hands, plus how each level plays (vpip, pfr, aggression, fold to a bet).
 */
import { simulate, styleStats } from '../../src/engine/botBrain/simTable.js';
import { BOT_LEVELS } from '../../src/engine/botLevels.js';

const hands = +(process.argv[2] || 1500), seeds = +(process.argv[3] || 3);
const avg = a => a.reduce((s, x) => s + x, 0) / a.length;

console.log(`\n${hands} hands × ${seeds} seeds per match, 3 v 3`);
for (let i = 0; i + 1 < BOT_LEVELS.length; i++) {
  const lo = BOT_LEVELS[i].id, hi = BOT_LEVELS[i + 1].id;
  const res = { [lo]: [], [hi]: [] };
  for (let seed = 1; seed <= seeds; seed++) {
    const players = [lo, hi, lo, hi, lo, hi].map((level, k) => ({ level, id: `${level}${k}` }));
    const r = simulate({ players, hands, seed: seed * 101 + i });
    for (const row of styleStats(r)) res[row.level].push(row.bbPer100);
  }
  console.log(`${lo.padEnd(9)} ${avg(res[lo]).toFixed(1).padStart(7)} bb/100   vs   ${hi.padEnd(9)} ${avg(res[hi]).toFixed(1).padStart(7)} bb/100`);
}

// How each level plays: six bots of one level at a table.
console.log('\nStyle by level (six of a level together):');
const rows = [];
for (const L of BOT_LEVELS) {
  const r = simulate({ players: Array.from({ length: 6 }, (_, k) => ({ level: L.id, id: `${L.id}${k}` })), hands: Math.round(hands / 2), seed: 9 });
  const s = styleStats(r);
  rows.push({ level: L.id, vpip: avg(s.map(x => x.vpip)), pfr: avg(s.map(x => x.pfr)), af: avg(s.map(x => x.af)), foldToBet: avg(s.map(x => x.foldToBet)) });
}
console.table(rows.map(r => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, typeof v === 'number' ? +v.toFixed(2) : v]))));
