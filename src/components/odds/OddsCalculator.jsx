// Odds (in the Review tab): pick your hand, any opponents' hands you want to
// name and the board, and see everyone's equity; enter the pot and the call to
// see the pot odds and whether calling pays. A decision from a hand you're
// reviewing can open here (`incoming`) with its cards, board, pot and call
// filled in. The maths is in engine/oddsCalculator.js.
import { useEffect, useMemo, useState } from 'react';
import CardSlot from '../evaluator/CardSlot';
import CardPicker from '../evaluator/CardPicker';
import PlayerHand from './PlayerHand';
import PotOddsPanel from './PotOddsPanel';
import { calcEquity, checkInputs, MAX_PLAYERS } from '../../engine/oddsCalculator';
import { evaluateBestHand, RANKS, SUITS } from '../../engine/handEvaluator';
import { loadResume, saveResume } from '../../platform/storage';
import { resumeOn } from '../../ui/automation';

// What you typed comes back after a reload (cards as the picker made them).
const RESUME_KEY = 'odds';
const okCard = c => c == null || (typeof c === 'object' && RANKS.includes(c.rank) && SUITS.includes(c.suit));
function resumed() {
  if (!resumeOn()) return null;
  const r = loadResume(RESUME_KEY);
  const hands = Array.isArray(r?.players) && r.players.length >= 2 && r.players.length <= MAX_PLAYERS
    && r.players.every(h => Array.isArray(h) && h.length === 2 && h.every(okCard));
  const boardOk = Array.isArray(r?.board) && r.board.length === 5 && r.board.every(okCard);
  return hands && boardOk ? r : null;
}

const BOARD_NAMES = ['first flop card', 'second flop card', 'third flop card', 'turn card', 'river card'];
const emptyHand = () => [null, null];
const startPlayers = () => [emptyHand(), emptyHand()];
const startBoard = () => Array(5).fill(null);

// Where the picker goes after a card lands: on through your hand and the board;
// within an opponent's hand to its other empty slot, then stop (an opponent's
// empty slots mean "any hand", so the picker doesn't fill them on its own).
function nextSlot(slot, players, board) {
  if (slot.kind === 'p' && slot.p > 0) {
    const other = 1 - slot.i;
    return players[slot.p][other] ? null : { kind: 'p', p: slot.p, i: other };
  }
  const order = [
    ...players[0].map((c, i) => ({ kind: 'p', p: 0, i, card: c })),
    ...board.map((c, i) => ({ kind: 'b', i, card: c })),
  ];
  const cur = order.findIndex(s => s.kind === slot.kind && s.i === slot.i && (s.kind === 'b' || s.p === slot.p));
  for (let k = 1; k < order.length; k++) {
    const s = order[(cur + k) % order.length];
    if (!s.card) return s.kind === 'b' ? { kind: 'b', i: s.i } : { kind: 'p', p: 0, i: s.i };
  }
  return null;
}

function slotName(slot) {
  if (!slot) return '';
  if (slot.kind === 'b') return `the ${BOARD_NAMES[slot.i]}`;
  if (slot.p === 0) return `your ${slot.i === 0 ? 'first' : 'second'} card`;
  return `opponent ${slot.p}'s ${slot.i === 0 ? 'first' : 'second'} card`;
}

