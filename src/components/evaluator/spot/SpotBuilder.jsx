// "Set up a hand" in the Evaluator: build any spot and see the right move.
//
// You set the table (players, your seat, stacks, ante), your cards and the
// board, and enter everyone's moves in turn: the builder knows whose turn it
// is and only offers legal moves (engine/spotBuilder.js). When your turn comes
// you can say what you'd do first, or just ask; the answer comes from
// engine/spotAdvisor.js with every option scored and the reasons. Play a move
// to carry on to a later street, or undo to try another line. The setup is
// saved, so it is still there after a reload.
import { useEffect, useMemo, useState } from 'react';
import {
  buildSpot, defaultSetup, validMoves, positionsFor, describeMove, fmtBB, BOARD_COUNT,
} from '../../../engine/spotBuilder.js';
import { adviseSpot, adviceBlocker, gradeMove } from '../../../engine/spotAdvisor.js';
import { loadPref, savePref } from '../../../platform/storage';
import CardPicker from '../CardPicker';
import TableSetup from './TableSetup';
import SpotTable from './SpotTable';
import MoveControls from './MoveControls';
import SpotAdvice from './SpotAdvice';

const PREF = 'poker-trainer-evaluator-spot';
const STREET_WORD = { preflop: 'Preflop', flop: 'Flop', turn: 'Turn', river: 'River' };
const SLOT_WORD = ['the first flop card', 'the second flop card', 'the third flop card', 'the turn card', 'the river card'];

function loadSetup() {
  try {
    const s = JSON.parse(loadPref(PREF, ''));
    if (s && s.players && Array.isArray(s.actions) && Array.isArray(s.board) && Array.isArray(s.heroCards)) return { ...defaultSetup(s.players), ...s };
  } catch { /* nothing saved, or something unreadable: start fresh */ }
  return null;
}

const sameCard = (a, b) => a && b && a.rank === b.rank && a.suit === b.suit;

