// Bot soak: thousands of bot-only hands through the real betting loop, side
// pots and showdown (src/engine/botBrain/simTable.js). Checks that chips are
// conserved and stacks never go negative, that each style's long-run stats
// land where a player of that type would, and that bots adapt to a human who
// folds too much. Seeded, so the numbers are the same every run.
// Run: node tests/unit/bot-soak.test.mjs
import { simulate, styleStats } from '../../src/engine/botBrain/simTable.js';
import { readHand } from '../../src/engine/botBrain/handRead.js';
import { cardId } from '../../src/engine/botBrain/cards.js';

const G = s => `\x1b[32m${s}\x1b[0m`, R = s => `\x1b[31m${s}\x1b[0m`;
let passed = 0, failed = 0;
function check(label, ok, detail = '') {
  if (ok) { passed++; console.log(G('  ✓ ') + label); }
  else { failed++; console.log(R('  ✗ ') + label + (detail ? `\n      ${detail}` : '')); }
}
const pct = x => (x * 100).toFixed(0) + '%';
const STYLES = ['gto', 'callingStation', 'nit', 'maniac', 'lag', 'tilting'];

// ── Six-handed, every style, three seeds ────────────────────────────────────
console.log('\nsix-handed, 3 × 1,200 hands');
const agg = {};
for (const seed of [11, 22, 33]) {
  const res = simulate({ players: STYLES.map(style => ({ style, id: style })), hands: 1200, seed });
  check(`seed ${seed}: chips conserved, no negative stacks`, res.problems.length === 0, res.problems.slice(0, 3).join('; '));
  for (const r of styleStats(res)) {
    const a = (agg[r.style] = agg[r.style] || { n: 0, vpip: 0, pfr: 0, af: 0, foldToBet: 0, threeBet: 0, tiltMax: 0 });
    a.n++; a.vpip += r.vpip; a.pfr += r.pfr; a.af += r.af; a.foldToBet += r.foldToBet; a.threeBet += r.threeBet;
    a.tiltMax = Math.max(a.tiltMax, r.tiltMax);
  }
}
for (const a of Object.values(agg)) for (const k of ['vpip', 'pfr', 'af', 'foldToBet', 'threeBet']) a[k] /= a.n;
const S = agg;
console.log('  style            vpip  pfr  3bet  af    foldToBet');
for (const s of STYLES) console.log(`  ${s.padEnd(16)} ${pct(S[s].vpip).padStart(4)} ${pct(S[s].pfr).padStart(4)} ${pct(S[s].threeBet).padStart(4)}  ${S[s].af.toFixed(1).padStart(4)}  ${pct(S[s].foldToBet)}`);

check(`nit plays few hands (${pct(S.nit.vpip)}, want 8–20%)`, S.nit.vpip >= 0.08 && S.nit.vpip <= 0.2);
check(`GTO plays a regular's share (${pct(S.gto.vpip)}, want 17–30%) and raises most of them (${pct(S.gto.pfr)})`, S.gto.vpip >= 0.17 && S.gto.vpip <= 0.3 && S.gto.pfr / S.gto.vpip >= 0.55);
check(`LAG is looser than GTO (${pct(S.lag.vpip)}) and 3-bets more (${pct(S.lag.threeBet)} vs ${pct(S.gto.threeBet)})`, S.lag.vpip > S.gto.vpip && S.lag.threeBet > S.gto.threeBet);
check(`maniac plays and raises a lot (${pct(S.maniac.vpip)} / ${pct(S.maniac.pfr)}) and bets far more than it calls (AF ${S.maniac.af.toFixed(1)})`, S.maniac.vpip >= 0.4 && S.maniac.pfr >= 0.28 && S.maniac.af >= 3.5);
check(`calling station plays loose but rarely raises (${pct(S.callingStation.vpip)} / ${pct(S.callingStation.pfr)}), calls more than it bets (AF ${S.callingStation.af.toFixed(1)})`,
  S.callingStation.vpip >= 0.35 && S.callingStation.pfr / S.callingStation.vpip <= 0.4 && S.callingStation.af <= 1);
