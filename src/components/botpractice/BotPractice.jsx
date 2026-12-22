import { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import { buildSidePots, findPotWinners, uncalledExcess } from '../../engine/sidePots.js';
import Card from '../shared/Card';
import ChipStack from '../shared/ChipStack';
import PlayerSeat from '../shared/PlayerSeat';
import PokerTable from '../shared/PokerTable';
import ActionButtons from '../shared/ActionButtons';
import RaiseMenu from '../shared/RaiseMenu';
import PreActionButtons from '../shared/PreActionButtons';
import {
  STREETS, STREET_LABEL, STARTING_CHIPS, BOT_ACTION_DELAY,
  getOppAction, getOppRaiseResponse, compareHands, seatPosition, isInPositionRange,
  BIG_BLIND, SMALL_BLIND, fmt, BOT_STYLES,
} from '../../engine/constants';
import { createBrain, createReads } from '../../engine/botBrain/index.js';
import { createTableDecider, finishHandForBrains } from '../../engine/botBrain/tableBots.js';
import { createDeck, getBoardAtStreet } from '../../engine/gtoLogic';
import { evaluateBestHand } from '../../engine/handEvaluator';
import { HERO_AVATAR } from '../../ui/theme';
import { loadBotChips, saveBotChips, saveHandToHistory, loadPref, savePref } from '../../platform/storage';
import { isAutomatedBrowser } from '../../ui/automation';
import { SHOWDOWN_HOLD_MS, WIN_FLIGHT_MS, COLLECT_LANDED_MS, COLLECT_CLEAR_MS, slowWinMoment } from '../../ui/winMoment';
import WinBanner from '../shared/WinBanner';
import { offsetToPot, offsetToPotFromEdge, collectVars } from '../../ui/chipFlight';
import { SeatAvatar } from '../trainer/DealMeIn';
import {
  initHandRecord, recordAction, finalizeHandRecord,
} from '../../engine/handHistory';
import { evaluateDecision } from '../../engine/decisionAnalyzer';
import { firstToActSeat, openingPending, runBotTurns } from '../../engine/bettingRound';
import { fitSeatLayout } from '../../ui/seatLayout';
import { testOverrides } from '../../engine/testOverrides';
import HandHistoryPanel from './HandHistoryPanel';
import LeaveConfirm from '../shared/LeaveConfirm';

const TABLE_MIN = 100_000; // 100 big blinds — realistic minimum buy-in
const RESULT_HOLD_MS = 1500; // how long a hand's result shows before the next hand deals itself
// Buy-in quick picks, in big blinds ('max' = the whole bank).
const BUY_IN_PICKS = [100, 200, 500, 'max'];

// The buy-in the setup screen starts on: the last pick (100 BB the first time),
// never more than the bank. Automated test browsers keep the old default (the
// whole bank) unless a test sets defaultBuyInBB.
// The last buy-in quick pick: a number of big blinds or 'max' (100 BB the first time).
function savedBuyInPick() {
  const v = loadPref('poker-trainer-buyInBB', '100');
  return v === 'max' ? 'max' : (Number(v) || 100);
}

function defaultBuyIn(bank) {
  const testBB = testOverrides().defaultBuyInBB;
  const pick = testBB ?? (isAutomatedBrowser() ? 'max' : savedBuyInPick());
  const want = pick === 'max' ? bank : pick * BIG_BLIND;
  return Math.max(TABLE_MIN, Math.min(want, bank));
}
const STREET_RAISE_CAP = 4; // max aggressive actions per street; prevents unbounded re-raise loops

const BOT_NAMES = ['Alex', 'Blake', 'Casey', 'Drew', 'Ellis'];
// Each seat's look. Bots no longer carry a play-style label: each one is its
// own blend of traits (src/engine/botBrain), so the avatar says nothing about
// how it plays.
const BOT_AVATARS = [
  { emoji: '🦊', color: '#f97316' }, { emoji: '🐻', color: '#a16207' }, { emoji: '🦉', color: '#64748b' },
  { emoji: '🐺', color: '#6366f1' }, { emoji: '🦁', color: '#eab308' },
];

// End-to-end test hooks that script the old rule-based bots exactly. When one
// is set, bots use that scripted logic (getOppAction / getOppRaiseResponse) so
// the existing tests keep their fixed behavior; otherwise every bot uses its brain.
function scriptedBotHooks(to) {
  return !!(to.botPreflopRaise || to.botNeverBet || to.botAlwaysBet || to.botCall || to.bot3Bet || Array.isArray(to.botSeq));
}

// ── Helpers ───────────────────────────────────────────────────────────────────

function makeBot(i) {
  const _to       = testOverrides();
  const testChips = _to.chips  ?? null;
  const testStyle = _to.botStyle ?? null;
  return {
    id: i, name: BOT_NAMES[i], avatar: BOT_AVATARS[i % BOT_AVATARS.length],
    // A test can pin a bot to one pure type with botStyle; players get a blend.
    brain: createBrain(testStyle ?? undefined),
    // Only the scripted test bots read this (see scriptedBotHooks).
    style: BOT_STYLES[testStyle] ?? BOT_STYLES.gto,
    chips: (testChips && testChips[i] !== undefined) ? testChips[i] : STARTING_CHIPS,
    holeCards: [], folded: false, streetBet: 0,
    ctx: { didRaisePreflop: false, flopCbetMade: false, turnHadDraw: false },
  };
}

function updCtx(ctx, street, act) {
  return {
    ...ctx,
    didRaisePreflop: street === 'preflop' ? (act.raisedPreflop ?? ctx.didRaisePreflop) : ctx.didRaisePreflop,
    flopCbetMade:    street === 'flop'    ? (act.cbetMade    ?? ctx.flopCbetMade)    : ctx.flopCbetMade,
    turnHadDraw:     street === 'turn'    ? (act.hadDraw     ?? ctx.turnHadDraw)     : ctx.turnHadDraw,
  };
}

// One bot's decision for the seat-ordered betting loop (src/engine/bettingRound.js).
// These are the same choices the old all-bots-first botStreetAction / handleRaise
// loops made; the difference is that the loop now asks each bot in seat order,
// starting from the correct seat, and stops when the action reaches the player.
// position is stored on each bot as bot.position (assigned in dealHand).
// respondingToPlayerRaise turns on the botFold / flopFoldMax test hooks, which
// only ever applied to bots answering a player raise.
function makeBotDecider(street, board, { respondingToPlayerRaise = false, brainTable = null } = {}) {
  const to = testOverrides();
  let flopFolded = 0;
  const scripted = scriptedBotHooks(to) || !brainTable;
  const brainDecide = scripted ? null : createTableDecider({ street, board, bigBlind: BIG_BLIND, raiseCap: STREET_RAISE_CAP, ...brainTable });
  return (bot, botIdx, info) => {
    const { tableBet, toCall, pot } = info;
    const pos = bot.position || null;
    if (!scripted) {
      // Forced-fold test hooks still apply on top of the brain.
      if (toCall > 0 && respondingToPlayerRaise && to.botFold) return { action: 'fold' };
      if (toCall > 0 && respondingToPlayerRaise && street === 'flop' && to.flopFoldMax != null && to.flopFoldMax >= 0 && flopFolded < to.flopFoldMax) {
        flopFolded++;
        return { action: 'fold' };
      }
      if (toCall > 0 && street === 'preflop' && to.preflopFoldIndices?.includes(botIdx)) return { action: 'fold' };
      return brainDecide(bot, botIdx, info);
    }
    if (toCall <= 0) {
      // Nothing to call: check or open (preflop this is the big blind's option).
      const act = getOppAction(street, bot.holeCards, board, pot, bot.ctx, bot.style, pos);
      if (act.action === 'bet' && act.amount > tableBet) {
        return { action: 'raise', target: act.amount, ctx: updCtx(bot.ctx, street, act) };
      }
      return { action: 'check' };
    }
    if (respondingToPlayerRaise) {
      if (to.botFold) return { action: 'fold' };
      if (street === 'flop' && to.flopFoldMax != null && to.flopFoldMax >= 0 && flopFolded < to.flopFoldMax) {
        flopFolded++;
        return { action: 'fold' };
      }
    }
    // Test hook: force specific bot indices to fold preflop when facing a bet.
    if (street === 'preflop' && to.preflopFoldIndices?.includes(botIdx)) return { action: 'fold' };

    // BUG D FIX: preflop with only blinds posted is an "unopened" pot — bots there
    // are opening (open-raise ranges via getOppAction), not answering a raise.
    if (street === 'preflop' && tableBet <= BIG_BLIND) {
      if (to.botCall) return { action: 'call' }; // test hook: limp to the BB
      const act = getOppAction(street, bot.holeCards, board, pot, bot.ctx, bot.style, pos);
      if (act.action === 'bet' && act.amount > tableBet) {
        return { action: 'raise', target: act.amount, ctx: updCtx(bot.ctx, street, act) };
      }
      return { action: 'call' };
    }

    const resp = getOppRaiseResponse(street, bot.holeCards, board, tableBet, bot.streetBet || 0, pot, bot.ctx, bot.style, pos);
    if (resp.action === 'fold')  return { action: 'fold' };
    if (resp.action === 'raise') return { action: 'raise', target: resp.amount };
    return { action: 'call' };
  };
}

// Pace of the play-out after the player folds: quicker than a live hand.
const WATCH_ACTION_DELAY = 240; // ms between bot actions
const WATCH_STREET_DELAY = 450; // ms before the next street is dealt

// ── Seat model ───────────────────────────────────────────────────────────────────
// Single source of truth for every bot seat and bet-chip position: fitSeatLayout
// (src/ui/seatLayout.js). The player is fixed at the bottom (180°); bots spread
// evenly clockwise. Each seat is pushed out along its ray until it clears the rail,
// so seats sit around the table, not on the felt; the seat's bet chips sit on the
// same ray inside the felt. The layout picks the widest table (and the larger seat
// style when it fits) that keeps every seat on screen. Positions are pixels from
// the table's top-left corner, so the static pile, the bet-fly and the collect
// ghost all use the same numbers.
// Positions are given relative to the table's centre (calc(50% ± px)) because
// absolutely positioned children are placed inside the table's 20px rail border,
// while the layout is measured on the outer edge; the centre is the same for both.
function centreOffset(layout, p) {
  return { left: `calc(50% + ${p.x - layout.tableW / 2}px)`, top: `calc(50% + ${p.y - layout.tableH / 2}px)` };
}

function seatStyleFrom(layout, botIndex) {
  const p = layout?.seats?.[botIndex];
  if (!p) return { position: 'absolute', left: '50%', top: 0, transform: 'translate(-50%, -50%)' };
  return { position: 'absolute', ...centreOffset(layout, p), transform: 'translate(-50%, -50%)' };
}

// From a bot's bet pile to the pot pill (centred, top 118px, ~26px tall), in px.
// Used for a collect ghost when the pile itself isn't on screen to measure.
function layoutOffsetToPot(layout, botIndex) {
  const p = layout?.chips?.[botIndex];
  if (!p) return { dx: 0, dy: 110 };
  const potY = 118 + 13 - layout.tableH / 2; // pot centre, from the table's centre
  return { dx: -(p.x - layout.tableW / 2), dy: potY - (p.y - layout.tableH / 2) };
}

function chipStyleFrom(layout, botIndex) {
  const p = layout?.chips?.[botIndex];
  if (!p) return { left: '50%', top: 14, transform: 'translate(-50%, -50%)' };
  return { ...centreOffset(layout, p), transform: 'translate(-50%, -50%)' };
}

// Compute the pixel offset from the pot center (top:118px in the table) to a bot's seat.
// Used to drive the --pot-dx / --pot-dy CSS variables on chip-fly-pot-target animations.
function getBotSeatOffset(botId) {
  // Both game modes can be mounted (hidden tabs stay alive), so look inside the Bots one.
  const scope   = document.querySelector('[data-mode="bots"]') ?? document;
  const tableEl = scope.querySelector('[data-testid="poker-table"]');
  const seatEl  = scope.querySelector(`[data-testid="bot-seat-${botId}"]`);
  if (!tableEl || !seatEl) return { dx: 0, dy: -60 };
  const tr = tableEl.getBoundingClientRect();
  const sr = seatEl.getBoundingClientRect();
  return {
    dx: (sr.left + sr.width  / 2) - (tr.left + tr.width  / 2),
    dy: (sr.top  + sr.height / 2) - (tr.top  + 118),
  };
}

// Seat bubble text for a bot's action event from walkBots.
function actionText(e) {
  const bet = e.snapshot[e.botIdx]?.streetBet ?? 0;
  if (e.action === 'call')   return `Call ${fmt(e.amount)}`;
  if (e.action === 'bet')    return `Bet ${fmt(bet)}`;
  if (e.action === 'raise')  return `Raise to ${fmt(bet)}`;
  if (e.action === 'all-in') return 'All in';
  if (e.action === 'fold')   return 'Fold';
  return 'Check';
}

// ── Main component ─────────────────────────────────────────────────────────────

export default function BotPractice({ onHandActiveChange, active = true, playerAvatar = null }) {
  const [phase, setPhase]                     = useState('setup');
  const [botCount, setBotCount]               = useState(() => Number(loadPref('poker-trainer-botCount', '5')) || 5);
  const [bots, setBots]                       = useState([]);
  const [playerChips, setPlayerChips]         = useState(() => loadBotChips().player);
  const [playerHoleCards, setPlayerHoleCards] = useState([]);
  const playerHoleCardsRef = useRef([]);
  playerHoleCardsRef.current = playerHoleCards;
  const [fullBoard, setFullBoard]             = useState([]);
  const [pot, setPot]                         = useState(0);
  const [tableBet, setTableBet]               = useState(0);
  const [playerStreetBet, setPlayerStreetBet] = useState(0);
  const [dealKey, setDealKey]                 = useState(0);
  const [showRaiseMenu, setShowRaiseMenu]     = useState(false);
  const [showHistory,  setShowHistory]        = useState(false);
  const [result, setResult]                   = useState(null);
  const [chipFlash, setChipFlash]             = useState(null);
  const [winBanner, setWinBanner]             = useState(null); // { handName, amount } during a showdown win
  const [revealed, setRevealed]               = useState(false);
  const [streetPot, setStreetPot]             = useState(0);

  const [botActing, setBotActing]             = useState(false);
  const [playerActedThisStreet, setPlayerActedThisStreet] = useState(false);
  // True when the last aggressive action facing the player was an incomplete all-in (< BIG_BLIND),
  // which per poker rules does not reopen the betting.
  const [raiseLocked, setRaiseLocked]         = useState(false);
  // Tracks total aggressive actions this street (player raise + any bot re-raises).
  // Capped at STREET_RAISE_CAP; reset each new street.
  const [streetRaiseCount, setStreetRaiseCount] = useState(0);
  // Pre-action queue: player can select their next action while bots are acting.
  const [preAction, setPreAction]             = useState(null); // 'fold' | 'checkCall' | 'raise' | null
  const [preActionCallCost, setPreActionCallCost] = useState(0); // toCall at time of selection
  const [preActionTableBet, setPreActionTableBet] = useState(0); // tableBet at time of selection

  // Seat layout: the table area's measured width decides the table width, seat
  // style and every seat/chip position (fitSeatLayout).
  const [tableAreaW, setTableAreaW] = useState(360);
  const tableAreaObs = useRef(null);
  const tableAreaRef = useCallback((node) => {
    tableAreaObs.current?.disconnect();
    tableAreaObs.current = null;
    if (!node) return;
    setTableAreaW(node.clientWidth);
    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(entries => {
        const w = entries[0]?.contentRect?.width;
        if (w) setTableAreaW(w);
      });
      ro.observe(node);
      tableAreaObs.current = ro;
    }
  }, []);
  const seatLayout = useMemo(
    () => fitSeatLayout({ containerW: tableAreaW, botCount: bots.length }),
    [tableAreaW, bots.length],
  );
  const seatLayoutRef = useRef(seatLayout);
  seatLayoutRef.current = seatLayout;
  const [botRevealStep, setBotRevealStep]     = useState(null);
  // What each bot did last on this street ("Call 2,000"), shown under its seat.
  const [lastActions, setLastActions]         = useState({});
  const [resultBoardStreet, setResultBoardStreet] = useState('river');

  const [heroFolding, setHeroFolding]     = useState(false); // triggers card fold-away animation
  // After the player folds with two or more bots still in, the hand plays out
  // (faster) so the player sees the rest of the board and who wins.
  const [watching, setWatching]           = useState(false);
  // Set from the moment a hand is decided until the next deal: the result and
  // pot animations are still to come, and the action buttons must stay off
  // (they came back on for a moment before the pot moved).
  const [handEnding, setHandEnding]       = useState(false);
  const heroFoldedRef = useRef(false);
  // Bumped on every deal and on leaving the table; play-out timers check it.
  const handGenRef    = useRef(0);

  // A hand is "live" from the deal until the player has folded or it ends.
  // Leaving then folds it, so Stand Up (and a tab switch, via App) ask first.
  const [confirmLeave, setConfirmLeave] = useState(false);
  // This sitting's running totals, shown as a summary after Stand Up.
  const sessionRef = useRef(null);
  const [lastSession, setLastSession] = useState(null);
  const handLive = ['preflop', 'flop', 'turn', 'river'].includes(phase) && !heroFolding;
  useEffect(() => { onHandActiveChange?.(handLive); }, [handLive]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => onHandActiveChange?.(false), []); // eslint-disable-line react-hooks/exhaustive-deps
  const [playerBetAnim, setPlayerBetAnim] = useState(null);
  const [botBetAnim, setBotBetAnim]       = useState(null);
  const [potWinAnim, setPotWinAnim]       = useState(null);
  // Snapshot of bet stacks being collected into the pot — rendered as ghost elements
  // with CSS collect animations so the actual stacks visually slide toward center.
  const [outgoingBets, setOutgoingBets]   = useState(null);

  const handStartChipsRef    = useRef(STARTING_CHIPS);
  // Seat-ordered betting state for the current street: which seats still owe an
  // action (0 = player, s = bots[s-1]) and how many bets/raises have been made.
  const roundRef             = useRef({ pending: new Set(), raiseCount: 0 });
  const currentDealerIdxRef  = useRef(0);     // dealer seat index for the current hand
  const playerPositionRef    = useRef(null);  // player's position name for the current hand
  const reserveChipsRef    = useRef(0); // chips left in bank (not at table)
  const dealerIdxRef       = useRef(0); // rotates each hand: seat 0=player, 1..N=bots
  const handNumRef         = useRef(0);  // monotonic hand counter (1-based)
  const handRecordRef      = useRef(null); // in-flight hand history record; null between hands
  const readsRef           = useRef(createReads()); // what the bots have seen of everyone this session
  const playerBetRef       = useRef(0);
  const [buyIn, setBuyIn]  = useState(() => defaultBuyIn(loadBotChips().player));
  const [buyInText, setBuyInText] = useState(() => defaultBuyIn(loadBotChips().player).toLocaleString());

  const triggerPlayerBet = (amount) => {
    setPlayerBetAnim({ id: Date.now(), amount });
    // Clear just after the 340ms chip-arc-player animation ends so the chip
    // doesn't linger frozen on the table when the next street starts.
    setTimeout(() => setPlayerBetAnim(null), 380);
  };
  // amount is the bot's full new streetBet total (not the delta) so the ghost's own
  // number matches exactly what the static pile shows once it takes over — no amount
  // jump at the handoff. style targets the bot's actual seat (chipStyleFrom) so
  // multi-bot games don't always land dead-center regardless of which bot is betting.
  const triggerBotBet = (amount, botId, currentBots) => {
    if ((testOverrides().botActionDelay ?? BOT_ACTION_DELAY) < 100) return;
    const id = Date.now() + 1;
    const botIndex = currentBots.findIndex(b => b.id === botId);
    setBotBetAnim({ id, botId, amount, style: chipStyleFrom(seatLayoutRef.current, botIndex), from: `[data-testid="bot-seat-${botId}"]` });
    setTimeout(() => setBotBetAnim(cur => (cur?.id === id ? null : cur)), 820);
  };

  // Snapshot the current bet stacks before clearing state so they can animate toward pot.
  // currentPlayerBet must be the just-computed value, not the playerStreetBet closure —
  // callers routinely invoke this in the same synchronous handler that decided the new
  // bet amount, before the corresponding setPlayerStreetBet takes effect, so the closure
  // would read the pre-action (often 0) value and silently drop the player's own ghost.
  //
  // Also cancel any in-flight bet-fly animation for the same reason setBotBetAnim(null)
  // already does for bots: when a call/raise both forms a bet AND immediately ends the
  // betting round (captureOutgoingBets fires in the same synchronous handler that called
  // triggerPlayerBet/triggerBotBet moments earlier), the bet-fly and the collect ghost
  // would otherwise render as two separate, overlapping chip elements at the same spot.
  // When the latest collect started, so the winnings can wait for one already in
  // flight when the hand ends (the river's bets can be swept just before doEndHand).
  const lastCollectAtRef = useRef(-Infinity);
  // The pot amount on the table right now. A collect keeps showing it until the
  // piles land, so the pot grows when the chips reach it, not as they set off.
  const shownPotRef = useRef(0);
  const captureOutgoingBets = (currentBots, currentPlayerBet) => {
    setBotBetAnim(null);
    setPlayerBetAnim(null);

    const botBets = [];
    currentBots.forEach((bot, i) => {
      if (bot.streetBet > 0)
        botBets.push({
          id: bot.id, style: chipStyleFrom(seatLayoutRef.current, i), amount: bot.streetBet,
          // Measured from the pile on screen; from the seat layout when a bet-fly hides it.
          toPot: offsetToPot('bots', `bet-chip-${bot.id}`) ?? layoutOffsetToPot(seatLayoutRef.current, i),
        });
    });

    const playerBet = currentPlayerBet;
    if (playerBet <= 0 && botBets.length === 0) return false;
    const id = Date.now();
    const playerToPot = offsetToPot('bots', 'bet-chip-player') ?? offsetToPotFromEdge('bots', 'bottom', 14);
    setOutgoingBets(cur => ({ id, playerBet, playerToPot, botBets, potBefore: cur?.potBefore ?? shownPotRef.current }));
    lastCollectAtRef.current = performance.now();
    // Clear only this collect: an older timer must not cut a newer one short.
    setTimeout(() => setOutgoingBets(cur => (cur?.id === id ? null : cur)), COLLECT_CLEAR_MS);
    return true; // a collect is under way (its piles land on the pot in ~480ms)
  };

  const visibleBoard = phase !== 'setup' && phase !== 'gameover'
    ? getBoardAtStreet(fullBoard, phase === 'result' ? resultBoardStreet : phase)
    : [];
  const toCall = Math.max(0, tableBet - playerStreetBet);
  const activeBots    = bots.filter(b => !b.folded);
  const allBotsAllIn  = activeBots.length > 0 && activeBots.every(b => b.chips <= 0);
  // Only auto-run when all bots are at 0 chips AND the betting round is settled
  // AND the player has already taken their action (prevents skipping player turn on incomplete blind).
  const allInRunout   = allBotsAllIn && toCall === 0 && playerActedThisStreet;
  // Raise is locked when there's an incomplete blind OR the per-street raise cap is hit.
  const isRaiseLocked = raiseLocked || streetRaiseCount >= STREET_RAISE_CAP;

  useEffect(() => {
    if (!botRevealStep) return;
    const { steps, idx, initBots, onDone } = botRevealStep;
    const timer = setTimeout(() => {
      const prevBots = idx === 0 ? initBots : steps[idx - 1];
      const curBots  = steps[idx];
      let betDelta = 0;
      let bettingBotId = null;
      for (let i = 0; i < curBots.length; i++) {
        const delta = curBots[i].streetBet - prevBots[i].streetBet;
        if (delta > 0) { betDelta += delta; if (bettingBotId == null) bettingBotId = curBots[i].id; }
      }
      if (betDelta > 0) {
        const bettingBot = curBots.find(b => b.id === bettingBotId);
        triggerBotBet(bettingBot.streetBet, bettingBotId, curBots);
      }
      setBots(curBots);
      const lbl = botRevealStep.labels?.[idx];
      if (lbl) setLastActions(prev => ({ ...prev, [lbl.botId]: lbl.text }));
      // Keep tableBet current during animation so the pre-action overlay shows the right call amount.
      const runningMax = curBots.reduce((m, b) => b.folded ? m : Math.max(m, b.streetBet), 0);
      if (runningMax > 0) setTableBet(runningMax);
      if (idx + 1 >= steps.length) {
        setBotActing(false);
        setBotRevealStep(null);
        onDone();
      } else {
        setBotRevealStep(s => ({ ...s, idx: s.idx + 1 }));
      }
    }, (() => {
      const live = testOverrides().botActionDelay ?? BOT_ACTION_DELAY;
      // The play-out after a fold is never slower than its own pace.
      return heroFoldedRef.current ? Math.min(live, WATCH_ACTION_DELAY) : live;
    })());
    return () => clearTimeout(timer);
  }, [botRevealStep]); // eslint-disable-line react-hooks/exhaustive-deps

  // Keep the saved bank (reserve + table stack) current during play, so the
  // header balance follows the table and a reload mid-hand counts as a fold
  // rather than undoing the hand.
  useEffect(() => {
    if (phase === 'setup') return;
    saveBotChips(reserveChipsRef.current + playerChips, 'table');
  }, [playerChips, phase]); // eslint-disable-line react-hooks/exhaustive-deps

  // When the header's + Chips (or a reset) changes the bank: at the setup screen
  // it's the new pool to buy in from; at the table it goes to the reserve, never
  // into the stack mid-hand (that used to replace the stack with the whole bank,
  // reserve included, and the reserve was then counted twice).
  const phaseRef = useRef(phase);
  phaseRef.current = phase;
  const playerChipsRef = useRef(playerChips);
  playerChipsRef.current = playerChips;
  playerBetRef.current = playerStreetBet;
  useEffect(() => {
    const handler = (e) => {
      if (e.detail?.source === 'table') return;
      const newTotal = e.detail?.player ?? 1_000_000;
      if (phaseRef.current === 'setup') {
        setPlayerChips(newTotal);
        setBuyIn(defaultBuyIn(newTotal));
        setBuyInText(defaultBuyIn(newTotal).toLocaleString());
        return;
      }
      reserveChipsRef.current = Math.max(0, newTotal - playerChipsRef.current);
    };
    window.addEventListener('poker-chips-changed', handler);
    return () => window.removeEventListener('poker-chips-changed', handler);
  }, []);


  // After a hand the result shows for RESULT_HOLD_MS, then the next hand deals by
  // itself (no Next hand tap). A showdown win has already had its moment before the
  // result appears (ui/winMoment.js). Automated test browsers (navigator.webdriver)
  // keep the old short pauses unless a test sets nextHandDelay, so suite timings
  // don't change. The next hand also waits while the Bots tab is hidden, so you
  // come back to the table you left.
  const goNextHand = () => {
    if (phaseRef.current !== 'result') return;
    const alive = bots.filter(b => b.chips > 0);
    if (playerChips <= 0 || alive.length === 0) setPhase('gameover');
    else dealHand(alive, playerChips);
  };
  const humanViewer = !isAutomatedBrowser();
  useEffect(() => {
    if (phase !== 'result' || !active) return;
    const legacy = heroFoldedRef.current ? 1600 : 600;
    const delay = testOverrides().nextHandDelay ?? (humanViewer ? RESULT_HOLD_MS : legacy);
    const t = setTimeout(goNextHand, delay);
    return () => clearTimeout(t);
  }, [phase, active]); // eslint-disable-line react-hooks/exhaustive-deps

  // Count each finished hand into the sitting's summary.
  useEffect(() => {
    if (phase !== 'result' || !sessionRef.current) return;
    const won = playerChips - (handStartChipsRef.current ?? playerChips);
    sessionRef.current.hands += 1;
    if (won > sessionRef.current.biggestWin) sessionRef.current.biggestWin = won;
  }, [phase]); // eslint-disable-line react-hooks/exhaustive-deps

  // Auto-advance when player is all-in OR all active bots are at 0 chips and betting is settled.
  useEffect(() => {
    if (heroFoldedRef.current) return; // the fold play-out advances on its own
    if (playerChips > 0 && !allInRunout) return;
    if (!STREETS.includes(phase)) return;
    if (botActing || potWinAnim?.length) return;
    if (activeBots.length === 0) return;
    const streetIdx = STREETS.indexOf(phase);
    const isLast    = streetIdx === STREETS.length - 1;
    const t = setTimeout(() => {
      if (isLast) doEndHand(false, pot, playerChips, bots, fullBoard, playerHoleCards, playerStreetBet);
      else advanceToStreet(streetIdx + 1, pot, playerChips, bots, fullBoard, playerStreetBet);
    }, 700);
    return () => clearTimeout(t);
  }, [phase, playerChips, botActing, potWinAnim]); // eslint-disable-line react-hooks/exhaustive-deps

  // Execute queued pre-action the moment bots finish acting.
  useEffect(() => {
    if (botActing || !preAction || !STREETS.includes(phase)) return;

    const newToCall       = Math.max(0, tableBet - playerStreetBet);
    const pendingAction   = preAction;
    const storedCallCost  = preActionCallCost;
    const storedTableBet  = preActionTableBet;

    setPreAction(null);
    setPreActionCallCost(0);
    setPreActionTableBet(0);

    if (pendingAction === 'fold') {
      handleAction('fold');
    } else if (pendingAction === 'checkCall') {
      // Cancel if: was check but someone bet, or was call but amount increased.
      const valid = storedCallCost === 0 ? newToCall === 0 : newToCall <= storedCallCost;
      if (valid) handleAction('call');
    } else if (pendingAction === 'raise') {
      // Always open raise menu — shows current state so player can confirm or adjust.
      setShowRaiseMenu(true);
    }
  }, [botActing, preAction]); // eslint-disable-line react-hooks/exhaustive-deps

  // Let the bots act in seat order from startSeat until the action reaches the
  // player or the round closes (src/engine/bettingRound.js). Records each bot action
  // in the hand history in the order it happened.
  const walkBots = ({ street, board, bots: walkFrom, startSeat, pending, tableBet: tb, raiseCount, pot: potNow, heroCanAct, respondingToPlayerRaise = false }) => {
    const brainTable = {
      bots: walkFrom,
      player: {
        chips: playerChipsRef.current, streetBet: playerBetRef.current, folded: heroFoldedRef.current,
        inHand: (playerHoleCardsRef.current || []).length === 2, position: playerPositionRef.current,
      },
      recordActions: handRecordRef.current?.actions || [], reads: readsRef.current,
    };
    const r = runBotTurns({
      bots: walkFrom, startSeat, pending, tableBet: tb, raiseCount, raiseCap: STREET_RAISE_CAP,
      heroCanAct, pot: potNow, decide: makeBotDecider(street, board, { respondingToPlayerRaise, brainTable }),
    });
    roundRef.current = { pending: r.pending, raiseCount: r.raiseCount };
    try {
      r.events.forEach(e => recordAction(handRecordRef.current, { actor: String(r.bots[e.botIdx].id), action: e.action, amount: e.amount, street }));
    } catch {}
    return r;
  };

  // After a hand: update each bot's mood and the table's reads. shown = hands
  // turned face up ({ botId | 'player': cards }).
  const settleBrains = (finishedBots, shown, board = []) => {
    try {
      return finishHandForBrains({ bots: finishedBots, record: handRecordRef.current, reads: readsRef.current, bigBlind: BIG_BLIND, shown, board });
    } catch { return finishedBots; }
  };

  // Reveal bot actions one at a time, in the order they happened. Checks change
  // nothing on the table, so they don't get an animation step.
  const animateEvents = (startBots, events, onDone) => {
    // Checks only happen before anyone bets on a street, so they can show at once.
    const checks = events.filter(e => e.action === 'check');
    if (checks.length) {
      setLastActions(prev => {
        const next = { ...prev };
        checks.forEach(e => { next[e.snapshot[e.botIdx].id] = 'Check'; });
        return next;
      });
    }
    const shown = events.filter(e => e.action !== 'check');
    const steps = shown.map(e => e.snapshot);
    if (steps.length === 0) { onDone(); return; }
    setBotActing(true);
    setBotRevealStep({ steps, labels: shown.map(e => ({ botId: e.snapshot[e.botIdx].id, text: actionText(e) })), idx: 0, initBots: startBots, onDone });
  };

  // ── beginStreet ───────────────────────────────────────────────────────────────
  // Sets up a street: resets bets, then lets the bots seated before the player act
  // (seat order from firstToActSeat). The bots after the player act once the
  // player has acted (handleAction / handleRaise continue the same walk).

  const beginStreet = (streetIdx, newPot, newPlayerChips, currentBots, currentFullBoard) => {
    const nextStreet = STREETS[streetIdx];
    const board      = getBoardAtStreet(currentFullBoard, nextStreet);
    const resetBots  = currentBots.map(b => ({ ...b, streetBet: 0 }));
    const numSeats   = resetBots.length + 1;

    setBots(resetBots);
    setLastActions({});
    setPot(newPot);
    setStreetPot(newPot);
    setTableBet(0);
    setPlayerStreetBet(0);
    setPlayerChips(newPlayerChips);
    setPhase(nextStreet);

    // Postflop the first live seat left of the button opens (BB heads-up). Bots
    // before the player act now; the rest act after the player.
    const r = walkBots({
      street: nextStreet, board, bots: resetBots,
      startSeat: firstToActSeat(nextStreet, currentDealerIdxRef.current, numSeats),
      pending: openingPending(newPlayerChips, heroFoldedRef.current, resetBots),
      tableBet: 0, raiseCount: 0, pot: newPot, heroCanAct: newPlayerChips > 0 && !heroFoldedRef.current,
    });
    setStreetRaiseCount(r.raiseCount);
    const active = r.bots.filter(b => !b.folded);

    if (active.length === 0) {
      animateEvents(resetBots, r.events, () => {
        doEndHand(false, newPot + r.potAdded, newPlayerChips, r.bots, currentFullBoard, playerHoleCards, 0);
      });
      return;
    }

    // Either the player is up, or the player is all-in and the run-out effect
    // advances, or the player folded and the play-out carries on.
    animateEvents(resetBots, r.events, () => {
      setPot(newPot + r.potAdded);
      setTableBet(r.tableBet);
      if (heroFoldedRef.current) continueWatching(streetIdx, newPot + r.potAdded, r.bots, 0, newPlayerChips, currentFullBoard);
    });
  };

  // ── Fold play-out ─────────────────────────────────────────────────────────────
  // The street's betting among the bots is done: end the hand (one bot left, or
  // the river is done), or deal the next street after a short pause.

  const continueWatching = (streetIdx, potNow, curBots, playerBetNow, chipsNow, currentFullBoard) => {
    const gen    = handGenRef.current;
    const active = curBots.filter(b => !b.folded);
    if (active.length <= 1 || streetIdx === STREETS.length - 1) {
      doEndHand(true, potNow, chipsNow, curBots, currentFullBoard, playerHoleCardsRef.current, playerBetNow, STREETS[streetIdx]);
      return;
    }
    const pause = testOverrides().watchStreetDelay ?? WATCH_STREET_DELAY;
    setTimeout(() => {
      if (gen !== handGenRef.current) return;
      advanceToStreet(streetIdx + 1, potNow, chipsNow, curBots, currentFullBoard, playerBetNow);
    }, pause);
  };

  // ── dealHand ──────────────────────────────────────────────────────────────────

  const dealHand = (botsForHand, currentPlayerChips) => {
    const deck = createDeck();
    let idx    = 0;
    const pCards = [deck[idx++], deck[idx++]];
    handGenRef.current += 1;
    heroFoldedRef.current = false;
    setLastActions({});
    setWatching(false);
    setHandEnding(false);

    // Rotate dealer button among [player=0, bot0=1, bot1=2, ...].
    // In HU (2 seats) the dealer is also SB (standard HU rules).
    const numSeats  = botsForHand.length + 1;
    const dealerIdx = dealerIdxRef.current % numSeats;
    dealerIdxRef.current++;

    // SB is left of dealer; in HU dealer IS the SB.
    const sbSeatIdx = numSeats === 2 ? dealerIdx : (dealerIdx + 1) % numSeats;
    const bbSeatIdx = (sbSeatIdx + 1) % numSeats;

    // Store for postflop position computation (Bug C fix).
    currentDealerIdxRef.current = dealerIdx;
    playerPositionRef.current   = seatPosition(0, dealerIdx, numSeats);

    // Seat 0 = player, seats 1..N = bots[i-1].
    // Cap blinds at the actual chip count to handle short-stack all-ins.
    const rawPlayerBlind = sbSeatIdx === 0 ? SMALL_BLIND : bbSeatIdx === 0 ? BIG_BLIND : 0;
    const playerBlind    = Math.min(rawPlayerBlind, currentPlayerChips);

    // Allow tests to override a specific bot's chip count, e.g. { 0: 500 } to short-stack bot 0.
    const _testChips = testOverrides().botChips ?? {};
    const freshBots = botsForHand.map((bot, i) => {
      const seatIdx  = i + 1;
      const chips    = _testChips[i] != null ? _testChips[i] : bot.chips;
      const rawBlind = seatIdx === sbSeatIdx ? SMALL_BLIND : seatIdx === bbSeatIdx ? BIG_BLIND : 0;
      const blind    = Math.min(rawBlind, chips); // cap to actual chips
      return {
        ...bot,
        handStartChips: chips,
        position: seatPosition(seatIdx, dealerIdx, numSeats),
        holeCards: [deck[idx++], deck[idx++]],
        folded: false, streetBet: blind,
        ctx: { didRaisePreflop: false, flopCbetMade: false, turnHadDraw: false },
        chips: chips - blind,
      };
    });
    const community      = [deck[idx++], deck[idx++], deck[idx++], deck[idx++], deck[idx++]];

    // Test hook: override specific hole cards for deterministic E2E payout tests.
    const _to2             = testOverrides();
    const _testPlayerCards = _to2.playerHoleCards ?? null;
    const _testBotCards    = _to2.botHoleCards    ?? null;
    const _testCommunity   = _to2.communityCards  ?? null;
    if (_testPlayerCards) { pCards[0] = _testPlayerCards[0]; pCards[1] = _testPlayerCards[1]; }
    if (_testBotCards) {
      freshBots.forEach((bot, i) => {
        if (_testBotCards[i]) { bot.holeCards[0] = _testBotCards[i][0]; bot.holeCards[1] = _testBotCards[i][1]; }
      });
    }
    if (_testCommunity) {
      for (let ci = 0; ci < 5 && ci < _testCommunity.length; ci++) community[ci] = _testCommunity[ci];
    }

    const newPlayerChips = currentPlayerChips - playerBlind;
    const startPot       = playerBlind + freshBots.reduce((s, b) => s + b.streetBet, 0);

    handStartChipsRef.current = currentPlayerChips;

    // Use the actual maximum blind as the initial table bet (not the declared BIG_BLIND),
    // so short-stack all-in blinds don't inflate the calling price.
    const actualMaxBlind = Math.max(playerBlind, ...freshBots.map(b => b.streetBet), 0);

    // Initialize hand history record for this hand (read-only capture; game always continues).
    try {
      handNumRef.current++;
      handRecordRef.current = initHandRecord({
        handNum:        handNumRef.current,
        timestamp:      Date.now(),
        playerPosition: playerPositionRef.current,
        blinds:         { sb: SMALL_BLIND, bb: BIG_BLIND },
        startingStacks: { player: currentPlayerChips, bots: freshBots.map(b => ({ id: b.id, name: b.name, chips: b.handStartChips, position: b.position })) },
        playerHoleCards: pCards,
      });
      if (playerBlind > 0) recordAction(handRecordRef.current, { actor: 'player', action: 'blind', amount: playerBlind, street: 'preflop' });
      freshBots.forEach(b => {
        if ((b.streetBet || 0) > 0) recordAction(handRecordRef.current, { actor: String(b.id), action: 'blind', amount: b.streetBet, street: 'preflop' });
      });
    } catch {}

    // Preflop the seat left of the big blind opens (the button heads-up). Bots
    // seated before the player act now; the blinds and anyone else after the
    // player act once the player has acted, and the BB keeps its option.
    const preflop = walkBots({
      street: 'preflop', board: [], bots: freshBots,
      startSeat: firstToActSeat('preflop', dealerIdx, numSeats),
      pending: openingPending(newPlayerChips, false, freshBots),
      tableBet: actualMaxBlind, raiseCount: 0, pot: startPot, heroCanAct: newPlayerChips > 0,
    });
    const { bots: finalBots, tableBet: tBet, potAdded } = preflop;
    const activePre = finalBots.filter(b => !b.folded);

    setPlayerChips(newPlayerChips);
    setBots(freshBots);
    setPlayerHoleCards(pCards);
    setFullBoard(community);
    setPot(startPot);
    setStreetPot(0);
    // The blinds are the bet to match while the first bots act, so the queued
    // action reads "Call 1,000" (it read "Check" while tableBet was 0).
    setTableBet(Math.max(playerBlind, ...freshBots.map(b => b.streetBet || 0)));
    setPlayerStreetBet(playerBlind);
    setRevealed(false);
    setResultBoardStreet('river');
    setDealKey(k => k + 1);
    setShowRaiseMenu(false);
    setResult(null);
    setWinBanner(null);
    setChipFlash(null);
    setOutgoingBets(null);
    setBotBetAnim(null);
    setHeroFolding(false);
    setPlayerActedThisStreet(false);
    setRaiseLocked(false);
    setStreetRaiseCount(preflop.raiseCount);
    setPreAction(null);
    setPreActionCallCost(0);
    setPreActionTableBet(0);
    setPhase('preflop');

    animateEvents(freshBots, preflop.events, () => {
      if (activePre.length === 0) {
        const gainedPot = startPot + potAdded;
        saveBotChips(reserveChipsRef.current + newPlayerChips + gainedPot, 'table');
        setPlayerChips(newPlayerChips + gainedPot);
        setBots(settleBrains(finalBots.map(b => ({ ...b, streetBet: 0 })), {}));
        setPot(0); setTableBet(0); setPlayerStreetBet(0);
        setPreAction(null); setPreActionCallCost(0); setPreActionTableBet(0);
        setResultBoardStreet('preflop');
        // No collect ghost or bet-fly may still be crossing the table on the result screen.
        setOutgoingBets(null); setBotBetAnim(null); setPlayerBetAnim(null);
        try {
          const hRec = handRecordRef.current;
          if (hRec) {
            finalizeHandRecord(hRec, { pot: gainedPot, won: true, message: `All folded! +${fmt(gainedPot)}`, playerNet: gainedPot - playerBlind, handName: null, revealedBots: [], board: community,
              endStacks: { player: newPlayerChips + gainedPot, bots: finalBots.map(b => ({ id: b.id, chips: b.chips })) } });
            saveHandToHistory(hRec);
            handRecordRef.current = null;
          }
        } catch {}
        setResult({ message: `All folded! +${fmt(gainedPot)}`, sub: '', won: true });
        setChipFlash('win');
        setPhase('result');
      } else {
        setPot(startPot + potAdded);
        setTableBet(tBet);
        // An incomplete all-in blind (< BIG_BLIND) does not reopen betting.
        const isIncompleteBlind = tBet > 0 && tBet < BIG_BLIND;
        setRaiseLocked(isIncompleteBlind);
      }
    });
  };

  // ── advanceToStreet ───────────────────────────────────────────────────────────

  const advanceToStreet = (streetIdx, newPot, newPlayerChips, currentBots, currentFullBoard, currentPlayerBet) => {
    captureOutgoingBets(currentBots, currentPlayerBet);
    beginStreet(streetIdx, newPot, newPlayerChips, currentBots, currentFullBoard);
  };

  // ── doEndHand ─────────────────────────────────────────────────────────────────

  const doEndHand = (playerFolded, finalPot, finalPlayerChips, finalBots, currentFullBoard, currentPlayerHoleCards, currentPlayerBet, endStreet = phase) => {
    const board      = currentFullBoard;
    const pCards     = currentPlayerHoleCards;
    const activeBots = finalBots.filter(b => !b.folded);
    let newPlayerChips = finalPlayerChips;
    let updatedBots    = finalBots.map(b => ({ ...b, streetBet: 0 }));
    let message, sub, won;
    let heroWinHand = null; // set when the player wins the pot at showdown
    const startChips = handStartChipsRef.current;
    setHandEnding(true);
    // Cancel any in-flight bet animations when the hand ends.
    if (playerFolded) setPlayerBetAnim(null);
    setBotBetAnim(null);

    // Build side pots from each participant's total investment for this hand.
    const playerInv  = startChips - finalPlayerChips;
    const participants = [
      { id: 'player', investment: playerInv, folded: playerFolded, holeCards: pCards },
      ...finalBots.map(b => ({
        id: b.id, name: b.name,
        investment: b.handStartChips != null ? b.handStartChips - b.chips : 0,
        folded: b.folded, holeCards: b.holeCards,
      })),
    ];
    const sidePots = buildSidePots(participants);
    const winnings  = Object.fromEntries(participants.map(p => [p.id, 0]));
    for (const sp of sidePots) {
      const winners = findPotWinners(sp.eligible, board);
      if (winners.length === 0) continue;
      const share     = Math.floor(sp.amount / winners.length);
      const remainder = sp.amount - share * winners.length;
      winners.forEach((w, i) => { winnings[w.id] += share + (i === 0 ? remainder : 0); });
    }
    newPlayerChips += winnings['player'];
    updatedBots = updatedBots.map(b => ({ ...b, chips: b.chips + (winnings[b.id] ?? 0) }));

    // The player folded and the bots played the hand out.
    const playedOut = playerFolded && heroFoldedRef.current;
    const botShowdown = playedOut && activeBots.length >= 2;
    {
      // Bots learn from what was shown and update their mood.
      const shown = {};
      if ((!playerFolded && activeBots.length > 0) || botShowdown) activeBots.forEach(b => { shown[String(b.id)] = b.holeCards; });
      if (!playerFolded && activeBots.length > 0) shown.player = currentPlayerHoleCards;
      updatedBots = settleBrains(updatedBots, shown, board);
    }
    if (playedOut) {
      const lost = startChips - newPlayerChips;
      const topId = Object.entries(winnings).filter(([id]) => id !== 'player')
        .sort((a, b) => b[1] - a[1])[0]?.[0];
      const top = finalBots.find(b => String(b.id) === String(topId)) ?? activeBots[0];
      const handName = botShowdown ? (evaluateBestHand([...top.holeCards, ...board])?.name || '') : '';
      message = handName ? `${top.name} wins with ${handName}` : `${top.name} wins the pot`;
      sub = `You folded. −${fmt(lost)}`; won = false;
    } else if (playerFolded) {
      const lost = startChips - newPlayerChips;
      message = `You folded. −${fmt(lost)}`; sub = ''; won = false;
    } else if (activeBots.length === 0) {
      const gain = newPlayerChips - startChips;
      message = `All folded! +${fmt(gain)}`; sub = ''; won = true;
    } else {
      // Hand comparison for display message only — chip distribution already done via side pots.
      let playerResult = 'win';
      for (const bot of activeBots) {
        const cmp = compareHands([...pCards, ...board], [...bot.holeCards, ...board]);
        if (cmp === 'lose') { playerResult = 'lose'; break; }
        if (cmp === 'split') playerResult = 'split';
      }
      const playerNet = newPlayerChips - startChips;
      won = playerNet > 0 ? true : playerNet < 0 ? false : null;

      if (playerResult === 'win') {
        const handName = evaluateBestHand([...pCards, ...board])?.name || '';
        message = `You win! +${fmt(playerNet)}`; sub = handName;
        heroWinHand = handName;
      } else if (playerResult === 'split') {
        message = playerNet >= 0 ? `Split pot. +${fmt(playerNet)}` : `Split. −${fmt(Math.abs(playerNet))}`;
        sub = '';
      } else {
        let bestBot = activeBots[0];
        for (const bot of activeBots.slice(1)) {
          if (compareHands([...bot.holeCards, ...board], [...bestBot.holeCards, ...board]) === 'win') bestBot = bot;
        }
        const lost     = startChips - newPlayerChips;
        const handName = evaluateBestHand([...bestBot.holeCards, ...board])?.name || '';
        message = `${bestBot.name} wins! −${fmt(lost)}`;
        sub = handName ? `${bestBot.name} had ${handName}` : '';
      }
    }

    setRevealed((!playerFolded && activeBots.length > 0) || botShowdown);
    // On a fold, only show community cards that were actually dealt; on showdown always show the river.
    setResultBoardStreet(((playerFolded && !botShowdown) || activeBots.length === 0) ? endStreet : 'river');
    setShowRaiseMenu(false);

    // Skip the collect animation when the player folds — chips don't need to
    // visibly gather into the pot since there's no showdown.
    const collecting = (!playerFolded || playedOut)
      ? captureOutgoingBets(finalBots, playedOut ? 0 : currentPlayerBet)
      : false;
    // A collect may already be in flight from the street that just closed: the
    // winnings wait for it too, or clearing the ghosts below would cut it short.
    const collectLeftMs = Math.max(0, lastCollectAtRef.current + COLLECT_LANDED_MS - performance.now());

    const showWinAnim   = finalPot > 0;
    const winningBotIds = finalBots.filter(b => !b.folded && (winnings[b.id] ?? 0) > 0).map(b => b.id);

    const commitResult = () => {
      saveBotChips(reserveChipsRef.current + newPlayerChips, 'table');
      setPlayerChips(newPlayerChips);
      setBots(updatedBots);
      setPot(0); setStreetPot(0); setTableBet(0); setPlayerStreetBet(0);
      setPotWinAnim(null);
      setWinBanner(null);
      // The hand is over: no bet-fly or collect ghost may still be crossing the table
      // (they used to finish their flight over it, as chips tied to no bet).
      setOutgoingBets(null); setBotBetAnim(null); setPlayerBetAnim(null);
      setPreAction(null); setPreActionCallCost(0); setPreActionTableBet(0);
      setResult({ message, sub, won });
      setChipFlash(won === true ? 'win' : won === false ? 'lose' : null);
      setPhase('result');
      try {
        const hRec = handRecordRef.current;
        if (hRec) {
          const hn = (won === true && !playerFolded && activeBots.length > 0)
            ? (evaluateBestHand([...pCards, ...board])?.name || null)
            : null;
          finalizeHandRecord(hRec, {
            pot:          finalPot,
            won,
            message,
            playerNet:    newPlayerChips - startChips,
            handName:     hn,
            revealedBots: ((!playerFolded && activeBots.length > 0) || botShowdown) ? activeBots : [],
            board,
            endStacks:    { player: newPlayerChips, bots: updatedBots.map(b => ({ id: b.id, chips: b.chips })) },
          });
          saveHandToHistory(hRec);
          handRecordRef.current = null;
        }
      } catch {}
    };

    const _commitMs = testOverrides().commitResultDelay;
    if (_commitMs != null) {
      // Fast path: skip all hand-end animations, commit immediately (E2E speed mode).
      setTimeout(commitResult, _commitMs);
    } else if (playerFolded && !playedOut) {
      // Cards thrown to center; no pot-win chip arc needed.
      setHeroFolding(true);
      setTimeout(commitResult, Math.max(370, collectLeftMs)); // let a collect in flight land first
    } else if (showWinAnim) {
      // When the player wins at showdown, give it a moment: the cards stay up with the
      // pot in the middle, a banner names the hand, and the pot travels more slowly.
      const bigWin = heroWinHand != null && (winnings['player'] ?? 0) > 0 && slowWinMoment();
      if (bigWin) setWinBanner({ handName: heroWinHand, amount: newPlayerChips - startChips });
      setTimeout(() => {
        let chipId = Date.now() * 10;
        const anims = [];
        if ((winnings['player'] ?? 0) > 0)
          anims.push({ id: chipId++, animClass: bigWin ? 'chip-fly-pot-player chip-fly-slow' : 'chip-fly-pot-player', seatId: 'player', amount: winnings['player'], to: '[data-testid="chip-player"]' });
        for (const botId of winningBotIds) {
          const { dx, dy } = getBotSeatOffset(botId);
          anims.push({ id: chipId++, animClass: 'chip-fly-pot-target', seatId: botId, dx, dy, amount: winnings[botId], to: `[data-testid="bot-seat-${botId}"]` });
        }
        // The collect has landed by now (0.48s): drop its ghosts as the winnings leave.
        setOutgoingBets(null);
        if (anims.length) setPotWinAnim(anims);
        // Throw the cards in with the chip arc; on a showdown win keep the winning
        // cards up until the pot has reached the player.
        if (!bigWin) setHeroFolding(true);
        setTimeout(() => { if (bigWin) setHeroFolding(true); commitResult(); }, bigWin ? WIN_FLIGHT_MS : 800);
      // Wait for the last bets to land in the pot first: the winnings used to leave
      // while those bets were still flying in, so chips crossed in the middle. 600ms,
      // not 500: the collect runs 0.48s from its first paint, which can come a few
      // frames after this timer starts, and cut at 500ms the bets stopped ~45px
      // short of the pot. By 600ms they have landed and their own 550ms timer has
      // cleared them.
      }, (collecting ? COLLECT_LANDED_MS : Math.max(100, collectLeftMs)) + (bigWin ? SHOWDOWN_HOLD_MS : 0));
    } else {
      setHeroFolding(true);
      setTimeout(commitResult, Math.max(370, collectLeftMs)); // let a collect in flight land first
    }
  };

  // ── Navigation helpers ────────────────────────────────────────────────────────

  const returnToSetup = () => {
    const total = loadBotChips().player;
    const startBuyIn = defaultBuyIn(total);
    setPlayerChips(total);
    setBuyIn(startBuyIn);
    setBuyInText(startBuyIn.toLocaleString());
    setBots([]);
    setPlayerHoleCards([]);
    setFullBoard([]);
    setPot(0);
    setTableBet(0);
    setPlayerStreetBet(0);
    setShowRaiseMenu(false);
    setResult(null);
    setWinBanner(null);
    setChipFlash(null);
    setOutgoingBets(null);
    setRevealed(false);
    setStreetPot(0);
    setBotActing(false);
    setBotRevealStep(null);
    setPreAction(null);
    setPreActionCallCost(0);
    setPreActionTableBet(0);
    reserveChipsRef.current = 0;
    dealerIdxRef.current    = 0;
    handGenRef.current += 1;
    heroFoldedRef.current = false;
    setWatching(false);
    setHeroFolding(false);
    setHandEnding(false);
    setPhase('setup');
  };

  const handleLeave = () => {
    saveBotChips(reserveChipsRef.current + playerChips, 'table');
    const sess = sessionRef.current;
    if (sess && sess.hands > 0) {
      setLastSession({ ...sess, net: playerChips - sess.startStack, bots: bots.length });
    }
    sessionRef.current = null;
    returnToSetup();
  };

  // ── Action handlers ───────────────────────────────────────────────────────────

  const handleAction = (action) => {
    // BUG E FIX: heroFolding=true means the fold animation is in flight; ignore extra clicks.
    if (phase === 'result' || botActing || !!potWinAnim?.length || heroFolding || handEnding) return;
    const streetIdx = STREETS.indexOf(phase);
    let newPlayerChips = playerChips;
    let newPot         = pot;
    let currentBots    = bots;
    let newPlayerStreetBet = playerStreetBet; // bumped below for 'call'; unchanged for 'check'/'fold'

    const _actionBoard = getBoardAtStreet(fullBoard, phase);
    const _gradeCtx    = { pot, toCall, tableBet, stack: playerChips + playerStreetBet };
    const _facing      = toCall > 0;

    if (action === 'fold') {
      try {
        let _grade = null;
        try {
          const _r = evaluateDecision(phase, 'fold', playerHoleCards, _actionBoard, playerPositionRef.current, _gradeCtx);
          _grade = { verdict: _r.rating.tier, evDelta: _r.evDelta, correctActions: _r.correctActions, isCorrect: _r.isCorrect, why: _r.shortFeedback ?? null, sizing: _r.sizing ?? null, facingBet: _facing };
          if (_grade.verdict === 'mistake' && sessionRef.current) sessionRef.current.mistakes += 1;
        } catch {}
        recordAction(handRecordRef.current, { actor: 'player', action: 'fold', amount: 0, street: phase, grade: _grade });
      } catch {}
      const stillIn = currentBots.filter(b => !b.folded);
      if (stillIn.length >= 2 && testOverrides().foldPlayOut !== false) {
        // Two or more bots are still in: let them finish the hand, so the player
        // sees the rest of the board and who wins.
        heroFoldedRef.current = true;
        setWatching(true);
        setHeroFolding(true);
        setShowRaiseMenu(false);
        setPreAction(null); setPreActionCallCost(0); setPreActionTableBet(0);
        setPlayerActedThisStreet(true);
        const pending = new Set(roundRef.current.pending);
        pending.delete(0);
        const curTable = Math.max(playerStreetBet, ...stillIn.map(b => b.streetBet || 0), 0);
        const r = walkBots({
          street: phase, board: _actionBoard, bots: currentBots, startSeat: 1, pending,
          tableBet: curTable, raiseCount: roundRef.current.raiseCount, pot: newPot, heroCanAct: false,
        });
        setStreetRaiseCount(r.raiseCount);
        animateEvents(currentBots, r.events, () => {
          setPot(newPot + r.potAdded);
          continueWatching(streetIdx, newPot + r.potAdded, r.bots, playerStreetBet, newPlayerChips, fullBoard);
        });
        return;
      }
      doEndHand(true, newPot, newPlayerChips, currentBots, fullBoard, playerHoleCards, playerStreetBet);
      return;
    }
    if (action === 'call' && toCall > 0) {
      const actual = Math.min(toCall, playerChips);
      newPlayerStreetBet += actual;
      triggerPlayerBet(newPlayerStreetBet); // full new total, not the delta — matches what the static pile shows
      newPlayerChips -= actual;
      newPot         += actual;
      try {
        let _grade = null;
        try {
          const _r = evaluateDecision(phase, 'call', playerHoleCards, _actionBoard, playerPositionRef.current, _gradeCtx);
          _grade = { verdict: _r.rating.tier, evDelta: _r.evDelta, correctActions: _r.correctActions, isCorrect: _r.isCorrect, why: _r.shortFeedback ?? null, sizing: _r.sizing ?? null, facingBet: _facing };
          if (_grade.verdict === 'mistake' && sessionRef.current) sessionRef.current.mistakes += 1;
        } catch {}
        recordAction(handRecordRef.current, { actor: 'player', action: 'call', amount: actual, street: phase, grade: _grade });
      } catch {}

      // BUG B FIX: when player calls all-in for less than the current bet, only refund
      // the uncontested excess — the portion above the second-highest participant's
      // investment that no other active player can match. Bots in valid side pots
      // against each other must NOT be collapsed to the player's level.
      if (actual < toCall) {
        const effectiveBet = playerStreetBet + actual;
        // contestCeiling = the second-highest bet this street, folded bots included
        // (their chips stay in the pot, so a live bot's bet up to that level is matched).
        // Anything above this ceiling has no counterpart and is uncontested.
        const allBets = [effectiveBet, ...bots.map(b => b.streetBet || 0)].sort((a, b) => b - a);
        const contestCeiling = allBets.length >= 2 ? allBets[1] : allBets[0];
        currentBots = bots.map(bot => {
          if (bot.folded) return bot;
          const refund = Math.max(0, bot.streetBet - contestCeiling);
          if (refund > 0) {
            newPot -= refund;
            return { ...bot, chips: bot.chips + refund, streetBet: bot.streetBet - refund };
          }
          return bot;
        });
      }
    }

    if (action === 'check') {
      try {
        let _grade = null;
        try {
          const _r = evaluateDecision(phase, 'check', playerHoleCards, _actionBoard, playerPositionRef.current, _gradeCtx);
          _grade = { verdict: _r.rating.tier, evDelta: _r.evDelta, correctActions: _r.correctActions, isCorrect: _r.isCorrect, why: _r.shortFeedback ?? null, sizing: _r.sizing ?? null, facingBet: _facing };
          if (_grade.verdict === 'mistake' && sessionRef.current) sessionRef.current.mistakes += 1;
        } catch {}
        recordAction(handRecordRef.current, { actor: 'player', action: 'check', amount: 0, street: phase, grade: _grade });
      } catch {}
    }

    setPlayerActedThisStreet(true);

    // Continue the seat-ordered walk from the seat after the player. Bots after
    // the player act now; if one bets or raises, the player is back in pending
    // and gets another action (walk stops at seat 0).
    const pending = new Set(roundRef.current.pending);
    pending.delete(0);
    const liveBets  = currentBots.filter(b => !b.folded).map(b => b.streetBet || 0);
    const curTable  = Math.max(newPlayerStreetBet, ...liveBets, 0);
    const r = walkBots({
      street: phase, board: _actionBoard, bots: currentBots, startSeat: 1, pending,
      tableBet: curTable, raiseCount: roundRef.current.raiseCount, pot: newPot,
      heroCanAct: newPlayerChips > 0,
    });
    setPlayerChips(newPlayerChips);
    setPlayerStreetBet(newPlayerStreetBet);
    setStreetRaiseCount(r.raiseCount);

    if (r.heroToAct) {
      animateEvents(currentBots, r.events, () => {
        setPot(newPot + r.potAdded);
        setTableBet(r.tableBet);
      });
      return;
    }

    const isLast      = streetIdx === STREETS.length - 1;
    const activeAfter = r.bots.filter(b => !b.folded);
    animateEvents(currentBots, r.events, () => {
      const potNow = newPot + r.potAdded;
      if (isLast || activeAfter.length === 0) {
        doEndHand(false, potNow, newPlayerChips, r.bots, fullBoard, playerHoleCards, newPlayerStreetBet);
      } else {
        advanceToStreet(streetIdx + 1, potNow, newPlayerChips, r.bots, fullBoard, newPlayerStreetBet);
      }
    });
  };

  const handleRaise = (raiseTotal) => {
    // BUG E FIX: heroFolding guard (consistent with handleAction).
    if (botActing || !!potWinAnim?.length || heroFolding || handEnding) return;
    setPlayerActedThisStreet(true);
    const board = getBoardAtStreet(fullBoard, phase);
    const extra = raiseTotal - playerStreetBet;
    triggerPlayerBet(raiseTotal); // full new total, not the delta — matches what the static pile shows
    let finalPlayerChips  = playerChips - extra;
    let runningPot        = pot + extra;
    try {
      const currentToCall = Math.max(0, tableBet - playerStreetBet);
      const _facing = currentToCall > 0;
      const playerRaiseAction = finalPlayerChips === 0 ? 'all-in' : (currentToCall === 0 ? 'bet' : 'raise');
      let _grade = null;
      try {
        const _r = evaluateDecision(phase, 'raise', playerHoleCards, board, playerPositionRef.current, { pot, toCall: currentToCall, tableBet, raiseTo: raiseTotal, stack: playerChips + playerStreetBet });
        _grade = { verdict: _r.rating.tier, evDelta: _r.evDelta, correctActions: _r.correctActions, isCorrect: _r.isCorrect, why: _r.shortFeedback ?? null, sizing: _r.sizing ?? null, facingBet: _facing };
          if (_grade.verdict === 'mistake' && sessionRef.current) sessionRef.current.mistakes += 1;
      } catch {}
      recordAction(handRecordRef.current, { actor: 'player', action: playerRaiseAction, amount: extra, street: phase, grade: _grade });
    } catch {}
    // The raise re-opens the action for every live bot with chips. Walk the seats
    // from the one after the player; a bot re-raise puts the player back in
    // pending, and the walk stops there for the player's answer.
    const pending = new Set();
    bots.forEach((b, i) => { if (!b.folded && b.chips > 0) pending.add(i + 1); });
    const r = walkBots({
      street: phase, board, bots, startSeat: 1, pending, tableBet: raiseTotal,
      raiseCount: roundRef.current.raiseCount + 1, pot: runningPot,
      heroCanAct: finalPlayerChips > 0, respondingToPlayerRaise: true,
    });
    const updatedBots       = r.bots;
    const effectiveTableBet = r.tableBet;
    const raiseCount        = r.raiseCount;
    runningPot += r.potAdded;

    setShowRaiseMenu(false);
    setPlayerStreetBet(raiseTotal);
    setStreetRaiseCount(raiseCount);

    if (r.heroToAct) {
      // A bot raised above the player's bet — give the player another action on this street.
      setTableBet(effectiveTableBet);
      setPlayerChips(finalPlayerChips);
      animateEvents(bots, r.events, () => {
        setPot(runningPot);
      });
      return;
    }

    // No re-raise: existing advance-to-street / end-hand path.
    // Refund the uncalled part of the raise: whatever is above the largest bet any
    // bot made this street. Folded bots count too, since their chips stay in the
    // pot (refunding down to a short all-in below a folded caller's bet lost chips).
    const activeBots = updatedBots.filter(b => !b.folded);
    if (activeBots.length > 0) {
      const refund = uncalledExcess(raiseTotal, updatedBots.map(b => b.streetBet));
      if (refund > 0) {
        finalPlayerChips += refund;
        runningPot       -= refund;
      }
    }

    const finalPot    = runningPot;
    const streetIdx   = STREETS.indexOf(phase);
    const isLast      = streetIdx === STREETS.length - 1;
    const stillActive = updatedBots.filter(b => !b.folded);

    setTableBet(raiseTotal);
    setPlayerChips(finalPlayerChips);

    animateEvents(bots, r.events, () => {
      if (isLast || stillActive.length === 0) {
        doEndHand(false, finalPot, finalPlayerChips, updatedBots, fullBoard, playerHoleCards, raiseTotal);
      } else {
        captureOutgoingBets(updatedBots, raiseTotal);
        beginStreet(streetIdx + 1, finalPot, finalPlayerChips, updatedBots, fullBoard);
      }
    });
  };

  // ── Dev-only GTO function exposure (for E2E position-logic tests) ────────────
  useEffect(() => {
    if (!import.meta.env.DEV) return;
    window.__POKER_GTO__ = { isInPositionRange, getOppRaiseResponse, seatPosition, BOT_STYLES };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // ── Dev-only test state exposure ─────────────────────────────────────────────
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!import.meta.env.DEV) return;
    const snap = {
      phase, playerChips, pot, streetPot, tableBet, playerStreetBet,
      toCall: Math.max(0, tableBet - playerStreetBet),
      revealed, result, botActing, preAction,
      streetRaiseCount, isRaiseLocked,
      playerBetAnim,
      botBetAnim: botBetAnim ? { id: botBetAnim.id, botId: botBetAnim.botId } : null,
      potWinAnim: potWinAnim ? potWinAnim.map(a => ({ id: a.id, animClass: a.animClass, seatId: a.seatId, dx: a.dx ?? null, dy: a.dy ?? null })) : null,
      outgoingBets: outgoingBets ? { id: outgoingBets.id, playerBet: outgoingBets.playerBet, botBetIds: outgoingBets.botBets.map(b => b.id) } : null,
      bots: bots.map(b => ({ id: b.id, name: b.name, chips: b.chips, folded: b.folded, streetBet: b.streetBet })),
      handStartChips: handStartChipsRef.current,
      playerPosition: playerPositionRef.current,
      pendingSeats: [...roundRef.current.pending],
      heroFolding,
      watching,
      handEnding,
    };
    window.__POKER_STATE__ = snap;
    if (Array.isArray(window.__PHASE_LOG__)) {
      const last = window.__PHASE_LOG__[window.__PHASE_LOG__.length - 1];
      if (phase !== last) window.__PHASE_LOG__.push(phase);
    }
    if (result !== null && phase === 'result') {
      window.__POKER_LAST_RESULT__ = { ...snap, timestamp: Date.now() };
    }
  });

  // ── Render: Setup ─────────────────────────────────────────────────────────────

  if (phase === 'setup') {
    const savedChips   = playerChips;
    const clampedBuyIn = Math.max(TABLE_MIN, Math.min(buyIn, savedChips));
    const reserve      = savedChips - clampedBuyIn;
    const canPlay      = savedChips >= TABLE_MIN;

    return (
      <div className="space-y-6 py-4">
        {lastSession && (
          <div
            data-testid="session-summary"
            role="status"
            className="rounded-2xl border p-4 space-y-3"
            style={{ background: '#121215', borderColor: 'rgba(255,255,255,0.1)' }}
          >
            <div className="flex items-start justify-between gap-2">
              <div>
                <p className="text-[10px] uppercase tracking-widest text-gray-400">Your last session</p>
                <p className="text-lg font-extrabold tabular-nums" style={{ color: lastSession.net > 0 ? '#6ee7b7' : lastSession.net < 0 ? '#fca5a5' : '#e5e7eb' }}>
                  {lastSession.net > 0 ? 'Up ' : lastSession.net < 0 ? 'Down ' : 'Even'}{lastSession.net !== 0 ? fmt(Math.abs(lastSession.net)) : ''}
                </p>
              </div>
              <button
                onClick={() => setLastSession(null)}
                aria-label="Dismiss session summary"
                className="w-11 h-11 -mr-2 -mt-2 flex items-center justify-center rounded-full text-gray-400 hover:text-white hover:bg-white/10"
              >✕</button>
            </div>
            <div className="grid grid-cols-3 gap-2 text-center">
              <div className="rounded-xl py-2" style={{ background: 'rgba(255,255,255,0.04)' }}>
                <p className="text-base font-bold text-white tabular-nums">{lastSession.hands}</p>
                <p className="text-[10px] text-gray-400">hands</p>
              </div>
              <div className="rounded-xl py-2" style={{ background: 'rgba(255,255,255,0.04)' }}>
                <p className="text-base font-bold text-white tabular-nums">{lastSession.biggestWin > 0 ? fmt(lastSession.biggestWin) : '—'}</p>
                <p className="text-[10px] text-gray-400">biggest win</p>
              </div>
              <div className="rounded-xl py-2" style={{ background: 'rgba(255,255,255,0.04)' }}>
                <p className="text-base font-bold tabular-nums" style={{ color: lastSession.mistakes ? '#fca5a5' : '#fff' }}>{lastSession.mistakes}</p>
                <p className="text-[10px] text-gray-400">mistakes</p>
              </div>
            </div>
            <button
              data-testid="session-review-btn"
              onClick={() => setShowHistory(true)}
              className="w-full rounded-xl border font-semibold text-sm text-white"
              style={{ minHeight: 44, borderColor: 'rgba(255,255,255,0.14)', background: 'rgba(255,255,255,0.04)' }}
            >
              Review hands
            </button>
          </div>
        )}
        <HandHistoryPanel open={showHistory} onClose={() => setShowHistory(false)} />
        <div className="text-center">
          <h2 className="text-xl font-bold text-white">Bot Practice</h2>
          <p className="text-sm text-gray-500 mt-1">Casual play — no coaching, just poker.</p>
        </div>

        <div className="bg-white/5 border border-white/10 rounded-2xl p-5 space-y-4">
          <p className="text-[10px] uppercase tracking-widest text-gray-500 text-center">Number of Opponents</p>
          <div className="flex justify-center gap-3">
            {[1, 2, 3, 4, 5].map(n => (
              <button
                key={n}
                onClick={() => { setBotCount(n); savePref('poker-trainer-botCount', String(n)); }}
                aria-pressed={botCount === n}
                className={`w-12 h-12 rounded-2xl font-bold text-lg border-2 transition-all duration-150 active:scale-95
                  ${botCount === n
                    ? 'text-white shadow-lg'
                    : 'bg-white/5 border-white/15 text-gray-400 hover:bg-white/10 hover:text-white'
                  }`}
                style={botCount === n ? { background: '#c02020', borderColor: '#e03030' } : {}}
              >
                {n}
              </button>
            ))}
          </div>

          <p className="text-[10px] text-gray-600 text-center">Every bot has its own mix of habits and moods. Watch how they play.</p>
        </div>

        {/* Buy-in selector */}
        <div className="bg-white/5 border border-white/10 rounded-2xl p-4 space-y-3">
          <div className="flex justify-between items-center">
            <span className="text-[10px] uppercase tracking-widest text-gray-500">Chip Bank</span>
            <span className="font-bold font-mono" style={{ color: '#f0a500', fontSize: 13 }}>
              {savedChips.toLocaleString()}
            </span>
          </div>

          <div className="space-y-3">
            <p className="text-[10px] uppercase tracking-widest text-gray-500">
              Buy In <span className="text-gray-500 normal-case tracking-normal">· min {TABLE_MIN.toLocaleString()} (100 BB)</span>
            </p>
            {canPlay ? (
              <>
                {/* Quick picks in big blinds — 100 BB is a normal stack; the
                    whole bank is thousands of big blinds deep. */}
                <div className="grid grid-cols-4 gap-2" role="group" aria-label="Buy-in size">
                  {BUY_IN_PICKS.map(pick => {
                    const amount = pick === 'max' ? savedChips : Math.min(pick * BIG_BLIND, savedChips);
                    const disabled = pick !== 'max' && pick * BIG_BLIND > savedChips;
                    const on = !disabled && clampedBuyIn === amount;
                    return (
                      <button
                        key={pick}
                        data-testid={`buyin-pick-${pick}`}
                        disabled={disabled}
                        aria-pressed={on}
                        onClick={() => { setBuyIn(amount); setBuyInText(amount.toLocaleString()); savePref('poker-trainer-buyInBB', String(pick)); }}
                        className="rounded-xl border font-bold text-sm transition-all duration-150 active:scale-95 disabled:opacity-30"
                        style={{
                          minHeight: 44,
                          background: on ? '#c02020' : 'rgba(255,255,255,0.05)',
                          borderColor: on ? '#e03030' : 'rgba(255,255,255,0.12)',
                          color: on ? '#fff' : '#d1d5db',
                        }}
                      >
                        {pick === 'max' ? 'Max' : `${pick} BB`}
                      </button>
                    );
                  })}
                </div>

                {/* Text input */}
                <input
                  type="text"
                  inputMode="numeric"
                  value={buyInText}
                  onChange={(e) => {
                    const raw = e.target.value.replace(/[^0-9]/g, '');
                    if (raw === '') { setBuyInText(''); return; }
                    const n = parseInt(raw, 10);
                    if (!isNaN(n)) {
                      setBuyIn(n);
                      setBuyInText(n.toLocaleString());
                    }
                  }}
                  onBlur={() => {
                    const raw = buyInText.replace(/[^0-9]/g, '');
                    const n = parseInt(raw, 10) || TABLE_MIN;
                    const clamped = Math.max(TABLE_MIN, Math.min(n, savedChips));
                    setBuyIn(clamped);
                    setBuyInText(clamped.toLocaleString());
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') e.currentTarget.blur();
                  }}
                  className="w-full font-bold rounded-xl border text-center focus:outline-none transition-colors"
                  style={{
                    background: 'rgba(0,0,0,0.3)',
                    borderColor: 'rgba(255,255,255,0.12)',
                    color: '#fff',
                    fontSize: 18,
                    padding: '8px 12px',
                    fontVariantNumeric: 'tabular-nums',
                    caretColor: '#e03030',
                  }}
                  onFocus={(e) => { e.currentTarget.style.borderColor = 'rgba(224,48,48,0.5)'; }}
                  onBlurCapture={(e) => { e.currentTarget.style.borderColor = 'rgba(255,255,255,0.12)'; }}
                />

                {/* Slider */}
                <div className="space-y-1">
                  <input
                    type="range"
                    min={TABLE_MIN}
                    max={savedChips}
                    step={500}
                    value={clampedBuyIn}
                    onChange={(e) => {
                      // A 100,000 step couldn't reach a bank like 1,014,000 (the
                      // thumb stopped at 1,000,000 while the text said 1,014,000).
                      // Fine steps, rounded to 10,000, with the very end snapping
                      // to the whole bank.
                      const raw = parseInt(e.target.value, 10);
                      const n = savedChips - raw < 10_000 ? savedChips
                        : Math.max(TABLE_MIN, Math.round(raw / 10_000) * 10_000);
                      setBuyIn(n);
                      setBuyInText(n.toLocaleString());
                    }}
                    className="w-full h-2 rounded-full appearance-none cursor-pointer"
                    style={{ accentColor: '#e03030' }}
                  />
                  <div className="flex justify-between text-[10px]" style={{ color: '#6b7280' }}>
                    <span>{TABLE_MIN.toLocaleString()}</span>
                    <span data-testid="buyin-bb" style={{ color: '#d1d5db', fontWeight: 700 }}>
                      {Math.round(clampedBuyIn / BIG_BLIND).toLocaleString()} big blinds · blinds {SMALL_BLIND.toLocaleString()}/{BIG_BLIND.toLocaleString()}
                    </span>
                    <span>{savedChips.toLocaleString()}</span>
                  </div>
                </div>
              </>
            ) : (
              <p className="text-xs" style={{ color: '#ef4444' }}>
                Not enough chips. Min buy-in is {TABLE_MIN.toLocaleString()}.
              </p>
            )}
          </div>

          {canPlay && (
            <div className="flex justify-between text-xs pt-1 border-t border-white/5">
              <span style={{ color: '#888' }}>
                Bringing to table: <span className="font-bold text-white">{clampedBuyIn.toLocaleString()}</span>
              </span>
              <span style={{ color: '#555' }}>
                Reserve: {reserve.toLocaleString()}
              </span>
            </div>
          )}
        </div>

        <div className="text-center">
          <button
            disabled={!canPlay}
            onClick={() => {
              const amount = Math.max(TABLE_MIN, Math.min(buyIn, savedChips));
              reserveChipsRef.current = savedChips - amount;
              sessionRef.current = { startStack: amount, hands: 0, biggestWin: 0, mistakes: 0 };
              setLastSession(null);
              const initialBots = Array.from({ length: botCount }, (_, i) => makeBot(i));
              readsRef.current = createReads(); // a new table hasn't seen anyone play yet
              setBots(initialBots);
              dealHand(initialBots, amount);
            }}
            className="w-full text-white font-bold py-4 text-base tracking-widest uppercase
              transition-all duration-150 active:scale-95 disabled:opacity-40 disabled:cursor-not-allowed"
            style={{
              background: '#e03030',
              borderRadius: 8,
              boxShadow: canPlay ? '0 4px 18px rgba(224,48,48,0.35), inset 0 1px 0 rgba(255,255,255,0.1)' : 'none',
            }}
          >
            ♠ Start Playing
          </button>
        </div>
      </div>
    );
  }

  // ── Render: Game Over ─────────────────────────────────────────────────────────

  if (phase === 'gameover') {
    const playerWon = playerChips > 0;
    return (
      <div className="text-center space-y-6 py-10">
        <div className="text-5xl">{playerWon ? '🏆' : '💸'}</div>
        <div>
          <h2 className="text-2xl font-bold text-white">{playerWon ? 'Table Cleared!' : 'Busted!'}</h2>
          <p className="text-sm text-gray-500 mt-2">
            {playerWon ? 'All bots have been eliminated.' : 'You ran out of chips.'}
          </p>
          {playerWon && <p className="text-lg font-bold text-yellow-400 mt-3 font-mono">{fmt(playerChips)}</p>}
        </div>
        <button
          onClick={returnToSetup}
          className="text-white font-bold py-4 px-10 text-base uppercase tracking-widest
            transition-all duration-150 active:scale-95"
          style={{
            background: '#e03030',
            borderRadius: 8,
            boxShadow: '0 4px 18px rgba(224,48,48,0.35), inset 0 1px 0 rgba(255,255,255,0.1)',
          }}
        >
          ♠ Play Again
        </button>
      </div>
    );
  }

  // ── Render: Active Hand ───────────────────────────────────────────────────────

  const isResult = phase === 'result';
  const collectedPot = streetPot;
  // While bets fly in, the pot still shows what it held before them.
  const potOnTable = outgoingBets ? (outgoingBets.potBefore ?? collectedPot) : collectedPot;
  shownPotRef.current = potOnTable;

  const communityDelay = (i) => {
    if (isResult) return undefined;
    if (phase === 'flop' && i < 3) return i * 150;
    if ((phase === 'turn' && i === 3) || (phase === 'river' && i === 4)) return 0;
    return undefined;
  };

  return (
    <div className="space-y-2">
      {/* Street label + active count + leave button */}
      <div className="flex justify-between items-center px-1" style={{ minHeight: 20 }}>
        <span data-testid="street-label" className="text-xs uppercase tracking-[0.2em] font-semibold" style={{ color: 'rgba(240,165,0,0.7)' }}>
          {!isResult ? STREET_LABEL[phase] : ''}
        </span>
        <div className="flex items-center gap-2">
          {!isResult && (
            <span className="text-[11px] text-gray-500">
              {bots.filter(b => !b.folded).length}/{bots.length} active
            </span>
          )}
          <button
            data-testid="history-btn"
            onClick={() => setShowHistory(true)}
            className="text-xs font-semibold transition-colors flex items-center gap-1 px-3 rounded-lg border"
            style={{ color: '#9ca3af', borderColor: '#2a2a32', background: 'transparent', minHeight: 40 }}
            onMouseEnter={e => { e.currentTarget.style.color = '#c6a128'; e.currentTarget.style.borderColor = 'rgba(198,161,40,0.4)'; }}
            onMouseLeave={e => { e.currentTarget.style.color = '#9ca3af'; e.currentTarget.style.borderColor = '#2a2a32'; }}
          >
            ≡ History
          </button>
          <button
            data-testid="stand-up-btn"
            onClick={() => (handLive ? setConfirmLeave(true) : handleLeave())}
            className="text-xs font-semibold transition-colors flex items-center gap-1 px-3 rounded-lg border"
            style={{ color: '#9ca3af', borderColor: '#2a2a32', background: 'transparent', minHeight: 40 }}
            onMouseEnter={e => { e.currentTarget.style.color = '#ff7070'; e.currentTarget.style.borderColor = 'rgba(224,48,48,0.4)'; }}
            onMouseLeave={e => { e.currentTarget.style.color = '#9ca3af'; e.currentTarget.style.borderColor = '#2a2a32'; }}
          >
            ↩ Stand Up
          </button>
        </div>
      </div>

      {/* Oval table — every bot seat and bet-chip pile is a child of PokerTable,
          positioned from seatLayout (src/ui/seatLayout.js): seats sit around the
          rail, chips on the same ray inside the felt. The outer div is the full
          column width (measured for the fit); its padding reserves the room the
          seats need above and below the table so nothing runs into the header or
          the player's own seat. */}
      <div ref={tableAreaRef} style={{ paddingTop: seatLayout.padTop, paddingBottom: seatLayout.padBottom }}>
      <div className="relative mx-auto" style={{ width: seatLayout.tableW, maxWidth: '100%' }}>
        <PokerTable
          // The pot empties as the winnings leave it: the pot-win chips carry it away.
          pot={potOnTable > 0 && !isResult && !potWinAnim?.length ? potOnTable : 0}
          playerBetAnim={playerBetAnim}
          oppBetAnim={botBetAnim}
          potWinAnim={potWinAnim}
        >
          {bots.map((bot, i) => (
            <div key={bot.id} data-testid={`bot-seat-${bot.id}`} style={{ ...seatStyleFrom(seatLayout, i), zIndex: 5 }}>
              <PlayerSeat
                variant={seatLayout.variant}
                avatarEmoji={bot.avatar?.emoji ?? '🤖'}
                avatarColor={bot.avatar?.color ?? '#6366f1'}
                cards={bot.holeCards}
                faceDown={!revealed || bot.folded}
                dealKey={dealKey}
                seatId={bot.id}
                chips={bot.chips}
                name={bot.name}
                folded={bot.folded}
                position={bot.position}
                acting={!isResult && botRevealStep?.labels?.[botRevealStep.idx]?.botId === bot.id}
                lastAction={isResult ? null : lastActions[bot.id]}
              />
            </div>
          ))}

          {/* Per-bot chip stacks on the felt — suppressed while that bot's bet animation is in
              flight, and while the collect ghost is in flight (outgoingBets) so the static pile
              never coexists with — or lingers after — its own ghost. */}
          {/* Outer div: static positioning only (position:absolute + style's left/top/
              transform). Inner div: chip-post mount animation only. A CSS animation
              fully replaces the `transform` property for its duration — combining
              chip-post with an inline/utility translateX(-50%) on the SAME element
              silently drops the centering the instant the animation applies, so the
              two responsibilities must live on separate elements (same split as
              pot-win-anim / player-bet-anim above). */}
          {!isResult && bots.map((bot, i) =>
            bot.streetBet > 0 && bot.id !== botBetAnim?.botId && !outgoingBets ? (
              <div key={`chip-${dealKey}-${bot.id}`} data-testid={`bet-chip-${bot.id}`} className="absolute" style={chipStyleFrom(seatLayout, i)}>
                <div className="chip-post">
                  <ChipStack amount={bot.streetBet} size="sm" />
                </div>
              </div>
            ) : null
          )}

          {/* Community cards */}
          {visibleBoard.length > 0 && (
            <div className="absolute left-1/2 -translate-x-1/2 flex gap-1.5" style={{ top: 52 }}>
              {visibleBoard.map((card, i) => (
                <Card key={`${dealKey}-c${i}`} card={card} size="sm" animDelay={communityDelay(i)} />
              ))}
            </div>
          )}

          {/* Player street bet — hidden while the bet ghost is mid-flight, or the collect ghost
              is in flight, to avoid duplication */}
          {!isResult && playerStreetBet > 0 && !playerBetAnim && !outgoingBets && (
            <div key={`chip-${dealKey}-player`} data-testid="bet-chip-player" className="absolute left-1/2 -translate-x-1/2" style={{ bottom: 14 }}>
              <div className="chip-post">
                <ChipStack amount={playerStreetBet} size="sm" />
              </div>
            </div>
          )}

          {/* Outgoing bet ghosts — snapshot of bet stacks sliding toward pot center */}
          {/* Outer div: the pile's position (with its translate(-50%,-50%)); inner div:
              the flight to the pot, so the animation doesn't replace the centring. */}
          {outgoingBets?.botBets.map(bet => (
            <div key={`out-${outgoingBets.id}-${bet.id}`} className="absolute" style={bet.style}>
              <div className="chip-collect-to-pot" style={collectVars(bet.toPot)}>
                <ChipStack amount={bet.amount} size="sm" />
              </div>
            </div>
          ))}
          <WinBanner win={winBanner} />
          {outgoingBets?.playerBet > 0 && (
            <div key={`out-${outgoingBets.id}-player`}
                 className="absolute left-1/2 -translate-x-1/2"
                 style={{ bottom: 14 }}>
              <div className="chip-collect-to-pot" style={collectVars(outgoingBets.playerToPot, { dx: 0, dy: -60 })}>
                <ChipStack amount={outgoingBets.playerBet} size="sm" />
              </div>
            </div>
          )}

        </PokerTable>
      </div>
      </div>

      {/* Player hero seat */}
      <PlayerSeat
        variant="hero"
        avatarNode={playerAvatar ? <SeatAvatar avatarId={playerAvatar} size={HERO_AVATAR.size} /> : null}
        avatarEmoji={HERO_AVATAR.emoji}
        avatarColor="#34d399"
        avatarBg={HERO_AVATAR.bg}
        cards={playerHoleCards}
        faceDown={false}
        dealKey={dealKey}
        seatId="player"
        chips={playerChips}
        name="You"
        chipFlash={chipFlash}
        folded={heroFolding}
        position={phase !== 'setup' ? playerPositionRef.current : null}
      />

      {/* Bottom action bar: result, play-out pill or your buttons. Sticky so the
          buttons stay under your thumb however tall the table is; the raise sheet
          opens inside it, right above the buttons. */}
      <div data-testid="action-bar" className="action-bar sticky bottom-0 z-30 -mx-3 px-3 pt-2">
        {/* Hand result: shows briefly, then the next hand deals by itself. */}
        {isResult && result && (
          <div
            data-testid="hand-result"
            role="status"
            className="rounded-2xl border px-4 py-3"
            style={{ background: '#121215', borderColor: 'rgba(255,255,255,0.08)' }}
          >
            <div>
              <p data-testid="hand-result-message" className="text-lg font-extrabold" style={{ color: result.won ? '#6ee7b7' : '#fca5a5' }}>
                {result.message}
              </p>
              {result.sub && <p className="text-xs text-gray-400">{result.sub}</p>}
            </div>
          </div>
        )}

        {/* Action buttons or all-in indicator */}
        {!isResult && watching ? (
          <div className="flex justify-center py-3" data-testid="watching-pill">
            <span
              className="text-xs font-bold uppercase tracking-widest px-4 py-2 rounded-full border"
              style={{ color: '#9ca3af', borderColor: 'rgba(156,163,175,0.3)', background: 'rgba(156,163,175,0.08)' }}
            >
              You folded — playing it out…
            </span>
          </div>
        ) : !isResult && (
          (playerChips <= 0 || allInRunout) ? (
            !botActing && !potWinAnim && (
              <div className="flex justify-center py-3">
                <span
                  className="text-xs font-bold uppercase tracking-widest px-4 py-2 rounded-full border"
                  style={{ color: '#f0a500', borderColor: 'rgba(240,165,0,0.3)', background: 'rgba(240,165,0,0.08)' }}
                >
                  All-In — running it out…
                </span>
              </div>
            )
          ) : (
            <div className="relative">
              <p data-testid="turn-status" className="flex justify-between text-xs px-1 pb-1.5" aria-live="polite">
                <span style={{ color: botActing || handEnding ? '#9ca3af' : '#f5c518', fontWeight: 700 }}>
                  {botActing || handEnding ? 'Waiting for the bots…' : toCall > 0 ? `Your turn · ${fmt(toCall)} to call` : 'Your turn · no bet to you'}
                </span>
                <span style={{ color: '#d1d5db', fontVariantNumeric: 'tabular-nums' }}>Pot {fmt(pot)}</span>
              </p>
              {showRaiseMenu && !botActing && !potWinAnim && (
                <RaiseMenu
                  pot={pot}
                  playerSB={playerStreetBet}
                  oppSB={tableBet}
                  playerChips={playerChips}
                  maxOppTotal={(() => {
                    const active = bots.filter(b => !b.folded && b.chips > 0);
                    return active.length > 0
                      ? Math.max(...active.map(b => b.chips + (b.streetBet || 0)))
                      : playerChips + playerStreetBet;
                  })()}
                  onRaise={handleRaise}
                  onCancel={() => setShowRaiseMenu(false)}
                />
              )}
              <ActionButtons
                onAction={a => a === 'raise' ? setShowRaiseMenu(true) : handleAction(a)}
                disabled={botActing || !!potWinAnim || heroFolding || handEnding}
                toCall={toCall}
                raiseLocked={isRaiseLocked}
                chipsIn={playerStreetBet}
              />
              {botActing && !potWinAnim && (
                <PreActionButtons
                  toCall={toCall}
                  preAction={preAction}
                  onPreAction={(action) => {
                    setPreAction(action);
                    setPreActionCallCost(toCall);
                    setPreActionTableBet(tableBet);
                  }}
                />
              )}
            </div>
          )
        )}
      </div>
      <HandHistoryPanel open={showHistory} onClose={() => setShowHistory(false)} />
      {confirmLeave && (
        <LeaveConfirm
          title="Stand up mid-hand?"
          body={(() => {
            const inPot = Math.max(0, (handStartChipsRef.current ?? playerChips) - playerChips);
            return inPot > 0
              ? `You'll fold this hand, and the ${fmt(inPot)} you've put in stays in the pot.`
              : "You'll fold this hand.";
          })()}
          onCancel={() => setConfirmLeave(false)}
          onConfirm={() => { setConfirmLeave(false); handleLeave(); }}
        />
      )}
    </div>
  );
}
