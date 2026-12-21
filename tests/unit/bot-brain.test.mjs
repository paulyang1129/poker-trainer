// Bot brain: decisions in typical spots, by style. Every spot is run many times
// with fixed seeds, so the frequencies below are exact and repeatable.
// Run: node tests/unit/bot-brain.test.mjs
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { freq, spot, cards } from './lib/bot-spots.mjs';
import { createBrain, decideBotAction, brainAfterHand, createReads, seededRng } from '../../src/engine/botBrain/index.js';
import { cardId, scoreIds } from '../../src/engine/botBrain/cards.js';
import { readHand } from '../../src/engine/botBrain/handRead.js';
import { effectiveTraits } from '../../src/engine/botBrain/profile.js';
import { compareHands } from '../../src/engine/gtoLogic.js';
import { runBotTurns } from '../../src/engine/bettingRound.js';
import { createTableDecider, recordToHistory, finishHandForBrains } from '../../src/engine/botBrain/tableBots.js';

const G = s => `\x1b[32m${s}\x1b[0m`, R = s => `\x1b[31m${s}\x1b[0m`;
let passed = 0, failed = 0;
function check(label, ok, detail = '') {
  if (ok) { passed++; console.log(G('  ✓ ') + label); }
  else { failed++; console.log(R('  ✗ ') + label + (detail ? `\n      ${detail}` : '')); }
}
const STYLES = ['gto', 'callingStation', 'nit', 'maniac', 'lag', 'tilting'];
const pct = x => (x * 100).toFixed(0) + '%';

