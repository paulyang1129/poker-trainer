// Opponent AI, GTO preflop ranges, deck utilities, and hand comparison for the trainer.
import { RANKS, SUITS, evaluateBestHand } from './handEvaluator';

const RV  = { '2':2,'3':3,'4':4,'5':5,'6':6,'7':7,'8':8,'9':9,'T':10,'J':11,'Q':12,'K':13,'A':14 };
const RL  = { '2':'2','3':'3','4':'4','5':'5','6':'6','7':'7','8':'8','9':'9','T':'10','J':'J','Q':'Q','K':'K','A':'A' };
const RSY = { s:'♠', h:'♥', d:'♦', c:'♣' };

export function cardStr(c) { return `${RL[c.rank]}${RSY[c.suit]}`; }

// ── Constants ────────────────────────────────────────────────────────────────

export const BIG_BLIND   = 1000;
export const SMALL_BLIND = 500;

export function fmt(n) {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(2)}M`;
  if (n >= 10_000)    return `${Math.round(n / 1_000)}K`;
  if (n >= 1_000)     return `${(n / 1_000).toFixed(1)}K`;
  return n.toLocaleString();
}

// ── Deck ────────────────────────────────────────────────────────────────────

export function createDeck() {
  const deck = SUITS.flatMap(suit => RANKS.map(rank => ({ rank, suit })));
  for (let i = deck.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }
  return deck;
}

// Cards visible on the board at a given street (returns 0–5 cards).
export function getBoardAtStreet(board, street) {
  if (street === 'preflop') return [];
  if (street === 'flop')    return board.slice(0, 3);
  if (street === 'turn')    return board.slice(0, 4);
  return board.slice(0, 5);
}

// ── Board texture (used by AI to size bets) ───────────────────────────────────

function boardTexture(board) {
  if (!board.length) return { isWet: false, flushTexture: 'rainbow', isPaired: false, connected: false };
  const vals  = board.map(c => RV[c.rank]);
  const suits = board.map(c => c.suit);
  const sc = {};
  suits.forEach(s => { sc[s] = (sc[s] || 0) + 1; });
  const maxSuit      = Math.max(...Object.values(sc));
  const flushTexture = maxSuit >= 3 ? 'monotone' : maxSuit === 2 ? 'two-tone' : 'rainbow';
  const vc = {};
  vals.forEach(v => { vc[v] = (vc[v] || 0) + 1; });
  const isPaired = Object.values(vc).some(c => c >= 2);
  const uv = [...new Set(vals)].sort((a, b) => a - b);
  let connected = false;
  for (let i = 0; i <= uv.length - 3; i++) {
    if (uv[i + 2] - uv[i] <= 4) { connected = true; break; }
  }
  if (uv.length === 2 && uv[1] - uv[0] <= 2) connected = true;
  const isWet = flushTexture !== 'rainbow' || connected;
  return { flushTexture, isPaired, connected, isWet };
}

// Lightweight draw detector for the AI (avoids importing from decisionAnalyzer)
function countOutsSimple(holeCards, board) {
  const allCards = [...holeCards, ...board];
  let outs = 0;
  const sc = {};
  allCards.forEach(c => { sc[c.suit] = (sc[c.suit] || 0) + 1; });
  if (Object.values(sc).some(n => n === 4)) outs += 9;
  const vals = [...new Set(allCards.map(c => RV[c.rank]))];
  const hasAce = vals.includes(14);
  const allVals = [...new Set(hasAce ? [...vals, 1] : vals)].sort((a, b) => a - b);
  for (let lo = 1; lo <= 10; lo++) {
    const win = [lo, lo+1, lo+2, lo+3, lo+4];
    const have = win.filter(v => allVals.includes(v));
    if (have.length === 4) {
      const missing = win.find(v => !allVals.includes(v));
      const isOE = missing === lo || missing === lo + 4;
      outs += isOE ? 8 : 4;
      break;
    }
  }
  return Math.min(outs, 15);
}

// ── Hand comparison (showdown) ───────────────────────────────────────────────

const _RV = {'2':2,'3':3,'4':4,'5':5,'6':6,'7':7,'8':8,'9':9,'T':10,'J':11,'Q':12,'K':13,'A':14};

function _combos(arr, k) {
  if (k === 0) return [[]];
  if (arr.length < k) return [];
  const [h, ...t] = arr;
  return [..._combos(t, k - 1).map(c => [h, ...c]), ..._combos(t, k)];
}

function _score5(hand) {
  const vals = hand.map(c => _RV[c.rank]).sort((a, b) => b - a);
  const isFlush = new Set(hand.map(c => c.suit)).size === 1;
  let straight = false, sHigh = vals[0];
  if (new Set(vals).size === 5) {
    if (vals[0] - vals[4] === 4) { straight = true; }
    else if (vals[0] === 14 && vals[1] === 5 && vals[4] === 2) { straight = true; sHigh = 5; }
  }
  const cm = {};
  vals.forEach(v => { cm[v] = (cm[v] || 0) + 1; });
  const grps = Object.entries(cm).map(([v, c]) => [+v, c]).sort((a, b) => b[1] - a[1] || b[0] - a[0]);
  const ord = grps.flatMap(([v, c]) => Array(c).fill(v));
  if (isFlush && straight) return sHigh === 14 ? [9, 14] : [8, sHigh];
  if (grps[0][1] === 4)                            return [7, ...ord];
  if (grps[0][1] === 3 && (grps[1]||[])[1] === 2)  return [6, ...ord];
  if (isFlush)                                     return [5, ...vals];
  if (straight)                                    return [4, sHigh];
  if (grps[0][1] === 3)                            return [3, ...ord];
  if (grps[0][1] === 2 && (grps[1]||[])[1] === 2)  return [2, ...ord];
  if (grps[0][1] === 2)                            return [1, ...ord];
  return [0, ...vals];
}

function _bestScore(cards) {
  const hands = cards.length >= 5 ? _combos(cards, 5) : [cards];
  return hands.reduce((best, hand) => {
    const s = hand.length === 5 ? _score5(hand) : [0, ...hand.map(c => _RV[c.rank]).sort((a, b) => b - a)];
    if (!best) return s;
    for (let i = 0; i < Math.max(best.length, s.length); i++) {
      if ((s[i] || 0) > (best[i] || 0)) return s;
      if ((s[i] || 0) < (best[i] || 0)) return best;
    }
    return best;
  }, null);
}

// Returns 'win' | 'lose' | 'split'
export function compareHands(playerCards, oppCards) {
  const ps = _bestScore(playerCards);
  const os = _bestScore(oppCards);
  if (!ps || !os) return 'split';
  const len = Math.max(ps.length, os.length);
  for (let i = 0; i < len; i++) {
    if ((ps[i] || 0) > (os[i] || 0)) return 'win';
    if ((ps[i] || 0) < (os[i] || 0)) return 'lose';
  }
  return 'split';
}

// ── GTO Preflop Ranges ────────────────────────────────────────────────────────

// BTN HU opening range: pocket pairs, suited aces, broadway hands,
// suited connectors 67s+, suited one-gappers 57s+, key offsuit broadways.
function isInBTNRange(c1, c2) {
  const hi = Math.max(RV[c1.rank], RV[c2.rank]);
  const lo = Math.min(RV[c1.rank], RV[c2.rank]);
  const suited = c1.suit === c2.suit;

  if (hi === lo) return true;                            // All pocket pairs
  if (suited && hi === 14) return true;                  // A2s–AKs
  if (suited && hi >= 10 && lo >= 10) return true;       // JTs, QJs, QTs, KTs+, ATs+
  if (suited && hi === 13 && lo >= 8) return true;       // K8s+
  if (suited && hi === 12 && lo >= 8) return true;       // Q8s+
  if (suited && hi - lo === 1 && lo >= 6) return true;   // Suited connectors 67s+
  if (suited && hi - lo === 2 && lo >= 5) return true;   // Suited one-gappers 57s+
  if (!suited && hi === 14 && lo >= 10) return true;     // ATo–AKo
  if (!suited && hi === 13 && lo >= 11) return true;     // KJo, KQo
  if (!suited && hi === 12 && lo === 11) return true;    // QJo
  return false;
}

// BB 3-bet range vs BTN open (value 3bets + suited-ace bluffs)
function isBB3bet(c1, c2) {
  const hi = Math.max(RV[c1.rank], RV[c2.rank]);
  const lo = Math.min(RV[c1.rank], RV[c2.rank]);
  const suited = c1.suit === c2.suit;

  if (hi === lo && hi >= 12) return true;                // QQ+
  if (hi === 14 && lo === 13) return true;               // AK (any)
  if (suited && hi === 14 && lo === 12) return true;     // AQs
  if (suited && hi === 14 && lo <= 5) return true;       // A2s–A5s (bluff 3bets)
  return false;
}

// BB calling range vs BTN open (defends but doesn't 3bet)
function isBBCall(c1, c2) {
  const hi = Math.max(RV[c1.rank], RV[c2.rank]);
  const lo = Math.min(RV[c1.rank], RV[c2.rank]);
  const suited = c1.suit === c2.suit;

  if (hi === lo) return true;                            // All pairs (22–JJ; QQ+ is 3bet)
  if (suited && hi === 14 && lo >= 6) return true;       // A6s–AJs
  if (suited && hi === 13 && lo >= 6) return true;       // K6s+
  if (suited && hi === 12 && lo >= 6) return true;       // Q6s+
  if (suited && hi - lo <= 2 && lo >= 5) return true;   // Suited connectors/gappers
  if (!suited && hi === 14 && lo >= 7) return true;      // A7o+
  if (!suited && hi === 13 && lo >= 8) return true;      // K8o+
  if (!suited && hi === 12 && lo >= 8) return true;      // Q8o+
  if (!suited && hi >= 10 && lo >= 9) return true;       // JTo, T9o
  return false;
}

// ── Opponent AI ───────────────────────────────────────────────────────────────

// ctx: { didRaisePreflop, flopCbetMade, turnHadDraw }
// Returns { action: 'check'|'bet', amount, raisedPreflop?, cbetMade?, hadDraw? }
// Preflop check amount = BIG_BLIND (the blind already posted, not an extra bet).
export function getOppAction(street, holeCards, board, pot, ctx = {}) {
  const {
    didRaisePreflop = false,
    flopCbetMade    = false,
    turnHadDraw     = false,
  } = ctx;

  if (street === 'preflop') {
    if (isInBTNRange(holeCards[0], holeCards[1])) {
      const size = Math.random() < 0.55 ? 3 : 2.5;
      return { action: 'bet', amount: Math.round(BIG_BLIND * size), raisedPreflop: true };
    }
    // Occasionally open just outside strict range for balance
    if (Math.random() < 0.07) {
      return { action: 'bet', amount: Math.round(BIG_BLIND * 2.5), raisedPreflop: true };
    }
    return { action: 'check', amount: BIG_BLIND, raisedPreflop: false };
  }

  const allCards  = [...holeCards, ...board];
  const { score } = evaluateBestHand(allCards) || { score: 0 };
  const texture   = boardTexture(board);
  // GTO sizing: 33% pot on dry boards, 66% on wet boards
  const betFrac   = texture.isWet ? 0.66 : 0.33;
  const betAmt    = Math.round(pot * betFrac);
  const outs      = countOutsSimple(holeCards, board);
  const hasDraw   = outs >= 4;
  const r         = Math.random();

  if (street === 'flop') {
    if (score >= 2) return { action: 'bet', amount: betAmt, cbetMade: true };
    if (score === 1) {
      // Top pair bets for value; check occasionally for balance
      return r < 0.85
        ? { action: 'bet', amount: betAmt, cbetMade: true }
        : { action: 'check', amount: 0, cbetMade: false };
    }
    // Air/draws: c-bet ~70% total frequency when raised preflop
    if (didRaisePreflop) {
      const cbFreq = hasDraw ? 0.70 : 0.42;
      if (r < cbFreq) return { action: 'bet', amount: betAmt, cbetMade: true };
    } else if (hasDraw && r < 0.40) {
      return { action: 'bet', amount: betAmt, cbetMade: true };
    }
    return { action: 'check', amount: 0, cbetMade: false };
  }

  if (street === 'turn') {
    // Give up with pure air when flop c-bet was called
    if (score === 0 && !hasDraw && flopCbetMade) {
      return { action: 'check', amount: 0, hadDraw: false };
    }
    if (score >= 3) return { action: 'bet', amount: betAmt, hadDraw: hasDraw };
    if (score === 2) {
      return r < 0.80
        ? { action: 'bet', amount: betAmt, hadDraw: hasDraw }
        : { action: 'check', amount: 0, hadDraw: hasDraw };
    }
    if (score === 1) {
      // Top pair: bet 60%, check 40% for pot control
      return r < 0.60
        ? { action: 'bet', amount: betAmt, hadDraw: hasDraw }
        : { action: 'check', amount: 0, hadDraw: hasDraw };
    }
    if (hasDraw && r < 0.42) return { action: 'bet', amount: betAmt, hadDraw: true };
    return { action: 'check', amount: 0, hadDraw: hasDraw };
  }

  if (street === 'river') {
    if (score >= 5) return { action: 'bet', amount: Math.round(pot * 0.75) };
    if (score >= 3) return { action: 'bet', amount: betAmt };
    if (score === 2) {
      return r < 0.75
        ? { action: 'bet', amount: betAmt }
        : { action: 'check', amount: 0 };
    }
    // Check back medium strength (one pair) on the river
    if (score === 1) return { action: 'check', amount: 0 };
    // Missed draw: bluff at 33% frequency
    if (turnHadDraw && r < 0.33) return { action: 'bet', amount: Math.round(pot * 0.66) };
    return { action: 'check', amount: 0 };
  }

  return { action: 'check', amount: 0 };
}

// Returns { action: 'fold'|'call', amount } when player raises.
// playerTotal = player's total street commitment after raise.
// oppCurrent  = opp's current total commitment this street.
export function getOppRaiseResponse(street, holeCards, board, playerTotal, oppCurrent, pot, ctx = {}) {
  const toCall  = playerTotal - oppCurrent;
  const potOdds = toCall / (pot + toCall + 1);
  const r = Math.random();

  if (street === 'preflop') {
    // BB defense: call with 3bet range + call range, fold the rest
    const c1 = holeCards[0], c2 = holeCards[1];
    if (isBB3bet(c1, c2)) return { action: 'call', amount: playerTotal };
    if (isBBCall(c1, c2)) return { action: 'call', amount: playerTotal };
    return { action: 'fold', amount: oppCurrent };
  }

  const allCards = [...holeCards, ...board];
  const { score } = evaluateBestHand(allCards) || { score: 0 };

  if (score >= 5) return { action: 'call', amount: playerTotal };
  if (score >= 3) return { action: 'call', amount: playerTotal };
  if (score === 2) {
    return potOdds < 0.42 || r < 0.35
      ? { action: 'call', amount: playerTotal }
      : { action: 'fold', amount: oppCurrent };
  }
  if (score === 1) {
    const outs = countOutsSimple(holeCards, board);
    if (outs >= 8 && potOdds < 0.35) return { action: 'call', amount: playerTotal };
    return potOdds < 0.28 && r < 0.30
      ? { action: 'call', amount: playerTotal }
      : { action: 'fold', amount: oppCurrent };
  }
  // Air: fold unless great pot odds
  return potOdds < 0.18 && r < 0.15
    ? { action: 'call', amount: playerTotal }
    : { action: 'fold', amount: oppCurrent };
}
