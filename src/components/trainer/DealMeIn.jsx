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
  compareHands,
  BIG_BLIND, SMALL_BLIND,
} from '../../engine/constants';
import { createTrainerOpponent } from '../../engine/botBrain/tableBots.js';
import { createDeck, getBoardAtStreet } from '../../engine/gtoLogic';
import { evaluateBestHand } from '../../engine/handEvaluator';
import { evaluateDecision } from '../../engine/decisionAnalyzer';
import { loadStats, recordHand, loadDrillStats, recordDrill, loadPref, savePref } from '../../platform/storage';
import {
  SITUATION_GROUPS, SITUATION_BY_ID, pickSituation, dealSituation,
  gradeSituationDecision, bbText,
} from '../../engine/situations.js';
import { testOverrides } from '../../engine/testOverrides.js';
import SituationPicker from './SituationPicker';
import { offsetToPot, offsetToPotFromEdge, collectVars } from '../../ui/chipFlight';
import { SHOWDOWN_HOLD_MS, WIN_FLIGHT_MS, COLLECT_LANDED_MS, COLLECT_CLEAR_MS, slowWinMoment } from '../../ui/winMoment';
import WinBanner from '../shared/WinBanner';
import { SeatAvatar } from '../shared/PlayerAvatars';
import { PositionBadge, OppActionBadge, OppThinkingBadge } from './TrainerBadges';
import { startingHandName } from '../../engine/handNames.js';
import { useSideLayout } from '../shared/useTableFit';

// Your bet pile sits this far left of the table's centre: centred, a tall pile
// (a big bet, postflop) ran into the pot pill above it.
const PLAYER_BET_X = -84;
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

// ── Main component ─────────────────────────────────────────────────────────────

