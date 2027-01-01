import { useState, useEffect, useRef, useMemo, forwardRef, useImperativeHandle } from 'react';
import Card from '../shared/Card';
import ChipStack from '../shared/ChipStack';
import PlayerSeat from '../shared/PlayerSeat';
import PokerTable from '../shared/PokerTable';
import ActionButtons from '../shared/ActionButtons';
import RaiseMenu from '../shared/RaiseMenu';
import PreActionButtons from '../shared/PreActionButtons';
import StreetIndicator from './StreetIndicator';
import Scorecard from './Scorecard';
import StatsPanel from './StatsPanel';
import {
  STREETS, STREET_LABEL, STARTING_CHIPS,
  compareHands,
  BIG_BLIND, SMALL_BLIND,
} from '../../engine/constants';
import { createTrainerOpponent } from '../../engine/botBrain/tableBots.js';
import { getBoardAtStreet } from '../../engine/gtoLogic';
import { evaluateBestHand } from '../../engine/handEvaluator';
import { evaluateDecision } from '../../engine/decisionAnalyzer';
import { adviseMove, setupFromHeadsUp } from '../../engine/handAdvice.js';
import { loadStats, recordHand, loadDrillStats, recordDrill, loadPref, savePref, recordPlayerHand,
  loadSpotGrades, recordSpotGrade, loadPlayerStats, loadPracticeDays, loadResume, saveResume } from '../../platform/storage';
import { seededRng } from '../../engine/botBrain/rng.js';
import { findLeaks, spotGradeEntry, pickLeakSpot } from '../../engine/leakFinder.js';
import LeakFinder from './LeakFinder';
import DailyGoal from './DailyGoal';
import SetSummary from './SetSummary';
import { DAILY_GOAL, practiceStatus, setSummary } from '../../engine/dailyPractice.js';
import { summarizeHand } from '../../engine/playerStats.js';
import {
  SITUATION_GROUPS, SITUATION_BY_ID, pickSituation, resolveFilters, handsIn, bannerStreets, knownTexture,
  gradeSituationDecision, bbText, depthInfo, knownGroup, knownStack, knownPlayers, knownKind, knownPosition,
} from '../../engine/situations.js';
import {
  dealSpot, multiwayActionLog, multiwayDepthInfo, multiwayResult, multiwaySummary,
} from '../../engine/multiwaySpots.js';
import MultiwaySpot from './MultiwaySpot';
import SpotStacks from './SpotStacks';
import StackBadge from './StackBadge';
import SpotHistory, { SpotHistoryToggle } from './SpotHistory';
import { spotActionLog } from '../../engine/spotHistory.js';
import { testOverrides } from '../../engine/testOverrides.js';
import { isAutomatedBrowser, resumeOn } from '../../ui/automation';
import SituationPicker, { spotLine } from './SituationPicker';
import QuickSpots from './QuickSpots';
import { normalizeDrills, addDrill, removeDrill, CUSTOM_DRILLS_KEY } from '../../engine/customDrills.js';
import PlayModes from './PlayModes';
import { offsetToPot, offsetToPotFromEdge, collectVars } from '../../ui/chipFlight';
import { DESK_TABLE_ASPECT } from '../../ui/seatLayout';
import { SHOWDOWN_HOLD_MS, WIN_FLIGHT_MS, COLLECT_LANDED_MS, COLLECT_CLEAR_MS, slowWinMoment } from '../../ui/winMoment';
import WinBanner from '../shared/WinBanner';
import { callCost } from '../../engine/callCost.js';
import { SeatAvatar } from '../shared/PlayerAvatars';
import { PositionBadge, OppActionBadge, OppThinkingBadge } from './TrainerBadges';
import { startingHandName } from '../../engine/handNames.js';
import { useDesktop, useDeskScale, useSideLayout, useTallDesktop } from '../shared/useTableFit';
import SceneScale from '../shared/SceneScale';
import { setTableBB } from '../../ui/tableMoney';
import { TRAINER_FILTERS_EVENT } from '../help/WelcomeSheet';
import CoachPanel from './CoachPanel';
import ReviewQueue, { QueueFocus } from './ReviewQueue';
import useSettings from '../shared/useSettings';
import { loadReviewQueue, recordReviewResult, loadProgressWeeks, loadChallenges } from '../../platform/storage';
import WeeklyChallenges from './WeeklyChallenges';
import ProgressCard from './ProgressCard';
import { spotKey, dueItems } from '../../engine/reviewQueue.js';
import { verdictOf } from '../../engine/trainerGrade';
import { nowMs } from '../../ui/clock';
import { pickVariantFor, groupFor } from '../../engine/difficulty.js';

// Your bet pile sits this far left of the table's centre: centred, a tall pile
// (a big bet, postflop) ran into the pot pill above it.
const PLAYER_BET_X = -84;
// The table on a computer screen: taller, with bigger board cards, so it fills
// the column beside the situation's story. The layout zones (PokerTable.jsx) are
// for 220px with md cards; a taller table moves the board and pot down to stay
// centred, and bigger cards push them apart (half the extra height each way).
const TRAINER_TABLE = {
  phone: { height: 220, card: 'md', slot: { w: 46, h: 66 }, cardH: 70 },
  desk:  { height: 260, card: 'md', slot: { w: 46, h: 66 }, cardH: 70 },
  tall:  { height: 300, card: 'lg', slot: { w: 62, h: 92 }, cardH: 96 },
};
function trainerSpots(t) {
  const shift = (t.height - 220) / 2, extra = (t.cardH - 70) / 2;
  return { boardTop: 44 + shift - extra, potTop: 118 + shift + extra };
}
const withDx = (o, dx) => (o ? { ...o, dx } : o);

// The avatars moved to shared/PlayerAvatars.jsx. Re-exported here until the
// friends screens switch their imports (they're being changed in another PR).
export { PLAYER_AVATARS, SeatAvatar } from '../shared/PlayerAvatars';

// The opponent has no fixed play-style label: it's a blend of traits with
// moods and reads on you (src/engine/botBrain), so its look gives nothing away.
const OPP_AVATAR = { emoji: '🤖', color: '#6366f1' };

// What the old opponent API returned, from the brain's answer.
// checkAmount: preflop a "check" means the blind already posted.
function toOppAct(a, checkAmount = 0) {
  return a.action === 'bet'
    ? { action: 'bet', amount: a.amount, raisedPreflop: true }
    : { action: 'check', amount: checkAmount };
}

// A reload comes back to the spot you were on. Each spot is dealt from a seed,
// so the note kept for this browser tab ({ deal, review }) re-deals the very
// same cards at your decision. A hand that had finished comes back on its
// review (nothing is counted again: results are saved only when a hand ends).
// The first try of a spot answered with Try again: kept (small, so it rides on
// the reload note) for the review, which otherwise grades only the practice moves.
const firstTryOf = (dec) => ({
  street: dec.street, action: dec.action, facingBet: !!dec.facingBet,
  isCorrect: !!dec.isCorrect, evDelta: Number.isFinite(dec.evDelta) ? dec.evDelta : null,
});
const RESUME_KEY = 'trainer';
const newSeed = () => (Math.floor(Math.random() * 0xffffffff) >>> 0) || 1;
function resumedTrainer() {
  if (!resumeOn()) return null;
  const r = loadResume(RESUME_KEY);
  if (!r?.deal || !SITUATION_BY_ID[r.deal.sitId] || !Number.isFinite(r.deal.seed)) return null;
  return r;
}

// ── Main component ─────────────────────────────────────────────────────────────

