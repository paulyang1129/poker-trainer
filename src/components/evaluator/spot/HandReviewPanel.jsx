// The review of a hand you typed in: every one of your decisions with its
// grade (tap one to see the right move, the odds there and why), the totals
// for the hand, and, once you add the cards the others showed, your equity
// against them on every street.
import { useMemo, useState } from 'react';
import { reviewSummary, showdownOpponents, equityByStreet } from '../../../engine/handReview.js';
import SpotAdvice from './SpotAdvice';
import { PickSlot } from './SpotTable';
import { didText, facingText } from './words';

const STREET_WORD = { preflop: 'Preflop', flop: 'Flop', turn: 'Turn', river: 'River' };
const TIER = {
  best: { word: 'Right move', cls: 'text-emerald-300 border-emerald-500/50 bg-emerald-500/10' },
  close: { word: 'Close call', cls: 'text-yellow-300 border-yellow-500/50 bg-yellow-500/10' },
  mistake: { word: 'Mistake', cls: 'text-red-300 border-red-500/50 bg-red-500/10' },
};
const pct = x => `${Math.round(x * 100)}%`;

export default function HandReviewPanel({ reviews, setup, spot, money, slot, onSlot, onOpenOdds }) {
  const [open, setOpen] = useState(null);
  const sum = reviewSummary(reviews);
  const pending = reviews.some(r => r.pending);
  const shown = spot.done ? showdownOpponents(setup, spot) : [];
  const key = JSON.stringify([setup.heroCards, setup.board, setup.oppCards, spot.log.length, spot.done]);
  const byStreet = useMemo(() => equityByStreet(setup, spot), [key]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!reviews.length && !shown.length) return null;

  const parts = [];
  if (sum.best) parts.push(`${sum.best} right`);
  if (sum.close) parts.push(`${sum.close} close`);
  if (sum.mistake) parts.push(`${sum.mistake} mistake${sum.mistake === 1 ? '' : 's'}`);

  return (
    <section data-testid="review-panel" className="rounded-xl border border-sky-400/30 bg-sky-400/5 p-3 space-y-2.5">
      <div>
        <p className="text-[10px] uppercase tracking-widest text-sky-200/80 font-semibold">How you played it</p>
        {reviews.length > 0 && (
          <p data-testid="review-summary" className="text-sm text-white leading-snug">
            {reviews.length} decision{reviews.length === 1 ? '' : 's'}
            {parts.length > 0 && <span className="text-gray-300"> · {parts.join(' · ')}</span>}
            {sum.lost > 0.05 && <span className="text-red-300"> · about {money.text(sum.lost)} given up</span>}
            {pending && <span className="text-gray-400"> · checking…</span>}
          </p>
        )}
      </div>

      <div className="space-y-1.5" data-testid="review-decisions">
        {reviews.map(r => {
          const t = r.grade ? TIER[r.grade.tier] : null;
          const isOpen = open === r.n && r.advice;
          return (
            <div key={r.n} className="rounded-lg bg-black/25">
              <button type="button" data-testid={`review-decision-${r.n}`} data-tier={r.grade?.tier || ''}
                aria-expanded={!!isOpen} disabled={!r.advice}
                onClick={() => setOpen(isOpen ? null : r.n)}
                className="w-full flex items-center justify-between gap-2 px-2.5 py-2 text-left">
                <span className="min-w-0">
                  <span className="block text-[11px] text-gray-400">
                    <span className="font-bold text-amber-300/90">{STREET_WORD[r.street]}</span> · {facingText(r.spot, money)} · pot {money.text(r.spot.pot)}
                  </span>
                  <span className="block text-sm text-white font-semibold">You {didText(r.move, r.spot, money)}</span>
                </span>
                <span className={`shrink-0 rounded-md border px-2 py-0.5 text-[11px] font-bold ${t ? t.cls : 'border-white/10 text-gray-400'}`}>
                  {t ? t.word : r.blocker ? 'Needs cards' : 'Checking…'}
                </span>
              </button>
              {r.blocker && <p className="px-2.5 pb-2 text-[11px] text-yellow-300">{r.blocker}</p>}
              {isOpen && (
                <div className="px-1.5 pb-1.5">
                  <SpotAdvice advice={r.advice} grade={r.grade} move={r.move} setup={setup} spot={r.spot} money={money}
                    onOpenOdds={onOpenOdds} testId={`review-advice-${r.n}`} chartOpen={false} />
                </div>
              )}
            </div>
          );
        })}
      </div>

      {shown.length > 0 && (
        <div data-testid="review-showdown" className="rounded-lg bg-black/25 p-2.5 space-y-2">
          <p className="text-[10px] uppercase tracking-widest text-gray-400 font-semibold">What they showed (optional)</p>
          <div className="flex flex-wrap gap-3">
            {shown.map(pos => (
              <div key={pos} className="flex items-center gap-1.5">
                <span className="text-xs font-bold text-gray-300 w-10">{pos}</span>
                {[0, 1].map(i => (
                  <PickSlot key={i} size="sm" card={setup.oppCards?.[pos]?.[i]} label={`${pos} card ${i + 1}`} testId={`review-opp-${pos}-${i}`}
                    active={slot && slot.kind === 'opp' && slot.pos === pos && slot.i === i}
                    onClick={() => onSlot({ kind: 'opp', pos, i })} />
                ))}
              </div>
            ))}
          </div>
        </div>
      )}

      {byStreet.length > 0 && (
        <div data-testid="review-equity-streets" className="rounded-lg bg-black/25 p-2.5">
          <p className="text-[10px] uppercase tracking-widest text-gray-400 font-semibold mb-1.5">Your equity against what they held</p>
          <div className="grid grid-cols-4 gap-1.5 text-center">
            {byStreet.map(b => (
              <div key={b.street} data-testid={`review-eq-${b.street}`}>
                <p className="text-base font-extrabold text-white tabular-nums leading-tight">{pct(b.equity)}</p>
                <p className="text-[10px] text-gray-400">{STREET_WORD[b.street]}</p>
              </div>
            ))}
          </div>
          <p className="text-[10px] text-gray-500 leading-snug mt-1.5">The grades go by what you could know at the time (their likely hands), not these cards.</p>
        </div>
      )}
    </section>
  );
}
