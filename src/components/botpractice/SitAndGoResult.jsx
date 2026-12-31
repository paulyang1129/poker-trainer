// The end of a Sit & Go: where you finished, what you won against the entry,
// and who went out when.
import { useMemo } from 'react';
import { shortChips } from './buyIn';
import { ordinal } from '../../engine/sitAndGo.js';
import { sngSummary, actWord } from '../../engine/sngReview.js';
import { handToSpot } from '../../engine/handToSpot.js';
import { loadHandHistory } from '../../platform/storage';
import { sendToReview } from '../../ui/reviewHandoff';

const STREET = { preflop: 'Preflop', flop: 'Flop', turn: 'Turn', river: 'River' };

// Your tournament at a glance: decisions, the worst mistakes and the biggest pots,
// each one tap from Review a hand.
function SngReview({ startedAt }) {
  const sum = useMemo(() => sngSummary(loadHandHistory(), startedAt), [startedAt]);
  if (!sum.hands) return null;
  const review = (record) => { const setup = handToSpot(record); if (setup) sendToReview(setup); };
  const Row = ({ testId, words, sub, record }) => {
    const can = !!handToSpot(record);
    return (
      <li data-testid={testId} className="flex items-center justify-between gap-3 py-1.5" style={{ borderTop: '1px solid var(--lobby-line)' }}>
        <span className="min-w-0">
          <span className="block text-gray-200 truncate">{words}</span>
          {sub && <span className="block text-[11px]" style={{ color: 'var(--lobby-muted)' }}>{sub}</span>}
        </span>
        {can && (
          <button type="button" data-testid="sng-review-hand" onClick={() => review(record)} className="lobby-btn-outline shrink-0 px-3 text-xs" style={{ minHeight: 32 }}>
            Review
          </button>
        )}
      </li>
    );
  };
  return (
    <section data-testid="sng-review" className="mx-auto max-w-sm lobby-panel p-4 text-left text-sm space-y-3" aria-label="Your tournament">
      <div>
        <h3 className="lobby-title">Your tournament</h3>
        <p data-testid="sng-review-line" className="text-[13px] mt-1" style={{ color: 'var(--lobby-muted)' }}>
          {sum.hands} hand{sum.hands === 1 ? '' : 's'} played.
          {sum.decisions ? ` ${sum.good} of ${sum.decisions} decisions were good${sum.mistakeCount ? `, ${sum.mistakeCount} ${sum.mistakeCount === 1 ? 'was a mistake' : 'were mistakes'}` : ''}.` : ''}
        </p>
      </div>
      {sum.mistakes.length > 0 && (
        <div>
          <p className="text-[12px] font-medium mb-1" style={{ color: 'var(--lobby-red-soft)' }}>Biggest mistakes</p>
          <ul>
            {sum.mistakes.map((m, i) => (
              <Row key={`m${i}`} testId="sng-mistake" record={m.record}
                words={`Hand ${m.handNum} · ${STREET[m.street] || m.street}: ${actWord(m.action)}`}
                sub={m.better.length ? `Better: ${m.better.join(' or ')}` : null} />
            ))}
          </ul>
        </div>
      )}
      {sum.biggest.length > 0 && (
        <div>
          <p className="text-[12px] font-medium mb-1" style={{ color: 'var(--lobby-gold)' }}>Biggest pots</p>
          <ul>
            {sum.biggest.map(b => (
              <Row key={`p${b.handNum}`} testId="sng-big-pot" record={b.record}
                words={`Hand ${b.handNum} · pot ${b.pot.toLocaleString()}`}
                sub={b.net > 0 ? `You won ${b.net.toLocaleString()}` : b.net < 0 ? `You lost ${(-b.net).toLocaleString()}` : null} />
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}

export default function SitAndGoResult({ sng, canPlayAgain, onAgain, onDone }) {
  const { finish, entry, players } = sng;
  const net = finish.prize - entry;
  const won = finish.place === 1;
  const medal = won ? '🏆' : finish.prize > 0 ? '🥈' : '🎟️';
  const out = [...sng.out].sort((a, b) => a.place - b.place);

  return (
    <div className="text-center space-y-5 py-8" data-testid="sng-result">
      <div className="text-5xl" aria-hidden="true">{medal}</div>
      <div>
        <h2 className="text-2xl font-bold text-white" data-testid="sng-place">
          {won ? 'You won the Sit & Go!' : `You finished ${ordinal(finish.place)}${finish.tied > 1 ? ' (shared)' : ''} of ${players}`}
        </h2>
        <p className="text-sm text-gray-400 mt-2">
          {finish.left ? 'You left the tournament. ' : ''}
          {finish.prize > 0
            ? `You won ${finish.prize.toLocaleString()} chips for a ${shortChips(entry)} entry.`
            : `No prize this time. The entry was ${shortChips(entry)}.`}
        </p>
        <p data-testid="sng-net" className="text-lg font-bold mt-2 font-mono" style={{ color: net > 0 ? '#6ee7b7' : '#fca5a5' }}>
          {net > 0 ? '+' : '−'}{Math.abs(net).toLocaleString()}
        </p>
      </div>
      {out.length > 0 && (
        <div className="mx-auto max-w-xs rounded-2xl border p-3 text-left text-sm space-y-1" style={{ background: '#121215', borderColor: 'rgba(255,255,255,0.08)' }}>
          <p className="text-[10px] uppercase tracking-widest text-gray-500">Knocked out</p>
          {out.map(o => (
            <p key={o.id} className="flex justify-between text-gray-300">
              <span>{o.name}</span><span className="tabular-nums text-gray-500">{ordinal(o.place)}</span>
            </p>
          ))}
        </div>
      )}
      {sng.startedAt && <SngReview startedAt={sng.startedAt} />}
      <div className="flex flex-col gap-3 items-center">
        {canPlayAgain && (
          <button
            data-testid="sng-again"
            onClick={onAgain}
            className="text-white font-bold py-4 px-10 text-base transition-all duration-150 active:scale-95"
            style={{ background: '#e0312b', borderRadius: 9999 }}
          >
            Play again · {shortChips(entry)}
          </button>
        )}
        <button
          data-testid="sng-done"
          onClick={onDone}
          className="font-semibold py-3 px-8 text-sm rounded-xl border text-gray-300"
          style={{ minHeight: 44, borderColor: 'rgba(255,255,255,0.14)', background: 'rgba(255,255,255,0.04)' }}
        >
          Back to Bot Practice
        </button>
      </div>
    </div>
  );
}
