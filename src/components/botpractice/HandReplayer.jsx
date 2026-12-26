// Hand replayer: steps through a saved hand one move at a time, street by
// street, with the board, pot and every seat's stack as they were at that
// moment. At each of your decisions it shows what you faced and the advice
// saved with the hand (the same rows as the hand review).
//
// Frames come from engine/handReplay.js. Play steps forward on its own and
// stops at each of your decisions so the advice can be read.
import { useState, useEffect, useMemo } from 'react';
import Card from '../shared/Card';
import { fmt } from '../../engine/constants';
import { buildReplay, decisionIndexes, streetStarts, REPLAY_STREETS } from '../../engine/handReplay';
import { getRating } from '../../engine/decisionAnalyzer';
import { GradeBadge, GradeAdvice } from './gradeView';

const PLAY_STEP_MS = 1300;
const STREET_LABEL = { preflop: 'Preflop', flop: 'Flop', turn: 'Turn', river: 'River' };

// "+$4,000" / "−$3,000" / "$0" (a minus sign, as everywhere else on the site)
function signed(n) {
  if (!n) return fmt(0);
  return n > 0 ? `+${fmt(n)}` : `−${fmt(-n)}`;
}

function netColor(n) {
  return n > 0 ? '#10b981' : n < 0 ? '#ef4444' : '#9ca3af';
}

// ─── The table at this moment ────────────────────────────────────────────────

function Felt({ frame, heroCards }) {
  const slots = [0, 1, 2, 3, 4];
  return (
    <div
      data-testid="replay-felt"
      className="rounded-2xl px-3 py-3 flex flex-col items-center gap-2"
      style={{ background: 'radial-gradient(ellipse at center, #1f6b45 0%, #134a30 70%, #0d3622 100%)', boxShadow: 'inset 0 0 0 2px rgba(198,161,40,0.25)' }}
    >
      <div className="flex items-center gap-2 text-[10px] uppercase tracking-widest text-emerald-100/70">
        <span data-testid="replay-street">{STREET_LABEL[frame.street]}</span>
        <span>·</span>
        <span>Pot <span data-testid="replay-pot" className="text-white font-bold tabular-nums">{fmt(frame.pot)}</span></span>
      </div>
      <div data-testid="replay-board" className="flex gap-1.5" data-cards={frame.board.length}>
        {slots.map(i => frame.board[i]
          ? <Card key={`${i}-${frame.board[i].rank}${frame.board[i].suit}`} card={frame.board[i]} size="md" flipIn={frame.kind === 'street' && i >= frame.board.length - (frame.street === 'flop' ? 3 : 1)} />
          : <div key={i} className="rounded-[7px] border border-dashed border-white/15" style={{ width: 48, height: 70 }} />)}
      </div>
      {heroCards?.length > 0 && (
        <div className="flex items-center gap-2">
          <span className="text-[10px] uppercase tracking-widest text-emerald-100/70">You</span>
          <div className="flex gap-1">{heroCards.map((c, i) => <Card key={i} card={c} size="sm" />)}</div>
        </div>
      )}
    </div>
  );
}

function SeatRow({ seat, acting, shownCards, result }) {
  const dim = seat.folded && !result;
  return (
    <div
      data-testid="replay-seat"
      data-seat={seat.id}
      data-acting={acting ? 'true' : undefined}
      className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg border transition-colors"
      style={{
        borderColor: acting ? 'rgba(245,158,11,0.6)' : 'rgba(255,255,255,0.06)',
        background: acting ? 'rgba(245,158,11,0.10)' : 'rgba(255,255,255,0.02)',
        opacity: dim ? 0.45 : 1,
      }}
    >
      <div className="min-w-0 flex-1">
        <div className={`text-sm truncate ${seat.isHero ? 'text-white font-semibold' : 'text-gray-300'}`}>
          {seat.name}
          {seat.position && <span className="text-[10px] text-gray-500"> · {seat.position}</span>}
        </div>
        <div className="text-[10px] text-gray-500 tabular-nums">
          {seat.folded ? 'Folded' : seat.allIn && seat.stack <= 0 && !result ? 'All in' : `Stack ${fmt(seat.stack)}`}
        </div>
      </div>
      {shownCards?.length > 0 && (
        <div className="flex gap-0.5 shrink-0">{shownCards.map((c, i) => <Card key={i} card={c} size="sm" />)}</div>
      )}
      {!result && seat.last && (
        <span className="text-[10px] font-bold uppercase tracking-wide text-amber-300/90 shrink-0">{seat.last}</span>
      )}
      {!result && seat.streetBet > 0 && (
        <span
          data-testid="replay-seat-bet"
          className="text-[11px] font-bold tabular-nums px-1.5 py-0.5 rounded-full shrink-0"
          style={{ color: '#fde68a', background: 'rgba(245,158,11,0.16)' }}
        >
          {fmt(seat.streetBet)}
        </span>
      )}
      {result && seat.net != null && (
        <span className="text-sm font-bold tabular-nums shrink-0" style={{ color: netColor(seat.net) }}>
          {signed(seat.net)}
        </span>
      )}
    </div>
  );
}

