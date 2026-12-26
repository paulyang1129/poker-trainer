// "Review a hand": type in a hand you played (here or in any other game) and
// see, at each of your decisions, the odds and whether your move was right.
//
// You set the table (players, your seat, stacks, ante, and big blinds or the
// game's own chips), your cards and the board, and enter everyone's moves in
// turn: the builder knows whose turn it is and only offers legal moves
// (engine/spotBuilder.js). When your turn comes you enter what you did (or
// just ask for the answer); engine/spotAdvisor.js grades it, with the odds at
// that moment, every option scored and the reasons. Carry on and the hand goes
// on to its next decision; the review below lists every decision you made with
// its grade (engine/handReview.js). The hand is saved, so it's still there
// after a reload, and kept in "Hands you've reviewed" when you start a new one.
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  buildSpot, defaultSetup, validMoves, positionsFor, describeMove, BOARD_COUNT, moneyOf,
} from '../../../engine/spotBuilder.js';
import { adviseSpot, adviceBlocker, gradeMove } from '../../../engine/spotAdvisor.js';
import { heroDecisions, decisionKey, reviewDecision, reviewSummary, handTitle } from '../../../engine/handReview.js';
import { loadPref, savePref, loadResume, saveResume } from '../../../platform/storage';
import { resumeOn } from '../../../ui/automation';
import { REVIEW_EVENT, takeReview } from '../../../ui/reviewHandoff';
import CardPicker from '../CardPicker';
import TableSetup from './TableSetup';
import SpotTable from './SpotTable';
import MoveControls from './MoveControls';
import SpotAdvice from './SpotAdvice';
import HandReviewPanel from './HandReviewPanel';
import SavedHands from './SavedHands';
import { moveText, didText } from './words';
import { cleanSetup } from './savedSetup';

const PREF = 'poker-trainer-evaluator-spot';
export const SAVED_PREF = 'poker-trainer-reviewed-hands';
const MAX_SAVED = 20;
const STREET_WORD = { preflop: 'Preflop', flop: 'Flop', turn: 'Turn', river: 'River' };
const SLOT_WORD = ['the first flop card', 'the second flop card', 'the third flop card', 'the turn card', 'the river card'];

// Damaged moves and cards are taken off as a hand is read back (savedSetup.js).
function loadSetup() {
  try {
    const s = cleanSetup(JSON.parse(loadPref(PREF, '')));
    if (s) return { ...defaultSetup(s.players), ...s };
  } catch { /* nothing saved, or something unreadable: start fresh */ }
  return null;
}
function loadSaved() {
  try {
    const list = JSON.parse(loadPref(SAVED_PREF, '[]'));
    if (!Array.isArray(list)) return [];
    return list.filter(h => h && h.id).map(h => ({ ...h, setup: cleanSetup(h.setup) })).filter(h => h.setup);
  } catch { return []; }
}

const sameCard = (a, b) => a && b && a.rank === b.rank && a.suit === b.suit;
const sameHand = (a, b) => JSON.stringify({ ...a, savedId: 0 }) === JSON.stringify({ ...b, savedId: 0 });

// Every decision of yours in the hand, answered one at a time after the
// screen updates (each takes a few thousand run-outs) and remembered, so a
// decision is only worked out again when something it rests on changes.
function useReviews(setup) {
  const cache = useRef(new Map());
  const [, setTick] = useState(0);
  const decisions = useMemo(() => heroDecisions(setup), [setup]);
  useEffect(() => {
    const todo = decisions.filter(d => !cache.current.has(decisionKey(d)));
    if (!todo.length) return undefined;
    let i = 0, timer;
    const step = () => {
      const d = todo[i++];
      cache.current.set(decisionKey(d), reviewDecision(d));
      setTick(t => t + 1);
      if (i < todo.length) timer = setTimeout(step, 0);
    };
    timer = setTimeout(step, 40);
    return () => clearTimeout(timer);
  }, [decisions]);
  const reviews = decisions.map(d => {
    const r = cache.current.get(decisionKey(d));
    return r ? { ...r, n: d.n, before: d.before, spot: d.spot, move: d.move } : { ...d, pending: true };
  });
  const remember = (d, advice) => cache.current.set(decisionKey(d), reviewDecision(d, { advice }));
  return { reviews, remember };
}