function DealMeIn({ playerAvatar = 'fox', playerName = '', onHandActiveChange }, ref) {
  const [phase, setPhase]           = useState('idle');
  const side = useSideLayout(); // phone held sideways: buttons beside the table
  const [storyOpen, setStoryOpen] = useState(false); // short screens: the situation's whole story
  const [game, setGame]             = useState(null);
  const [decisions, setDecisions]   = useState([]);
  const [stats, setStats]           = useState(() => loadStats());
  const [showRaiseMenu, setShowRaiseMenu] = useState(false);
  // The opponent's brain (traits, mood, what it has learned about you). A new
  // opponent sits down after a rebuy.
  const oppRef      = useRef(null);
  const oppStackRef = useRef(0);   // opponent's stack at the start of the hand
  // Practice situations: the dealt spot (null for a regular hand). Each spot has
  // its own stacks and its own opponent; the regular practice chips wait in
  // savedChipsRef and come back when you finish practising.
  const [drill, setDrill]           = useState(null);
  const drillRef                    = useRef(null);
  const drillOppRef                 = useRef(null);
  const savedChipsRef               = useRef(null);
  const recentSpotsRef              = useRef([]);
  const [drillGroup, setDrillGroup] = useState(() => loadPref('poker-trainer-situation-group', 'mix'));
  const [drillStats, setDrillStats] = useState(() => loadDrillStats());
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
    };
  });

  // Tell App while a hand is being played, so switching tabs asks first.
  const handLive = ['preflop', 'flop', 'turn', 'river'].includes(phase) && !handOutcome && !showingOutcome;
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
    setTimeout(() => setOutgoingBets(cur => (cur?.id === id ? null : cur)), COLLECT_CLEAR_MS);
    return true;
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
    setOppBetPending(false);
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
    setStats(recordHand(allDecisions));
    if (spot) setDrillStats(recordDrill(spot.situation.id, !!allDecisions[0]?.isCorrect));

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
        setWinBanner({ handName, amount: currentPot });
      }
      // Start the winnings only once the last bets have landed in the pot (see
      // COLLECT_LANDED_MS): at 480ms they could still be sliding in.
      const collectDelay = (collecting ? COLLECT_LANDED_MS : 0) + (bigWin ? SHOWDOWN_HOLD_MS : 0);
      setTimeout(() => {
        if (!live()) return;
        // Array shape to match PokerTable's shared potWinAnim?.map(...) render —
        // a single object here previously threw "potWinAnim?.map is not a function"
        // and crashed the table on every win.
        // A split pot goes half to each player.
        const toPlayerAnim = { animClass: bigWin ? 'chip-fly-pot-player chip-fly-slow' : 'chip-fly-pot-player', seatId: 'player', to: '[data-testid="chip-player"]' };
        const toOppAnim    = { animClass: 'chip-fly-pot-opp', seatId: 'opp', to: '[data-testid="chip-opp"]' };
        const flightId = Date.now() * 10;
        setPotWinAnim(outcome === 'tie'
          ? [{ ...toPlayerAnim, id: flightId, amount: finalP - pChips }, { ...toOppAnim, id: flightId + 1, amount: finalO - oChips }]
          : [{ ...(toPlayer ? toPlayerAnim : toOppAnim), id: flightId, amount: currentPot }]);

        setTimeout(() => {
          if (!live()) return;
          // Arc has landed — pay the winner and flash their stack
          setPlayerChips(finalP);
          setOppChips(finalO);
          setChipFlash(outcome === 'tie' ? null : toPlayer ? 'win' : 'lose');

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

  const dealHand = () => {
    // The Deal button can be pressed again before the first deal re-renders.
    if (STREETS.includes(phase)) return;
    if (drillRef.current || savedChipsRef.current) return; // finish the situations first (handleDealAgain)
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
    const opp = getOpp();
    opp.newHand({ oppPos: playerPos === 'BTN' ? 'BB' : 'BTN', hole: oppHole, oppPosted, playerPosted });
    oppStackRef.current = oChips;
    const oppAct = playerPos === 'BTN' ? null : toOppAct(opp.act({
      street: 'preflop', board: [], pot: startPot, oppStack: newO, playerStack: newP,
      oppStreetBet: oppPosted, playerStreetBet: playerPosted,
    }, { noFold: true }), BIG_BLIND);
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
    setOppBetPending(false);
    setPlayerActedFirst(false);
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
    setGame({ holeCards: playerHole, board, position: playerPos, oppHoleCards: oppHole });
    setPhase('preflop');

    if (oppAct?.action === 'bet') triggerOppBet(oppAct.amount);
  };

  // Deals a practice situation: the cards, pot, stacks and the action so far are
  // set up from the spot, and the hand plays on from the player's decision.
  const dealSituationHand = () => {
    if (STREETS.includes(phase)) return;
    const ov = testOverrides().trainerSituation; // 'spot-id' or 'spot-id#variant'
    const [ovId, ovVariant] = ov ? String(ov).split('#') : [];
    const sit = SITUATION_BY_ID[ovId] ?? pickSituation(drillGroup, recentSpotsRef.current);
    const d = dealSituation(sit, { variantIndex: ovVariant !== undefined ? Number(ovVariant) : undefined });
    if (!d) return;
    handIdRef.current += 1;
    recentSpotsRef.current = [...recentSpotsRef.current, sit.id].slice(-6);
    if (!savedChipsRef.current) savedChipsRef.current = { p: playerChips, o: oppChips };

    const opp = createTrainerOpponent({ bigBlind: BIG_BLIND });
    const heroBTN = d.position === 'BTN';
    opp.newHand({ oppPos: heroBTN ? 'BB' : 'BTN', hole: d.oppHoleCards,
      oppPosted: heroBTN ? BIG_BLIND : SMALL_BLIND, playerPosted: heroBTN ? SMALL_BLIND : BIG_BLIND });
    opp.setHistory(d.history);
    drillOppRef.current = opp;
    oppStackRef.current = d.stackStart;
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
  };

  // Back to the Trainer's start screen from a situation: the regular practice
  // chips come back.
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

  const chooseGroup = (g) => { setDrillGroup(g); savePref('poker-trainer-situation-group', g); };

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

    getOpp().playerAction(phase, action === 'call' && toCall === 0 ? 'check' : action, newPSB);

    // In a practice situation the first decision is the one the spot is about:
    // it's graded against the spot's own answer.
    const result   = drillRef.current && decisions.length === 0
      ? gradeSituationDecision(drillRef.current, action)
      : evaluateDecision(phase, action, game.holeCards, board, game.position, { pot, toCall, tableBet: Math.max(oppSB, playerSB), stack: playerChips + playerSB });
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

    getOpp().playerAction(phase, oppSB === 0 && playerSB === 0 ? 'bet' : 'raise', raiseTotal);
    const resp      = getOpp().respond({
      street: phase, board, pot: newPot, oppStack: oppChips, playerStack: playerChips - extra,
      oppStreetBet: oppSB, playerStreetBet: raiseTotal,
    });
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
    const result    = drillRef.current && decisions.length === 0
      ? gradeSituationDecision(drillRef.current, 'raise', raiseTotal)
      : evaluateDecision(phase, 'raise', game.holeCards, board, game.position, { pot, toCall: facedCall, tableBet: Math.max(oppSB, playerSB), raiseTo: raiseTotal, stack: playerChips + playerSB });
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

  const handleRebuy = () => {
    handIdRef.current += 1;
    drillRef.current = null;
    savedChipsRef.current = null;
    setDrill(null);
    oppRef.current = null; // a new opponent sits down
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
    return (
      <div className="space-y-4">
        {/* Deal first: the screen opens on the thing you came to do. */}
        <div className="text-center space-y-3 pt-2">
          <div>
            <h2 className="text-xl font-bold text-white">Practice Situations</h2>
            <p className="text-sm text-gray-400 mt-1 max-w-xs mx-auto">
              Get dealt into a set-up spot, play it out, then see how you handled it.
            </p>
          </div>

          <SituationPicker group={drillGroup} onGroup={chooseGroup} stats={drillStats} />

          <button
            data-testid="deal-situation"
            onClick={dealSituationHand}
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
          <button
            type="button"
            data-testid="deal-regular"
            onClick={dealHand}
            className="text-xs text-gray-400 hover:text-white underline underline-offset-2"
          >
            Play a regular hand instead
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
          <p className="text-[10px] text-gray-500 mt-2">Practice chips for regular Trainer hands, separate from your bank. Situations use their own stacks.</p>
        </div>

        <StatsPanel stats={stats} onReset={setStats} />
      </div>
    );
  }

  // ── Showdown / hand review ────────────────────────────────────────────────────

  if (phase === 'showdown') {
    const gameOver    = !drill && (playerChips <= 0 || oppChips <= 0);
    if (gameOver) return <GameOver playerChips={playerChips} oppChips={oppChips} onRebuy={handleRebuy} stats={stats} />;
    return (
      <div className="space-y-6">
        <Scorecard
          decisions={decisions}
          holeCards={game.holeCards}
          fullBoard={handEndPhase ? getBoardAtStreet(game.board, handEndPhase) : game.board}
          oppHoleCards={handOutcome === 'win' || handOutcome === 'lose' || handOutcome === 'split' ? game.oppHoleCards : null}
          handOutcome={handOutcome}
          chipDelta={chipDelta}
          onDealAgain={drill ? dealSituationHand : handleDealAgain}
          spot={drill ? {
            title: drill.situation.title,
            group: SITUATION_GROUPS.find(g => g.id === drill.situation.group)?.label,
            story: drill.situation.story,
            result: bbText(chipDelta),
          } : null}
          onDone={drill ? finishSituations : null}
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
  // While bets fly in, the pot still shows what it held before them.
  const potOnTable = outgoingBets ? (outgoingBets.potBefore ?? collectedPot) : collectedPot;
  shownPotRef.current = potOnTable;

  // A practice situation's name and story, above the table (beside it on a phone
  // held sideways). Your position shows beside your name.
  const banner = drill ? (
    <div data-testid="situation-banner" className="min-w-0 text-left px-1">
      <p className="text-[10px] uppercase tracking-widest text-amber-400/90 font-semibold">
        {SITUATION_GROUPS.find(g => g.id === drill.situation.group)?.label} · {drill.situation.title}
      </p>
      {/* On short screens the story keeps to one line (index.css); a tap shows it all. */}
      <p data-testid="situation-story" onClick={() => setStoryOpen(o => !o)}
        className={`situation-story text-[11px] leading-snug text-gray-400 mt-0.5 ${storyOpen ? 'open' : ''}`}>{drill.situation.story}</p>
    </div>
  ) : null;

  const oppSeat = (
    <>
      {/* Opponent seat */}
      <div data-testid="opp-seat" className="w-fit mx-auto">
      <PlayerSeat
        variant="opp"
        avatarEmoji={OPP_AVATAR.emoji}
        avatarColor={OPP_AVATAR.color}
        faceDown={true}
        dealKey={dealKey}
        seatId="opp"
        chips={oppChips}
        actionBadge={
          isOppThinking
            ? <OppThinkingBadge />
            : oppAction && <OppActionBadge key={`${oppAction.action}-${oppAction.amount ?? 0}`} oppAction={oppAction} />
        }
      />
      </div>
    </>
  );
  const table = (
    <>
      {/* Oval poker table */}
      <PokerTable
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
    </>
  );
  const heroSeat = (
    <>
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
  return (
    <div className="space-y-2">
      {banner}
      {/* Up against the table's top rail, so the table and buttons fit short screens. */}
      <div className="relative" style={{ zIndex: 6, marginBottom: -10 }}>{oppSeat}</div>
      {table}
      {heroSeat}
      {streetRow}
      {actionBar}
    </div>
  );
}

export default forwardRef(DealMeIn);