// ─── What you faced and the advice ───────────────────────────────────────────

function DecisionCard({ frame }) {
  const d = frame.decision;
  const faced = d.toCall > 0
    ? `You faced ${fmt(d.toCall)} to call into a ${fmt(d.potBefore)} pot.`
    : `Nobody had bet. The pot was ${fmt(d.potBefore)}.`;
  const r = d.grade ? getRating(d.grade.evDelta ?? (d.grade.isCorrect ? 0 : -0.6)) : null;
  return (
    <div data-testid="replay-decision" className="rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2.5 space-y-2">
      <div className="flex items-center gap-2 flex-wrap">
        <span className="text-[10px] uppercase tracking-widest text-gray-500">Your decision</span>
        {d.grade && <GradeBadge grade={d.grade} />}
      </div>
      <p data-testid="replay-faced" className="text-xs text-gray-300">{faced}</p>
      {d.grade
        ? <div data-testid="replay-advice" data-verdict={r?.tier ?? d.grade.verdict}><GradeAdvice entry={d.entry} /></div>
        : <p data-testid="replay-no-advice" className="text-xs text-gray-500 italic">No advice was saved for this decision.</p>}
    </div>
  );
}

function ResultCard({ frame }) {
  return (
    <div data-testid="replay-result" className="rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2.5 flex items-center justify-between gap-2">
      <div className="min-w-0">
        {/* A hand you left mid-hand never reached a showdown for you. */}
        <p className="text-sm text-white font-medium">{frame.left ? 'You left' : frame.showdown ? 'Showdown' : 'Hand over'}</p>
        <p className="text-xs text-gray-400">{frame.text}{frame.handName ? ` · ${frame.handName}` : ''}</p>
      </div>
      <span className="text-base font-bold tabular-nums shrink-0" style={{ color: netColor(frame.playerNet) }}>
        {signed(frame.playerNet)}
      </span>
    </div>
  );
}

// ─── Progress strip: one tick per step, gold ticks are your decisions ────────

function Progress({ frames, at, onPick }) {
  return (
    <div data-testid="replay-progress" className="flex items-end gap-[2px] h-4" role="group" aria-label="Steps">
      {frames.map((f, i) => {
        const newStreet = i > 0 && f.street !== frames[i - 1].street;
        const graded = f.decision?.grade;
        const tone = f.decision
          ? (graded ? (graded.verdict === 'mistake' ? '#ef4444' : graded.verdict === 'slightly-off' ? '#f0a500' : '#10b981') : '#d4a52a')
          : 'rgba(255,255,255,0.22)';
        return (
          <button
            key={i}
            type="button"
            aria-label={`Step ${i + 1}`}
            onClick={() => onPick(i)}
            className="flex-1 rounded-sm"
            style={{
              height: f.decision ? 14 : 8,
              marginLeft: newStreet ? 4 : 0,
              background: tone,
              opacity: i <= at ? 1 : 0.35,
              outline: i === at ? '2px solid #fff' : 'none',
              outlineOffset: 1,
              minWidth: 3,
            }}
          />
        );
      })}
    </div>
  );
}

function CtrlButton({ children, onClick, disabled, primary, testId, label }) {
  return (
    <button
      type="button"
      data-testid={testId}
      aria-label={label}
      onClick={onClick}
      disabled={disabled}
      className={`h-11 rounded-xl text-sm font-semibold transition-colors disabled:opacity-30 ${primary
        ? 'flex-[1.4] bg-amber-500 text-gray-950 hover:bg-amber-400'
        : 'flex-1 bg-white/[0.06] text-gray-200 hover:bg-white/10 border border-white/10'}`}
    >
      {children}
    </button>
  );
}

// ─── Replayer ─────────────────────────────────────────────────────────────────

