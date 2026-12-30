// Decision grading and feedback for the Deal Me In trainer — evaluates player choices each street.
import { evaluateBestHand } from './handEvaluator.js';
import { cardStr, fmt, BIG_BLIND } from './gtoLogic.js';
import { suggestBetSize, judgeBetSize } from './betSizing.js';
import { estimateEquity as rangeEquity } from './botBrain/equity.js';
import { cardId } from './botBrain/cards.js';
import { seededRng } from './botBrain/rng.js';

const RV = { '2':2,'3':3,'4':4,'5':5,'6':6,'7':7,'8':8,'9':9,'T':10,'J':11,'Q':12,'K':13,'A':14 };
const RL = { '2':'2','3':'3','4':'4','5':'5','6':'6','7':'7','8':'8','9':'9','T':'10','J':'J','Q':'Q','K':'K','A':'A' };

// ── Preflop hand classification ──────────────────────────────────────────────

function getPreflopRating(c1, c2) {
  const v1 = RV[c1.rank], v2 = RV[c2.rank];
  const [hi, lo] = v1 >= v2 ? [c1, c2] : [c2, c1];
  const hV = RV[hi.rank], lV = RV[lo.rank];
  const suited = c1.suit === c2.suit;
  const paired = hV === lV;

  const desc = paired
    ? `pocket ${hV === 14 ? 'Aces' : hV === 13 ? 'Kings' : hV === 12 ? 'Queens' : hV === 11 ? 'Jacks' : RL[hi.rank] + 's'}`
    : `${RL[hi.rank]}${RL[lo.rank]}${suited ? 's' : 'o'}`;

  if (paired && hV >= 12)                           return { tier:'premium',     desc, correctActions:['raise'] };
  if (!paired && hV === 14 && lV === 13)            return { tier:'premium',     desc, correctActions:['raise'] }; // AK any
  if (!paired && hV === 14 && lV === 12 && suited)  return { tier:'premium',     desc, correctActions:['raise'] }; // AQs
  if (paired && hV === 11)                          return { tier:'strong',      desc, correctActions:['raise'] }; // JJ
  if (paired && hV >= 8)                            return { tier:'strong',      desc, correctActions:['raise'] }; // 88-TT
  if (!paired && hV === 14 && lV >= 11)             return { tier:'strong',      desc, correctActions:['raise'] }; // AK,AQ,AJ (if not already premium)
  if (!paired && hV === 14 && lV >= 10 && suited)   return { tier:'strong',      desc, correctActions:['raise'] }; // ATs
  if (!paired && hV >= 12 && lV >= 10 && suited)    return { tier:'strong',      desc, correctActions:['raise'] }; // KQs,KJs,QJs
  if (!paired && hV === 13 && lV === 12)            return { tier:'strong',      desc, correctActions:['raise'] }; // KQo
  if (paired && hV >= 6)                            return { tier:'medium',      desc, correctActions:['call','raise'] }; // 66-77
  if (!paired && hV === 14 && lV >= 9 && suited)    return { tier:'medium',      desc, correctActions:['call','raise'] }; // A9s+
  if (!paired && hV === 14 && lV >= 10)             return { tier:'medium',      desc, correctActions:['call','raise'] }; // ATo+
  if (!paired && lV >= 9 && (hV - lV) <= 1 && suited)  return { tier:'medium',  desc, correctActions:['call','raise'] }; // suited connectors 9+
  if (!paired && hV >= 12 && lV >= 9 && (hV - lV) <= 2) return { tier:'medium', desc, correctActions:['call','raise'] }; // broadway combos
  if (paired)                                       return { tier:'speculative', desc, correctActions:['call'] }; // small pairs
  if (suited && (hV - lV) <= 3 && lV >= 5)         return { tier:'speculative', desc, correctActions:['call'] }; // suited connectors/gappers
  if (suited && hV === 14)                          return { tier:'speculative', desc, correctActions:['call'] }; // suited aces
  return                                                   { tier:'weak',        desc, correctActions:['fold'] };
}

// ── Draw counting ────────────────────────────────────────────────────────────

export function countDraws(holeCards, board) {
  const allCards = [...holeCards, ...board];

  // If we already have a strong made hand, draws are moot.
  if (board.length >= 3) {
    const best = evaluateBestHand(allCards);
    if (best && best.score >= 5) return { outs: 0, draws: [] };
  }

  let outs = 0;
  const draws = [];

  // Flush draw: exactly 4 of the same suit visible, at least one of them in your
  // hand (four of a suit on the board alone is everyone's draw, not yours).
  const suitMap = {};
  allCards.forEach(c => { suitMap[c.suit] = (suitMap[c.suit] || 0) + 1; });
  const hasFlushDraw = Object.entries(suitMap)
    .some(([s, n]) => n === 4 && holeCards.some(c => c.suit === s));
  if (hasFlushDraw) { outs += 9; draws.push('flush draw'); }

  // Straight draw: count the ranks that would complete a straight using at least
  // one of your hole cards. Two such ranks is an open-ended (or double gutshot)
  // draw with 8 outs; one is a gutshot with 4. J-Q-K-A and A-2-3-4 can only be
  // finished at one end, so they're 4-out draws, not open-ended ones.
  const lowVals = vs => [...new Set(vs.flatMap(v => (v === 14 ? [14, 1] : [v])))];
  const allSet   = new Set(lowVals(allCards.map(c => RV[c.rank])));
  const boardSet = new Set(lowVals(board.map(c => RV[c.rank])));
  const madeStraight = set => {
    for (let lo = 1; lo <= 10; lo++) {
      if ([0, 1, 2, 3, 4].every(k => set.has(lo + k))) return true;
    }
    return false;
  };
  let best = { outs: 0, label: '' };
  if (!madeStraight(allSet)) {
    const completing = [];
    for (let r = 2; r <= 14; r++) {
      if (allSet.has(r)) continue;
      const vals = r === 14 ? [14, 1] : [r];
      const withR = new Set([...allSet, ...vals]);
      const boardWithR = new Set([...boardSet, ...vals]);
      // Yours only if the board plus that card doesn't make the same straight on its own.
      let yours = false;
      for (let lo = 1; lo <= 10; lo++) {
        const win = [0, 1, 2, 3, 4].map(k => lo + k);
        if (win.every(v => withR.has(v)) && !win.every(v => boardWithR.has(v))) { yours = true; break; }
      }
      if (yours) completing.push(r);
    }
    if (completing.length >= 2) {
      // Open-ended: four in a row with both ends free (completing ranks either side).
      const oe = completing.some(a => completing.some(b => b - a === 5 || (a === 14 && b === 6)));
      best = { outs: 8, label: oe ? 'open-ended straight draw' : 'double gutshot straight draw' };
    } else if (completing.length === 1) {
      best = { outs: 4, label: 'gutshot straight draw' };
    }
  }
  if (best.outs > 0) {
    outs += hasFlushDraw ? Math.floor(best.outs * 0.6) : best.outs;
    draws.push(best.label);
  }

  return { outs: Math.min(outs, 15), draws };
}

// Rule of 2/4 equity from outs
function drawEquity(outs, streetsLeft) {
  return Math.min(outs * (streetsLeft >= 2 ? 4 : 2) / 100, 0.85);
}

// ── Board analysis helpers ────────────────────────────────────────────────────

function holeStr(holeCards) {
  return `${cardStr(holeCards[0])}-${cardStr(holeCards[1])}`;
}

function bStr(board) {
  return board.map(cardStr).join('-');
}

// Human-readable rank name from numeric value
function rankName(v) {
  return ({14:'Ace',13:'King',12:'Queen',11:'Jack',10:'10',9:'9',8:'8',7:'7',6:'6',5:'5',4:'4',3:'3',2:'2'})[v] || String(v);
}

// Enhanced board structure: detects board trips/quads/pairs, wet boards, connectivity
function boardStructure(board) {
  if (!board.length) return { hasBoardTrips:false, hasBoardQuads:false, hasBoardPair:false, tripsRank:null, quadsRank:null, pairRanks:[], isWet:false, flushTex:'rainbow', connected:false, boardVals:[] };
  const rc = {}, sc = {};
  board.forEach(c => { rc[c.rank] = (rc[c.rank]||0)+1; sc[c.suit] = (sc[c.suit]||0)+1; });
  const tripsRank = Object.keys(rc).find(r => rc[r] >= 3) || null;
  const quadsRank = Object.keys(rc).find(r => rc[r] >= 4) || null;
  const pairRanks = Object.keys(rc).filter(r => rc[r] >= 2);
  const hasBoardPair  = pairRanks.length > 0 && !tripsRank;
  const hasBoardTrips = !!tripsRank && !quadsRank;
  const hasBoardQuads = !!quadsRank;
  const maxSuit = Math.max(0, ...Object.values(sc));
  const flushTex = maxSuit >= 3 ? 'monotone' : maxSuit === 2 ? 'two-tone' : 'rainbow';
  const boardVals = [...new Set(board.map(c => RV[c.rank]))].sort((a, b) => a - b);
  let connected = false;
  for (let i = 0; i <= boardVals.length - 3; i++) if (boardVals[i+2]-boardVals[i] <= 4) { connected = true; break; }
  if (boardVals.length === 2 && boardVals[1]-boardVals[0] <= 2) connected = true;
  const isWet = flushTex !== 'rainbow' || connected;
  return { hasBoardTrips, hasBoardQuads, hasBoardPair, tripsRank, quadsRank, pairRanks, isWet, flushTex, connected, boardVals };
}

// When the board has trips (e.g. 7-7-7), determine what player's hand actually means
function tripsScenario(holeCards, tripsRank) {
  const holeVals     = holeCards.map(c => RV[c.rank]).sort((a, b) => b - a);
  const tripsVal     = RV[tripsRank];
  const caseMatches  = holeCards.filter(c => c.rank === tripsRank).length;

  if (caseMatches >= 1) {
    const other = holeCards.find(c => c.rank !== tripsRank);
    return { type: 'quads', label: `four ${rankName(tripsVal)}s`, equity: 0.97, kicker: other ? RV[other.rank] : null };
  }
  if (holeVals[0] === holeVals[1]) {
    return { type: 'full_house', label: `${rankName(tripsVal)}s full of ${rankName(holeVals[0])}s`, equity: 0.88, pairVal: holeVals[0] };
  }
  // Kicker battle — everyone at the table has three-of-a-kind using the board
  const k  = holeVals[0];
  const k2 = holeVals[1];
  const ks = k >= 12 ? 'strong' : k >= 9 ? 'medium' : 'weak';
  return { type: 'kicker_battle', kicker: k, kicker2: k2, kickerStrength: ks, equity: ks==='strong'?0.62:ks==='medium'?0.50:0.35 };
}

