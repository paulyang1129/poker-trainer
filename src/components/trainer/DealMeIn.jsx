import { useState, useEffect, useRef, forwardRef, useImperativeHandle } from 'react';
import Card from '../shared/Card';
import ChipStack from '../shared/ChipStack';
import PlayerSeat from '../shared/PlayerSeat';
import PokerTable from '../shared/PokerTable';
import ActionButtons from '../shared/ActionButtons';
import RaiseMenu from '../shared/RaiseMenu';
import PreActionButtons from '../shared/PreActionButtons';
import StreetIndicator from './StreetIndicator';
import GameOver from './GameOver';
import Scorecard from './Scorecard';
import StatsPanel from './StatsPanel';
import {
  STREETS, STREET_LABEL, STARTING_CHIPS,
  getOppAction, getOppRaiseResponse, compareHands,
  BIG_BLIND, SMALL_BLIND, fmt, BOT_STYLES, BOT_STYLE_IDS,
} from '../../engine/constants';
import { createDeck, getBoardAtStreet } from '../../engine/gtoLogic';
import { evaluateBestHand } from '../../engine/handEvaluator';
import { evaluateDecision } from '../../engine/decisionAnalyzer';
import { loadStats, recordHand, loadPref, savePref } from '../../platform/storage';
import { offsetToPot, offsetToPotFromEdge, collectVars } from '../../ui/chipFlight';

// ── Bot style options (DealMeIn-specific — includes the "Random" meta-option) ──

const STYLE_OPTIONS = [
  { id: 'gto',            name: 'GTO',      description: 'Balanced, unexploitable play',               counter: null,                                color: '#10b981', emoji: '⚖️'  },
  { id: 'callingStation', name: 'Calling',  description: 'Calls almost everything, rarely folds',      counter: 'Value bet big, never bluff',         color: '#f59e0b', emoji: '📞'  },
  { id: 'nit',            name: 'Nit',      description: 'Premium hands only, folds to pressure',      counter: 'Steal often, pressure frequently',   color: '#94a3b8', emoji: '🪨'  },
  { id: 'maniac',         name: 'Maniac',   description: 'Raises and bluffs constantly',               counter: 'Tighten up and trap',                color: '#ef4444', emoji: '🔥'  },
  { id: 'lag',            name: 'LAG',      description: 'Wide ranges, lots of 3-bets and pressure',   counter: 'Play tighter, avoid marginal spots', color: '#f97316', emoji: '⚡'  },
  { id: 'tilting',        name: 'Tilting',  description: 'Erratic play after a big loss',              counter: 'Stay patient, pick spots carefully', color: '#a855f7', emoji: '😤'  },
  { id: 'random',         name: 'Random',   description: 'Mystery opponent — read the behavior',       counter: null,                                 color: '#6366f1', emoji: '🎲'  },
];

function BotStyleBadge({ styleId, isRandom }) {
  const opt = isRandom
    ? { name: '?', color: '#6366f1', emoji: '🎲' }
    : STYLE_OPTIONS.find(s => s.id === styleId);
  if (!opt) return null;
  return (
    <span
      className="text-[10px] font-bold px-2 py-0.5 rounded-full border"
      style={{ background: `${opt.color}18`, color: opt.color, borderColor: `${opt.color}35` }}
    >
      {opt.emoji} {isRandom ? '?' : opt.name}
    </span>
  );
}

function PositionBadge({ position }) {
  return (
    <span className={`text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full
      ${position === 'BTN'
        ? 'bg-yellow-500/20 text-yellow-400 border border-yellow-600/30'
        : 'bg-blue-500/20 text-blue-400 border border-blue-600/30'
      }`}
    >
      {position === 'BTN' ? '🎯 Button' : '🔵 Big Blind'}
    </span>
  );
}

function OppActionBadge({ oppAction }) {
  if (!oppAction) return null;
  const isBet = oppAction.action === 'bet';
  return (
    <span className={`raise-popup text-[10px] font-bold px-2 py-0.5 rounded-full border
      ${isBet
        ? 'bg-orange-500/15 text-orange-400 border-orange-600/30'
        : 'bg-gray-700/40 text-gray-500 border-gray-600/30'
      }`}
    >
      {isBet ? `↑ Bet ${fmt(oppAction.amount)}` : oppAction.action === 'call' ? '✓ Call' : '✓ Check'}
    </span>
  );
}

function OppThinkingBadge() {
  return (
    <span className="flex items-center gap-[3px] px-2 py-0.5">
      {[0, 1, 2].map(i => (
        <span
          key={i}
          className="block w-1 h-1 rounded-full bg-gray-500"
          style={{ animation: `opp-dot-pulse 1.2s ease-in-out ${i * 0.2}s infinite` }}
        />
      ))}
    </span>
  );
}

// ── Player avatar SVGs (DealMeIn profile customization) ───────────────────────

