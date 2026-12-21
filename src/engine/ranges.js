// GTO range computation for the 13×13 hand matrix.
// Returns action frequencies for each hand category given the current spot.
import { evaluateBestHand } from './handEvaluator.js';

export const RANKS = ['A','K','Q','J','T','9','8','7','6','5','4','3','2'];
const RV = {'A':14,'K':13,'Q':12,'J':11,'T':10,'9':9,'8':8,'7':7,'6':6,'5':5,'4':4,'3':3,'2':2};

// ── Hand label ────────────────────────────────────────────────────────────────

export function handLabel(i, j) {
  if (i === j) return `${RANKS[i]}${RANKS[i]}`;
  const hi = RANKS[Math.min(i, j)];
  const lo = RANKS[Math.max(i, j)];
  return `${hi}${lo}${i < j ? 's' : 'o'}`;
}

// Returns [rowIdx, colIdx] for the player's hole cards in the 13×13 grid.
export function playerCellIndex(holeCards) {
  if (!holeCards || holeCards.length < 2) return null;
  const [c1, c2] = holeCards;
  const v1 = RV[c1.rank], v2 = RV[c2.rank];
  const hiRank = v1 >= v2 ? c1.rank : c2.rank;
  const loRank = v1 >= v2 ? c2.rank : c1.rank;
  const hiIdx  = RANKS.indexOf(hiRank);
  const loIdx  = RANKS.indexOf(loRank);
  const paired = v1 === v2;
  const suited = c1.suit === c2.suit;
  if (paired) return [hiIdx, hiIdx];
  if (suited)  return [hiIdx, loIdx]; // suited: row=hi, col=lo (i < j)
  return [loIdx, hiIdx];              // offsuit: row=lo, col=hi (i > j)
}

// ── Preflop ranges ────────────────────────────────────────────────────────────

function btnOpenCell(hiV, loV, suited, paired) {
  if (paired) return { action: 'raise' };
  if (suited) {
    if (hiV === 14) return { action: 'raise' };                                          // A2s–AKs
    if (hiV >= 10 && loV >= 10) return { action: 'raise' };                             // Broadway suited
    if (hiV === 13 && loV >= 8) return { action: 'raise' };                             // K8s+
    if (hiV === 12 && loV >= 8) return { action: 'raise' };                             // Q8s+
    if (hiV - loV === 1 && loV >= 6) return { action: 'raise' };                        // 67s+
    if (hiV - loV === 2 && loV >= 5) return { action: 'raise' };                        // 57s+
    if (hiV - loV <= 3 && loV >= 5) return { action: 'mixed', raise: 35, fold: 65 };   // borderline suited gappers
  } else {
    if (hiV === 14 && loV >= 10) return { action: 'raise' };                            // ATo+
    if (hiV === 13 && loV >= 11) return { action: 'raise' };                            // KJo+
    if (hiV === 12 && loV === 11) return { action: 'raise' };                           // QJo
    if (hiV === 14 && loV >= 7) return { action: 'mixed', raise: 38, fold: 62 };       // A7o–A9o
    if (hiV === 13 && loV === 10) return { action: 'mixed', raise: 22, fold: 78 };     // KTo
  }
  return { action: 'fold' };
}

function bbVsBtnCell(hiV, loV, suited, paired) {
  // 3-bet value
  if (paired && hiV >= 12) return { action: 'raise' };
  if (hiV === 14 && loV === 13) return { action: 'raise' };
  if (suited && hiV === 14 && loV === 12) return { action: 'raise' };
  // Bluff 3-bets (A2s–A5s)
  if (suited && hiV === 14 && loV <= 5) return { action: 'mixed', raise: 55, call: 45 };
  // JJ — mixed (3-bet or call)
  if (paired && hiV === 11) return { action: 'mixed', raise: 45, call: 55 };
  if (paired && hiV === 10) return { action: 'mixed', raise: 15, call: 85 };
  // Call range
  if (paired) return { action: 'call' };
  if (suited && hiV === 14 && loV >= 6) return { action: 'call' };
  if (suited && hiV === 13 && loV >= 6) return { action: 'call' };
  if (suited && hiV === 12 && loV >= 6) return { action: 'call' };
  if (suited && hiV - loV <= 2 && loV >= 5) return { action: 'call' };
  if (!suited && hiV === 14 && loV >= 7) return { action: 'call' };
  if (!suited && hiV === 13 && loV >= 8) return { action: 'call' };
  if (!suited && hiV === 12 && loV >= 8) return { action: 'call' };
  if (!suited && hiV >= 10 && loV >= 9) return { action: 'call' };
  return { action: 'fold' };
}