// True when the player's made hand is only the board's own hand: the hole cards
// don't improve it, so the opponent holds at least the same hand. Pair and two
// pair count as the board's when no pair uses a hole card (the hole cards are
// only kickers); a straight or flush on a five-card board counts as the board's
// when the player's best five doesn't beat the board's five. Trips, full houses
// and quads on the board have their own kicker-battle grading.
// The comparison is of the player's best five against the board's best five, so
// kickers count: A-K on 7-7-2 isn't playing the board (see pairIsTheBoards).
function playsTheBoard(holeCards, board, best, boardBest) {
  if (!best || !boardBest || best.score === 0 || best.score !== boardBest.score) return false;
  if ((best.score === 3 || best.score === 7) && board.length < 5) return false;
  if (board.length < 5 || !boardBest.tiebreak || !best.tiebreak) return false;
  const a = best.tiebreak, b = boardBest.tiebreak;
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    if ((a[i] ?? 0) !== (b[i] ?? 0)) return (a[i] ?? 0) < (b[i] ?? 0);
  }
  return true; // the same five cards' worth: playing the board
}

// True when the player's pair or two pair is all on the board (no pair uses a
// hole card), so the hole cards only add kickers: K-Q on A-7-2-7 has no pair of
// its own. Graded as no pair, since the pair is shared with everyone.
function pairIsTheBoards(holeCards, best) {
  if (!best || best.score < 1 || best.score > 2 || !best.tiebreak) return false;
  const pairVals = best.tiebreak.slice(1, 1 + best.score); // [score, pair ranks..., kickers]
  return !holeCards.some(c => pairVals.includes(RV[c.rank]));
}

// Estimate equity against opponent's likely range, accounting for board structure and aggression
function estimateEquity(score, handCtx, bStruct, oppAggressive, drawEqVal, streetsLeft = 2) {
  const { hasBoardTrips, hasBoardQuads, hasBoardPair, isWet } = bStruct;

  if (hasBoardTrips && handCtx.tripsInfo) {
    const ts = handCtx.tripsInfo;
    if (ts.type === 'quads')      return 0.97;
    if (ts.type === 'full_house') return oppAggressive ? 0.83 : 0.91;
    // kicker battle
    const base = ts.equity;
    return Math.max(0.14, Math.min(0.88, oppAggressive ? base - 0.07 : base + 0.04));
  }

  if (hasBoardQuads) return oppAggressive ? 0.48 : 0.52;

  // Base equity tables [score 0..9] vs aggressive vs passive range
  const aggBase  = [0.16, 0.37, 0.50, 0.58, 0.65, 0.74, 0.82, 0.91, 0.95, 0.97];
  const passBase = [0.12, 0.54, 0.66, 0.72, 0.79, 0.86, 0.92, 0.95, 0.97, 0.98];
  let base = oppAggressive ? (aggBase[score] ?? 0.16) : (passBase[score] ?? 0.12);

  // Wet board penalty for mid-strength hands — draws could outdraw them
  if (isWet && score >= 2 && score <= 4) base -= 0.06;
  // Paired board: two pair is more vulnerable (opp could have trips or a full house).
  // Not trips: trips on a paired board use a hole card (8-x on 9-8-8), so the
  // penalty made "price is too steep" show beside a grade that says raise (B25).
  if (hasBoardPair && score === 2) base -= 0.05;

  // For draws (score 0-1): blend in draw equity. With two cards to come the rule
  // of 4 overstates the odds (15 outs: 60% against ~54%), so 4 points come off.
  // With one card to come the rule of 2 already understates them (9 outs: 18%
  // against ~19.6%): taking 4 more off showed "9 outs (flush draw, ~14% equity)"
  // beside the 18% its own rule gives, and folded a draw a bet needing 17% priced in.
  if (score === 0 && drawEqVal > 0) base = Math.max(base, streetsLeft >= 2 ? drawEqVal - 0.04 : drawEqVal);
  if (score === 1 && drawEqVal > 0) base = Math.max(base, base + drawEqVal * 0.4);

  return Math.max(0.08, Math.min(0.97, base));
}

// ── EV delta estimation ───────────────────────────────────────────────────────

// Returns EV delta in big blinds (0 = optimal, negative = EV lost).
function preflopEVDelta(action, correctActions, tier) {
  // Any play listed as correct costs nothing: the review marks it "You did this".
  if (correctActions.includes(action)) return 0;
  const LOSS = {
    premium:     { fold: -3.0, call: -1.2, check: -1.2 },
    strong:      { fold: -2.0, call: -0.8, check: -0.8 },
    medium:      { fold: -0.7, raise: -0.15, check: -0.2 },
    speculative: { fold: -0.25, raise: -0.4, check: -0.2 },
    weak:        { call: -0.6, raise: -0.9, check: -0.3 },
  };
  return LOSS[tier]?.[action] ?? -0.3;
}

function postflopEVDelta(action, correctActions, score, equity, pot, toCall, bigBlind = BIG_BLIND) {
  // Any play listed as correct costs nothing (a check or call listed beside a
  // raise used to be graded "Slightly Off" while the review said "You did this").
  if (correctActions.includes(action)) return 0;
  const potBB = pot / bigBlind;
  if (action === 'fold') {
    if (score >= 5) return -Math.max(3.0, +((potBB * equity * 1.3).toFixed(1)));
    if (score >= 3) return -Math.max(1.5, +((potBB * equity * 0.9).toFixed(1)));
    if (score >= 2) return -Math.max(0.8, +((potBB * equity * 0.7).toFixed(1)));
    // A fold that isn't one of the right plays always costs at least a little: a
    // draw (score 0) with the odds to call used to score -0.1, which rates as
    // "Optimal" beside text saying you had the odds to call.
    if (toCall > 0) {
      const reqEq = toCall / (pot + toCall);
      const loss   = Math.max(0, equity - reqEq) * (pot + toCall) / bigBlind;
      return -Math.max(0.25, +(loss.toFixed(1)));
    }
    // Nothing to call: folding throws away a free look.
    return -0.3;
  }
  if (action === 'call') {
    if (toCall > 0) {
      const reqEq = toCall / (pot + toCall);
      const loss   = Math.max(0, reqEq - equity) * (pot + toCall) / bigBlind;
      return -Math.max(0.3, +(loss.toFixed(1)));
    }
    return 0;
  }
  if (action === 'check') {
    if (score >= 4) return -Math.max(0.8, +((potBB * equity * 0.25).toFixed(1)));
    if (score >= 3) return -0.6;
    if (score >= 2) return -0.4;
    return -0.2;
  }
  if (action === 'raise') {
    if (correctActions[0] === 'fold') return -Math.max(0.5, +((potBB * 0.4).toFixed(1)));
    return -0.4;
  }
  return -0.3;
}

// Rating from EV delta — thresholds match the user-visible labels.
export function getRating(evDelta) {
  if (evDelta >= -0.1) return { label: 'GTO / Optimal', tier: 'optimal',      icon: '✅', colorClass: 'text-emerald-400', bgClass: 'bg-emerald-950/60 border-emerald-700/40' };
  if (evDelta >= -0.5) return { label: 'Slightly Off',  tier: 'slightly-off', icon: '🟡', colorClass: 'text-yellow-400',  bgClass: 'bg-yellow-950/60 border-yellow-700/40'  };
  return               { label: 'Mistake',              tier: 'mistake',       icon: '🔴', colorClass: 'text-red-400',    bgClass: 'bg-red-950/60 border-red-800/40'        };
}

// ── Short feedback (1 sentence, shown inline during the hand) ─────────────────

// limping: the call only completes the big blind (nobody raised), so "limping"
// fits; calling a raise is flat-calling it.
function preflopShortFeedback(action, isCorrect, tier, desc, eqStr, limping = true, inPos = true, freeCheck = false) {
  if (isCorrect) {
    if (tier === 'premium' || tier === 'strong') return `${desc} (${eqStr}) is strong. Raising captures value and makes draws pay.`;
    if (tier === 'medium') return action === 'raise'
      ? `${desc} is a solid raise. You have equity${inPos ? ' and initiative in position' : ' and the initiative'}.`
      : `Calling with ${desc} is correct. Look to connect clearly before committing.`;
    if (tier === 'speculative') return `Calling with ${desc} is right. Look to flop a strong hidden hand cheaply.`;
    return `Folding ${desc} preflop is correct. Not enough equity to play.`;
  }
  if (action === 'fold') {
    if (tier === 'premium') return `${desc} is a top-5 hand. Folding it preflop is a critical error.`;
    if (tier === 'strong') return `${desc} (${eqStr}) is far too strong to fold. Always raise.`;
    return `${desc} is playable; folding gives up too much equity.`;
  }
  if (action === 'call') {
    if (tier === 'premium' || tier === 'strong') return limping
      ? `Limping with ${desc} invites cheap flops against you. Always raise.`
      : `Flat-calling a raise with ${desc} lets them see a cheap flop. Re-raise.`;
    if (tier === 'weak') return `${desc} is too weak to call. Fold and wait for a better spot.`;
    return `${desc} deserves a raise, not a call. Take the initiative.`;
  }
  if (action === 'raise') {
    if (tier === 'speculative') return `${desc} is speculative: ${freeCheck ? 'check and see the free flop' : 'call for a cheap flop'}; don't build a big pot before connecting.`;
    return `${desc} is too weak to raise preflop. Fold instead.`;
  }
  return `Slightly off the optimal preflop line with ${desc}.`;
}