export const PLAYER_AVATARS = [
  {
    id: 'fox', name: 'Fox',
    bg: 'radial-gradient(circle at 30% 25%, #fb923c, #c2410c)', ring: '#ea580c',
    face: (
      <svg viewBox="0 0 100 100" style={{ width: '100%', height: '100%', display: 'block' }}>
        <path d="M22 38 L18 16 L36 30 Z" fill="#9a3412"/><path d="M27 32 L25 22 L32 28 Z" fill="#fed7aa"/>
        <path d="M78 38 L82 16 L64 30 Z" fill="#9a3412"/><path d="M73 32 L75 22 L68 28 Z" fill="#fed7aa"/>
        <ellipse cx="50" cy="56" rx="32" ry="30" fill="#ea580c"/>
        <path d="M30 54 Q50 38 70 54 Q70 78 50 80 Q30 78 30 54 Z" fill="#fef3c7"/>
        <circle cx="40" cy="50" r="3.5" fill="#1c1917"/><circle cx="60" cy="50" r="3.5" fill="#1c1917"/>
        <circle cx="41" cy="49" r="1" fill="#fff"/><circle cx="61" cy="49" r="1" fill="#fff"/>
        <ellipse cx="50" cy="64" rx="4" ry="3" fill="#1c1917"/>
        <path d="M46 70 Q50 74 54 70" stroke="#1c1917" strokeWidth="1.5" fill="none" strokeLinecap="round"/>
      </svg>
    ),
  },
  {
    id: 'owl', name: 'Owl',
    bg: 'radial-gradient(circle at 30% 25%, #92400e, #422006)', ring: '#b45309',
    face: (
      <svg viewBox="0 0 100 100" style={{ width: '100%', height: '100%', display: 'block' }}>
        <path d="M30 26 L25 12 L38 22 Z" fill="#78350f"/>
        <path d="M70 26 L75 12 L62 22 Z" fill="#78350f"/>
        <ellipse cx="50" cy="56" rx="36" ry="34" fill="#9a3412"/>
        <path d="M30 72 Q50 84 70 72" fill="#78350f"/>
        <circle cx="36" cy="48" r="13" fill="#fef3c7"/>
        <circle cx="64" cy="48" r="13" fill="#fef3c7"/>
        <circle cx="36" cy="48" r="5" fill="#1c1917"/>
        <circle cx="64" cy="48" r="5" fill="#1c1917"/>
        <circle cx="37.5" cy="46.5" r="1.5" fill="#fff"/>
        <circle cx="65.5" cy="46.5" r="1.5" fill="#fff"/>
        <path d="M50 56 L45 64 L55 64 Z" fill="#fbbf24"/>
      </svg>
    ),
  },
  {
    id: 'cat', name: 'Cat',
    bg: 'radial-gradient(circle at 30% 25%, #6b7280, #1f2937)', ring: '#4b5563',
    face: (
      <svg viewBox="0 0 100 100" style={{ width: '100%', height: '100%', display: 'block' }}>
        <path d="M20 36 L16 10 L40 28 Z" fill="#374151"/><path d="M26 30 L24 18 L32 26 Z" fill="#9ca3af"/>
        <path d="M80 36 L84 10 L60 28 Z" fill="#374151"/><path d="M74 30 L76 18 L68 26 Z" fill="#9ca3af"/>
        <ellipse cx="50" cy="56" rx="32" ry="30" fill="#4b5563"/>
        <ellipse cx="40" cy="52" rx="5" ry="6" fill="#bef264"/>
        <ellipse cx="60" cy="52" rx="5" ry="6" fill="#bef264"/>
        <rect x="38.5" y="47" width="3" height="11" fill="#1c1917"/>
        <rect x="58.5" y="47" width="3" height="11" fill="#1c1917"/>
        <path d="M50 64 L46 60 L54 60 Z" fill="#f9a8d4"/>
        <path d="M50 64 L50 70" stroke="#1c1917" strokeWidth="1.4" strokeLinecap="round"/>
        <path d="M50 70 Q44 73 41 70" stroke="#1c1917" strokeWidth="1.4" fill="none" strokeLinecap="round"/>
        <path d="M50 70 Q56 73 59 70" stroke="#1c1917" strokeWidth="1.4" fill="none" strokeLinecap="round"/>
        <path d="M20 56 L36 56 M22 62 L36 60" stroke="#e5e7eb" strokeWidth="1" strokeLinecap="round"/>
        <path d="M80 56 L64 56 M78 62 L64 60" stroke="#e5e7eb" strokeWidth="1" strokeLinecap="round"/>
      </svg>
    ),
  },
  {
    id: 'bear', name: 'Bear',
    bg: 'radial-gradient(circle at 30% 25%, #a16207, #422006)', ring: '#92400e',
    face: (
      <svg viewBox="0 0 100 100" style={{ width: '100%', height: '100%', display: 'block' }}>
        <circle cx="24" cy="28" r="10" fill="#78350f"/><circle cx="24" cy="28" r="5" fill="#fbbf24"/>
        <circle cx="76" cy="28" r="10" fill="#78350f"/><circle cx="76" cy="28" r="5" fill="#fbbf24"/>
        <ellipse cx="50" cy="56" rx="32" ry="30" fill="#92400e"/>
        <ellipse cx="50" cy="68" rx="18" ry="13" fill="#fef3c7"/>
        <circle cx="40" cy="50" r="3.4" fill="#1c1917"/>
        <circle cx="60" cy="50" r="3.4" fill="#1c1917"/>
        <ellipse cx="50" cy="62" rx="5" ry="4" fill="#1c1917"/>
        <path d="M50 68 L50 74" stroke="#1c1917" strokeWidth="1.4" strokeLinecap="round"/>
        <path d="M50 74 Q44 77 41 74 M50 74 Q56 77 59 74" stroke="#1c1917" strokeWidth="1.4" fill="none" strokeLinecap="round"/>
      </svg>
    ),
  },
  {
    id: 'mia', name: 'Mia',
    bg: 'radial-gradient(circle at 30% 25%, #be185d, #831843)', ring: '#db2777',
    face: (
      <svg viewBox="0 0 100 100" style={{ width: '100%', height: '100%', display: 'block' }}>
        <path d="M20 50 Q18 30 36 22 Q50 16 64 22 Q82 30 80 50 L78 56 Q70 38 50 38 Q30 38 22 56 Z" fill="#1c1917"/>
        <ellipse cx="50" cy="58" rx="22" ry="25" fill="#f5d0a9"/>
        <path d="M28 42 Q30 30 50 30 Q70 30 72 42 Q60 36 50 36 Q40 36 28 42 Z" fill="#1c1917"/>
        <circle cx="41" cy="56" r="2.4" fill="#1c1917"/>
        <circle cx="59" cy="56" r="2.4" fill="#1c1917"/>
        <path d="M37 50 L45 50 M55 50 L63 50" stroke="#1c1917" strokeWidth="1.6" strokeLinecap="round"/>
        <path d="M50 60 Q49 66 52 67" stroke="#b08968" strokeWidth="1.4" fill="none" strokeLinecap="round"/>
        <path d="M44 72 Q50 76 56 72" stroke="#9d174d" strokeWidth="1.6" fill="none" strokeLinecap="round"/>
        <rect x="42" y="80" width="16" height="14" fill="#e9b890"/>
      </svg>
    ),
  },
  {
    id: 'jordan', name: 'Jordan',
    bg: 'radial-gradient(circle at 30% 25%, #047857, #064e3b)', ring: '#10b981',
    face: (
      <svg viewBox="0 0 100 100" style={{ width: '100%', height: '100%', display: 'block' }}>
        <circle cx="30" cy="34" r="9" fill="#1c1917"/>
        <circle cx="42" cy="26" r="9" fill="#1c1917"/>
        <circle cx="58" cy="26" r="9" fill="#1c1917"/>
        <circle cx="70" cy="34" r="9" fill="#1c1917"/>
        <circle cx="22" cy="46" r="8" fill="#1c1917"/>
        <circle cx="78" cy="46" r="8" fill="#1c1917"/>
        <ellipse cx="50" cy="60" rx="22" ry="24" fill="#8b5a3c"/>
        <circle cx="40" cy="58" r="7" fill="none" stroke="#1c1917" strokeWidth="2"/>
        <circle cx="60" cy="58" r="7" fill="none" stroke="#1c1917" strokeWidth="2"/>
        <path d="M47 58 L53 58" stroke="#1c1917" strokeWidth="2"/>
        <circle cx="40" cy="58" r="1.8" fill="#1c1917"/>
        <circle cx="60" cy="58" r="1.8" fill="#1c1917"/>
        <path d="M44 74 Q50 78 56 74" stroke="#451a03" strokeWidth="1.6" fill="none" strokeLinecap="round"/>
        <rect x="42" y="82" width="16" height="14" fill="#7c4a30"/>
      </svg>
    ),
  },
  {
    id: 'sasha', name: 'Sasha',
    bg: 'radial-gradient(circle at 30% 25%, #1d4ed8, #1e3a8a)', ring: '#3b82f6',
    face: (
      <svg viewBox="0 0 100 100" style={{ width: '100%', height: '100%', display: 'block' }}>
        <path d="M16 56 Q14 30 34 20 Q50 14 66 20 Q86 30 84 56 L84 92 L72 92 L72 60 Q60 66 50 66 Q40 66 28 60 L28 92 L16 92 Z" fill="#eab308"/>
        <ellipse cx="50" cy="58" rx="22" ry="24" fill="#f5d0a9"/>
        <path d="M28 44 Q30 32 50 30 Q70 32 72 44 Q66 40 60 42 Q50 38 40 42 Q34 40 28 44 Z" fill="#eab308"/>
        <circle cx="41" cy="56" r="2.4" fill="#1c1917"/>
        <circle cx="59" cy="56" r="2.4" fill="#1c1917"/>
        <path d="M37 50 L45 50 M55 50 L63 50" stroke="#a16207" strokeWidth="1.6" strokeLinecap="round"/>
        <path d="M44 72 Q50 76 56 72" stroke="#9d174d" strokeWidth="1.6" fill="none" strokeLinecap="round"/>
      </svg>
    ),
  },
  {
    id: 'dex', name: 'Dex',
    bg: 'radial-gradient(circle at 30% 25%, #4c1d95, #3b0764)', ring: '#8b5cf6',
    face: (
      <svg viewBox="0 0 100 100" style={{ width: '100%', height: '100%', display: 'block' }}>
        <path d="M16 38 L84 38 L84 44 L16 44 Z" fill="#1c1917"/>
        <path d="M22 38 L22 18 Q22 14 28 14 L72 14 Q78 14 78 18 L78 38 Z" fill="#1c1917"/>
        <rect x="22" y="32" width="56" height="4" fill="#7c2d12"/>
        <ellipse cx="50" cy="62" rx="22" ry="22" fill="#e9b890"/>
        <path d="M28 64 Q30 86 50 90 Q70 86 72 64 Q66 76 50 78 Q34 76 28 64 Z" fill="#451a03"/>
        <circle cx="41" cy="56" r="2.4" fill="#1c1917"/>
        <circle cx="59" cy="56" r="2.4" fill="#1c1917"/>
        <path d="M37 50 L45 50 M55 50 L63 50" stroke="#1c1917" strokeWidth="1.8" strokeLinecap="round"/>
        <path d="M50 60 Q49 66 52 67" stroke="#b08968" strokeWidth="1.4" fill="none" strokeLinecap="round"/>
        <path d="M40 72 Q50 70 60 72 Q56 76 50 74 Q44 76 40 72 Z" fill="#451a03"/>
      </svg>
    ),
  },
];