export default function SpotBuilder({ onOpenOdds }) {
  const [setup, setSetup] = useState(() => loadSetup() || defaultSetup(6));
  const [slot, setSlot] = useState(() => (setup.heroCards[0] ? null : { kind: 'hero', i: 0 }));
  // { at, move } or { at, reveal: true } for your current decision; kept for a
  // reload (it only shows while `at` still matches the hand).
  const [guess, setGuess] = useState(() => {
    const g = resumeOn() ? loadResume('review-hand')?.guess : null;
    return g && typeof g === 'object' && Number.isFinite(g.at) ? g : null;
  });
  useEffect(() => { saveResume('review-hand', { guess }); }, [guess]);
  const [note, setNote] = useState(null);
  const [advice, setAdvice] = useState(null);
  const [saved, setSaved] = useState(loadSaved);

  useEffect(() => { savePref(PREF, JSON.stringify(setup)); }, [setup]);
  const storeSaved = (list) => { setSaved(list); savePref(SAVED_PREF, JSON.stringify(list)); };

  const money = useMemo(() => moneyOf(setup), [setup.units, setup.blinds]); // eslint-disable-line react-hooks/exhaustive-deps
  const spot = useMemo(() => buildSpot(setup), [setup]);
  const { reviews, remember } = useReviews(setup);
  // A decision opens in Odds with its pot and call in the units the hand is counted in.
  const openOdds = onOpenOdds ? (h) => onOpenOdds({ ...h, pot: money.fromBB(h.pot), toCall: h.toCall > 0 ? money.fromBB(h.toCall) : 0 }) : null;
  const heroTurn = spot.toAct === setup.hero && !spot.done;
  const blocker = heroTurn ? adviceBlocker(setup, spot) : null;
  const revealed = heroTurn && !blocker && guess && guess.at === spot.valid;

  // Work the answer out after the screen updates (it runs a few thousand run-outs).
  const adviceKey = revealed ? JSON.stringify([setup.players, setup.hero, setup.stackBB, setup.stacks, setup.ante, setup.units, setup.blinds, setup.heroCards, setup.board, setup.actions]) : null;
  useEffect(() => {
    if (!adviceKey) { setAdvice(null); return undefined; }
    setAdvice('working');
    const t = setTimeout(() => setAdvice(adviseSpot(setup)), 20);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [adviceKey]);

  // Every change keeps only the moves that still fit the new setup.
  const change = (fn) => {
    const next = fn(setup);
    const kept = validMoves(next);
    const dropped = (next.actions || []).length - kept.length;
    // The note stays until the next time moves are dropped or entered.
    if (dropped > 0) setNote(`${dropped} move${dropped === 1 ? '' : 's'} no longer fit the new table and ${dropped === 1 ? 'was' : 'were'} taken off.`);
    const seats = positionsFor(next.players);
    const oppCards = Object.fromEntries(Object.entries(next.oppCards || {}).filter(([pos]) => seats.includes(pos) && pos !== next.hero));
    setSetup({ ...next, actions: kept, oppCards });
  };

  const addMove = (mv) => {
    setNote(null);
    // Your own move with its answer already worked out: keep that answer for the review.
    if (mv.pos === setup.hero && advice && advice !== 'working') {
      const next = { ...setup, actions: [...setup.actions, mv] };
      const ds = heroDecisions(next);
      const d = ds[ds.length - 1];
      if (d && d.index === setup.actions.length) remember(d, advice);
    }
    change(s => ({ ...s, actions: [...s.actions, mv] }));
    setGuess(null);
  };
  const undo = () => { setNote(null); change(s => ({ ...s, actions: s.actions.slice(0, -1) })); setGuess(null); };
  const clearAction = () => { setNote(null); change(s => ({ ...s, actions: [] })); setGuess(null); };

  // Keep the hand in "Hands you've reviewed" (once you've made a decision in it).
  const keepHand = (list = saved) => {
    if (!reviews.length || !setup.heroCards.every(Boolean)) return list;
    // Decisions still being worked out in the background are graded now, so the
    // saved line counts every decision.
    const sum = reviewSummary(reviews.map(r => (r.pending ? reviewDecision(r) : r)));
    const words = [];
    if (sum.best) words.push(`${sum.best} right`);
    if (sum.close) words.push(`${sum.close} close`);
    if (sum.mistake) words.push(`${sum.mistake} mistake${sum.mistake === 1 ? '' : 's'}`);
    const line = `${reviews.length} decision${reviews.length === 1 ? '' : 's'}${words.length ? `: ${words.join(', ')}` : ''}`;
    const id = setup.savedId || `h${Date.now()}`;
    const rest = list.filter(h => h.id !== id && !sameHand(h.setup, setup));
    return [{ id, savedAt: Date.now(), title: handTitle(setup), line, setup: { ...setup, savedId: id } }, ...rest].slice(0, MAX_SAVED);
  };
  const newHand = () => {
    storeSaved(keepHand());
    change(s => {
      const { savedId, ...rest } = s; // eslint-disable-line no-unused-vars
      return { ...rest, actions: [], heroCards: [null, null], board: [null, null, null, null, null], oppCards: {} };
    });
    setGuess(null); setNote(null); setSlot({ kind: 'hero', i: 0 });
  };
  const openSaved = (h) => {
    storeSaved(keepHand());
    setSetup({ ...defaultSetup(h.setup.players), ...h.setup });
    setGuess(null); setNote(null); setSlot(null);
    if (typeof window !== 'undefined') window.scrollTo({ top: 0 });
  };
  // A hand sent from a table: keep the one on screen in your reviewed hands, then open it.
  const takeSent = useRef(null);
  takeSent.current = () => {
    const sent = takeReview();
    if (!sent) return;
    storeSaved(keepHand());
    setSetup({ ...defaultSetup(sent.setup.players), ...sent.setup });
    setGuess(null); setNote(null); setSlot(null);
    if (typeof window !== 'undefined') window.scrollTo({ top: 0 });
  };
  useEffect(() => {
    takeSent.current();
    const on = () => takeSent.current();
    window.addEventListener(REVIEW_EVENT, on);
    return () => window.removeEventListener(REVIEW_EVENT, on);
  }, []);
  const deleteSaved = (id) => storeSaved(saved.filter(h => h.id !== id));

  // Quick entry: everyone before you folds (before the flop) or checks (after it).
  const passToHero = () => change(s => {
    let next = s;
    for (let k = 0; k < 12; k++) {
      const sp = buildSpot(next);
      if (!sp.toAct || sp.toAct === s.hero || sp.street !== spot.street) break;
      const act = sp.street === 'preflop' ? 'fold' : sp.options.canCheck ? 'check' : null;
      if (!act) break;
      next = { ...next, actions: [...next.actions, { pos: sp.toAct, act }] };
    }
    return next;
  });

  // ── Cards ──
  const used = [...setup.heroCards, ...setup.board, ...Object.values(setup.oppCards || {}).flat()].filter(Boolean);
  const cardAt = (sl) => !sl ? null : sl.kind === 'hero' ? setup.heroCards[sl.i] : sl.kind === 'board' ? setup.board[sl.i] : (setup.oppCards?.[sl.pos] || [])[sl.i];
  const openSlot = (sl) => {
    // Tapping a filled slot takes its card off so a new one can go in.
    if (cardAt(sl)) putCard(sl, null);
    setSlot(sl);
  };
  const putCard = (sl, card) => change(s => {
    if (sl.kind === 'hero') return { ...s, heroCards: s.heroCards.map((c, i) => (i === sl.i ? card : c)) };
    if (sl.kind === 'board') return { ...s, board: s.board.map((c, i) => (i === sl.i ? card : c)) };
    const cur = [...(s.oppCards?.[sl.pos] || [null, null])];
    cur[sl.i] = card;
    return { ...s, oppCards: { ...(s.oppCards || {}), [sl.pos]: cur } };
  });
  const nextEmpty = (after, heroCards, board) => {
    if (after.kind === 'hero' && after.i === 0 && !heroCards[1]) return { kind: 'hero', i: 1 };
    if (after.kind === 'opp') return after.i === 0 ? { ...after, i: 1 } : null;
    const need = Math.max(3, BOARD_COUNT[spot.street]);
    if (after.kind === 'hero' && !heroCards.every(Boolean)) return { kind: 'hero', i: heroCards.findIndex(c => !c) };
    for (let i = 0; i < need; i++) if (!board[i]) return { kind: 'board', i };
    return null;
  };
  const pickCard = (card) => {
    if (!slot || used.some(c => sameCard(c, card))) return;
    const heroCards = slot.kind === 'hero' ? setup.heroCards.map((c, i) => (i === slot.i ? card : c)) : setup.heroCards;
    const board = slot.kind === 'board' ? setup.board.map((c, i) => (i === slot.i ? card : c)) : setup.board;
    putCard(slot, card);
    // The board only fills on to the current street when picking the hand; the
    // flop, turn and river fill in order as you go. Once the hand is over, the
    // rest of the board can be added (for the run-out).
    const upTo = spot.done ? 5 : BOARD_COUNT[spot.street];
    const nxt = slot.kind === 'board'
      ? (() => { for (let i = slot.i + 1; i < upTo; i++) if (!board[i]) return { kind: 'board', i }; return null; })()
      : nextEmpty(slot, heroCards, board);
    setSlot(nxt && (nxt.kind !== 'board' || upTo > 0) ? nxt : null);
  };
  const slotWord = !slot ? '' : slot.kind === 'hero' ? `your ${slot.i === 0 ? 'first' : 'second'} card`
    : slot.kind === 'board' ? SLOT_WORD[slot.i] : `${slot.pos}'s ${slot.i === 0 ? 'first' : 'second'} card`;

  // When a new street starts, open the picker on its first missing board card.
  useEffect(() => {
    const need = BOARD_COUNT[spot.street];
    const missing = setup.board.slice(0, need).findIndex(c => !c);
    if (!spot.done && missing >= 0 && !slot) setSlot({ kind: 'board', i: missing });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [spot.street]);

  const grade = revealed && advice && advice !== 'working' && guess.move ? gradeMove(advice, guess.move) : null;
  const heroActedThisStreet = spot.log.some(m => m.pos === setup.hero && m.street === spot.street);
  const canPass = !spot.done && !heroTurn && !heroActedThisStreet
    && (spot.street === 'preflop' || spot.options?.canCheck);
  const boardMissing = !spot.done && setup.board.slice(0, BOARD_COUNT[spot.street]).some(c => !c);
  const lastHero = reviews[reviews.length - 1];

  return (
    // On a computer: the table set-up on the left, the action, the advice and the review beside it.
    <div className={`space-y-3 desk-cols${slot ? ' spot-builder-picking' : ''}`} data-testid="spot-builder">
      <div className="space-y-3">
      <p className="text-xs text-gray-400 leading-snug px-1">
        Type in a hand you played, here or in any other game: the table, your cards and what everyone did.
        At each of your decisions you'll see the odds and whether your move was right.
      </p>

      <TableSetup setup={setup} onChange={change} money={money} />
      {note && <p data-testid="spot-note" className="text-[11px] text-amber-300 px-1">{note}</p>}

      <SpotTable setup={setup} spot={spot} slot={slot} onSlot={openSlot} money={money} />
      </div>

      <div className="space-y-3">

      {/* The action so far */}
      <section data-testid="spot-log" className="rounded-xl border border-white/10 bg-white/5 p-3 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <p className="text-[10px] uppercase tracking-widest text-gray-400 font-semibold">The action</p>
          <div className="flex gap-3 text-[11px] font-semibold">
            <button type="button" data-testid="spot-undo" onClick={undo} disabled={!setup.actions.length}
              className="text-sky-300 disabled:text-gray-600">Undo</button>
            <button type="button" data-testid="spot-clear" onClick={clearAction} disabled={!setup.actions.length}
              className="text-gray-400 hover:text-white disabled:text-gray-600">Clear action</button>
            <button type="button" data-testid="spot-new" onClick={newHand} className="text-gray-400 hover:text-red-300">New hand</button>
          </div>
        </div>
        {spot.streets.map(st => (
          <div key={st.street} className="text-xs leading-snug">
            <span className="font-bold text-amber-300/90">{STREET_WORD[st.street]}</span>
            <span className="text-gray-500"> · pot {money.text(st.potStart)}</span>
            {st.moves.length === 0
              ? <span className="text-gray-500"> · no moves yet</span>
              : <span className="text-gray-300"> · {st.moves.map(m => describeMove(m, money)).join(', ')}</span>}
          </div>
        ))}
        {spot.ante > 0 && <p className="text-[10px] text-gray-500">Everyone posted a {money.text(spot.ante)} ante.</p>}
      </section>

      {/* Whose turn, or how the hand ended */}
      {spot.done && (
        <section data-testid="spot-done" className="rounded-xl border border-white/10 bg-white/5 p-3 text-sm text-gray-200">
          {spot.done === 'folded' && `Everyone else folded: ${spot.winner === setup.hero ? 'you win' : `${spot.winner} wins`} the ${money.text(spot.wonPot ?? spot.pot)} pot${spot.uncalled > 0 ? ` and ${spot.winner === setup.hero ? 'your' : 'their'} uncalled ${money.text(spot.uncalled)} comes back` : ''}.`}
          {spot.done === 'allin' && `All in: no more decisions, the rest of the board runs out for a ${money.text(spot.pot)} pot.`}
          {spot.done === 'showdown' && `Showdown for a ${money.text(spot.pot)} pot.`}
          <span className="block text-xs text-gray-400 mt-1">
            {reviews.length ? 'Your decisions are graded below. ' : ''}Undo a move to look at a decision again, or start a new hand.
          </span>
        </section>
      )}

      {!spot.done && !heroTurn && (
        <section data-testid="spot-turn" className="rounded-xl border border-yellow-500/30 bg-yellow-500/5 p-3 space-y-2">
          {boardMissing && <p className="text-[11px] text-yellow-300">Pick the {spot.street === 'flop' ? 'flop' : spot.street} card{spot.street === 'flop' ? 's' : ''} on the table.</p>}
          {lastHero && lastHero.street === spot.street && lastHero.grade && (
            <p data-testid="spot-last-grade" className="text-[11px] text-gray-400">
              You {didText(lastHero.move, lastHero.spot, money)}: <span className={lastHero.grade.tier === 'best' ? 'text-emerald-300' : lastHero.grade.tier === 'close' ? 'text-yellow-300' : 'text-red-300'}>{lastHero.grade.title.toLowerCase()}</span>. Now enter what the others did.
            </p>
          )}
          <div className="flex items-center justify-between gap-2">
            <p className="text-sm text-white">
              <span data-testid="spot-to-act" className="font-extrabold">{spot.toAct}</span>
              <span className="text-gray-400"> to act · {money.text(spot.players.find(p => p.pos === spot.toAct).stack)} behind</span>
            </p>
            {canPass && (
              <button type="button" data-testid={spot.street === 'preflop' ? 'spot-fold-to-me' : 'spot-check-to-me'} onClick={passToHero}
                className="shrink-0 rounded-lg border border-white/15 px-2.5 py-1.5 text-[11px] font-semibold text-gray-200 hover:text-white">
                {spot.street === 'preflop' ? 'Fold round to me' : 'Check round to me'}
              </button>
            )}
          </div>
          <MoveControls spot={spot} pos={spot.toAct} onMove={addMove} testId="spot-move" compact money={money} />
        </section>
      )}

      {heroTurn && (
        <section data-testid="spot-hero-turn" className="rounded-xl border border-amber-500/40 bg-amber-500/5 p-3 space-y-2">
          <p className="text-sm text-white font-bold">
            Your decision{spot.options.toCall > 0 ? `: ${money.text(spot.options.toCall)} to call` : ''}
            <span className="font-normal text-gray-400"> · pot {money.text(spot.pot)}</span>
          </p>
          {blocker && <p data-testid="spot-blocker" className="text-xs text-yellow-300">{blocker}</p>}
          {!blocker && !revealed && (
            <>
              <p className="text-xs text-gray-400">What did you do here? Pick your move to see the odds and whether it was right.</p>
              <MoveControls spot={spot} pos={setup.hero} onMove={(m) => setGuess({ at: spot.valid, move: m })} testId="spot-guess" compact money={money} />
              <button type="button" data-testid="spot-show" onClick={() => setGuess({ at: spot.valid, reveal: true })}
                className="w-full rounded-lg bg-white/10 py-2.5 text-sm font-bold text-white hover:bg-white/15">
                Just show me the right move
              </button>
            </>
          )}
          {revealed && (
            <div className="flex flex-wrap gap-2">
              {guess.move && (
                <button type="button" data-testid="spot-play-mine" onClick={() => addMove(guess.move)}
                  className="flex-1 rounded-lg bg-emerald-600/85 py-2 text-xs font-bold text-white">
                  Carry on: {lowerFirst(moveText(guess.move, spot, money))}
                </button>
              )}
              {advice && advice !== 'working' && (
                <button type="button" data-testid="spot-play-best" onClick={() => addMove({ pos: setup.hero, ...pick(advice.best) })}
                  className={`flex-1 rounded-lg py-2 text-xs font-bold text-white ${guess.move ? 'bg-white/10' : 'bg-emerald-600/85'}`}>
                  {guess.move ? 'Carry on with the right move' : 'Play the right move and go on'}
                </button>
              )}
              <button type="button" data-testid="spot-retry" onClick={() => setGuess(null)}
                className="rounded-lg border border-white/15 px-3 py-2 text-xs font-semibold text-gray-300">
                {guess.move ? 'Change my move' : 'Back'}
              </button>
            </div>
          )}
        </section>
      )}

      {revealed && advice === 'working' && (
        <p data-testid="spot-working" className="text-center text-xs text-gray-400 py-3">Working out the right move…</p>
      )}
      {revealed && advice && advice !== 'working' && (
        <SpotAdvice advice={advice} grade={grade} move={guess.move} setup={setup} spot={spot} slot={slot} onSlot={openSlot}
          money={money} onOpenOdds={openOdds} />
      )}

      <HandReviewPanel reviews={reviews} setup={setup} spot={spot} money={money} slot={slot} onSlot={openSlot} onOpenOdds={openOdds} />

      <SavedHands hands={saved} onOpen={openSaved} onDelete={deleteSaved} />

      {slot && (
        <div className="spot-picker z-30">
          <div className="flex justify-end -mb-1 pr-1">
            <button type="button" data-testid="spot-picker-close" onClick={() => setSlot(null)}
              className="rounded-t-lg bg-[#121216] border border-b-0 border-white/10 px-3 py-1 text-[11px] font-semibold text-gray-300">
              Close
            </button>
          </div>
          <CardPicker usedCards={used} onCardSelect={pickCard} activeSlot={slot} prompt={`Pick ${slotWord}`} />
        </div>
      )}
      </div>
    </div>
  );
}

const lowerFirst = t => t.charAt(0).toLowerCase() + t.slice(1);
const pick = (b) => (b.act === 'raise' ? { act: 'raise', to: b.to } : { act: b.act });