// streetsLeft: cards still to come (2 on the flop, 1 on the turn, 0 on the river).
// On the river there is no free card to see or to give, so that advice changes.
// correctActions: the right plays, so the text for a wrong one names the better play.
function postflopShortFeedback(action, isCorrect, score, equity, toCall, pot, outs, draws, handName, streetsLeft = 1, correctActions = []) {
  const river = streetsLeft === 0;
  const eq    = Math.round(equity * 100);
  const poReq = (pot > 0 && toCall > 0) ? Math.round((toCall / (pot + toCall)) * 100) : null;
  const dStr  = draws?.join(' + ') || null;
  // With no bet to face, the Raise button is a bet: name it so (B5).
  const facing = toCall > 0;
  const act    = action === 'raise' && !facing ? 'bet' : action;

  if (isCorrect) {
    // A made hand kept at any price (call right, fold not) though the equity is
    // below the price: say so, not "Good call — 44% vs 67% needed" (B25).
    if (action === 'call' && poReq && eq < poReq && !correctActions.includes('fold')) {
      return `${handName} (${eq}%) is too strong to fold, even at ${poReq}% needed. Calling is right.`;
    }
    const priced = action === 'fold' || (action === 'call' && poReq && eq < poReq);
    if (score >= 5 && !priced) return `${handName} (${eq}% equity): ${action === 'raise' ? `${facing ? 'raising' : 'betting'} extracts maximum value` : 'solid play'}.`;
    if (score >= 3 && !priced) return `${handName} (${eq}%): ${action === 'raise' ? `${act} to build the pot` : `${action} is solid`}.`;
    if (poReq) {
      // A close spot lists both call and fold: neither is "correct" over the other,
      // and the line must not say the equity beats the price when it doesn't (B4, B6).
      if (action === 'fold') return eq < poReq
        ? `You need ${poReq}% equity to call; at ${eq}% you're correct to fold.`
        : `Close: ${eq}% equity vs ${poReq}% needed. Folding is fine, and so is calling.`;
      if (action === 'call' && eq < poReq) return `Close: ${eq}% equity vs ${poReq}% needed. Calling is fine, and so is folding.`;
      if (action === 'call') return dStr && score === 0
        ? `${dStr.charAt(0).toUpperCase() + dStr.slice(1)} gives ${outs} outs (~${eq}%) vs ${poReq}% needed. Calling is correct.`
        : `Good call: ${eq}% equity vs ${poReq}% needed to break even.`;
    }
    if (score === 0 && dStr) return `${dStr.charAt(0).toUpperCase() + dStr.slice(1)} gives ${outs} outs (~${eq}%): ${act === 'bet' ? 'a semi-bluff bet' : act} is correct.`;
    if (score === 1 && act === 'bet') return `A value bet with ${eq}% equity gets called by worse pairs${river ? '' : ' and draws'}.`;
    if (score === 0) return action === 'fold' ? `No pair or draw (${eq}% equity). Correct fold.`
      : river ? `No pair and nothing to bet for value. Check and see the showdown for free.` : `Check to see a free card; no pair or draw.`;
    return `With ${eq}% equity, ${act} is the best play here.`;
  }

  if (action === 'fold') {
    if (!(toCall > 0)) return `Never fold when you can check for free.`;
    if (score >= 5) return `Folding ${handName} with ${eq}% equity is a major error. This hand is never a fold.`;
    if (score >= 3) return `${handName} (${eq}%) is too strong to fold. You're giving up huge equity.`;
    if (poReq && eq > poReq) return `Folding gives up ${eq}% equity vs ${poReq}% needed. You had the odds to call.`;
    return `You have ${eq}% equity. Folding gives that up.`;
  }
  if (action === 'call') {
    if (poReq && eq < poReq - 2) return `Calling requires ${poReq}% equity; you only have ${eq}%. This is a losing call.`;
    if (correctActions.includes('raise')) return `${handName || 'Your hand'} (${eq}%) is strong enough to raise, not just call.`;
    if (correctActions.includes('fold')) return poReq
      ? `Calling needs ${poReq}% equity and you have about ${eq}%. Fold instead.`
      : `Fold instead of calling here.`;
    return `${eq}% equity: ${correctActions[0] || 'another play'} is better than calling here.`;
  }
  if (action === 'check') {
    if (score >= 4) return `${handName} (${eq}%) is too strong to check. Bet to build the pot.`;
    if (score >= 2) return river
      ? `Checking ${handName} (${eq}%) misses value from worse hands. Bet.`
      : `Checking ${handName} (${eq}%) gives a free card. Bet for value.`;
    return river
      ? `A bet here gets value from worse hands; checking lets them see the showdown for free.`
      : `A bet here extracts value; checking gives draws a free card.`;
  }
  if (action === 'raise') {
    if (score === 0 && !dStr) return `${toCall > 0 ? 'Raising' : 'Betting'} with no pair or draw (${eq}%) is a losing bluff: ${toCall > 0 ? 'fold' : 'check'} instead.`;
    if (!(toCall > 0)) return `With ${eq}% equity, betting mostly gets called by better hands. Check instead.`;
    return `With ${eq}% equity, raising over-commits chips: ${correctActions.includes('call') || !correctActions.includes('fold') ? 'call' : 'fold'} instead.`;
  }
  return `Minor deviation from the optimal line.`;
}

// ── Decision evaluation ───────────────────────────────────────────────────────

// ctx: { pot, toCall, bigBlind? } — used for pot-odds feedback on postflop streets (bigBlind: the table's, for losses in big blinds and bet sizes)
// ctx.canRaise: false when the table doesn't let the player raise (their bet
//   puts you all in, everyone else is all in, or a short all-in didn't reopen
//   the betting). The advice then never says to raise (see fitToTable).
// ctx.callEndsBetting: true when calling leaves you no more decisions (the call
//   puts you all in, or nobody else has chips to bet). Defaults to "the call
//   puts you all in" (stack ≤ the bet you face) when canRaise is false.
// ctx.opponents: how many opponents are still in (for the all-in equity).
export function evaluateDecision(street, action, holeCards, board, position, ctx = {}) {
  const r = street === 'preflop'
    ? evalPreflop(action, holeCards, position, ctx)
    : evalPostflop(street, action, holeCards, board, position, ctx);
  return fitToTable(r, street, action, holeCards, board, ctx);
}

// ── Advice that fits what the table allows ───────────────────────────────────
//
// The grading above judges the hand as if every move were open. When it isn't
// (facing a bet that puts you all in, an all-in opponent, a short all-in that
// didn't reopen the betting) the advice must not say to re-raise, and when the
// call ends your betting it must not talk about cheap flops, free cards,
// implied odds or keeping the pot small: only the price and your equity count.

// Why the player can't raise, in words, for the advice.
function raiseBlockReason(ctx, callAllIn) {
  if (callAllIn) return 'Their bet puts you all in';
  if (ctx.raiseBlock === 'cap') return 'This street\'s raises are capped, so you can only call or fold';
  if (ctx.callEndsBetting) return 'Everyone else is all in, so nobody could call a raise';
  return 'A short all-in didn\'t reopen the betting, so you can only call or fold';
}

// Rough share of starting hands that go all in for this many big blinds: the
// shorter the stack, the wider the shove (and the call that ends the betting
// faces this range). Used only for the all-in call's equity.
export function allInRangeWidth(bb) {
  if (bb <= 8) return 0.45;
  if (bb <= 12) return 0.32;
  if (bb <= 18) return 0.22;
  if (bb <= 30) return 0.14;
  if (bb <= 60) return 0.08;
  return 0.05;
}

// Seeded so the same spot always gets the same answer.
function preflopAllInEquity(holeCards, shoveBB, opponents) {
  const ids = holeCards.map(cardId);
  const width = allInRangeWidth(shoveBB);
  const seed = ids[0] * 53 + ids[1] + Math.round(shoveBB) * 2861 + opponents * 7;
  const equity = rangeEquity({
    hole: ids, board: [], opponents: Array.from({ length: Math.max(1, opponents) }, () => ({ width })),
    iterations: 3000, rng: seededRng(seed),
  });
  return { equity, width };
}

// Advice text that talks about raising (not "their raise", the bet you face).
const RAISE_ADVICE = /re-?rais|raise to|\b[Rr]aising\b|(?<!(?:large|their|a|short|the) )\b[Rr]aise\b/;

