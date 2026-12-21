/**
 * sim-bots.mjs — plays bot-only hands and prints each style's stats.
 *   node scripts/dev/sim-bots.mjs [hands] [seed]
 * vpip = hands played, pfr = hands raised preflop, af = postflop bets+raises per call.
 */
import { simulate, styleStats } from '../../src/engine/botBrain/simTable.js';

const hands = +(process.argv[2] || 600), seed = +(process.argv[3] || 7);
const t = Date.now();
const res = simulate({ players: ['gto', 'callingStation', 'nit', 'maniac', 'lag', 'tilting'].map(style => ({ style, id: style })), hands, seed });
console.log(`${hands} hands in ${((Date.now() - t) / 1000).toFixed(1)}s, problems: ${res.problems.length}`);
res.problems.slice(0, 5).forEach(p => console.log('  ' + p));
console.table(styleStats(res).map(r => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, typeof v === 'number' && !Number.isInteger(v) ? +v.toFixed(2) : v]))));
