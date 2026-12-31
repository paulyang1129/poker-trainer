// A multiway practice situation being played: three to six players, each with
// their own stack, on the same table the Friends tab draws (FriendsFelt), run by
// the friends table's rules (engine/friendTable.js) right here in the browser.
// The other players are bots (engine/botBrain/friendBots.js).
//
// The deal (engine/multiwaySpots.js dealMultiway) arrives with the set-up action
// already played and the player to act. Your first decision is graded against
// the spot's written answer with the multiway price (gradeMultiwayDecision);
// later ones by the usual decision grading. When the hand is over every card
// turns face up for a moment, then onFinished({ table, decisions }) hands the
// result to the Trainer for the review.
import { getSettings } from '../../ui/settings';
import { cleanLook } from '../../engine/cosmetics';
import { useEffect, useMemo, useRef, useState } from 'react';
import FriendsFelt from '../friends/FriendsFelt';
import ActionButtons from '../shared/ActionButtons';
import RaiseMenu from '../shared/RaiseMenu';
import { applyAction, dealRunout, totalChips } from '../../engine/friendTable.js';
import { friendBotAction } from '../../engine/botBrain/friendBots.js';
import { createBrain, createReads } from '../../engine/botBrain/index.js';
import {
  heroView, heroLegal, heroGradeCtx, decisionPoint, gradeMultiwayDecision, posName, heroActsLast, reseatAdvice,
} from '../../engine/multiwaySpots.js';
import { evaluateDecision } from '../../engine/decisionAnalyzer';
import { adviseMove, setupFromTable } from '../../engine/handAdvice.js';
import { BIG_BLIND, fmt } from '../../engine/constants';
import { testOverrides } from '../../engine/testOverrides.js';
import CoachPanel from './CoachPanel';

// How long a bot takes, how fast an all-in board comes out, and how long the
// finished hand (every card face up) stays before the review. Faster once you've
// folded: you're only watching.
const BOT_MS = [650, 1150];
const BOT_MS_FOLDED = [220, 380];
const RUNOUT_MS = 1200;
const HOLD_MS = 2600;

