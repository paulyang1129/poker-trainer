import { useState, useEffect } from 'react';
import StackBadge from './StackBadge';
import SpotHistory from './SpotHistory';
import SpotStacks from './SpotStacks';
import DecisionAdvice from '../shared/DecisionAdvice';
import Card from '../shared/Card';
import { evaluateBestHand } from '../../engine/handEvaluator';
import { fmt } from '../../engine/constants';
import { getRating } from '../../engine/decisionAnalyzer';
import RangeGrid from './RangeGrid';
import { handLetterGrade, verdictOf, VERDICT_LABEL } from '../../engine/trainerGrade';
import CopyHandButton from '../shared/CopyHandButton';
import { trainerHandText } from '../../engine/handText';

const ACTION_LABEL = { fold: 'Fold', check: 'Check', call: 'Call', raise: 'Raise' };
// Putting chips into an unopened postflop pot is a bet, not a raise.
const actionLabel = (d, a) => (a === 'raise' && !d.facingBet && d.street !== 'preflop') ? 'Bet' : ACTION_LABEL[a];
const STREET_LABEL = { preflop: 'Pre-Flop', flop: 'Flop', turn: 'Turn', river: 'River' };

const OUTCOME = {
  win:           { emoji: '🏆', text: 'You Win!',         bg: 'bg-emerald-950/60', border: 'border-emerald-700/50', color: 'text-emerald-300' },
  lose:          { emoji: '😔', text: 'Opponent Wins',    bg: 'bg-red-950/60',     border: 'border-red-700/50',     color: 'text-red-300' },
  split:         { emoji: '🤝', text: 'Split Pot',        bg: 'bg-yellow-950/60',  border: 'border-yellow-700/50',  color: 'text-yellow-300' },
  'opp-folded':  { emoji: '🃏', text: 'Opponent Folds!', bg: 'bg-emerald-950/60', border: 'border-emerald-700/50', color: 'text-emerald-300' },
  'player-folded':{ emoji: '🃏', text: 'You Folded',      bg: 'bg-gray-900/60',    border: 'border-gray-700/50',    color: 'text-gray-300' },
};

function fmtEV(evDelta) {
  if (evDelta === 0) return '±0.0bb';
  return evDelta > 0 ? `+${evDelta.toFixed(1)}bb` : `${evDelta.toFixed(1)}bb`;
}

// spot: for a practice situation, { title, group, story, history?, stacks? (multiway), result, leak? }; its first decision
// (the key one) shows in "The spot" card at the top. onDone: back to the start screen.
// A multiway spot has no single opponent: others lists everyone else at the table
// ([{ seat, pos, stackBB, cards, folded, won }]) and their cards show in
// "Everyone's hands" instead of "Opponent's hand".
const MULTI_OUTCOME = {
  lose:         { text: 'Pot Goes Elsewhere' },
  'opp-folded': { text: 'Everyone Folds!' },
  split:        { text: 'You Win Part of the Pot' },
};