function DealMeIn({ playerAvatar = 'fox', playerLook = null, playerName = '', onHandActiveChange, onOpenMode = null }, ref) {
  const [phase, setPhase]           = useState('idle');
  // Settings → Amounts in big blinds: every Trainer spot uses BIG_BLIND.
  useEffect(() => { setTableBB('trainer', BIG_BLIND); }, []);
  const side = useSideLayout(); // phone held sideways: buttons beside the table
  // Computer screens: the story beside the table, and a bigger table.
  const desk = useDesktop() && !side;
  const tall = useTallDesktop() && !side;
  // A computer screen draws the table scene larger (SceneScale): the table, both
  // seats, chips and cards together, so they keep their proportions.
  const deskScale = useDeskScale();
  // A scaled scene (SceneScale) already draws everything larger, so it keeps the
  // desk look (board cards the size of yours); the tall look's bigger board is
  // only for a tall window drawn at its own size.
  const tableLook = tall && deskScale === 1 ? TRAINER_TABLE.tall : desk ? TRAINER_TABLE.desk : TRAINER_TABLE.phone;
  const tableSpots = trainerSpots(tableLook);
  const [storyOpen, setStoryOpen] = useState(false); // short screens: the situation's whole story
  const [game, setGame]             = useState(null);
  const [decisions, setDecisions]   = useState([]);
  const [stats, setStats]           = useState(() => loadStats());
  const [showRaiseMenu, setShowRaiseMenu] = useState(false);
  // The opponent's brain (traits, mood, what it has learned about you). A new
  // opponent sits down after a rebuy.
  const oppRef      = useRef(null);
  const oppStackRef = useRef(0);   // opponent's stack at the start of the hand
  // Practice situations: the dealt spot. The Trainer deals situations only; each
  // spot has its own stacks and its own opponent, and the starting stacks wait in
  // savedChipsRef and come back when you finish practising.
  const [drill, setDrill]           = useState(null);
  // The action that led to the dealt spot (preflop and earlier streets), for the banner and review.
  const spotLog = useMemo(() => (!drill ? null : drill.multiway ? multiwayActionLog(drill) : spotActionLog(drill)), [drill]);
  // Phones: whether the history box shows every street. Each spot starts with the
  // short version (the last street and your decision); the pill shows the rest.
  const [historyOpen, setHistoryOpen] = useState(false);
  useEffect(() => { setHistoryOpen(false); }, [drill]);
  // A finished multiway spot: everyone else's cards for the review.
  const [mwResult, setMwResult] = useState(null);
  const drillRef                    = useRef(null);
  const drillOppRef                 = useRef(null);
  const savedChipsRef               = useRef(null);
  const recentSpotsRef              = useRef([]);
  const [drillGroup, setDrillGroup] = useState(() => knownGroup(loadPref('poker-trainer-situation-group', 'mix')));
  const [drillStats, setDrillStats] = useState(() => loadDrillStats());
  // Stack depth filter for the situations: 'any' | 'short' | 'deep' (STACK_FILTERS).
  const [drillStack, setDrillStack] = useState(() => knownStack(loadPref('poker-trainer-situation-stack', 'any')));
  // Table size filter: 'any' | 'hu' (heads-up) | 'multi' (three or more players).
  // Automated browsers start on heads-up spots (the older end-to-end tests were
  // written for them) unless a test sets the trainerPlayers override or saves a choice.
  const [drillPlayers, setDrillPlayers] = useState(() => knownPlayers(loadPref('poker-trainer-situation-players', null)
    ?? testOverrides().trainerPlayers ?? (isAutomatedBrowser() ? 'hu' : 'any')));
  // What you face ('any' | 'first' | 'bet' | 'raise' | 'allin', KIND_FILTERS) and
  // your seat ('any' | 'early' | 'late' | 'blinds', POSITION_FILTERS).
  const [drillKind, setDrillKind] = useState(() => knownKind(loadPref('poker-trainer-situation-kind', 'any')));
  const [drillPos, setDrillPos] = useState(() => knownPosition(loadPref('poker-trainer-situation-position', 'any')));
  // The flop's texture ('any' | 'dry' | 'wet' | 'paired' | 'monotone', TEXTURE_FILTERS),
  // and the filters saved as named drills (engine/customDrills.js).
  const [drillTexture, setDrillTexture] = useState(() => knownTexture(loadPref('poker-trainer-situation-texture', 'any')));
  const [customDrills, setCustomDrills] = useState(() => normalizeDrills(loadPref(CUSTOM_DRILLS_KEY, '[]')));
  // Leak finder: what you did in each graded spot, and the leak being practised
  // (Deal Hand then deals that leak's spots) with its score so far.
  const [spotGrades, setSpotGrades] = useState(() => loadSpotGrades());
  // Weeks of progress (engine/progress.js), read again whenever a grade lands.
  const progressWeeks = useMemo(() => loadProgressWeeks(), [spotGrades]); // eslint-disable-line react-hooks/exhaustive-deps
  // Weekly challenges met so far (kept for good), read again with each grade.
  const challengesSaved = useMemo(() => loadChallenges(), [spotGrades]); // eslint-disable-line react-hooks/exhaustive-deps
  // Daily goal: spots per day and the streak; setDone is the summary of a set
  // just finished (shown in that hand's review).
  const [practiceDays, setPracticeDays] = useState(() => loadPracticeDays());
  const [setDone, setSetDone] = useState(null);
  const afterGrade = (grades) => {
    setSpotGrades(grades);
    const days = loadPracticeDays();
    setPracticeDays(days);
    const st = practiceStatus(days, Date.now());
    setSetDone(st.today > 0 && st.today % DAILY_GOAL === 0 ? setSummary(grades) : null);
  };
  // The key decision of a spot, counted once: the spot's results, the leak
  // finder, the daily goal, a leak drill's score and the review queue.
  const recordKeyGrade = (spot, dec) => {
    setDrillStats(recordDrill(spot.situation.id, !!dec?.isCorrect));
    if (!dec) return;
    const right = !!dec.isCorrect;
    try { afterGrade(recordSpotGrade(spotGradeEntry(spot, dec.action, right))); } catch {}
    if (spot.leakId && leakFocusRef.current?.id === spot.leakId) {
      setFocusScore(f => ({ right: f.right + (right ? 1 : 0), played: f.played + 1 }));
    }
    try {
      const item = { key: spotKey(spot.situation.id, spot.variantIndex), kind: 'spot', id: spot.situation.id, vi: spot.variantIndex, bb: spot.effBB ?? spot.situation.stackBB };
      // A close play isn't a mistake to come back to; only a real miss is.
      const miss = !right && verdictOf(dec) === 'mistake';
      if (miss || right) setQueue(recordReviewResult(item, right, nowMs()));
      if (spot.queueRun && queueFocusRef.current) {
        const f = queueFocusRef.current;
        const next = { ...f, right: f.right + (right ? 1 : 0), played: f.played + 1 };
        queueFocusRef.current = next;
        setQueueFocus(next);
      }
    } catch {}
  };
  // Coach mode (Settings): the verdict right after the key decision.
  const settings = useSettings();
  const [coach, setCoach] = useState(null);   // { move, result, toCall, pot, street, retry }
  const coachPassRef = useRef(false);         // the move after Continue goes straight through
  // Review queue (spaced repetition) and the "Deal due spots" run.
  const [queue, setQueue] = useState(() => loadReviewQueue());
  const [queueFocus, setQueueFocus] = useState(null); // { right, played, left, done: [keys] }
  const queueFocusRef = useRef(null);
  const [queueDoneNote, setQueueDoneNote] = useState('');
  useEffect(() => {
    const on = () => setQueue(loadReviewQueue());
    window.addEventListener('poker-review-queue-changed', on);
    return () => window.removeEventListener('poker-review-queue-changed', on);
  }, []);
  const [leakFocus, setLeakFocus]   = useState(null);
  const leakFocusRef                = useRef(null);
  const [focusScore, setFocusScore] = useState({ right: 0, played: 0 });
  const recentLeakSpotsRef          = useRef([]);
  // Hands at the Bots and Friends tables change the profile stats the leak finder reads.
  const [playStatsTick, setPlayStatsTick] = useState(0);
  useEffect(() => {
    const onChange = () => setPlayStatsTick(t => t + 1);
    window.addEventListener('poker-player-stats-changed', onChange);
    return () => window.removeEventListener('poker-player-stats-changed', onChange);
  }, []);
  const leakResult = useMemo(
    () => findLeaks({ grades: spotGrades, drillStats, playStats: loadPlayerStats() }),
    [spotGrades, drillStats, playStatsTick],
  );
  const getOpp = () => (drillRef.current
    ? drillOppRef.current
    : (oppRef.current = oppRef.current || createTrainerOpponent({ bigBlind: BIG_BLIND })));

  const [playerChips, setPlayerChips] = useState(STARTING_CHIPS);
  const [oppChips, setOppChips]       = useState(STARTING_CHIPS);
  const [pot, setPot]                 = useState(0);
  const [playerSB, setPlayerSB]       = useState(0);
  const [oppSB, setOppSB]             = useState(0);
  const [oppAction, setOppAction]     = useState(null);
  const [handOutcome, setHandOutcome] = useState(null);
  const [chipDelta, setChipDelta]     = useState(0);

  const [dealKey, setDealKey]                     = useState(0);
  const [playerBetAnim, setPlayerBetAnim]         = useState(null);
  const [oppBetAnim, setOppBetAnim]               = useState(null);
  // The opponent's opening bet on a new street is in the state at once (so the
  // buttons offer the call), but its chips fly in only after the sweep: until
  // then its pile stays hidden, or it showed on the felt and then flew in again.
  const [oppBetPending, setOppBetPending]         = useState(false);
  const [potWinAnim, setPotWinAnim]     = useState(null);
  const [outgoingBets, setOutgoingBets] = useState(null);
  // When player is BB, they act first on every post-flop street.
  const [playerActedFirst, setPlayerActedFirst] = useState(false);
  const [isOppThinking, setIsOppThinking]       = useState(false);
  const [showingOutcome, setShowingOutcome]     = useState(false);
  const [handEndPhase, setHandEndPhase]         = useState(null);
  const [chipFlash, setChipFlash]               = useState(null);
  const [winBanner, setWinBanner]               = useState(null); // { handName, amount } during a showdown win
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
      // Situations have their own stacks: chips are conserved within one hand.
      drill: drill?.situation.id ?? null, hand: handIdRef.current,
      drillVariant: drill?.variantIndex ?? null, leakFocus: leakFocus?.id ?? null,
      handEndPhase, multiway: !!drill?.multiway,
      hole: game?.holeCards ? JSON.stringify(game.holeCards) : null,
      board: game?.board ? JSON.stringify(game.board) : null,
    };
  });

  // Tell App while a hand is being played, so switching tabs asks first.
  const handLive = (['preflop', 'flop', 'turn', 'river'].includes(phase) && !handOutcome && !showingOutcome) || phase === 'multiway';
  useEffect(() => { onHandActiveChange?.(handLive); }, [handLive]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => onHandActiveChange?.(false), []); // eslint-disable-line react-hooks/exhaustive-deps

  useImperativeHandle(ref, () => ({
    reset() {
      handIdRef.current += 1; // drop any timers from the hand on the table
      drillRef.current = null;
      savedChipsRef.current = null;
      setDrill(null);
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

  // The pot amount on the table right now (see potOnTable below).
  const shownPotRef = useRef(0);
  // When the latest sweep set off, so the winnings can wait for one still in flight
  // (a street's bets can be swept just before the hand ends).
  const lastCollectAtRef = useRef(-Infinity);
  const captureOutgoingBets = (pSB, oSB) => {
    if (pSB <= 0 && oSB <= 0) return false;
    // Cancel any in-flight bet-fly animation: when a call/raise both forms a bet AND
    // immediately ends the betting round, the bet-fly and the collect ghost would
    // otherwise render as two separate, overlapping chip elements at the same spot.
    setPlayerBetAnim(null);
    setOppBetAnim(null);
    const id = Date.now();
    setOutgoingBets(cur => ({
      id, playerBet: pSB, oppBet: oSB,
      // The pot keeps showing this until the piles land, so it grows when they reach it.
      potBefore: cur?.potBefore ?? shownPotRef.current,
      // Measured from the piles still on screen, so each ghost lands on the pot.
      // No pile on screen (its bet-fly is still landing): from where it lands,
      // PLAYER_BET_X left of centre.
      playerToPot: offsetToPot('trainer', 'bet-chip-player') ?? withDx(offsetToPotFromEdge('trainer', 'bottom', 14), -PLAYER_BET_X),
      oppToPot:    offsetToPot('trainer', 'bet-chip-opp')    ?? offsetToPotFromEdge('trainer', 'top', 10),
    }));
    // Clear only this collect: an older timer must not cut a newer one short.
    lastCollectAtRef.current = performance.now();
    setTimeout(() => setOutgoingBets(cur => (cur?.id === id ? null : cur)), COLLECT_CLEAR_MS);
    return true;
  };

  // A move queued while the opponent thought only counts for the betting round
  // it was picked in: a new street or the end of the hand calls it off.
  const clearQueued = () => {
    setPreAction(null);
    setPreActionCallCost(0);
    setPreActionOppSB(0);
  };

  const finishHand = (playerFolded, oppFolded, currentPot, pChips, oChips, allDecisions, pSBOverride, oSBOverride) => {
    const handId = handIdRef.current;
    if (finishedIdRef.current === handId) return;
    finishedIdRef.current = handId;
    const live = () => handIdRef.current === handId;
    isResolvingRef.current = false;
    clearQueued();
    setShowingOutcome(true);
    setIsOppThinking(false);
    // Cancel any in-flight bet animations — fold ends the hand immediately.
    setOppBetAnim(null);
    setPlayerBetAnim(null);
    setOppBetPending(false);
    // A fold ends the hand on the street it happened. A showdown uses the whole
    // board: after an all-in run-out this closure still holds the street the
    // chips went in on, so `phase` here would cut the review's board short.
    setHandEndPhase(playerFolded || oppFolded ? phase : 'river');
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

    try {
      getOpp().endHand({
        net: finalO - oppStackRef.current, stackBefore: oppStackRef.current, board: game.board,
        playerShown: !playerFolded && !oppFolded ? game.holeCards : null,
      });
    } catch {}

    const spot     = drillRef.current;
    // A situation's result counts from the start of the hand (its own stacks).
    const delta    = spot ? finalP - spot.stackStart : finalP - pChips;
    const toPlayer = outcome === 'win' || outcome === 'opp-folded';
    const showWinAnim = currentPot > 0;

    setPot(currentPot);
    setPlayerSB(0);
    setOppSB(0);
    // Stacks show the pre-award amounts until the pot arc lands on the winner;
    // setting the winning totals here revealed the result before the cards did.
    setPlayerChips(showWinAnim ? pChips : finalP);
    setOppChips(showWinAnim ? oChips : finalO);
    setHandOutcome(outcome);
    setChipDelta(delta);
    // A Try again hand is practice: its first try already counted.
    const practice = !!spot?.retry;
    if (!practice) setStats(recordHand(allDecisions));
    if (spot && !practice) recordKeyGrade(spot, allDecisions[0]);
    // Lifetime profile stats. A situation's set-up action wasn't your choice, so
    // only what you did from your first decision on counts toward your play style.
    if (!practice) try {
      const shownDown = !playerFolded && !oppFolded;
      recordPlayerHand('trainer', summarizeHand({
        history: getOpp().history || [],
        me: 'player',
        net: delta,
        bigBlind: BIG_BLIND,
        boardCards: shownDown ? game.board.length : getBoardAtStreet(game.board, phase).length,
        showdown: shownDown,
        wonShowdown: outcome === 'win' || outcome === 'split',
        countFrom: spot?.history?.length || 0,
      }), { decisions: allDecisions.length, good: allDecisions.filter(x => x.isCorrect).length });
    } catch {}

    // The bets on the felt slide into the pot whatever ended the hand. On a fold they
    // used to vanish at once and turn up in the pot without moving.
    const collecting = captureOutgoingBets(pSBOverride ?? playerSB, oSBOverride ?? oppSB);

    if (showWinAnim) {
      // Wait for the bets to finish sliding into the pot first.
      // A showdown win gets a moment: the cards stay up with the pot in the middle,
      // a banner names the hand, then the pot travels more slowly to the player.
      const bigWin = outcome === 'win' && slowWinMoment();
      if (bigWin) {
        const handName = evaluateBestHand([...game.holeCards, ...game.board])?.name || '';
        // The hand's net win, the same figure the review shows (not the whole pot).
        setWinBanner({ handName, amount: delta });
      }
      // Start the winnings only once the last bets have landed in the pot (see
      // COLLECT_LANDED_MS): at 480ms they could still be sliding in.
      // A sweep from the street just before may still be in flight too: wait for it
      // as well, or the winnings left while its piles were still sliding in.
      const collectLeftMs = Math.max(0, lastCollectAtRef.current + COLLECT_LANDED_MS - performance.now());
      const collectDelay = (collecting ? COLLECT_LANDED_MS : collectLeftMs) + (bigWin ? SHOWDOWN_HOLD_MS : 0);
      setTimeout(() => {
        if (!live()) return;
        // Array shape to match PokerTable's shared potWinAnim?.map(...) render —
        // a single object here previously threw "potWinAnim?.map is not a function"
        // and crashed the table on every win.
        // A split pot goes half to each player.
        const toPlayerAnim = { animClass: bigWin ? 'chip-fly-pot-player chip-fly-slow' : 'chip-fly-pot-player', seatId: 'player', to: '[data-testid="chip-player"]' };
        const toOppAnim    = { animClass: 'chip-fly-pot-opp', seatId: 'opp', to: '[data-testid="chip-opp"]' };
        const flightId = Date.now() * 10;
        setPotWinAnim(outcome === 'split'
          ? [{ ...toPlayerAnim, id: flightId, amount: finalP - pChips }, { ...toOppAnim, id: flightId + 1, amount: finalO - oChips }]
          : [{ ...(toPlayer ? toPlayerAnim : toOppAnim), id: flightId, amount: currentPot }]);

        setTimeout(() => {
          if (!live()) return;
          // Arc has landed — pay the winner and flash their stack
          setPlayerChips(finalP);
          setOppChips(finalO);
          setChipFlash(outcome === 'split' ? null : toPlayer ? 'win' : 'lose');

          setTimeout(() => {
            if (!live()) return;
            setPot(0);
            setPotWinAnim(null);
            setWinBanner(null);
            setOutgoingBets(null);
            setShowingOutcome(false);
            setPhase('showdown');
          }, 380);
        }, bigWin ? WIN_FLIGHT_MS : 800); // arc duration = --dur-chip (slower on a showdown win)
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
    clearQueued();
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
        // The street's bets were swept above already: nothing left on the felt.
        finishHand(false, false, currentPot, pChips, oChips, allDec ?? decisions, 0, 0);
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
      const oppAct = toOppAct(getOpp().act({
        street: nextStreet, board: newBoard, pot: currentPot, oppStack: oChips, playerStack: pChips,
        oppStreetBet: 0, playerStreetBet: 0,
      }));

      let nextO = oChips, nextOSB = 0, nextPot = currentPot;
      if (oppAct.action === 'bet' && oChips > 0) {
        const betAmt = Math.min(oppAct.amount, oChips); // cap to available chips
        nextO   = oChips - betAmt;
        nextOSB = betAmt;
        nextPot = currentPot + betAmt;
        const handId = handIdRef.current;
        setOppBetPending(true);
        setTimeout(() => {
          if (handIdRef.current !== handId) return;
          setOppBetPending(false);
          // The hand may have ended meanwhile (a fold): no bet may fly in after that.
          if (finishedIdRef.current === handId) return;
          triggerOppBet(betAmt);
        }, 620);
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

  // Deals a practice situation: the cards, pot, stacks and the action so far are
  // set up from the spot, and the hand plays on from the player's decision.
  // preset: a quick spot's filters ({ group, stack, players, kind, pos }); with
  // none (or a click event) the deal uses the filters chosen in the side menu.
  const dealSituationHand = (preset) => {
    const f = preset && preset.group
      ? preset
      : { group: drillGroup, stack: drillStack, players: drillPlayers, kind: drillKind, pos: drillPos, texture: drillTexture };
    setSetDone(null);
    if (STREETS.includes(phase) || phase === 'multiway') return;
    // Test override: 'spot-id', 'spot-id#variant' or 'spot-id@depthBB'.
    const ov = testOverrides().trainerSituation;
    const [ovSpot, ovVariant] = ov ? String(ov).split('#') : [];
    const [ovId, ovDepth] = ovSpot ? ovSpot.split('@') : [];
    // Deal due spots: the next due spot of the review queue, in due order.
    const qf = queueFocusRef.current;
    if (!SITUATION_BY_ID[ovId] && qf) {
      const next = dueItems(loadReviewQueue(), nowMs()).filter(it => it.kind === 'spot' && SITUATION_BY_ID[it.id] && !qf.done.includes(it.key));
      if (!next.length) {
        stopQueueRun(qf.played ? `All caught up: ${qf.right} of ${qf.played} right.` : 'Nothing is due right now.');
        if (phase === 'showdown') finishSituations(); // back to the lobby, where the score shows
        return;
      }
      const it = next[0];
      const nf = { ...qf, done: [...qf.done, it.key], left: next.length - 1 };
      queueFocusRef.current = nf; setQueueFocus(nf);
      startSpot({ sitId: it.id, variantIndex: it.vi, seed: newSeed(), queueRun: true });
      return;
    }
    // Practising a leak: deal one of that leak's spots (a test override still wins).
    const focus = leakFocusRef.current;
    const leakPick = !SITUATION_BY_ID[ovId] && focus ? pickLeakSpot(focus, recentLeakSpotsRef.current) : null;
    // Difficulty (Settings): Basics leans on preflop and clear-cut hands,
    // Advanced on close ones. Filters and overrides still decide the spot.
    const level = settings.difficulty;
    const sit = SITUATION_BY_ID[ovId] ?? (leakPick && SITUATION_BY_ID[leakPick.id])
      ?? pickSituation(groupFor(f.group, level), recentSpotsRef.current, Math.random, f.stack, f.players, f.kind, f.pos, f.texture ?? 'any');
    // The stack and kind the deal picks a depth by, after the same fallback the
    // pick made (and the picker shows): a filter with no spot here is 'any', so
    // it can't pull the deal to a depth of another kind (River + Vs all-in +
    // Deep: no deep all-in river spot, so the all-in at its own depth).
    const used = resolveFilters(f.group, { stack: f.stack, players: f.players, kind: f.kind, pos: f.pos, texture: f.texture ?? 'any' });
    // The spot picked may come from another street (Basics on Mix leans on
    // preflop): its own flop texture only counts when it has a flop.
    const texture = !leakPick && sit.street !== 'preflop' ? used.texture : 'any';
    const levelPick = ovVariant === undefined && ovDepth === undefined && !leakPick
      ? pickVariantFor(sit, level, Math.random, { stack: used.stack, kind: used.kind, texture }) : undefined;
    const args = {
      sitId: sit.id,
      variantIndex: ovVariant !== undefined ? Number(ovVariant) : leakPick ? leakPick.vi : levelPick,
      depthBB: ovDepth !== undefined ? Number(ovDepth) : undefined,
      stack: used.stack,
      kind: used.kind,
      ...(texture !== 'any' ? { texture } : {}),
      seed: newSeed(),
      ...(leakPick ? { leakId: focus.id, leakTitle: focus.title } : {}),
    };
    if (!startSpot(args)) return;
    if (leakPick) recentLeakSpotsRef.current = [...recentLeakSpotsRef.current, `${leakPick.id}#${leakPick.vi}`].slice(-6);
  };

  // Puts a dealt spot on the table: the same args (seed included) always deal
  // the same cards, which is how a reload brings the spot back.
  // mw: a multiway hand's saved table (a reload puts it back as it was).
  const startSpot = (args, mw = null) => {
    extraRef.current = {}; // a new spot: no hand state saved for it yet
    const sit = SITUATION_BY_ID[args.sitId];
    const dealt = sit && dealSpot(sit, {
      variantIndex: args.variantIndex, depthBB: args.depthBB, stack: args.stack, kind: args.kind, texture: args.texture, rng: seededRng(args.seed),
    });
    if (!dealt) return false;
    setCoach(null);
    coachPassRef.current = false;
    const d = { ...dealt, resumeArgs: args, ...(args.leakId ? { leakId: args.leakId, leakTitle: args.leakTitle } : {}),
      ...(args.retry ? { retry: true } : {}), ...(args.queueRun ? { queueRun: true } : {}),
      ...(dealt.multiway && mw?.table ? { resume: mw } : {}) };
    handIdRef.current += 1;
    recentSpotsRef.current = [...recentSpotsRef.current, sit.id].slice(-6);
    if (!savedChipsRef.current) savedChipsRef.current = { p: playerChips, o: oppChips };

    if (d.multiway) {
      // Three or more players: the hand plays on its own table (MultiwaySpot).
      drillOppRef.current = null;
      drillRef.current = d;
      setDrill(d);
      setMwResult(null);
      setDecisions([]);
      setHandOutcome(null);
      setChipDelta(0);
      setHandEndPhase(null);
      setShowingOutcome(false);
      setStoryOpen(false);
      setGame({ holeCards: d.holeCards, board: d.board, position: d.position, oppHoleCards: null });
      setPhase('multiway');
      return true;
    }

    drillOppRef.current = spotOpponent(d);
    oppStackRef.current = d.oppStackStart ?? d.stackStart;
    drillRef.current = d;
    setDrill(d);

    setPlayerChips(d.playerChips);
    setOppChips(d.oppChips);
    setPot(d.pot);
    setPlayerSB(d.playerStreetBet);
    setOppSB(d.oppStreetBet);
    setOppAction(d.oppAction);
    setShowRaiseMenu(false);
    setHandOutcome(null);
    setChipDelta(0);
    setDecisions([]);
    setOutgoingBets(null);
    setPlayerActedFirst(d.heroActsFirst);
    setIsOppThinking(false);
    setShowingOutcome(false);
    setHandEndPhase(null);
    setChipFlash(null);
    setWinBanner(null);
    setIsAllInRunout(false);
    setPreAction(null);
    setPreActionCallCost(0);
    setPreActionOppSB(0);
    isResolvingRef.current = false;
    setDealKey(k => k + 1);
    setGame({ holeCards: d.holeCards, board: d.board, position: d.position, oppHoleCards: d.oppHoleCards });
    setPhase(d.street);
    return true;
  };

  // The spot's opponent: a new one, or (after a reload) the same brain with the
  // hand's action so far.
  const spotOpponent = (d, saved = null) => {
    const opp = createTrainerOpponent({ bigBlind: BIG_BLIND, brain: saved?.brain ?? null });
    const heroBTN = d.position === 'BTN';
    opp.newHand({ oppPos: heroBTN ? 'BB' : 'BTN', hole: d.oppHoleCards,
      oppPosted: heroBTN ? BIG_BLIND : SMALL_BLIND, playerPosted: heroBTN ? SMALL_BLIND : BIG_BLIND });
    opp.setHistory(Array.isArray(saved?.log) ? saved.log : d.history);
    return opp;
  };

  // The hand in progress, kept with the note: { turn } is the table when it was
  // last your move (cards, bets, stacks, the opponent's read of the hand), then
  // is the move you made from there (played again after a reload, so you never
  // decide twice), mw is a multiway hand's whole table.
  const extraRef = useRef({});
  const baseNoteRef = useRef(null);
  const writeNote = () => {
    if (!baseNoteRef.current) return;
    const base = baseNoteRef.current;
    saveResume(RESUME_KEY, base.review ? base : { ...base, ...extraRef.current });
  };
  const handTurn = !!drill && !drill.multiway && !!game && STREETS.includes(phase) && !handOutcome && !showingOutcome
    && !isOppThinking && !isResolvingRef.current && finishedIdRef.current !== handIdRef.current;
  useEffect(() => {
    if (!handTurn) return;
    const opp = drillOppRef.current;
    extraRef.current = {
      turn: {
        phase, playerChips, oppChips, pot, playerSB, oppSB, oppAction, decisions, playerActedFirst, raiseOpen: showRaiseMenu,
        opp: opp ? { brain: opp.brain, log: opp.history } : null,
      },
      then: null,
    };
    writeNote();
  }, [handTurn, phase, playerChips, oppChips, pot, playerSB, oppSB, oppAction, decisions, playerActedFirst, showRaiseMenu]); // eslint-disable-line react-hooks/exhaustive-deps
  // Your move from that table: kept so a reload plays it again.
  const noteMove = (then) => {
    if (!extraRef.current.turn) return;
    extraRef.current = { ...extraRef.current, then };
    writeNote();
  };
  const onMultiwaySnapshot = (mw) => { extraRef.current = { mw }; writeNote(); };
  // A move queued for your next turn while the opponent thinks: kept with your move.
  useEffect(() => {
    if (!extraRef.current.turn || !extraRef.current.then) return;
    extraRef.current = { ...extraRef.current, queued: preAction ? { preAction, callCost: preActionCallCost, oppSB: preActionOppSB } : null };
    writeNote();
  }, [preAction, preActionCallCost, preActionOppSB]); // eslint-disable-line react-hooks/exhaustive-deps

  // Keep the note of where you are: the spot being played, or its review once
  // the hand is over (from the moment it's decided, so a reload during the
  // win animation can't deal it again), and the leak being practised.
  useEffect(() => {
    if (!drill?.resumeArgs) { baseNoteRef.current = null; saveResume(RESUME_KEY, null); return; }
    const leak = leakFocus ? { focus: leakFocus, score: focusScore } : null;
    const review = handOutcome
      ? { decisions, handOutcome, chipDelta, handEndPhase, others: mwResult?.others ?? null, setDone }
      : null;
    baseNoteRef.current = { deal: drill.resumeArgs, review, leak };
    writeNote();
  }, [drill, handOutcome, decisions, chipDelta, handEndPhase, mwResult, leakFocus, focusScore, setDone]);

  // After a reload: the same spot again at your decision, or its review. Read
  // before any effect runs (the one above clears the note while nothing's dealt).
  const [resumeNote] = useState(resumedTrainer);
  useEffect(() => {
    // Just after mounting (React's development double mount runs this twice).
    const timer = setTimeout(() => resumeSpot(resumeNote), 0);
    return () => clearTimeout(timer);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const resumeSpot = (r) => {
    if (!r) return;
    if (r.leak?.focus?.id) {
      leakFocusRef.current = r.leak.focus;
      setLeakFocus(r.leak.focus);
      if (r.leak.score) setFocusScore(r.leak.score);
    }
    if (!startSpot(r.deal, r.review ? null : r.mw)) { saveResume(RESUME_KEY, null); return; }
    const rv = r.review;
    if (rv && Array.isArray(rv.decisions) && rv.handOutcome) {
      handIdRef.current += 1; // no timers from the deal
      finishedIdRef.current = handIdRef.current;
      setDecisions(rv.decisions);
      setHandOutcome(rv.handOutcome);
      setChipDelta(Number(rv.chipDelta) || 0);
      setHandEndPhase(rv.handEndPhase ?? null);
      setMwResult(rv.others ? { others: rv.others } : null);
      if (rv.setDone && typeof rv.setDone === 'object') setSetDone(rv.setDone);
      setShowingOutcome(true);
      setPhase('showdown');
      return;
    }
    // Heads-up hand in progress: the table as it was at your move.
    const t = r.turn;
    if (t && STREETS.includes(t.phase) && Number.isFinite(t.playerChips) && Number.isFinite(t.pot)) {
      const d = drillRef.current;
      if (!d || d.multiway) return;
      drillOppRef.current = spotOpponent(d, t.opp);
      setPhase(t.phase);
      setPlayerChips(t.playerChips);
      setOppChips(t.oppChips);
      setPot(t.pot);
      setPlayerSB(t.playerSB || 0);
      setOppSB(t.oppSB || 0);
      setOppAction(t.oppAction ?? null);
      setDecisions(Array.isArray(t.decisions) ? t.decisions : []);
      setPlayerActedFirst(!!t.playerActedFirst);
      setShowRaiseMenu(!!t.raiseOpen && !r.then);
      extraRef.current = { turn: t, then: r.then ?? null, coach: r.coach ?? null };
      if (r.then?.action) setReplay({ ...r.then, queued: r.queued ?? null });
      else if (r.coach && (r.coach.kind === 'action' || r.coach.kind === 'raise')) setCoachResume(r.coach);
    }
  };
  // The move made just before the reload, played again once the table is back.
  const [replay, setReplay] = useState(null);
  // A coach panel open at the reload: shown again once the table is back.
  const [coachResume, setCoachResume] = useState(null);
  useEffect(() => {
    if (!coachResume || !handTurn) return;
    const m = coachResume;
    setCoachResume(null);
    coachStop(m);
  }, [coachResume, handTurn]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!replay || !handTurn) return;
    const move = replay;
    setReplay(null);
    // The queued move goes back first: if the replayed move closes the betting
    // round, goNextStreet (or the raise being answered) calls it off again.
    const q = move.queued;
    if (q && ['fold', 'checkCall', 'callAny', 'raise'].includes(q.preAction) && move.action !== 'fold') {
      setPreAction(q.preAction); setPreActionCallCost(Number(q.callCost) || 0); setPreActionOppSB(Number(q.oppSB) || 0);
    }
    if (move.action === 'raise' && Number.isFinite(move.raiseTo)) handleRaise(move.raiseTo);
    else if (['fold', 'call', 'check'].includes(move.action)) handleAction(move.action);
  }, [replay, handTurn]); // eslint-disable-line react-hooks/exhaustive-deps

  // Back to the Trainer's start screen from a situation: the starting stacks
  // come back.
  const finishSituations = () => {
    handIdRef.current += 1;
    const saved = savedChipsRef.current;
    savedChipsRef.current = null;
    drillRef.current = null;
    drillOppRef.current = null;
    setDrill(null);
    if (saved) { setPlayerChips(saved.p); setOppChips(saved.o); }
    setPot(0);
    handleDealAgain();
  };

  // A multiway spot is over: record it like a heads-up spot and open the review.
  const finishMultiway = ({ table, decisions: decs }) => {
    const spot = drillRef.current;
    if (!spot?.multiway) return;
    const res = multiwayResult(table, spot);
    setDecisions(decs);
    setHandOutcome(res.outcome);
    setChipDelta(res.delta);
    setHandEndPhase(res.endStreet);
    setMwResult(res);
    if (spot.retry) { setPhase('showdown'); return; } // a Try again hand is practice
    setStats(recordHand(decs));
    recordKeyGrade(spot, decs[0]);
    try {
      recordPlayerHand('trainer', multiwaySummary(table, spot), { decisions: decs.length, good: decs.filter(x => x.isCorrect).length });
    } catch {}
    setPhase('showdown');
  };

  const practiceLeak = (leak) => {
    leakFocusRef.current = leak;
    recentLeakSpotsRef.current = [];
    setLeakFocus(leak);
    setFocusScore({ right: 0, played: 0 });
  };
  const stopLeakPractice = () => {
    leakFocusRef.current = null;
    setLeakFocus(null);
  };
  // Deal due spots: a run through today's due spots (the leak drill stops).
  const startQueueRun = () => {
    stopLeakPractice();
    setQueueDoneNote('');
    const left = dueItems(loadReviewQueue(), nowMs()).filter(it => it.kind === 'spot').length;
    const f = { right: 0, played: 0, left, done: [] };
    queueFocusRef.current = f;
    setQueueFocus(f);
    dealSituationHand();
  };
  const stopQueueRun = (note = '') => {
    queueFocusRef.current = null;
    setQueueFocus(null);
    setQueueDoneNote(note);
  };
  // Retry one mistake from the list (a spot), or open the chart quiz on it.
  const retryMistake = (it) => {
    if (it.kind === 'chart') { onOpenMode?.('charts', it.chart); return; }
    if (!SITUATION_BY_ID[it.id]) return;
    setSetDone(null);
    startSpot({ sitId: it.id, variantIndex: it.vi, seed: newSeed() });
  };

  const chooseGroup = (g) => { setDrillGroup(g); savePref('poker-trainer-situation-group', g); };
  const chooseStack = (st) => { setDrillStack(st); savePref('poker-trainer-situation-stack', st); };
  const choosePlayers = (pl) => { setDrillPlayers(pl); savePref('poker-trainer-situation-players', pl); };
  const chooseKind = (k) => { setDrillKind(k); savePref('poker-trainer-situation-kind', k); };
  const choosePos = (p) => { setDrillPos(p); savePref('poker-trainer-situation-position', p); };
  const chooseTexture = (t) => { setDrillTexture(t); savePref('poker-trainer-situation-texture', t); };
  const saveDrill = (name, filters) => {
    const { list } = addDrill(customDrills, name, filters);
    setCustomDrills(list); savePref(CUSTOM_DRILLS_KEY, JSON.stringify(list));
  };
  const deleteDrill = (id) => {
    const list = removeDrill(customDrills, id);
    setCustomDrills(list); savePref(CUSTOM_DRILLS_KEY, JSON.stringify(list));
  };
  // The welcome's "I'm new to poker" picks easy filters (preflop, first in).
  useEffect(() => {
    const on = (e) => {
      const d = e.detail || {};
      if (d.group) chooseGroup(d.group);
      if (d.kind) chooseKind(d.kind);
    };
    window.addEventListener(TRAINER_FILTERS_EVENT, on);
    return () => window.removeEventListener(TRAINER_FILTERS_EVENT, on);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const dealQuickSpot = (q) => {
    chooseGroup(q.group); chooseStack(q.stack); choosePlayers(q.players); chooseKind(q.kind); choosePos(q.pos); chooseTexture(q.texture ?? 'any');
    dealSituationHand({ ...q, texture: q.texture ?? 'any' });
  };

  // Coach mode: the key decision is graded and shown before it's played. The
  // move waits; Continue plays it, Try again takes it back. Off: as before.
  const coachStop = (move) => {
    if (coachPassRef.current) { coachPassRef.current = false; return false; }
    const d = drillRef.current;
    if (!d || d.multiway || decisions.length !== 0 || !settings.coach || coach) return false;
    const result = move.kind === 'raise' ? gradeSituationDecision(d, 'raise', move.total, { mixed: settings.mixed }) : gradeSituationDecision(d, move.action, 0, { mixed: settings.mixed });
    const owed = Math.max(0, oppSB - playerSB);
    const toCall = Math.min(owed, playerChips);
    setShowRaiseMenu(false);
    setCoach({ move, result, toCall, pot: pot - (owed - toCall), street: phase, retry: !!d.retry });
    extraRef.current = { ...extraRef.current, coach: move };
    writeNote();
    return true;
  };
  const coachContinue = () => {
    const c = coach;
    if (!c) return;
    setCoach(null);
    extraRef.current = { ...extraRef.current, coach: null };
    coachPassRef.current = true;
    if (c.move.kind === 'raise') handleRaise(c.move.total); else handleAction(c.move.action);
  };
  // Try again: the first try counts now (records, review queue); the hand
  // from here on is practice, and you choose again at the same table.
  const coachRetry = () => {
    const c = coach, d = drillRef.current;
    if (!c || !d) return;
    setCoach(null);
    extraRef.current = { ...extraRef.current, coach: null };
    if (!d.retry) {
      const dec = { street: c.street, action: c.move.kind === 'raise' ? 'raise' : c.move.action, board: getBoardAtStreet(game.board, phase), holeCards: [...game.holeCards], position: game.position, facingBet: c.toCall > 0, ...c.result };
      setStats(recordHand([dec]));
      recordKeyGrade(d, dec);
      d.retry = true;               // the same deal object the note holds
      d.resumeArgs.retry = true;
      // The try that counted, so the review can say how it went (the review's
      // own grades are the practice moves played after it).
      d.firstTry = firstTryOf(dec);
      d.resumeArgs.firstTry = d.firstTry;
      setDrill({ ...d });
      drillRef.current = d;
    }
    writeNote();
  };

  // A multiway spot's Try again: the first try counts now, the rest is practice.
  const multiwayRetry = (dec) => {
    const d = drillRef.current;
    if (!d?.multiway || d.retry) return;
    setStats(recordHand([dec]));
    recordKeyGrade(d, dec);
    d.retry = true;
    d.resumeArgs.retry = true;
    d.firstTry = firstTryOf(dec);
    d.resumeArgs.firstTry = d.firstTry;
    writeNote();
  };

  // A decision after the spot's key one, graded by the spot advisor (the same one
  // the key decision and the Review tab use) from the hand as it stands: the
  // stacks the spot was dealt with, the action so far (history: the log before
  // this move) and the board. The rules of thumb only if the advisor can't answer.
  const gradeLater = (action, board, history, raiseTo, ctx) => {
    const d = drillRef.current;
    const setup = d ? setupFromHeadsUp({
      heroPos: game.position, heroCards: game.holeCards, board, history,
      heroStart: d.stackStart, oppStart: d.oppStackStart, bigBlind: BIG_BLIND,
    }) : null;
    return adviseMove(setup, action, { raiseToChips: raiseTo, bigBlind: BIG_BLIND })
      ?? evaluateDecision(phase, action, game.holeCards, board, game.position, ctx);
  };

  const handleAction = (action) => {
    // A raise is still being answered, or the hand is already over.
    if (isResolvingRef.current || finishedIdRef.current === handIdRef.current) return;
    if (coachStop({ kind: 'action', action })) return;
    noteMove({ action });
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

    const historyBefore = getOpp().history;
    getOpp().playerAction(phase, action === 'call' && toCall === 0 ? 'check' : action, newPSB);

    // In a practice situation the first decision is the one the spot is about:
    // it's graded against the spot's own answer.
    const result   = drillRef.current && decisions.length === 0
      ? gradeSituationDecision(drillRef.current, action, 0, { mixed: settings.mixed })
      // Graded on what the call really costs (capped at your stack) and the pot it
      // can win (the opponent's bet above your all-in goes back to them).
      : gradeLater(action, board, historyBefore, 0, {
          pot: pot - (toCall - Math.min(toCall, playerChips)), toCall: Math.min(toCall, playerChips),
          tableBet: Math.max(oppSB, playerSB), stack: playerChips + playerSB,
          // Raising is locked while they're all in or the call takes your whole
          // stack; either way the call is your last decision (no re-raise advice).
          canRaise: !(oppChips <= 0 || playerChips <= toCall),
          callEndsBetting: toCall > 0 && (oppChips <= 0 || playerChips <= toCall),
        });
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
      const oppAct = toOppAct(getOpp().act({
        street: phase, board, pot: newPot, oppStack: newO, playerStack: newP,
        oppStreetBet: 0, playerStreetBet: 0,
      }));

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
          setOppAction({ ...oppAct, amount: betAmt, raise: phase === 'preflop' });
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

    // The button limped (completed the small blind): the big blind still has its
    // option to check or raise before the flop. It's only a limp when the
    // opponent hasn't acted yet this street (just posted the blind).
    const bbOption = phase === 'preflop' && game.position === 'BTN' && action === 'call' && toCall > 0
      && newP > 0 && newO > 0 && newPSB >= oppSB
      && !getOpp().history.some(e => e.street === 'preflop' && e.id === 'opp' && e.action !== 'post');
    if (bbOption) {
      const oppAct = toOppAct(getOpp().act({
        street: phase, board, pot: newPot, oppStack: newO, playerStack: newP,
        oppStreetBet: oppSB, playerStreetBet: newPSB,
      }));
      if (oppAct.action === 'bet' && oppAct.amount > oppSB) {
        // The big blind raises: the player answers it on the same street.
        const extra   = Math.min(oppAct.amount - oppSB, newO);
        const nextOSB = oppSB + extra;
        const nextO   = newO - extra;
        const nextPot = newPot + extra;
        setIsOppThinking(true);
        setOppAction(null);
        setPlayerChips(newP);
        setPlayerSB(newPSB);
        setPot(newPot);
        const handId = handIdRef.current;
        setTimeout(() => {
          if (handIdRef.current !== handId) return;
          setIsOppThinking(false);
          triggerOppBet(nextOSB); // full new total, like the other bets
          setOppChips(nextO);
          setPot(nextPot);
          setOppSB(nextOSB);
          setOppAction({ ...oppAct, amount: nextOSB, raise: true }); // the big blind raises its option
        }, 300);
        return;
      }
      // The big blind checks its option: on to the flop, as before.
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
    // A "raise" that doesn't go over the bet (your stack only covers the call, or
    // less) is a call — an all-in call when it's your whole stack. Played as a
    // raise it would ask the opponent to answer a negative raise.
    if (raiseTotal <= oppSB) { handleAction('call'); return; }
    if (coachStop({ kind: 'raise', total: raiseTotal })) return;
    noteMove({ action: 'raise', raiseTo: raiseTotal });
    isResolvingRef.current = true;
    const board  = getBoardAtStreet(game.board, phase);
    const extra  = raiseTotal - playerSB;
    const newPot = pot + extra;

    const historyBefore = getOpp().history;
    getOpp().playerAction(phase, oppSB === 0 && playerSB === 0 ? 'bet' : 'raise', raiseTotal);
    // An all-in opponent has nothing left to decide: they can't fold, their chips
    // are in (the extra over their bet comes back below).
    const oppAllIn  = oppChips <= 0;
    const resp      = oppAllIn ? { action: 'call' } : getOpp().respond({
      street: phase, board, pot: newPot, oppStack: oppChips, playerStack: playerChips - extra,
      oppStreetBet: oppSB, playerStreetBet: raiseTotal,
    });
    const oppFolded = !oppAllIn && resp.action === 'fold';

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
    const result    = drillRef.current && decisions.length === 0
      ? gradeSituationDecision(drillRef.current, 'raise', raiseTotal, { mixed: settings.mixed })
      : gradeLater('raise', board, historyBefore, raiseTotal, { pot, toCall: facedCall, tableBet: Math.max(oppSB, playerSB), raiseTo: raiseTotal, stack: playerChips + playerSB });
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
    setWinBanner(null);
    setIsAllInRunout(false);
    setPreAction(null);
    setPreActionCallCost(0);
    setPreActionOppSB(0);
  };

  // Execute queued pre-action when opponent finishes thinking.
  useEffect(() => {
    if (isOppThinking || !preAction || !STREETS.includes(phase)) return;
    if (showingOutcome || handOutcome) return;
    // Your raise is being answered: the betting round closes with it, so a move
    // queued meanwhile has no turn left on this street. Call it off rather than
    // let it fire on a later street.
    if (isResolvingRef.current) { clearQueued(); return; }

    const newToCall      = Math.max(0, oppSB - playerSB);
    const pendingAction  = preAction;
    const storedCallCost = preActionCallCost;

    setPreAction(null);
    setPreActionCallCost(0);
    setPreActionOppSB(0);

    if (pendingAction === 'fold') {
      // Nobody bet after all: a queued fold checks (as at the Bots table).
      handleAction(newToCall === 0 ? 'check' : 'fold');
    } else if (pendingAction === 'checkCall') {
      const valid = storedCallCost === 0 ? newToCall === 0 : newToCall <= storedCallCost;
      if (valid) handleAction(newToCall === 0 ? 'check' : 'call');
    } else if (pendingAction === 'callAny') {
      handleAction(newToCall === 0 ? 'check' : 'call');
    } else if (pendingAction === 'raise') {
      // Nothing to raise against an all-in opponent, nor when your stack only
      // covers the call (raising is locked then).
      if (oppChips > 0 && playerChips > newToCall) setShowRaiseMenu(true);
    }
  }, [isOppThinking, preAction]); // eslint-disable-line react-hooks/exhaustive-deps

  const visibleBoard = game ? getBoardAtStreet(game.board, phase) : [];
  const allVisible   = game ? [...game.holeCards, ...visibleBoard] : [];
  const handResult   = allVisible.length > 0 ? evaluateBestHand(allVisible) : null;
  // Before the flop "High Card" says nothing; name the starting hand instead.
  const heroLabel    = phase === 'preflop' && game ? startingHandName(game.holeCards) : handResult?.name;
  // What Call puts in: never more than your stack (owedToCall is the full bet).
  const { toCall, owed: owedToCall, allIn: callAllIn } = callCost(oppSB, playerSB, playerChips);

  // ── Idle screen ───────────────────────────────────────────────────────────────

  if (phase === 'idle') {
    const nextUsed = resolveFilters(drillGroup, { stack: drillStack, players: drillPlayers, kind: drillKind, pos: drillPos, texture: drillTexture });
    const nextHands = handsIn(nextUsed.spots, nextUsed.stack, nextUsed.kind, nextUsed.texture);
    return (
      // The Trainer's lobby: the side menu of filters on the left (above the
      // rest on a phone, under the Deal strip), the next spot, quick spots,
      // your accuracy and leaks, and the other ways to play.
      <div className="trainer-lobby">
        {/* Deal first: the screen opens on the thing you came to do. */}
        <section className="trainer-lobby-strip lobby-panel flex flex-wrap items-center justify-between gap-4 p-5 text-left" aria-label="Your next spot">
          {queueFocus ? (
            <div className="flex-1 min-w-[240px]"><QueueFocus focus={queueFocus} onStop={() => stopQueueRun('')} /></div>
          ) : leakFocus ? (
            <div className="flex-1 min-w-[240px]"><LeakFinder focus={leakFocus} focusScore={focusScore} onStop={stopLeakPractice} /></div>
          ) : (
            <div className="min-w-0">
              <p className="text-[14px]" style={{ color: 'var(--lobby-muted)' }}>Your next spot</p>
              <h2 className="text-[24px] lg:text-[28px] font-bold leading-tight mt-1">{spotLine({ ...nextUsed, group: drillGroup })}</h2>
              <p className="text-[14px] mt-1" style={{ color: 'var(--lobby-muted)' }}>
                <span className="font-medium" style={{ color: 'var(--lobby-green)' }}>{nextHands.toLocaleString('en-US')} situations</span>. Play it out, then see each decision graded.
              </p>
            </div>
          )}
          <button
            data-testid="deal-situation"
            onClick={dealSituationHand}
            className="lobby-btn shrink-0 text-[18px] lg:text-[20px]"
            style={{ padding: '14px 40px', minHeight: 52 }}
          >
            Deal hand
          </button>
        </section>

        <aside className="trainer-lobby-side rounded-xl py-4 px-2 space-y-4" aria-label="Practice menu"
          style={{ background: 'var(--lobby-side)', border: '1px solid var(--lobby-line)' }}>
          <div className="flex items-center gap-3 px-2">
            <span className="flex items-center justify-center rounded-lg" style={{ width: 36, height: 36, background: '#3a1210' }}>
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#ff5a4f" strokeWidth="2" aria-hidden="true"><circle cx="12" cy="12" r="8" /><circle cx="12" cy="12" r="4" /></svg>
            </span>
            <span className="text-[16px] font-medium">Practice spots</span>
          </div>
          {!leakFocus && (
            <SituationPicker group={drillGroup} onGroup={chooseGroup} stack={drillStack} onStack={chooseStack}
              players={drillPlayers} onPlayers={choosePlayers} kind={drillKind} onKind={chooseKind}
              pos={drillPos} onPos={choosePos} texture={drillTexture} onTexture={chooseTexture} onSaveDrill={saveDrill} stats={drillStats} />
          )}
          <div className="pt-3" style={{ borderTop: '1px solid var(--lobby-line)' }}>
            <DailyGoal status={practiceStatus(practiceDays, Date.now())} />
          </div>
        </aside>

        <div className="trainer-lobby-rest space-y-8">
          <ReviewQueue queue={queue} now={nowMs()} onDealDue={startQueueRun} onRetry={retryMistake} doneNote={queueDoneNote} />
          {!leakFocus && !queueFocus && <QuickSpots stats={drillStats} onDeal={dealQuickSpot} drills={customDrills} onRemoveDrill={deleteDrill} />}
          {!leakFocus && !queueFocus && (
            <WeeklyChallenges grades={spotGrades} saved={challengesSaved} now={nowMs()}
              onPractise={(f) => dealQuickSpot({ group: 'mix', stack: 'any', players: drillPlayers, kind: 'any', pos: 'any', texture: 'any', ...f })} />
          )}

          <section aria-label="Your game" className="grid gap-4 lg:grid-cols-5 items-start">
            <div className="lg:col-span-3"><StatsPanel stats={stats} onReset={setStats} /></div>
            <div className="lg:col-span-2">{!leakFocus && <LeakFinder result={leakResult} onPractice={practiceLeak} />}</div>
          </section>
          {!leakFocus && !queueFocus && <ProgressCard weeks={progressWeeks} grades={spotGrades} now={nowMs()} />}

          <PlayModes onOpen={onOpenMode} />
        </div>
      </div>
    );
  }

  // ── Showdown / hand review ────────────────────────────────────────────────────

  if (phase === 'showdown') {
    return (
      // On a computer: the review on the left, your stats beside it.
      <div className="space-y-6 desk-cols desk-wide-left">
        <div className="space-y-4">
        {setDone && drill && (
          <SetSummary summary={setDone} streak={practiceStatus(practiceDays, Date.now()).streak}
            onDrill={(fix) => { setSetDone(null); practiceLeak(fix); dealSituationHand(); }} />
        )}
        <Scorecard
          decisions={decisions}
          holeCards={game.holeCards}
          fullBoard={handEndPhase ? getBoardAtStreet(game.board, handEndPhase) : game.board}
          oppHoleCards={handOutcome && !drill?.multiway ? game.oppHoleCards : null}
          others={drill?.multiway ? mwResult?.others ?? null : null}
          handOutcome={handOutcome}
          chipDelta={chipDelta}
          onDealAgain={drill ? dealSituationHand : handleDealAgain}
          spot={drill ? {
            title: drill.situation.title,
            group: SITUATION_GROUPS.find(g => g.id === drill.situation.group)?.label,
            story: drill.situation.story,
            history: spotLog,
            depth: drill.multiway ? multiwayDepthInfo(drill) : depthInfo(drill),
            stacks: drill.multiway ? drill.seats : null,
            result: bbText(chipDelta),
            leak: drill.leakId && leakFocus?.id === drill.leakId ? { title: drill.leakTitle, ...focusScore } : null,
            retry: !!drill.retry,
            firstTry: drill.firstTry ?? drill.resumeArgs?.firstTry ?? null,
          } : null}
          onDone={drill ? finishSituations : null}
        />
        </div>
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
  // While bets fly in, the pot still shows what it held before them.
  const potOnTable = outgoingBets ? (outgoingBets.potBefore ?? collectedPot) : collectedPot;
  shownPotRef.current = potOnTable;

  // A practice situation's street, stack depth and how it got here, above the table
  // (beside it on a phone held sideways). The spot's name ("Value bet or check
  // back?") isn't shown while you play, since it hints at the answer; the review
  // names it. Your position shows beside your name.
  // street: the street being played. Once the hand moves past the spot's own
  // street the label follows it ("Turn"), with the spot's street beside it
  // ("Spot: Flop"). decided: you've acted, so the history's last line reads
  // as what you faced then, not what you face now.
  // A function, so a multiway spot (MultiwaySpot) draws it for its own street
  // and decisions.
  const renderBanner = (street, decided) => {
    if (!drill) return null;
    const streets = bannerStreets(drill.situation, street);
    return (
      <div data-testid="situation-banner" className="min-w-0 text-left px-1">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <p data-testid="situation-street" className="text-[10px] uppercase tracking-widest text-amber-400/90 font-semibold">
            {streets.now}
          </p>
          {streets.spot && (
            <span data-testid="situation-spot-street" className="text-[10px] text-gray-500">Spot: {streets.spot}</span>
          )}
          {!drill.multiway && <StackBadge depth={depthInfo(drill)} />}
          <SpotHistoryToggle log={spotLog} open={historyOpen} onToggle={() => setHistoryOpen(o => !o)} />
        </div>
        {/* Multiway: the effective stack and the stack of everyone still in, on one row
            when it fits, so the different depths are plain to see (the seats show the
            rest; the review lists every stack). */}
        {drill.multiway && (
          <div className="flex flex-wrap items-center gap-1 mt-1">
            <StackBadge depth={multiwayDepthInfo(drill)} compact />
            <SpotStacks inline seats={drill.seats.filter((_, i) => !drill.table.hand.players[i]?.folded)} />
          </div>
        )}
        {drill.leakTitle && (
          <p data-testid="situation-leak" className="text-[10px] text-amber-200/80 mt-0.5">Working on: {drill.leakTitle}</p>
        )}
        {/* Only a spot with no action yet tells its story here: a mid-hand spot's
            "How the hand got here" below already covers it. On short screens the
            story keeps to one line (index.css); a tap shows it all. */}
        {!spotLog?.midHand && (
          <p data-testid="situation-story" onClick={() => setStoryOpen(o => !o)}
            className={`situation-story text-[11px] leading-snug text-gray-400 mt-0.5 ${storyOpen ? 'open' : ''}`}>{drill.situation.story}</p>
        )}
        {/* Mid-hand spots: every action so far, street by street, with the board as it came. */}
        <SpotHistory log={spotLog} decided={decided} open={historyOpen} onToggle={() => setHistoryOpen(o => !o)} className="mt-1.5" />
      </div>
    );
  };
  const banner = renderBanner(phase, decisions.length > 0);

  if (phase === 'multiway' && drill?.multiway) {
    return (
      <MultiwaySpot key={handIdRef.current} deal={drill} banner={renderBanner} playerAvatar={playerAvatar} playerLook={playerLook} onFinished={finishMultiway}
        onSnapshot={onMultiwaySnapshot} coachOn={settings.coach} onCoachRetry={multiwayRetry} />
    );
  }

  const oppSeat = (
    <>
      {/* Opponent seat */}
      <div data-testid="opp-seat" className="w-fit mx-auto">
      <PlayerSeat
        variant="opp"
        avatarEmoji={OPP_AVATAR.emoji}
        avatarColor={OPP_AVATAR.color}
        // Once the hand is over (a fold or a showdown) their cards turn face up,
        // so you see what you were up against.
        cards={game?.oppHoleCards ?? []}
        faceDown={!(handOutcome || showingOutcome)}
        dealKey={dealKey}
        seatId="opp"
        chips={oppChips}
        actionBadge={
          isOppThinking
            ? <OppThinkingBadge />
            : oppAction && <OppActionBadge key={`${oppAction.action}-${oppAction.amount ?? 0}`} oppAction={oppAction} allIn={oppChips === 0} />
        }
      />
      </div>
    </>
  );
  const table = (
    <>
      {/* Oval poker table */}
      <PokerTable
        height={tableLook.height}
        // A computer screen: an oval with round ends, no wider than DESK_TABLE_ASPECT x its height.
        {...(desk || tall ? { radius: tableLook.height / 2, maxWidth: Math.round(tableLook.height * DESK_TABLE_ASPECT) } : {})}
        potTop={tableSpots.potTop}
        // The pot empties as the winnings leave it: the pot-win chip carries it away.
        pot={potOnTable > 0 && !potWinAnim?.length ? potOnTable : 0}
        playerBetAnim={playerBetAnim}
        playerBetX={PLAYER_BET_X}
        oppBetAnim={oppBetAnim}
        potWinAnim={potWinAnim}
      >
        <WinBanner win={winBanner} />
        {/* Opponent bet — suppressed while its own bet-fly or the collect ghost is in
            flight, so the static pile never coexists with either (matches BotPractice's
            guard; DealMeIn's setOppSB can already reflect the new total, via handleRaise,
            in the same render the bet-fly starts). */}
        {oppSB > 0 && !oppBetAnim && !oppBetPending && !outgoingBets && (
          // Label beside the chips: with the label underneath, a tall stack's amount
          // ended up under the community cards (top: 44) and couldn't be read.
          <div data-testid="bet-chip-opp" className="absolute left-1/2 -translate-x-1/2" style={{ top: 10 }}>
            <ChipStack amount={oppSB} size="sm" labelSide="right" />
          </div>
        )}

        {/* Community cards */}
        <div className="absolute left-1/2 -translate-x-1/2 flex gap-1.5" style={{ top: tableSpots.boardTop }}>
          {[0, 1, 2, 3, 4].map(i => {
            const isRevealed = i < visibleBoard.length;
            return (
              isRevealed ? (
                <Card
                  key={`${dealKey}-c${i}-${isRevealed}`}
                  card={game.board[i]}
                  faceDown={false}
                  size={tableLook.card}
                  animDelay={communityDelay(i)}
                />
              ) : (
                // Empty slot outline: an undealt card is not a face-down card.
                <div
                  key={`${dealKey}-c${i}-empty`}
                  data-testid="board-slot-empty"
                  aria-hidden="true"
                  className="rounded-lg"
                  style={{ width: tableLook.slot.w, height: tableLook.slot.h, border: '1.5px dashed rgba(255,255,255,0.14)' }}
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
               className="absolute -translate-x-1/2"
               style={{ bottom: 14, left: `calc(50% + ${PLAYER_BET_X}px)` }}>
            <div className="chip-collect-to-pot" style={collectVars(outgoingBets.playerToPot, { dx: -PLAYER_BET_X, dy: -60 })}>
              <ChipStack amount={outgoingBets.playerBet} size="sm" />
            </div>
          </div>
        )}

        {/* Player bet — at bottom: 14, left of centre (PLAYER_BET_X) so a tall pile
            never runs into the pot; same suppression guard as the opponent's */}
        {playerSB > 0 && !playerBetAnim && !outgoingBets && (
          <div data-testid="bet-chip-player" className="absolute -translate-x-1/2" style={{ bottom: 14, left: `calc(50% + ${PLAYER_BET_X}px)` }}>
            <ChipStack amount={playerSB} size="sm" />
          </div>
        )}

        {/* No grey cover at the end of a hand: the table stays as it is while the
            pot goes to the winner and the review opens. */}
      </PokerTable>
    </>
  );
  const heroSeat = (
    <>
      {/* Player seat */}
      <PlayerSeat
        variant="hero"
        avatarNode={<SeatAvatar avatarId={playerAvatar} size={38} look={playerLook} />}
        cards={game.holeCards}
        faceDown={false}
        dealKey={dealKey}
        seatId="player"
        chips={playerChips}
        name={playerName || 'You'}
        label={heroLabel}
        chipFlash={chipFlash}
        badge={<PositionBadge position={game.position} />}
      />
    </>
  );
  const streetRow = (
    <>
      {/* Street progress (and the street's name for screen readers) */}
      <span className="sr-only">{STREET_LABEL[phase]}</span>
      <StreetIndicator currentStreet={phase} decisions={decisions} hideResults />
    </>
  );
  const actionBar = (
    <>
      {/* Action buttons — sticky bottom bar so they stay under your thumb */}
      <div data-testid="action-bar" className="action-bar sticky bottom-0 z-30 -mx-3 px-3 pt-2">
      <div key={phase} className={`relative ${!handOutcome && !showingOutcome ? 'action-ready' : ''}`}>
        {coach && <CoachPanel coach={coach} bigBlind={BIG_BLIND} onContinue={coachContinue} onRetry={coachRetry} />}
        {!coach && showRaiseMenu && (
          <RaiseMenu
            pot={pot}
            playerSB={playerSB}
            oppSB={oppSB}
            playerChips={playerChips}
            onRaise={handleRaise}
            onCancel={() => setShowRaiseMenu(false)}
          />
        )}
        {!coach && <ActionButtons
          onAction={(a) => a === 'raise' ? setShowRaiseMenu(true) : handleAction(a)}
          disabled={!!handOutcome || showingOutcome || isOppThinking}
          toCall={toCall}
          callAllIn={callAllIn}
          chipsIn={playerSB}
          // Locked against an all-in opponent, and when calling already puts
          // your whole stack in (there is nothing left to raise with).
          raiseLocked={oppChips <= 0 || playerChips <= owedToCall}
        />}
        {isOppThinking && !showingOutcome && (
          <PreActionButtons
            toCall={toCall}
            callAllIn={callAllIn}
            chipsIn={playerSB}
            preAction={preAction}
            onPreAction={(action) => {
              setPreAction(action);
              // The full amount owed: a bigger bet before your turn calls off the queued call.
              setPreActionCallCost(owedToCall);
              setPreActionOppSB(oppSB);
            }}
          />
        )}
      </div>
      </div>
    </>
  );

  // Phones held sideways: the table on the left, your seat and buttons beside it.
  // The opponent's seat sits up against the table's top rail there.
  if (side) {
    return (
      <div className="table-screen-side pt-1">
        <div>
          <div className="relative" style={{ zIndex: 6, marginBottom: -10 }}>{oppSeat}</div>
          {table}
        </div>
        <div className="table-side">
          {banner}
          {heroSeat}
          {streetRow}
          {actionBar}
        </div>
      </div>
    );
  }
  const tableColumn = (
    <>
      {/* Up against the table's top rail, so the table and buttons fit short screens. */}
      <SceneScale scale={desk ? deskScale : 1} className="space-y-2">
        <div className="relative" style={{ zIndex: 6, marginBottom: -10 }}>{oppSeat}</div>
        {table}
        {heroSeat}
      </SceneScale>
      {streetRow}
      {actionBar}
    </>
  );
  // Computer screens: the situation's story and how the hand got here in a column
  // on the left, the table and your buttons beside it.
  if (desk && banner) {
    return (
      <div className="desk-hand">
        <div className="desk-aside">{banner}</div>
        <div className="space-y-2 desk-table">{tableColumn}</div>
      </div>
    );
  }
  return (
    <div className="space-y-2">
      {banner}
      {tableColumn}
    </div>
  );
}

export default forwardRef(DealMeIn);