export default function SpotBuilder() {
  const [setup, setSetup] = useState(() => loadSetup() || defaultSetup(6));
  const [slot, setSlot] = useState(() => (setup.heroCards[0] ? null : { kind: 'hero', i: 0 }));
  const [guess, setGuess] = useState(null);     // { at, move } or { at, reveal: true } for your current decision
  const [note, setNote] = useState(null);
  const [advice, setAdvice] = useState(null);

  useEffect(() => { savePref(PREF, JSON.stringify(setup)); }, [setup]);

  const spot = useMemo(() => buildSpot(setup), [setup]);
  const heroTurn = spot.toAct === setup.hero && !spot.done;
  const blocker = heroTurn ? adviceBlocker(setup, spot) : null;
  const revealed = heroTurn && !blocker && guess && guess.at === spot.valid;

  // Work the answer out after the screen updates (it runs a few thousand run-outs).
  const adviceKey = revealed ? JSON.stringify([setup.players, setup.hero, setup.stackBB, setup.stacks, setup.ante, setup.heroCards, setup.board, setup.actions]) : null;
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

  const addMove = (mv) => { setNote(null); change(s => ({ ...s, actions: [...s.actions, mv] })); setGuess(null); };
  const undo = () => { setNote(null); change(s => ({ ...s, actions: s.actions.slice(0, -1) })); setGuess(null); };
  const clearAction = () => { setNote(null); change(s => ({ ...s, actions: [] })); setGuess(null); };
  const newHand = () => {
    change(s => ({ ...s, actions: [], heroCards: [null, null], board: [null, null, null, null, null], oppCards: {} }));
    setGuess(null); setSlot({ kind: 'hero', i: 0 });
  };
  // Everyone before you folds (the usual way to start a spot).
  const foldToHero = () => change(s => {
    let next = s;
    for (let k = 0; k < 12; k++) {
      const sp = buildSpot(next);
      if (!sp.toAct || sp.toAct === s.hero || sp.street !== 'preflop') break;
      next = { ...next, actions: [...next.actions, { pos: sp.toAct, act: 'fold' }] };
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
    // flop, turn and river fill in order as you go.
    const nxt = slot.kind === 'board'
      ? (() => { const need = BOARD_COUNT[spot.street]; for (let i = slot.i + 1; i < need; i++) if (!board[i]) return { kind: 'board', i }; return null; })()
      : nextEmpty(slot, heroCards, board);
    setSlot(nxt && (nxt.kind !== 'board' || BOARD_COUNT[spot.street] > 0) ? nxt : null);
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
  const preflopNotActed = spot.street === 'preflop' && !spot.log.some(m => m.pos === setup.hero);
  const boardMissing = !spot.done && setup.board.slice(0, BOARD_COUNT[spot.street]).some(c => !c);

  return (
    // On a computer: the table set-up on the left, the action and the advice beside it.
    <div className="space-y-3 desk-cols" data-testid="spot-builder">
      <div className="space-y-3">
      <p className="text-xs text-gray-400 leading-snug px-1">
        Set the table, your cards and what everyone did, then see the right move for your decision.
      </p>

      <TableSetup setup={setup} onChange={change} />
      {note && <p data-testid="spot-note" className="text-[11px] text-amber-300 px-1">{note}</p>}

      <SpotTable setup={setup} spot={spot} slot={slot} onSlot={openSlot} />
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
            <span className="text-gray-500"> · pot {fmtBB(st.potStart)} BB</span>
            {st.moves.length === 0
              ? <span className="text-gray-500"> · no moves yet</span>
              : <span className="text-gray-300"> · {st.moves.map(describeMove).join(', ')}</span>}
          </div>
        ))}
        {spot.ante > 0 && <p className="text-[10px] text-gray-500">Everyone posted a {fmtBB(spot.ante)} BB ante.</p>}
      </section>

      {/* Whose turn, or how the hand ended */}
      {spot.done && (
        <section data-testid="spot-done" className="rounded-xl border border-white/10 bg-white/5 p-3 text-sm text-gray-200">
          {spot.done === 'folded' && `Everyone else folded: ${spot.winner === setup.hero ? 'you win' : `${spot.winner} wins`} the ${fmtBB(spot.pot)} BB pot.`}
          {spot.done === 'allin' && `All in: no more decisions, the rest of the board runs out for a ${fmtBB(spot.pot)} BB pot.`}
          {spot.done === 'showdown' && `Showdown for a ${fmtBB(spot.pot)} BB pot.`}
          <span className="block text-xs text-gray-400 mt-1">Undo a move to look at a decision again.</span>
        </section>
      )}

      {!spot.done && !heroTurn && (
        <section data-testid="spot-turn" className="rounded-xl border border-yellow-500/30 bg-yellow-500/5 p-3 space-y-2">
          {boardMissing && <p className="text-[11px] text-yellow-300">Pick the {spot.street === 'flop' ? 'flop' : spot.street} card{spot.street === 'flop' ? 's' : ''} on the table.</p>}
          <div className="flex items-center justify-between gap-2">
            <p className="text-sm text-white">
              <span data-testid="spot-to-act" className="font-extrabold">{spot.toAct}</span>
              <span className="text-gray-400"> to act · {fmtBB(spot.players.find(p => p.pos === spot.toAct).stack)} BB behind</span>
            </p>
            {preflopNotActed && (
              <button type="button" data-testid="spot-fold-to-me" onClick={foldToHero}
                className="shrink-0 rounded-lg border border-white/15 px-2.5 py-1.5 text-[11px] font-semibold text-gray-200 hover:text-white">
                Fold round to me
              </button>
            )}
          </div>
          <MoveControls spot={spot} pos={spot.toAct} onMove={addMove} testId="spot-move" compact />
        </section>
      )}

      {heroTurn && (
        <section data-testid="spot-hero-turn" className="rounded-xl border border-amber-500/40 bg-amber-500/5 p-3 space-y-2">
          <p className="text-sm text-white font-bold">
            Your decision{spot.options.toCall > 0 ? `: ${fmtBB(spot.options.toCall)} BB to call` : ''}
            <span className="font-normal text-gray-400"> · pot {fmtBB(spot.pot)} BB</span>
          </p>
          {blocker && <p data-testid="spot-blocker" className="text-xs text-yellow-300">{blocker}</p>}
          {!blocker && !revealed && (
            <>
              <p className="text-xs text-gray-400">What would you do? Pick a move to check it, or just see the answer.</p>
              <MoveControls spot={spot} pos={setup.hero} onMove={(m) => setGuess({ at: spot.valid, move: m })} testId="spot-guess" compact />
              <button type="button" data-testid="spot-show" onClick={() => setGuess({ at: spot.valid, reveal: true })}
                className="w-full rounded-lg bg-white/10 py-2.5 text-sm font-bold text-white hover:bg-white/15">
                Just show me the right move
              </button>
            </>
          )}
          {revealed && (
            <div className="flex flex-wrap gap-2">
              {advice && advice !== 'working' && (
                <button type="button" data-testid="spot-play-best" onClick={() => addMove({ pos: setup.hero, ...pick(advice.best) })}
                  className="flex-1 rounded-lg bg-emerald-600/85 py-2 text-xs font-bold text-white">Play the right move and go on</button>
              )}
              {guess.move && (
                <button type="button" data-testid="spot-play-mine" onClick={() => addMove(guess.move)}
                  className="flex-1 rounded-lg bg-white/10 py-2 text-xs font-bold text-white">Play my move and go on</button>
              )}
              <button type="button" data-testid="spot-retry" onClick={() => setGuess(null)}
                className="rounded-lg border border-white/15 px-3 py-2 text-xs font-semibold text-gray-300">Try again</button>
            </div>
          )}
        </section>
      )}

      {revealed && advice === 'working' && (
        <p data-testid="spot-working" className="text-center text-xs text-gray-400 py-3">Working out the right move…</p>
      )}
      {revealed && advice && advice !== 'working' && (
        <SpotAdvice advice={advice} grade={grade} setup={setup} slot={slot} onSlot={openSlot} />
      )}

      {slot && (
        <div className="spot-picker sticky z-30">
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

const pick = (b) => (b.act === 'raise' ? { act: 'raise', to: b.to } : { act: b.act });