export function SeatAvatar({ avatarId, size = 46, selected = false }) {
  const av = PLAYER_AVATARS.find(a => a.id === avatarId) || PLAYER_AVATARS[0];
  return (
    <div style={{
      width: size, height: size, borderRadius: '50%', flexShrink: 0,
      background: av.bg,
      border: `2.5px solid ${av.ring}`,
      display: 'flex', alignItems: 'center', justifyContent: 'center',
      overflow: 'hidden',
      boxShadow: selected
        ? `0 0 0 2px #facc15, 0 0 14px rgba(250,204,21,0.55), 0 4px 14px rgba(0,0,0,0.65)`
        : '0 0 0 1.5px rgba(0,0,0,0.5), 0 4px 14px rgba(0,0,0,0.65)',
    }}>
      {av.face}
    </div>
  );
}

// ── Main component ─────────────────────────────────────────────────────────────

// "Ace-King suited", "Pair of eights", "8-7 offsuit" — the hero's label preflop.
const RANK_WORD = { A: 'Ace', K: 'King', Q: 'Queen', J: 'Jack', T: 'Ten', '9': 'Nine', '8': 'Eight', '7': 'Seven', '6': 'Six', '5': 'Five', '4': 'Four', '3': 'Three', '2': 'Two' };
const RANK_PLURAL = { Six: 'sixes' };
const RANK_ORDER = 'AKQJT98765432';
function startingHandName(cards) {
  if (!cards || cards.length < 2 || !cards[0] || !cards[1]) return null;
  const [a, b] = [...cards].sort((x, y) => RANK_ORDER.indexOf(x.rank) - RANK_ORDER.indexOf(y.rank));
  if (a.rank === b.rank) {
    const w = RANK_WORD[a.rank];
    return `Pair of ${RANK_PLURAL[w] ?? w.toLowerCase() + 's'}`;
  }
  const short = (r) => (/[AKQJ]/.test(r) ? RANK_WORD[r] : r === 'T' ? '10' : r);
  return `${short(a.rank)}-${short(b.rank)} ${a.suit === b.suit ? 'suited' : 'offsuit'}`;
}