// ── Portability: no browser APIs anywhere in the brain ──────────────────────
console.log('\nportability');
const brainDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../src/engine/botBrain');
for (const f of readdirSync(brainDir).filter(f => f.endsWith('.js'))) {
  const code = readFileSync(path.join(brainDir, f), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
  check(`${f} uses no window, document, localStorage or Math.random`, !/window\.|document\.|localStorage|Math\.random\(\)/.test(code.replace('defaultRng = () => Math.random()', '')));
}

// ── Fast evaluator agrees with the game's showdown ──────────────────────────
console.log('\nevaluator');
{
  const rng = seededRng(42);
  const deck = ['s', 'h', 'd', 'c'].flatMap(suit => ['2','3','4','5','6','7','8','9','T','J','Q','K','A'].map(rank => ({ rank, suit })));
  let mismatches = 0;
  for (let i = 0; i < 3000; i++) {
    const d = [...deck];
    for (let k = d.length - 1; k > 0; k--) { const j = Math.floor(rng() * (k + 1)); [d[k], d[j]] = [d[j], d[k]]; }
    const board = d.slice(0, 5), a = [...d.slice(5, 7), ...board], b = [...d.slice(7, 9), ...board];
    const sa = scoreIds(a.map(cardId)), sb = scoreIds(b.map(cardId));
    const mine = sa > sb ? 'win' : sa < sb ? 'lose' : 'split';
    if (mine !== compareHands(a, b)) mismatches++;
  }
  check('3,000 random showdowns: same winner as compareHands', mismatches === 0, `${mismatches} mismatches`);
}

// ── Hand reading ────────────────────────────────────────────────────────────
console.log('\nhand reading');
const rh = (h, b) => readHand(cards(h).map(cardId), cards(b).map(cardId));
check('AK on K72: top pair, good kicker, strong', rh('AhKd', 'Kc7s2h').pair === 'top' && rh('AhKd', 'Kc7s2h').bucket === 'strong');
check('76 on KK2: pair only on the board is air', rh('7c6c', 'KdKs2h').bucket === 'air');
check('22 on K27: set is a monster', rh('2c2d', 'Kc2s7h').bucket === 'monster');
check('T9h on Jh8h2c: combo draw, 15 outs', rh('Th9h', 'Jh8h2c').bucket === 'draw' && rh('Th9h', 'Jh8h2c').outs === 15);
check('AA on K72: overpair', rh('AsAd', 'Kc7s2h').pair === 'over');
check('A5 on 4-flush board without the suit: no flush draw', !rh('Ac5d', 'Kh8h2h9h').flushDraw);

// ── Determinism ─────────────────────────────────────────────────────────────
console.log('\nseeded randomness');
{
  const sit = spot({ street: 'flop', hole: 'AhJc', board: '8s5d2c', pot: 5500, position: 'BTN', inPosition: true,
    history: [{ street: 'preflop', id: 'me', action: 'raise', total: 2500 }, { street: 'preflop', id: 'hero', action: 'call', total: 2500 }] });
  const run = () => Array.from({ length: 20 }, (_, i) => decideBotAction(sit, createBrain('lag', seededRng(i)), createReads(), seededRng(100 + i)).action).join(',');
  check('same seeds → same 20 decisions', run() === run());
}

// ── Preflop ─────────────────────────────────────────────────────────────────
console.log('\npreflop');
const blinds = [{ street: 'preflop', id: 'sb', action: 'post', total: 500 }, { street: 'preflop', id: 'hero', action: 'post', total: 1000 }];
for (const s of STYLES) {
  const f = freq(s, () => spot({ hole: '7c2d', position: 'UTG', history: blinds }), 120);
  check(`${s}: folds 7-2 offsuit under the gun (${pct(f.fold)})`, f.fold >= 0.97);
}
for (const s of STYLES) {
  const f = freq(s, () => spot({ hole: 'AcAd', position: 'UTG', history: blinds }), 120);
  check(`${s}: never folds aces unopened (raise ${pct(f.raise)}, limp ${pct(f.call)})`, f.fold <= 0.02 && f.raise >= (s === 'callingStation' ? 0.3 : 0.9));
}
{
  // Old bots limped every hand they didn't open. Now only passive players limp.
  const limp = s => freq(s, i => spot({ hole: ['Jc8d', 'Ts7s', '9c6c', 'Kd4s', 'Qh7h'][i % 5], position: 'MP', history: blinds }), 150).call;
  const st = limp('callingStation'), g = limp('gto');
  check(`calling station limps more than GTO (${pct(st)} vs ${pct(g)})`, st > g + 0.15 && g <= 0.05);
}
{
  const open = s => freq(s, () => spot({ hole: 'Kc9d', position: 'BTN', history: blinds }), 150).raise;
  const n = open('nit'), g = open('gto'), m = open('maniac');
  check(`K9o on the button: nit ${pct(n)} < GTO ${pct(g)} < maniac ${pct(m)}`, n < g && g < m && n < 0.15 && m > 0.75);
}
const coOpen = [...blinds.map(h => ({ ...h, id: h.id === 'hero' ? 'bbx' : h.id })), { street: 'preflop', id: 'hero', action: 'raise', total: 2500 }];
const vsOpen = hole => spot({ hole, position: 'BB', streetBet: 1000, tableBet: 2500, pot: 4000, raiseCount: 1, history: coOpen,
  opponents: [{ id: 'hero', stack: 97500, streetBet: 2500, position: 'CO' }] });
for (const s of STYLES) {
  const f = freq(s, () => vsOpen('AsAh'), 100);
  check(`${s}: aces in the big blind never fold to an open (3-bet ${pct(f.raise)})`, f.fold === 0 && f.raise >= (s === 'callingStation' ? 0.5 : 0.85));
}
{
  const f = s => freq(s, () => vsOpen('Js4d'), 150).call;
  check(`J4o vs an open: station calls ${pct(f('callingStation'))}, nit ${pct(f('nit'))}`, f('callingStation') > 0.1 && f('nit') === 0);
}
{
  // Facing a 3-bet after opening: nit folds A5s, maniac sometimes fights back.
  const hist = [...blinds, { street: 'preflop', id: 'me', action: 'raise', total: 2500 }, { street: 'preflop', id: 'hero', action: 'raise', total: 9000 }];
  const s3 = hole => ({ hole, position: 'CO', streetBet: 2500, tableBet: 9000, pot: 12000, raiseCount: 2, history: hist,
    opponents: [{ id: 'hero', stack: 91000, streetBet: 9000, position: 'BTN' }] });
  const nit = freq('nit', () => spot(s3('As5s')), 150), man = freq('maniac', () => spot(s3('As5s')), 150);
  check(`A5s facing a 3-bet: nit folds ${pct(nit.fold)}, maniac continues ${pct(1 - man.fold)}`, nit.fold >= 0.9 && 1 - man.fold > 1 - nit.fold);
  const kk = freq('gto', () => spot(s3('KsKd')), 150);
  check(`KK facing a 3-bet: GTO never folds (4-bet ${pct(kk.raise)})`, kk.fold === 0 && kk.raise > 0.3);
}
{
  const f = freq('gto', () => spot({ hole: 'Ad9c', position: 'BTN', stack: 8000, history: blinds }), 150);
  check(`8 big blinds on the button with A9o: GTO shoves (${pct(f.raise)})`, f.raise >= 0.9);
}

// ── After the flop ──────────────────────────────────────────────────────────
console.log('\nafter the flop');
const riverHist = [{ street: 'flop', id: 'hero', action: 'bet', total: 2000 }, { street: 'flop', id: 'me', action: 'call', total: 2000 }, { street: 'river', id: 'hero', action: 'bet', total: 10000 }];
const riverBet = hole => spot({ street: 'river', hole, board: 'KcQsJd4d2c', pot: 20000, tableBet: 10000, raiseCount: 1, position: 'BB', history: riverHist,
  opponents: [{ id: 'hero', stack: 80000, streetBet: 10000, position: 'BTN' }] });
for (const s of STYLES) {
  const f = freq(s, () => riverBet('AhTh'), 80);
  check(`${s}: never folds the nut straight on the river`, f.fold === 0);
}
for (const s of STYLES) {
  const f = freq(s, () => riverBet('5h3h'), 80);
  check(`${s}: folds 5-high to a pot-size river bet (${pct(f.fold)})`, f.fold >= 0.9);
}
{
  const f = s => freq(s, () => riverBet('Qh8h'), 150);
  const st = f('callingStation'), g = f('gto'), n = f('nit');
  check(`second pair vs a pot-size river bet: station calls ${pct(st.call)} > GTO ${pct(g.call)} > nit ${pct(n.call)}`, st.call > g.call && g.call > n.call && st.call > 0.6);
}
const callHist = [{ street: 'preflop', id: 'hero', action: 'raise', total: 2500 }, { street: 'preflop', id: 'me', action: 'call', total: 2500 }];
const cbet = [...callHist, { street: 'flop', id: 'me', action: 'check', total: 0 }, { street: 'flop', id: 'hero', action: 'bet', total: 2000 }];
const facingCbet = hole => spot({ street: 'flop', hole, board: 'Kh7s2c', pot: 7500, tableBet: 2000, raiseCount: 1, position: 'BB', inPosition: false,
  history: cbet, opponents: [{ id: 'hero', stack: 95500, streetBet: 2000, position: 'BTN' }] });
{
  const f = s => freq(s, () => facingCbet('7c7d'), 150);
  const g = f('gto'), n = f('nit'), m = f('maniac');
  check(`set facing a c-bet: GTO mixes call ${pct(g.call)} / raise ${pct(g.raise)}`, g.call > 0.1 && g.raise > 0.4 && g.fold === 0);
  check(`set facing a c-bet: nit slowplays more than maniac (${pct(n.call)} vs ${pct(m.call)})`, n.call > m.call);
}
{
  const f = freq('gto', () => spot({ street: 'flop', hole: '7c7d', board: 'Kh7s2c', pot: 5500, position: 'BB', inPosition: false, history: callHist }), 150);
  check(`set first to act on a dry flop: sometimes checks to trap (${pct(f.check)})`, f.check > 0.1 && f.check < 0.6);
}
{
  const air = s => freq(s, () => facingCbet('Qd4h'), 150).fold;
  // A small c-bet (2,000 into 5,500) gets defended wide, even by good players.
  const g = air('gto'), st = air('callingStation'), n = air('nit');
  check(`Q-high facing a small c-bet: nit folds ${pct(n)} > GTO ${pct(g)} > station ${pct(st)}`, n > g && g > st && g > 0.4);
}
{
  const fd = s => freq(s, () => spot({ street: 'flop', hole: 'Ah5h', board: 'Kh8h2c', pot: 7500, tableBet: 2000, raiseCount: 1, position: 'BB', inPosition: false,
    history: cbet, opponents: [{ id: 'hero', stack: 95500, streetBet: 2000, position: 'BTN' }] }), 150);
  const g = fd('gto'), st = fd('callingStation');
  check(`nut flush draw facing a c-bet: GTO never folds, mixes call ${pct(g.call)} / raise ${pct(g.raise)}`, g.fold === 0 && g.call > 0.2 && g.raise > 0.2);
  check(`nut flush draw: station raises less than GTO (${pct(st.raise)})`, st.raise < g.raise);
}
const missed = [{ street: 'preflop', id: 'me', action: 'raise', total: 2500 }, { street: 'preflop', id: 'hero', action: 'call', total: 2500 },
  { street: 'flop', id: 'hero', action: 'check', total: 0 }, { street: 'flop', id: 'me', action: 'bet', total: 3000 }, { street: 'flop', id: 'hero', action: 'call', total: 3000 },
  { street: 'turn', id: 'hero', action: 'check', total: 0 }, { street: 'turn', id: 'me', action: 'check', total: 0 }, { street: 'river', id: 'hero', action: 'check', total: 0 }];
const riverBluff = s => freq(s, () => spot({ street: 'river', hole: 'Ah5h', board: 'Kh8h2c9s3d', pot: 15000, position: 'BTN', inPosition: true, history: missed,
  opponents: [{ id: 'hero', stack: 91500, streetBet: 0, position: 'BB' }] }), 150).raise;
{
  const st = riverBluff('callingStation'), n = riverBluff('nit'), g = riverBluff('gto'), m = riverBluff('maniac');
  check(`missed flush draw on the river: station ${pct(st)} ≤ nit ${pct(n)} < GTO ${pct(g)} < maniac ${pct(m)}`, st <= n + 0.02 && n < g && g < m && st < 0.1 && g > 0.15 && g < 0.6);
}
{
  // Bet sizes are legal and look human (multiples of half a big blind).
  const f = freq('lag', () => spot({ street: 'flop', hole: 'AhKd', board: 'Kc7s2h', pot: 5500, position: 'BTN', inPosition: true,
    history: [{ street: 'preflop', id: 'me', action: 'raise', total: 2500 }, { street: 'preflop', id: 'hero', action: 'call', total: 2500 }, { street: 'flop', id: 'hero', action: 'check', total: 0 }] }), 150);
  check(`bets are multiples of 500 and at least the minimum (${new Set(f.targets).size} sizes used)`, f.targets.every(t => t % 500 === 0 && t >= 1000) && new Set(f.targets).size >= 2);
}

// ── Reads: adapting to how the human plays ──────────────────────────────────
console.log('\nreads');
{
  const folder = createReads(), caller = createReads();
  folder.players.hero = { hands: 300, vpip: 90, pfr: 50, threeBetOpp: 0, threeBet: 0, postAggr: 30, postCalls: 20, facedBet: 150, foldedToBet: 130, riverBets: 5, bluffsShown: 0, valueShown: 3 };
  caller.players.hero = { hands: 300, vpip: 150, pfr: 20, threeBetOpp: 0, threeBet: 0, postAggr: 20, postCalls: 150, facedBet: 150, foldedToBet: 10, riverBets: 5, bluffsShown: 0, valueShown: 3 };
  const sit = () => spot({ street: 'flop', hole: 'Qd4h', board: '9s6c2d', pot: 5500, position: 'BTN', inPosition: true,
    history: [{ street: 'preflop', id: 'me', action: 'raise', total: 2500 }, { street: 'preflop', id: 'hero', action: 'call', total: 2500 }, { street: 'flop', id: 'hero', action: 'check', total: 0 }] });
  const vsFolder = freq('gto', sit, 200, { reads: folder }).raise, vsCaller = freq('gto', sit, 200, { reads: caller }).raise;
  check(`GTO bluffs more into someone who folds a lot (${pct(vsFolder)}) than into a caller (${pct(vsCaller)})`, vsFolder > vsCaller + 0.15);
  const stFolder = freq('callingStation', sit, 200, { reads: folder }).raise, stCaller = freq('callingStation', sit, 200, { reads: caller }).raise;
  check(`the calling station barely adapts (${pct(stFolder)} vs ${pct(stCaller)})`, Math.abs(stFolder - stCaller) < vsFolder - vsCaller);
  // Someone caught bluffing gets called lighter.
  const bluffer = createReads();
  bluffer.players.hero = { hands: 300, vpip: 90, pfr: 60, threeBetOpp: 0, threeBet: 0, postAggr: 120, postCalls: 30, facedBet: 50, foldedToBet: 20, riverBets: 40, bluffsShown: 12, valueShown: 3 };
  const light = freq('gto', () => riverBet('Qh8h'), 200, { reads: bluffer }).call, normal = freq('gto', () => riverBet('Qh8h'), 200).call;
  check(`GTO calls second pair more against a known bluffer (${pct(light)} vs ${pct(normal)})`, light > normal + 0.1);
}

// ── Mood ────────────────────────────────────────────────────────────────────
console.log('\ntilt');
{
  const t = createBrain('tilting', seededRng(3)), g = createBrain('gto', seededRng(3));
  const loss = { net: -60000, stackBefore: 100000, bigBlind: 1000, lostAsFavorite: true };
  const t1 = brainAfterHand(t, loss), g1 = brainAfterHand(g, loss);
  check(`a big bad beat tilts the tilting bot (${t1.mood.tilt.toFixed(2)}) far more than GTO (${g1.mood.tilt.toFixed(2)})`, t1.mood.tilt > 0.6 && g1.mood.tilt < 0.3);
  const loose = effectiveTraits(t1.traits, t1.mood).vpip, calm = effectiveTraits(t.traits, t.mood).vpip;
  check(`on tilt it plays more hands (${pct(loose)} vs ${pct(calm)})`, loose > calm + 0.1);
  let m = t1;
  for (let i = 0; i < 12; i++) m = brainAfterHand(m, { net: 0, stackBefore: 40000, bigBlind: 1000 });
  check(`tilt fades over the next hands (${m.mood.tilt.toFixed(2)} after 12)`, m.mood.tilt < 0.15);
}
{
  const brains = Array.from({ length: 8 }, (_, i) => createBrain('lag', seededRng(i)));
  const vp = brains.map(b => b.traits.vpip);
  check(`bots of one style differ from each other (LAG vpip ${pct(Math.min(...vp))}–${pct(Math.max(...vp))})`, Math.max(...vp) - Math.min(...vp) > 0.03);
}

// ── Wiring into Bot Practice's betting loop ─────────────────────────────────
console.log('\nBot Practice wiring');
{
  const hist = recordToHistory([
    { actor: '0', action: 'blind', amount: 500, street: 'preflop' }, { actor: '1', action: 'blind', amount: 1000, street: 'preflop' },
    { actor: 'player', action: 'raise', amount: 3000, street: 'preflop' }, { actor: '0', action: 'call', amount: 2500, street: 'preflop' },
    { actor: 'player', action: 'bet', amount: 2000, street: 'flop' },
  ]);
  check('hand-record actions become running totals per street', JSON.stringify(hist.map(h => [h.id, h.action, h.total])) ===
    JSON.stringify([['0', 'post', 500], ['1', 'post', 1000], ['player', 'raise', 3000], ['0', 'call', 3000], ['player', 'bet', 2000]]));

  // Five bots + an absent player play one preflop walk through runBotTurns.
  const rng = seededRng(9);
  const deck = cards('AhKdQcJs9h9d7c2s5h5dTcTh');
  const positions = ['SB', 'BB', 'UTG', 'MP', 'CO'];
  const bots = positions.map((p, i) => ({ id: i, name: 'B' + i, chips: 100000 - (i === 0 ? 500 : i === 1 ? 1000 : 0), streetBet: i === 0 ? 500 : i === 1 ? 1000 : 0,
    folded: false, holeCards: deck.slice(i * 2, i * 2 + 2), position: p, brain: createBrain(['gto', 'lag', 'nit', 'maniac', 'callingStation'][i], seededRng(i)) }));
  const recordActions = [{ actor: '0', action: 'blind', amount: 500, street: 'preflop' }, { actor: '1', action: 'blind', amount: 1000, street: 'preflop' }];
  const decide = createTableDecider({ street: 'preflop', board: [], bigBlind: 1000, bots, player: { chips: 0, folded: true, inHand: false, position: 'BTN' }, recordActions, reads: createReads(), rng, iterations: 60 });
  const r = runBotTurns({ bots, startSeat: 3, pending: new Set([1, 2, 3, 4, 5]), tableBet: 1000, raiseCount: 0, raiseCap: 4, heroCanAct: false, decide, pot: 1500 });
  const live = r.bots.filter(b => !b.folded);
  const total = r.bots.reduce((s, b) => s + b.chips + b.streetBet, 0);
  check(`a preflop walk with brains finishes (${r.events.length} actions, ${live.length} players left)`, r.pending.size === 0 && r.events.length >= 3);
  check('chips are conserved through the walk', total === 500000);
  check('everyone still in has matched the bet', live.every(b => b.streetBet === r.tableBet || b.chips === 0));

  const reads = createReads();
  const after = finishHandForBrains({ bots: r.bots.map(b => ({ ...b, handStartChips: 100000, chips: b.chips })), record: { actions: recordActions, board: [] }, reads, bigBlind: 1000, playerDealt: false });
  check('hand end updates every bot\'s brain and the table reads', after.every(b => b.brain.mood.handsPlayed === 1) && reads.players['0'].hands === 1);
}

// ── Blended bots (what the game deals) ──────────────────────────────────────
console.log('\nblended bots');
{
  const rng = seededRng(77);
  const brains = Array.from({ length: 40 }, () => createBrain(undefined, rng));
  const mains = new Set(brains.map(b => Object.keys(b.blendOf)[0]));
  const vp = brains.map(b => b.traits.vpip), ag = brains.map(b => b.traits.aggression);
  check(`every dealt bot is a blend of two player types (${mains.size} different main types in 40 bots)`, brains.every(b => b.styleId === 'blend' && Object.keys(b.blendOf).length === 2) && mains.size >= 5);
  check(`blends spread out: vpip ${pct(Math.min(...vp))}–${pct(Math.max(...vp))}, aggression ${pct(Math.min(...ag))}–${pct(Math.max(...ag))}`, Math.max(...vp) - Math.min(...vp) > 0.2 && Math.max(...ag) - Math.min(...ag) > 0.35);
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