// deal.resume: the table, your decisions and the bots' brains as they were
// before a reload, so the hand carries on from there. onSnapshot gets the same
// after every change (the Trainer keeps it for a reload).
// coachOn: coach mode (the verdict after your key decision, before it plays);
// onCoachRetry(decision): Try again was pressed, the first try is to be counted.
export default function MultiwaySpot({ deal, banner, playerAvatar = 'fox', playerLook = null, onFinished, onSnapshot, coachOn = false, onCoachRetry }) {
  const heroSeat = deal.heroSeat;
  const resume = deal.resume?.table?.hand ? deal.resume : null;
  const [table, setTable] = useState(() => {
    if (resume) return resume.table;
    // Your seat shows your avatar and your position ("BTN (you)").
    const t = { ...deal.table, seats: deal.table.seats.map((s, i) => (i === heroSeat ? { ...s, name: deal.seats[i].pos, avatar: playerAvatar, look: cleanLook(playerLook) } : s)) };
    return t;
  });
  const [stamp, setStamp] = useState(0);
  const [raising, setRaising] = useState(false);
  // Coach mode: { move: { type, amount }, result, toCall, street, retry }.
  const [coach, setCoach] = useState(() => (resume?.coach?.move ? resume.coach : null));
  const coachPassRef = useRef(false);
  const [retried, setRetried] = useState(!!deal.retry);
  const decisionsRef = useRef(Array.isArray(resume?.decisions) ? resume.decisions : []);
  const doneRef = useRef(false);
  const tableRef = useRef(table);
  tableRef.current = table;
  const to = testOverrides();
  const fast = !!to.fastMultiway;

  // One brain per bot, and table reads they share (as at a friends table).
  const bots = useMemo(() => {
    const brains = {};
    deal.table.seats.forEach(s => {
      if (!s.bot) return;
      const saved = resume?.brains?.[s.playerId];
      brains[s.playerId] = saved && typeof saved === 'object' && saved.traits ? saved : createBrain();
    });
    const reads = resume?.reads && typeof resume.reads === 'object' && resume.reads.players ? resume.reads : createReads();
    return { brains, reads };
  }, [deal]);
  useEffect(() => {
    onSnapshot?.({ table, decisions: decisionsRef.current, brains: bots.brains, reads: bots.reads, coach });
  }, [table, coach]); // eslint-disable-line react-hooks/exhaustive-deps

  const update = (t) => { setTable(t); setStamp(x => x + 1); };

  // Bots act, the board runs out, and a finished hand goes to the review.
  useEffect(() => {
    const h = table.hand;
    if (!h) return undefined;
    if (h.result) {
      if (doneRef.current) return undefined;
      const timer = setTimeout(() => {
        if (doneRef.current) return;
        doneRef.current = true;
        onFinished?.({ table: tableRef.current, decisions: decisionsRef.current });
      }, fast ? 300 : HOLD_MS);
      return () => clearTimeout(timer);
    }
    if (h.runout) {
      const timer = setTimeout(() => update(dealRunout(tableRef.current)), fast ? 120 : RUNOUT_MS);
      return () => clearTimeout(timer);
    }
    const seat = h.toAct;
    if (seat < 0 || seat === heroSeat || !table.seats[seat]?.bot) return undefined;
    const folded = h.players[heroSeat]?.folded;
    const [lo, hi] = fast ? [60, 90] : folded ? BOT_MS_FOLDED : BOT_MS;
    const timer = setTimeout(() => {
      const t = tableRef.current;
      if (t.hand !== h) return;
      const id = t.seats[seat].playerId;
      let a = friendBotAction(t, seat, bots.brains[id], bots.reads);
      // e2e hook: every bot just checks or calls, so a test can play a spot out.
      if (to.multiwayBotsCall && a) a = { type: heroLegalFor(t, seat)?.canCheck ? 'check' : 'call' };
      try { update(applyAction(t, seat, a ?? { type: 'fold' })); } catch { update(applyAction(t, seat, { type: 'fold' })); }
    }, lo + Math.random() * (hi - lo));
    return () => clearTimeout(timer);
  }, [stamp]); // eslint-disable-line react-hooks/exhaustive-deps

  // Dev-only test state (like the heads-up __TRAINER_STATE__), for the soak test.
  const startTotal = useMemo(() => totalChips(deal.table), [deal]);
  useEffect(() => {
    if (!import.meta.env.DEV) return;
    window.__MULTIWAY_STATE__ = {
      total: totalChips(table), start: startTotal, street: table.hand.street, toAct: table.hand.toAct,
      heroSeat, over: !!table.hand.result, players: table.seats.length,
      hole: JSON.stringify(table.hand.players[heroSeat]?.hole ?? null), board: JSON.stringify(table.hand.board),
      decisions: decisionsRef.current.length,
    };
  });

  const view = useMemo(() => heroView(table), [table]);
  const h = view.hand;
  const legal = heroLegal(table, heroSeat);
  const me = table.seats[heroSeat];
  const mine = table.hand.players[heroSeat];

  // Your move: graded, then played on the table.
  const act = (type, amount = 0) => {
    const t = tableRef.current;
    const l = heroLegal(t, heroSeat);
    if (!l || doneRef.current) return;
    const p = t.hand.players[heroSeat];
    const toCall = l.toCall;
    const graded = type === 'fold' && toCall === 0 ? 'fold' : type;
    const raiseTo = type === 'raise' ? Math.min(amount, l.maxTarget) : 0;
    const board = t.hand.board.slice(0, t.hand.shown);
    const point = decisionPoint(t, heroSeat, deal.seats);
    let result;
    if (decisionsRef.current.length === 0 && coachOn && !coachPassRef.current) {
      // Coach mode: show the verdict first; the move waits for Continue.
      if (coach) return;
      setRaising(false);
      setCoach({ move: { type, amount }, result: gradeMultiwayDecision({ ...deal, ...point }, graded, raiseTo, { mixed: getSettings().mixed }), toCall, street: t.hand.street, retry: retried,
        decision: { street: t.hand.street, action: graded, board, holeCards: [...p.hole], position: deal.seats[heroSeat].pos, facingBet: toCall > 0 } });
      return;
    }
    coachPassRef.current = false;
    if (decisionsRef.current.length === 0) {
      result = gradeMultiwayDecision({ ...deal, ...point }, graded, raiseTo, { mixed: getSettings().mixed });
    } else {
      // Later decisions. The fallback grading only knows the heads-up seats (the
      // button in position, the big blind out of it), so its words are fitted to
      // your real seat (reseatAdvice): the cutoff isn't told "from the big blind".
      // Graded by the spot advisor (the same one the key decision and the
      // Review tab use) from the hand as it stands; the rules of thumb only if
      // the advisor can't read the table.
      const inPos = heroActsLast(t, heroSeat);
      result = adviseMove(setupFromTable(t, heroSeat, deal.seats), graded, { raiseToChips: raiseTo, bigBlind: BIG_BLIND })
        ?? reseatAdvice(evaluateDecision(t.hand.street, graded, p.hole, board, inPos ? 'BTN' : 'BB', {
        pot: point.winPot, toCall, tableBet: t.hand.tableBet, raiseTo, stack: t.seats[heroSeat].chips + p.streetBet, bigBlind: BIG_BLIND,
        ...heroGradeCtx(t, heroSeat),
      }), deal.seats[heroSeat].pos, inPos);
    }
    decisionsRef.current = [...decisionsRef.current, {
      street: t.hand.street, action: graded, board, holeCards: [...p.hole], position: deal.seats[heroSeat].pos,
      facingBet: toCall > 0, ...result,
    }];
    setRaising(false);
    const action = type === 'raise' ? { type: 'raise', amount: raiseTo }
      : type === 'call' && toCall === 0 ? { type: 'check' } : { type };
    try { update(applyAction(t, heroSeat, action)); } catch { /* not your turn any more */ }
  };

  const coachContinue = () => {
    const c = coach;
    if (!c) return;
    setCoach(null);
    coachPassRef.current = true;
    act(c.move.type, c.move.amount);
  };
  const coachRetry = () => {
    const c = coach;
    if (!c) return;
    setCoach(null);
    if (!retried) { onCoachRetry?.({ ...c.decision, ...c.result }); setRetried(true); }
  };

  // What the line above the buttons says.
  let status;
  if (h.result) status = resultLine(h.result, table, deal);
  else if (legal) status = `${legal.toCall > 0 ? `Your turn · ${fmt(legal.toCall)} to call` : 'Your turn'} · ${livePlayers(table)} in`;
  else if (h.runout) status = 'All in: the board runs out';
  else if (mine.folded) status = 'You folded · the hand plays out';
  else status = `${posName(deal.seats[h.toAct]?.pos ?? '')} is thinking…`;

  const maxOppTotal = Math.max(0, ...Object.entries(table.hand.players)
    .filter(([k, q]) => Number(k) !== heroSeat && !q.folded && table.seats[k].chips > 0)
    .map(([k, q]) => table.seats[k].chips + q.streetBet));

  // The banner's title already names the street, so nothing else goes above the
  // table: on a phone every line there is a line the table and buttons lose.
  // The Trainer passes it as a function of the street on the table and whether
  // you've acted yet, so its street label follows the hand.
  const top = typeof banner === 'function' ? banner(h.street, decisionsRef.current.length > 0) : banner;

  const bar = (
    <div data-testid="action-bar" className="action-bar sticky bottom-0 z-30 -mx-3 px-3 pt-2 space-y-2">
      <p data-testid="turn-status" className="flex justify-between text-xs px-1" aria-live="polite">
        <span data-testid="multiway-status" style={{ color: legal ? '#f5c518' : '#9ca3af', fontWeight: 700 }}>{status}</span>
        <span data-testid="multiway-pot" style={{ color: '#d1d5db', fontVariantNumeric: 'tabular-nums' }}>Pot {fmt(h.potTotal)}</span>
      </p>
      {coach && <CoachPanel coach={{ ...coach, pot: null }} bigBlind={BIG_BLIND} onContinue={coachContinue} onRetry={coachRetry} />}
      {!coach && !h.result && !mine.folded && (
        <div className="relative">
          {legal && raising && legal.canRaise && (
            <RaiseMenu
              pot={h.potTotal}
              playerSB={mine.streetBet}
              oppSB={table.hand.tableBet}
              playerChips={me.chips}
              maxOppTotal={maxOppTotal}
              minRaiseTotal={legal.minTarget}
              bigBlind={BIG_BLIND}
              onRaise={(total) => act('raise', total)}
              onCancel={() => setRaising(false)}
            />
          )}
          <ActionButtons
            onAction={(a) => (a === 'raise' ? setRaising(true) : act(a))}
            disabled={!legal}
            toCall={legal ? legal.toCall : 0}
            callAllIn={!!legal && legal.toCall > 0 && legal.toCall >= me.chips}
            raiseLocked={legal ? !legal.canRaise : false}
            chipsIn={mine.streetBet}
          />
        </div>
      )}
    </div>
  );

  return (
    <div data-testid="multiway-spot" data-street={h.street} data-players-in={livePlayers(table)} data-over={h.result ? 'true' : undefined}>
      <FriendsFelt
        view={view}
        meta={{ hostSeat: heroSeat, isHost: false, connected: {} }}
        stamp={stamp}
        send={() => {}}
        top={top}
        topAside
        bar={bar}
        mode="trainer"
        botTags={false}
      />
    </div>
  );
}

const heroLegalFor = (t, seat) => heroLegal(t, seat);
const livePlayers = t => Object.values(t.hand.players).filter(p => !p.folded).length;

// The line over the buttons once the hand is over. Each winner's figure is
// what they gained in the hand (chips now against the start of the hand), as
// the heads-up Trainer's win banner and the review show, not the whole pot they
// collected (that counts their own chips coming back). A winner who still came
// out behind (won a small main pot, lost a side pot) gets the pot "back".
function resultLine(result, t, deal) {
  const { heroSeat } = deal;
  const won = result.winners.filter(w => w.amount > 0);
  if (!won.length) return 'Hand over';
  return won.map(w => {
    const you = w.seat === heroSeat;
    const start = you ? deal.stackStart : Math.round((deal.seats[w.seat]?.stackBB ?? 0) * BIG_BLIND);
    const net = t.seats[w.seat].chips - start;
    const name = you ? 'You' : t.seats[w.seat].name;
    const what = net > 0 ? `${name} ${you ? 'win' : 'wins'} ${fmt(net)}` : `${name} ${you ? 'get' : 'gets'} ${fmt(w.amount)} back`;
    return `${what}${w.handName && result.showdown ? ` with ${w.handName}` : ''}`;
  }).join(', ');
}
