import { useState, useEffect, useRef } from 'react';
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
  BIG_BLIND, SMALL_BLIND, fmt, BOT_STYLES, BOT_STYLE_IDS,
} from '../../lib/poker/gameState';
import { createDeck, getBoardAtStreet } from '../../lib/gtoLogic';
import { evaluateBestHand } from '../../lib/handEvaluator';
import { HERO_AVATAR } from '../../lib/poker/theme';
import { loadBotChips, saveBotChips } from '../../lib/storage';
import {
  initHandRecord, recordAction, recordBotDiff,
  finalizeHandRecord, saveHandToHistory,
} from '../../lib/handHistory';
import { evaluateDecision } from '../../lib/decisionAnalyzer';
import HandHistoryPanel from './HandHistoryPanel';

const TABLE_MIN = 100_000; // 100 big blinds — realistic minimum buy-in
const STREET_RAISE_CAP = 4; // max aggressive actions per street; prevents unbounded re-raise loops

const BOT_NAMES = ['Alex', 'Blake', 'Casey', 'Drew', 'Ellis'];

// ── Helpers ───────────────────────────────────────────────────────────────────

function makeBot(i) {
  const _to       = typeof window !== 'undefined' ? (window.__POKER_TEST_OVERRIDES__ ?? {}) : {};
  const testChips = _to.chips  ?? null;
  const testStyle = _to.botStyle ?? null;
  return {
    id: i, name: BOT_NAMES[i],
    style: testStyle ? (BOT_STYLES[testStyle] ?? BOT_STYLES.gto) : BOT_STYLES[BOT_STYLE_IDS[Math.floor(Math.random() * BOT_STYLE_IDS.length)]],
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

// position is stored on each bot as bot.position (assigned in dealHand).
// When a raise response returns 'raise', treat it as a call-equivalent for chip
// accounting (the 3-bet amount is the new tableBet); this unifies the two code paths.
function botStreetAction(street, bots, board, runningPot, initialTableBet = 0) {
  let tableBet = Math.max(initialTableBet, bots.reduce((m, b) => (!b.folded ? Math.max(m, b.streetBet) : m), 0));
  const updated = bots.map(b => ({ ...b }));

  for (let i = 0; i < updated.length; i++) {
    const bot = updated[i];
    if (bot.folded) continue;
    const alreadyIn = bot.streetBet;

    if (alreadyIn >= tableBet) {
      const act = getOppAction(street, bot.holeCards, board, runningPot, bot.ctx, bot.style, bot.position || null);
      if (act.action === 'bet' && act.amount > tableBet) {
        const extra    = Math.min(act.amount - alreadyIn, bot.chips);
        const newTotal = alreadyIn + extra;
        tableBet       = newTotal;
        runningPot    += extra;
        updated[i]     = { ...bot, chips: bot.chips - extra, streetBet: newTotal, ctx: updCtx(bot.ctx, street, act) };
      }
    } else {
      // Bot is all-in with 0 chips — already committed; cannot fold or call more.
      if (bot.chips <= 0) continue;

      // Test hook: force specific bot indices to fold preflop (open or raise-response).
      if (street === 'preflop' && typeof window !== 'undefined' && window.__POKER_TEST_OVERRIDES__?.preflopFoldIndices?.includes(i)) {
        updated[i] = { ...bot, folded: true };
        continue;
      }

      // BUG D FIX: preflop with only blinds posted is an "unopened" pot.
      // bots in that situation are opening, not responding to a raise —
      // use open-raise ranges (getOppAction), not 3-bet-response ranges.
      const isUnopenedPreflop = street === 'preflop' && tableBet <= BIG_BLIND;

      if (isUnopenedPreflop) {
        // Test hook: force call regardless (limps to BB).
        if (typeof window !== 'undefined' && window.__POKER_TEST_OVERRIDES__?.botCall) {
          const actual = Math.min(tableBet - alreadyIn, bot.chips);
          runningPot  += actual;
          updated[i]   = { ...bot, chips: bot.chips - actual, streetBet: alreadyIn + actual };
        } else {
          const act = getOppAction(street, bot.holeCards, board, runningPot, bot.ctx, bot.style, bot.position || null);
          if (act.action === 'bet' && act.amount > tableBet) {
            const extra    = Math.min(act.amount - alreadyIn, bot.chips);
            const newTotal = alreadyIn + extra;
            tableBet       = newTotal;
            runningPot    += extra;
            updated[i]     = { ...bot, chips: bot.chips - extra, streetBet: newTotal, ctx: updCtx(bot.ctx, street, act) };
          } else {
            // Call / limp to the big blind.
            const actual  = Math.min(tableBet - alreadyIn, bot.chips);
            runningPot   += actual;
            updated[i]    = { ...bot, chips: bot.chips - actual, streetBet: alreadyIn + actual };
          }
        }
      } else {
        const resp = getOppRaiseResponse(street, bot.holeCards, board, tableBet, alreadyIn, runningPot, bot.ctx, bot.style, bot.position || null);
        if (resp.action === 'fold') {
          updated[i] = { ...bot, folded: true };
        } else {
          // Both 'call' and 'raise' commit chips; raise sets a new tableBet.
          const targetBet = resp.action === 'raise' ? Math.min(resp.amount, alreadyIn + bot.chips) : tableBet;
          const actual    = Math.min(targetBet - alreadyIn, bot.chips);
          runningPot     += actual;
          const newTotal  = alreadyIn + actual;
          if (resp.action === 'raise' && newTotal > tableBet) tableBet = newTotal;
          updated[i]      = { ...bot, chips: bot.chips - actual, streetBet: newTotal };
        }
      }
    }
  }

  // Second pass: catch bots who checked before a later raise
  for (let i = 0; i < updated.length; i++) {
    const bot = updated[i];
    if (bot.folded || bot.streetBet >= tableBet || bot.chips <= 0) continue;
    const resp = getOppRaiseResponse(street, bot.holeCards, board, tableBet, bot.streetBet, runningPot, bot.ctx, bot.style, bot.position || null);
    if (resp.action === 'fold') {
      updated[i] = { ...bot, folded: true };
    } else {
      const actual  = Math.min(tableBet - bot.streetBet, bot.chips);
      runningPot   += actual;
      updated[i]    = { ...bot, chips: bot.chips - actual, streetBet: bot.streetBet + actual };
    }
  }

  const prevTotal = bots.reduce((s, b) => s + b.streetBet, 0);
  const newTotal  = updated.reduce((s, b) => s + b.streetBet, 0);
  return { updatedBots: updated, tableBet, potAdded: newTotal - prevTotal };
}

function computeRevealSteps(startBots, endBots) {
  const steps   = [];
  const working = startBots.map(b => ({ ...b }));
  for (let i = 0; i < endBots.length; i++) {
    if (
      endBots[i].folded    !== working[i].folded   ||
      endBots[i].streetBet !== working[i].streetBet ||
      endBots[i].chips     !== working[i].chips
    ) {
      working[i] = { ...endBots[i] };
      steps.push(working.map(b => ({ ...b })));
    }
  }
  return steps;
}

// Splits total pot into side pots based on each participant's investment.
// participants: [{ id, investment, folded, holeCards }]
function buildSidePots(participants) {
  const sorted = [...participants].sort((a, b) => a.investment - b.investment);
  const pots = [];
  let prevLevel = 0;
  for (const p of sorted) {
    if (p.investment <= prevLevel) continue;
    const tier     = p.investment - prevLevel;
    const count    = participants.filter(q => q.investment > prevLevel).length;
    const eligible = participants.filter(q => !q.folded && q.investment >= p.investment);
    if (count > 0 && eligible.length > 0) pots.push({ amount: tier * count, eligible });
    prevLevel = p.investment;
  }
  return pots;
}

// Returns the winner(s) of a single pot among eligible participants.
function findPotWinners(eligible, board) {
  if (eligible.length === 0) return [];
  if (eligible.length === 1) return eligible;
  let winners = [eligible[0]];
  for (const p of eligible.slice(1)) {
    const cmp = compareHands([...p.holeCards, ...board], [...winners[0].holeCards, ...board]);
    if (cmp === 'win')        winners = [p];
    else if (cmp === 'split') winners.push(p);
  }
  return winners;
}

// ── Ellipse seat model ───────────────────────────────────────────────────────────
// Single source of truth for EVERY seat and bet-chip position. The player always
// occupies the bottom of the ellipse (angle 180°, 0°=top, clockwise) — which is
// exactly where the hero seat already renders, so the player's own rendering is
// unchanged. Bots fill the remaining N slots evenly spaced around the rest of the
// ellipse. Seat (avatar) and bet-chip positions are the SAME angle at two different
// radii, computed from this one formula — they cannot diverge by construction,
// unlike the old system (avatars in an independently-centered flex row, bet-chips
// at a hardcoded percentage-of-table-width) which never actually matched, confirmed
// misaligned at every bot count tested. No live DOM measurement is needed for this
// (contrast with getBotSeatOffset below, which targets pot-award at the winning
// seat and genuinely needs a live measurement since amounts/seats vary at runtime).
//
// Percentages are of the table element's own width/height — both axes scale
// independently and automatically with the table's actual (responsive) size.
//
// CHIP_* MUST be SEAT_* scaled by the same fraction on both axes (not independently
// chosen) — otherwise a chip and its seat land at different angles from center
// instead of on the same ray, since sin/cos scaled by different X:Y ratios rotates
// the point rather than just moving it along the seat's own ray. Confirmed this
// exact bug happened on the first implementation (68:92 vs 40:46 are different
// ratios) — chips rendered clearly off the line from seat to center.
const SEAT_RX = 48, SEAT_RY = 58; // seat (avatar) ellipse — outside the felt/rail
const CHIP_FRACTION = 0.58;       // how far from center to seat the chip sits
const CHIP_RX = SEAT_RX * CHIP_FRACTION, CHIP_RY = SEAT_RY * CHIP_FRACTION;

function seatAngleDeg(botIndex, botCount) {
  const totalSeats = botCount + 1; // + the player, fixed at 180°
  const step = 360 / totalSeats;
  return (180 + (botIndex + 1) * step) % 360;
}

function ellipsePercent(angleDeg, rx, ry) {
  const rad = (angleDeg * Math.PI) / 180;
  return { left: `${50 + rx * Math.sin(rad)}%`, top: `${50 - ry * Math.cos(rad)}%` };
}

function getBotSeatStyle(botIndex, botCount) {
  const { left, top } = ellipsePercent(seatAngleDeg(botIndex, botCount), SEAT_RX, SEAT_RY);
  return { position: 'absolute', left, top, transform: 'translate(-50%, -50%)' };
}

// Single source of truth for a bot's bet-chip position — used by the static
// bet-chip render, the collect ghost (captureOutgoingBets), and the bet-fly
// landing position, so all three are always pixel-identical by construction.
function getBotBetChipStyle(botIndex, botCount) {
  const { left, top } = ellipsePercent(seatAngleDeg(botIndex, botCount), CHIP_RX, CHIP_RY);
  return { left, top, transform: 'translate(-50%, -50%)' };
}

// Compute the pixel offset from the pot center (top:118px in the table) to a bot's seat.
// Used to drive the --pot-dx / --pot-dy CSS variables on chip-fly-pot-target animations.
function getBotSeatOffset(botId) {
  const tableEl = document.querySelector('[data-testid="poker-table"]');
  const seatEl  = document.querySelector(`[data-testid="bot-seat-${botId}"]`);
  if (!tableEl || !seatEl) return { dx: 0, dy: -60 };
  const tr = tableEl.getBoundingClientRect();
  const sr = seatEl.getBoundingClientRect();
  return {
    dx: (sr.left + sr.width  / 2) - (tr.left + tr.width  / 2),
    dy: (sr.top  + sr.height / 2) - (tr.top  + 118),
  };
}

// ── Main component ─────────────────────────────────────────────────────────────

export default function BotPractice() {
  const [phase, setPhase]                     = useState('setup');
  const [botCount, setBotCount]               = useState(5);
  const [bots, setBots]                       = useState([]);
  const [playerChips, setPlayerChips]         = useState(() => loadBotChips().player);
  const [playerHoleCards, setPlayerHoleCards] = useState([]);
  const [fullBoard, setFullBoard]             = useState([]);
  const [pot, setPot]                         = useState(0);
  const [tableBet, setTableBet]               = useState(0);
  const [playerStreetBet, setPlayerStreetBet] = useState(0);
  const [dealKey, setDealKey]                 = useState(0);
  const [showRaiseMenu, setShowRaiseMenu]     = useState(false);
  const [showHistory,  setShowHistory]        = useState(false);
  const [result, setResult]                   = useState(null);
  const [chipFlash, setChipFlash]             = useState(null);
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
  const [botRevealStep, setBotRevealStep]     = useState(null);
  const [resultBoardStreet, setResultBoardStreet] = useState('river');

  const [heroFolding, setHeroFolding]     = useState(false); // triggers card fold-away animation
  const [playerBetAnim, setPlayerBetAnim] = useState(null);
  const [botBetAnim, setBotBetAnim]       = useState(null);
  const [potWinAnim, setPotWinAnim]       = useState(null);
  // Snapshot of bet stacks being collected into the pot — rendered as ghost elements
  // with CSS collect animations so the actual stacks visually slide toward center.
  const [outgoingBets, setOutgoingBets]   = useState(null);

  const handStartChipsRef    = useRef(STARTING_CHIPS);
  const playerActsFirstRef   = useRef(false); // true when player (BB) acts before bots postflop
  const currentDealerIdxRef  = useRef(0);     // dealer seat index for the current hand
  const playerPositionRef    = useRef(null);  // player's position name for the current hand
  const reserveChipsRef    = useRef(0); // chips left in bank (not at table)
  const dealerIdxRef       = useRef(0); // rotates each hand: seat 0=player, 1..N=bots
  const handNumRef         = useRef(0);  // monotonic hand counter (1-based)
  const handRecordRef      = useRef(null); // in-flight hand history record; null between hands
  const [buyIn, setBuyIn]  = useState(() => Math.max(TABLE_MIN, loadBotChips().player));
  const [buyInText, setBuyInText] = useState(() => Math.max(TABLE_MIN, loadBotChips().player).toLocaleString());

  const triggerPlayerBet = (amount) => {
    setPlayerBetAnim({ id: Date.now(), amount });
    // Clear just after the 340ms chip-arc-player animation ends so the chip
    // doesn't linger frozen on the table when the next street starts.
    setTimeout(() => setPlayerBetAnim(null), 380);
  };
  // amount is the bot's full new streetBet total (not the delta) so the ghost's own
  // number matches exactly what the static pile shows once it takes over — no amount
  // jump at the handoff. style targets the bot's actual seat (getBotBetChipStyle) so
  // multi-bot games don't always land dead-center regardless of which bot is betting.
  const triggerBotBet = (amount, botId, currentBots) => {
    if ((window.__POKER_TEST_OVERRIDES__?.botActionDelay ?? BOT_ACTION_DELAY) < 100) return;
    const id = Date.now() + 1;
    const botIndex = currentBots.findIndex(b => b.id === botId);
    setBotBetAnim({ id, botId, amount, style: getBotBetChipStyle(botIndex, currentBots.length) });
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
  const captureOutgoingBets = (currentBots, currentPlayerBet) => {
    setBotBetAnim(null);
    setPlayerBetAnim(null);

    const botBets = [];
    currentBots.forEach((bot, i) => {
      if (bot.streetBet > 0)
        botBets.push({ id: bot.id, style: getBotBetChipStyle(i, currentBots.length), anim: 'chip-collect-down', amount: bot.streetBet });
    });

    const playerBet = currentPlayerBet;
    if (playerBet <= 0 && botBets.length === 0) return;
    setOutgoingBets({ id: Date.now(), playerBet, botBets });
    setTimeout(() => setOutgoingBets(null), 550);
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
    }, window.__POKER_TEST_OVERRIDES__?.botActionDelay ?? BOT_ACTION_DELAY);
    return () => clearTimeout(timer);
  }, [botRevealStep]); // eslint-disable-line react-hooks/exhaustive-deps

  // When the header +Chips button fires, update the player pool so rebuying works immediately.
  useEffect(() => {
    const handler = (e) => {
      const newTotal = e.detail?.player ?? 1_000_000;
      setPlayerChips(newTotal);
      setBuyIn(Math.max(TABLE_MIN, newTotal));
      setBuyInText(Math.max(TABLE_MIN, newTotal).toLocaleString());
    };
    window.addEventListener('poker-chips-changed', handler);
    return () => window.removeEventListener('poker-chips-changed', handler);
  }, []);


  useEffect(() => {
    if (phase !== 'result') return;
    const delay = window.__POKER_TEST_OVERRIDES__?.nextHandDelay ?? 600;
    const t = setTimeout(() => {
      const alive = bots.filter(b => b.chips > 0);
      if (playerChips <= 0 || alive.length === 0) setPhase('gameover');
      else dealHand(alive, playerChips);
    }, delay);
    return () => clearTimeout(t);
  }, [phase]); // eslint-disable-line react-hooks/exhaustive-deps

  // Auto-advance when player is all-in OR all active bots are at 0 chips and betting is settled.
  useEffect(() => {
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

  const animateBots = (startBots, endBots, onDone) => {
    const steps = computeRevealSteps(startBots, endBots);
    if (steps.length === 0) { onDone(); return; }
    setBotActing(true);
    setBotRevealStep({ steps, idx: 0, initBots: startBots, onDone });
  };

  // ── beginStreet ───────────────────────────────────────────────────────────────
  // Sets up a street: resets bets, determines who acts first, and either runs
  // botStreetAction immediately (bots-first) or waits for the player (player-first).
  // BUG C FIX: in HU when player is BB, player acts first postflop.

  const beginStreet = (streetIdx, newPot, newPlayerChips, currentBots, currentFullBoard) => {
    const nextStreet = STREETS[streetIdx];
    const board      = getBoardAtStreet(currentFullBoard, nextStreet);
    const resetBots  = currentBots.map(b => ({ ...b, streetBet: 0 }));
    const numSeats   = resetBots.length + 1;
    const playerPos  = seatPosition(0, currentDealerIdxRef.current, numSeats);
    // In HU, BB acts first postflop; BTN acts last. Skip botStreetAction for player-first streets.
    const actFirst   = numSeats === 2 && playerPos === 'BB';
    playerActsFirstRef.current = actFirst;

    setBots(resetBots);
    setPot(newPot);
    setStreetPot(newPot);
    setTableBet(0);
    setPlayerStreetBet(0);
    setPlayerChips(newPlayerChips);
    setStreetRaiseCount(0);
    setPhase(nextStreet);

    if (actFirst) return; // player acts first — caller sets up phase, bots respond later

    const { updatedBots: finalBots, tableBet: tBet, potAdded } = botStreetAction(nextStreet, resetBots, board, newPot);
    try { recordBotDiff(handRecordRef.current, resetBots, finalBots, nextStreet); } catch {}
    const active = finalBots.filter(b => !b.folded);

    if (active.length === 0) {
      animateBots(resetBots, finalBots, () => {
        doEndHand(false, newPot + potAdded, newPlayerChips, finalBots, currentFullBoard, playerHoleCards, 0);
      });
      return;
    }

    animateBots(resetBots, finalBots, () => {
      setPot(newPot + potAdded);
      setTableBet(tBet);
    });
  };

  // ── dealHand ──────────────────────────────────────────────────────────────────

  const dealHand = (botsForHand, currentPlayerChips) => {
    const deck = createDeck();
    let idx    = 0;
    const pCards = [deck[idx++], deck[idx++]];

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
    const _testChips = (typeof window !== 'undefined' && window.__POKER_TEST_OVERRIDES__?.botChips) ?? {};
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
    const _to2             = typeof window !== 'undefined' ? (window.__POKER_TEST_OVERRIDES__ ?? {}) : {};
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
        startingStacks: { player: currentPlayerChips, bots: freshBots.map(b => ({ id: b.id, name: b.name, chips: b.handStartChips })) },
        playerHoleCards: pCards,
      });
      if (playerBlind > 0) recordAction(handRecordRef.current, { actor: 'player', action: 'blind', amount: playerBlind, street: 'preflop' });
      freshBots.forEach(b => {
        if ((b.streetBet || 0) > 0) recordAction(handRecordRef.current, { actor: String(b.id), action: 'blind', amount: b.streetBet, street: 'preflop' });
      });
    } catch {}

    const { updatedBots: finalBots, tableBet: tBet, potAdded } = botStreetAction('preflop', freshBots, [], startPot, actualMaxBlind);

    // Record preflop bot actions (changesOnly skips the BB who wasn't given an explicit option).
    try { recordBotDiff(handRecordRef.current, freshBots, finalBots, 'preflop', { changesOnly: true, initialMax: actualMaxBlind }); } catch {}
    const activePre = finalBots.filter(b => !b.folded);

    setPlayerChips(newPlayerChips);
    setBots(freshBots);
    setPlayerHoleCards(pCards);
    setFullBoard(community);
    setPot(startPot);
    setStreetPot(0);
    setTableBet(0);
    setPlayerStreetBet(playerBlind);
    setRevealed(false);
    setResultBoardStreet('river');
    setDealKey(k => k + 1);
    setShowRaiseMenu(false);
    setResult(null);
    setChipFlash(null);
    setOutgoingBets(null);
    setBotBetAnim(null);
    setHeroFolding(false);
    setPlayerActedThisStreet(false);
    setRaiseLocked(false);
    setStreetRaiseCount(0);
    setPreAction(null);
    setPreActionCallCost(0);
    setPreActionTableBet(0);
    playerActsFirstRef.current = false; // preflop always runs botStreetAction first
    setPhase('preflop');

    animateBots(freshBots, finalBots, () => {
      if (activePre.length === 0) {
        const gainedPot = startPot + potAdded;
        saveBotChips(reserveChipsRef.current + newPlayerChips + gainedPot);
        setPlayerChips(newPlayerChips + gainedPot);
        setBots(finalBots.map(b => ({ ...b, streetBet: 0 })));
        setPot(0); setTableBet(0); setPlayerStreetBet(0);
        setPreAction(null); setPreActionCallCost(0); setPreActionTableBet(0);
        setResultBoardStreet('preflop');
        try {
          const hRec = handRecordRef.current;
          if (hRec) {
            finalizeHandRecord(hRec, { pot: gainedPot, won: true, message: `All folded! +${fmt(gainedPot)}`, playerNet: gainedPot - playerBlind, handName: null, revealedBots: [], board: community });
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

  const doEndHand = (playerFolded, finalPot, finalPlayerChips, finalBots, currentFullBoard, currentPlayerHoleCards, currentPlayerBet) => {
    const board      = currentFullBoard;
    const pCards     = currentPlayerHoleCards;
    const activeBots = finalBots.filter(b => !b.folded);
    let newPlayerChips = finalPlayerChips;
    let updatedBots    = finalBots.map(b => ({ ...b, streetBet: 0 }));
    let message, sub, won;
    const startChips = handStartChipsRef.current;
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

    if (playerFolded) {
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

    setRevealed(!playerFolded && activeBots.length > 0);
    // On a fold, only show community cards that were actually dealt; on showdown always show the river.
    setResultBoardStreet((playerFolded || activeBots.length === 0) ? phase : 'river');
    setShowRaiseMenu(false);

    // Skip the collect animation when the player folds — chips don't need to
    // visibly gather into the pot since there's no showdown.
    if (!playerFolded) captureOutgoingBets(finalBots, currentPlayerBet);

    const showWinAnim   = finalPot > 0;
    const winningBotIds = finalBots.filter(b => !b.folded && (winnings[b.id] ?? 0) > 0).map(b => b.id);

    const commitResult = () => {
      saveBotChips(reserveChipsRef.current + newPlayerChips);
      setPlayerChips(newPlayerChips);
      setBots(updatedBots);
      setPot(0); setStreetPot(0); setTableBet(0); setPlayerStreetBet(0);
      setPotWinAnim(null);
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
            revealedBots: (!playerFolded && activeBots.length > 0) ? activeBots : [],
            board,
          });
          saveHandToHistory(hRec);
          handRecordRef.current = null;
        }
      } catch {}
    };

    const _commitMs = window.__POKER_TEST_OVERRIDES__?.commitResultDelay;
    if (_commitMs != null) {
      // Fast path: skip all hand-end animations, commit immediately (E2E speed mode).
      setTimeout(commitResult, _commitMs);
    } else if (playerFolded) {
      // Cards thrown to center; no pot-win chip arc needed.
      setHeroFolding(true);
      setTimeout(commitResult, 370);
    } else if (showWinAnim) {
      setTimeout(() => {
        let chipId = Date.now() * 10;
        const anims = [];
        if ((winnings['player'] ?? 0) > 0)
          anims.push({ id: chipId++, animClass: 'chip-fly-pot-player', seatId: 'player', amount: winnings['player'] });
        for (const botId of winningBotIds) {
          const { dx, dy } = getBotSeatOffset(botId);
          anims.push({ id: chipId++, animClass: 'chip-fly-pot-target', seatId: botId, dx, dy, amount: winnings[botId] });
        }
        if (anims.length) setPotWinAnim(anims);
        setHeroFolding(true); // throw cards at same time as chip arc
        setTimeout(commitResult, 800);
      }, 100);
    } else {
      setHeroFolding(true);
      setTimeout(commitResult, 370);
    }
  };

  // ── Navigation helpers ────────────────────────────────────────────────────────

  const returnToSetup = () => {
    const total = loadBotChips().player;
    const defaultBuyIn = Math.max(TABLE_MIN, total);
    setPlayerChips(total);
    setBuyIn(defaultBuyIn);
    setBuyInText(defaultBuyIn.toLocaleString());
    setBots([]);
    setPlayerHoleCards([]);
    setFullBoard([]);
    setPot(0);
    setTableBet(0);
    setPlayerStreetBet(0);
    setShowRaiseMenu(false);
    setResult(null);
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
    setPhase('setup');
  };

  const handleLeave = () => {
    saveBotChips(reserveChipsRef.current + playerChips);
    returnToSetup();
  };

  // ── Action handlers ───────────────────────────────────────────────────────────

  const handleAction = (action) => {
    // BUG E FIX: heroFolding=true means the fold animation is in flight; ignore extra clicks.
    if (phase === 'result' || botActing || !!potWinAnim?.length || heroFolding) return;
    const streetIdx = STREETS.indexOf(phase);
    let newPlayerChips = playerChips;
    let newPot         = pot;
    let currentBots    = bots;
    let newPlayerStreetBet = playerStreetBet; // bumped below for 'call'; unchanged for 'check'/'fold'

    const _actionBoard = getBoardAtStreet(fullBoard, phase);
    const _gradeCtx    = { pot, toCall };

    if (action === 'fold') {
      try {
        let _grade = null;
        try {
          const _r = evaluateDecision(phase, 'fold', playerHoleCards, _actionBoard, playerPositionRef.current, _gradeCtx);
          _grade = { verdict: _r.rating.tier, evDelta: _r.evDelta, correctActions: _r.correctActions, isCorrect: _r.isCorrect };
        } catch {}
        recordAction(handRecordRef.current, { actor: 'player', action: 'fold', amount: 0, street: phase, grade: _grade });
      } catch {}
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
          _grade = { verdict: _r.rating.tier, evDelta: _r.evDelta, correctActions: _r.correctActions, isCorrect: _r.isCorrect };
        } catch {}
        recordAction(handRecordRef.current, { actor: 'player', action: 'call', amount: actual, street: phase, grade: _grade });
      } catch {}

      // BUG B FIX: when player calls all-in for less than the current bet, only refund
      // the uncontested excess — the portion above the second-highest participant's
      // investment that no other active player can match. Bots in valid side pots
      // against each other must NOT be collapsed to the player's level.
      if (actual < toCall) {
        const effectiveBet = playerStreetBet + actual;
        // contestCeiling = the second-highest investment among all non-folded participants.
        // Anything above this ceiling has no counterpart and is uncontested.
        const allBets = [effectiveBet, ...bots.filter(b => !b.folded).map(b => b.streetBet)].sort((a, b) => b - a);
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
          _grade = { verdict: _r.rating.tier, evDelta: _r.evDelta, correctActions: _r.correctActions, isCorrect: _r.isCorrect };
        } catch {}
        recordAction(handRecordRef.current, { actor: 'player', action: 'check', amount: 0, street: phase, grade: _grade });
      } catch {}
    }

    setPlayerActedThisStreet(true);

    // BUG C FIX: in HU when player is BB, player acts first postflop.
    // After player checks (toCall===0), run bots on this street before advancing.
    if (playerActsFirstRef.current && toCall === 0) {
      playerActsFirstRef.current = false;
      const activeBotsCurrent = currentBots.filter(b => !b.folded);
      // If all bots are all-in, the allInRunout effect handles advancement.
      if (!activeBotsCurrent.every(b => b.chips <= 0)) {
        const board = getBoardAtStreet(fullBoard, phase);
        const { updatedBots: finalBots, tableBet: tBet, potAdded } = botStreetAction(phase, currentBots, board, newPot);
        try { recordBotDiff(handRecordRef.current, currentBots, finalBots, phase); } catch {}
        const activeAfter = finalBots.filter(b => !b.folded);
        const isLast      = streetIdx === STREETS.length - 1;

        if (tBet === 0 || activeAfter.length === 0) {
          // All bots checked or folded — street is over.
          animateBots(currentBots, finalBots, () => {
            if (isLast || activeAfter.length === 0) {
              doEndHand(false, newPot + potAdded, newPlayerChips, finalBots, fullBoard, playerHoleCards, playerStreetBet);
            } else {
              captureOutgoingBets(finalBots, playerStreetBet);
              beginStreet(streetIdx + 1, newPot + potAdded, newPlayerChips, finalBots, fullBoard);
            }
          });
        } else {
          // Bots bet — player gets another action this street.
          animateBots(currentBots, finalBots, () => {
            setPot(newPot + potAdded);
            setTableBet(tBet);
          });
        }
        return;
      }
    }

    const isLast = streetIdx === STREETS.length - 1;
    if (isLast) {
      doEndHand(false, newPot, newPlayerChips, currentBots, fullBoard, playerHoleCards, newPlayerStreetBet);
    } else {
      advanceToStreet(streetIdx + 1, newPot, newPlayerChips, currentBots, fullBoard, newPlayerStreetBet);
    }
  };

  const handleRaise = (raiseTotal) => {
    // BUG E FIX: heroFolding guard (consistent with handleAction).
    if (botActing || !!potWinAnim?.length || heroFolding) return;
    playerActsFirstRef.current = false; // player raised, bots will respond inline
    setPlayerActedThisStreet(true);
    const board = getBoardAtStreet(fullBoard, phase);
    const extra = raiseTotal - playerStreetBet;
    triggerPlayerBet(raiseTotal); // full new total, not the delta — matches what the static pile shows
    let finalPlayerChips  = playerChips - extra;
    let runningPot        = pot + extra;
    try {
      const currentToCall = Math.max(0, tableBet - playerStreetBet);
      const playerRaiseAction = finalPlayerChips === 0 ? 'all-in' : (currentToCall === 0 ? 'bet' : 'raise');
      let _grade = null;
      try {
        const _r = evaluateDecision(phase, 'raise', playerHoleCards, board, playerPositionRef.current, { pot, toCall: currentToCall });
        _grade = { verdict: _r.rating.tier, evDelta: _r.evDelta, correctActions: _r.correctActions, isCorrect: _r.isCorrect };
      } catch {}
      recordAction(handRecordRef.current, { actor: 'player', action: playerRaiseAction, amount: extra, street: phase, grade: _grade });
    } catch {}
    let effectiveTableBet = raiseTotal; // highest bet after player + all bot responses
    let raiseCount        = streetRaiseCount + 1; // count the player's raise

    // Test hook: forces all bots to fold when the player raises (E2E only)
    const _to3         = typeof window !== 'undefined' ? (window.__POKER_TEST_OVERRIDES__ ?? {}) : {};
    const forceBotFold = !!_to3.botFold;
    // Test hook: forces at most N bots to fold when the player raises on the flop only.
    // Set overrides.flopFoldMax = 1 to force exactly one flop fold while others use GTO.
    const flopFoldMax  = _to3.flopFoldMax != null ? _to3.flopFoldMax : -1; // -1 = inactive
    let flopFolded = 0;

    // Multi-pass loop: each pass gives bots below effectiveTableBet a chance to act.
    // A bot 3-bet raises effectiveTableBet, which may re-expose earlier bots in a later pass.
    const updatedBots = bots.map(b => ({ ...b }));
    const maxPasses   = updatedBots.length + 2;
    for (let pass = 0; pass < maxPasses; pass++) {
      let anyChange = false;
      for (let i = 0; i < updatedBots.length; i++) {
        const bot = updatedBots[i];
        if (bot.folded || bot.chips <= 0 || (bot.streetBet || 0) >= effectiveTableBet) continue;
        if (forceBotFold || (phase === 'flop' && flopFoldMax >= 0 && flopFolded < flopFoldMax)) {
          updatedBots[i] = { ...bot, folded: true };
          if (!forceBotFold) flopFolded++;
          anyChange = true;
          continue;
        }
        const resp = getOppRaiseResponse(phase, bot.holeCards, board, effectiveTableBet, bot.streetBet || 0, runningPot, bot.ctx, bot.style, bot.position || null);
        if (resp.action === 'fold') {
          updatedBots[i] = { ...bot, folded: true };
          anyChange = true;
        } else if (resp.action === 'raise' && raiseCount < STREET_RAISE_CAP) {
          const botTarget = Math.min(resp.amount, (bot.streetBet || 0) + bot.chips);
          const actual    = botTarget - (bot.streetBet || 0);
          runningPot     += actual;
          updatedBots[i]  = { ...bot, chips: bot.chips - actual, streetBet: botTarget };
          if (botTarget > effectiveTableBet) {
            effectiveTableBet = botTarget;
            raiseCount++;
          }
          anyChange = true;
        } else {
          // Call — or raise-cap reached, forcing call
          const toCallAmt = effectiveTableBet - (bot.streetBet || 0);
          const actual    = Math.min(toCallAmt, bot.chips);
          runningPot     += actual;
          updatedBots[i]  = { ...bot, chips: bot.chips - actual, streetBet: (bot.streetBet || 0) + actual };
          anyChange = true;
        }
      }
      if (!anyChange) break;
    }

    setShowRaiseMenu(false);
    setPlayerStreetBet(raiseTotal);
    setStreetRaiseCount(raiseCount);

    if (effectiveTableBet > raiseTotal) {
      // A bot raised above the player's bet — give the player another action on this street.
      setTableBet(effectiveTableBet);
      setPlayerChips(finalPlayerChips);
      try { recordBotDiff(handRecordRef.current, bots, updatedBots, phase, { changesOnly: true, initialMax: raiseTotal }); } catch {}
      animateBots(bots, updatedBots, () => {
        setPot(runningPot);
      });
      return;
    }

    // No re-raise: existing advance-to-street / end-hand path.
    // Refund uncoverable excess if all active bots are all-in below raiseTotal.
    const activeBots = updatedBots.filter(b => !b.folded);
    if (activeBots.length > 0) {
      const maxBotBet = Math.max(...activeBots.map(b => b.streetBet));
      if (maxBotBet < raiseTotal) {
        const refund     = raiseTotal - maxBotBet;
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

    try { recordBotDiff(handRecordRef.current, bots, updatedBots, phase, { changesOnly: true, initialMax: raiseTotal }); } catch {}
    animateBots(bots, updatedBots, () => {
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
      playerActsFirst: playerActsFirstRef.current,
      heroFolding,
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
                onClick={() => setBotCount(n)}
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

          <div className="flex justify-center gap-2 flex-wrap pt-1">
            {BOT_STYLE_IDS.map(id => {
              const s = BOT_STYLES[id];
              return (
                <span key={id} style={{ fontSize: 9, color: s.color, fontWeight: 600 }}>
                  {s.emoji} {s.name}
                </span>
              );
            })}
          </div>
          <p className="text-[10px] text-gray-600 text-center">Bots are assigned random styles each game</p>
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
              Buy In <span className="text-gray-600 normal-case tracking-normal">· min {TABLE_MIN.toLocaleString()}</span>
            </p>
            {canPlay ? (
              <>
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
                    step={100_000}
                    value={clampedBuyIn}
                    onChange={(e) => {
                      const n = parseInt(e.target.value, 10);
                      setBuyIn(n);
                      setBuyInText(n.toLocaleString());
                    }}
                    className="w-full h-2 rounded-full appearance-none cursor-pointer"
                    style={{ accentColor: '#e03030' }}
                  />
                  <div className="flex justify-between text-[10px]" style={{ color: '#444' }}>
                    <span>{TABLE_MIN.toLocaleString()}</span>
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
              const initialBots = Array.from({ length: botCount }, (_, i) => makeBot(i));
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
            <span className="text-[10px] text-gray-600">
              {bots.filter(b => !b.folded).length}/{bots.length} active
            </span>
          )}
          <button
            data-testid="history-btn"
            onClick={() => setShowHistory(true)}
            className="text-[10px] font-semibold transition-colors flex items-center gap-0.5 px-2 py-0.5 rounded-lg border"
            style={{ color: '#666', borderColor: '#2a2a32', background: 'transparent' }}
            onMouseEnter={e => { e.currentTarget.style.color = '#c6a128'; e.currentTarget.style.borderColor = 'rgba(198,161,40,0.4)'; }}
            onMouseLeave={e => { e.currentTarget.style.color = '#666'; e.currentTarget.style.borderColor = '#2a2a32'; }}
          >
            ≡ History
          </button>
          <button
            onClick={handleLeave}
            className="text-[10px] font-semibold transition-colors flex items-center gap-0.5 px-2 py-0.5 rounded-lg border"
            style={{ color: '#666', borderColor: '#2a2a32', background: 'transparent' }}
            onMouseEnter={e => { e.currentTarget.style.color = '#ff7070'; e.currentTarget.style.borderColor = 'rgba(224,48,48,0.4)'; }}
            onMouseLeave={e => { e.currentTarget.style.color = '#666'; e.currentTarget.style.borderColor = '#2a2a32'; }}
          >
            ↩ Stand Up
          </button>
        </div>
      </div>

      {/* Oval table — every bot seat and bet-chip pile is a child of PokerTable,
          positioned via the ellipse model (getBotSeatStyle / getBotBetChipStyle) so
          they're both computed from the same angle at two radii. The table div has
          no overflow:hidden, so seats (SEAT_RY=58%) render well outside the felt's
          own box on purpose — that's the point of the ellipse extending past the rail.
          mt-24 reserves room for the topmost seat (angle 0°) so it doesn't collide
          with the header row above; mx-[13%] reserves room for the leftmost/rightmost
          seats (SEAT_RX=48% + the seat's own rendered width) so they don't clip off
          the viewport edge at narrow (380px) widths — there's no longer a dedicated
          top-bots row or side-bot flex slot providing that space now that seats
          overlay the table directly. */}
      <div className="relative mt-24 mx-[13%]">
        <PokerTable
          pot={collectedPot > 0 && !isResult ? collectedPot : 0}
          playerBetAnim={playerBetAnim}
          oppBetAnim={botBetAnim}
          potWinAnim={potWinAnim}
          collectPulseId={outgoingBets?.id ?? null}
        >
          {!isResult && bots.map((bot, i) => (
            <div key={bot.id} data-testid={`bot-seat-${bot.id}`} style={getBotSeatStyle(i, bots.length)}>
              <PlayerSeat
                variant="top"
                avatarEmoji={bot.style.emoji}
                avatarColor={bot.style.color}
                cards={bot.holeCards}
                faceDown={!revealed || bot.folded}
                dealKey={dealKey}
                seatId={bot.id}
                chips={bot.chips}
                name={bot.name}
                folded={bot.folded}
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
              <div key={`chip-${dealKey}-${bot.id}`} data-testid={`bet-chip-${bot.id}`} className="absolute" style={getBotBetChipStyle(i, bots.length)}>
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
          {outgoingBets?.botBets.map(bet => (
            <div key={`out-${outgoingBets.id}-${bet.id}`}
                 className={`absolute ${bet.anim}`}
                 style={bet.style}>
              <ChipStack amount={bet.amount} size="sm" />
            </div>
          ))}
          {outgoingBets?.playerBet > 0 && (
            <div key={`out-${outgoingBets.id}-player`}
                 className="absolute left-1/2 -translate-x-1/2 chip-collect-up"
                 style={{ bottom: 14 }}>
              <ChipStack amount={outgoingBets.playerBet} size="sm" />
            </div>
          )}

        </PokerTable>
      </div>

      {/* Player hero seat */}
      <PlayerSeat
        variant="hero"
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
      />

      {/* Action buttons or all-in indicator */}
      {!isResult && (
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
              disabled={botActing || !!potWinAnim || heroFolding}
              toCall={toCall}
              raiseLocked={isRaiseLocked}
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
      <HandHistoryPanel open={showHistory} onClose={() => setShowHistory(false)} />
    </div>
  );
}
