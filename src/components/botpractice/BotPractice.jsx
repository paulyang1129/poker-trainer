import { useState, useEffect, useRef } from 'react';
import PlayingCard from '../shared/PlayingCard';
import CardBack from '../shared/CardBack';
import ChipStack, { chipColorFor, PokerChip } from '../shared/ChipStack';
import ActionButtons from '../trainer/ActionButtons';
import RaiseMenu from '../trainer/RaiseMenu';
import {
  createDeck, getBoardAtStreet,
  getOppAction, getOppRaiseResponse, compareHands,
  BIG_BLIND, fmt, BOT_STYLES, BOT_STYLE_IDS,
} from '../../lib/gtoLogic';
import { evaluateBestHand } from '../../lib/handEvaluator';

const STREETS = ['preflop', 'flop', 'turn', 'river'];
const STREET_LABEL = { preflop: 'Pre-Flop', flop: 'Flop', turn: 'Turn', river: 'River' };
const BOT_NAMES = ['Alex', 'Blake', 'Casey', 'Drew', 'Ellis'];
const STARTING_CHIPS = 1_000_000;
const BOT_ACTION_DELAY = 420; // ms between each bot's action reveal

// ── Helpers ───────────────────────────────────────────────────────────────────

function makeBot(i) {
  return {
    id: i, name: BOT_NAMES[i],
    style: BOT_STYLES[BOT_STYLE_IDS[Math.floor(Math.random() * BOT_STYLE_IDS.length)]],
    chips: STARTING_CHIPS, holeCards: [], folded: false, streetBet: 0,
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

// Process all bots through one street of betting.
// Returns { updatedBots, tableBet, potAdded }
function botStreetAction(street, bots, board, runningPot) {
  let tableBet = bots.reduce((m, b) => (!b.folded ? Math.max(m, b.streetBet) : m), 0);
  const updated = bots.map(b => ({ ...b }));

  for (let i = 0; i < updated.length; i++) {
    const bot = updated[i];
    if (bot.folded) continue;
    const alreadyIn = bot.streetBet;

    if (alreadyIn >= tableBet) {
      const act = getOppAction(street, bot.holeCards, board, runningPot, bot.ctx, bot.style);
      if (act.action === 'bet' && act.amount > tableBet) {
        const extra = Math.min(act.amount - alreadyIn, bot.chips);
        const newTotal = alreadyIn + extra;
        tableBet = newTotal;
        runningPot += extra;
        updated[i] = { ...bot, chips: bot.chips - extra, streetBet: newTotal, ctx: updCtx(bot.ctx, street, act) };
      }
      // check = no change
    } else {
      const toCallAmt = tableBet - alreadyIn;
      const resp = getOppRaiseResponse(street, bot.holeCards, board, tableBet, alreadyIn, runningPot, bot.ctx, bot.style);
      if (resp.action === 'fold') {
        updated[i] = { ...bot, folded: true };
      } else {
        const actual = Math.min(toCallAmt, bot.chips);
        runningPot += actual;
        updated[i] = { ...bot, chips: bot.chips - actual, streetBet: alreadyIn + actual };
      }
    }
  }

  // Second pass: catch bots who checked before a later raise
  for (let i = 0; i < updated.length; i++) {
    const bot = updated[i];
    if (bot.folded || bot.streetBet >= tableBet) continue;
    const toCallAmt = tableBet - bot.streetBet;
    const resp = getOppRaiseResponse(street, bot.holeCards, board, tableBet, bot.streetBet, runningPot, bot.ctx, bot.style);
    if (resp.action === 'fold') {
      updated[i] = { ...bot, folded: true };
    } else {
      const actual = Math.min(toCallAmt, bot.chips);
      runningPot += actual;
      updated[i] = { ...bot, chips: bot.chips - actual, streetBet: bot.streetBet + actual };
    }
  }

  const prevTotal = bots.reduce((s, b) => s + b.streetBet, 0);
  const newTotal  = updated.reduce((s, b) => s + b.streetBet, 0);
  return { updatedBots: updated, tableBet, potAdded: newTotal - prevTotal };
}

// Build a sequence of intermediate bot states, one per bot that visibly changes.
function computeRevealSteps(startBots, endBots) {
  const steps = [];
  const working = startBots.map(b => ({ ...b }));
  for (let i = 0; i < endBots.length; i++) {
    if (
      endBots[i].folded !== working[i].folded ||
      endBots[i].streetBet !== working[i].streetBet ||
      endBots[i].chips !== working[i].chips
    ) {
      working[i] = { ...endBots[i] };
      steps.push(working.map(b => ({ ...b })));
    }
  }
  return steps;
}

// For 4–5 bots, put one on each side; rest in the top row.
function getBotArrangement(bots) {
  if (bots.length <= 3) return { topRow: bots, leftBot: null, rightBot: null };
  if (bots.length === 4) return { topRow: [bots[1], bots[2]], leftBot: bots[0], rightBot: bots[3] };
  return { topRow: [bots[1], bots[2], bots[3]], leftBot: bots[0], rightBot: bots[4] };
}

// ── Seat components ───────────────────────────────────────────────────────────

function BotSeatTop({ bot, revealed, dealKey }) {
  return (
    <div
      className="flex flex-col items-center gap-0.5 transition-opacity duration-300"
      style={{ minWidth: 56, opacity: bot.folded ? 0.35 : 1 }}
    >
      <div style={{
        width: 32, height: 32, borderRadius: '50%', flexShrink: 0,
        background: 'linear-gradient(145deg,#1e293b,#374151)',
        border: `2px solid ${bot.style.color}`,
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        fontSize: 15, lineHeight: 1,
        boxShadow: bot.folded ? 'none' : `0 0 8px ${bot.style.color}44`,
      }}>
        {bot.style.emoji}
      </div>
      <span style={{ fontSize: 9, color: '#9ca3af', fontWeight: 600 }}>{bot.name}</span>
      <div className="flex gap-0.5">
        {revealed && !bot.folded
          ? bot.holeCards.map((c, i) => (
              <PlayingCard key={`${dealKey}-b${bot.id}-${i}`} card={c} size="sm" flipIn />
            ))
          : <><CardBack size="sm" /><CardBack size="sm" /></>
        }
      </div>
      <span style={{ fontFamily: 'ui-monospace,monospace', fontSize: 9, fontWeight: 700, color: '#facc15' }}>
        {fmt(bot.chips)}
      </span>
      {bot.folded
        ? <span style={{ fontSize: 8, color: '#ef4444', fontWeight: 700, letterSpacing: '0.06em' }}>FOLD</span>
        : <span style={{ fontSize: 8, color: 'transparent' }}>·</span>
      }
    </div>
  );
}

function BotSeatSide({ bot, revealed, dealKey }) {
  return (
    <div
      className="flex flex-col items-center gap-0.5 transition-opacity duration-300"
      style={{ width: 50, opacity: bot.folded ? 0.35 : 1 }}
    >
      <div style={{
        width: 28, height: 28, borderRadius: '50%', flexShrink: 0,
        background: 'linear-gradient(145deg,#1e293b,#374151)',
        border: `2px solid ${bot.style.color}`,
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        fontSize: 13, lineHeight: 1,
        boxShadow: bot.folded ? 'none' : `0 0 6px ${bot.style.color}44`,
      }}>
        {bot.style.emoji}
      </div>
      <span style={{ fontSize: 8, color: '#9ca3af', fontWeight: 600 }}>{bot.name}</span>
      <div style={{ position: 'relative', width: 38, height: 28, flexShrink: 0 }}>
        {revealed && !bot.folded ? (
          <>
            <div style={{ position: 'absolute', left: 0, top: 0 }}>
              <PlayingCard key={`${dealKey}-b${bot.id}-0`} card={bot.holeCards[0]} size="sm" flipIn />
            </div>
            <div style={{ position: 'absolute', left: 13, top: 0 }}>
              <PlayingCard key={`${dealKey}-b${bot.id}-1`} card={bot.holeCards[1]} size="sm" flipIn />
            </div>
          </>
        ) : (
          <>
            <div style={{ position: 'absolute', left: 0, top: 0 }}><CardBack size="sm" /></div>
            <div style={{ position: 'absolute', left: 13, top: 0 }}><CardBack size="sm" /></div>
          </>
        )}
      </div>
      <span style={{ fontFamily: 'ui-monospace,monospace', fontSize: 8, fontWeight: 700, color: '#facc15' }}>
        {fmt(bot.chips)}
      </span>
      {bot.folded
        ? <span style={{ fontSize: 8, color: '#ef4444', fontWeight: 700 }}>FOLD</span>
        : <span style={{ fontSize: 8, color: 'transparent' }}>·</span>
      }
    </div>
  );
}

function TableBet({ amount }) {
  return (
    <div style={{ display: 'inline-flex', alignItems: 'center', gap: 4, filter: 'drop-shadow(0 1px 3px rgba(0,0,0,0.85))' }}>
      <svg width={14} height={14} viewBox="0 0 12 12" style={{ flexShrink: 0 }}>
        <circle cx={6} cy={6} r={5.5} fill="#92400e" />
        {[0,1,2,3].map(i => {
          const a = i * Math.PI / 2;
          const cx = 6 + Math.cos(a) * 3.8, cy = 6 + Math.sin(a) * 3.8;
          return <ellipse key={i} cx={cx} cy={cy} rx={0.9} ry={1.45} fill="#fcd34d" opacity={0.9}
            transform={`rotate(${i*45},${cx},${cy})`} />;
        })}
        <circle cx={6} cy={6} r={2.8} fill="#f0e6d3" />
      </svg>
      <span style={{ fontSize: 10, fontFamily: 'ui-monospace,monospace', fontWeight: 700, color: '#facc15', lineHeight: 1,
        textShadow: '0 0 5px rgba(0,0,0,0.95)' }}>
        {fmt(amount)}
      </span>
    </div>
  );
}

// ── Main Component ────────────────────────────────────────────────────────────

export default function BotPractice() {
  const [phase, setPhase]                     = useState('setup');
  const [botCount, setBotCount]               = useState(2);
  const [bots, setBots]                       = useState([]);
  const [playerChips, setPlayerChips]         = useState(STARTING_CHIPS);
  const [playerHoleCards, setPlayerHoleCards] = useState([]);
  const [fullBoard, setFullBoard]             = useState([]);
  const [pot, setPot]                         = useState(0);
  const [tableBet, setTableBet]               = useState(0);
  const [playerStreetBet, setPlayerStreetBet] = useState(0);
  const [dealKey, setDealKey]                 = useState(0);
  const [showRaiseMenu, setShowRaiseMenu]     = useState(false);
  const [result, setResult]                   = useState(null);
  const [revealed, setRevealed]               = useState(false);
  // Tracks only chips from previous streets (so the ChipStack stays stable while bots bet)
  const [streetPot, setStreetPot]             = useState(0);

  // Bot action animation: reveal one bot at a time
  const [botActing, setBotActing]             = useState(false);
  const [botRevealStep, setBotRevealStep]     = useState(null);
  // null | { steps: botsArray[], idx: number, initBots: botsArray, onDone: () => void }

  // Chip flying animations
  const [playerBetAnim, setPlayerBetAnim]     = useState(null);
  const [botBetAnim, setBotBetAnim]           = useState(null);
  const [potWinAnim, setPotWinAnim]           = useState(null);

  const handStartChipsRef = useRef(STARTING_CHIPS);

  const triggerPlayerBet = (amount) => {
    const { rim, ins } = chipColorFor(amount);
    setPlayerBetAnim({ id: Date.now(), rim, ins });
    setTimeout(() => setPlayerBetAnim(null), 950);
  };
  const triggerBotBet = (amount) => {
    const { rim, ins } = chipColorFor(amount);
    setBotBetAnim({ id: Date.now() + 1, rim, ins });
    setTimeout(() => setBotBetAnim(null), 950);
  };

  const visibleBoard = phase !== 'setup' && phase !== 'gameover'
    ? getBoardAtStreet(fullBoard, phase === 'result' ? 'river' : phase)
    : [];
  const toCall = Math.max(0, tableBet - playerStreetBet);

  // Drive bot reveal animation: one bot per tick
  useEffect(() => {
    if (!botRevealStep) return;
    const { steps, idx, initBots, onDone } = botRevealStep;
    const timer = setTimeout(() => {
      const prevBots = idx === 0 ? initBots : steps[idx - 1];
      const curBots = steps[idx];
      // Trigger a chip flying animation if any bot's streetBet increased
      let betDelta = 0;
      for (let i = 0; i < curBots.length; i++) {
        if (curBots[i].streetBet > prevBots[i].streetBet) {
          betDelta += curBots[i].streetBet - prevBots[i].streetBet;
        }
      }
      if (betDelta > 0) triggerBotBet(betDelta);

      setBots(curBots);
      if (idx + 1 >= steps.length) {
        setBotActing(false);
        setBotRevealStep(null);
        onDone();
      } else {
        setBotRevealStep(s => ({ ...s, idx: s.idx + 1 }));
      }
    }, BOT_ACTION_DELAY);
    return () => clearTimeout(timer);
  }, [botRevealStep]); // eslint-disable-line react-hooks/exhaustive-deps

  // Auto-deal next hand after showing result
  useEffect(() => {
    if (phase !== 'result') return;
    const t = setTimeout(() => {
      const alive = bots.filter(b => b.chips > 0);
      if (playerChips <= 0 || alive.length === 0) {
        setPhase('gameover');
      } else {
        dealHand(alive, playerChips);
      }
    }, 2300);
    return () => clearTimeout(t);
  }, [phase]); // eslint-disable-line react-hooks/exhaustive-deps

  // Start a bot reveal animation. If no bots visibly changed, call onDone immediately.
  const animateBots = (startBots, endBots, onDone) => {
    const steps = computeRevealSteps(startBots, endBots);
    if (steps.length === 0) {
      onDone();
      return;
    }
    setBotActing(true);
    setBotRevealStep({ steps, idx: 0, initBots: startBots, onDone });
  };

  // ── dealHand ─────────────────────────────────────────────────────────────────

  const dealHand = (botsForHand, currentPlayerChips) => {
    const deck = createDeck();
    let idx = 0;
    const pCards = [deck[idx++], deck[idx++]];

    const freshBots = botsForHand.map(bot => ({
      ...bot,
      holeCards: [deck[idx++], deck[idx++]],
      folded: false,
      streetBet: BIG_BLIND,
      ctx: { didRaisePreflop: false, flopCbetMade: false, turnHadDraw: false },
      chips: bot.chips - BIG_BLIND,
    }));
    const community = [deck[idx++], deck[idx++], deck[idx++], deck[idx++], deck[idx++]];
    const newPlayerChips = currentPlayerChips - BIG_BLIND;
    const startPot = (botsForHand.length + 1) * BIG_BLIND;

    handStartChipsRef.current = currentPlayerChips;

    const { updatedBots: finalBots, tableBet: tBet, potAdded } = botStreetAction('preflop', freshBots, [], startPot);
    const activePre = finalBots.filter(b => !b.folded);

    // Show initial deal (bots have cards, haven't acted yet)
    setPlayerChips(newPlayerChips);
    setBots(freshBots);
    setPlayerHoleCards(pCards);
    setFullBoard(community);
    setPot(startPot);
    setStreetPot(0);
    setTableBet(0);
    setPlayerStreetBet(BIG_BLIND);
    setRevealed(false);
    setDealKey(k => k + 1);
    setShowRaiseMenu(false);
    setResult(null);
    setPhase('preflop');

    // Then animate each bot acting preflop
    animateBots(freshBots, finalBots, () => {
      if (activePre.length === 0) {
        const gainedPot = startPot + potAdded;
        setPlayerChips(newPlayerChips + gainedPot);
        setBots(finalBots.map(b => ({ ...b, streetBet: 0 })));
        setPot(0); setTableBet(0); setPlayerStreetBet(0);
        setResult({ message: `All folded! +${fmt(gainedPot)}`, sub: '', won: true });
        setPhase('result');
      } else {
        setPot(startPot + potAdded);
        setTableBet(tBet);
      }
    });
  };

  // ── advanceToStreet ───────────────────────────────────────────────────────────

  const advanceToStreet = (streetIdx, newPot, newPlayerChips, currentBots, currentFullBoard) => {
    const nextStreet = STREETS[streetIdx];
    const board = getBoardAtStreet(currentFullBoard, nextStreet);
    const resetBots = currentBots.map(b => b.folded ? b : { ...b, streetBet: 0 });

    const { updatedBots: finalBots, tableBet: tBet, potAdded } = botStreetAction(nextStreet, resetBots, board, newPot);
    const active = finalBots.filter(b => !b.folded);

    // Show street transition immediately, then animate bot actions
    setBots(resetBots);
    setPot(newPot);
    setStreetPot(newPot);
    setTableBet(0);
    setPlayerStreetBet(0);
    setPlayerChips(newPlayerChips);
    setPhase(nextStreet);

    animateBots(resetBots, finalBots, () => {
      if (active.length === 0) {
        doEndHand(false, newPot + potAdded, newPlayerChips, finalBots, currentFullBoard, currentBots[0]?.holeCards ?? []);
      } else {
        setPot(newPot + potAdded);
        setTableBet(tBet);
      }
    });
  };

  // ── doEndHand ─────────────────────────────────────────────────────────────────

  const doEndHand = (playerFolded, finalPot, finalPlayerChips, finalBots, currentFullBoard, currentPlayerHoleCards) => {
    const board = currentFullBoard;
    const pCards = currentPlayerHoleCards;
    const activeBots = finalBots.filter(b => !b.folded);
    let newPlayerChips = finalPlayerChips;
    let updatedBots = finalBots.map(b => ({ ...b, streetBet: 0 }));
    let message, sub, won;
    const startChips = handStartChipsRef.current;

    if (playerFolded) {
      const share = activeBots.length > 0 ? Math.floor(finalPot / activeBots.length) : 0;
      updatedBots = updatedBots.map(b => b.folded ? b : { ...b, chips: b.chips + share });
      const lost = startChips - newPlayerChips;
      message = `You folded. −${fmt(lost)}`;
      sub = '';
      won = false;
    } else if (activeBots.length === 0) {
      newPlayerChips += finalPot;
      const gain = newPlayerChips - startChips;
      message = `All folded! +${fmt(gain)}`;
      sub = '';
      won = true;
    } else {
      let playerResult = 'win';
      for (const bot of activeBots) {
        const cmp = compareHands([...pCards, ...board], [...bot.holeCards, ...board]);
        if (cmp === 'lose') { playerResult = 'lose'; break; }
        if (cmp === 'split') playerResult = 'split';
      }

      if (playerResult === 'win') {
        newPlayerChips += finalPot;
        const gain = newPlayerChips - startChips;
        const handName = evaluateBestHand([...pCards, ...board])?.name || '';
        message = `You win! +${fmt(gain)}`;
        sub = handName;
        won = true;
      } else if (playerResult === 'split') {
        const share = Math.floor(finalPot / (activeBots.length + 1));
        newPlayerChips += share;
        updatedBots = updatedBots.map(b => b.folded ? b : { ...b, chips: b.chips + share });
        const gain = newPlayerChips - startChips;
        message = gain >= 0 ? `Split pot. +${fmt(gain)}` : `Split. −${fmt(Math.abs(gain))}`;
        sub = '';
        won = null;
      } else {
        let bestBot = activeBots[0];
        for (const bot of activeBots.slice(1)) {
          if (compareHands([...bot.holeCards, ...board], [...bestBot.holeCards, ...board]) === 'win') bestBot = bot;
        }
        updatedBots = updatedBots.map(b => b.id === bestBot.id ? { ...b, chips: b.chips + finalPot } : b);
        const lost = startChips - newPlayerChips;
        const handName = evaluateBestHand([...bestBot.holeCards, ...board])?.name || '';
        message = `${bestBot.name} wins! −${fmt(lost)}`;
        sub = handName ? `${bestBot.name} had ${handName}` : '';
        won = false;
      }
    }

    setRevealed(!playerFolded && activeBots.length > 0);
    setShowRaiseMenu(false);

    const showWinAnim = !playerFolded && finalPot > 0;
    const toPlayer = won !== false;

    const commitResult = () => {
      setPlayerChips(newPlayerChips);
      setBots(updatedBots);
      setPot(0);
      setStreetPot(0);
      setTableBet(0);
      setPlayerStreetBet(0);
      setPotWinAnim(null);
      setResult({ message, sub, won });
      setPhase('result');
    };

    if (showWinAnim) {
      setTimeout(() => {
        const { rim, ins } = chipColorFor(finalPot);
        setPotWinAnim({ id: Date.now(), toPlayer, rim, ins });
        setTimeout(commitResult, 850);
      }, 700);
    } else {
      commitResult();
    }
  };

  // ── Action handlers ───────────────────────────────────────────────────────────

  const handleAction = (action) => {
    if (phase === 'result' || botActing || potWinAnim) return;
    const streetIdx = STREETS.indexOf(phase);
    let newPlayerChips = playerChips;
    let newPot = pot;

    if (action === 'fold') {
      doEndHand(true, newPot, newPlayerChips, bots, fullBoard, playerHoleCards);
      return;
    }
    if (action === 'call' && toCall > 0) {
      const actual = Math.min(toCall, playerChips);
      triggerPlayerBet(actual);
      newPlayerChips -= actual;
      newPot += actual;
    }

    const isLast = streetIdx === STREETS.length - 1;
    if (isLast) {
      doEndHand(false, newPot, newPlayerChips, bots, fullBoard, playerHoleCards);
    } else {
      advanceToStreet(streetIdx + 1, newPot, newPlayerChips, bots, fullBoard);
    }
  };

  const handleRaise = (raiseTotal) => {
    if (botActing || potWinAnim) return;
    const board = getBoardAtStreet(fullBoard, phase);
    const extra = raiseTotal - playerStreetBet;
    triggerPlayerBet(extra);
    const newPlayerChips = playerChips - extra;
    let runningPot = pot + extra;

    const updatedBots = bots.map(bot => {
      if (bot.folded) return bot;
      const toCallAmt = raiseTotal - (bot.streetBet || 0);
      if (toCallAmt <= 0) return bot;
      const resp = getOppRaiseResponse(phase, bot.holeCards, board, raiseTotal, bot.streetBet || 0, runningPot, bot.ctx, bot.style);
      if (resp.action === 'fold') return { ...bot, folded: true };
      const actual = Math.min(toCallAmt, bot.chips);
      runningPot += actual;
      return { ...bot, chips: bot.chips - actual, streetBet: (bot.streetBet || 0) + actual };
    });
    const finalPot = runningPot;

    setShowRaiseMenu(false);

    const streetIdx = STREETS.indexOf(phase);
    const isLast = streetIdx === STREETS.length - 1;
    const stillActive = updatedBots.filter(b => !b.folded);

    // Animate bots responding to the raise
    animateBots(bots, updatedBots, () => {
      if (isLast || stillActive.length === 0) {
        doEndHand(false, finalPot, newPlayerChips, updatedBots, fullBoard, playerHoleCards);
      } else {
        // Advance to next street, then animate bot actions there
        const nextStreet = STREETS[streetIdx + 1];
        const nextBoard = getBoardAtStreet(fullBoard, nextStreet);
        const resetBots = updatedBots.map(b => b.folded ? b : { ...b, streetBet: 0 });
        const { updatedBots: nb, tableBet: tBet, potAdded } = botStreetAction(nextStreet, resetBots, nextBoard, finalPot);
        const activeNext = nb.filter(b => !b.folded);

        setBots(resetBots);
        setPot(finalPot);
        setStreetPot(finalPot);
        setPlayerChips(newPlayerChips);
        setTableBet(0);
        setPlayerStreetBet(0);
        setPhase(nextStreet);

        animateBots(resetBots, nb, () => {
          if (activeNext.length === 0) {
            doEndHand(false, finalPot + potAdded, newPlayerChips, nb, fullBoard, playerHoleCards);
          } else {
            setPot(finalPot + potAdded);
            setTableBet(tBet);
          }
        });
      }
    });
  };

  // ── Render: Setup ─────────────────────────────────────────────────────────────

  if (phase === 'setup') {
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
                    ? 'bg-emerald-700 border-emerald-500 text-white shadow-lg shadow-emerald-900/40'
                    : 'bg-white/5 border-white/15 text-gray-400 hover:bg-white/10 hover:text-white'
                  }`}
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

        <div className="flex items-center justify-between bg-white/5 border border-white/10 rounded-2xl px-5 py-3">
          <span className="text-[10px] uppercase tracking-widest text-gray-500">Starting chips</span>
          <span className="font-bold text-yellow-400 font-mono">{fmt(STARTING_CHIPS)}</span>
        </div>

        <div className="text-center">
          <button
            onClick={() => {
              const initialBots = Array.from({ length: botCount }, (_, i) => makeBot(i));
              setBots(initialBots);
              dealHand(initialBots, STARTING_CHIPS);
            }}
            className="bg-gradient-to-r from-emerald-600 to-emerald-500 hover:from-emerald-500 hover:to-emerald-400
              text-white font-bold py-4 px-12 rounded-2xl text-base tracking-wide
              transition-all duration-150 active:scale-95 shadow-lg shadow-emerald-900/40"
          >
            Start Playing ♠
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
          {playerWon && (
            <p className="text-lg font-bold text-yellow-400 mt-3 font-mono">{fmt(playerChips)}</p>
          )}
        </div>
        <button
          onClick={() => setPhase('setup')}
          className="bg-gradient-to-r from-emerald-600 to-emerald-500 hover:from-emerald-500 hover:to-emerald-400
            text-white font-bold py-4 px-10 rounded-2xl text-base
            transition-all duration-150 active:scale-95 shadow-lg shadow-emerald-900/40"
        >
          Play Again
        </button>
      </div>
    );
  }

  // ── Render: Active Hand ───────────────────────────────────────────────────────

  const isResult = phase === 'result';
  const { topRow, leftBot, rightBot } = getBotArrangement(bots);
  const collectedPot = streetPot; // chips from previous streets only, stable during current betting
  // Horizontal positions for top-row bot chips on the felt; compressed inward when side bots are present
  const hasSideBots = leftBot !== null || rightBot !== null;
  const topXPositions = hasSideBots
    ? ({ 2: ['36%', '64%'], 3: ['28%', '50%', '72%'] }[topRow.length] || ['50%'])
    : ({ 1: ['50%'], 2: ['33%', '67%'], 3: ['22%', '50%', '78%'] }[topRow.length] || ['50%']);

  const communityDelay = (i) => {
    if (isResult) return undefined;
    if (phase === 'flop' && i < 3) return i * 150;
    if ((phase === 'turn' && i === 3) || (phase === 'river' && i === 4)) return 0;
    return undefined;
  };

  return (
    <div className="space-y-2">
      {/* Street label + active count */}
      <div className="flex justify-between items-center px-1 h-5">
        {!isResult && (
          <>
            <span className="text-xs uppercase tracking-[0.2em] text-emerald-400/70 font-semibold">
              {STREET_LABEL[phase]}
            </span>
            <span className="text-[10px] text-gray-600">
              {bots.filter(b => !b.folded).length}/{bots.length} active
            </span>
          </>
        )}
      </div>

      {/* Top row bots */}
      {topRow.length > 0 && (
        <div className="flex justify-center gap-3">
          {topRow.map(bot => (
            <BotSeatTop key={bot.id} bot={bot} revealed={revealed} dealKey={dealKey} />
          ))}
        </div>
      )}

      {/* Middle row: side bots + oval table */}
      <div className="flex items-center gap-2">
        {leftBot && <BotSeatSide bot={leftBot} revealed={revealed} dealKey={dealKey} />}

        {/* Oval felt table */}
        <div
          className="relative flex-1 min-w-0"
          style={{
            height: 200,
            borderRadius: 100,
            border: '18px solid #7a4520',
            boxShadow: [
              '0 0 0 2px #1a0a02',
              'inset 0 0 0 2px rgba(0,0,0,0.45)',
              'inset 0 4px 10px rgba(255,255,255,0.16)',
              'inset 0 -3px 8px rgba(0,0,0,0.40)',
              'inset 0 0 55px rgba(0,0,0,0.22)',
              '0 8px 36px rgba(0,0,0,0.72)',
            ].join(', '),
            backgroundImage: [
              'radial-gradient(ellipse at 50% 50%, #267042 0%, #165030 55%, #0d3d24 100%)',
              'repeating-linear-gradient(45deg,rgba(0,0,0,0.04) 0px,rgba(0,0,0,0.04) 1px,transparent 1px,transparent 8px)',
            ].join(', '),
          }}
        >
          {/* Per-bot chip stacks on the felt */}
          {!isResult && topRow.map((bot, i) =>
            bot.streetBet > 0 && !bot.folded ? (
              <div key={`chip-${bot.id}`} className="absolute"
                style={{ left: topXPositions[i], top: 16, transform: 'translateX(-50%)' }}
              >
                <ChipStack amount={bot.streetBet} size="sm" />
              </div>
            ) : null
          )}
          {!isResult && leftBot && !leftBot.folded && leftBot.streetBet > 0 && (
            <div className="absolute" style={{ left: '7%', top: 16 }}>
              <ChipStack amount={leftBot.streetBet} size="sm" />
            </div>
          )}
          {!isResult && rightBot && !rightBot.folded && rightBot.streetBet > 0 && (
            <div className="absolute" style={{ right: '7%', top: 16 }}>
              <ChipStack amount={rightBot.streetBet} size="sm" />
            </div>
          )}

          {/* Community cards */}
          <div className="absolute left-1/2 -translate-x-1/2 flex gap-1.5" style={{ top: 44 }}>
            {[0, 1, 2, 3, 4].map(i => {
              const isRev = i < visibleBoard.length;
              const animKey = `${dealKey}-c${i}-${isRev ? 'r' : 'h'}`;
              return isRev
                ? <PlayingCard key={animKey} card={fullBoard[i]} size="sm" animDelay={communityDelay(i)} />
                : <CardBack key={animKey} size="sm" />;
            })}
          </div>

          {/* Collected pot (chips from previous streets only) */}
          {collectedPot > 0 && !isResult && (
            <div className="absolute left-1/2 -translate-x-1/2 flex flex-col items-center gap-0.5" style={{ top: 104 }}>
              <span style={{ fontSize: 8, letterSpacing: '0.18em', color: 'rgba(110,231,183,0.55)', textTransform: 'uppercase', fontWeight: 600 }}>
                Pot
              </span>
              <ChipStack amount={collectedPot} size="md" />
            </div>
          )}

          {/* Player street bet */}
          {!isResult && playerStreetBet > 0 && (
            <div className="absolute left-1/2 -translate-x-1/2" style={{ bottom: 14 }}>
              <TableBet amount={playerStreetBet} />
            </div>
          )}

          {/* Flying chip animations */}
          {playerBetAnim && (
            <div key={playerBetAnim.id} className="chip-token chip-fly-player">
              <PokerChip rim={playerBetAnim.rim} ins={playerBetAnim.ins} size={18} />
            </div>
          )}
          {botBetAnim && (
            <div key={botBetAnim.id} className="chip-token chip-fly-opp">
              <PokerChip rim={botBetAnim.rim} ins={botBetAnim.ins} size={18} />
            </div>
          )}
          {potWinAnim && (
            <div key={potWinAnim.id}
              className={`chip-token ${potWinAnim.toPlayer ? 'chip-fly-pot-player' : 'chip-fly-pot-opp'}`}
            >
              <PokerChip rim={potWinAnim.rim} ins={potWinAnim.ins} size={18} />
            </div>
          )}

          {/* Result banner */}
          {isResult && result && (
            <div
              className="absolute inset-0 flex flex-col items-center justify-center"
              style={{ borderRadius: 80, background: 'rgba(0,0,0,0.75)', backdropFilter: 'blur(3px)' }}
            >
              <span className="text-3xl mb-1">
                {result.won === true ? '🏆' : result.won === false ? '💸' : '🤝'}
              </span>
              <span className={`text-lg font-black tracking-wide ${
                result.won === true ? 'text-emerald-400' :
                result.won === false ? 'text-red-400' : 'text-yellow-400'
              }`}>
                {result.message}
              </span>
              {result.sub && (
                <span className="text-xs text-gray-400 mt-0.5 italic">{result.sub}</span>
              )}
              <span className="text-[9px] text-gray-600 mt-2 uppercase tracking-[0.2em]">
                Dealing next hand…
              </span>
            </div>
          )}
        </div>

        {rightBot && <BotSeatSide bot={rightBot} revealed={revealed} dealKey={dealKey} />}
      </div>

      {/* Player area */}
      <div className="flex flex-col items-center gap-1">
        <div className="flex items-center gap-3">
          <div style={{
            width: 38, height: 38, borderRadius: '50%', flexShrink: 0,
            background: 'radial-gradient(circle at 30% 25%, #10b981, #047857)',
            border: '2.5px solid #34d399',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            boxShadow: '0 0 10px rgba(16,185,129,0.35), 0 4px 14px rgba(0,0,0,0.65)',
            fontSize: 18, lineHeight: 1,
          }}>
            🧑
          </div>
          <div className="flex gap-2 drop-shadow-lg">
            {playerHoleCards.map((c, i) => (
              <PlayingCard key={`${dealKey}-h${i}`} card={c} size="md" animDelay={i * 150} />
            ))}
          </div>
        </div>
        <span style={{ fontFamily: 'ui-monospace,monospace', fontWeight: 700, fontSize: 11, color: '#facc15' }}>
          {fmt(playerChips)}
        </span>
        <span style={{ fontSize: 9, color: '#6b7280', fontWeight: 600, letterSpacing: '0.12em', textTransform: 'uppercase' }}>
          You
        </span>
      </div>

      {/* Action buttons — hidden while bots are acting, pot is animating, or during result */}
      {!isResult && !botActing && !potWinAnim && (
        <div className="relative">
          {showRaiseMenu && (
            <RaiseMenu
              pot={pot}
              playerSB={playerStreetBet}
              oppSB={tableBet}
              playerChips={playerChips}
              onRaise={handleRaise}
              onCancel={() => setShowRaiseMenu(false)}
            />
          )}
          <ActionButtons
            onAction={a => a === 'raise' ? setShowRaiseMenu(true) : handleAction(a)}
            disabled={false}
            toCall={toCall}
          />
        </div>
      )}
    </div>
  );
}
