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
  return '$' + Math.round(n || 0).toLocaleString();
}

// ── Bot Personality Styles ────────────────────────────────────────────────────

export const BOT_STYLES = {
  gto:            { id: 'gto',            name: 'GTO',             description: 'Balanced, unexploitable play',               counter: null,                                color: '#10b981', emoji: '⚖️'  },
  callingStation: { id: 'callingStation', name: 'Calling Station', description: 'Calls almost everything, rarely folds',      counter: 'Value bet big, never bluff',         color: '#f59e0b', emoji: '📞'  },
  nit:            { id: 'nit',            name: 'Nit',             description: 'Only plays premium hands, folds to pressure', counter: 'Steal often, pressure frequently',   color: '#94a3b8', emoji: '🪨'  },
  maniac:         { id: 'maniac',         name: 'Maniac',          description: 'Raises and bluffs constantly',               counter: 'Tighten up and trap',                color: '#ef4444', emoji: '🔥'  },
  lag:            { id: 'lag',            name: 'Loose Aggressive', description: 'Wide ranges, lots of 3-bets and pressure',  counter: 'Play tighter, avoid marginal spots', color: '#f97316', emoji: '⚡'  },
  tilting:        { id: 'tilting',        name: 'Tilting',         description: 'Plays erratically after a big loss',         counter: 'Stay patient, pick spots carefully', color: '#a855f7', emoji: '😤'  },
};

export const BOT_STYLE_IDS = ['gto', 'callingStation', 'nit', 'maniac', 'lag', 'tilting'];

