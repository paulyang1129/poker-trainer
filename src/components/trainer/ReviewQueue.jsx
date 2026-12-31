// The review queue on the Trainer's start screen (engine/reviewQueue.js):
// how many of your past mistakes are due today, the next few in words, Deal
// due spots (deals only due spots, in due order, with a running score), and
// Your mistakes (newest first, each with Retry). Chart quiz misses show here
// too and open the quiz on that hand.
import { useState } from 'react';
import { SITUATION_BY_ID, SITUATION_GROUPS, KIND_FILTERS } from '../../engine/situations.js';
import { dueItems, mistakesList, dueText } from '../../engine/reviewQueue.js';

// "Flop · Vs a bet · 40 BB" for a spot item, or the chart hand for a quiz item.
export function itemWords(it) {
  if (it.kind === 'chart') return it.label || 'Preflop chart hand';
  const sit = SITUATION_BY_ID[it.id];
  if (!sit) return 'A practice spot';
  const v = sit.variants?.[it.vi];
  const d = sit.depths?.[v?.depth ?? 0];
  const group = SITUATION_GROUPS.find(g => g.id === sit.group)?.label;
  const kind = KIND_FILTERS.find(k => k.id === d?.kind && k.id !== 'any')?.label;
  const bb = d?.effBB ?? d?.stackBB ?? it.bb;
  return [group, kind, bb ? `${bb} BB` : null].filter(Boolean).join(' · ') + (sit.title ? `: ${sit.title}` : '');
}

export function QueueFocus({ focus, onStop }) {
  return (
    <div data-testid="queue-focus" className="lobby-panel p-4 text-left space-y-1.5" style={{ borderColor: 'var(--lobby-gold)' }}>
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-[12px] font-medium" style={{ color: 'var(--lobby-gold)' }}>Review queue</p>
          <p className="text-white font-bold text-[18px] leading-tight mt-0.5">Your due spots</p>
        </div>
        <button type="button" data-testid="queue-focus-stop" onClick={onStop} className="lobby-btn-outline shrink-0 px-3.5 py-1 text-[13px]">Stop</button>
      </div>
      <p data-testid="queue-focus-score" className="text-[14px] tabular-nums" style={{ color: 'var(--lobby-gold)' }}>
        {focus.played ? `${focus.right} of ${focus.played} right so far · ${focus.left} left` : `${focus.left} due. Deal hand deals them one by one.`}
      </p>
    </div>
  );
}

export default function ReviewQueue({ queue, now, onDealDue, onRetry, doneNote = '' }) {
  const [open, setOpen] = useState(false);
  const due = dueItems(queue, now);
  const all = mistakesList(queue);
  if (!all.length && !doneNote) return null;
  return (
    <section data-testid="review-queue" className="lobby-panel p-5 text-left space-y-3" aria-label="Review queue">
      <div className="flex items-baseline justify-between gap-2 flex-wrap">
        <h3 className="lobby-title">Review queue</h3>
        <span data-testid="review-due-count" className="lobby-pill-green px-2.5 py-0.5 text-[12px] tabular-nums">{due.length} due today</span>
      </div>
      {doneNote && <p data-testid="review-done" className="text-sm" style={{ color: 'var(--lobby-green)' }}>{doneNote}</p>}
      <p className="text-[13px]" style={{ color: 'var(--lobby-muted)' }}>
        Spots you got wrong come back after 1, 3, 7 and 21 days. Get one right and it comes back later; miss it and it starts again.
      </p>
      {due.length > 0 && (
        <>
          <ul className="space-y-1 text-sm text-gray-200" data-testid="review-due-list">
            {due.slice(0, 3).map(it => <li key={it.key} className="truncate">{itemWords(it)}</li>)}
          </ul>
          <button type="button" data-testid="review-deal-due" onClick={onDealDue} className="lobby-btn px-5 text-sm" style={{ minHeight: 40 }}>
            Deal due spots
          </button>
        </>
      )}
      {all.length > 0 && (
        <div>
          <button type="button" data-testid="review-mistakes-toggle" aria-expanded={open} onClick={() => setOpen(o => !o)}
            className="text-sm underline" style={{ color: 'var(--lobby-red-soft)', minHeight: 32 }}>
            {open ? 'Hide your mistakes' : `Your mistakes (${all.length})`}
          </button>
          {open && (
            <ul className="mt-2 space-y-1.5" data-testid="review-mistakes">
              {all.slice(0, 30).map(it => (
                <li key={it.key} className="flex items-center justify-between gap-3 text-sm" data-key={it.key}>
                  <span className="min-w-0">
                    <span className="block truncate text-gray-200">{itemWords(it)}</span>
                    <span className="block text-[11px]" style={{ color: 'var(--lobby-muted)' }}>{dueText(it, now)}{it.misses > 1 ? ` · missed ${it.misses} times` : ''}</span>
                  </span>
                  <button type="button" data-testid="review-retry" onClick={() => onRetry(it)} className="lobby-btn-outline shrink-0 px-3 text-xs" style={{ minHeight: 32 }}>Retry</button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </section>
  );
}