export default function OddsCalculator({ incoming = null, onBack = null }) {
  const [saved] = useState(resumed);
  const [players, setPlayers] = useState(() => saved?.players ?? startPlayers());
  const [board, setBoard] = useState(() => saved?.board ?? startBoard());
  const [activeSlot, setActiveSlot] = useState(() => (saved ? null : { kind: 'p', p: 0, i: 0 }));
  const [pot, setPot] = useState(() => (typeof saved?.pot === 'string' ? saved.pot : ''));
  const [toCall, setToCall] = useState(() => (typeof saved?.toCall === 'string' ? saved.toCall : ''));
  useEffect(() => { saveResume(RESUME_KEY, { players, board, pot, toCall }); }, [players, board, pot, toCall]);
  // The last answer, tagged with the inputs it was for (so a stale one shows dimmed).
  const [calc, setCalc] = useState({ key: '', result: null });

  // A decision handed over from a hand review replaces what's here.
  useEffect(() => {
    if (!incoming || incoming.restored) return;
    setPlayers(incoming.players.map(h => [h[0] || null, h[1] || null]));
    setBoard(incoming.board.map(c => c || null));
    setPot(incoming.pot > 0 ? String(incoming.pot) : '');
    setToCall(incoming.toCall > 0 ? String(incoming.toCall) : '');
    setActiveSlot(null);
  }, [incoming?.nonce]); // eslint-disable-line react-hooks/exhaustive-deps

  const usedCards = [...players.flat(), ...board].filter(Boolean);
  const key = JSON.stringify([players, board]);
  const check = checkInputs(players, board);

  // Work the equity out just after the screen updates, so picking a card never waits on it.
  useEffect(() => {
    if (!check.ok) { setCalc({ key, result: null }); return undefined; }
    const t = setTimeout(() => setCalc({ key, result: calcEquity({ players, board }) }), 20);
    return () => clearTimeout(t);
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps

  const result = calc.result && !calc.result.error ? calc.result : null;
  const stale = calc.key !== key;
  const working = check.ok && stale;

  const heroName = useMemo(() => {
    const cards = [...players[0], ...board].filter(Boolean);
    if (cards.length < 5 || players[0].some(c => !c)) return '';
    return evaluateBestHand(cards)?.name || '';
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps

  const placeCard = (card) => {
    const slot = activeSlot;
    if (!slot) return;
    let nextPlayers = players, nextBoard = board;
    if (slot.kind === 'b') {
      nextBoard = board.map((c, i) => (i === slot.i ? card : c));
      setBoard(nextBoard);
    } else {
      nextPlayers = players.map((h, p) => (p === slot.p ? h.map((c, i) => (i === slot.i ? card : c)) : h));
      setPlayers(nextPlayers);
    }
    setActiveSlot(nextSlot(slot, nextPlayers, nextBoard));
  };

  // Tapping a filled slot takes its card off; either way the slot is picked next.
  const tapPlayerSlot = (p, i) => {
    if (players[p][i]) setPlayers(ps => ps.map((h, k) => (k === p ? h.map((c, j) => (j === i ? null : c)) : h)));
    setActiveSlot({ kind: 'p', p, i });
  };
  const tapBoardSlot = (i) => {
    if (board[i]) setBoard(b => b.map((c, j) => (j === i ? null : c)));
    setActiveSlot({ kind: 'b', i });
  };

  const addOpponent = () => {
    if (players.length >= MAX_PLAYERS) return;
    setPlayers(ps => [...ps, emptyHand()]);
  };
  const removeOpponent = (p) => {
    setPlayers(ps => ps.filter((_, k) => k !== p));
    setActiveSlot(s => (s?.kind === 'p' && s.p >= p ? (s.p === p ? null : { ...s, p: s.p - 1 }) : s));
  };
  const clearCards = () => {
    setPlayers(ps => ps.map(emptyHand));
    setBoard(startBoard());
    setActiveSlot({ kind: 'p', p: 0, i: 0 });
  };

  const boardCount = board.filter(Boolean).length;
  const method = !result ? '' : result.exact
    ? `Exact: all ${result.deals.toLocaleString()} ways the hand can finish counted.`
    : `Estimated from ${result.deals.toLocaleString()} random deals (within about half a percent).`;

  return (
    <div className="space-y-3" data-testid="odds-calculator">
      {/* The title only on wider screens: on a phone the tab bar already says Odds,
          and the room keeps everyone's equity above the sticky card picker. */}
      {onBack && (
        <div data-testid="odds-from-review" className="flex items-center justify-between gap-2 rounded-xl border border-sky-400/30 bg-sky-400/5 px-3 py-2">
          <p className="text-[11px] text-sky-100 leading-snug">Your decision from the hand you're reviewing. Change any card to try other hands.</p>
          <button type="button" data-testid="odds-back-to-review" onClick={onBack}
            className="shrink-0 rounded-lg border border-white/15 px-2.5 py-1.5 text-[11px] font-semibold text-white">Back to the hand</button>
        </div>
      )}
      <div className="hidden sm:block text-center pt-1">
        <h1 className="text-lg font-extrabold tracking-wide">Odds calculator</h1>
        <p className="text-xs text-gray-400">Your equity against other hands, and what a call needs to pay.</p>
      </div>

      {/* On a computer: the felt and pot odds on the left, the card picker beside them. */}
      <div className="space-y-3 desk-cols">
      <div className="space-y-3">
      {/* The felt: the board, then every player's hand and equity */}
      <div
        className="relative rounded-[28px] overflow-hidden"
        style={{
          background: 'linear-gradient(160deg, #1d6b40 0%, #145230 50%, #0e3d25 100%)',
          border: '6px solid #5a3018',
          boxShadow: '0 0 0 2px #3a1d0a, 0 18px 40px rgba(0,0,0,0.7)',
        }}
      >
        <div className="p-3 space-y-3">
          <section>
            <p className="text-[10px] uppercase tracking-[0.25em] text-center mb-2" style={{ color: 'rgba(240,165,0,0.8)' }}>
              The Board {boardCount === 0 && <span className="normal-case tracking-normal text-gray-300/70">(empty = before the flop)</span>}
            </p>
            <div className="flex gap-1.5 justify-center">
              {board.map((card, i) => (
                <CardSlot key={i} card={card} testId={`odds-slot-b-${i}`}
                  label={['Flop 1', 'Flop 2', 'Flop 3', 'Turn', 'River'][i]}
                  isActive={activeSlot?.kind === 'b' && activeSlot.i === i}
                  onClick={() => tapBoardSlot(i)} />
              ))}
            </div>
          </section>

          <div className="flex flex-wrap justify-center gap-2">
            {players.map((cards, p) => (
              <PlayerHand key={p} index={p} cards={cards} activeSlot={activeSlot}
                onSlotClick={tapPlayerSlot}
                onRemove={p > 0 && players.length > 2 ? () => removeOpponent(p) : null}
                result={result?.players[p]} stale={stale}
                handName={p === 0 ? heroName : ''} />
            ))}
          </div>

          <div className="flex items-center justify-between gap-2">
            <button type="button" data-testid="odds-add-opponent" onClick={addOpponent}
              disabled={players.length >= MAX_PLAYERS}
              className="rounded-lg px-3 text-xs font-semibold text-white disabled:opacity-40"
              style={{ minHeight: 40, background: 'rgba(0,0,0,0.3)', border: '1px solid rgba(255,255,255,0.15)' }}>
              + Add opponent
            </button>
            <button type="button" data-testid="odds-clear" onClick={clearCards}
              className="text-xs text-gray-300 hover:text-red-300 px-3 rounded"
              style={{ minHeight: 40 }}>
              Clear cards
            </button>
          </div>

          <p data-testid="odds-method" className="text-[11px] text-center text-gray-200/80 leading-snug" style={{ minHeight: 16 }} aria-live="polite">
            {!check.ok ? check.reason : working && !result ? 'Working it out…' : method}
          </p>
        </div>
      </div>

      <PotOddsPanel pot={pot} toCall={toCall} onPot={setPot} onToCall={setToCall}
        equity={result && !stale ? result.players[0].equity : null} cardsReady={check.ok}
        onFocus={() => setActiveSlot(null)} />
      </div>

      <CardPicker usedCards={usedCards} onCardSelect={placeCard} activeSlot={activeSlot}
        prompt={`Pick ${slotName(activeSlot)}`}
        doneText="Tap a card slot to add or change a card."
        className={`picker-flow ${activeSlot ? '' : 'picker-rest'}`} />
      </div>
    </div>
  );
}