// Nit-specific tight preflop range: 99+, ATs+, AQo+, KQs
function _isNitRange(c1, c2) {
  const hi = Math.max(RV[c1.rank], RV[c2.rank]);
  const lo = Math.min(RV[c1.rank], RV[c2.rank]);
  const suited = c1.suit === c2.suit;
  if (hi === lo && hi >= 9) return true;              // 99+
  if (hi === 14 && lo >= 12) return true;             // AQo, AKo
  if (suited && hi === 14 && lo >= 10) return true;   // ATs, AJs, AQs, AKs
  if (suited && hi === 13 && lo === 12) return true;  // KQs
  return false;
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

// BTN/SB opening range (HU and 6-max BTN): ~52% of combos.
// Pocket pairs, all suited aces, broadway connectors, suited connectors 67s+,
// suited one-gappers 57s+, offsuit broadway hands.
function isInBTNRange(c1, c2) {
  const hi = Math.max(RV[c1.rank], RV[c2.rank]);
  const lo = Math.min(RV[c1.rank], RV[c2.rank]);
  const suited = c1.suit === c2.suit;

  if (hi === lo) return true;                            // All pocket pairs
  if (suited && hi === 14) return true;                  // A2s–AKs
  if (suited && hi >= 10 && lo >= 10) return true;       // JTs, QJs, QTs, KTs+
  if (suited && hi === 13 && lo >= 8) return true;       // K8s+
  if (suited && hi === 12 && lo >= 8) return true;       // Q8s+
  if (suited && hi - lo === 1 && lo >= 6) return true;   // Suited connectors 67s+
  if (suited && hi - lo === 2 && lo >= 5) return true;   // Suited one-gappers 57s+
  if (!suited && hi === 14 && lo >= 10) return true;     // ATo–AKo
  if (!suited && hi === 13 && lo >= 11) return true;     // KJo, KQo
  if (!suited && hi === 12 && lo === 11) return true;    // QJo
  return false;
}

// CO opening range: ~40% of combos. Drops weaker suited gappers,
// weak offsuit broadways, and some of the weaker K/Q suited hands vs BTN.
function isInCORange(c1, c2) {
  const hi = Math.max(RV[c1.rank], RV[c2.rank]);
  const lo = Math.min(RV[c1.rank], RV[c2.rank]);
  const suited = c1.suit === c2.suit;

  if (hi === lo) return true;                            // All pocket pairs
  if (suited && hi === 14) return true;                  // A2s–AKs
  if (suited && hi >= 10 && lo >= 10) return true;       // JTs, QJs, KTs+
  if (suited && hi === 13 && lo >= 9) return true;       // K9s+
  if (suited && hi === 12 && lo >= 9) return true;       // Q9s+
  if (suited && hi - lo === 1 && lo >= 7) return true;   // Suited connectors 78s+
  if (suited && hi - lo === 2 && lo >= 6) return true;   // Suited one-gappers 68s+
  if (!suited && hi === 14 && lo >= 10) return true;     // ATo–AKo
  if (!suited && hi === 13 && lo >= 12) return true;     // KQo
  if (!suited && hi === 14 && lo === 9) return true;     // A9o
  return false;
}

// MP opening range: ~26% of combos. Pairs 77+, strong suited broadways,
// ATs+, suited connectors 89s+, AQo+, KQo.
function isInMPRange(c1, c2) {
  const hi = Math.max(RV[c1.rank], RV[c2.rank]);
  const lo = Math.min(RV[c1.rank], RV[c2.rank]);
  const suited = c1.suit === c2.suit;

  if (hi === lo && hi >= 7) return true;                 // 77+
  if (suited && hi === 14 && lo >= 9) return true;       // A9s–AKs
  if (suited && hi === 13 && lo >= 10) return true;      // KTs+
  if (suited && hi === 12 && lo >= 10) return true;      // QTs+
  if (suited && hi === 11 && lo === 10) return true;     // JTs
  if (suited && hi - lo === 1 && lo >= 8) return true;   // 89s, 9Ts
  if (!suited && hi === 14 && lo >= 11) return true;     // AJo–AKo
  if (!suited && hi === 13 && lo === 12) return true;    // KQo
  return false;
}

// UTG opening range: ~17% of combos. Tight value-only range.
// Pairs 99+, AJs+, KQs, AQo+, AKo.
function isInUTGRange(c1, c2) {
  const hi = Math.max(RV[c1.rank], RV[c2.rank]);
  const lo = Math.min(RV[c1.rank], RV[c2.rank]);
  const suited = c1.suit === c2.suit;

  if (hi === lo && hi >= 9) return true;                 // 99+
  if (suited && hi === 14 && lo >= 11) return true;      // AJs–AKs
  if (suited && hi === 13 && lo === 12) return true;     // KQs
  if (!suited && hi === 14 && lo >= 12) return true;     // AQo, AKo
  return false;
}

// Opening range lookup by position name.
// Returns true if the hand qualifies for an open-raise from this position.
export function isInPositionRange(pos, c1, c2) {
  switch (pos) {
    case 'UTG': return isInUTGRange(c1, c2);
    case 'MP':  return isInMPRange(c1, c2);
    case 'CO':  return isInCORange(c1, c2);
    case 'BTN': return isInBTNRange(c1, c2);
    case 'SB':  return isInBTNRange(c1, c2); // SB opens BTN-wide heads-up vs BB
    default:    return isInBTNRange(c1, c2); // BB never open-raises (already in)
  }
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

// SB calling/3bet range facing a raise (tighter than BB — SB acts first postflop).
// 3bet: QQ+, AK, AQs. Call: 77+, ATs+, KQs, AJo+, KQo. Fold everything else.
function isSB3bet(c1, c2) {
  const hi = Math.max(RV[c1.rank], RV[c2.rank]);
  const lo = Math.min(RV[c1.rank], RV[c2.rank]);
  const suited = c1.suit === c2.suit;
  if (hi === lo && hi >= 12) return true;               // QQ+
  if (hi === 14 && lo === 13) return true;              // AK
  if (suited && hi === 14 && lo === 12) return true;    // AQs
  return false;
}

function isSBCall(c1, c2) {
  const hi = Math.max(RV[c1.rank], RV[c2.rank]);
  const lo = Math.min(RV[c1.rank], RV[c2.rank]);
  const suited = c1.suit === c2.suit;
  if (hi === lo && hi >= 7) return true;                // 77+
  if (suited && hi === 14 && lo >= 10) return true;    // ATs–AJs
  if (suited && hi === 13 && lo === 12) return true;   // KQs
  if (!suited && hi === 14 && lo >= 11) return true;   // AJo–AKo
  if (!suited && hi === 13 && lo === 12) return true;  // KQo
  return false;
}

// CO/BTN 3bet range facing a re-raise from an earlier position.
// 3bet: QQ+, AK. Call: 88+, AQs+, AKo, KQs.
function isBTNCO3bet(c1, c2) {
  const hi = Math.max(RV[c1.rank], RV[c2.rank]);
  const lo = Math.min(RV[c1.rank], RV[c2.rank]);
  if (hi === lo && hi >= 12) return true;               // QQ+
  if (hi === 14 && lo === 13) return true;              // AK
  return false;
}

function isBTNCOCall(c1, c2) {
  const hi = Math.max(RV[c1.rank], RV[c2.rank]);
  const lo = Math.min(RV[c1.rank], RV[c2.rank]);
  const suited = c1.suit === c2.suit;
  if (hi === lo && hi >= 8) return true;                // 88+
  if (suited && hi === 14 && lo >= 12) return true;    // AQs–AKs
  if (suited && hi === 13 && lo === 12) return true;   // KQs
  if (!suited && hi === 14 && lo >= 12) return true;   // AQo–AKo
  return false;
}

// MP/UTG 3bet/call range facing a raise (very tight — out of position, limited equity).
// 3bet: KK+. Call: QQ, JJ, AKo, AQs+.
function isEP3bet(c1, c2) {
  const hi = Math.max(RV[c1.rank], RV[c2.rank]);
  const lo = Math.min(RV[c1.rank], RV[c2.rank]);
  if (hi === lo && hi >= 13) return true;               // KK+
  return false;
}

function isEPCall(c1, c2) {
  const hi = Math.max(RV[c1.rank], RV[c2.rank]);
  const lo = Math.min(RV[c1.rank], RV[c2.rank]);
  const suited = c1.suit === c2.suit;
  if (hi === lo && hi >= 11) return true;               // JJ–QQ
  if (hi === 14 && lo === 13) return true;              // AK (any)
  if (suited && hi === 14 && lo >= 12) return true;    // AQs+
  return false;
}

// Positions assigned to seats for each table size (seat 0 = player, 1..N = bots).
// dealerIdx cycles through all seats; positions are relative to the dealer.
// Returns position name ('BTN'|'CO'|'MP'|'UTG'|'SB'|'BB') for a given seatIdx
// given the dealer seat and total seat count.
export function seatPosition(seatIdx, dealerSeatIdx, numSeats) {
  // Distance behind the dealer (dealer = 0, next = 1, ...)
  const dist = (seatIdx - dealerSeatIdx + numSeats) % numSeats;
  if (numSeats === 2) {
    // HU: dealer = BTN/SB, other = BB
    return dist === 0 ? 'BTN' : 'BB';
  }
  if (numSeats === 3) {
    // BTN(0), SB(1), BB(2)
    if (dist === 0) return 'BTN';
    if (dist === 1) return 'SB';
    return 'BB';
  }
  if (numSeats === 4) {
    // BTN(0), SB(1), BB(2), UTG(3)
    if (dist === 0) return 'BTN';
    if (dist === 1) return 'SB';
    if (dist === 2) return 'BB';
    return 'UTG';
  }
  if (numSeats === 5) {
    // BTN(0), SB(1), BB(2), UTG(3), CO(4 = last-to-act before BTN)
    // Action order preflop: UTG → CO → BTN → SB → BB
    // dist 0=BTN, 1=SB, 2=BB, 3=UTG, 4=CO
    if (dist === 0) return 'BTN';
    if (dist === 1) return 'SB';
    if (dist === 2) return 'BB';
    if (dist === 3) return 'UTG';
    return 'CO';
  }
  // 6-handed: BTN(0), SB(1), BB(2), UTG(3), MP(4), CO(5)
  if (dist === 0) return 'BTN';
  if (dist === 1) return 'SB';
  if (dist === 2) return 'BB';
  if (dist === 3) return 'UTG';
  if (dist === 4) return 'MP';
  return 'CO';
}

// ── Opponent AI ───────────────────────────────────────────────────────────────

// ctx: { didRaisePreflop, flopCbetMade, turnHadDraw }
// style: one of BOT_STYLES values (defaults to GTO)
// position: 'UTG'|'MP'|'CO'|'BTN'|'SB'|'BB' (optional; null → BTN-equivalent for HU compat)
// Returns { action: 'check'|'bet', amount, raisedPreflop?, cbetMade?, hadDraw? }
// Preflop check amount = BIG_BLIND (the blind already posted, not an extra bet).
export function getOppAction(street, holeCards, board, pot, ctx = {}, style = null, position = null) {
  // Test hook: forces a deterministic preflop raise for E2E assertions
  if (street === 'preflop' && typeof window !== 'undefined' && window.__POKER_TEST_BOT_PREFLOP_RAISE__) {
    return { action: 'bet', amount: window.__POKER_TEST_BOT_PREFLOP_RAISE__, raisedPreflop: true };
  }
  // Test hooks: force all post-flop bot actions to check or always bet (pre-action E2E tests only)
  if (street !== 'preflop' && typeof window !== 'undefined') {
    if (window.__POKER_TEST_BOT_NEVER_BET__) return { action: 'check', amount: 0 };
    if (window.__POKER_TEST_BOT_ALWAYS_BET__) return { action: 'bet', amount: Math.round(pot * 0.66) || 1000 };
  }

  const s = style || BOT_STYLES.gto;
  const {
    didRaisePreflop = false,
    flopCbetMade    = false,
    turnHadDraw     = false,
  } = ctx;

  if (street === 'preflop') {
    const c1 = holeCards[0], c2 = holeCards[1];
    // BB never open-raises (they're already last to act and can check).
    if (position === 'BB') return { action: 'check', amount: BIG_BLIND, raisedPreflop: false };
    let shouldOpen = false;

    if (s.id === 'nit') {
      shouldOpen = _isNitRange(c1, c2);
    } else {
      // Use position-appropriate base range; null/unknown → BTN (preserves HU compat).
      const inGTO = isInPositionRange(position || 'BTN', c1, c2);
      // Extra bluff-opens beyond GTO position range — style and position scaled.
      // Maniac/LAG open extra from any spot; others scale with position.
      const posBluffScale = (position === 'UTG' || position === 'MP') ? 0.4 : 1.0;
      const extraOpen = ({
        gto: 0.07, callingStation: 0.02, maniac: 0.55, lag: 0.30, tilting: 0.36,
      }[s.id] ?? 0.07) * posBluffScale;
      shouldOpen = inGTO || Math.random() < extraOpen;
      // Calling station prefers passive play, occasionally passes even in-range hands
      if (s.id === 'callingStation' && shouldOpen && Math.random() < 0.12) shouldOpen = false;
    }

    if (shouldOpen) {
      const baseSize = Math.random() < 0.55 ? 3 : 2.5;
      const sizeMult = s.id === 'maniac' ? 1.4
        : s.id === 'tilting' ? (1.2 + Math.random() * 0.3)
        : s.id === 'lag'     ? 1.1
        : 1.0;
      return { action: 'bet', amount: Math.round(BIG_BLIND * baseSize * sizeMult), raisedPreflop: true };
    }
    return { action: 'check', amount: BIG_BLIND, raisedPreflop: false };
  }

  const allCards  = [...holeCards, ...board];
  const { score } = evaluateBestHand(allCards) || { score: 0 };
  const texture   = boardTexture(board);
  const betFrac   = texture.isWet ? 0.66 : 0.33;
  const betAmt    = Math.round(pot * betFrac);
  const outs      = countOutsSimple(holeCards, board);
  const hasDraw   = outs >= 4;
  const r         = Math.random();
  // Style-based bet sizing multiplier
  const sizeMult  = s.id === 'maniac' ? 1.5 : s.id === 'tilting' ? 1.25 : s.id === 'lag' ? 1.15 : s.id === 'callingStation' ? 0.8 : 1.0;
  const styledBet = Math.round(betAmt * sizeMult);

  if (street === 'flop') {
    // Strong hand: all styles bet; calling station sometimes checks (passive)
    if (score >= 2) {
      if (s.id === 'callingStation' && r < 0.22) return { action: 'check', amount: 0, cbetMade: false };
      return { action: 'bet', amount: styledBet, cbetMade: true };
    }
    // One pair: bet frequency by style
    if (score === 1) {
      const freq = s.id === 'callingStation' ? 0.42 : s.id === 'nit' ? 0.90 : 0.85;
      return r < freq
        ? { action: 'bet', amount: styledBet, cbetMade: true }
        : { action: 'check', amount: 0, cbetMade: false };
    }
    // Air/draws: style-specific c-bet frequency
    let airFreq;
    if      (s.id === 'maniac')         airFreq = hasDraw ? 0.92 : 0.78;
    else if (s.id === 'lag')            airFreq = hasDraw ? 0.85 : 0.65;
    else if (s.id === 'tilting')        airFreq = hasDraw ? 0.82 : 0.66;
    else if (s.id === 'callingStation') airFreq = hasDraw ? 0.32 : 0.08;
    else if (s.id === 'nit')            airFreq = hasDraw ? 0.45 : 0.10;
    else {
      // GTO: preserves original behavior exactly
      airFreq = didRaisePreflop ? (hasDraw ? 0.70 : 0.42) : (hasDraw ? 0.40 : 0.0);
    }
    if (r < airFreq) return { action: 'bet', amount: styledBet, cbetMade: true };
    return { action: 'check', amount: 0, cbetMade: false };
  }

  if (street === 'turn') {
    if (score === 0 && !hasDraw) {
      // Maniac/LAG/tilting barrel with air; others give up
      if (s.id === 'maniac'  && r < 0.55) return { action: 'bet', amount: styledBet, hadDraw: false };
      if (s.id === 'lag'     && r < 0.38) return { action: 'bet', amount: styledBet, hadDraw: false };
      if (s.id === 'tilting' && r < 0.42) return { action: 'bet', amount: styledBet, hadDraw: false };
      return { action: 'check', amount: 0, hadDraw: false };
    }
    if (score >= 3) return { action: 'bet', amount: styledBet, hadDraw: hasDraw };
    if (score === 2) {
      const freq = s.id === 'callingStation' ? 0.55 : s.id === 'maniac' ? 0.95 : s.id === 'lag' ? 0.90 : 0.80;
      return r < freq
        ? { action: 'bet', amount: styledBet, hadDraw: hasDraw }
        : { action: 'check', amount: 0, hadDraw: hasDraw };
    }
    if (score === 1) {
      const freq = s.id === 'callingStation' ? 0.30 : s.id === 'nit' ? 0.42
        : s.id === 'maniac' ? 0.80 : s.id === 'lag' ? 0.72 : s.id === 'tilting' ? 0.70 : 0.60;
      return r < freq
        ? { action: 'bet', amount: styledBet, hadDraw: hasDraw }
        : { action: 'check', amount: 0, hadDraw: hasDraw };
    }
    // Draws
    const drawFreq = s.id === 'maniac' ? 0.75 : s.id === 'lag' ? 0.60 : s.id === 'tilting' ? 0.62
      : s.id === 'callingStation' ? 0.20 : s.id === 'nit' ? 0.25 : 0.42;
    if (hasDraw && r < drawFreq) return { action: 'bet', amount: styledBet, hadDraw: true };
    return { action: 'check', amount: 0, hadDraw: hasDraw };
  }

  if (street === 'river') {
    if (score >= 5) return { action: 'bet', amount: Math.round(pot * 0.75 * sizeMult) };
    if (score >= 3) return { action: 'bet', amount: styledBet };
    if (score === 2) {
      const freq = s.id === 'callingStation' ? 0.45 : s.id === 'nit' ? 0.65
        : s.id === 'maniac' ? 0.95 : s.id === 'lag' ? 0.88 : s.id === 'tilting' ? 0.85 : 0.75;
      return r < freq ? { action: 'bet', amount: styledBet } : { action: 'check', amount: 0 };
    }
    // One pair: check-back; maniac/tilting sometimes bluff for thin value
    if (score === 1) {
      if (s.id === 'maniac'  && r < 0.40) return { action: 'bet', amount: styledBet };
      if (s.id === 'tilting' && r < 0.30) return { action: 'bet', amount: styledBet };
      return { action: 'check', amount: 0 };
    }
    // Missed draw: style-specific bluff frequency
    const bluffFreq = s.id === 'maniac' ? 0.85 : s.id === 'tilting' ? 0.75 : s.id === 'lag' ? 0.60
      : s.id === 'callingStation' ? 0.05 : s.id === 'nit' ? 0.05 : 0.33;
    if (turnHadDraw && r < bluffFreq) return { action: 'bet', amount: Math.round(pot * 0.66 * sizeMult) };
    return { action: 'check', amount: 0 };
  }

  return { action: 'check', amount: 0 };
}

// Returns { action: 'fold'|'call'|'raise', amount } when facing a raise.
// playerTotal = player's total street commitment after raise.
// oppCurrent  = opp's current total commitment this street.
// style: one of BOT_STYLES values (defaults to GTO)
// position: 'UTG'|'MP'|'CO'|'BTN'|'SB'|'BB' (optional; null → BB-equivalent for HU compat)
export function getOppRaiseResponse(street, holeCards, board, playerTotal, oppCurrent, pot, ctx = {}, style = null, position = null) {
  // Test hook: forces a call regardless of hand strength (E2E only)
  if (typeof window !== 'undefined' && window.__POKER_TEST_BOT_CALL__) {
    return { action: 'call', amount: playerTotal };
  }
  // Test hook: forces a 3-bet to 3× the facing bet (E2E only).
  // __POKER_TEST_BOT_CALL__ takes priority if both are set.
  if (typeof window !== 'undefined' && window.__POKER_TEST_BOT_3BET__) {
    return { action: 'raise', amount: playerTotal * 3 };
  }
  // Sequential action hook: each call pops the next entry ('fold'|'call'|'raise').
  // Used to script exact per-bot responses in order across multiple calls — e.g.,
  // [Bot A calls, Bot B raises, Bot A folds on re-prompt].
  if (typeof window !== 'undefined' && Array.isArray(window.__POKER_TEST_BOT_SEQ__) && window.__POKER_TEST_BOT_SEQ__.length > 0) {
    const next = window.__POKER_TEST_BOT_SEQ__.shift();
    if (next === 'fold')  return { action: 'fold',  amount: 0 };
    if (next === 'raise') return { action: 'raise', amount: playerTotal * 3 };
    return { action: 'call', amount: playerTotal };
  }

  const s       = style || BOT_STYLES.gto;
  const toCall  = playerTotal - oppCurrent;
  const potOdds = toCall / (pot + toCall);
  const r       = Math.random();
  // 3-bet sizing: ~3× the open raise (minimum 2BB extra above the raise).
  const threeBetAmt = Math.max(playerTotal * 3, playerTotal + 2 * BIG_BLIND);

  if (street === 'preflop') {
    const c1 = holeCards[0], c2 = holeCards[1];
    // Calling-station and maniac styles: pure probability, no position scaling.
    if (s.id === 'callingStation') return r < 0.88 ? { action: 'call', amount: playerTotal } : { action: 'fold', amount: oppCurrent };
    if (s.id === 'nit')            return isBB3bet(c1, c2) ? { action: 'call', amount: playerTotal } : { action: 'fold', amount: oppCurrent };
    if (s.id === 'maniac')         return (isBB3bet(c1, c2) || isBBCall(c1, c2) || r < 0.45) ? { action: 'call', amount: playerTotal } : { action: 'fold', amount: oppCurrent };
    if (s.id === 'lag')            return (isBB3bet(c1, c2) || isBBCall(c1, c2) || r < 0.28) ? { action: 'call', amount: playerTotal } : { action: 'fold', amount: oppCurrent };
    if (s.id === 'tilting')        return (isBB3bet(c1, c2) || isBBCall(c1, c2) || r < 0.36) ? { action: 'call', amount: playerTotal } : { action: 'fold', amount: oppCurrent };

    // GTO: position-aware defense.
    // null → BB (preserves heads-up behavior where the only defender is always BB).
    const pos = position || 'BB';

    if (pos === 'BB') {
      // BB: widen defense. 3bet premiums, call mid-strength, fold the rest.
      if (isBB3bet(c1, c2)) return { action: 'raise', amount: threeBetAmt };
      if (isBBCall(c1, c2)) return { action: 'call', amount: playerTotal };
      return { action: 'fold', amount: oppCurrent };
    }
    if (pos === 'SB') {
      // SB: tighter than BB (will be OOP postflop). 3bet premiums, call top hands.
      if (isSB3bet(c1, c2)) return { action: 'raise', amount: threeBetAmt };
      if (isSBCall(c1, c2)) return { action: 'call', amount: playerTotal };
      return { action: 'fold', amount: oppCurrent };
    }
    if (pos === 'BTN' || pos === 'CO') {
      // Late position: reasonable 3bet range, call strong mid-hands.
      if (isBTNCO3bet(c1, c2)) return { action: 'raise', amount: threeBetAmt };
      if (isBTNCOCall(c1, c2)) return { action: 'call', amount: playerTotal };
      return { action: 'fold', amount: oppCurrent };
    }
    // MP / UTG facing a raise: very tight — only monster hands continue.
    if (isEP3bet(c1, c2)) return { action: 'raise', amount: threeBetAmt };
    if (isEPCall(c1, c2)) return { action: 'call', amount: playerTotal };
    return { action: 'fold', amount: oppCurrent };
  }

  // Extreme styles get early returns before hand-strength logic
  if (s.id === 'callingStation') return r < 0.88 ? { action: 'call', amount: playerTotal } : { action: 'fold', amount: oppCurrent };
  if (s.id === 'maniac')         return r < 0.72 ? { action: 'call', amount: playerTotal } : { action: 'fold', amount: oppCurrent };

  const allCards = [...holeCards, ...board];
  const { score } = evaluateBestHand(allCards) || { score: 0 };

  if (s.id === 'nit') {
    if (score >= 4) return { action: 'call', amount: playerTotal };
    if (score >= 3 && r < 0.55) return { action: 'call', amount: playerTotal };
    return { action: 'fold', amount: oppCurrent };
  }

  // GTO, LAG, tilting — GTO thresholds with a small call bonus for aggressive styles
  const callBonus = s.id === 'lag' ? 0.12 : s.id === 'tilting' ? 0.14 : 0;

  if (score >= 5) return { action: 'call', amount: playerTotal };
  if (score >= 3) return { action: 'call', amount: playerTotal };
  if (score === 2) {
    return potOdds < (0.42 + callBonus) || r < (0.35 + callBonus)
      ? { action: 'call', amount: playerTotal }
      : { action: 'fold', amount: oppCurrent };
  }
  if (score === 1) {
    const outs = countOutsSimple(holeCards, board);
    if (outs >= 8 && potOdds < (0.35 + callBonus)) return { action: 'call', amount: playerTotal };
    return potOdds < (0.28 + callBonus) && r < (0.30 + callBonus)
      ? { action: 'call', amount: playerTotal }
      : { action: 'fold', amount: oppCurrent };
  }
  return potOdds < (0.18 + callBonus) && r < (0.15 + callBonus)
    ? { action: 'call', amount: playerTotal }
    : { action: 'fold', amount: oppCurrent };
}