function btnVs3betCell(hiV, loV, suited, paired) {
  if (paired && hiV >= 13) return { action: 'raise' };
  if (hiV === 14 && loV === 13) return { action: 'raise' };
  if (paired && hiV === 12) return { action: 'mixed', raise: 55, call: 45 };
  if (paired && hiV === 11) return { action: 'call' };
  if (paired && hiV === 10) return { action: 'call' };
  if (paired && hiV >= 8)  return { action: 'mixed', call: 65, fold: 35 };
  if (suited && hiV === 14 && loV === 12) return { action: 'mixed', raise: 32, call: 68 };
  if (suited && hiV === 14 && loV === 11) return { action: 'call' };
  if (suited && hiV === 14 && loV === 10) return { action: 'mixed', call: 62, fold: 38 };
  if (!suited && hiV === 14 && loV >= 11) return { action: 'mixed', call: 68, fold: 32 };
  return { action: 'fold' };
}

function bbOptionCell(hiV, loV, suited, paired) {
  // BB has option vs limp — raise premiums, check the rest
  if (paired && hiV >= 10) return { action: 'raise' };
  if (hiV === 14 && loV >= 12) return { action: 'raise' };
  if (suited && hiV === 14) return { action: 'mixed', raise: 40, fold: 60 }; // 'fold' = check here
  if (paired) return { action: 'mixed', raise: 30, fold: 70 };
  return { action: 'fold' }; // fold here = check
}

// ── Board helpers ─────────────────────────────────────────────────────────────

function boardInfo(board) {
  if (!board.length) return { isWet: false, isPaired: false, maxSuit: 0 };
  const sc = {}, vc = {};
  board.forEach(c => { sc[c.suit]=(sc[c.suit]||0)+1; vc[c.rank]=(vc[c.rank]||0)+1; });
  const maxSuit = Math.max(...Object.values(sc));
  const isPaired = Object.values(vc).some(n => n >= 2);
  const vals = [...new Set(board.map(c => RV[c.rank]))].sort((a,b)=>a-b);
  let connected = false;
  for (let i = 0; i <= vals.length - 3; i++) if (vals[i+2]-vals[i] <= 4) { connected=true; break; }
  if (vals.length === 2 && vals[1]-vals[0] <= 2) connected = true;
  return { isWet: maxSuit >= 2 || connected, isPaired, maxSuit };
}

// Pick hole suits that avoid accidental flushes from board suit clumps
function holeSuits(board, suited) {
  const sc = { s:0, h:0, d:0, c:0 };
  board.forEach(c => sc[c.suit]++);
  const byFreq = ['s','h','d','c'].sort((a,b) => sc[a]-sc[b]);
  return suited ? [byFreq[0], byFreq[0]] : [byFreq[0], byFreq[1]];
}

function detectDraws(cards) {
  const sc = {};
  cards.forEach(c => { sc[c.suit]=(sc[c.suit]||0)+1; });
  const hasFD = Object.values(sc).some(n => n === 4);
  const vals = [...new Set(cards.map(c => RV[c.rank]))];
  const av   = [...new Set(vals.includes(14) ? [...vals,1] : vals)].sort((a,b)=>a-b);
  let sdOuts = 0;
  for (let lo=1; lo<=10; lo++) {
    const win  = [lo,lo+1,lo+2,lo+3,lo+4];
    const have = win.filter(v => av.includes(v));
    if (have.length === 4) {
      const miss = win.find(v => !av.includes(v));
      sdOuts = Math.max(sdOuts, (miss===lo||miss===lo+4) ? 8 : 4);
    }
  }
  return { hasFD, sdOuts };
}

function pairTier(pairV, boardVals) {
  if (!boardVals.length) return 'overpair';
  if (pairV > boardVals[0]) return 'overpair';
  if (pairV === boardVals[0]) return 'top';
  if (boardVals.length > 1 && pairV === boardVals[1]) return 'middle';
  return 'bottom';
}

// ── Postflop cell computation ─────────────────────────────────────────────────

