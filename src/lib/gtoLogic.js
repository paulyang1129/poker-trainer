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
// style: one of BOT_STYLES values (defaults to GTO)
// Returns { action: 'check'|'bet', amount, raisedPreflop?, cbetMade?, hadDraw? }
// Preflop check amount = BIG_BLIND (the blind already posted, not an extra bet).
export function getOppAction(street, holeCards, board, pot, ctx = {}, style = null) {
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
    let shouldOpen = false;

    if (s.id === 'nit') {
      shouldOpen = _isNitRange(c1, c2);
    } else {
      const inGTO = isInBTNRange(c1, c2);
      // Extra bluff-opens beyond GTO range — style-specific probability
      const extraOpen = { gto: 0.07, callingStation: 0.02, maniac: 0.55, lag: 0.30, tilting: 0.36 }[s.id] ?? 0.07;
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

// Returns { action: 'fold'|'call', amount } when player raises.
// playerTotal = player's total street commitment after raise.
// oppCurrent  = opp's current total commitment this street.
// style: one of BOT_STYLES values (defaults to GTO)
export function getOppRaiseResponse(street, holeCards, board, playerTotal, oppCurrent, pot, ctx = {}, style = null) {
  // Test hook: forces a call regardless of hand strength (E2E only)
  if (typeof window !== 'undefined' && window.__POKER_TEST_BOT_CALL__) {
    return { action: 'call', amount: playerTotal };
  }

  const s       = style || BOT_STYLES.gto;
  const toCall  = playerTotal - oppCurrent;
  const potOdds = toCall / (pot + toCall + 1);
  const r       = Math.random();

  if (street === 'preflop') {
    const c1 = holeCards[0], c2 = holeCards[1];
    if (s.id === 'callingStation') return r < 0.88 ? { action: 'call', amount: playerTotal } : { action: 'fold', amount: oppCurrent };
    if (s.id === 'nit')            return isBB3bet(c1, c2) ? { action: 'call', amount: playerTotal } : { action: 'fold', amount: oppCurrent };
    if (s.id === 'maniac')         return (isBB3bet(c1, c2) || isBBCall(c1, c2) || r < 0.45) ? { action: 'call', amount: playerTotal } : { action: 'fold', amount: oppCurrent };
    if (s.id === 'lag')            return (isBB3bet(c1, c2) || isBBCall(c1, c2) || r < 0.28) ? { action: 'call', amount: playerTotal } : { action: 'fold', amount: oppCurrent };
    if (s.id === 'tilting')        return (isBB3bet(c1, c2) || isBBCall(c1, c2) || r < 0.36) ? { action: 'call', amount: playerTotal } : { action: 'fold', amount: oppCurrent };
    // GTO: BB defense — call with 3bet range + call range, fold the rest
    if (isBB3bet(c1, c2)) return { action: 'call', amount: playerTotal };
    if (isBBCall(c1, c2)) return { action: 'call', amount: playerTotal };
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