export default function HandReplayer({ record, onExit }) {
  const frames    = useMemo(() => buildReplay(record), [record]);
  const decisions = useMemo(() => decisionIndexes(frames), [frames]);
  const starts    = useMemo(() => streetStarts(frames), [frames]);
  const [at, setAt]           = useState(0);
  const [playing, setPlaying] = useState(false);
  const last  = frames.length - 1;
  const frame = frames[Math.min(at, last)];
  const nextDecision = decisions.find(i => i > at);

  const go = (i) => { setPlaying(false); setAt(Math.max(0, Math.min(last, i))); };

  // Play: one step at a time, stopping on each of your decisions and at the end.
  useEffect(() => {
    if (!playing) return;
    if (at >= last) { setPlaying(false); return; }
    const t = setTimeout(() => {
      const n = at + 1;
      setAt(n);
      if (frames[n]?.decision || n >= last) setPlaying(false);
    }, PLAY_STEP_MS);
    return () => clearTimeout(t);
  }, [playing, at, last, frames]);

  // Arrow keys step; space plays or pauses.
  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'ArrowRight') { e.preventDefault(); go(at + 1); }
      else if (e.key === 'ArrowLeft') { e.preventDefault(); go(at - 1); }
      else if (e.key === ' ' && e.target === document.body) { e.preventDefault(); setPlaying(p => !p); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }); // re-bind each render so `at` is current

  const result = frame.kind === 'result';
  const heroCards = record.playerHoleCards || [];
  const decisionNo = frame.decision ? decisions.indexOf(frame.index) + 1 : null;

  return (
    <div className="flex flex-col min-h-0" style={{ maxHeight: '85vh' }} data-testid="hand-replayer">
      {/* Header */}
      <div className="flex items-center gap-3 px-4 py-3 border-b border-white/10 shrink-0">
        <button onClick={onExit} data-testid="replay-exit" className="text-gray-400 hover:text-white transition-colors text-sm">
          ← Hand
        </button>
        <span className="text-white font-bold">Replay · Hand #{record.handNum}</span>
        <span data-testid="replay-step" className="text-[10px] text-gray-500 ml-auto tabular-nums">
          Step {frame.index + 1} of {frames.length}
        </span>
      </div>

      {/* Street jumps */}
      <div className="flex items-center gap-1.5 px-4 pt-3 shrink-0">
        {REPLAY_STREETS.filter(s => starts[s] != null).map(s => (
          <button
            key={s}
            type="button"
            data-testid={`replay-jump-${s}`}
            onClick={() => go(starts[s])}
            className="text-[11px] font-semibold px-2.5 rounded-full border transition-colors"
            style={{
              minHeight: 28,
              color: frame.street === s && !result ? '#fde68a' : '#9ca3af',
              borderColor: frame.street === s && !result ? 'rgba(245,158,11,0.55)' : 'rgba(255,255,255,0.12)',
              background: frame.street === s && !result ? 'rgba(245,158,11,0.14)' : 'transparent',
            }}
          >
            {STREET_LABEL[s]}
          </button>
        ))}
        <button
          type="button"
          data-testid="replay-jump-result"
          onClick={() => go(last)}
          className="text-[11px] font-semibold px-2.5 rounded-full border transition-colors"
          style={{
            minHeight: 28,
            color: result ? '#fde68a' : '#9ca3af',
            borderColor: result ? 'rgba(245,158,11,0.55)' : 'rgba(255,255,255,0.12)',
            background: result ? 'rgba(245,158,11,0.14)' : 'transparent',
          }}
        >
          Result
        </button>
      </div>

      {/* Body */}
      <div className="flex-1 overflow-y-auto px-4 py-3 space-y-3 min-h-0">
        <Felt frame={frame} heroCards={heroCards} />

        <div className="flex items-baseline gap-2">
          <p data-testid="replay-text" className={`text-sm ${frame.actor === 'player' ? 'text-white font-semibold' : 'text-gray-200'}`}>
            {frame.text}
          </p>
          {decisionNo && (
            <span className="text-[10px] text-gray-500 ml-auto shrink-0 tabular-nums">Decision {decisionNo} of {decisions.length}</span>
          )}
        </div>

        {frame.decision && <DecisionCard frame={frame} />}
        {result && <ResultCard frame={frame} />}

        <div className="space-y-1">
          {frame.seats.map(s => (
            <SeatRow
              key={s.id}
              seat={s}
              acting={frame.actor === s.id}
              result={result}
              shownCards={result && !s.isHero ? frame.shown?.[s.id] : null}
            />
          ))}
        </div>
      </div>

      {/* Controls */}
      <div className="shrink-0 border-t border-white/10 px-4 pt-2.5 space-y-2.5" style={{ paddingBottom: 'max(12px, env(safe-area-inset-bottom))' }}>
        <Progress frames={frames} at={frame.index} onPick={go} />
        <div className="flex items-center gap-2">
          <CtrlButton testId="replay-prev" label="Previous step" onClick={() => go(at - 1)} disabled={at <= 0}>‹ Back</CtrlButton>
          <CtrlButton
            testId="replay-play"
            label={playing ? 'Pause' : 'Play'}
            onClick={() => { if (at >= last) setAt(0); setPlaying(p => !p); }}
          >
            {playing ? '❚❚' : '▶'}
          </CtrlButton>
          <CtrlButton testId="replay-next" label="Next step" primary onClick={() => go(at + 1)} disabled={at >= last}>Next ›</CtrlButton>
        </div>
        {decisions.length > 0 && (
          <button
            type="button"
            data-testid="replay-next-decision"
            onClick={() => go(nextDecision ?? decisions[0])}
            className="w-full text-[12px] font-semibold text-amber-300 hover:text-amber-200 py-1"
          >
            {nextDecision != null ? 'Skip to your next decision ⇥' : 'Back to your first decision ⇤'}
          </button>
        )}
      </div>
    </div>
  );
}