function postflopCell(hiRank, loRank, suited, paired, board, inPos, facingBet) {
  const hiV = RV[hiRank], loV = RV[loRank];
  const [s1, s2] = holeSuits(board, suited || paired);
  const hole = paired
    ? [{ rank: hiRank, suit: s1 }, { rank: hiRank, suit: s2 }]
    : [{ rank: hiRank, suit: s1 }, { rank: loRank, suit: s2 }];

  const allCards   = [...hole, ...board];
  const { score }  = evaluateBestHand(allCards) || { score: 0 };
  const { isWet, isPaired } = boardInfo(board);
  const { hasFD, sdOuts }   = detectDraws(allCards);
  const boardVals  = board.map(c => RV[c.rank]).sort((a,b)=>b-a);

  if (facingBet) {
    if (score >= 5) return { action: 'raise' };
    if (score === 4) return isWet
      ? { action: 'mixed', raise: 55, call: 45 }
      : { action: 'raise' };
    if (score === 3) return { action: 'raise' };
    if (score === 2) return (isPaired && isWet)
      ? { action: 'mixed', call: 65, fold: 35 }
      : { action: 'raise' };
    if (score === 1) {
      const pairV = paired ? hiV : [hiV, loV].find(v => boardVals.includes(v)) ?? null;
      const tier  = pairV ? pairTier(pairV, boardVals) : 'bottom';
      if (tier === 'overpair') return { action: 'mixed', call: 75, raise: 25 };
      if (tier === 'top')      return { action: 'call' };
      if (tier === 'middle')   return { action: 'mixed', call: 38, fold: 62 };
      return { action: 'fold' };
    }
    if (hasFD && sdOuts >= 8) return { action: 'mixed', raise: 30, call: 50, fold: 20 };
    if (hasFD)    return { action: 'mixed', call: 58, fold: 42 };
    if (sdOuts >= 8) return { action: 'call' };
    if (sdOuts >= 4) return { action: 'mixed', call: 28, fold: 72 };
    return { action: 'fold' };
  } else {
    // Not facing bet: bet vs check
    if (score >= 5) return { action: 'raise' };
    if (score === 4) return { action: 'raise' };
    if (score === 3) return { action: 'raise' };
    if (score === 2) return { action: 'raise' };
    if (score === 1) {
      const pairV = paired ? hiV : [hiV, loV].find(v => boardVals.includes(v)) ?? null;
      const tier  = pairV ? pairTier(pairV, boardVals) : 'bottom';
      if (tier === 'overpair') return inPos
        ? { action: 'mixed', raise: 72, fold: 28 }
        : { action: 'mixed', raise: 55, fold: 45 };
      if (tier === 'top') return inPos
        ? { action: 'mixed', raise: 65, fold: 35 }
        : { action: 'mixed', raise: 48, fold: 52 };
      return { action: 'fold' }; // check back middle/bottom
    }
    if (hasFD) return inPos
      ? { action: 'mixed', raise: 42, fold: 58 }
      : { action: 'mixed', raise: 28, fold: 72 };
    if (sdOuts >= 8) return { action: 'mixed', raise: 32, fold: 68 };
    return { action: 'fold' }; // check
  }
}

// ── Main export ───────────────────────────────────────────────────────────────

// Returns 13×13 array. Each cell: { action: 'raise'|'call'|'fold'|'mixed', [raise,call,fold]: % }
export function getRange(street, position, facingBet, board) {
  const inPos = position === 'BTN';
  return Array.from({ length: 13 }, (_, i) =>
    Array.from({ length: 13 }, (_, j) => {
      const paired  = i === j;
      const suited  = i < j;
      const hiRank  = RANKS[Math.min(i, j)];
      const loRank  = RANKS[Math.max(i, j)];
      const hiV     = RV[hiRank];
      const loV     = RV[loRank];

      if (street === 'preflop') {
        if (inPos && !facingBet) return btnOpenCell(hiV, loV, suited, paired);
        if (!inPos && facingBet) return bbVsBtnCell(hiV, loV, suited, paired);
        if (inPos && facingBet)  return btnVs3betCell(hiV, loV, suited, paired);
        return bbOptionCell(hiV, loV, suited, paired);
      }
      return postflopCell(hiRank, loRank, suited, paired, board, inPos, facingBet);
    })
  );
}

// ── Spot descriptor ───────────────────────────────────────────────────────────

function boardShort(board) {
  if (!board.length) return '';
  const sc = {};
  board.forEach(c => sc[c.suit]=(sc[c.suit]||0)+1);
  const max = Math.max(...Object.values(sc));
  const tex = max >= 3 ? 'monotone' : max === 2 ? 'two-tone' : 'rainbow';
  return board.map(c => c.rank).join('') + (tex === 'rainbow' ? 'r' : tex === 'two-tone' ? 't' : 's');
}

export function getSpotLabel(street, position, facingBet) {
  const pos = position === 'BTN' ? 'BTN' : 'BB';
  const opp = position === 'BTN' ? 'BB'  : 'BTN';
  if (street === 'preflop') {
    if (position === 'BTN' && !facingBet) return { title: 'BTN Opening Range',    sub: 'BTN vs BB — raise first in, HU' };
    if (position === 'BB'  && facingBet)  return { title: 'BB Defense vs BTN',    sub: 'BB vs BTN — facing a 3x open' };
    if (position === 'BTN' && facingBet)  return { title: 'BTN vs 3-Bet',         sub: 'BTN vs BB — facing a 3-bet; 4-bet or fold' };
    return                                       { title: 'BB Option vs Limp',    sub: 'BB option — raise or check' };
  }
  const sLabel = { flop: 'Flop', turn: 'Turn', river: 'River' }[street] ?? street;
  const actDesc = facingBet ? 'facing bet' : `${pos} acts`;
  return { title: `${pos} vs ${opp} — ${sLabel}`, sub: `${actDesc} · ${position === 'BTN' ? 'in position' : 'out of position'}` };
}