function fitToTable(r, street, action, holeCards, board, ctx) {
  if (ctx.canRaise !== false) return r;
  const toCall   = ctx.toCall ?? 0;
  const tableBet = ctx.tableBet ?? toCall;
  const bb       = ctx.bigBlind ?? BIG_BLIND;
  const callAllIn = toCall > 0 && ctx.stack != null && ctx.stack <= tableBet;
  const ends = toCall > 0 && (ctx.callEndsBetting ?? callAllIn);
  const hadRaise = r.correctActions.includes('raise');
  // Nothing about raising applies: no size to suggest.
  const out = { ...r, sizing: null };
  if (!ends && !hadRaise && !RAISE_ADVICE.test(`${r.shortFeedback} ${r.feedback}`)) return out;

  const pot  = ctx.pot ?? 0;
  const need = toCall > 0 ? Math.round((toCall / (pot + toCall)) * 100) : 0;
  const price = `the call needs ${need}% (${fmt(toCall)} to win ${fmt(pot)})`;
  const reason = raiseBlockReason({ ...ctx, callEndsBetting: ends }, callAllIn);
  const endNote = callAllIn
    ? 'Calling puts you all in, so this is your last decision: the cards decide the rest.'
    : 'Nobody can bet after this call, so this is your last decision: the cards decide the rest.';
  const h = holeStr(holeCards);

  if (street === 'preflop' && ends) {
    // A call that ends the betting before the flop: no cheap flop, no implied
    // odds. Equity against the hands that usually go all in for this much,
    // against the price.
    const desc = r.handInfo?.name ?? '';
    const shoveBB = tableBet / bb;
    const { equity } = preflopAllInEquity(holeCards, shoveBB, ctx.opponents ?? 1);
    const eq = Math.round(equity * 100);
    const correctActions = eq > need + 2 ? ['call'] : eq >= need - 3 ? ['call', 'fold'] : ['fold'];
    const isCorrect = correctActions.includes(action);
    const gap = Math.abs(equity - toCall / (pot + toCall)) * (pot + toCall) / bb;
    const evDelta = isCorrect ? 0 : -Math.max(0.3, +gap.toFixed(1));
    const vs = `about ${eq}% against the hands that usually go all in for ${+shoveBB.toFixed(1)} big blinds`;
    const close = correctActions.length > 1;
    let shortFeedback, feedback;
    if (action === 'call') {
      shortFeedback = isCorrect
        ? (close ? `Close: ${desc} has ${vs}, and ${price}. Calling is fine, and so is folding.`
                 : `Calling is right: ${desc} has ${vs}, and ${price}.`)
        : `Calling needs ${need}% and ${desc} has ${vs}. Fold.`;
    } else {
      shortFeedback = isCorrect
        ? (close ? `Close: ${desc} has ${vs}, and ${price}. Folding is fine, and so is calling.`
                 : `Folding is right: ${desc} has ${vs}, but ${price}.`)
        : `Don't fold: ${desc} has ${vs}, and ${price}. Call.`;
    }
    feedback = `${h} (${desc}). ${shortFeedback} ${endNote}`;
    return { ...out, isCorrect, correctActions, evDelta, rating: getRating(evDelta), shortFeedback, feedback, equity };
  }

  // Postflop, or a raise that isn't allowed but more betting can follow: the
  // grade stands, without the raise.
  let correctActions = r.correctActions.filter(a => a !== 'raise');
  if (!correctActions.length) correctActions = [toCall > 0 ? 'call' : 'check'];
  const isCorrect = correctActions.includes(action);
  const evDelta = isCorrect ? 0 : r.evDelta;
  const lower = t => t.charAt(0).toLowerCase() + t.slice(1);
  const made = r.handInfo?.playsBoard ? 'only the board\'s hand' : r.handInfo?.kickersOnly ? 'no pair of your own'
    : r.handInfo?.score === 0 ? 'no pair'
    : lower(r.handInfo?.desc ?? r.handInfo?.name ?? 'your hand');
  const drawText = r.draws?.length ? ` with a ${r.draws.join(' and a ')}` : '';
  const what = street === 'preflop' ? (r.handInfo?.name ?? '') : `${made}${drawText}`;
  const eqPct = r.equity != null ? Math.round(r.equity * 100) : null;
  // "A♥-K♦ (pair of Kings)", and with the equity "A♥-K♦ (pair of Kings, about 37% equity)".
  const name = `${h} (${what})`;
  const nameEq = eqPct != null ? `${h} (${what}, about ${eqPct}% equity)` : name;
  const callRight = correctActions.includes('call');
  const foldRight = correctActions.includes('fold');
  const below = eqPct != null && eqPct < need;
  const verdict = action === 'call'
    ? (isCorrect
        ? (foldRight ? `Close: ${nameEq}, and ${price}. Calling is fine, and so is folding.`
           : below ? `${nameEq} is too strong to fold, even though ${price}. Calling is right.`
           : `Calling is right: ${nameEq}, and ${price}.`)
        : `Calling loses: ${price}, and ${nameEq} isn't worth that. Fold.`)
    : action === 'fold'
    ? (isCorrect
        ? (callRight ? `Close: ${nameEq}, and ${price}. Folding is fine, and so is calling.`
           : `Folding is right: ${price}, and ${nameEq} isn't worth that.`)
        : `Don't fold: ${nameEq} is worth the call, and ${price}. Call.`)
    : null;
  let shortFeedback = r.shortFeedback, feedback = r.feedback;
  if (ends && verdict) {
    // The call is your last decision: only the price and your equity count.
    shortFeedback = verdict;
    feedback = `${verdict} ${endNote}`;
  } else if (verdict && toCall > 0 && (hadRaise || RAISE_ADVICE.test(r.shortFeedback) || RAISE_ADVICE.test(r.feedback))) {
    // A raise isn't allowed, but the hand goes on: say why, with the price.
    shortFeedback = `${reason}. ${verdict}`;
    feedback = shortFeedback;
  }
  return { ...out, isCorrect, correctActions, evDelta, rating: getRating(evDelta), shortFeedback, feedback };
}

// Bet-sizing advice for a decision: shown whenever a bet or raise is one of the right
// plays, so a review that says "Call or Raise" also says what size to raise to.
// ctx.tableBet is the highest bet on the street before acting (defaults to toCall),
// ctx.raiseTo the player's raise-to total,
// ctx.stack the player's chips behind. Returns { to, label, why, yours? } or null.
function sizingAdvice(street, action, correctActions, ctx, spot) {
  if (!correctActions.includes('raise')) return null;
  const s = suggestBetSize({
    street, pot: ctx.pot ?? 0,
    tableBet: ctx.tableBet ?? ctx.toCall ?? 0,
    stack: ctx.stack ?? Infinity,
    bigBlind: ctx.bigBlind ?? BIG_BLIND,
    ...spot,
  });
  if (!s) return null;
  const yours = action === 'raise' && ctx.raiseTo > 0 ? judgeBetSize(ctx.raiseTo, s) : null;
  return { ...s, verb: (ctx.tableBet ?? ctx.toCall ?? 0) > 0 || street === 'preflop' ? 'Raise' : 'Bet', yours };
}

