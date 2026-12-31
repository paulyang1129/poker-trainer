import { joinNames } from './joinNames';
import { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import { buildSidePots, findPotWinners, splitPot, uncalledExcess } from '../../engine/sidePots.js';
import Card from '../shared/Card';
import ChipStack from '../shared/ChipStack';
import PlayerSeat from '../shared/PlayerSeat';
import PokerTable from '../shared/PokerTable';
import ActionButtons from '../shared/ActionButtons';
import RaiseMenu from '../shared/RaiseMenu';
import PreActionButtons from '../shared/PreActionButtons';
import {
  STREETS, STREET_LABEL, STARTING_CHIPS, BOT_ACTION_DELAY,
  getOppRaiseResponse, compareHands, seatPosition, isInPositionRange,
  fmt, BOT_STYLES,
} from '../../engine/constants';
import { levelById, playableLevelId, buyBackRange } from '../../engine/botLevels.js';
import LevelPicker, { LevelChip } from './LevelPicker';
import { createReads } from '../../engine/botBrain/index.js';
import { finishHandForBrains } from '../../engine/botBrain/tableBots.js';
import { createDeck, getBoardAtStreet } from '../../engine/gtoLogic';
import { evaluateBestHand } from '../../engine/handEvaluator';
import { HERO_AVATAR } from '../../ui/theme';
import { setReserveReader } from '../../platform/tableChips';
import { loadBotChips, addBotChips, saveHandToHistory, loadPref, savePref, recordPlayerHand, recordResultHand, loadSngResults, recordSngResult, loadResume, saveResume, clearBotsResume, BOT_CHIPS_KEY } from '../../platform/storage';
import { claimSeat, releaseSeat, writeSeatShare, clearStaleSeat, seatModeElsewhere, parseSeat, SEAT_KEY, BANK_EPOCH_KEY } from '../../platform/botsSeat.js';
import { noteShare, overNoteShare } from '../../platform/botTableNote.js';
import { resumeOn } from '../../ui/automation';
import { makeHandNote, makeEndedNote, checkHandNote, roundFromNote } from '../../engine/botHandResume.js';
import { botsHandSummary } from '../../engine/playerStats.js';
import { isAutomatedBrowser } from '../../ui/automation';
import { SHOWDOWN_HOLD_MS, WIN_FLIGHT_MS, COLLECT_LANDED_MS, COLLECT_CLEAR_MS, slowWinMoment } from '../../ui/winMoment';
import WinBanner from '../shared/WinBanner';
import { offsetToPot, offsetToPotFromEdge, collectVars } from '../../ui/chipFlight';
import { SeatAvatar } from '../shared/PlayerAvatars';
import {
  initHandRecord, recordAction, finalizeHandRecord,
} from '../../engine/handHistory';
import { evaluateDecision } from '../../engine/decisionAnalyzer';
import { adviseMove } from '../../engine/handAdvice.js';
import { handToSpot } from '../../engine/handToSpot';
import { callCost, winnablePot } from '../../engine/callCost.js';
import { afterHeroRaise, uncalledTopBet, nextDealerSeat, firstToActSeat, openingPending, runBotTurns, canAnswerRaise, openingCallOnly, refundBotUncalled } from '../../engine/bettingRound';
import { fitSeatLayout, feltSpots, BOARD_CARD_H, DESK_TABLE_MAX_W, DESK_TABLE_HS, DESK_MIN_SHARE, DESK_SEAT_PAD, DESK_TABLE_ASPECT } from '../../ui/seatLayout';
import { useDesktop, useDeskScale, useSideLayout, useTableRoom } from '../shared/useTableFit';
import SceneScale from '../shared/SceneScale';
import { setTableBB } from '../../ui/tableMoney';
import { testOverrides } from '../../engine/testOverrides';
import HandHistoryPanel from './HandHistoryPanel';
import LeaveConfirm from '../shared/LeaveConfirm';
import { tableMin, tableMax, BUY_IN_PICKS, defaultBuyIn, defaultLevelId, quickSeatFirst, shortChips } from './buyIn';
import { STREET_RAISE_CAP, makeBot, makeBotDecider, actionText } from '../../engine/botTable.js';
import { seatStyleFrom, layoutOffsetToPot, chipStyleFrom, getBotSeatOffset } from '../../ui/botSeats';
import TableModeSwitch from './TableModeSwitch';
import BuyBackDialog from './BuyBackDialog';
import SitAndGoSetup, { SetupHistoryLink } from './SitAndGoSetup';
import SitAndGoResult from './SitAndGoResult';
import {
  SNG_START_STACK, DEFAULT_SNG_SPEED, blindsAt, sngEntry, createSitAndGo, afterHand, leaveSitAndGo, ordinal, speedById,
} from '../../engine/sitAndGo.js';

// A reload puts you back at your table (the note kept for this browser tab).
const RESUME_KEY = 'bots';
// The hand being played at that table (engine/botHandResume.js), so a reload
// brings back the same hand rather than dealing the next one.
const HAND_KEY = 'bots-hand';

const RESULT_HOLD_MS = 1500; // how long a hand's result shows before the next hand deals itself

// Pace of the play-out after the player folds: quicker than a live hand.
const WATCH_ACTION_DELAY = 240; // ms between bot actions
const WATCH_STREET_DELAY = 450; // ms before the next street is dealt

// ── Main component ─────────────────────────────────────────────────────────────

export default function BotPractice({ onHandActiveChange, active = true, modeRequest = null, playerAvatar = null, playerLook = null, freeChips = null, onClaimFreeChips = null, onOpenShop = null }) {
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
  // The setup screen as you left it (buy-in, Play now or every choice, the last
  // sitting's summary, hand history open) comes back after a reload.
  const [setupNote0] = useState(() => (resumeOn() ? loadResume('bots-setup') : null) || {});
  const [showHistory,  setShowHistory]        = useState(() => setupNote0.showHistory === true);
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
  // Size of the last full raise this street (the next raise must add at least this
  // much), and whether a short all-in has left the player able only to call.
  const [streetLastRaise, setStreetLastRaise] = useState(0);
  const [heroCallOnly, setHeroCallOnly]       = useState(false);
  // Pre-action queue: player can select their next action while bots are acting.
  const [preAction, setPreAction]             = useState(null); // 'fold' | 'checkCall' | 'raise' | null
  const [preActionCallCost, setPreActionCallCost] = useState(0); // toCall at time of selection
  const [preActionTableBet, setPreActionTableBet] = useState(0); // tableBet at time of selection

  // Seat layout: the room the table has on screen (its width, and the height
  // left once the header, the action bar and your seat are counted) decides the
  // table width, the seat styles and every seat/chip position (fitSeatLayout).
  // Phones held sideways put your seat and the buttons beside the table (side).
  // On a computer screen (desk) the table may grow wider and taller to use the page.
  const side = useSideLayout();
  const desk = useDesktop();
  // A computer screen draws the whole table scene larger (SceneScale), so seats,
  // chips, cards and numbers all grow together.
  const deskScale = useDeskScale();
  const { room, areaRef: tableAreaRef, blockRef: tableBlockRef, heroRef } = useTableRoom({ side, active: phase !== 'setup' });
  const seatLayout = useMemo(
    () => fitSeatLayout({
      containerW: room.width, botCount: bots.length, availH: room.availH,
      heroH: side ? 0 : room.heroH, heroHalfW: side ? 0 : room.heroHalfW,
      ...(desk && !side ? { maxTableW: DESK_TABLE_MAX_W, tableHs: DESK_TABLE_HS, minShare: DESK_MIN_SHARE, seatPad: DESK_SEAT_PAD, maxAspect: DESK_TABLE_ASPECT, roundEnds: true, bigCards: true } : {}),
    }),
    [room, side, desk, bots.length],
  );
  const boardSize = seatLayout.boardSize;
  const spots = feltSpots(seatLayout.tableH, BOARD_CARD_H[boardSize]);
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
  const [lastSession, setLastSession] = useState(() => (setupNote0.lastSession && typeof setupNote0.lastSession === 'object' ? setupNote0.lastSession : null));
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
  const roundRef             = useRef({ pending: new Set(), raiseCount: 0, lastRaise: 0, callOnly: new Set() });
  // Chips the player ends the hand with while the hand-end animation runs (Stand Up
  // during it banks these; the result commit is then skipped).
  const endingChipsRef       = useRef(null);
  const currentDealerIdxRef  = useRef(0);     // dealer seat index for the current hand
  const playerPositionRef    = useRef(null);  // player's position name for the current hand
  // The part of the saved bank this table counts as its stack: the chips behind
  // mid-hand, the stack after a hand; 0 at a Sit & Go (its stacks are tournament
  // chips). The reserve is the rest of the bank, read fresh each time. Every bank
  // write from the table is the change in its stack (commitShare), never a total
  // remembered from when it sat down, so a change made meanwhile anywhere else
  // (the shop, free chips, another tab) is never written over.
  const tableShareRef      = useRef(0);
  const reserveNow = () => Math.max(0, loadBotChips().player - tableShareRef.current);
  const commitShare = (stack) => {
    const n = Math.max(0, Math.floor(Number(stack)) || 0);
    const d = n - tableShareRef.current;
    tableShareRef.current = n;
    writeSeatShare(n);
    addBotChips(d, 'table'); // (with no change it still writes a bank never saved yet)
    // The table note keeps the share it counts in the bank (a reload sits back
    // down with it), so it follows every write. Called only after the first draw,
    // when keepNote and noteRef below exist.
    const note = noteRef.current;
    if (keepNote && note && note.mode === 'cash' && note.share !== n) {
      noteRef.current = { ...note, share: n };
      saveResume(RESUME_KEY, noteRef.current);
    }
  };
  // Bumped when the bank changes at the table, so the buy-back dialog shows the new reserve.
  const [, setBankTick]    = useState(0);
  const dealerIdxRef       = useRef(0); // rotates each hand: seat 0=player, 1..N=bots
  // Seat ids of the last hand dealt and its dealer seat, so the button moves to the
  // next seat still at the table when a bot busts (nextDealerSeat).
  const lastSeatsRef       = useRef(null);
  const handNumRef         = useRef(0);  // monotonic hand counter (1-based)
  const handRecordRef      = useRef(null); // in-flight hand history record; null between hands
  // Saves the ending hand to history and stats while its pot is still moving, so
  // leaving the table then still keeps the hand (doEndHand sets it, commitResult clears it).
  const pendingSaveRef     = useRef(null);
  const readsRef           = useRef(createReads()); // what the bots have seen of everyone this session
  const playerBetRef       = useRef(0);
  // The table's difficulty level (engine/botLevels.js): its blinds, minimum
  // buy-in and how tough the bots are. Picked at the setup screen.
  const [levelId, setLevelId] = useState(() => defaultLevelId(loadBotChips().player));
  const level      = levelById(levelId);
  // Cash table or Sit & Go (engine/sitAndGo.js). In a Sit & Go the blinds come
  // from its schedule and rise between hands; the stacks are tournament chips,
  // not bank chips (the entry was paid from the bank at the start).
  // Cash setup: false = the Play now card with your last table, true = every choice.
  const [fullSetup, setFullSetup] = useState(() => (typeof setupNote0.fullSetup === 'boolean' ? setupNote0.fullSetup : !quickSeatFirst()));
  const [tableMode, setTableMode] = useState(() => (loadPref('poker-trainer-botMode', 'cash') === 'sng' ? 'sng' : 'cash'));
  const [sngSpeed, setSngSpeed]   = useState(() => speedById(loadPref('poker-trainer-sngSpeed', DEFAULT_SNG_SPEED)).id);
  const [sng, setSng]             = useState(null);
  const sngRef = useRef(null);
  sngRef.current = sng;
  const [sngNote, setSngNote]     = useState(null); // knock-outs / blinds going up, shown with a hand's result
  const [sngResults, setSngResults] = useState(() => loadSngResults());
  // Settles the Sit & Go for a hand whose end is still animating (Stand Up then counts it first).
  const pendingSngSettleRef = useRef(null);
  const sngBlinds  = sng ? blindsAt(sng.handsPlayed, sng.speedId) : null;
  const bigBlind   = sngBlinds ? sngBlinds.bb : level.bb;
  const smallBlind = sngBlinds ? sngBlinds.sb : level.sb;
  const bigBlindNow = bigBlind, smallBlindNow = smallBlind; // for dealHand, whose own blinds shadow these
  // Settings → Amounts in big blinds counts this table's big blind.
  useEffect(() => { setTableBB('bots', bigBlind); }, [bigBlind]);
  const TABLE_MIN  = tableMin(bigBlind);
  const TABLE_MAX  = tableMax(bigBlind);   // 500 BB (no cap in automated test browsers)
  const levelRef   = useRef(level);
  levelRef.current = level;

  // ── The hand note (a reload brings back the same hand) ───────────────────────
  // Written the moment something in the hand is decided, before it is drawn:
  // the bots' moves once worked out, the hand's result once worked out. live
  // holds the table as last drawn; each write passes what has changed since.
  // The table note (writeNote, kind 'hand') is kept beside it.
  const noteOnRef = useRef(null);
  if (noteOnRef.current === null) noteOnRef.current = resumeOn();
  const liveRef = useRef(null);
  liveRef.current = {
    phase, bots, playerChips, playerHoleCards, fullBoard, pot, streetPot, tableBet, playerStreetBet,
    playerActedThisStreet, raiseLocked, lastActions,
  };
  const writeHandNote = (note) => { if (noteOnRef.current) saveResume(HAND_KEY, note); };
  const noteHand = (over, then = null) => {
    if (!noteOnRef.current) return;
    const s = { ...liveRef.current, ...over, folded: heroFoldedRef.current };
    writeHandNote(makeHandNote({
      ...s,
      handNum: handNumRef.current, mode: sngRef.current ? 'sng' : 'cash',
      round: roundRef.current, dealerIdx: currentDealerIdxRef.current,
      playerPosition: playerPositionRef.current, handStartChips: handStartChipsRef.current,
      record: handRecordRef.current, reads: readsRef.current,
    }, then));
    writeNote({ kind: 'hand', bots: packBots(s.bots), heroChips: s.playerChips });
    // The bank follows at once (the effect below catches up after the next draw).
    if (!sngRef.current) commitShare(s.playerChips);
  };
  const [buyIn, setBuyIn]  = useState(() => (Number.isFinite(setupNote0.buyIn) && setupNote0.buyIn > 0 ? setupNote0.buyIn
    : defaultBuyIn(loadBotChips().player, levelById(defaultLevelId(loadBotChips().player)).bb)));
  const [buyInText, setBuyInText] = useState(() => (Number.isFinite(setupNote0.buyIn) && setupNote0.buyIn > 0 && typeof setupNote0.buyInText === 'string'
    ? setupNote0.buyInText : defaultBuyIn(loadBotChips().player, levelById(defaultLevelId(loadBotChips().player)).bb).toLocaleString()));
  useEffect(() => {
    saveResume('bots-setup', { showHistory, lastSession, fullSetup, buyIn, buyInText });
  }, [showHistory, lastSession, fullSetup, buyIn, buyInText]);
  // Switch the setup screen to a level and start its buy-in on the usual pick.
  const chooseLevel = (id, bank) => {
    const L = levelById(id);
    setLevelId(L.id);
    const b = defaultBuyIn(bank, L.bb);
    setBuyIn(b);
    setBuyInText(b.toLocaleString());
  };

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
    ? getBoardAtStreet(fullBoard, phase === 'result' || phase === 'busted' ? resultBoardStreet : phase)
    : [];
  // What Call puts in. Never more than your stack: facing a raise bigger than
  // what you have, calling is all in for your stack (owedToCall is the full
  // amount; the raiser's uncalled extra goes back to them when the round closes).
  const { toCall, owed: owedToCall, allIn: callAllIn } = callCost(tableBet, playerStreetBet, playerChips);
  // Who the player waits on while the bots act: one bot left in the hand is named.
  const liveBotNames = bots.filter(b => !b.folded && b.holeCards?.length && b.chips > 0).map(b => b.name);
  const activeBots    = bots.filter(b => !b.folded);
  const allBotsAllIn  = activeBots.length > 0 && activeBots.every(b => b.chips <= 0);
  // Only auto-run when all bots are at 0 chips AND the betting round is settled
  // AND the player has already taken their action (prevents skipping player turn on incomplete blind).
  const allInRunout   = allBotsAllIn && owedToCall === 0 && playerActedThisStreet;
  // Raise is locked after an incomplete all-in blind nobody could answer, OR when the per-street raise cap is hit.
  // Also locked when the player can only call: a short all-in after they acted
  // didn't re-open the betting, or their stack doesn't cover more than the call.
  // And when every bot still in is all in: nobody could answer a raise.
  const isRaiseLocked = raiseLocked || allBotsAllIn || streetRaiseCount >= STREET_RAISE_CAP || heroCallOnly || playerChips <= toCall;
  // The smallest legal raise: the current bet plus the last full raise (one big blind
  // when nobody has raised), capped at the player's stack.
  const minRaiseTo = Math.min(tableBet + Math.max(streetLastRaise, bigBlind), playerChips + playerStreetBet);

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
  // While a finished hand's pot is still moving, the bank already holds what it
  // paid (doEndHand saved it), so a reload then keeps the hand's result.
  useEffect(() => {
    if (phase === 'setup' || sngRef.current) return; // Sit & Go stacks are tournament chips
    const ending = handEnding && noteOnRef.current && endingChipsRef.current != null;
    commitShare(ending ? endingChipsRef.current : playerChips);
  }, [playerChips, phase, handEnding]); // eslint-disable-line react-hooks/exhaustive-deps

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
        chooseLevel(playableLevelId(levelRef.current.id, newTotal), newTotal);
        return;
      }
      // The reserve is the bank less the table's share, so it has moved with the
      // bank already (a Sit & Go's whole bank is reserve: its share is 0).
      setBankTick(t => t + 1);
      rewriteTableNotes();
    };
    window.addEventListener('poker-chips-changed', handler);
    return () => window.removeEventListener('poker-chips-changed', handler);
  }, []);

  // The notes a reload seats you from carry the new reserve too (the table note
  // is otherwise rewritten only after the next hand, and a reload before then
  // put the bought or added chips into your stack).
  const rewriteTableNotes = () => {
    if (!keepNote) return;
    if (noteRef.current) {
      noteRef.current = { ...noteRef.current, reserve: reserveNow() };
      saveResume(RESUME_KEY, noteRef.current);
    }
    if (phaseRef.current === 'gameover') saveResume('bots-over', makeOverNote());
  };

  // Another tab of this browser changed the bank (it bought something, claimed
  // free chips): at the setup screen this tab picks up the new bank, so sitting
  // down doesn't buy in from the old one; at a table the reserve (the bank less
  // this table's share) has moved with it, and the screen and notes follow.
  // A cloud save loaded in another tab replaced the bank: a table seated from
  // the old one closes without writing to the new one. The seat let go
  // elsewhere ends the "open in another tab" screen.
  useEffect(() => {
    const onStorage = (e) => {
      if (e.key === BANK_EPOCH_KEY) {
        if (phaseRef.current !== 'setup') dropTableRef.current();
        return;
      }
      if (e.key === SEAT_KEY && e.newValue == null && seatNoteRef.current === 'elsewhere') {
        clearBotsResume();
        setSeatNote(null);
        return;
      }
      // The table there changed (it started a Sit & Go, or went back to cash).
      if (e.key === SEAT_KEY && seatNoteRef.current === 'elsewhere') {
        setElsewhereMode(parseSeat(e.newValue)?.mode === 'sng' ? 'sng' : 'cash');
        return;
      }
      if (e.key !== BOT_CHIPS_KEY && e.key !== null) return;
      if (phaseRef.current === 'setup') {
        const total = loadBotChips().player;
        setPlayerChips(total);
        const id = playableLevelId(levelRef.current.id, total);
        if (id !== levelRef.current.id) chooseLevel(id, total);
        return;
      }
      setBankTick(t => t + 1);
      rewriteTableNotes();
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // ── One Bots table per browser (platform/botsSeat.js) ─────────────────────────
  // Sitting down takes the browser's Bots seat. When another tab has it, this
  // tab shows "open in another tab" with Play here instead (which takes it over;
  // that tab then stands up). seatNote: null | 'elsewhere' (that screen) |
  // 'moved' (this tab's table moved to another tab) | 'movedSng' (the same, and
  // the Sit & Go here ended) | 'replaced' (a cloud save replaced the bank under it).
  const [seatNote, setSeatNote] = useState(null);
  // On the "open in another tab" screen: what the table there is ('sng' warns
  // that playing here ends that Sit & Go).
  const [elsewhereMode, setElsewhereMode] = useState('cash');
  const seatNoteRef = useRef(seatNote);
  seatNoteRef.current = seatNote;
  const claimingRef = useRef(false);
  const seatLostRef = useRef(() => {});
  const dropTableRef = useRef(() => {});
  // sit(): seats the table and returns true, or false when it didn't (the seat
  // is let go again). waitMs: how long to wait for a seat being let go (a reload
  // of this tab, Stand Up just before Play again).
  const takeSeat = (sit, { waitMs = 1000 } = {}) => {
    if (claimingRef.current) return;
    claimingRef.current = true;
    claimSeat({ waitMs, lost: () => seatLostRef.current() }).then((ok) => {
      claimingRef.current = false;
      if (!ok) {
        // A table noted in this tab is an older copy of the one open there
        // (a duplicated tab): it never comes back.
        clearBotsResume();
        setElsewhereMode(seatModeElsewhere() === 'sng' ? 'sng' : 'cash');
        setSeatNote('elsewhere');
        // (Play again from a finished Sit & Go's result: that screen shows it.)
        if (phaseRef.current !== 'setup') { exitSng(); returnToSetup(); }
        return;
      }
      setSeatNote(null);
      let seated = false;
      try { seated = sit() === true; } finally {
        if (seated) writeSeatShare(tableShareRef.current, sngRef.current ? 'sng' : 'cash');
        else { tableShareRef.current = 0; releaseSeat(); }
      }
    });
  };
  // Play here instead: take the seat over (the other tab stands up and banks
  // its stack), then start at the setup screen with the bank as it is now.
  const playHereInstead = () => {
    if (claimingRef.current) return;
    claimingRef.current = true;
    claimSeat({ steal: true }).then(() => {
      claimingRef.current = false;
      releaseSeat();
      // The tab it was taken from may have written its record after this tab
      // took the seat (before it heard); nobody holds the seat now, so that
      // record goes (once the lock is let go).
      setTimeout(() => { clearStaleSeat(); }, 0);
      clearBotsResume();
      setSeatNote(null);
      const total = loadBotChips().player;
      setPlayerChips(total);
      chooseLevel(playableLevelId(levelRef.current.id, total), total);
    });
  };
  useEffect(() => () => releaseSeat(), []);

  // The item shop may spend only the reserve while you sit at a table: the
  // stack is in play (platform/tableChips.js). At the setup screen it's all yours,
  // and so it is at a finished Sit & Go's result (its prize is already banked;
  // after a reload or a leave the reserve isn't counted there).
  useEffect(() => {
    setReserveReader(() => (phaseRef.current === 'setup' || (phaseRef.current === 'gameover' && sngRef.current?.finish)
      ? null : reserveNow()));
    return () => setReserveReader(null);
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
    const t = sngRef.current;
    if (t) {
      // A Sit & Go deals on at its next blind level until you're out or have won.
      if (t.finish || playerChips <= 0 || alive.length === 0) setPhase('gameover');
      else dealHand(alive, playerChips, blindsAt(t.handsPlayed, t.speedId));
      return;
    }
    // Busted at a cash table: the table stays and the buy-back dialog opens
    // (buy back in, or leave). Only clearing every bot ends the table.
    if (playerChips <= 0 && alive.length > 0) setPhase('busted');
    else if (alive.length === 0) setPhase('gameover');
    else dealHand(alive, playerChips);
  };

  // Buy back in after busting: the chips come out of the reserve, the bots keep
  // their stacks and seats, and the next hand deals at once. The sitting's
  // summary counts the new chips as brought in, so its net stays right.
  const buyBackIn = (amount) => {
    if (phaseRef.current !== 'busted' || sngRef.current) return;
    const range = buyBackRange(reserveNow(), bigBlind, TABLE_MAX, amount);
    if (!range.canBuy) return;
    const n = range.start;
    // The chips move from the reserve to the table: the bank stays as it is.
    tableShareRef.current += n;
    writeSeatShare(tableShareRef.current);
    const sess = sessionRef.current;
    if (sess) { sess.startStack += n; sess.buyBacks = (sess.buyBacks || 0) + 1; }
    dealHand(bots.filter(b => b.chips > 0), n);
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
  const countedRef = useRef(false); // a result put back by a reload was counted already
  useEffect(() => {
    if (phase !== 'result' || !sessionRef.current) return;
    if (countedRef.current) { countedRef.current = false; return; }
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
    if (handEnding) return; // the hand is already being settled: never end it twice
    if (activeBots.length === 0) return;
    const streetIdx = STREETS.indexOf(phase);
    const isLast    = streetIdx === STREETS.length - 1;
    const t = setTimeout(() => {
      // The round is over: a bot's bet that nobody matched (over your all-in, with
      // the other bots folded) goes back to it before the pot is shown or paid.
      const back = refundBotUncalled(playerStreetBet, bots);
      const potNow = pot - back.refunded;
      if (isLast) doEndHand(false, potNow, playerChips, back.bots, fullBoard, playerHoleCards, playerStreetBet);
      else advanceToStreet(streetIdx + 1, potNow, playerChips, back.bots, fullBoard, playerStreetBet);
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
      // Nobody bet after all: a queued fold checks instead of throwing away a free card.
      handleAction(newToCall === 0 ? 'check' : 'fold');
    } else if (pendingAction === 'checkCall') {
      // Cancel if: was check but someone bet, or was call but amount increased.
      const valid = storedCallCost === 0 ? newToCall === 0 : newToCall <= storedCallCost;
      if (valid) handleAction('call');
    } else if (pendingAction === 'callAny') {
      handleAction('call'); // checks when nothing is bet, else calls whatever it is
    } else if (pendingAction === 'raise') {
      // Open the raise menu to confirm or adjust — unless raising isn't allowed now
      // (raise cap, a short all-in, or a stack that only covers the call).
      if (!isRaiseLocked) setShowRaiseMenu(true);
    }
  }, [botActing, preAction]); // eslint-disable-line react-hooks/exhaustive-deps

  // Let the bots act in seat order from startSeat until the action reaches the
  // player or the round closes (src/engine/bettingRound.js). Records each bot action
  // in the hand history in the order it happened.
  const walkBots = ({ street, board, bots: walkFrom, startSeat, pending, tableBet: tb, raiseCount, pot: potNow, heroCanAct, respondingToPlayerRaise = false,
                     lastRaise = roundRef.current.lastRaise, callOnly = roundRef.current.callOnly, bb = bigBlind }) => {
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
      heroCanAct, pot: potNow, lastRaise, callOnly,
      decide: makeBotDecider(street, board, { respondingToPlayerRaise, brainTable, bigBlind: bb }),
    });
    roundRef.current = { pending: r.pending, raiseCount: r.raiseCount, lastRaise: r.lastRaise, callOnly: r.callOnly };
    setStreetLastRaise(r.lastRaise);
    setHeroCallOnly(r.callOnly.has(0));
    // A bot's raise that re-opens the betting for the player lifts any raise lock.
    if (r.raiseCount > raiseCount && heroCanAct && !r.callOnly.has(0)) setRaiseLocked(false);
    try {
      r.events.forEach(e => recordAction(handRecordRef.current, { actor: String(r.bots[e.botIdx].id), action: e.action, amount: e.amount, street }));
    } catch {}
    return r;
  };

  // After a hand: update each bot's mood and the table's reads. shown = hands
  // turned face up ({ botId | 'player': cards }).
  const settleBrains = (finishedBots, shown, board = []) => {
    try {
      return finishHandForBrains({ bots: finishedBots, record: handRecordRef.current, reads: readsRef.current, bigBlind, shown, board });
    } catch { return finishedBots; }
  };

  // Reveal bot actions one at a time, in the order they happened. Checks change
  // nothing on the table, so they don't get an animation step.
  // note: { over, then } for the hand note: the table once these moves have
  // happened, and what comes next.
  const animateEvents = (startBots, events, onDone, note = null) => {
    if (note) {
      const acts = { ...(note.over.lastActions ?? liveRef.current.lastActions) };
      events.forEach(e => { acts[e.snapshot[e.botIdx].id] = e.action === 'check' ? 'Check' : actionText(e); });
      noteHand({ ...note.over, lastActions: acts }, note.then);
    }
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
    // A new street: nothing locks the player's raise, and a move queued on the
    // street before doesn't carry over.
    setRaiseLocked(false);
    setPreAction(null); setPreActionCallCost(0); setPreActionTableBet(0);

    // Postflop the first live seat left of the button opens (BB heads-up). Bots
    // before the player act now; the rest act after the player.
    const r = walkBots({
      street: nextStreet, board, bots: resetBots,
      startSeat: firstToActSeat(nextStreet, currentDealerIdxRef.current, numSeats),
      pending: openingPending(newPlayerChips, heroFoldedRef.current, resetBots),
      tableBet: 0, raiseCount: 0, pot: newPot, heroCanAct: newPlayerChips > 0 && !heroFoldedRef.current,
      lastRaise: bigBlind, callOnly: new Set(),
    });
    setStreetRaiseCount(r.raiseCount);
    const active = r.bots.filter(b => !b.folded);
    const note = {
      over: {
        phase: nextStreet, bots: r.bots, pot: newPot + r.potAdded, streetPot: newPot, tableBet: r.tableBet,
        playerStreetBet: 0, playerChips: newPlayerChips, raiseLocked: false, lastActions: {},
      },
      then: active.length === 0
        ? { kind: 'end', pot: newPot + r.potAdded, playerChips: newPlayerChips, bots: r.bots, playerBet: 0, endStreet: phase }
        : heroFoldedRef.current
          ? { kind: 'watch', streetIdx, pot: newPot + r.potAdded, playerChips: newPlayerChips, bots: r.bots, playerBet: 0 }
          : null,
    };

    if (active.length === 0) {
      animateEvents(resetBots, r.events, () => {
        doEndHand(false, newPot + r.potAdded, newPlayerChips, r.bots, currentFullBoard, playerHoleCards, 0);
      }, note);
      return;
    }

    // Either the player is up, or the player is all-in and the run-out effect
    // advances, or the player folded and the play-out carries on.
    animateEvents(resetBots, r.events, () => {
      setPot(newPot + r.potAdded);
      setTableBet(r.tableBet);
      if (heroFoldedRef.current) continueWatching(streetIdx, newPot + r.potAdded, r.bots, 0, newPlayerChips, currentFullBoard);
    }, note);
  };

  // ── Fold play-out ─────────────────────────────────────────────────────────────
  // The street's betting among the bots is done: end the hand (one bot left, or
  // the river is done), or deal the next street after a short pause.

  const continueWatching = (streetIdx, potNow, curBots, playerBetNow, chipsNow, currentFullBoard) => {
    const gen    = handGenRef.current;
    // The round is over: a bot's bet nobody matched (over a short all-in call)
    // goes back to it, as when you're still in, so the pot the bots see on the
    // next street and the one saved with the hand aren't too big. (A no-op on a
    // play-out a reload brings back after this ran.)
    const back = refundBotUncalled(playerBetNow, curBots);
    curBots = back.bots;
    potNow -= back.refunded;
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

  // blinds: { sb, bb } for this hand (a Sit & Go's next level); the table's own otherwise.
  const dealHand = (botsForHand, currentPlayerChips, blinds = null) => {
    const smallBlind = blinds?.sb ?? smallBlindNow;
    const bigBlind   = blinds?.bb ?? bigBlindNow;
    // A Sit & Go's late levels add an ante (engine/sitAndGo.js anteFor): every
    // seat puts it straight into the pot before the blinds; a stack too short
    // for it goes all in on it.
    const ante       = Math.max(0, Math.floor(blinds?.ante ?? 0));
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
    const seatIds   = ['player', ...botsForHand.map(b => String(b.id))];
    const dealerIdx = lastSeatsRef.current
      ? nextDealerSeat(lastSeatsRef.current.ids, lastSeatsRef.current.dealer, seatIds)
      : dealerIdxRef.current % numSeats;
    lastSeatsRef.current = { ids: seatIds, dealer: dealerIdx };
    dealerIdxRef.current++;

    // SB is left of dealer; in HU dealer IS the SB.
    const sbSeatIdx = numSeats === 2 ? dealerIdx : (dealerIdx + 1) % numSeats;
    const bbSeatIdx = (sbSeatIdx + 1) % numSeats;

    // Store for postflop position computation (Bug C fix).
    currentDealerIdxRef.current = dealerIdx;
    playerPositionRef.current   = seatPosition(0, dealerIdx, numSeats);

    // Seat 0 = player, seats 1..N = bots[i-1].
    // Cap blinds at the actual chip count to handle short-stack all-ins.
    const rawPlayerBlind = sbSeatIdx === 0 ? smallBlind : bbSeatIdx === 0 ? bigBlind : 0;
    const playerAnte     = Math.min(ante, currentPlayerChips);
    const playerBlind    = Math.min(rawPlayerBlind, currentPlayerChips - playerAnte);

    // Allow tests to override a specific bot's chip count, e.g. { 0: 500 } to short-stack bot 0.
    const _testChips = testOverrides().botChips ?? {};
    const freshBots = botsForHand.map((bot, i) => {
      const seatIdx  = i + 1;
      const chips    = _testChips[i] != null ? _testChips[i] : bot.chips;
      const rawBlind = seatIdx === sbSeatIdx ? smallBlind : seatIdx === bbSeatIdx ? bigBlind : 0;
      const anteIn   = Math.min(ante, chips);
      const blind    = Math.min(rawBlind, chips - anteIn); // cap to actual chips
      return {
        ...bot,
        handStartChips: chips,
        position: seatPosition(seatIdx, dealerIdx, numSeats),
        holeCards: [deck[idx++], deck[idx++]],
        folded: false, streetBet: blind,
        ctx: { didRaisePreflop: false, flopCbetMade: false, turnHadDraw: false },
        chips: chips - anteIn - blind,
        anteIn,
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

    const newPlayerChips = currentPlayerChips - playerAnte - playerBlind;
    const antePot        = playerAnte + freshBots.reduce((s, b) => s + (b.anteIn || 0), 0);
    const startPot       = antePot + playerBlind + freshBots.reduce((s, b) => s + b.streetBet, 0);

    handStartChipsRef.current = currentPlayerChips;

    // Use the actual maximum blind as the initial table bet (not the declared BIG_BLIND),
    // so short-stack all-in blinds don't inflate the calling price.
    const actualMaxBlind = Math.max(playerBlind, ...freshBots.map(b => b.streetBet), 0);

    // Initialize hand history record for this hand (read-only capture; game always continues).
    try {
      handNumRef.current++;
      pendingSaveRef.current = null;
      handRecordRef.current = initHandRecord({
        handNum:        handNumRef.current,
        timestamp:      Date.now(),
        playerPosition: playerPositionRef.current,
        blinds:         { sb: smallBlind, bb: bigBlind },
        startingStacks: { player: currentPlayerChips, bots: freshBots.map(b => ({ id: b.id, name: b.name, chips: b.handStartChips, position: b.position })) },
        playerHoleCards: pCards,
      });
      // A Sit & Go hand is played for tournament chips (the profile's biggest
      // win and chip totals leave it out: engine/playerStats.js).
      handRecordRef.current.mode = sngRef.current ? 'sng' : 'cash';
      if (playerAnte > 0) recordAction(handRecordRef.current, { actor: 'player', action: 'ante', amount: playerAnte, street: 'preflop' });
      freshBots.forEach(b => {
        if ((b.anteIn || 0) > 0) recordAction(handRecordRef.current, { actor: String(b.id), action: 'ante', amount: b.anteIn, street: 'preflop' });
      });
      if (playerBlind > 0) recordAction(handRecordRef.current, { actor: 'player', action: 'blind', amount: playerBlind, street: 'preflop' });
      freshBots.forEach(b => {
        if ((b.streetBet || 0) > 0) recordAction(handRecordRef.current, { actor: String(b.id), action: 'blind', amount: b.streetBet, street: 'preflop' });
      });
    } catch {}

    // Preflop the seat left of the big blind opens (the button heads-up). Bots
    // seated before the player act now; the blinds and anyone else after the
    // player act once the player has acted, and the BB keeps its option.
    // A seat that still owes the blind acts even when nobody else can bet (your
    // all-in big blind); with nobody to answer a raise it may only call or fold.
    const preflopPending = openingPending(newPlayerChips, false, freshBots, actualMaxBlind);
    const preflop = walkBots({
      street: 'preflop', board: [], bots: freshBots,
      startSeat: firstToActSeat('preflop', dealerIdx, numSeats),
      pending: preflopPending,
      tableBet: actualMaxBlind, raiseCount: 0, pot: startPot, heroCanAct: newPlayerChips > 0,
      lastRaise: bigBlind, callOnly: openingCallOnly(preflopPending, freshBots, newPlayerChips > 0), bb: bigBlind,
    });
    const { bots: finalBots, tableBet: tBet, potAdded } = preflop;
    const activePre = finalBots.filter(b => !b.folded);
    const preflopRaiseLocked = tBet > 0 && tBet < bigBlind && !canAnswerRaise(finalBots);

    setPlayerChips(newPlayerChips);
    setBots(freshBots);
    setPlayerHoleCards(pCards);
    setFullBoard(community);
    setPot(startPot);
    setStreetPot(antePot); // the antes are in the middle from the deal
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
        // Everyone folded to the player before it was their turn: the blinds slide
        // into the pot and the pot slides to the player, as at any other hand end
        // (the piles used to vanish from the felt with nothing moving).
        doEndHand(false, startPot + potAdded, newPlayerChips, finalBots, community, pCards, playerBlind, 'preflop');
      } else {
        setPot(startPot + potAdded);
        setTableBet(tBet);
        // An incomplete all-in blind (< BIG_BLIND) locks your raise only when
        // nobody else could answer one (every other live seat is all in); with
        // live stacks behind it you may still raise.
        setRaiseLocked(preflopRaiseLocked);
      }
    }, {
      over: {
        phase: 'preflop', bots: finalBots, playerChips: newPlayerChips, playerHoleCards: pCards, fullBoard: community,
        pot: startPot + potAdded, streetPot: antePot, tableBet: tBet, playerStreetBet: playerBlind,
        playerActedThisStreet: false, raiseLocked: preflopRaiseLocked, lastActions: {},
      },
      then: activePre.length === 0
        ? { kind: 'end', pot: startPot + potAdded, playerChips: newPlayerChips, bots: finalBots, playerBet: playerBlind, endStreet: 'preflop' }
        : null,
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
    // Stand Up (or anything else that moves on) during the hand-end animation bumps
    // handGenRef: the timers below must not then commit this hand's result.
    const gen = handGenRef.current;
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
    // A split pot's odd chips go one at a time to the winners left of the button
    // (participants are in seat order: index = seat).
    const numSeatsEnd = participants.length;
    const fromButton  = (w) => (participants.indexOf(w) - currentDealerIdxRef.current - 1 + numSeatsEnd * 2) % numSeatsEnd;
    for (const sp of sidePots) {
      const winners = findPotWinners(sp.eligible, board);
      if (winners.length === 0) continue;
      const shares = splitPot(sp.amount, winners, fromButton);
      winners.forEach((w, i) => { winnings[w.id] += shares[i]; });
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
      sub = lost > 0 ? `You folded. −${fmt(lost)}` : 'You folded.'; won = false;
    } else if (playerFolded) {
      const lost = startChips - newPlayerChips;
      message = lost > 0 ? `You folded. −${fmt(lost)}` : 'You folded.'; sub = ''; won = false;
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
        // Bots that tie the best hand share the pot with it: name them all
        // (two bots splitting used to read "Blake wins!").
        const winners  = activeBots.filter(b => b === bestBot
          || compareHands([...b.holeCards, ...board], [...bestBot.holeCards, ...board]) === 'split');
        const names    = joinNames(winners.map(b => b.name));
        const plural   = winners.length > 1;
        if (playerNet > 0) {
          // A short all-in bot won the main pot, but the player won the bigger side
          // pot (this read "Alex wins! −$-40,000" before).
          const mine = evaluateBestHand([...pCards, ...board])?.name || '';
          message = `You win the side pot! +${fmt(playerNet)}`;
          sub = `${names} ${plural ? 'split' : 'won'} the main pot${handName ? ` with ${handName}` : ''}${mine ? ` · you had ${mine}` : ''}`;
        } else if (playerNet === 0) {
          message = `${names} ${plural ? 'split' : 'wins'} the main pot. You broke even`;
          sub = handName ? `${plural ? 'Each' : bestBot.name} had ${handName}` : '';
        } else {
          message = `${names} ${plural ? 'win' : 'wins'}! −${fmt(lost)}`;
          sub = handName ? `${plural ? 'Each' : bestBot.name} had ${handName}` : '';
        }
      }
    }

    setRevealed((!playerFolded && activeBots.length > 0) || botShowdown);
    // On a fold, only show community cards that were actually dealt; on showdown always show the river.
    setResultBoardStreet(((playerFolded && !botShowdown) || activeBots.length === 0) ? endStreet : 'river');
    setShowRaiseMenu(false);

    // Every bet still on the felt slides into the pot, whatever ended the hand (a
    // fold too: the piles used to sit there and then vanish).
    // (After a fold with the hand played out, the player's own bet from that street is
    // still on the felt too, and goes in with the rest.)
    const collecting = captureOutgoingBets(finalBots, currentPlayerBet);
    // The bets now live in the pot (the sweep above draws them flying in). Take them
    // off the seats at once: the bet piles are drawn from these, and with the street
    // bets left in place until the result they came back on the felt the moment the
    // sweep's ghosts cleared, and sat there while the pot flew to the winner.
    setBots(finalBots.map(b => ({ ...b, streetBet: 0 })));
    setPlayerStreetBet(0);
    // Once the sweep lands, the pot shows everything in it.
    setStreetPot(finalPot);
    // A collect may already be in flight from the street that just closed: the
    // winnings wait for it too, or clearing the ghosts below would cut it short.
    const collectLeftMs = Math.max(0, lastCollectAtRef.current + COLLECT_LANDED_MS - performance.now());

    const showWinAnim   = finalPot > 0;
    const winningBotIds = finalBots.filter(b => !b.folded && (winnings[b.id] ?? 0) > 0).map(b => b.id);

    endingChipsRef.current = newPlayerChips;
    pendingSngSettleRef.current = sngRef.current ? () => settleSngHand(newPlayerChips, startChips, updatedBots) : null;
    const commitResult = () => {
      if (gen !== handGenRef.current) return;
      writeHandNote(null); // the result is shown and saved below: nothing left to bring back
      endingChipsRef.current = null;
      pendingSngSettleRef.current = null;
      if (sngRef.current) settleSngHand(newPlayerChips, startChips, updatedBots);
      else commitShare(newPlayerChips);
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
      pendingSaveRef.current = null;
      saveRecord();
    };

    // The hand's history record and profile stats (also run by Stand Up when the
    // player leaves before the pot has moved).
    const finishRecord = (hRec) => {
      const hn = (won === true && !playerFolded && activeBots.length > 0)
        ? (evaluateBestHand([...pCards, ...board])?.name || null)
        : null;
      return finalizeHandRecord(hRec, {
        pot:          finalPot,
        won,
        message,
        playerNet:    newPlayerChips - startChips,
        handName:     hn,
        revealedBots: ((!playerFolded && activeBots.length > 0) || botShowdown) ? activeBots : [],
        board,
        endStacks:    { player: newPlayerChips, bots: updatedBots.map(b => ({ id: b.id, chips: b.chips })) },
      });
    };
    function saveRecord() {
      try {
        const hRec = handRecordRef.current;
        if (hRec) {
          finishRecord(hRec);
          saveHandToHistory(hRec);
          recordPlayerHand('bots', botsHandSummary(hRec)); recordResultHand('bots', hRec);
          handRecordRef.current = null;
        }
      } catch {}
    }
    pendingSaveRef.current = saveRecord;

    // The result is decided: a reload from here shows it and goes on, with the
    // pot already paid (and the hand saved once), rather than dealing over it.
    if (noteOnRef.current) {
      let rec = null;
      try { rec = handRecordRef.current ? finishRecord(JSON.parse(JSON.stringify(handRecordRef.current))) : null; } catch {}
      writeHandNote(makeEndedNote({
        handNum: handNumRef.current, mode: sngRef.current ? 'sng' : 'cash',
        heroChips: newPlayerChips, startChips, bots: updatedBots, result: { message, sub, won },
        revealed: (!playerFolded && activeBots.length > 0) || botShowdown,
        resultBoardStreet: ((playerFolded && !botShowdown) || activeBots.length === 0) ? endStreet : 'river',
        board, playerHoleCards: pCards, record: rec,
      }));
      writeNote({ kind: 'hand', bots: packBots(updatedBots), heroChips: newPlayerChips });
      if (!sngRef.current) commitShare(newPlayerChips);
    }

    const _commitMs = testOverrides().commitResultDelay;
    if (_commitMs != null) {
      // Fast path: skip all hand-end animations, commit immediately (E2E speed mode).
      setTimeout(commitResult, _commitMs);
    } else if (showWinAnim) {
      // A fold: the cards go in at once, then the pot goes to the winner like any other.
      if (playerFolded && !playedOut) setHeroFolding(true);
      // When the player wins at showdown, give it a moment: the cards stay up with the
      // pot in the middle, a banner names the hand, and the pot travels more slowly.
      const bigWin = heroWinHand != null && (winnings['player'] ?? 0) > 0 && slowWinMoment();
      if (bigWin) setWinBanner({ handName: heroWinHand, amount: newPlayerChips - startChips });
      setTimeout(() => {
        if (gen !== handGenRef.current) return;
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

  // ── Sit & Go ──────────────────────────────────────────────────────────────────

  // After each hand: count it, knock out busted players, note rising blinds, and
  // pay your prize from the pool once you're out or have won.
  const settleSngHand = (heroChips, heroStart, finishedBots) => {
    const before = sngRef.current;
    if (!before || before.finish) return;
    const next = afterHand(before, {
      hero: { startChips: heroStart, chips: heroChips },
      bots: finishedBots.map(b => ({ id: b.id, name: b.name, startChips: b.handStartChips ?? b.chips, chips: b.chips })),
    });
    sngRef.current = next;
    setSng(next);
    const notes = next.out.slice(before.out.length).map(o => `${o.name} is out in ${ordinal(o.place)}`);
    if (!next.finish) {
      const was = blindsAt(before.handsPlayed, before.speedId);
      const now = blindsAt(next.handsPlayed, next.speedId);
      if (now.level > was.level) notes.push(`Blinds up to ${now.sb.toLocaleString()}/${now.bb.toLocaleString()}${now.ante ? `, ante ${now.ante.toLocaleString()}` : ''}`);
    }
    setSngNote(notes.length ? notes.join(' · ') : null);
    if (next.finish) payOutSng(next);
  };

  // The tournament is over for you: the prize goes to the bank and the seat is
  // free (nothing at this table counts in the bank any more).
  const payOutSng = (t) => {
    addBotChips(t.finish.prize, 'table');
    releaseSeat();
    try { recordSngResult({ levelId: t.levelId, players: t.players, place: t.finish.place, entry: t.entry, prize: t.finish.prize }); } catch {}
    setSngResults(loadSngResults());
  };

  // Pay the entry from the bank and deal the first hand: everyone on the same
  // tournament stack at the first blind level. again: Play again from a
  // finished one's result (it is cleared once the seat is this tab's, so the
  // setup screen doesn't flash up in between).
  const startSng = (again = false) => takeSeat(() => {
    if (again === true) { returnToSetup({ keepSeat: true }); exitSng(); }
    const bank = loadBotChips().player;
    const entry = sngEntry(level.id);
    if (bank < entry) { setPlayerChips(bank); return false; }
    // startedAt: the end-of-tournament review picks this tournament's hands from the history by it.
    const t = { ...createSitAndGo({ levelId: level.id, speedId: sngSpeed, players: botCount + 1 }), startedAt: Date.now() };
    tableShareRef.current = 0; // tournament chips: none of the bank is at the table
    addBotChips(-entry, 'table');
    handNumRef.current = 0; // hand numbers start again at 1: the history groups each sitting by them
    sngRef.current = t;
    setSng(t);
    setSngNote(null);
    sessionRef.current = null;
    setLastSession(null);
    const stack = testOverrides().sngStack ?? SNG_START_STACK;
    const initialBots = Array.from({ length: botCount }, (_, i) => ({ ...makeBot(i, level.id), chips: stack }));
    readsRef.current = createReads();
    setBots(initialBots);
    dealHand(initialBots, stack, blindsAt(0, t.speedId));
    return true;
  });

  const exitSng = () => {
    sngRef.current = null;
    setSng(null);
    setSngNote(null);
  };

  // ── Coming back after a reload ────────────────────────────────────────────────
  // While you sit at a table, this browser tab keeps a note of it (sessionStorage):
  // the level, the bots (who they are, how they play, their cards and stacks), the
  // button, the reserve, this sitting's count, what the bots have learned and, in
  // a Sit & Go, the tournament. Its kind says where the table was:
  //   hand    – a hand is on: the hand note (HAND_KEY, engine/botHandResume.js)
  //             brings back that same hand: your cards, the board, the pot, every
  //             stack and bet, whose turn it is and what the bots have done; a hand
  //             whose result was decided comes back as that result, paid and saved
  //             once. Without a usable hand note the next hand is dealt (the hand
  //             that was on counts as a fold for you, the bots get their chips back).
  //   between – between hands: the result showing (it shows again) or the
  //             buy-back offer; then the next hand is dealt at the same table.
  const keepNote = useState(resumeOn)[0];
  const noteRef = useRef(null);
  const packBots = (bs) => bs.map(b => ({ ...b, style: undefined }));
  const writeNote = (part) => {
    if (!keepNote) return;
    const t = sngRef.current;
    const n = {
      mode: t ? 'sng' : 'cash',
      levelId: levelRef.current.id,
      reserve: reserveNow(),
      // The table's share of the bank: a reload sits back down with it, so a
      // bank change made meanwhile where this tab couldn't hear it (another tab
      // while this one was discarded) stays in the reserve, never in the stack.
      share: t ? 0 : tableShareRef.current,
      sng: t,
      seats: lastSeatsRef.current,
      dealerIdx: dealerIdxRef.current,
      handNum: handNumRef.current,
      session: sessionRef.current,
      reads: readsRef.current,
      ...part,
    };
    noteRef.current = n;
    saveResume(RESUME_KEY, n);
  };

  // A finished Sit & Go's result (or a cleared table) stays on screen after a reload.
  // A cleared cash table keeps its reserve too (the bank holds reserve + stack;
  // without it Play Again banked only the stack). A Sit & Go is noted as soon as
  // it finishes, while its last hand's result still shows: the table note can't
  // bring back a finished tournament, and a reload then showed the setup screen.
  const makeOverNote = () => {
    const t = sngRef.current;
    return { sng: t?.finish ? t : null, playerChips: playerChipsRef.current, reserve: t ? null : reserveNow(), share: t ? 0 : tableShareRef.current };
  };
  const prevPhaseRef = useRef(phase);
  useEffect(() => {
    if (!keepNote) return;
    if (phase === 'gameover' || (phase !== 'setup' && sng?.finish)) saveResume('bots-over', makeOverNote());
    else if (phase !== 'setup' || prevPhaseRef.current !== 'setup') saveResume('bots-over', null);
    prevPhaseRef.current = phase;
  }, [phase, sng, playerChips]); // eslint-disable-line react-hooks/exhaustive-deps
  const [overNote0] = useState(() => (resumeOn() ? loadResume('bots-over') : null));
  useEffect(() => {
    const o = overNote0;
    // A table note brings back its own table, unless it holds a finished Sit & Go
    // (resumeTable leaves those to this note).
    const liveTable = resumeNote && !(resumeNote.mode === 'sng' && resumeNote.sng?.finish);
    if (!o || liveTable) return;
    if (o.sng?.finish) {
      const L = levelById(o.sng.levelId);
      if (L.id === o.sng.levelId) setLevelId(L.id); // Play again offers the same level
      sngRef.current = o.sng; setSng(o.sng); setPhase('gameover');
    } else if (Number.isFinite(o.playerChips)) {
      // A cleared cash table still counts its stack in the bank: it holds the seat.
      takeSeat(() => {
        const bank = loadBotChips().player;
        const stack = Math.max(0, Math.min(Math.floor(o.playerChips), bank));
        tableShareRef.current = overNoteShare(o, bank, stack);
        setPlayerChips(stack);
        setPhase('gameover');
        return true;
      }, { waitMs: 2000 });
    }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!keepNote) return; // automated test browsers: nothing to come back to
    if (phase === 'setup' || phase === 'gameover' || !bots.length) { noteRef.current = null; saveResume(RESUME_KEY, null); saveResume(HAND_KEY, null); return; }
    if (phase === 'result' || phase === 'busted') {
      writeNote({
        kind: 'between', bots: packBots(bots), heroChips: playerChips,
        // The hand's result stays up for its moment after a reload, then the next hand deals.
        show: phase === 'result' && result ? {
          result, hole: playerHoleCards, board: fullBoard, revealed, boardStreet: resultBoardStreet, counted: true,
        } : null,
      });
    }
  }, [phase, bots, playerChips, sng, levelId]); // eslint-disable-line react-hooks/exhaustive-deps

  // Your move (shown to the end-to-end tests).
  const heroTurnNow = () => STREETS.includes(phase) && bots.length > 0 && !botActing && !heroFolding && !handEnding
    && !heroFoldedRef.current && playerChips > 0 && !potWinAnim?.length && roundRef.current.pending.has(0);
  const heroTurn = heroTurnNow();

  // Read once, before the effect above clears it at the setup screen.
  const [resumeNote] = useState(() => (resumeOn() ? loadResume(RESUME_KEY) : null));
  const [resumeHand] = useState(() => (resumeOn() ? loadResume(HAND_KEY) : null));
  useEffect(() => {
    // Just after mounting: React's development double mount runs this twice in a
    // row, and only one table may be dealt.
    const r = resumeNote;
    const timer = setTimeout(() => {
      // Only a table that can come back takes the seat (resumeTable checks the rest).
      if (r && typeof r === 'object' && Array.isArray(r.bots) && r.bots.length && !(r.mode === 'sng' && r.sng?.finish)) {
        takeSeat(() => resumeTable(r), { waitMs: 2000 });
      }
    }, 0);
    return () => clearTimeout(timer);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Returns true when the table is back (it holds the seat), false otherwise.
  const resumeTable = (r) => {
    if (!r || typeof r !== 'object') return false;
    const L = levelById(r.levelId);
    if (L.id !== r.levelId) return false;
    const kind = r.kind === 'hand' ? 'hand' : 'between';
    let savedBots = r.bots;
    if (!Array.isArray(savedBots) || !savedBots.length) return false;
    const seat = (b) => {
      const base = makeBot(Number(b.id) || 0, L.id);
      const ok = b && typeof b === 'object';
      return {
        ...base,
        ...(ok ? b : {}),
        id: base.id,
        style: base.style,
        brain: ok && b.brain && typeof b.brain === 'object' && b.brain.traits ? b.brain : base.brain,
        chips: Math.max(0, Math.floor(Number(b?.chips)) || 0),
      };
    };
    const sng = r.mode === 'sng' ? r.sng : null;
    if (r.mode === 'sng' && (!sng || typeof sng !== 'object' || sng.finish || !Number.isFinite(sng.handsPlayed))) return false;
    const bank = loadBotChips().player;

    // The table itself: level, button, what the bots have learned, the tournament.
    setLevelId(L.id);
    lastSeatsRef.current = r.seats && Array.isArray(r.seats.ids) ? r.seats : null;
    dealerIdxRef.current = Number(r.dealerIdx) || 0;
    handNumRef.current = Number(r.handNum) || 0;
    readsRef.current = r.reads && typeof r.reads === 'object' && r.reads.players ? r.reads : createReads();
    // Between hands your stack is the share the note kept (none at a Sit & Go:
    // its stacks are tournament chips).
    tableShareRef.current = sng ? 0 : noteShare(r, bank);
    setTableMode(sng ? 'sng' : 'cash');
    setLastSession(null);
    if (sng) { sngRef.current = sng; setSng(sng); sessionRef.current = null; }
    else {
      const sess = r.session && typeof r.session === 'object' && Number.isFinite(r.session.startStack) ? r.session : null;
      sessionRef.current = sess;
    }
    const startSession = (stack) => {
      if (!sng && !sessionRef.current) sessionRef.current = { startStack: stack, buyIn: stack, hands: 0, biggestWin: 0, mistakes: 0 };
    };

    if (kind === 'hand') {
      const h = checkHandNote(resumeHand, { handNum: handNumRef.current, mode: sng ? 'sng' : 'cash', botIds: savedBots.map(b => b.id) });
      const behind = h ? (h.ended ? h.ended.heroChips : h.playerChips) : 0;
      if (h && (sng || bank >= behind)) {
        // Your stack is the hand's (the chips you still have behind); the rest of
        // the bank is the reserve.
        if (!sng) tableShareRef.current = behind;
        startSession(h.ended ? h.ended.startChips : h.handStartChips);
        restoreHand(h, L.id);
        return true;
      }
      // No usable hand note: the next hand is dealt. The bots get back what they
      // had at the deal; your chips in that pot stay there (a fold).
      savedBots = savedBots.map(b => ({ ...b, chips: Number.isFinite(b?.handStartChips) ? b.handStartChips : b?.chips }));
    }

    // Between hands. A pot still moving when the page went is settled first.
    let t = sng;
    let hero = Math.floor(Number(r.heroChips)) || 0;
    let tableBots = savedBots.map(seat);
    if (kind === 'between' && r.settle && Number(r.settle.handNum) === handNumRef.current) {
      if (sng) {
        t = afterHand(sng, {
          hero: { startChips: Number(r.settle.heroStart) || hero, chips: hero },
          bots: tableBots.map(b => ({ id: b.id, name: b.name, startChips: b.handStartChips ?? b.chips, chips: b.chips })),
        });
        sngRef.current = t;
        setSng(t);
        if (t.finish) { payOutSng(t); setPhase('gameover'); return false; }
      } else if (tableShareRef.current !== hero) {
        commitShare(hero); // the bank now holds reserve + the hand's result
      }
    }
    const showResult = (stack) => {
      const sh = kind === 'between' ? r.show : null;
      if (!sh || !sh.result || typeof sh.result.message !== 'string') return false;
      startSession(stack);
      countedRef.current = !!sh.counted;
      setBots(savedBots.map(seat));
      setPlayerChips(stack);
      setPlayerHoleCards(Array.isArray(sh.hole) ? sh.hole : []);
      setFullBoard(Array.isArray(sh.board) ? sh.board : []);
      setRevealed(!!sh.revealed);
      setResultBoardStreet(STREETS.includes(sh.boardStreet) ? sh.boardStreet : 'river');
      setPot(0); setStreetPot(0); setTableBet(0); setPlayerStreetBet(0);
      setResult(sh.result);
      setChipFlash(null); setWinBanner(null); setHandEnding(false); setHeroFolding(false); setWatching(false);
      heroFoldedRef.current = false;
      setPhase('result');
      return true;
    };
    if (t) {
      if (hero > 0 && showResult(hero)) return true;
      if (hero <= 0) {
        // All your chips were in the hand you left: you're out, in the worst place open.
        const done = leaveSitAndGo(t);
        sngRef.current = done;
        payOutSng(done);
        setSng(done);
        setPhase('gameover');
        return false; // paid out: the seat is free
      }
      tableBots = tableBots.filter(b => b.chips > 0);
      if (!tableBots.length) return false;
      setBots(tableBots);
      dealHand(tableBots, hero, blindsAt(t.handsPlayed, t.speedId));
      return true;
    }
    // Cash table: your stack is the table's share of the bank.
    const stack = tableShareRef.current;
    if (showResult(Math.max(0, stack))) return true;
    tableBots = tableBots.filter(b => b.chips > 0); // busted bots leave, as between hands
    if (!tableBots.length) return false;
    if (stack <= 0 && hero <= 0) {
      // You had busted: back at the table with the buy-back offer open.
      startSession(0);
      setBots(tableBots);
      setPlayerChips(0);
      setPlayerHoleCards([]); setFullBoard([]); setPot(0); setStreetPot(0); setTableBet(0); setPlayerStreetBet(0);
      setPhase('busted');
      return true;
    }
    if (stack < L.bb) return false; // nothing left to play with: the setup screen
    startSession(stack);
    setBots(tableBots);
    dealHand(tableBots, stack, { sb: L.sb, bb: L.bb });
    return true;
  };

  // Put the hand from a hand note back on the table (checkHandNote has checked it).
  // levelId: the table's level (its state isn't drawn yet when this runs).
  const restoreHand = (h, levelId) => {
    handGenRef.current += 1;
    pendingSaveRef.current = null;
    endingChipsRef.current = null;
    pendingSngSettleRef.current = null;
    setHandEnding(false); setBotRevealStep(null);
    setShowRaiseMenu(false); setWinBanner(null); setChipFlash(null);
    setOutgoingBets(null); setBotBetAnim(null); setPlayerBetAnim(null); setPotWinAnim(null);
    setPreAction(null); setPreActionCallCost(0); setPreActionTableBet(0);
    setDealKey(k => k + 1);

    if (h.ended) {
      // Decided before the reload: pay it, save it once, show it, then deal on.
      const e = h.ended;
      heroFoldedRef.current = false;
      setWatching(false); setHeroFolding(false); setBotActing(false);
      handStartChipsRef.current = e.startChips;
      handRecordRef.current = null;
      writeHandNote(null);
      if (sngRef.current) settleSngHand(e.heroChips, e.startChips, e.bots);
      else commitShare(e.heroChips);
      if (e.record) { try { saveHandToHistory(e.record); recordPlayerHand('bots', botsHandSummary(e.record)); recordResultHand('bots', e.record); } catch {} }
      setBots(e.bots.map(b => ({ ...b, streetBet: 0 })));
      setPlayerChips(e.heroChips);
      setPlayerHoleCards(e.playerHoleCards);
      setFullBoard(e.board);
      setPot(0); setStreetPot(0); setTableBet(0); setPlayerStreetBet(0);
      setRevealed(e.revealed);
      setResultBoardStreet(e.resultBoardStreet || 'river');
      setResult(e.result);
      setPhase('result');
      return;
    }

    // Opening the page cleared the note (the setup screen shows first): keep it,
    // so another reload before your next move still finds this hand.
    writeHandNote(h);
    // You had folded: the bots finish the hand (their play-out carries on).
    heroFoldedRef.current = !!h.folded;
    setWatching(!!h.folded);
    setHeroFolding(!!h.folded);
    handStartChipsRef.current = h.handStartChips;
    currentDealerIdxRef.current = Number(h.dealerIdx) || 0;
    playerPositionRef.current = h.playerPosition;
    handRecordRef.current = h.record && Array.isArray(h.record.actions) ? h.record : null;
    if (h.reads && typeof h.reads === 'object' && h.reads.players) readsRef.current = h.reads;
    // And the table's note beside it.
    writeNote({ kind: 'hand', levelId, bots: packBots(h.bots), heroChips: h.playerChips });
    roundRef.current = roundFromNote(h.round);
    setStreetLastRaise(roundRef.current.lastRaise);
    setHeroCallOnly(roundRef.current.callOnly.has(0));
    setStreetRaiseCount(roundRef.current.raiseCount);
    setBots(h.bots);
    setPlayerChips(h.playerChips);
    setPlayerHoleCards(h.playerHoleCards);
    setFullBoard(h.fullBoard);
    setPot(h.pot); setStreetPot(h.streetPot); setTableBet(h.tableBet); setPlayerStreetBet(h.playerStreetBet);
    setPlayerActedThisStreet(h.playerActedThisStreet);
    setRaiseLocked(h.raiseLocked);
    setLastActions(h.lastActions || {});
    setRevealed(false);
    setResultBoardStreet('river');
    setResult(null);
    setPhase(h.phase);
    // The betting on this street was already over: carry on from there once the
    // table is drawn. Held as "bots acting" so the all-in run-out waits for it.
    setBotActing(!!h.then);
    if (h.then) setResumeThen(h.then);
  };
  const [resumeThen, setResumeThen] = useState(null);
  useEffect(() => {
    if (!resumeThen) return;
    const t = resumeThen;
    setResumeThen(null);
    setBotActing(false);
    if (t.kind === 'end') doEndHand(false, t.pot, t.playerChips, t.bots, fullBoard, playerHoleCards, t.playerBet, t.endStreet || phase);
    else if (t.kind === 'watch') continueWatching(t.streetIdx, t.pot, t.bots, t.playerBet, t.playerChips, fullBoard);
    else advanceToStreet(t.streetIdx, t.pot, t.playerChips, t.bots, fullBoard, t.playerBet);
  }, [resumeThen]); // eslint-disable-line react-hooks/exhaustive-deps

  // ── Navigation helpers ────────────────────────────────────────────────────────

  // keepSeat: straight on to another table (Play again), so the seat isn't let go.
  const returnToSetup = ({ keepSeat = false } = {}) => {
    const total = loadBotChips().player;
    setFullSetup(!quickSeatFirst());
    setPlayerChips(total);
    // After a losing session the bank may no longer cover this level: step down.
    chooseLevel(playableLevelId(levelId, total), total);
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
    // Off the table: the stack is all bank again, and the seat is free.
    tableShareRef.current   = 0;
    if (keepSeat !== true) releaseSeat();
    dealerIdxRef.current    = 0;
    lastSeatsRef.current    = null;
    handGenRef.current += 1;
    heroFoldedRef.current = false;
    setWatching(false);
    setHeroFolding(false);
    setHandEnding(false);
    setSngNote(null);
    writeHandNote(null);
    setPhase('setup');
  };

  // Leaving the table while a hand is still on: the player's part of it is
  // over when they have folded or the hand is ending, so keep it in the history,
  // the profile stats and this sitting's count (it used to vanish).
  const saveHandOnLeave = () => {
    const sess = sessionRef.current;
    const countHand = (net) => {
      if (!sess) return;
      sess.hands += 1;
      if (net > sess.biggestWin) sess.biggestWin = net;
    };
    if (handEnding && pendingSaveRef.current) {
      const save = pendingSaveRef.current;
      pendingSaveRef.current = null;
      save();
      if (endingChipsRef.current != null) countHand(endingChipsRef.current - (handStartChipsRef.current ?? endingChipsRef.current));
      return;
    }
    const hRec = handRecordRef.current;
    if (!hRec) return;
    // Standing up while still in the hand folds it (the chips you put in stay in
    // the pot): record that fold, then save the hand like any other fold.
    const leftLive = !heroFoldedRef.current;
    if (leftLive && !STREETS.includes(phase)) return;
    try {
      if (leftLive) recordAction(hRec, { actor: 'player', action: 'fold', amount: 0, street: phase });
      const net = playerChips - (handStartChipsRef.current ?? playerChips);
      finalizeHandRecord(hRec, {
        pot, won: false,
        message: leftLive ? 'You left the table mid-hand (a fold).' : 'You folded and left before the hand finished.',
        playerNet: net, handName: null, revealedBots: [],
        board: getBoardAtStreet(fullBoard, phase),
        endStacks: { player: playerChips, bots: [] },
      });
      // Bots still in when the player left have no final stack yet: show only the
      // seats whose part of the hand is settled.
      hRec.players = (hRec.players || []).filter(p => p.id === 'player' || p.foldedOn);
      saveHandToHistory(hRec);
      recordPlayerHand('bots', botsHandSummary(hRec)); recordResultHand('bots', hRec);
      handRecordRef.current = null;
      countHand(net);
    } catch {}
  };

  const handleLeave = () => {
    saveHandOnLeave();
    if (sngRef.current) {
      // Leaving a Sit & Go: a hand still settling counts first; then you finish
      // in the worst place still open (and collect it if it pays).
      if (handEnding) pendingSngSettleRef.current?.();
      pendingSngSettleRef.current = null;
      endingChipsRef.current = null;
      let t = sngRef.current;
      if (!t.finish) { t = leaveSitAndGo(t); sngRef.current = t; payOutSng(t); }
      returnToSetup();
      setSng(t);
      setPhase('gameover');
      return;
    }
    // Leaving while a finished hand's pot is still moving: bank what the hand paid out.
    const tableChips = handEnding && endingChipsRef.current != null ? endingChipsRef.current : playerChips;
    endingChipsRef.current = null;
    commitShare(tableChips);
    const sess = sessionRef.current;
    if (sess && sess.hands > 0) {
      setLastSession({ ...sess, net: tableChips - sess.startStack, bots: bots.length });
    }
    sessionRef.current = null;
    returnToSetup();
  };

  // Another tab took this table over (Play here instead): stand up here as Stand
  // Up does, without asking (the stack goes to the bank; a Sit & Go finishes in
  // the worst place still open), and say where the table went.
  seatLostRef.current = () => {
    setConfirmLeave(false);
    const wasSng = !!sngRef.current && !sngRef.current.finish;
    setSeatNote(wasSng ? 'movedSng' : 'moved');
    if (phaseRef.current === 'setup') return;
    handleLeave();
    if (wasSng) { exitSng(); setPhase('setup'); }
  };
  // A cloud save loaded in another tab replaced the bank this table was seated
  // from: close it without writing anything to the new bank.
  dropTableRef.current = () => {
    setConfirmLeave(false);
    tableShareRef.current = 0;
    sessionRef.current = null;
    handRecordRef.current = null;
    pendingSaveRef.current = null;
    pendingSngSettleRef.current = null;
    endingChipsRef.current = null;
    clearBotsResume();
    exitSng();
    returnToSetup();
    setSeatNote('replaced');
  };

  // ── Action handlers ───────────────────────────────────────────────────────────

  // Your decision graded by the spot advisor (the same one the Trainer and the
  // Review tab use) from the hand so far: everyone's starting stack and seat,
  // every move before this one and the board. The rules of thumb (evaluateDecision
  // with ctx) only if the advisor can't read the hand.
  const gradeHeroMove = (street, action, board, raiseTo, ctx) => {
    let adv = null;
    try {
      const rec = handRecordRef.current;
      const st = rec?.startingStacks;
      if (rec && st) {
        const players = [{ id: 'player', position: playerPositionRef.current, start: st.player },
          ...(st.bots || []).map(b => ({ id: String(b.id), position: b.position, start: b.chips }))];
        const setup = handToSpot({ players, actions: rec.actions, blinds: rec.blinds, playerHoleCards: rec.playerHoleCards, board: [], botHoleCards: {} });
        if (setup) adv = adviseMove({ ...setup, board: [0, 1, 2, 3, 4].map(i => board[i] ?? null), oppCards: {} }, action, { raiseToChips: raiseTo, bigBlind });
      }
    } catch { adv = null; }
    return adv ?? evaluateDecision(street, action, playerHoleCards, board, playerPositionRef.current, ctx);
  };

  const handleAction = (action) => {
    // BUG E FIX: heroFolding=true means the fold animation is in flight; ignore extra clicks.
    if (phase === 'result' || phase === 'busted' || botActing || !!potWinAnim?.length || heroFolding || handEnding) return;
    // A queued "check/call" with nothing to call is a check (it was recorded as nothing).
    if (action === 'call' && toCall === 0) action = 'check';
    const streetIdx = STREETS.indexOf(phase);
    let newPlayerChips = playerChips;
    let newPot         = pot;
    let currentBots    = bots;
    let newPlayerStreetBet = playerStreetBet; // bumped below for 'call'; unchanged for 'check'/'fold'

    const _actionBoard = getBoardAtStreet(fullBoard, phase);
    // Graded on what the call really costs (capped at your stack) and the pot
    // you can win with it (bets above your all-in aren't in it).
    const _gradeCtx    = {
      pot: winnablePot(pot, playerStreetBet, playerChips, bots.filter(b => !b.folded).map(b => b.streetBet || 0)),
      toCall, tableBet, stack: playerChips + playerStreetBet, bigBlind,
      // What the table allows: no raise advice when raising is locked, and no
      // talk of later streets when the call is your last decision.
      canRaise: !isRaiseLocked,
      raiseBlock: !raiseLocked && !allBotsAllIn && !heroCallOnly && playerChips > toCall && streetRaiseCount >= STREET_RAISE_CAP ? 'cap' : undefined,
      callEndsBetting: toCall > 0 && (playerChips <= toCall || allBotsAllIn),
      opponents: activeBots.filter(b => b.holeCards?.length).length,
    };
    const _facing      = toCall > 0;

    if (action === 'fold') {
      try {
        let _grade = null;
        try {
          const _r = gradeHeroMove(phase, 'fold', _actionBoard, 0, _gradeCtx);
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
        }, {
          // A reload carries on with the play-out: your chips in the pot stay there.
          over: { bots: r.bots, pot: newPot + r.potAdded, playerActedThisStreet: true },
          then: { kind: 'watch', streetIdx, pot: newPot + r.potAdded, playerChips: newPlayerChips, bots: r.bots, playerBet: playerStreetBet },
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
          const _r = gradeHeroMove(phase, 'call', _actionBoard, 0, _gradeCtx);
          _grade = { verdict: _r.rating.tier, evDelta: _r.evDelta, correctActions: _r.correctActions, isCorrect: _r.isCorrect, why: _r.shortFeedback ?? null, sizing: _r.sizing ?? null, facingBet: _facing };
          if (_grade.verdict === 'mistake' && sessionRef.current) sessionRef.current.mistakes += 1;
        } catch {}
        recordAction(handRecordRef.current, { actor: 'player', action: 'call', amount: actual, street: phase, grade: _grade });
      } catch {}

      // A short all-in call refunds nothing yet: bots seated after the player may
      // still call the full bet. Whatever stays uncalled once the round closes goes
      // back below (refundUncalled), and the side pots settle the rest.
    }

    if (action === 'check') {
      try {
        let _grade = null;
        try {
          const _r = gradeHeroMove(phase, 'check', _actionBoard, 0, _gradeCtx);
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
    // The pot on screen counts the call straight away (it waited for the bots before).
    setPot(newPot);
    setStreetRaiseCount(r.raiseCount);

    const actedOver = {
      playerChips: newPlayerChips, playerStreetBet: newPlayerStreetBet, playerActedThisStreet: true,
      bots: r.bots, pot: newPot + r.potAdded, tableBet: r.tableBet,
    };
    if (r.heroToAct) {
      animateEvents(currentBots, r.events, () => {
        setPot(newPot + r.potAdded);
        setTableBet(r.tableBet);
      }, { over: actedOver, then: null });
      return;
    }

    const isLast      = streetIdx === STREETS.length - 1;
    const activeAfter = r.bots.filter(b => !b.folded);
    // The round is over: the part of the top bet nobody matched (e.g. above a
    // short all-in call) goes back to the bot that bet it.
    let closedBots = r.bots;
    let refunded   = 0;
    const uncalled = uncalledTopBet([newPlayerStreetBet, ...r.bots.map(b => b.streetBet || 0)]);
    if (uncalled && uncalled.seat > 0 && !r.bots[uncalled.seat - 1].folded) {
      refunded = uncalled.amount;
      closedBots = r.bots.map((b, i) => i === uncalled.seat - 1
        ? { ...b, chips: b.chips + refunded, streetBet: (b.streetBet || 0) - refunded } : b);
    }
    const closed = { pot: newPot + r.potAdded - refunded, playerChips: newPlayerChips, bots: closedBots, playerBet: newPlayerStreetBet };
    animateEvents(currentBots, r.events, () => {
      const potNow = newPot + r.potAdded - refunded;
      if (isLast || activeAfter.length === 0) {
        doEndHand(false, potNow, newPlayerChips, closedBots, fullBoard, playerHoleCards, newPlayerStreetBet);
      } else {
        advanceToStreet(streetIdx + 1, potNow, newPlayerChips, closedBots, fullBoard, newPlayerStreetBet);
      }
    }, {
      over: actedOver,
      then: (isLast || activeAfter.length === 0) ? { kind: 'end', ...closed } : { kind: 'advance', streetIdx: streetIdx + 1, ...closed },
    });
  };

  const handleRaise = (raiseTotal) => {
    // BUG E FIX: heroFolding guard (consistent with handleAction).
    if (botActing || !!potWinAnim?.length || heroFolding || handEnding) return;
    // A "raise" that doesn't go above the current bet (a stack that only covers the
    // call) is a call: it must not re-open the betting.
    if (raiseTotal <= tableBet) { setShowRaiseMenu(false); handleAction('call'); return; }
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
        const _r = gradeHeroMove(phase, 'raise', board, raiseTotal, { pot, toCall: currentToCall, tableBet, raiseTo: raiseTotal, stack: playerChips + playerStreetBet, bigBlind, canRaise: true });
        _grade = { verdict: _r.rating.tier, evDelta: _r.evDelta, correctActions: _r.correctActions, isCorrect: _r.isCorrect, why: _r.shortFeedback ?? null, sizing: _r.sizing ?? null, facingBet: _facing };
          if (_grade.verdict === 'mistake' && sessionRef.current) sessionRef.current.mistakes += 1;
      } catch {}
      recordAction(handRecordRef.current, { actor: 'player', action: playerRaiseAction, amount: extra, street: phase, grade: _grade });
    } catch {}
    // The raise re-opens the action for every live bot with chips. Walk the seats
    // from the one after the player; a bot re-raise puts the player back in
    // pending, and the walk stops there for the player's answer.
    // A full raise re-opens every bot; a short all-in only asks them to call the
    // extra, and bots that already acted can't raise again (afterHeroRaise).
    const liveSeats = [];
    bots.forEach((b, i) => { if (!b.folded && b.chips > 0) liveSeats.push(i + 1); });
    const reopened = afterHeroRaise({
      raiseTo: raiseTotal, tableBet, lastRaise: Math.max(roundRef.current.lastRaise || 0, bigBlind),
      pending: roundRef.current.pending, liveSeats, callOnly: roundRef.current.callOnly,
    });
    const r = walkBots({
      street: phase, board, bots, startSeat: 1, pending: reopened.pending, tableBet: raiseTotal,
      raiseCount: roundRef.current.raiseCount + 1, pot: runningPot,
      heroCanAct: finalPlayerChips > 0, respondingToPlayerRaise: true,
      lastRaise: reopened.lastRaise, callOnly: reopened.callOnly,
    });
    const updatedBots       = r.bots;
    const effectiveTableBet = r.tableBet;
    const raiseCount        = r.raiseCount;
    // The pot on screen counts the raise straight away (the bots' answers add theirs as they play).
    setPot(runningPot);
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
      }, {
        over: {
          playerStreetBet: raiseTotal, tableBet: effectiveTableBet, playerChips: finalPlayerChips,
          pot: runningPot, bots: updatedBots, playerActedThisStreet: true,
        },
        then: null,
      });
      return;
    }

    // No re-raise: existing advance-to-street / end-hand path.
    // Refund the uncalled part of the raise: whatever is above the largest bet any
    // bot made this street. Folded bots count too, since their chips stay in the
    // pot (refunding down to a short all-in below a folded caller's bet lost chips).
    const activeBots = updatedBots.filter(b => !b.folded);
    // A bot's bet over your all-in raise that nobody else matched goes back to it.
    let closedBots = updatedBots;
    if (activeBots.length > 0) {
      const refund = uncalledExcess(raiseTotal, updatedBots.map(b => b.streetBet));
      if (refund > 0) {
        finalPlayerChips += refund;
        runningPot       -= refund;
      } else {
        const back = refundBotUncalled(raiseTotal, updatedBots);
        closedBots  = back.bots;
        runningPot -= back.refunded;
      }
    }

    const finalPot    = runningPot;
    const streetIdx   = STREETS.indexOf(phase);
    const isLast      = streetIdx === STREETS.length - 1;
    const stillActive = updatedBots.filter(b => !b.folded);

    setTableBet(raiseTotal);
    setPlayerChips(finalPlayerChips);

    const closed = { pot: finalPot, playerChips: finalPlayerChips, bots: closedBots, playerBet: raiseTotal };
    animateEvents(bots, r.events, () => {
      if (isLast || stillActive.length === 0) {
        doEndHand(false, finalPot, finalPlayerChips, closedBots, fullBoard, playerHoleCards, raiseTotal);
      } else {
        captureOutgoingBets(closedBots, raiseTotal);
        beginStreet(streetIdx + 1, finalPot, finalPlayerChips, closedBots, fullBoard);
      }
    }, {
      over: {
        playerStreetBet: raiseTotal, tableBet: raiseTotal, playerChips: finalPlayerChips,
        pot: finalPot, bots: closedBots, playerActedThisStreet: true,
      },
      then: (isLast || stillActive.length === 0) ? { kind: 'end', ...closed } : { kind: 'advance', streetIdx: streetIdx + 1, ...closed },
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
      reserve: reserveNow(),
      toCall: callCost(tableBet, playerStreetBet, playerChips).toCall,
      owedToCall: Math.max(0, tableBet - playerStreetBet),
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
      bigBlind,
      sng: sng ? { handsPlayed: sng.handsPlayed, remaining: sng.remaining, finish: sng.finish, entry: sng.entry, prizes: sng.prizes } : null,
      hole: JSON.stringify(playerHoleCards), board: JSON.stringify(fullBoard), handNum: handNumRef.current,
      botHoles: JSON.stringify(bots.map(b => b.holeCards)), heroTurn,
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

  const pickMode = (m) => { setTableMode(m); savePref('poker-trainer-botMode', m); };
  // The Trainer lobby's Bots table or Sit & Go banner: show that setup, unless
  // a table is already being played.
  useEffect(() => {
    if (modeRequest && phase === 'setup' && (modeRequest.mode === 'sng' || modeRequest.mode === 'cash')) setTableMode(modeRequest.mode);
  }, [modeRequest?.at]); // eslint-disable-line react-hooks/exhaustive-deps

  // Your Bots table is open in another tab of this browser (one per browser).
  if (phase === 'setup' && seatNote === 'elsewhere') {
    return (
      <div data-testid="seat-elsewhere" className="text-center space-y-5 py-10 desk-narrow">
        <div className="text-4xl" aria-hidden="true">🪑</div>
        <div>
          <h2 className="text-xl font-bold text-white">This table is open in another tab</h2>
          <p className="text-sm text-gray-400 mt-2">
            You can sit at one Bots table at a time in this browser, so your chips only count once.
            Play there, or close the table there and play here.
          </p>
          {elsewhereMode === 'sng' && (
            <p data-testid="seat-elsewhere-sng" className="text-sm mt-2" style={{ color: '#f0a500' }}>
              Playing here ends the Sit & Go open there: you finish in the worst place left.
            </p>
          )}
        </div>
        <button
          data-testid="seat-play-here"
          onClick={playHereInstead}
          className="text-white font-bold py-4 px-10 text-base transition-all duration-150 active:scale-95"
          style={{ background: '#e0312b', borderRadius: 9999 }}
        >
          Play here instead
        </button>
      </div>
    );
  }

  // Why this tab is back at the setup screen, when it wasn't you.
  const seatBanner = (seatNote === 'moved' || seatNote === 'movedSng' || seatNote === 'replaced') && (
    <div data-testid="seat-note" role="status" className="rounded-2xl border px-4 py-3 flex items-start justify-between gap-2"
      style={{ background: '#121215', borderColor: 'rgba(240,165,0,0.3)' }}>
      <p className="text-sm text-gray-300">
        {seatNote === 'moved'
          ? 'You sat down in another tab, so you stood up here. Your chips from this table are in your bank.'
          : seatNote === 'movedSng'
            ? 'You sat down in another tab, so your Sit & Go here ended (you finished in the worst place left).'
            : 'Your cloud save replaced the chips on this device, so your table here closed.'}
      </p>
      <button
        onClick={() => setSeatNote(null)}
        aria-label="Dismiss"
        className="w-11 h-11 -mr-2 -my-2 shrink-0 flex items-center justify-center rounded-full text-gray-400 hover:text-white hover:bg-white/10"
      >✕</button>
    </div>
  );

  if (phase === 'setup' && tableMode === 'sng') {
    return (
      <div className="space-y-4 py-4 has-start-bar">
        {seatBanner}
        <HandHistoryPanel open={showHistory} onClose={() => setShowHistory(false)} />
        <TableModeSwitch mode={tableMode} onChange={pickMode} />

        <SitAndGoSetup
          bank={playerChips}
          levelId={level.id}
          onPickLevel={(id) => { chooseLevel(id, playerChips); savePref('poker-trainer-botLevel', id); }}
          botCount={botCount}
          onBotCount={(n) => { setBotCount(n); savePref('poker-trainer-botCount', String(n)); }}
          speedId={sngSpeed}
          onSpeed={(id) => { setSngSpeed(id); savePref('poker-trainer-sngSpeed', id); }}
          results={sngResults}
          onStart={startSng}
          onHistory={() => setShowHistory(true)}
        />
      </div>
    );
  }

  if (phase === 'setup') {
    const savedChips   = playerChips;
    // The most you can bring: the table maximum, or the whole bank when that's less.
    const buyInTop     = Math.min(savedChips, TABLE_MAX);
    const clampedBuyIn = Math.max(TABLE_MIN, Math.min(buyIn, buyInTop));
    const reserve      = savedChips - clampedBuyIn;
    const canPlay      = savedChips >= TABLE_MIN;
    // Sit down at the table chosen above (Start Playing, or Play now).
    // The buy-in comes from the bank as saved now (another tab may have spent
    // some of it since this screen drew); the bank itself doesn't change.
    const startCash = () => takeSeat(() => {
      const bank = loadBotChips().player;
      if (bank < TABLE_MIN) { setPlayerChips(bank); return false; }
      const amount = Math.max(TABLE_MIN, Math.min(buyIn, bank, TABLE_MAX));
      tableShareRef.current = amount;
      handNumRef.current = 0; // hand numbers start again at 1: the history groups each sitting by them
      sessionRef.current = { startStack: amount, buyIn: amount, hands: 0, biggestWin: 0, mistakes: 0 };
      setLastSession(null);
      const initialBots = Array.from({ length: botCount }, (_, i) => makeBot(i, level.id));
      readsRef.current = createReads(); // a new table hasn't seen anyone play yet
      setBots(initialBots);
      dealHand(initialBots, amount);
      savePref('poker-trainer-botsPlayed', '1');
      return true;
    });
    const quickSeat = !fullSetup && canPlay;

    return (
      <div className="space-y-6 py-4 has-start-bar">
        {seatBanner}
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
                <p className="text-[10px] text-gray-400">{lastSession.hands === 1 ? 'hand' : 'hands'}</p>
              </div>
              <div className="rounded-xl py-2" style={{ background: 'rgba(255,255,255,0.04)' }}>
                <p className="text-base font-bold text-white tabular-nums">{lastSession.biggestWin > 0 ? fmt(lastSession.biggestWin) : '—'}</p>
                <p className="text-[10px] text-gray-400">biggest win</p>
              </div>
              <div className="rounded-xl py-2" style={{ background: 'rgba(255,255,255,0.04)' }}>
                <p className="text-base font-bold tabular-nums" style={{ color: lastSession.mistakes ? '#fca5a5' : '#fff' }}>{lastSession.mistakes}</p>
                <p className="text-[10px] text-gray-400">{lastSession.mistakes === 1 ? 'mistake' : 'mistakes'}</p>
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
        <TableModeSwitch mode={tableMode} onChange={pickMode} />

        <div className="text-left">
          <h2 className="lobby-title">Bot Practice</h2>
          <p className="text-sm mt-1" style={{ color: 'var(--lobby-muted)' }}>
            Casual play with no coaching, just poker. <SetupHistoryLink onClick={() => setShowHistory(true)} />
          </p>
        </div>

        {/* Play now: your last table in one tap (like a lobby's quick seat). */}
        {quickSeat && (
          <section data-testid="quick-seat" className="lobby-panel p-5 space-y-4 desk-narrow">
            <p className="text-[13px]" style={{ color: 'var(--lobby-muted)' }}>Your table</p>
            <div className="flex items-center gap-3">
              <LevelChip rim={level.chip.rim} ins={level.chip.ins} label={shortChips(TABLE_MIN)} />
              <div className="min-w-0">
                <p className="font-bold text-white">{level.name}</p>
                <p className="text-xs text-gray-400" data-testid="quick-seat-detail">
                  {botCount} {botCount === 1 ? 'bot' : 'bots'} · blinds {smallBlind.toLocaleString()}/{bigBlind.toLocaleString()} · buy-in {clampedBuyIn.toLocaleString()} ({Math.round(clampedBuyIn / bigBlind)} BB)
                </p>
              </div>
            </div>
            <button
              data-testid="play-now"
              onClick={startCash}
              className="w-full text-white font-bold py-4 text-base transition-all duration-150 active:scale-95"
              style={{ background: '#e0312b', borderRadius: 9999 }}
            >
              Play now
            </button>
            <button
              data-testid="change-table"
              onClick={() => setFullSetup(true)}
              className="lobby-btn-outline w-full py-2.5 text-sm"
            >
              Change table
            </button>
          </section>
        )}

        {/* On a computer the levels and the rest of the setup sit side by side (.desk-cols). */}
        {!quickSeat && <div className="space-y-6 desk-cols">
        {/* Table level: tougher bots at higher blinds. A level opens once the
            bank covers its minimum buy-in (100 big blinds). */}
        <LevelPicker
          levelId={level.id}
          bank={savedChips}
          onPick={(id) => { chooseLevel(id, savedChips); savePref('poker-trainer-botLevel', id); }}
        />

        <div className="space-y-6">
        <div className="lobby-panel p-5 space-y-4">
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

          <p className="text-[10px] text-gray-400 text-center">Every bot has its own mix of habits and moods. Watch how they play.</p>
        </div>

        {/* Buy-in selector */}
        <div className="lobby-panel p-4 space-y-3">
          <div className="flex justify-between items-center">
            <span className="text-[10px] uppercase tracking-widest text-gray-500">Chip Bank</span>
            <span className="font-bold font-mono" style={{ color: '#f0a500', fontSize: 13 }}>
              {savedChips.toLocaleString()}
            </span>
          </div>

          <div className="space-y-3">
            <p className="text-[10px] uppercase tracking-widest text-gray-500">
              Buy In <span data-testid="buyin-range" className="text-gray-500 normal-case tracking-normal">
                · {Number.isFinite(TABLE_MAX)
                  ? `${TABLE_MIN.toLocaleString()} to ${TABLE_MAX.toLocaleString()} (100–500 BB)`
                  : `min ${TABLE_MIN.toLocaleString()} (100 BB)`}
              </span>
            </p>
            {canPlay ? (
              <>
                {/* Quick picks in big blinds — 100 BB is a normal stack; the
                    whole bank is thousands of big blinds deep. */}
                <div className="grid grid-cols-4 gap-2" role="group" aria-label="Buy-in size">
                  {BUY_IN_PICKS.map(pick => {
                    const amount = pick === 'max' ? buyInTop : Math.min(pick * bigBlind, buyInTop);
                    const disabled = pick !== 'max' && pick * bigBlind > buyInTop;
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
                    const clamped = Math.max(TABLE_MIN, Math.min(n, buyInTop));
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
                    max={buyInTop}
                    step={500}
                    value={clampedBuyIn}
                    onChange={(e) => {
                      // A 100,000 step couldn't reach a bank like 1,014,000 (the
                      // thumb stopped at 1,000,000 while the text said 1,014,000).
                      // Fine steps, rounded to 10,000, with the very end snapping
                      // to the whole bank.
                      const raw = parseInt(e.target.value, 10);
                      const n = buyInTop - raw < 10_000 ? buyInTop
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
                      {Math.round(clampedBuyIn / bigBlind).toLocaleString()} big blinds · blinds {smallBlind.toLocaleString()}/{bigBlind.toLocaleString()}
                    </span>
                    <span>{buyInTop.toLocaleString()}</span>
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
              <span style={{ color: 'var(--lobby-muted)' }}>
                Reserve: {reserve.toLocaleString()}
              </span>
            </div>
          )}
        </div>

        {/* setup-start: pinned above the tab bar on phones (index.css), so Start
            is one tap away without scrolling past every level. */}
        <div className="text-center setup-start">
          <button
            disabled={!canPlay}
            onClick={startCash}
            className="w-full text-white font-bold py-4 text-base
              transition-all duration-150 active:scale-95 disabled:opacity-40 disabled:cursor-not-allowed"
            style={{
              background: '#e0312b',
              borderRadius: 9999
            }}
          >
            Start Playing
          </button>
        </div>
        </div>
        </div>}
      </div>
    );
  }

  // ── Render: Game Over ─────────────────────────────────────────────────────────

  if (phase === 'gameover' && sng?.finish) {
    return (
      <SitAndGoResult
        sng={sng}
        canPlayAgain={loadBotChips().player >= sng.entry && level.id === sng.levelId}
        onAgain={() => startSng(true)}
        onDone={() => { exitSng(); returnToSetup(); }}
      />
    );
  }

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
          // A cash table leaves the same way Stand Up does, so the sitting's
          // summary shows (the bank already holds the last hand's result).
          onClick={sng ? returnToSetup : handleLeave}
          className="text-white font-bold py-4 px-10 text-base
            transition-all duration-150 active:scale-95"
          style={{
            background: '#e0312b',
            borderRadius: 9999
          }}
        >
          Play Again
        </button>
      </div>
    );
  }

  // ── Render: Active Hand ───────────────────────────────────────────────────────

  const isResult = phase === 'result' || phase === 'busted';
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

  // Street label over the table level, then the active count, History and
  // Stand Up. The level sits under the street so the row fits a 380px phone.
  const topRow = (
      <div data-testid="table-top-row" className="flex justify-between items-center px-1 gap-2" style={{ minHeight: 20 }}>
        <div className="flex flex-col leading-tight min-w-0">
          <span data-testid="street-label" className="text-xs uppercase tracking-[0.2em] font-semibold whitespace-nowrap" style={{ color: 'rgba(240,165,0,0.7)', minHeight: 16 }}>
            {!isResult ? STREET_LABEL[phase] : ''}
          </span>
          <span className="text-[10px] text-gray-500 whitespace-nowrap flex items-center gap-1">
            <span aria-hidden="true" className="inline-block rounded-full" style={{ width: 7, height: 7, background: level.chip.rim, boxShadow: `0 0 0 1px ${level.chip.ins}` }} />
            {sng ? (
              // Sit & Go: this level's blinds and how many hands until they go up.
              // Short numbers ("1.5K/3K") so the row still fits a 360px phone at
              // the late levels; the title has them in full.
              <span data-testid="sng-blinds" title={`Sit & Go · ${level.name} bots · level ${sngBlinds.level} · blinds ${smallBlind.toLocaleString()}/${bigBlind.toLocaleString()}${sngBlinds.ante ? ` · ante ${sngBlinds.ante.toLocaleString()}` : ''}`}>
                Blinds {shortChips(smallBlind)}/{shortChips(bigBlind)}{sngBlinds.ante ? ` · ante ${shortChips(sngBlinds.ante)}` : ''} · {sng.finish ? `level ${sngBlinds.level}` : `up in ${sngBlinds.handsLeft}`}
              </span>
            ) : (
              <span data-testid="table-level" title={`${level.name} table · blinds ${smallBlind.toLocaleString()}/${bigBlind.toLocaleString()}`}>{level.name}</span>
            )}
          </span>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {sng ? (
            <span data-testid="sng-left" className="active-count text-[11px] text-gray-500 whitespace-nowrap">
              {sng.remaining} of {sng.players} left
            </span>
          ) : !isResult && (
            <span className="active-count bots-in-count text-[11px] text-gray-500 whitespace-nowrap">
              {/* Bots still in this hand (one with no cards was out of chips). */}
              {bots.filter(b => !b.folded && b.holeCards?.length).length}/{bots.length} bots in
            </span>
          )}
          <button
            data-testid="history-btn"
            onClick={() => setShowHistory(true)}
            className="text-xs font-semibold transition-colors flex items-center gap-1 px-3 rounded-lg border whitespace-nowrap"
            style={{ color: '#9ca3af', borderColor: '#2a2a32', background: 'transparent', minHeight: 40 }}
            onMouseEnter={e => { e.currentTarget.style.color = '#c6a128'; e.currentTarget.style.borderColor = 'rgba(198,161,40,0.4)'; }}
            onMouseLeave={e => { e.currentTarget.style.color = '#9ca3af'; e.currentTarget.style.borderColor = '#2a2a32'; }}
          >
            ≡ History
          </button>
          <button
            data-testid="stand-up-btn"
            onClick={() => (handLive || (sng && !sng.finish) ? setConfirmLeave(true) : handleLeave())}
            className="text-xs font-semibold transition-colors flex items-center gap-1 px-3 rounded-lg border whitespace-nowrap"
            style={{ color: '#9ca3af', borderColor: '#2a2a32', background: 'transparent', minHeight: 40 }}
            onMouseEnter={e => { e.currentTarget.style.color = '#ff7070'; e.currentTarget.style.borderColor = 'rgba(224,48,48,0.4)'; }}
            onMouseLeave={e => { e.currentTarget.style.color = '#9ca3af'; e.currentTarget.style.borderColor = '#2a2a32'; }}
          >
            {sng ? '↩ Leave' : '↩ Stand Up'}
          </button>
        </div>
      </div>
  );

  const tableArea = (
      <>
      {/* Oval table — every bot seat and bet-chip pile is a child of PokerTable,
          positioned from seatLayout (src/ui/seatLayout.js): seats sit around the
          rail, chips on the same ray inside the felt. The outer div is the full
          column width (measured for the fit); its padding reserves the room the
          seats need above and below the table so nothing runs into the header or
          the player's own seat. */}
      <div ref={tableAreaRef} data-fit={`${room.width}x${room.availH} you ${room.heroH}/${room.heroHalfW}: ${seatLayout.tableW}x${seatLayout.tableH} ${seatLayout.variants.join(',')} spread ${seatLayout.spread} ${seatLayout.fitsHeight ? 'fits' : 'scrolls'}`} style={{ paddingTop: seatLayout.padTop, paddingBottom: side ? Math.max(seatLayout.padBottom, seatLayout.sideBelow) : seatLayout.padBottom }}>
      <div className="relative mx-auto" style={{ width: seatLayout.tableW, maxWidth: '100%' }}>
        <PokerTable
          height={seatLayout.tableH}
          radius={seatLayout.radius}
          potTop={spots.potTop}
          // The pot empties as the winnings leave it: the pot-win chips carry it away.
          pot={potOnTable > 0 && !isResult && !potWinAnim?.length ? potOnTable : 0}
          playerBetAnim={playerBetAnim}
          oppBetAnim={botBetAnim}
          potWinAnim={potWinAnim}
        >
          {bots.map((bot, i) => (
            <div key={bot.id} data-testid={`bot-seat-${bot.id}`} style={{ ...seatStyleFrom(seatLayout, i), zIndex: 5 }}>
              <PlayerSeat
                variant={seatLayout.variants[i]}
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
            <div className="absolute left-1/2 -translate-x-1/2 flex gap-1.5" style={{ top: spots.boardTop }}>
              {visibleBoard.map((card, i) => (
                <Card key={`${dealKey}-c${i}`} card={card} size={boardSize} animDelay={communityDelay(i)} />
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
            <div key={`out-${outgoingBets.id}-${bet.id}`} data-testid={`collect-ghost-${bet.id}`} className="absolute" style={bet.style}>
              <div className="chip-collect-to-pot" style={collectVars(bet.toPot)}>
                <ChipStack amount={bet.amount} size="sm" />
              </div>
            </div>
          ))}
          <WinBanner win={winBanner} />
          {outgoingBets?.playerBet > 0 && (
            <div key={`out-${outgoingBets.id}-player`} data-testid="collect-ghost-player"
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
      </>
  );

  // Your seat: under the table (a little below the table area or, when space is
  // short, up on the rail: heroTop < 0), or beside it when the phone is sideways.
  const heroSeat = (
      <PlayerSeat
        variant="hero"
        avatarNode={playerAvatar ? <SeatAvatar avatarId={playerAvatar} size={HERO_AVATAR.size} look={playerLook} /> : null}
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
        onShop={onOpenShop}
      />
  );

  const actionBar = (
      <>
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
              {sng && sngNote && <p data-testid="sng-note" className="text-xs font-semibold mt-0.5" style={{ color: '#f0a500' }}>{sngNote}</p>}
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
              You folded. Playing out the hand…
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
                  All in. Running out the board…
                </span>
              </div>
            )
          ) : (
            <div className="relative">
              <p data-testid="turn-status" className="flex justify-between text-xs px-1 pb-1.5" aria-live="polite">
                <span style={{ color: botActing || handEnding ? '#9ca3af' : '#f5c518', fontWeight: 700 }}>
                  {handEnding ? 'Hand over' : botActing ? (liveBotNames.length === 1 ? `Waiting for ${liveBotNames[0]}…` : 'Waiting for the bots…') : toCall > 0 ? `Your turn · ${fmt(toCall)} to call${callAllIn ? ' (all in)' : ''}` : 'Your turn · no bet to you'}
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
                  bigBlind={bigBlind}
                  minRaiseTotal={minRaiseTo}
                />
              )}
              <ActionButtons
                onAction={a => a === 'raise' ? setShowRaiseMenu(true) : handleAction(a)}
                disabled={botActing || !!potWinAnim || heroFolding || handEnding}
                toCall={toCall}
                callAllIn={callAllIn}
                raiseLocked={isRaiseLocked}
                chipsIn={playerStreetBet}
              />
              {botActing && !potWinAnim && (
                <PreActionButtons
                  toCall={toCall}
                  callAllIn={callAllIn}
                  chipsIn={playerStreetBet}
                  preAction={preAction}
                  onPreAction={(action) => {
                    setPreAction(action);
                    // The full amount owed: a bigger bet before your turn calls off the queued call.
                    setPreActionCallCost(owedToCall);
                    setPreActionTableBet(tableBet);
                  }}
                />
              )}
            </div>
          )
        )}
      </div>
      </>
  );

  return (
    <div>
      {side ? (
        <div className="table-screen-side">
          <div ref={tableBlockRef}>{tableArea}</div>
          <div className="table-side">
            {topRow}
            {heroSeat}
            {actionBar}
          </div>
        </div>
      ) : (
        <div className="space-y-2">
          {topRow}
          <SceneScale scale={desk ? deskScale : 1}>
          <div ref={tableBlockRef}>
            {tableArea}
            {/* At least as tall as the seats hanging below the table beside it, so the
                action bar never runs into them. */}
            <div style={{ position: 'relative', zIndex: 6, pointerEvents: 'none', marginTop: seatLayout.heroTop - seatLayout.padBottom, minHeight: Math.max(0, seatLayout.sideBelow - seatLayout.heroTop) }}>
              <div ref={heroRef} className="w-fit mx-auto" style={{ pointerEvents: 'auto' }}>{heroSeat}</div>
            </div>
          </div>
          </SceneScale>
          {actionBar}
        </div>
      )}
      <HandHistoryPanel open={showHistory} onClose={() => setShowHistory(false)} />
      {phase === 'busted' && !sng && (
        <BuyBackDialog
          reserve={reserveNow()}
          bigBlind={bigBlind}
          tableMax={TABLE_MAX}
          want={sessionRef.current?.buyIn ?? TABLE_MIN}
          onBuy={buyBackIn}
          onLeave={handleLeave}
          freeChips={freeChips}
          onClaimFreeChips={onClaimFreeChips}
        />
      )}
      {confirmLeave && (
        <LeaveConfirm
          title={sng ? 'Leave the Sit & Go?' : 'Stand up mid-hand?'}
          body={sng ? (() => {
            const place = sng.remaining;
            const prize = sng.prizes[place - 1] ?? 0;
            return `${handLive ? "You'll fold this hand and" : "You'll"} finish ${ordinal(place)} of ${sng.players}${prize > 0 ? ` and win ${fmt(prize)}` : ', with no prize'}.`;
          })() : (() => {
            const inPot = Math.max(0, (handStartChipsRef.current ?? playerChips) - playerChips);
            return inPot > 0
              ? `You'll fold this hand, and the ${fmt(inPot)} you've put in stays in the pot.`
              : "You'll fold this hand.";
          })()}
          confirmLabel={sng ? 'Leave the tournament' : undefined}
          onCancel={() => setConfirmLeave(false)}
          onConfirm={() => { setConfirmLeave(false); handleLeave(); }}
        />
      )}
    </div>
  );
}
