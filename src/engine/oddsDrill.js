// Quick drills on the maths of a call (Review → Drills):
//   price:  "The pot is 10 BB and they bet 5. What equity do you need?"
//   equity: "Your hand against theirs on this board: about how much equity?"
//   call:   "They show you top pair and bet. Is your call profitable?"
// Every question comes from an rng, so a seed gives the same question. Pure JS.
import { calcEquity, potOdds } from './oddsCalculator.js';
import { RANKS, SUITS } from './handEvaluator.js';

const pick = (rng, list) => list[Math.floor(rng() * list.length)];
const r1 = x => Math.round(x * 10) / 10;
const pctRound = x => Math.round(x * 100);

function deck() { return RANKS.flatMap(r => SUITS.map(s => ({ rank: r, suit: s }))); }
function draw(rng, used, n) {
  const free = deck().filter(c => !used.some(u => u.rank === c.rank && u.suit === c.suit));
  const out = [];
  for (let i = 0; i < n; i++) out.push(free.splice(Math.floor(rng() * free.length), 1)[0]);
  return out;
}

// What a call needs: call / (pot after the bet + call).
export function needFor(potBefore, bet) { return potOdds(potBefore + bet, bet).need; }

export function priceQuestion(rng = Math.random) {
  const pot = pick(rng, [4, 6, 8, 10, 12, 16, 20]);
  const frac = pick(rng, [1 / 3, 1 / 2, 2 / 3, 3 / 4, 1, 1.5]);
  const bet = r1(pot * frac);
  const need = pctRound(needFor(pot, bet));
  // Common slips: bet / pot, bet / (pot + bet).
  const wrong = [pctRound(bet / pot), pctRound(bet / (pot + bet)), need + pick(rng, [-12, -8, 8, 12])]
    .map(x => Math.max(5, Math.min(95, x))).filter(x => x !== need);
  const options = [...new Set([need, ...wrong])].slice(0, 4).sort((a, b) => a - b);
  while (options.length < 4) { const x = Math.max(5, Math.min(95, need + (options.length * 7) - 10)); if (!options.includes(x)) options.push(x); else options.push(x + 3); }
  return {
    kind: 'price', pot, bet, need,
    text: `The pot is ${pot} BB. They bet ${bet} BB. What equity do you need to call?`,
    options: options.map(x => ({ id: String(x), label: `${x}%` })),
    answer: String(need),
    explain: `Calling ${bet} BB wins a pot of ${r1(pot + bet + bet)} BB with your call, so you need ${bet} / ${r1(pot + bet + bet)} = ${need}%.`,
  };
}

export const EQUITY_BUCKETS = [
  { id: '0', label: 'Under 20%', lo: 0, hi: 0.2 },
  { id: '20', label: '20 to 40%', lo: 0.2, hi: 0.4 },
  { id: '40', label: '40 to 60%', lo: 0.4, hi: 0.6 },
  { id: '60', label: '60 to 80%', lo: 0.6, hi: 0.8 },
  { id: '80', label: 'Over 80%', lo: 0.8, hi: 1.01 },
];
export const bucketOf = (eq) => EQUITY_BUCKETS.find(b => eq >= b.lo && eq < b.hi)?.id ?? '80';

// A flop or turn, your two cards and theirs (top pair or better on this board
// half the time, a random hand otherwise), and your exact equity.
function deal(rng) {
  // Hands that are already dead or locked make dull questions: deal again.
  let d = dealOnce(rng);
  for (let i = 0; i < 6 && (d.equity < 0.03 || d.equity > 0.97); i++) d = dealOnce(rng);
  return d;
}
function dealOnce(rng) {
  const street = rng() < 0.5 ? 'flop' : 'turn';
  const board = draw(rng, [], street === 'flop' ? 3 : 4);
  const hero = draw(rng, board, 2);
  let them;
  if (rng() < 0.6) {
    // Top pair: one of the board's top rank plus a random card.
    const top = [...board].sort((a, b) => RANKS.indexOf(b.rank) - RANKS.indexOf(a.rank))[0];
    const pair = deck().find(c => c.rank === top.rank && ![...board, ...hero].some(u => u.rank === c.rank && u.suit === c.suit));
    them = pair ? [pair, ...draw(rng, [...board, ...hero, pair], 1)] : draw(rng, [...board, ...hero], 2);
  } else them = draw(rng, [...board, ...hero], 2);
  const res = calcEquity({ players: [hero, them], board, samples: 6000, rng });
  return { street, board, hero, them, equity: res.players?.[0]?.equity ?? 0 };
}

export function equityQuestion(rng = Math.random) {
  const d = deal(rng);
  return {
    kind: 'equity', ...d,
    text: 'About how much equity does your hand have against theirs?',
    options: EQUITY_BUCKETS.map(b => ({ id: b.id, label: b.label })),
    answer: bucketOf(d.equity),
    explain: `With every ${d.street === 'flop' ? 'turn and river' : 'river'} card counted, you have ${pctRound(d.equity)}%.`,
  };
}

export function callQuestion(rng = Math.random) {
  const d = deal(rng);
  const pot = pick(rng, [6, 8, 10, 12, 16]);
  const bet = r1(pot * pick(rng, [1 / 3, 1 / 2, 2 / 3, 1]));
  const need = needFor(pot, bet);
  const good = d.equity > need;
  return {
    kind: 'call', ...d, pot, bet, need: pctRound(need),
    text: `The pot is ${pot} BB and they bet ${bet} BB, showing you their hand. Is calling profitable?`,
    options: [{ id: 'call', label: 'Call' }, { id: 'fold', label: 'Fold' }],
    answer: good ? 'call' : 'fold',
    explain: `You have ${pctRound(d.equity)}% and the price needs ${pctRound(need)}%, so ${good ? 'calling wins chips in the long run' : 'calling loses chips in the long run'}. (Counting only this bet: no later betting.)`,
  };
}

export const DRILLS = [
  { id: 'price', label: 'Pot odds', make: priceQuestion },
  { id: 'equity', label: 'Equity', make: equityQuestion },
  { id: 'call', label: 'Call or fold', make: callQuestion },
];