check(`calling station folds to bets less than the nit (${pct(S.callingStation.foldToBet)} vs ${pct(S.nit.foldToBet)})`, S.callingStation.foldToBet < S.nit.foldToBet - 0.1);
check(`looseness order: nit < GTO < LAG < calling station, maniac`, S.nit.vpip < S.gto.vpip && S.gto.vpip < S.lag.vpip && S.lag.vpip < Math.min(S.callingStation.vpip, S.maniac.vpip));
check(`the tilting bot goes on tilt during a session (peak ${S.tilting.tiltMax.toFixed(2)})`, S.tilting.tiltMax >= 0.5);

// ── Blended bots, as the game deals them ────────────────────────────────────
console.log('\nsix blended bots, 1,500 hands');
{
  const res = simulate({ players: Array.from({ length: 6 }, (_, i) => ({ id: `b${i}` })), hands: 1500, seed: 44 });
  const rows = styleStats(res);
  const vp = rows.map(r => r.vpip);
  check('chips conserved, no negative stacks', res.problems.length === 0, res.problems.slice(0, 3).join('; '));
  check(`blended bots play differently (vpip ${vp.map(pct).join(', ')})`, Math.max(...vp) - Math.min(...vp) > 0.08);
}

// ── Short, uneven stacks: all-ins and side pots ─────────────────────────────
console.log('\nshort and uneven stacks');
for (const [label, players] of [
  ['3-handed', [{ style: 'maniac', chips: 15000 }, { style: 'nit', chips: 40000 }, { style: 'lag', chips: 200000 }]],
  ['heads-up', [{ style: 'gto', chips: 12000 }, { style: 'callingStation', chips: 90000 }]],
  ['5-handed', [{ style: 'maniac', chips: 8000 }, { style: 'tilting', chips: 25000 }, { style: 'gto', chips: 60000 }, { style: 'callingStation', chips: 5000 }, { style: 'lag', chips: 150000 }]],
]) {
  let allIns = 0;
  const res = simulate({ players: players.map((p, i) => ({ ...p, id: `${p.style}${i}` })), hands: 500, seed: 5, startChips: 30000,
    onHand: ({ history }) => { allIns += history.filter(h => h.action === 'all-in').length; } });
  check(`${label}: 500 hands, chips conserved, ${allIns} all-ins`, res.problems.length === 0 && allIns > 20, res.problems.slice(0, 3).join('; '));
}

// ── Adapting to the human ───────────────────────────────────────────────────
console.log('\nadapting to the human');
function airBetRate(heroPolicy, seed) {
  let opp = 0, bets = 0;
  const hero = sit => {
    const toCall = sit.tableBet - (sit.streetBet || 0);
    if (toCall <= 0) return { action: 'check' };
    if (sit.street === 'preflop') return { action: 'call' };
    return { action: heroPolicy === 'folder' ? 'fold' : 'call' };
  };
  simulate({
    players: [{ id: 'hero', style: 'gto', scripted: hero }, ...['gto', 'lag', 'gto', 'lag', 'nit'].map((style, i) => ({ id: `${style}${i}`, style }))],
    hands: 900, seed,
    onHand: ({ h, bots, history, board }) => {
      if (h < 300) return;                     // let the reads build up first
      // Heads-up pots only (bot vs the human), so multiway spots don't blur it.
      const dealt = new Set(history.filter(x => x.street === 'preflop').map(x => x.id));
      const folded = new Set();
      for (const e of history) {
        if (e.action === 'fold') { folded.add(e.id); continue; }
        if (e.id === 'hero' || e.street === 'preflop' || (e.action !== 'check' && e.action !== 'bet')) continue;
        const live = [...dealt].filter(id => !folded.has(id));
        if (live.length !== 2 || !live.includes('hero')) continue;
        const b = bots.find(x => x.id === e.id);
        const vis = e.street === 'flop' ? board.slice(0, 3) : e.street === 'turn' ? board.slice(0, 4) : board;
        if (readHand(b.holeCards.map(cardId), vis.map(cardId)).bucket !== 'air') continue;
        opp++; if (e.action === 'bet') bets++;
      }
    },
  });
  return bets / Math.max(1, opp);
}
{
  const vsFolder = (airBetRate('folder', 7) + airBetRate('folder', 8)) / 2;
  const vsCaller = (airBetRate('caller', 7) + airBetRate('caller', 8)) / 2;
  check(`bots bluff more once they see the human folds to every bet (${pct(vsFolder)} vs ${pct(vsCaller)} against a caller)`, vsFolder > vsCaller * 1.3);
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