// Postflop advice with no bet to face: the Raise button is a bet there, so the
// text says bet and betting (it said "Good raise" and "raise is the optimal
// line"). "Bet or raise" and "raise or bet" stay as written.
function noBetWords(s) {
  return s
    .replace(/\bGood raise\b/g, 'Good bet')
    .replace(/\bRaising\b/g, 'Betting').replace(/\braising\b/g, 'betting')
    .replace(/\bOnly raise\b/g, 'Only bet').replace(/\bDon't raise\b/g, "Don't bet")
    .replace(/\braise is (correct|the optimal)/g, 'bet is $1')
    .replace(/\braise to build\b/g, 'bet to build')
    .replace(/calling is lower variance/g, 'checking is lower variance')
    .replace(/\bcall or check\b/g, 'check').replace(/\bCall or check instead\b/g, 'Check instead');
}

// When there's nothing to call, folding is never right (checking is free) and
// "call" means the same as "check". Rewrites a correct-actions list for that spot.
function freeCheckActions(actions) {
  const mapped = actions.map(a => (a === 'fold' || a === 'call') ? 'check' : a);
  return mapped.filter((a, i) => mapped.indexOf(a) === i);
}

function evalPreflop(action, holeCards, position, ctx = {}) {
  const rating0 = getPreflopRating(holeCards[0], holeCards[1]);
  const { tier, desc } = rating0;
  // The big blind's option (everyone limped, toCall 0) can check for free, so a
  // hand that would be a fold facing a raise is a check here, not a fold.
  const freeCheck = ctx.toCall === 0;
  const correctActions = freeCheck ? freeCheckActions(rating0.correctActions) : rating0.correctActions;
  const isCorrect = correctActions.includes(action);
  const h     = holeStr(holeCards);
  const inPos = position === 'BTN';
  // A call that only completes the big blind is a limp; a call of a raise isn't.
  const limping = (ctx.tableBet ?? ctx.toCall ?? 0) <= (ctx.bigBlind ?? BIG_BLIND);

  const TIER_EQ = {
    premium:     '70–80%',
    strong:      '60–70%',
    medium:      '50–60%',
    speculative: '35–50% when you connect (you miss the flop ~65% of the time)',
    // vs a random hand most "weak" holdings (A6o, K4o, 93s…) sit around 35–55%;
    // the problem is they're well behind the hands that keep playing.
    weak:        '35–55% against a random hand',
  };
  const eq = TIER_EQ[tier];

  let fb;
  if (tier === 'premium') {
    const posNote = inPos ? 'Being in position adds further advantage.' : 'Even out of position this hand is a clear raise.';
    fb = {
      raise: `Correct. ${h} (${desc}) is one of the strongest starting hands. Roughly ${eq} equity against any opponent. ${posNote} Raising builds the pot while you're heavily favored and makes draws pay.`,
      call:  limping
        ? `With ${h} (${desc}), always raise and never limp. You're a ${eq} favorite; limping lets opponents see cheap flops with hands that can crack you. Raise to build the pot and protect your equity.`
        : `With ${h} (${desc}), re-raise rather than flat-call. You're a ${eq} favorite; flat-calling lets them see a cheap flop with hands that can crack you. Re-raise to build the pot and protect your equity.`,
      fold:  `Folding ${h} (${desc}) preflop is a critical error. This is a top-5 starting hand with roughly ${eq} equity. There is virtually no preflop situation where folding is correct. Always raise.`,
      check: `Don't check ${h} (${desc}). You have ${eq} equity; raise to build the pot, reduce the field, and make opponents pay to draw against you.`,
    }[action];
  } else if (tier === 'strong') {
    const posNote = inPos ? 'In position you can play it aggressively through showdown.' : 'Even out of position this hand is worth a raise.';
    fb = {
      raise: `Good raise with ${h} (${desc}). At roughly ${eq} equity, you're a clear favorite. ${posNote} Raising narrows the field and ensures your equity advantage translates to chips.`,
      call:  `Calling with ${h} (${desc}) is too passive: ${limping ? 'raising' : 're-raising'} is correct. You're a ${eq} favorite; taking initiative builds the pot when you're ahead. ${limping ? 'Limping' : 'Flat-calling a raise'} lets weaker hands see cheap flops that can outdraw you.`,
      fold:  `${h} (${desc}) is far too strong to fold. Roughly ${eq} equity against any opponent hand. ${inPos ? 'In position especially, this is a clear raise.' : 'Even out of position, always raise with this hand.'}`,
      check: `Raise with ${h} (${desc}), not check. You have ${eq} equity and benefit from aggression. Checking gives opponents free cards and cedes the initiative you should hold with this hand.`,
    }[action];
  } else if (tier === 'medium') {
    const posNote = inPos ? 'In position, raising or calling both work. You can play most flop textures.'
      : freeCheck ? 'From the big blind, checking your option keeps the pot small, and raising is fine too.'
      : 'From the big blind, calling is usually best to control pot size.';
    fb = {
      raise: `Raising with ${h} (${desc}) is solid. Roughly ${eq} equity ${inPos ? 'in position' : 'from the big blind'}. ${posNote} You want to flop top pair, two pair, or a strong draw, then play aggressively from a position of strength.`,
      call:  `Good call with ${h} (${desc}). About ${eq} equity. ${posNote} Look to connect with the flop clearly (top pair, two pair, or a strong draw) before committing more chips post-flop.`,
      fold:  `${h} (${desc}) has roughly ${eq} equity and is playable. ${inPos ? 'In position especially, calling or raising is correct.' : 'From the big blind, calling is usually right.'} Folding gives up too much equity. Give this hand a chance.`,
      check: `${h} (${desc}) deserves at least a call (~${eq} equity). ${posNote} Don't passively check a playable hand out of the pot. Enter and see what the flop brings.`,
    }[action];
  } else if (tier === 'speculative') {
    const posNote = inPos ? 'In position you have added post-flop flexibility.' : 'From the big blind the price is usually right to call.';
    fb = {
      call:  `Calling with ${h} (${desc}) is correct. Speculative hands want to see cheap flops (${eq}). When you hit big (a set, two pair, or a strong draw), you win a large pot; when you miss, you fold cheaply. ${posNote}`,
      raise: freeCheck
        ? `Checking is better than raising with ${h} (${desc}). Speculative hands want cheap flops (${eq}). Building a big pot before connecting is risky because you'll miss ~65% of the time. Check, see the flop for free, and play big only when you hit.`
        : `Calling is better than raising with ${h} (${desc}). Speculative hands want cheap flops (${eq}). Building a big pot before connecting is risky because you'll miss ~65% of the time. Call, see the flop affordably, and play big only when you hit.`,
      fold:  `${h} (${desc}) has implied odds. When it hits a hidden strong hand, it can win a big pot. If the price is small, calling beats folding. Only fold if facing a large raise that makes it too expensive to chase the upside.`,
      check: `At least call with ${h} (${desc}). Speculative hands need a cheap flop to realize their value. The goal is to flop a strong hidden hand and win a big pot from an unsuspecting opponent. ${posNote}`,
    }[action];
  } else if (freeCheck) {
    fb = {
      check: `Correct. ${h} (${desc}) is too weak to put more chips in, but you can see the flop for free from the big blind. Take it.`,
      call:  `Correct. ${h} (${desc}) is too weak to put more chips in, but you can see the flop for free from the big blind. Take it.`,
      raise: `${h} (${desc}) is too weak to raise from the big blind. You can see the flop for free, so check and only continue if you connect.`,
      fold:  `Never fold when you can check for free. ${h} (${desc}) is weak, but the flop costs you nothing from the big blind.`,
    }[action];
  } else {
    fb = {
      fold:  `Correct fold. ${h} (${desc}) has about ${eq} and is well behind the hands that keep playing. It rarely makes strong post-flop hands, and when it does hit a pair it's often dominated or outkicked. Save chips for better spots.`,
      call:  `Fold ${h} (${desc}), not call. It has about ${eq} and is behind the hands that bet, with almost no strong-flop combinations. Even when this hand pairs, the pair is usually weak or dominated. Long-term, playing hands like this is a chip-losing strategy.`,
      raise: `${h} (${desc}) isn't a bluffing hand preflop. It's a fold. It has about ${eq} and makes few strong hands on the flop. Raise-bluffing with weak equity is high-variance and unprofitable; fold and wait.`,
      check: `Fold ${h} (${desc}). Don't even check into the pot. It has about ${eq} and is behind the hands that bet. The best outcome is flopping a weak pair that's often dominated. Save chips for hands with genuine potential.`,
    }[action];
  }

  // The big blind's free option: a check costs nothing, so the advice says so
  // (it used to read "At least call" or "Don't check… out of the pot").
  const freeOptionCheck = freeCheck && tier !== 'weak' && (action === 'check' || action === 'call');
  if (freeOptionCheck) {
    fb = isCorrect
      ? `Correct. Checking your option in the big blind is free: ${h} (${desc}) sees the flop at no extra cost. ${tier === 'medium' ? 'Raising is also fine with a hand this good. ' : ''}Look to connect clearly before putting more chips in.`
      : `${h} (${desc}) is strong enough to raise, even though checking your option in the big blind is free. You have ${eq} equity; a raise builds the pot while you're ahead, and a check lets everyone see the flop for nothing.`;
  }

  // Folding the big blind's free option: the check costs nothing, whatever the
  // tier (the speculative text said "only fold if facing a large raise").
  const freeFold = freeCheck && action === 'fold';
  if (freeFold) {
    fb = `Never fold when you can check for free. ${h} (${desc}) sees the flop at no cost from the big blind${
      correctActions.includes('raise') ? (correctActions.includes('check') ? ', and raising is fine too' : ', and it\'s strong enough to raise') : ''}.`;
  }

  const evDelta     = preflopEVDelta(action, correctActions, tier);
  const rating      = getRating(evDelta);
  const shortFeedback = freeFold
    ? `Never fold when you can check for free: ${desc} sees the flop at no cost.`
    : freeOptionCheck
    ? (isCorrect
        ? `Checking your option is free: ${desc} sees the flop for nothing.`
        : `${desc} (${eq}) is strong. Raise; checking your option is free but wins less.`)
    : freeCheck && tier === 'weak'
    ? (action === 'check' || action === 'call'
        ? `${desc} is weak, but the flop is free from the big blind. Checking is right.`
        : action === 'fold'
          ? `Never fold when you can check for free. Check and see the flop.`
          : `${desc} is too weak to raise. Check and see the free flop.`)
    : preflopShortFeedback(action, isCorrect, tier, desc, eq, limping, inPos, freeCheck);
  const sizing = sizingAdvice('preflop', action, correctActions, ctx, { inPosition: inPos });
  return { isCorrect, correctActions, feedback: fb, handInfo: { name: desc, score: null, tier }, evDelta, rating, shortFeedback, sizing };
}

function evalPostflop(street, action, holeCards, board, position, ctx = {}) {
  const { pot = 0, toCall = 0 } = ctx;
  const allCards    = [...holeCards, ...board];
  const madeHand    = evaluateBestHand(allCards) || { score: 0, name: 'High Card', desc: 'high card' };
  // A hand the board makes on its own (K♣Q♣ on A-7-2-7, 3-2 on 5-6-7-8-9) isn't the
  // player's: grade it from what the hole cards add, which is only high cards.
  const boardBest   = board.length >= 3 ? evaluateBestHand(board) : null;
  const playsBoard  = playsTheBoard(holeCards, board, madeHand, boardBest);
  // A pair (or two pair) that's all on the board, with your hole cards only as
  // kickers (A-K on 7-7-2): not quite playing the board, but no pair of your own.
  const kickersOnly = !playsBoard && pairIsTheBoards(holeCards, madeHand);
  const handResult  = playsBoard ? { ...madeHand, playsBoard: true }
                    : kickersOnly ? { ...madeHand, kickersOnly: true } : madeHand;
  const score       = (playsBoard || kickersOnly) ? 0 : madeHand.score;
  const handName    = playsBoard ? 'Playing the board' : kickersOnly ? 'High Card' : madeHand.name;
  const kickerNote  = !kickersOnly ? ''
    : madeHand.score === 1
    ? ` The ${madeHand.desc.replace(/^Pair/, 'pair')} is on the board for everyone, so your hole cards only play as kickers.`
    : ` Both pairs (${madeHand.desc}) are on the board for everyone, so your hole cards only play as kickers.`;
  const boardHandStr = playsBoard
    ? `${/pair|of a kind/i.test(boardBest.name) ? '' : 'a '}${boardBest.name.toLowerCase()} (${boardBest.desc})` : '';
  const streetsLeft = street === 'flop' ? 2 : street === 'turn' ? 1 : 0;
  // On the river there are no cards to come, so there are no outs or draws.
  const { outs, draws } = streetsLeft > 0 ? countDraws(holeCards, board) : { outs: 0, draws: [] };
  const drawEq      = drawEquity(outs, streetsLeft);
  const drawStr     = draws.join(' + ') || null;
  const h           = holeStr(holeCards);
  const bs          = bStr(board);
  const inPos       = position === 'BTN';
  const oppBet      = toCall > 0;           // opponent was the aggressor
  const slStr       = streetsLeft >= 2 ? 'two streets left' : streetsLeft === 1 ? 'one street left' : 'on the river';

  // Board analysis
  const bStruct = boardStructure(board);
  const { hasBoardTrips, hasBoardQuads, hasBoardPair, tripsRank, quadsRank, pairRanks, isWet, flushTex, connected } = bStruct;
  // On the river nothing is still to come: name only a flush (three or more of a
  // suit on the board) or a straight that's already possible, never draws.
  const riverRisk = streetsLeft > 0 ? ''
    : flushTex === 'monotone' ? ' Three cards of one suit are on the board, so a flush is possible.'
    : connected ? ' The board makes a straight possible.' : '';

  // Hand context for special board structures. The board-trips kicker battle is
  // only for a player whose best hand is those same trips: a full house or quads
  // of your own (K-x on 7-7-7-K, 2-2 on 7-7-7-2) is graded as that hand, and a
  // board full house that your cards don't improve is playing the board.
  const tripsBranch = hasBoardTrips && !playsBoard && madeHand.score === 3;
  const handCtx = {};
  if (tripsBranch) handCtx.tripsInfo = tripsScenario(holeCards, tripsRank);

  // Equity estimate against opponent's likely range
  const equity    = estimateEquity(score, handCtx, playsBoard ? { ...bStruct, hasBoardQuads: false } : bStruct, oppBet, drawEq, streetsLeft);
  const equityPct = Math.round(equity * 100);
  const eqLabel   = `~${equityPct}%`;

  // Pot odds (the line that quotes them is built after the grade, below)
  const poReqPct = oppBet && (pot + toCall) > 0 ? Math.round((toCall / (pot + toCall)) * 100) : null;

  // ── correctActions ─────────────────────────────────────────────────────────

  let correctActions;

  if (tripsBranch) {
    const ts = handCtx.tripsInfo;
    if (ts.type === 'quads') {
      correctActions = ['raise', 'call'];
    } else if (ts.type === 'full_house') {
      correctActions = ['raise', 'call'];
    } else {
      // Kicker battle — strength determines correct action
      const ks = ts.kickerStrength;
      if (ks === 'strong') {
        correctActions = oppBet ? ['call', 'raise'] : ['raise', 'call'];
      } else if (ks === 'medium') {
        correctActions = !oppBet ? ['check']
          : equityPct > poReqPct + 2 ? ['call']
          : equityPct >= poReqPct - 4 ? ['call', 'fold']
          : ['fold'];
      } else {
        correctActions = !oppBet ? ['check']
          : equityPct > poReqPct + 2 ? ['call']
          : equityPct >= poReqPct - 4 ? ['fold', 'call']
          : ['fold'];
      }
    }
  } else if (hasBoardQuads && !playsBoard) {
    // Kicker battle — always worth at least calling unless river and pot is huge
    correctActions = oppBet ? ['call', 'raise'] : ['check', 'raise'];
  } else if (score >= 5) {
    correctActions = ['raise', 'call'];
  } else if (score === 4) {
    // Straight — raise/call but be mindful of flush on wet board
    correctActions = isWet && flushTex === 'monotone' ? ['call', 'raise'] : ['raise', 'call'];
  } else if (score === 3) {
    correctActions = ['raise', 'call'];
  } else if (score === 2) {
    // Two pair on paired board: opponent may have trips — be cautious
    if (hasBoardPair && oppBet) {
      correctActions = equityPct > poReqPct + 2 ? ['call']
                     : equityPct >= poReqPct - 4 ? ['call', 'fold']
                     : ['fold'];
    } else {
      correctActions = ['raise', 'call'];
    }
  } else if (score === 1) {
    if (poReqPct != null) {
      // Good odds: call. Raising one pair into a bet is over-aggressive (the feedback says so).
      correctActions = equityPct > poReqPct + 2 ? ['call']
                     : equityPct > poReqPct - 4 ? ['call', 'fold']
                     : ['fold'];
    } else {
      // No bet: an overpair or top pair (a pair at least as high as the board's top
      // card, made with a hole card) can bet for value; checking is fine too. Other
      // pairs check (B13: A-A on K-7-2 was "betting mostly gets called by better hands").
      const pairVal  = madeHand.tiebreak?.[1];
      const topBoard = Math.max(...board.map(c => RV[c.rank]));
      const valuePair = pairVal >= topBoard && holeCards.some(c => RV[c.rank] === pairVal);
      correctActions = valuePair ? ['check', 'raise'] : ['check'];
    }
  } else if (poReqPct != null) {
    // High card / draw facing a bet: the price decides. A draw calls when its
    // equity beats the pot odds (a big draw may also raise), it's a close call
    // within a few points, and a fold when the price is too steep — at any draw
    // size (a big draw used to be "call" at any price). The bands match the
    // feedback text below.
    if (drawStr) {
      correctActions = equityPct > poReqPct + 2 ? (drawEq >= 0.28 ? ['call', 'raise'] : ['call'])
                     : equityPct >= poReqPct - 4 ? ['call', 'fold']
                     : ['fold'];
    } else {
      // No pair or draw: fold, unless the bet is so small that even this little
      // equity beats the price.
      correctActions = equityPct > poReqPct + 2 ? ['call']
                     : equityPct >= poReqPct - 2 ? ['fold', 'call']
                     : ['fold'];
    }
  } else {
    // High card / draw with no bet to face: take the free card.
    correctActions = drawEq >= 0.28 ? ['check', 'raise'] : ['check'];
  }
  // No bet to face: folding is never right (the check is free). A strong made
  // hand (two pair or better) should bet, so checking it isn't one of the right
  // plays either (the advice says to bet). The board-trips kicker battle and
  // board quads keep their own lists, since checking can be right there.
  if (!oppBet) {
    if (score >= 2 && !tripsBranch && !(hasBoardQuads && !playsBoard)) {
      const betOnly = correctActions.filter(a => a !== 'call' && a !== 'check');
      if (betOnly.length) correctActions = betOnly;
    }
    correctActions = freeCheckActions(correctActions);
  } else {
    // Facing a bet there is no Check button, so check is never one of the right
    // plays (the review read "Call or Check", B2). A list left empty calls.
    const legal = correctActions.filter(a => a !== 'check');
    correctActions = legal.length ? legal : ['call'];
  }

  const isCorrect = correctActions.includes(action);

  // Pot odds line. Its verdict follows the price, except for a hand the grade
  // keeps at any price (call listed, fold not): there a steep price doesn't make
  // folding right, so it says so instead of "price is too steep" (B25).
  const keepsAnyPrice = correctActions.includes('call') && !correctActions.includes('fold');
  const poLine   = poReqPct != null
    ? `Pot odds: ${poReqPct}% (${fmt(toCall)} to call a ${fmt(pot)} pot), your equity is ${eqLabel}, so ${
        equity * 100 > poReqPct + 2 ? 'calling is +EV'
        : equity * 100 < poReqPct - 2 ? (keepsAnyPrice ? 'this hand is too strong to fold at this price' : 'price is too steep')
        : 'it\'s close'}.`
    : null;

  // ── feedback ───────────────────────────────────────────────────────────────

  let fb = '';

  // ── Board trips: kicker battle / full house / quads ──────────────────────
  if (tripsBranch) {
    const ts     = handCtx.tripsInfo;
    const trName = rankName(RV[tripsRank]);
    const oppRangeNote = oppBet ? 'Opponent bet. Their range includes strong kickers and occasional full houses.' : 'Opponent checked. Their range leans toward weak kickers.';

    if (ts.type === 'quads') {
      const kickNote = ts.kicker ? ` Your other hole card (${rankName(ts.kicker)}) is irrelevant. You hold four of a kind.` : '';
      fb = action === 'fold'
        ? `You hold the case ${trName} for four of a kind (${ts.label}) on ${bs}! Folding four of a kind is a huge mistake; this is almost always the winning hand.${kickNote}`
        : action === 'check'
        ? `You hold the case ${trName} for four of a kind (${ts.label}) on ${bs}.${kickNote} Checking away near-the-nuts is a big missed value spot. Raise or at minimum bet to build the pot.`
        : `Correct. With ${h} on ${bs}, you hold the case ${trName} for four of a kind (${ts.label}): ${eqLabel} equity. Almost nothing beats you; extract maximum value.${kickNote}`;

    } else if (ts.type === 'full_house') {
      const tripsNameLower = rankName(RV[tripsRank]).toLowerCase() + 's';
      const pairName       = rankName(ts.pairVal) + 's';
      const beatNote       = oppBet
        ? `Opponent could hold a higher pocket pair than your ${pairName} (a better full house), or the case ${trName} for quads. Both are rare. ${eqLabel} equity overall.`
        : `Opponent checked, making a higher full house or quads very unlikely. ${eqLabel} equity.`;
      fb = (action === 'fold')
        ? `With ${h} on ${bs}, your pocket pair gives you a full house: ${ts.label}. Folding a full house is a serious error. ${beatNote} ${poLine ?? ''}`
        : (action === 'check')
        ? `${h} makes a full house (${ts.label}) on a board of ${bs}: ${eqLabel} equity. ${beatNote} Checking this strong hand leaves value on the table; bet or raise.`
        : `${h} makes a full house (${ts.label}) on ${bs}. ${beatNote} ${action === 'raise' ? 'Raising is correct: you\'re a strong favorite, build the pot.' : 'Calling is fine; raising extracts more value.'} ${poLine ?? ''}`;

    } else {
      // Kicker battle
      const { kicker, kicker2, kickerStrength } = ts;
      // Only the board's side cards above your kicker play instead of it (B11: the
      // text listed none at all on a 2-2-2 flop, or ones below the kicker).
      const higherSide = board.filter(c => c.rank !== tripsRank).map(c => RV[c.rank])
        .filter(v => v > kicker).sort((a,b)=>b-a);
      const kickerPlay = kickerStrength === 'strong'
        ? `Your ${rankName(kicker)} kicker is strong. It likely dominates most of the opponent's range and will win most kicker battles.`
        : kickerStrength === 'medium'
        ? `Your ${rankName(kicker)} kicker is medium. You'll win roughly half of kicker battles against a typical range.`
        : higherSide.length
        ? `Your best hole card is ${rankName(kicker)}, a weak kicker. The board's ${[...new Set(higherSide)].map(rankName).join('-')} ${higherSide.length > 1 ? 'play' : 'plays'} above it, so you're at a disadvantage in the kicker battle.`
        : `Your best hole card is ${rankName(kicker)}, a weak kicker: most hands that bet or call here hold a higher one.`;

      const mathLine = poLine ? `${eqLabel} equity. ${poLine}` : `${eqLabel} equity.`;

      // The medium and weak kickers are priced like one pair (B3), so these texts
      // follow the grade: a fold can be right when the price is more than they win.
      const kb = `Board of ${bs} has trip ${trName}s. Kicker battle. ${kickerPlay} ${mathLine}`;
      if (action === 'fold') {
        fb = !oppBet
          ? `Never fold when you can check for free. ${kb}`
          : isCorrect
          ? `${kb} Folding is fine: the price (${poReqPct}%) is more than a ${kickerStrength} kicker wins here.`
          : `${kb} With a ${kickerStrength} kicker (${eqLabel}), folding gives up too much equity: ${correctActions.includes('raise') ? 'call or raise' : 'call'}.`;
      } else if (action === 'raise') {
        fb = kickerStrength === 'strong'
          ? `${kb} ${oppBet ? 'Raising' : 'Betting'} is reasonable. Your ${rankName(kicker)} kicker should win enough kicker battles to justify the aggression.`
          : `${kb} ${oppBet ? 'Raising' : 'Betting'} with a ${kickerStrength} kicker is over-aggressive. You're not a big enough favorite to build a large pot here. ${
              !oppBet ? 'Check instead.' : correctActions.includes('call') ? (correctActions.includes('fold') ? 'Call or fold instead.' : 'Call instead.') : 'Fold instead.'}`;
      } else if (action === 'call') {
        fb = kickerStrength === 'strong'
          ? `${kb} Calling is solid; raising is also reasonable to extract value from weaker kickers.`
          : isCorrect
          ? `${kb} Calling is fine at this price. A ${kickerStrength} kicker wins often enough${correctActions.includes('fold') ? ', though folding is close' : ''}.`
          : `${kb} Calling with a ${kickerStrength} kicker at this price is a losing play long-term. Fold.`;
      } else {
        // check
        fb = kickerStrength === 'strong'
          ? `${kb} Checking with a strong kicker is a little passive. Betting gets value from the weaker kickers in their range.`
          : `${kb} Checking is reasonable with a ${kickerStrength} kicker; pot control makes sense in this marginal spot.`;
      }
    }

  // ── Board quads: pure kicker battle ─────────────────────────────────────
  } else if (hasBoardQuads && !playsBoard) {
    const qName = rankName(RV[quadsRank]);
    const holeVals = holeCards.map(c => RV[c.rank]).sort((a,b)=>b-a);
    const playerKicker = holeVals[0];
    const kickerStr = rankName(playerKicker);
    const isAce = playerKicker === 14;
    if (action === 'fold') {
      fb = `${oppBet ? '' : 'Never fold when you can check for free. '}Board of ${bs} has four ${qName}s. Everyone has quads; the winner is decided by kicker alone. Your best kicker is ${kickerStr}. ${isAce ? 'With an Ace kicker you have the best possible kicker. Never fold.' : 'Folding gives up your kicker equity entirely.'}`;
    } else {
      fb = `Board of ${bs} has four ${qName}s. Pure kicker battle. Your kicker is ${kickerStr} (${eqLabel} equity). ${isAce ? `Ace is the best possible kicker: ${oppBet ? 'raise' : 'bet'} for value.` : `Evaluate whether ${kickerStr} beats the likely range before committing heavily.`} ${poLine ?? ''}`;
    }

  // ── The board's own hand: the hole cards add only kickers ────────────────
  } else if (playsBoard) {
    const boardNote = `${h} on ${bs}. The board itself makes ${boardHandStr} and your hole cards don't improve it, so you're playing the board: your opponent has at least the same hand.`;
    const drawNote  = drawStr ? ` You still have a ${drawStr} (${outs} outs, ~${equityPct}% equity, ${slStr}).` : '';
    const v = {
      fold:  isCorrect
        ? `Folding is right: with nothing of your own you can split the pot at best, and a bet usually means they have more. ${poLine ?? ''}`
        : oppBet
        ? `Don't fold: ${poLine ?? ''} ${drawStr ? 'Your draw gives you enough equity to continue.' : 'The bet is small enough that the split is worth the call.'}`
        : `Never fold when you can check for free.`,
      call:  isCorrect
        ? `Calling is fine here. ${poLine ?? ''}`
        : `Calling with only the board's hand is a losing play. Anything that connects with the board beats you, and the rest split. ${poLine ? poLine + ' ' : ''}Fold instead.`,
      check: `Checking is right. Your hole cards add nothing to the board, so there's no value in betting.`,
      raise: isCorrect
        ? `A semi-bluff ${oppBet ? 'raise' : 'bet'} can work with your draw. ${poLine ?? ''}`
        : `${oppBet ? 'Raising' : 'Betting'} here is a pure bluff. Your hole cards add nothing to the board's hand. ${oppBet ? 'Fold instead.' : 'Check instead.'}`,
    }[action];
    fb = `${boardNote}${drawNote} ${v}`;

  // ── Four of a kind / Straight flush / Royal flush ────────────────────────
  } else if (score >= 7) {
    const v = {
      raise: `Correct. Extract maximum value. Build the pot as aggressively as the situation allows.`,
      call:  `Calling is fine; raising extracts significantly more value with such a dominant hand.`,
      check: `Checking ${handName} is a costly slow-play. It occasionally works for deception, but it mostly ${streetsLeft === 0 ? 'misses value from worse hands' : 'gives opponents free cards'}. Bet or raise.`,
      fold:  `Never fold ${handName}. This is one of the strongest hands in poker. Folding here is a huge mistake.`,
    }[action];
    fb = `${h} makes ${handName} (${handResult.desc}) on ${bs}: ${eqLabel} equity. ${v}`;

  // ── Full house ───────────────────────────────────────────────────────────
  } else if (score === 6) {
    const quadsRisk = hasBoardPair
      ? ` The board is paired. If opponent holds the board-pair rank as a pocket pair they have quads, but this is extremely rare.`
      : '';
    const v = {
      raise: `Raising is correct. You're a ${eqLabel} favorite; build the pot.${quadsRisk}`,
      call:  `Calling is reasonable, but raising extracts more value from a dominant hand.${quadsRisk} ${poLine ?? ''}`,
      check: `Don't slow-play a full house on ${bs}: ${eqLabel} equity. Bet to build the pot.${quadsRisk}`,
      fold:  `Never fold a full house on ${bs}. ${poLine ?? 'You\'re a strong favorite. Folding gives up enormous equity.'}`,
    }[action];
    fb = `${h} makes a full house (${handResult.desc}) on ${bs}: ${eqLabel} equity. ${v}`;

  // ── Flush ────────────────────────────────────────────────────────────────
  } else if (score === 5) {
    const sfNote = connected ? ` The board is connected. Straight flush is theoretically possible but very rare; don't over-weight it.` : '';
    const v = {
      raise: `Good raise. Your flush is a ${eqLabel} favorite. Build the pot${streetsLeft > 0 ? ' and charge any hands chasing a full house' : ' while worse hands can still pay you'}.`,
      call:  `Your flush (${eqLabel}) warrants raising to ${streetsLeft === 0 ? 'get more value from worse hands' : 'deny free cards and extract value'}. Calling is fine if you fear a re-raise bluff. ${poLine ?? ''}`,
      check: `Don't check a flush on ${bs}: ${eqLabel} equity. ${streetsLeft > 0 ? 'Bet to build the pot and charge any remaining draws or lesser made hands.' : 'Bet to get value from lesser made hands.'}`,
      fold:  `Never fold a flush on ${bs}: ${eqLabel} equity. This is one of the strongest possible holdings.`,
    }[action];
    fb = `${h} makes a flush (${handResult.desc}) on ${bs}: ${eqLabel} equity.${sfNote} ${v}`;

  // ── Straight ─────────────────────────────────────────────────────────────
  } else if (score === 4) {
    // A made flush needs three of a suit on the board; two of a suit is only a
    // flush draw, which matters only while cards are still to come.
    const flushWarn = flushTex === 'monotone'
      ? ` Warning: three cards of one suit are on the board, so a flush is possible.`
      : flushTex === 'two-tone' && streetsLeft > 0
      ? ` The board has a flush draw. Charge it now.` : '';
    const v = {
      raise: `Good raise. Your straight (${eqLabel}) is strong. Build the pot while you're favored.`,
      call:  `Calling with your straight (${eqLabel}) on ${bs} is fine, but raising gets more value${flushTex === 'monotone' ? ' unless they already have the flush' : ''}. ${poLine ?? ''}`,
      check: `Don't check a straight on ${bs}${streetsLeft === 0 ? '. Bet to get value from worse hands' : flushWarn ? '. Bet now to charge the flush draws' : '. Bet to build the pot and protect your hand'}.`,
      fold:  `Never fold a straight on ${bs}: ${eqLabel} equity. This is a very strong hand.`,
    }[action];
    fb = `${h} makes a straight (${handResult.desc}) on ${bs}: ${eqLabel} equity.${flushWarn} ${v}`;

  // ── Three of a kind (from hole cards + board) ────────────────────────────
  } else if (score === 3) {
    const fullHouseRisk = hasBoardPair
      ? ` The board is paired. Opponent could hold the board-pair rank as a pocket pair for a full house.`
      : '';
    const wetNote = streetsLeft > 0
      ? (isWet ? ` This ${flushTex !== 'rainbow' ? flushTex : 'connected'} board has live draws. Charge them now.` : '')
      : riverRisk;
    const v = {
      raise: `Good raise with trips on ${bs} (${eqLabel}).${fullHouseRisk}${wetNote}`,
      call:  `Calling with trips (${eqLabel}) is fine, but trips is strong enough to raise.${fullHouseRisk}${wetNote} ${poLine ?? ''}`,
      check: `Don't check three of a kind on ${bs}: ${eqLabel} equity.${fullHouseRisk}${wetNote} ${inPos ? 'In position, take the lead.' : 'Out of position, lead out rather than check-fold to a bet.'}`,
      fold:  `Never fold trips on ${bs}: ${eqLabel} equity.${fullHouseRisk} Folding here is a serious error.`,
    }[action];
    fb = `${h} makes three of a kind (${handResult.desc}) on ${bs}: ${eqLabel} equity. ${v}`;

  // ── Two pair ─────────────────────────────────────────────────────────────
  } else if (score === 2) {
    const pairedBoardWarn = hasBoardPair
      ? ` The board has a pair of ${rankName(RV[pairRanks[0]])}s. Opponent could hold that rank for trips or better.`
      : '';
    const wetWarn = hasBoardPair ? ''
      : streetsLeft > 0 ? (isWet ? ` This ${flushTex !== 'rainbow' ? flushTex : 'connected'} board has draws that could outdraw you.` : '')
      : riverRisk;
    const v = {
      raise: hasBoardPair && oppBet
        ? `Raising two pair on a paired board vs a bet (${eqLabel}) is risky.${pairedBoardWarn} ${correctActions.includes('call') ? 'Calling is safer, since they may have trips already.' : 'Fold instead. They may have trips already, and the price is too steep.'} ${poLine ?? ''}`
        : `Good raise with two pair (${eqLabel}).${pairedBoardWarn}${wetWarn} Build the pot while you're ahead.`,
      // On a paired board facing a bet the price decides (B4), so the call text
      // follows the grade instead of saying two pair is "worth raising".
      call:  hasBoardPair && oppBet
        ? (isCorrect
            ? `Calling is right on this paired board. Raising into possible trips is risky.${pairedBoardWarn} ${poLine ?? ''}`
            : `Calling with two pair on this paired board costs more than it wins.${pairedBoardWarn} ${poLine ?? ''} Fold instead.`)
        : `Calling with two pair (${eqLabel}) on ${bs} is fine, but raising builds the pot while you're ahead.${pairedBoardWarn}${wetWarn} ${poLine ?? ''}`,
      check: hasBoardPair && oppBet
        ? `Checking is not an option when facing a bet. You need to call or fold. Two pair (${eqLabel}).${pairedBoardWarn} ${poLine ?? ''}`
        : `Two pair deserves a bet on ${bs}: ${eqLabel} equity.${pairedBoardWarn}${wetWarn} ${streetsLeft === 0 ? 'Checking misses value from worse hands.' : 'Checking gives opponents free cards.'}`,
      fold:  isCorrect
        ? `Folding two pair on a paired board facing a bet is fine here.${pairedBoardWarn} ${poLine ?? ''} ${equityPct < poReqPct ? `Your equity (${eqLabel}) doesn't cover the price.` : 'Calling is just as good.'}`
        : `Don't fold two pair on ${bs}.${pairedBoardWarn} ${poLine ?? 'This is a strong hand; folding gives up a large equity edge.'}`,
    }[action];
    fb = `${h} makes two pair (${handResult.desc}) on ${bs}: ${eqLabel} equity. ${v}`;

  // ── One pair ─────────────────────────────────────────────────────────────
  } else if (score === 1) {
    // The draw is part of the hand's equity (eqLabel); one number per card (B7).
    const drawNote = drawStr
      ? ` Plus ${drawStr} (${outs} outs, ${slStr}).`
      : '';
    const pairedNote = hasBoardPair ? ` Board has a pair. Opponent could have trips.` : '';
    const wetNote    = hasBoardPair ? ''
      : streetsLeft > 0 ? (isWet ? ` ${flushTex !== 'rainbow' ? 'Flush' : 'Straight'} draws are live. One pair is vulnerable.` : '')
      : riverRisk;

    const v = {
      raise: isCorrect
        ? `Betting ${madeHand.desc.replace(/^Pair/, 'a pair')} for value is good: worse pairs${streetsLeft > 0 ? ' and draws' : ''} call.${drawNote}${wetNote} Checking is fine too.`
        : `${oppBet ? 'Raising' : 'Betting'} with one pair (${eqLabel}) on ${bs} is over-aggressive.${drawNote}${pairedNote}${wetNote} Control the pot. One pair rarely survives big pots.`,
      call:  poReqPct != null
        ? (equityPct > poReqPct + 2
            ? `Good call. ${poLine} One pair (${eqLabel}) is sufficient to call this bet.${drawNote}${pairedNote}${wetNote}`
            : equityPct >= poReqPct - 4
            ? `Calling with one pair on ${bs} is borderline. ${poLine}${drawNote}${pairedNote}${wetNote} It's close. Calling is acceptable but keep the pot small.`
            : `Calling with one pair on ${bs} is too expensive. ${poLine}${drawNote}${pairedNote}${wetNote} Fold and look for better spots.`)
        : `Calling with one pair (${eqLabel}) on ${bs} is marginal.${drawNote}${pairedNote}${wetNote} Keep the pot small. Don't over-commit.`,
      check: `Checking with one pair (${eqLabel}) on ${bs} is solid pot control.${drawNote}${pairedNote}${wetNote} ${correctActions.includes('raise') ? 'A value bet is also good with a pair this high.' : inPos ? 'In position, checking to control pot size is correct.' : 'Out of position, checking keeps the pot small.'}`,
      fold:  poReqPct != null
        ? (equityPct > poReqPct + 2
            ? `Don't fold one pair on ${bs}: ${poLine.charAt(0).toLowerCase()}${poLine.slice(1)}${drawNote} Your equity beats the price; calling is correct.`
            : equityPct < poReqPct - 4
            ? `Folding one pair on ${bs} is correct. ${poLine}${drawNote}${pairedNote}${wetNote}`
            : `Folding one pair on ${bs} may be correct. ${poLine}${drawNote}${pairedNote}${wetNote} The math is close. Folding is reasonable if the board is dangerous.`)
        : `Folding one pair with no bet to call is wrong: ${streetsLeft === 0 ? 'check and see the showdown for free' : 'check to see a free card'}.${drawNote}${pairedNote}`,
    }[action];
    fb = `${h} makes one pair (${handResult.desc}) on ${bs}: ${eqLabel} equity. ${v}`;

  // ── High card / draws / air ───────────────────────────────────────────────
  } else {
    if (drawStr) {
      // One equity number per card: the same figure the grade, the pot-odds line
      // and the short text use (B7: "8% draw equity" beside "your equity: ~16%").
      const drawDesc = `${outs} outs (${drawStr}, ~${equityPct}% equity, ${slStr})`;
      const v = {
        call:  poReqPct != null
          ? (equityPct > poReqPct + 2
              ? `Good call. ${poLine} ${drawDesc}. Your draw's equity justifies the price. Look to extract further value when you complete the draw.`
              : equityPct >= poReqPct - 4
              ? `Calling to chase ${drawStr} is borderline. ${poLine} Consider implied odds (future pot winnings if you hit) before calling.`
              : `Calling to chase ${drawStr} is too expensive. ${poLine} Consider folding unless implied odds are very strong.`)
          : `With ${h} and ${drawDesc} on ${bs}, calling to see more cards is justified. You have real equity even without a made hand.`,
        raise: correctActions.includes('raise')
          ? `Semi-bluffing with ~${equityPct}% equity plus fold equity can work. You're not without resources. ${poLine ?? ''} Only ${oppBet ? 'raise' : 'bet'} if you expect opponent to fold reasonably often; otherwise ${oppBet ? 'calling' : 'checking'} is lower variance.`
          : `Don't ${oppBet ? 'raise' : 'bet'} with only ~${equityPct}% equity and no pair. You don't have enough equity to build a large pot: ${
              !oppBet ? 'check to improve cheaply' : correctActions.includes('call') ? 'call to improve cheaply' : 'fold instead'}.`,
        check: streetsLeft === 0
          ? `Missed draw. Checking to fold is correct on the river. Without a pair there's no showdown value.`
          : `Taking a free card is ${correctActions.includes('raise') ? 'fine here; a semi-bluff bet is also good' : 'ideal here'}. If they bet, calling is right when the price needs less than your ~${equityPct}%.`,
        fold:  poReqPct != null && equityPct > poReqPct + 2
          ? `Don't fold: ${poLine.charAt(0).toLowerCase()}${poLine.slice(1)} Your equity (~${equityPct}%) beats the ${poReqPct}% the price needs. Calling is correct.`
          : poReqPct != null && equityPct < poReqPct - 4
          ? `Folding is correct. ${poLine} The draw equity doesn't justify the price. Consider implied odds only if you expect to win a very large pot when you hit.`
          : poReqPct != null
          ? `It's close. ${poLine} Folding is fine; calling is also reasonable if you expect to win more when you hit.`
          : `Never fold when you can check for free. Take the free card and see if you hit.`,
      }[action];
      fb = `${h} on ${bs}. No pair, but ${drawDesc}.${kickerNote} ${v}`;
    } else {
      // Complete air
      // (No draws on the river: no cards are to come.)
      const noEqNote = `${h} on ${bs}. No pair${kickersOnly ? ' of your own' : ''}${streetsLeft > 0 ? ', no significant draw' : ''} (${eqLabel} equity)`;
      // Facing a bet, the price decides (the same bands as the grade): a bet so
      // small that even this equity beats the pot odds is a call; close is either.
      const priceGood  = poReqPct != null && equityPct > poReqPct + 2;
      const priceClose = poReqPct != null && !priceGood && equityPct >= poReqPct - 2;
      const v = {
        fold:  priceGood
          ? `${noEqNote}.${kickerNote} ${poLine} The bet is so small that folding gives up more than it saves. Calling is better.`
          : priceClose
          ? `Folding is fine. ${noEqNote}.${kickerNote} ${poLine} Calling a bet this small is also reasonable.`
          : oppBet
          ? `Correct fold. ${noEqNote}.${kickerNote} ${inPos ? 'Even in position' : 'Especially out of position'}, there is no equity to justify investing chips here. Save them for better spots.`
          : `Never fold when you can check for free. ${noEqNote}.${kickerNote}`,
        check: `Checking is correct. ${noEqNote}, so don't put chips in without equity.${kickerNote} Be ready to fold to any bet; this board hasn't connected with your hand.`,
        call:  priceGood
          ? `${noEqNote}.${kickerNote} ${poLine} The price is small enough that calling is fine even without a pair or draw. But don't put in more unless you improve.`
          : priceClose
          ? `${noEqNote}.${kickerNote} ${poLine} Calling a bet this small or folding are both reasonable.`
          : `${noEqNote}.${kickerNote} ${poLine ? poLine + ' ' : ''}Calling without a pair or draw is a losing play. You're a large underdog with almost no way to improve to a winning hand. Fold instead.`,
        raise: `${noEqNote}.${kickerNote} Raising is a pure bluff with almost no backup equity. ${inPos ? 'An occasional position bluff can work, but without any draw or pair the risk/reward is poor.' : 'Out of position bluffing with no equity is very difficult to make profitable.'} ${oppBet ? 'Fold instead.' : 'Check instead.'}`,
      }[action];
      fb = v;
    }
  }

  const evDelta       = postflopEVDelta(action, correctActions, score, equity, pot, toCall, ctx.bigBlind ?? BIG_BLIND);
  const rating        = getRating(evDelta);
  const shortFeedback0 = playsBoard && !drawStr
    ? (isCorrect
        ? `Playing the board (${boardBest.name.toLowerCase()}, ${equityPct}% equity). Your hole cards add nothing; ${action} is right.`
        : action === 'raise'
        ? `${toCall > 0 ? 'Raising' : 'Betting'} with only the board's ${boardBest.name.toLowerCase()} is a bluff: ${toCall > 0 ? 'fold' : 'check'} instead.`
        : action === 'call'
        ? `The board's ${boardBest.name.toLowerCase()} isn't your hand (${equityPct}%). Calling loses; fold.`
        : postflopShortFeedback(action, isCorrect, score, equity, toCall, pot, outs, draws, handName, streetsLeft, correctActions))
    : postflopShortFeedback(action, isCorrect, score, equity, toCall, pot, outs, draws, handName, streetsLeft, correctActions);
  // With no bet to face the Raise button is a bet, so the advice says "bet" (B5).
  const tidy = t => (oppBet ? t : noBetWords(t)).replace(/\s{2,}/g, ' ').replace(/\s+([.,])/g, '$1').trim();
  const shortFeedback = tidy(shortFeedback0);
  fb = tidy(fb);
  // Draws are live only while cards are to come (B12: river sizing spoke of draws).
  const sizing = sizingAdvice(street, action, correctActions, ctx, { inPosition: inPos, score, isWet: isWet && streetsLeft > 0, drawEq });
  return { isCorrect, correctActions, feedback: fb, handInfo: handResult, outs, draws, drawEquity: drawEq, equity, evDelta, rating, shortFeedback, sizing };
}
