// Unit tests for the Odds tab's maths: src/engine/oddsCalculator.js.
// Run: node tests/unit/odds-calculator.test.mjs
import { calcEquity, potOdds, callEV, checkInputs, dealCount, ratioText, pctText } from '../../src/engine/oddsCalculator.js';

let fails = 0;
const ok = (name, cond, detail = '') => {
  if (cond) console.log(`  ok   ${name}`);
  else { fails++; console.log(`  FAIL ${name} ${detail}`); }
};
const near = (name, got, want, tol) => ok(name, Math.abs(got - want) <= tol, `got ${got.toFixed(4)}, want ${want.toFixed(4)} ±${tol}`);

// 'Ah' -> { rank: 'A', suit: 'h' }; '' or '?' -> null (a random card)
const c = s => (s && s !== '?' ? { rank: s[0], suit: s[1] } : null);
const hand = s => s.split(' ').map(c);

// Seeded random numbers so sampled results are the same every run.
function mulberry32(a) {
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

console.log('odds calculator');

// ── Pot odds ─────────────────────────────────────────────────────────────────
{
  const po = potOdds(150, 50); // 100 in the pot, they bet 50, you call 50
  near('pot odds: call 50 into 150 needs 25%', po.need, 0.25, 1e-9);
  near('pot odds: ratio is 3 to 1', po.ratio, 3, 1e-9);
  ok('pot odds: you win 200 after calling', po.winTotal === 200);
  ok('pot odds: no pot or no call gives nothing', potOdds(0, 50) === null && potOdds(100, 0) === null && potOdds(NaN, 5) === null);
  near('call EV: 40% of 200 minus 50 is +30', callEV(0.4, 150, 50), 30, 1e-9);
  near('call EV: break-even at the price', callEV(0.25, 150, 50), 0, 1e-9);
  ok('ratio text', ratioText(3) === '3 : 1' && ratioText(2.4999) === '2.5 : 1', ratioText(2.4999));
  ok('percent text', pctText(0.4237) === '42.4%' && pctText(0.0001) === '<0.1%' && pctText(0) === '0.0%');
}

// ── Input checks ─────────────────────────────────────────────────────────────
ok('needs your two cards', !checkInputs([hand('Ah ?'), hand('? ?')], []).ok);
ok('the same card twice is refused', !checkInputs([hand('Ah Kh'), hand('Ah 2c')], []).ok);
ok('a duplicate on the board is refused', !checkInputs([hand('Ah Kh'), hand('? ?')], [c('Kh')]).ok);
ok('calcEquity returns the reason', typeof calcEquity({ players: [hand('Ah ?'), hand('? ?')] }).error === 'string');

// ── Exact counts ─────────────────────────────────────────────────────────────
{
  // Turn, both hands known: A♥K♥ vs 9♣9♦ on Q♥ J♥ 2♣ 3♠. You win with any of
  // 9 hearts, 3 more tens, 3 aces and 3 kings = 18 of the 44 river cards.
  const r = calcEquity({ players: [hand('Ah Kh'), hand('9c 9d')], board: hand('Qh Jh 2c 3s') });
  ok('turn, known hands: counted exactly', r.exact && r.deals === 44, `exact=${r.exact} deals=${r.deals}`);
  near('turn, known hands: you win 18 of 44', r.players[0].equity, 18 / 44, 1e-9);
  near('turn, known hands: they win 26 of 44', r.players[1].equity, 26 / 44, 1e-9);
}
{
  // River, board plays for both: a split every time.
  const r = calcEquity({ players: [hand('2c 3d'), hand('4c 5d')], board: hand('As Ks Qs Js Ts') });
  ok('river split: one deal', r.exact && r.deals === 1);
  near('river split: each has half', r.players[0].equity, 0.5, 1e-9);
  near('river split: counted as a tie, not a win', r.players[0].tie, 1, 1e-9);
}
{
  // Flop, both known: 990 run-outs, all counted; equities add up to one.
  const r = calcEquity({ players: [hand('As Ad'), hand('Kc Kd')], board: hand('7h 8h 2c') });
  ok('flop, known hands: 990 run-outs counted', r.exact && r.deals === 990, `deals=${r.deals}`);
  near('flop, known hands: equities add up to 100%', r.players[0].equity + r.players[1].equity, 1, 1e-9);
  // Kings need one of the two kings left on the turn or river (no draws to a
  // flush or straight that beats aces without the board helping both).
  ok('flop, known hands: aces are a big favourite', r.players[0].equity > 0.88 && r.players[0].equity < 0.93, r.players[0].equity);
}
{
  // River against any hand: every one of the 990 hands they could hold is counted.
  const r = calcEquity({ players: [hand('As Ah'), hand('? ?')], board: hand('Ad Ac 7h 8s 2d') });
  ok('river vs any hand: counted exactly', r.exact && r.deals === 990, `deals=${r.deals}`);
  near('river vs any hand: four aces never lose', r.players[0].equity, 1, 1e-9);
}
{
  // Turn against any hand: 46 rivers x 990 hands, still counted exactly.
  const d = dealCount([hand('As Ah'), hand('? ?')], hand('Kd 7c 2h 9s'));
  ok('turn vs any hand: small enough to count', d.exactOk && d.count === 46 * 990, d.count);
  const many = dealCount([hand('As Ah'), hand('? ?'), hand('? ?')], hand('Kd 7c 2h'));
  ok('two random hands on the flop: sampled', !many.exactOk);
}

// ── Sampled (preflop) ────────────────────────────────────────────────────────
{
  // Well-known preflop numbers: AA vs KK is about 82% / 18%.
  const r = calcEquity({ players: [hand('As Ah'), hand('Ks Kh')], samples: 40_000, rng: mulberry32(7) });
  ok('preflop known hands: sampled', !r.exact && r.deals === 40_000);
  near('preflop: aces vs kings about 82%', r.players[0].equity, 0.82, 0.012);
}
{
  // AA against one random hand is about 85%; against four it's about 56%.
  const one = calcEquity({ players: [hand('Ad Ac'), hand('? ?')], samples: 30_000, rng: mulberry32(11) });
  near('preflop: aces vs any hand about 85%', one.players[0].equity, 0.852, 0.012);
  const four = calcEquity({ players: [hand('Ad Ac'), hand('? ?'), hand('? ?'), hand('? ?'), hand('? ?')], samples: 30_000, rng: mulberry32(3) });
  near('preflop: aces vs four hands about 56%', four.players[0].equity, 0.558, 0.015);
  const sum = four.players.reduce((s, p) => s + p.equity, 0);
  near('five players: equities add up to 100%', sum, 1, 1e-9);
}
{
  // One known card of the opponent's: K? against your QQ.
  const r = calcEquity({ players: [hand('Qs Qh'), hand('Kd ?')], samples: 20_000, rng: mulberry32(5) });
  ok('half-known opponent: sampled and sensible', !r.exact && r.players[0].equity > 0.6 && r.players[0].equity < 0.75, r.players[0].equity);
  // No sampled hand may reuse a known card: a run with your cards everywhere
  // would show up as equities that don't add to one.
  near('half-known opponent: equities add up', r.players[0].equity + r.players[1].equity, 1, 1e-9);
}

// ── Speed: the slowest case the screen runs should stay quick ───────────────
{
  const t = Date.now();
  calcEquity({ players: [hand('Ad Ac'), hand('? ?'), hand('? ?'), hand('? ?'), hand('? ?'), hand('? ?')] });
  const ms = Date.now() - t;
  ok(`six players preflop finishes quickly (${ms} ms)`, ms < 2500);
  const t2 = Date.now();
  calcEquity({ players: [hand('Ad Ac'), hand('? ?')], board: hand('Kd 7c 2h 9s') });
  const ms2 = Date.now() - t2;
  ok(`turn vs any hand, exact, finishes quickly (${ms2} ms)`, ms2 < 2500);
}

if (fails) { console.log(`\n${fails} odds calculator test(s) failed`); process.exit(1); }
console.log('\nodds calculator: all passed');