export default function Scorecard({ decisions, holeCards, fullBoard, oppHoleCards, handOutcome, chipDelta, onDealAgain, spot = null, onDone = null, others = null }) {
  const [oppRevealed, setOppRevealed] = useState(false);

  useEffect(() => {
    const t = setTimeout(() => setOppRevealed(true), 320);
    return () => clearTimeout(t);
  }, []);

  const bestHand    = evaluateBestHand([...holeCards, ...fullBoard]);
  const oppBest     = oppHoleCards ? evaluateBestHand([...oppHoleCards, ...fullBoard]) : null;
  const correct     = decisions.filter(d => d.isCorrect).length;
  const total       = decisions.length;
  const totalEV     = decisions.reduce((s, d) => s + (d.evDelta ?? 0), 0);
  const { letter, color: gradeColor, bg: gradeBg, desc: gradeDesc, capped: gradeCapped } = handLetterGrade(decisions);
  const pct         = total > 0 ? Math.round((correct / total) * 100) : 0;
  const oc          = handOutcome ? { ...OUTCOME[handOutcome], ...(others ? MULTI_OUTCOME[handOutcome] : null) } : null;
  const key         = spot && decisions[0]?.keySpot ? decisions[0] : null;
  const later       = key ? decisions.slice(1) : decisions;
  const keyRating   = key ? (key.rating ?? getRating(key.evDelta ?? 0)) : null;
  // The range chart is the heads-up one (button vs big blind): at a multiway
  // table it would name the wrong seat and the wrong ranges, so it isn't shown.
  const multiway    = !!(others || spot?.stacks);

  return (
    <div className="space-y-5">
      {/* Practice situation: what the spot was and how the key decision went */}
      {spot && (
        <div data-testid="spot-review" className={`rounded-2xl border p-4 space-y-3 ${keyRating ? keyRating.bgClass : 'bg-white/5 border-white/10'}`}>
          <div>
            <p className="text-[10px] uppercase tracking-widest text-amber-400/90 font-semibold">{spot.group} · The spot</p>
            <p className="text-white font-bold text-lg leading-tight mt-0.5">{spot.title}</p>
            {spot.depth && <StackBadge depth={spot.depth} className="mt-1" />}
            {spot.stacks && <SpotStacks seats={spot.stacks} className="mt-1.5" />}
            <p className="text-xs text-gray-400 mt-1 leading-snug">{spot.story}</p>
            {spot.history && <SpotHistory log={spot.history} alwaysOpen className="mt-2" />}
          </div>
          {key && (
            <>
              <div className="flex items-center justify-between gap-2 flex-wrap border-t border-white/10 pt-3">
                <div className="flex items-center gap-2">
                  <span className="text-sm">{keyRating.icon}</span>
                  <span className="text-white font-semibold text-sm">Key decision</span>
                  <span className="text-gray-400 text-xs">You: {actionLabel(key, key.action)}</span>
                </div>
                <span data-testid="spot-verdict" className={`text-[11px] font-bold ${keyRating.colorClass}`}>{keyRating.label}</span>
              </div>
              <DecisionAdvice
                street={key.street}
                isCorrect={key.isCorrect}
                correctActions={key.correctActions}
                facingBet={!!key.facingBet}
                why={key.shortFeedback}
                sizing={key.sizing}
              />
            </>
          )}
          {spot.leak && (
            <p data-testid="spot-leak" className="text-[11px] text-amber-200/90">
              Working on: {spot.leak.title} · {spot.leak.right} of {spot.leak.played} right so far
            </p>
          )}
          {spot.retry && (
            <p data-testid="spot-retry" className="text-[11px] text-gray-400">
              {spot.firstTry
                ? <>This was a Try again hand: practice only. Your first try counted: <span data-testid="spot-first-try" className="text-gray-200 font-semibold">{actionLabel(spot.firstTry, spot.firstTry.action)}, {VERDICT_LABEL[verdictOf(spot.firstTry)]}</span>. The grades here are for the practice moves.</>
                : 'This was a Try again hand: practice only. Your first try is the one that counted.'}
            </p>
          )}
          <p data-testid="spot-result" className="text-[11px] text-gray-500">
            Hand result <span className="text-gray-300 font-semibold">{spot.result}</span>. The grade is about your decisions, not the cards.
          </p>
        </div>
      )}

      {/* Outcome banner */}
      {oc && (
        <div className={`rounded-2xl border p-4 text-center ${oc.bg} ${oc.border}`}>
          <div className="text-4xl mb-1">{oc.emoji}</div>
          <p className={`text-xl font-extrabold ${oc.color}`}>{oc.text}</p>
          {chipDelta !== 0 && (
            <p className={`text-sm font-bold mt-1 ${chipDelta > 0 ? 'text-emerald-400' : 'text-red-400'}`}>
              {/* fmt gives the $ and the minus sign: "+$1,000", "−$1,000". */}
              {chipDelta > 0 ? '+' : ''}{fmt(chipDelta)}
            </p>
          )}
        </div>
      )}

      {/* The opponent's cards once the hand is over: at a showdown, and after a fold too,
          so you see what you were up against. */}
      {oppHoleCards && handOutcome && (
        <div data-testid="opp-hand" className="bg-white/5 rounded-xl p-4">
          <p className="text-xs text-gray-500 uppercase tracking-widest mb-3">
            Opponent's hand{handOutcome === 'player-folded' ? ' · after your fold' : handOutcome === 'opp-folded' ? ' · after their fold' : ''}
          </p>
          <div className="flex items-center justify-between flex-wrap gap-3">
            <div>
              {oppBest && (
                <>
                  <p className="text-white font-bold">{oppBest.name}</p>
                  <p className="text-gray-400 text-sm">{oppBest.desc}</p>
                </>
              )}
            </div>
            <div className="flex gap-1 flex-wrap items-center">
              {oppHoleCards.map((c, i) => (
                <Card
                  key={`o${i}-${oppRevealed}`}
                  card={oppRevealed ? c : null}
                  faceDown={!oppRevealed}
                  size="sm"
                  animDelay={oppRevealed ? i * 150 : undefined}
                />
              ))}
              <span className="text-gray-600 mx-1 text-sm">|</span>
              {fullBoard.map((c, i) => <Card key={`b${i}`} card={c} size="sm" />)}
            </div>
          </div>
        </div>
      )}

      {/* Multiway: every other player's cards once the hand is over, folded hands too. */}
      {others && handOutcome && (
        <div data-testid="others-hands" className="bg-white/5 rounded-xl p-4 space-y-2.5">
          <p className="text-xs text-gray-500 uppercase tracking-widest">Everyone’s hands</p>
          {others.map(o => {
            const best = fullBoard.length >= 3 ? evaluateBestHand([...o.cards, ...fullBoard]) : null;
            return (
              <div key={o.seat} data-testid="others-hand" data-pos={o.pos} data-folded={o.folded ? 'true' : undefined}
                className={`flex items-center gap-3 ${o.folded ? 'opacity-60' : ''}`}>
                <div className="w-14 shrink-0">
                  <p className="text-xs font-bold text-white">{o.pos}</p>
                  <p className="text-[10px] text-gray-500 tabular-nums">{o.stackBB} BB</p>
                </div>
                <div className="flex gap-1 shrink-0">
                  {o.cards.map((c, i) => (
                    <Card key={`m${o.seat}-${i}-${oppRevealed}`} card={oppRevealed ? c : null} faceDown={!oppRevealed} size="sm"
                      animDelay={oppRevealed ? i * 120 : undefined} />
                  ))}
                </div>
                <p className="min-w-0 text-xs leading-snug">
                  {o.won && <span className="text-emerald-300 font-bold">Won · </span>}
                  <span className={o.folded ? 'text-gray-500' : 'text-gray-300'}>
                    {o.folded ? 'Folded' : !o.showdown ? (o.won ? 'Took the pot without a showdown' : 'In to the end') : best ? best.name : 'Showed down'}
                  </span>
                </p>
              </div>
            );
          })}
          {fullBoard.length > 0 && (
            <div className="flex gap-1 items-center pt-1">
              <span className="text-[10px] uppercase tracking-widest text-gray-600 mr-1">Board</span>
              {fullBoard.map((c, i) => <Card key={`mb${i}`} card={c} size="sm" />)}
            </div>
          )}
        </div>
      )}

      {/* Grade + EV summary */}
      {total > 0 && (
        <div className={`rounded-2xl border border-white/10 p-4 ${gradeBg} text-center space-y-2`}>
          <div className="flex items-center justify-center gap-4">
            <div>
              <p className="text-[10px] uppercase tracking-widest text-gray-500 mb-0.5">Overall Grade</p>
              <p data-testid="overall-grade" className={`text-5xl font-black ${gradeColor}`}>{letter}</p>
            </div>
            <div className="border-l border-white/10 pl-4 text-left">
              <p className="text-[10px] uppercase tracking-widest text-gray-500 mb-0.5">EV vs Optimal</p>
              <p className="text-2xl font-extrabold tabular-nums" style={{ color: totalEV < 0 ? '#ef4444' : totalEV > 0 ? '#10b981' : '#9ca3af' }}>
                {fmtEV(totalEV)}
              </p>
              <p className="text-[10px] text-gray-500 mt-0.5">{correct}/{total} correct decisions</p>
            </div>
          </div>
          <p data-testid={gradeCapped ? 'grade-capped' : undefined} className="text-xs text-gray-400">{gradeDesc}</p>
        </div>
      )}

      {/* Accuracy bar */}
      {total > 0 && (
        <div className="space-y-1">
          <div className="flex justify-between text-xs text-gray-500">
            <span>Decision accuracy</span><span>{pct}%</span>
          </div>
          <div className="h-2 bg-gray-800 rounded-full overflow-hidden">
            <div
              className="h-full rounded-full transition-all duration-700"
              style={{ background: pct >= 75 ? '#10b981' : pct >= 50 ? '#f0a500' : '#e03030', width: `${pct}%` }}
            />
          </div>
        </div>
      )}

      {/* Your best hand */}
      {bestHand && (
        <div className="bg-white/5 rounded-xl p-4">
          <p className="text-xs text-gray-500 uppercase tracking-widest mb-3">Your best hand</p>
          <div className="flex items-center justify-between flex-wrap gap-3">
            <div>
              <p className="text-white font-bold text-lg">{bestHand.name}</p>
              <p className="text-emerald-300 text-sm">{bestHand.desc}</p>
            </div>
            <div className="flex gap-1 flex-wrap items-center">
              {holeCards.map((c, i) => <Card key={`h${i}`} card={c} size="sm" />)}
              <span className="text-gray-600 mx-1 text-sm">|</span>
              {fullBoard.map((c, i) => <Card key={`f${i}`} card={c} size="sm" />)}
            </div>
          </div>
        </div>
      )}

      {/* Street-by-street breakdown */}
      {later.length > 0 && (
        <div className="space-y-2">
          <p className="text-xs text-gray-500 uppercase tracking-widest">{key ? 'Rest of the hand' : 'Decision breakdown'}</p>
          {later.map((d, i) => {
            const r = d.rating ?? getRating(d.evDelta ?? (d.isCorrect ? 0 : -0.5));
            const evStr = d.evDelta !== undefined ? fmtEV(d.evDelta) : (d.isCorrect ? '±0.0bb' : '—');
            return (
              <div
                key={i}
                className={`rounded-xl border p-3 space-y-2 ${r.bgClass}`}
              >
                {/* Header row */}
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div className="flex items-center gap-2">
                    <span className="text-sm">{r.icon}</span>
                    <span className="text-white font-semibold text-sm">{STREET_LABEL[d.street]}</span>
                    <span className="text-gray-400 text-xs">You: {actionLabel(d, d.action)}</span>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className={`text-[11px] font-bold ${r.colorClass}`}>{r.label}</span>
                    <span
                      className="text-[11px] font-mono font-bold tabular-nums"
                      style={{ color: (d.evDelta ?? 0) < 0 ? '#ef4444' : '#f0a500' }}
                    >
                      {evStr}
                    </span>
                  </div>
                </div>
                {/* Best play, why, sizing: labelled rows; the long explanation folds away */}
                <DecisionAdvice
                  street={d.street}
                  isCorrect={d.isCorrect}
                  correctActions={d.correctActions}
                  facingBet={!!d.facingBet}
                  why={d.shortFeedback || d.feedback}
                  detail={d.shortFeedback ? d.feedback : null}
                  sizing={d.sizing}
                />
                {/* Range grid — collapsible, same as live view */}
                {d.holeCards && d.position && !multiway && (
                  <RangeGrid
                    street={d.street}
                    position={d.position}
                    facingBet={!!d.facingBet}
                    board={d.board ?? []}
                    holeCards={d.holeCards}
                  />
                )}
              </div>
            );
          })}
        </div>
      )}

      {decisions.length > 0 && (
        <CopyHandButton testId="scorecard-copy"
          getText={() => trainerHandText({
            spot, holeCards, board: fullBoard, decisions,
            result: oc ? `${oc.text}${chipDelta ? ` (${chipDelta > 0 ? '+' : ''}${fmt(chipDelta)})` : ''}` : '',
          })} />
      )}

      {/* Deal again — sticky at the bottom so it's one tap from anywhere in the review */}
      <div className="action-bar sticky bottom-0 z-30 -mx-3 px-3 pt-2 space-y-2">
      <button
        onClick={onDealAgain}
        className="w-full text-white font-bold py-4 text-sm
          transition-all duration-150 active:scale-95"
        style={{
          background: '#e0312b',
          borderRadius: 9999

        }}
      >
        {spot ? 'Next Situation' : 'Deal Again'}
      </button>
      {onDone && (
        <button
          type="button"
          data-testid="situations-done"
          onClick={onDone}
          className="w-full text-xs text-gray-400 hover:text-white py-1 underline underline-offset-2"
        >
          Customize situations
        </button>
      )}
      </div>
    </div>
  );
}