function DealMeIn({ playerAvatar = 'fox', playerName = '', onHandActiveChange }, ref) {
  const [phase, setPhase]           = useState('idle');
  const [game, setGame]             = useState(null);
  const [decisions, setDecisions]   = useState([]);
  const [stats, setStats]           = useState(() => loadStats());
  const [showRaiseMenu, setShowRaiseMenu] = useState(false);
  const [selectedStyle, setSelectedStyle] = useState(() => loadPref('botStyle', 'gto'));
  const [activeStyle, setActiveStyle]     = useState(null);

  const [playerChips, setPlayerChips] = useState(STARTING_CHIPS);
  const [oppChips, setOppChips]       = useState(STARTING_CHIPS);
  const [pot, setPot]                 = useState(0);
  const [playerSB, setPlayerSB]       = useState(0);
  const [oppSB, setOppSB]             = useState(0);
  const [oppAction, setOppAction]     = useState(null);
  const [handOutcome, setHandOutcome] = useState(null);
  const [chipDelta, setChipDelta]     = useState(0);
  const [oppGameCtx, setOppGameCtx]   = useState({ didRaisePreflop: false, flopCbetMade: false, turnHadDraw: false });

  const [dealKey, setDealKey]                     = useState(0);
  const [playerBetAnim, setPlayerBetAnim]         = useState(null);
  const [oppBetAnim, setOppBetAnim]               = useState(null);
  const [potWinAnim, setPotWinAnim]     = useState(null);
  const [outgoingBets, setOutgoingBets] = useState(null);
  // When player is BB, they act first on every post-flop street.
  const [playerActedFirst, setPlayerActedFirst] = useState(false);
  const [isOppThinking, setIsOppThinking]       = useState(false);
  const [showingOutcome, setShowingOutcome]     = useState(false);
  const [handEndPhase, setHandEndPhase]         = useState(null);
  const [chipFlash, setChipFlash]               = useState(null);
  const [isAllInRunout, setIsAllInRunout]       = useState(false);
  // Pre-action queue: player can select their next action while opponent is thinking.
  const [preAction, setPreAction]               = useState(null); // 'fold' | 'checkCall' | 'raise' | null
  const [preActionCallCost, setPreActionCallCost] = useState(0); // toCall at time of selection
  const [preActionOppSB, setPreActionOppSB]     = useState(0);   // oppSB at time of selection
  // Guards the 310ms→700ms window inside handleRaise: blocks pre-actions from firing
  // between the opponent's visual response and the actual street/hand transition.
  const isResolvingRef = useRef(false);
  // One id per dealt hand. Timers from a hand check it so a late one can't touch
  // the next hand, and finishHand runs once per hand (a click landing while a
  // raise was resolving could end the river twice).
  const handIdRef     = useRef(0);
  const finishedIdRef = useRef(-1);

  // Dev-only test state (like Bot Practice's __POKER_STATE__), for soak tests.
  useEffect(() => {
    if (!import.meta.env.DEV) return;
    window.__TRAINER_STATE__ = {
      phase, playerChips, oppChips, pot, playerSB, oppSB,
      isOppThinking, showingOutcome, handOutcome: handOutcome ? true : null,
      position: game?.position ?? null,
    };
  });

  // Tell App while a hand is being played, so switching tabs asks first.
  const handLive = ['preflop', 'flop', 'turn', 'river'].includes(phase) && !handOutcome && !showingOutcome;
  useEffect(() => { onHandActiveChange?.(handLive); }, [handLive]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => onHandActiveChange?.(false), []); // eslint-disable-line react-hooks/exhaustive-deps

  useImperativeHandle(ref, () => ({
    reset() {
      handIdRef.current += 1; // drop any timers from the hand on the table
      setPlayerChips(STARTING_CHIPS);
      setOppChips(STARTING_CHIPS);
      setPot(0);
      setPhase('idle');
      setGame(null);
      setDecisions([]);
    },
  }));

  const triggerPlayerBet = (amount) => {
    setPlayerBetAnim({ id: Date.now(), amount });
    setTimeout(() => setPlayerBetAnim(null), 380);
  };

  const triggerOppBet = (amount) => {
    setOppBetAnim({ id: Date.now() + 1, amount });
    setTimeout(() => setOppBetAnim(null), 950);
  };

  const captureOutgoingBets = (pSB, oSB) => {
    if (pSB <= 0 && oSB <= 0) return;
    // Cancel any in-flight bet-fly animation: when a call/raise both forms a bet AND
    // immediately ends the betting round, the bet-fly and the collect ghost would
    // otherwise render as two separate, overlapping chip elements at the same spot.
    setPlayerBetAnim(null);
    setOppBetAnim(null);
    const id = Date.now();
    setOutgoingBets({
      id, playerBet: pSB, oppBet: oSB,
      // Measured from the piles still on screen, so each ghost lands on the pot.
      playerToPot: offsetToPot('trainer', 'bet-chip-player') ?? offsetToPotFromEdge('trainer', 'bottom', 14),
      oppToPot:    offsetToPot('trainer', 'bet-chip-opp')    ?? offsetToPotFromEdge('trainer', 'top', 10),
    });
    // Clear only this collect: an older timer must not cut a newer one short.
    setTimeout(() => setOutgoingBets(cur => (cur?.id === id ? null : cur)), 550);
  };

  const finishHand = (playerFolded, oppFolded, currentPot, pChips, oChips, allDecisions, pSBOverride, oSBOverride) => {
    const handId = handIdRef.current;
    if (finishedIdRef.current === handId) return;
    finishedIdRef.current = handId;
    const live = () => handIdRef.current === handId;
    isResolvingRef.current = false;
    setShowingOutcome(true);
    setIsOppThinking(false);
    // Cancel any in-flight bet animations — fold ends the hand immediately.
    setOppBetAnim(null);
    setPlayerBetAnim(null);
    setHandEndPhase(phase);
    let outcome, finalP = pChips, finalO = oChips;

    if (playerFolded) {
      outcome = 'player-folded';
      finalO  = oChips + currentPot;
    } else if (oppFolded) {
      outcome = 'opp-folded';
      finalP  = pChips + currentPot;
    } else {
      const cmp = compareHands(
        [...game.holeCards, ...game.board],
        [...game.oppHoleCards, ...game.board],
      );
      outcome = cmp;
      if (cmp === 'win')        finalP = pChips + currentPot;
      else if (cmp === 'lose')  finalO = oChips + currentPot;
      else {
        finalP = pChips + Math.floor(currentPot / 2);
        finalO = oChips + Math.ceil(currentPot / 2);
      }
    }

    const delta    = finalP - pChips;
    const toPlayer = outcome === 'win' || outcome === 'opp-folded';
    const showWinAnim = currentPot > 0 && outcome !== 'tie';

    setPot(currentPot);
    setPlayerSB(0);
    setOppSB(0);
    // Stacks show the pre-award amounts until the pot arc lands on the winner;
    // setting the winning totals here revealed the result before the cards did.
    setPlayerChips(showWinAnim ? pChips : finalP);
    setOppChips(showWinAnim ? oChips : finalO);
    setHandOutcome(outcome);
    setChipDelta(delta);
    setStats(recordHand(allDecisions));

    // Skip the collect animation when the player folds — there's no showdown,
    // so chips don't need to visibly gather before the result is shown.
    if (!playerFolded) {
      captureOutgoingBets(pSBOverride ?? playerSB, oSBOverride ?? oppSB);
    }

    if (showWinAnim) {
      // On fold: skip the 480ms collect wait and go straight to the pot-win arc.
      // On showdown: wait for bets to finish collecting first.
      const collectDelay = playerFolded ? 0 : 480;
      setTimeout(() => {
        if (!live()) return;
        // Array shape to match PokerTable's shared potWinAnim?.map(...) render —
        // a single object here previously threw "potWinAnim?.map is not a function"
        // and crashed the table on every win.
        setPotWinAnim([{
          id: Date.now(),
          animClass: toPlayer ? 'chip-fly-pot-player' : 'chip-fly-pot-opp',
          seatId: toPlayer ? 'player' : 'opp',
          to: toPlayer ? '[data-testid="chip-player"]' : '[data-testid="chip-opp"]',
          amount: currentPot,
        }]);

        setTimeout(() => {
          if (!live()) return;
          // Arc has landed — pay the winner and flash their stack
          setPlayerChips(finalP);
          setOppChips(finalO);
          setChipFlash(toPlayer ? 'win' : 'lose');

          setTimeout(() => {
            if (!live()) return;
            setPot(0);
            setPotWinAnim(null);
            setOutgoingBets(null);
            setShowingOutcome(false);
            setPhase('showdown');
          }, 380);
        }, 800); // arc duration = --dur-chip
      }, collectDelay);
    } else {
      setPot(0);
      setOutgoingBets(null);
      setShowingOutcome(false);
      setPhase('showdown');
    }
  };

  const goNextStreet = (nextIdx, currentPot, pChips, oChips, pSBOverride, oSBOverride, allDec) => {
    isResolvingRef.current = false;
    captureOutgoingBets(pSBOverride ?? playerSB, oSBOverride ?? oppSB);

    // All-in: neither player can bet — run out remaining streets automatically.
    // Use <= 0 to handle negative values if getOppAction returned more than available chips.
    if (pChips <= 0 || oChips <= 0) {
      const handId = handIdRef.current;
      setShowingOutcome(true);
      setIsAllInRunout(true);
      const runStreets = STREETS.slice(nextIdx);
      runStreets.forEach((street, i) => {
        setTimeout(() => {
          if (handIdRef.current !== handId) return;
          setPlayerChips(pChips);
          setOppChips(oChips);
          setPot(currentPot);
          setPlayerSB(0);
          setOppSB(0);
          setOppAction(null);
          setPhase(street);
        }, 550 + i * 700);
      });
      setTimeout(() => {
        if (handIdRef.current !== handId) return;
        setIsAllInRunout(false);
        finishHand(false, false, currentPot, pChips, oChips, allDec ?? decisions);
      }, 550 + runStreets.length * 700);
      return;
    }

    const nextStreet = STREETS[nextIdx];
    const newBoard   = getBoardAtStreet(game.board, nextStreet);

    if (game.position === 'BB') {
      // Player is out of position post-flop — player acts first, bot responds later.
      setPlayerChips(pChips);
      setOppChips(oChips);
      setPot(currentPot);
      setPlayerSB(0);
      setOppSB(0);
      setOppAction(null);
      setPlayerActedFirst(true);
      setPhase(nextStreet);
    } else {
      // Bot (BB) is out of position — bot acts first (original behavior).
      const botStyle = BOT_STYLES[activeStyle] || BOT_STYLES.gto;
      const oppAct   = getOppAction(nextStreet, game.oppHoleCards, newBoard, currentPot, oppGameCtx, botStyle);

      let nextO = oChips, nextOSB = 0, nextPot = currentPot;
      if (oppAct.action === 'bet' && oChips > 0) {
        const betAmt = Math.min(oppAct.amount, oChips); // cap to available chips
        nextO   = oChips - betAmt;
        nextOSB = betAmt;
        nextPot = currentPot + betAmt;
        setTimeout(() => triggerOppBet(betAmt), 620);
      }

      if (nextStreet === 'flop') {
        setOppGameCtx(prev => ({ ...prev, flopCbetMade: oppAct.cbetMade ?? false }));
      } else if (nextStreet === 'turn') {
        setOppGameCtx(prev => ({ ...prev, turnHadDraw: oppAct.hadDraw ?? false }));
      }

      setPlayerChips(pChips);
      setOppChips(nextO);
      setPot(nextPot);
      setPlayerSB(0);
      setOppSB(nextOSB);
      setOppAction(oppAct);
      setPlayerActedFirst(false);
      setPhase(nextStreet);
    }
  };

  const dealHand = () => {
    const styleId  = selectedStyle === 'random'
      ? BOT_STYLE_IDS[Math.floor(Math.random() * BOT_STYLE_IDS.length)]
      : selectedStyle;
    const botStyle = BOT_STYLES[styleId] || BOT_STYLES.gto;
    setActiveStyle(styleId);

    // The Deal button can be pressed again before the first deal re-renders.
    if (STREETS.includes(phase)) return;
    handIdRef.current += 1;
    const deck       = createDeck();
    const playerHole = [deck[0], deck[1]];
    const oppHole    = [deck[2], deck[3]];
    const board      = [deck[4], deck[5], deck[6], deck[7], deck[8]];

    const pChips = playerChips;
    const oChips = oppChips;
    const playerPos   = Math.random() > 0.5 ? 'BTN' : 'BB';
    // In HU: BTN = SB posts 500, BB posts 1000.
    const playerBlind = playerPos === 'BTN' ? SMALL_BLIND : BIG_BLIND;
    const oppBlind    = playerPos === 'BTN' ? BIG_BLIND   : SMALL_BLIND;
    // A short stack posts what it has; the pot holds only what was posted (it
    // was a flat 1,500 before, which made chips out of nothing).
    const playerPosted = Math.min(playerBlind, pChips);
    const oppPosted    = Math.min(oppBlind, oChips);
    const startPot     = playerPosted + oppPosted;
    const newP        = pChips - playerPosted;
    const newO        = oChips - oppPosted;

    // Heads-up the button (small blind) acts first preflop. When the player has
    // the button the opponent has only posted the big blind and acts after the
    // player: a raise gets its answer in handleRaise, and after a limp the big
    // blind checks its option and the flop comes. Before, the big blind acted
    // here at the deal, ahead of the player (its "Check" badge, or even a raise,
    // showed before the player had acted).
    const oppAct = playerPos === 'BTN' ? null : getOppAction('preflop', oppHole, [], startPot, {}, botStyle);
    // Default: opp committed their blind. If opp is BTN/SB and doesn't raise, they
    // limp (call the BB), so we add the call difference to the pot.
    let finalPot = startPot, finalOSB = oppPosted, finalO = newO;
    if (oppAct?.action === 'bet') {
      const raiseAmt = Math.min(oppAct.amount, oChips); // cap to available chips
      const extra    = raiseAmt - oppPosted;
      finalOSB       = raiseAmt;
      finalO         = newO - extra;
      finalPot       = startPot + extra;
    } else if (oppAct) {
      // Opp posted the SB and limps: it completes to the big blind (or what it has).
      const limpTo    = Math.min(BIG_BLIND, oChips);
      const limpExtra = Math.max(0, limpTo - oppPosted);
      finalOSB = oppPosted + limpExtra;
      finalPot = startPot + limpExtra;
      finalO   = newO - limpExtra;
    }

    setOppGameCtx({ didRaisePreflop: oppAct?.raisedPreflop ?? false, flopCbetMade: false, turnHadDraw: false });
    setPlayerChips(newP);
    setOppChips(finalO);
    setPot(finalPot);
    setPlayerSB(playerPosted);
    setOppSB(finalOSB);
    // An SB that completes to the big blind has called, not checked.
    setOppAction(!oppAct ? null
      : oppAct.action !== 'bet' && oppBlind === SMALL_BLIND ? { ...oppAct, action: 'call' } : oppAct);
    setShowRaiseMenu(false);
    setHandOutcome(null);
    setChipDelta(0);
    setDecisions([]);
    setOutgoingBets(null);
    setPlayerActedFirst(false);
    setIsOppThinking(false);
    setShowingOutcome(false);
    setHandEndPhase(null);
    setChipFlash(null);
    setIsAllInRunout(false);
    setPreAction(null);
    setPreActionCallCost(0);
    setPreActionOppSB(0);
    isResolvingRef.current = false;
    setDealKey(k => k + 1);
    setGame({ holeCards: playerHole, board, position: playerPos, oppHoleCards: oppHole });
    setPhase('preflop');

    if (oppAct?.action === 'bet') triggerOppBet(oppAct.amount);
  };

  const handleAction = (action) => {
    // A raise is still being answered, or the hand is already over.
    if (isResolvingRef.current || finishedIdRef.current === handIdRef.current) return;
    setShowRaiseMenu(false);
    const board  = getBoardAtStreet(game.board, phase);
    const toCall = Math.max(0, oppSB - playerSB);

    let newP = playerChips, newO = oppChips, newPot = pot, newPSB = playerSB;
    if (action === 'fold') {
      // keep newPot = pot so finishHand can fire the win-arc animation to opp
    } else if (action === 'call' && toCall > 0) {
      const actual    = Math.min(toCall, playerChips);
      const oppRefund = toCall - actual;
      newP   = playerChips - actual;
      newO   = oppChips + oppRefund;
      newPot = pot + actual - oppRefund;
      newPSB = playerSB + actual;
      triggerPlayerBet(newPSB); // full new total, not the delta — matches what the static pile shows
    }

    const result   = evaluateDecision(phase, action, game.holeCards, board, game.position, { pot, toCall });
    const decision = { street: phase, action, board: [...board], holeCards: [...game.holeCards], position: game.position, facingBet: toCall > 0, ...result };
    const newDec   = [...decisions, decision];
    setDecisions(newDec);

    const streetIdx = STREETS.indexOf(phase);
    const isLast    = streetIdx === STREETS.length - 1;

    if (action === 'fold') {
      finishHand(true, false, newPot, newP, newO, newDec);
      return;
    }

    // Player-first mode (player is BB): player just checked — now let bot act on same street.
    if (playerActedFirst && toCall === 0) {
      const botStyle = BOT_STYLES[activeStyle] || BOT_STYLES.gto;
      const oppAct   = getOppAction(phase, game.oppHoleCards, board, newPot, oppGameCtx, botStyle);

      if (phase === 'flop') {
        setOppGameCtx(prev => ({ ...prev, flopCbetMade: oppAct.cbetMade ?? false }));
      } else if (phase === 'turn') {
        setOppGameCtx(prev => ({ ...prev, turnHadDraw: oppAct.hadDraw ?? false }));
      }

      setPlayerActedFirst(false);

      if (oppAct.action === 'bet') {
        // Bot bets after player check — player must now respond.
        // Cap to available chips (mirrors goNextStreet logic) so oppChips never goes negative.
        const betAmt  = Math.min(oppAct.amount, newO);
        const nextO   = newO - betAmt;
        const nextOSB = betAmt;
        const nextPot = newPot + betAmt;
        // Show the bet only when the "thinking" dots finish. Updating the
        // opponent's stack, bet and badge up front gave the bet away early (the
        // stack dropped and the queued Call showed the amount mid-"thinking").
        setIsOppThinking(true);
        setOppAction(null);
        setPlayerChips(newP);
        setPlayerSB(0);
        const handId = handIdRef.current;
        setTimeout(() => {
          if (handIdRef.current !== handId) return;
          setIsOppThinking(false);
          triggerOppBet(betAmt);
          setOppChips(nextO);
          setPot(nextPot);
          setOppSB(nextOSB);
          setOppAction({ ...oppAct, amount: betAmt });
        }, 300);
      } else {
        // Bot also checked — advance to next street or finish.
        if (isLast) {
          finishHand(false, false, newPot, newP, newO, newDec, newPSB);
        } else {
          goNextStreet(streetIdx + 1, newPot, newP, newO, newPSB, undefined, newDec);
          setPlayerSB(0);
        }
      }
      return;
    }

    if (isLast) {
      finishHand(false, false, newPot, newP, newO, newDec, newPSB);
    } else {
      goNextStreet(streetIdx + 1, newPot, newP, newO, newPSB, undefined, newDec);
      setPlayerSB(0);
    }
  };

  const handleRaise = (raiseTotal) => {
    if (isResolvingRef.current || finishedIdRef.current === handIdRef.current) return;
    isResolvingRef.current = true;
    const board  = getBoardAtStreet(game.board, phase);
    const extra  = raiseTotal - playerSB;
    const newPot = pot + extra;

    const resp      = getOppRaiseResponse(phase, game.oppHoleCards, board, raiseTotal, oppSB, newPot, oppGameCtx, BOT_STYLES[activeStyle]);
    const oppFolded = resp.action === 'fold';

    // Hoist oppExtra so the triggerOppBet closure can capture it.
    let oppExtra = 0;
    let finalP   = playerChips - extra;
    let finalO   = oppChips, finalOSB = oppSB, finalPot = newPot;
    if (!oppFolded) {
      oppExtra        = Math.min(raiseTotal - oppSB, oppChips);
      const shortfall = (raiseTotal - oppSB) - oppExtra; // > 0 when opp is all-in
      finalP   += shortfall;          // return uncallable portion to player
      finalO    = oppChips - oppExtra;
      finalOSB  = oppSB + oppExtra;
      finalPot  = newPot + oppExtra - shortfall;
    }

    const facedCall = Math.max(0, oppSB - playerSB);
    const result    = evaluateDecision(phase, 'raise', game.holeCards, board, game.position, { pot, toCall: facedCall });
    const decision  = { street: phase, action: 'raise', board: [...board], holeCards: [...game.holeCards], position: game.position, facingBet: facedCall > 0, ...result };
    const newDec    = [...decisions, decision];
    setDecisions(newDec);
    setShowRaiseMenu(false);
    setIsOppThinking(true);

    // Place player chips at the betting line immediately; deduct from stack.
    // Also update pot so collectedPot = pot - playerSB - oppSB stays correct.
    setPlayerSB(raiseTotal);
    setPlayerChips(finalP);
    setPot(newPot);
    triggerPlayerBet(raiseTotal); // full new total, not the delta — matches what the static pile shows

    const streetIdx = STREETS.indexOf(phase);
    const isLast    = streetIdx === STREETS.length - 1;

    // Snapshot bet amounts now — avoids stale-closure issues in the delayed callbacks.
    const pSBSnap = raiseTotal;
    const oSBSnap = finalOSB;
    const handId  = handIdRef.current;

    if (!oppFolded) {
      // Show opponent's response after the player's chips have settled.
      setTimeout(() => {
        if (handIdRef.current !== handId) return;
        setIsOppThinking(false);
        triggerOppBet(finalOSB); // full new total, not the delta — matches what the static pile shows
        setOppChips(finalO);
        setOppSB(finalOSB);
        setPot(finalPot);
      }, 310);
    }

    // After both bet stacks are visible, sweep to pot and advance game state.
    setTimeout(() => {
      if (handIdRef.current !== handId) return;
      if (oppFolded || isLast) {
        finishHand(false, oppFolded, finalPot, finalP, finalO, newDec, pSBSnap, oppFolded ? oppSB : oSBSnap);
      } else {
        goNextStreet(streetIdx + 1, finalPot, finalP, finalO, pSBSnap, oSBSnap, newDec);
      }
    }, 700);
  };

  const handleDealAgain = () => {
    isResolvingRef.current = false;
    setPhase('idle');
    setGame(null);
    setDecisions([]);
    setShowRaiseMenu(false);
    setHandOutcome(null);
    setIsOppThinking(false);
    setShowingOutcome(false);
    setHandEndPhase(null);
    setChipFlash(null);
    setIsAllInRunout(false);
    setPreAction(null);
    setPreActionCallCost(0);
    setPreActionOppSB(0);
  };

  const handleRebuy = () => {
    handIdRef.current += 1;
    setPlayerChips(STARTING_CHIPS);
    setOppChips(STARTING_CHIPS);
    setPhase('idle');
    setGame(null);
    setDecisions([]);
  };

  // Execute queued pre-action when opponent finishes thinking.
  useEffect(() => {
    if (isOppThinking || !preAction || !STREETS.includes(phase)) return;
    if (showingOutcome || handOutcome) return;
    if (isResolvingRef.current) return;

    const newToCall      = Math.max(0, oppSB - playerSB);
    const pendingAction  = preAction;
    const storedCallCost = preActionCallCost;

    setPreAction(null);
    setPreActionCallCost(0);
    setPreActionOppSB(0);

    if (pendingAction === 'fold') {
      handleAction('fold');
    } else if (pendingAction === 'checkCall') {
      const valid = storedCallCost === 0 ? newToCall === 0 : newToCall <= storedCallCost;
      if (valid) handleAction(newToCall === 0 ? 'check' : 'call');
    } else if (pendingAction === 'raise') {
      setShowRaiseMenu(true);
    }
  }, [isOppThinking, preAction]); // eslint-disable-line react-hooks/exhaustive-deps

  const visibleBoard = game ? getBoardAtStreet(game.board, phase) : [];
  const allVisible   = game ? [...game.holeCards, ...visibleBoard] : [];
  const handResult   = allVisible.length > 0 ? evaluateBestHand(allVisible) : null;
  // Before the flop "High Card" says nothing; name the starting hand instead.
  const heroLabel    = phase === 'preflop' && game ? startingHandName(game.holeCards) : handResult?.name;
  const toCall       = Math.max(0, oppSB - playerSB);

  // ── Idle screen ───────────────────────────────────────────────────────────────

  if (phase === 'idle') {
    if (playerChips <= 0 || oppChips <= 0) {
      return <GameOver playerChips={playerChips} oppChips={oppChips} onRebuy={handleRebuy} stats={stats} />;
    }
    const sel = STYLE_OPTIONS.find(o => o.id === selectedStyle);
    return (
      <div className="space-y-4">
        {/* Deal first: the screen opens on the thing you came to do. */}
        <div className="text-center space-y-3 pt-2">
          <div>
            <h2 className="text-xl font-bold text-white">Deal Me In</h2>
            <p className="text-sm text-gray-400 mt-1 max-w-xs mx-auto">
              Play through the full hand, then get a complete review of every decision.
            </p>
          </div>

          {/* Opponent style — always visible, one tap */}
          <div className="text-left space-y-2">
            <p className="text-[10px] uppercase tracking-widest text-gray-400 px-1">Opponent</p>
            <div className="flex gap-2 overflow-x-auto pb-1 -mx-1 px-1" role="group" aria-label="Opponent style">
              {STYLE_OPTIONS.map(opt => (
                <button
                  key={opt.id}
                  data-testid={`trainer-style-${opt.id}`}
                  aria-pressed={selectedStyle === opt.id}
                  onClick={() => { savePref('botStyle', opt.id); setSelectedStyle(opt.id); }}
                  style={{ borderColor: selectedStyle === opt.id ? opt.color : 'rgba(255,255,255,0.08)', flexShrink: 0, minHeight: 48 }}
                  className={`flex flex-col items-center justify-center gap-0.5 px-3 rounded-xl border-2 transition-all duration-150
                    ${selectedStyle === opt.id ? 'bg-white/10' : 'bg-white/[0.03] hover:bg-white/[0.07]'}`}
                >
                  <span className="text-base leading-none">{opt.emoji}</span>
                  <span className="text-[10px] font-semibold text-white whitespace-nowrap">{opt.name}</span>
                </button>
              ))}
            </div>
            {sel && (
              <p className="text-xs leading-relaxed px-1">
                <span style={{ color: sel.color }} className="font-semibold">
                  {sel.id === 'callingStation' ? 'Calling Station' : sel.id === 'lag' ? 'Loose Aggressive' : sel.name}
                </span>
                <span className="text-gray-400"> — {sel.description}</span>
              </p>
            )}
          </div>

          <button
            onClick={dealHand}
            className="w-full text-white font-bold py-4 text-base tracking-widest
              transition-all duration-150 active:scale-95 uppercase"
            style={{
              background: '#e03030',
              borderRadius: 8,
              letterSpacing: '0.12em',
              boxShadow: '0 4px 18px rgba(224,48,48,0.35), inset 0 1px 0 rgba(255,255,255,0.1)',
            }}
          >
            ♠ Deal Hand
          </button>
        </div>

        <div className="bg-white/5 border border-white/10 rounded-2xl p-4">
          <div className="flex justify-between items-center">
            <div className="flex flex-col items-start gap-1.5">
              <p className="text-[10px] uppercase tracking-widest text-gray-400">Your chips</p>
              <ChipStack amount={playerChips} size="lg" />
            </div>
            <div className="flex flex-col items-end gap-1.5">
              <p className="text-[10px] uppercase tracking-widest text-gray-400">Opponent</p>
              <ChipStack amount={oppChips} size="lg" />
            </div>
          </div>
          <p className="text-[10px] text-gray-500 mt-2">Practice chips for the Trainer — separate from your bank.</p>
        </div>

        <StatsPanel stats={stats} onReset={setStats} />
      </div>
    );
  }

  // ── Showdown / hand review ────────────────────────────────────────────────────

  if (phase === 'showdown') {
    const gameOver    = playerChips <= 0 || oppChips <= 0;
    if (gameOver) return <GameOver playerChips={playerChips} oppChips={oppChips} onRebuy={handleRebuy} stats={stats} />;
    const revealedOpt = selectedStyle === 'random' && activeStyle
      ? STYLE_OPTIONS.find(o => o.id === activeStyle)
      : null;
    return (
      <div className="space-y-6">
        {revealedOpt && (
          <div className="bg-indigo-950/40 border border-indigo-500/20 rounded-2xl p-3 text-center space-y-1">
            <p className="text-[10px] uppercase tracking-widest text-indigo-400/60">Bot Revealed</p>
            <p className="text-sm text-white">
              {revealedOpt.emoji}{' '}
              <span style={{ color: revealedOpt.color }} className="font-bold">
                {revealedOpt.id === 'callingStation' ? 'Calling Station' : revealedOpt.id === 'lag' ? 'Loose Aggressive' : revealedOpt.name}
              </span>
              <span className="text-gray-400"> — {revealedOpt.description}</span>
            </p>
            {revealedOpt.counter && (
              <p className="text-xs text-gray-500">Counter: {revealedOpt.counter}</p>
            )}
          </div>
        )}
        <Scorecard
          decisions={decisions}
          holeCards={game.holeCards}
          fullBoard={handEndPhase ? getBoardAtStreet(game.board, handEndPhase) : game.board}
          oppHoleCards={handOutcome === 'win' || handOutcome === 'lose' || handOutcome === 'split' ? game.oppHoleCards : null}
          handOutcome={handOutcome}
          chipDelta={chipDelta}
          onDealAgain={handleDealAgain}
        />
        <StatsPanel stats={stats} onReset={setStats} />
      </div>
    );
  }

  // ── Active hand ───────────────────────────────────────────────────────────────

  const communityDelay = (i) => {
    if (phase === 'flop' && i < 3) return i * 150;
    if ((phase === 'turn' && i === 3) || (phase === 'river' && i === 4)) return 0;
    return undefined;
  };

  // Chips already collected into the pot from previous streets
  const collectedPot = pot - playerSB - oppSB;

  return (
    <div className="space-y-3 pt-2">
      {/* Position badge (the street shows in the progress dots below) */}
      <div className="flex justify-end items-center px-1">
        <span className="sr-only">{STREET_LABEL[phase]}</span>
        <PositionBadge position={game.position} />
      </div>

      {/* Opponent seat */}
      <PlayerSeat
        variant="opp"
        avatarEmoji={activeStyle ? BOT_STYLES[activeStyle]?.emoji : '🤖'}
        avatarColor={activeStyle ? BOT_STYLES[activeStyle]?.color : '#6366f1'}
        faceDown={true}
        dealKey={dealKey}
        seatId="opp"
        chips={oppChips}
        actionBadge={
          isOppThinking
            ? <OppThinkingBadge />
            : oppAction && <OppActionBadge key={`${oppAction.action}-${oppAction.amount ?? 0}`} oppAction={oppAction} />
        }
        badge={activeStyle && (
          <BotStyleBadge styleId={activeStyle} isRandom={selectedStyle === 'random'} />
        )}
      />

      {/* Oval poker table */}
      <PokerTable
        pot={collectedPot > 0 ? collectedPot : 0}
        playerBetAnim={playerBetAnim}
        oppBetAnim={oppBetAnim}
        potWinAnim={potWinAnim}
        collectPulseId={outgoingBets?.id ?? null}
      >
        {/* Opponent bet — suppressed while its own bet-fly or the collect ghost is in
            flight, so the static pile never coexists with either (matches BotPractice's
            guard; DealMeIn's setOppSB can already reflect the new total, via handleRaise,
            in the same render the bet-fly starts). */}
        {oppSB > 0 && !oppBetAnim && !outgoingBets && (
          // Label beside the chips: with the label underneath, a tall stack's amount
          // ended up under the community cards (top: 44) and couldn't be read.
          <div data-testid="bet-chip-opp" className="absolute left-1/2 -translate-x-1/2" style={{ top: 10 }}>
            <ChipStack amount={oppSB} size="sm" labelSide="right" />
          </div>
        )}

        {/* Community cards */}
        <div className="absolute left-1/2 -translate-x-1/2 flex gap-1.5" style={{ top: 44 }}>
          {[0, 1, 2, 3, 4].map(i => {
            const isRevealed = i < visibleBoard.length;
            return (
              isRevealed ? (
                <Card
                  key={`${dealKey}-c${i}-${isRevealed}`}
                  card={game.board[i]}
                  faceDown={false}
                  size="md"
                  animDelay={communityDelay(i)}
                />
              ) : (
                // Empty slot outline: an undealt card is not a face-down card.
                <div
                  key={`${dealKey}-c${i}-empty`}
                  data-testid="board-slot-empty"
                  aria-hidden="true"
                  className="rounded-lg"
                  style={{ width: 46, height: 66, border: '1.5px dashed rgba(255,255,255,0.14)' }}
                />
              )
            );
          })}
        </div>

        {/* Outgoing bet ghosts — slide toward pot center on street/hand end */}
        {outgoingBets?.oppBet > 0 && (
          <div key={`out-${outgoingBets.id}-opp`}
               className="absolute left-1/2 -translate-x-1/2"
               style={{ top: 10 }}>
            <div className="chip-collect-to-pot" style={collectVars(outgoingBets.oppToPot, { dx: 0, dy: 100 })}>
              <ChipStack amount={outgoingBets.oppBet} size="sm" labelSide="right" />
            </div>
          </div>
        )}
        {outgoingBets?.playerBet > 0 && (
          <div key={`out-${outgoingBets.id}-player`}
               className="absolute left-1/2 -translate-x-1/2"
               style={{ bottom: 14 }}>
            <div className="chip-collect-to-pot" style={collectVars(outgoingBets.playerToPot, { dx: 0, dy: -60 })}>
              <ChipStack amount={outgoingBets.playerBet} size="sm" />
            </div>
          </div>
        )}

        {/* Player bet — mirrors opponent bet at bottom: 14; same suppression guard */}
        {playerSB > 0 && !playerBetAnim && !outgoingBets && (
          <div data-testid="bet-chip-player" className="absolute left-1/2 -translate-x-1/2" style={{ bottom: 14 }}>
            <ChipStack amount={playerSB} size="sm" />
          </div>
        )}

        {/* Showdown transition overlay — shown while finishHand plays out */}
        {showingOutcome && (
          <div className="absolute inset-0 flex items-center justify-center pointer-events-none"
               style={{ borderRadius: 100, background: 'rgba(0,0,0,0.38)' }}>
            <span className="raise-popup text-white text-[11px] font-bold uppercase tracking-[0.3em] opacity-80">
              {handOutcome?.includes('folded') ? 'Folded' : 'Showdown'}
            </span>
          </div>
        )}
      </PokerTable>

      {/* Player seat */}
      <PlayerSeat
        variant="hero"
        avatarNode={<SeatAvatar avatarId={playerAvatar} size={38} />}
        cards={game.holeCards}
        faceDown={false}
        dealKey={dealKey}
        seatId="player"
        chips={playerChips}
        name={playerName || 'You'}
        label={heroLabel}
        chipFlash={chipFlash}
      />

      {/* Street progress */}
      <StreetIndicator currentStreet={phase} decisions={decisions} hideResults />

      {/* Action buttons — sticky bottom bar so they stay under your thumb */}
      <div data-testid="action-bar" className="action-bar sticky bottom-0 z-30 -mx-3 px-3 pt-2">
      <div key={phase} className={`relative ${!handOutcome && !showingOutcome ? 'action-ready' : ''}`}>
        {showRaiseMenu && (
          <RaiseMenu
            pot={pot}
            playerSB={playerSB}
            oppSB={oppSB}
            playerChips={playerChips}
            onRaise={handleRaise}
            onCancel={() => setShowRaiseMenu(false)}
          />
        )}
        <ActionButtons
          onAction={(a) => a === 'raise' ? setShowRaiseMenu(true) : handleAction(a)}
          disabled={!!handOutcome || showingOutcome || isOppThinking}
          toCall={toCall}
          chipsIn={playerSB}
        />
        {isOppThinking && !showingOutcome && (
          <PreActionButtons
            toCall={toCall}
            preAction={preAction}
            onPreAction={(action) => {
              setPreAction(action);
              setPreActionCallCost(toCall);
              setPreActionOppSB(oppSB);
            }}
          />
        )}
      </div>
      </div>
    </div>
  );
}

export default forwardRef(DealMeIn);
