// Weekly challenges on the Trainer's lobby (second gap review #14): this
// week's three goals with progress, and a Practise button that deals spots that
// count. Rules: engine/challenges.js. Read again whenever a grade lands.
import { challengeProgress } from '../../engine/challenges.js';

export default function WeeklyChallenges({ grades, saved, now, onPractise }) {
  const list = challengeProgress(grades, saved, now);
  const met = list.filter(c => c.met).length;
  return (
    <section aria-labelledby="weekly-challenges-title" data-testid="weekly-challenges">
      <div className="flex items-baseline justify-between mb-3">
        <h2 id="weekly-challenges-title" className="lobby-title">This week’s challenges</h2>
        <span className="text-[13px]" style={{ color: 'var(--lobby-muted)' }}>{met} of {list.length} met · new ones every Monday</span>
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        {list.map(c => {
          const pctDone = Math.min(100, Math.round((100 * Math.min(c.played, c.count)) / c.count));
          return (
            <article key={c.id} data-testid="weekly-challenge" data-id={c.id} data-met={c.met ? 'true' : 'false'} className="lobby-panel p-4 flex flex-col gap-2">
              <h3 className="text-[15px] font-bold leading-snug">{c.title}</h3>
              <div className="h-1.5 rounded-full overflow-hidden" style={{ background: '#2a2a30' }} role="progressbar"
                aria-valuemin={0} aria-valuemax={c.count} aria-valuenow={Math.min(c.played, c.count)} aria-label={`${c.played} of ${c.count} spots`}>
                <div style={{ width: `${pctDone}%`, height: '100%', background: c.met ? 'var(--lobby-green)' : 'var(--lobby-gold)' }} />
              </div>
              <p className="text-[13px]" style={{ color: 'var(--lobby-muted)' }}>
                {c.met
                  ? <span data-testid="weekly-challenge-met" style={{ color: 'var(--lobby-green)', fontWeight: 600 }}>Met</span>
                  : <>{Math.min(c.played, c.count)} of {c.count} spots{c.played ? ` · ${c.pct}% right, ${c.need}% needed` : ''}</>}
              </p>
              {!c.met && (
                <button type="button" data-testid="weekly-challenge-practise" onClick={() => onPractise(c.filters)}
                  className="lobby-btn-outline mt-auto text-[14px]" style={{ minHeight: 38 }}>Practise</button>
              )}
            </article>
          );
        })}
      </div>
    </section>
  );
}
