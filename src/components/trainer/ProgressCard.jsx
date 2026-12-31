// Progress over time on the Trainer's start screen (engine/progress.js): share
// of spots right each week for the last eight weeks, as a small bar chart, and
// accuracy by street, by what you face and by stack depth. Shown once there's a
// graded spot.
import { useState } from 'react';
import { weeklySeries, trendText, skillBreakdown } from '../../engine/progress.js';

const CHART_H = 72;

function WeekBars({ series }) {
  return (
    <div className="flex items-end gap-1.5" style={{ height: CHART_H + 34 }} role="list" aria-label="Spots right each week">
      {series.map(w => {
        const h = w.rate == null ? 0 : Math.max(3, Math.round((w.rate / 100) * CHART_H));
        const words = w.played ? `Week of ${w.label}: ${w.rate}% right, ${w.played} spot${w.played === 1 ? '' : 's'}` : `Week of ${w.label}: no spots`;
        return (
          <div key={w.key} role="listitem" aria-label={words} data-testid="progress-week" data-rate={w.rate ?? ''} data-played={w.played}
            className="flex-1 min-w-0 flex flex-col items-center justify-end gap-1">
            <span className="text-[10px] tabular-nums" style={{ color: 'var(--lobby-muted)' }}>{w.rate == null ? '' : `${w.rate}%`}</span>
            <div className="w-full rounded-t" style={{
              height: h || 2,
              background: w.rate == null ? 'var(--lobby-line)' : w.current ? 'var(--lobby-gold)' : 'var(--lobby-green)',
              opacity: w.rate == null ? 0.6 : 1,
            }} />
            <span className="text-[10px] whitespace-nowrap" style={{ color: w.current ? 'var(--lobby-gold)' : 'var(--lobby-muted)' }}>{w.current ? 'This wk' : w.label}</span>
          </div>
        );
      })}
    </div>
  );
}

function SkillRow({ row, weak }) {
  return (
    <li className="flex items-center gap-3 text-sm" data-testid="progress-skill" data-id={row.id}>
      <span className="w-40 shrink-0 truncate text-gray-200">{row.label}</span>
      <span className="flex-1 h-2 rounded-full overflow-hidden" style={{ background: 'var(--lobby-line)' }} aria-hidden="true">
        <span className="block h-full rounded-full" style={{ width: `${row.rate}%`, background: weak ? 'var(--lobby-red)' : 'var(--lobby-green)' }} />
      </span>
      <span className="w-24 shrink-0 text-right text-[12px] tabular-nums" style={{ color: 'var(--lobby-muted)' }}>{row.rate}% of {row.played}</span>
    </li>
  );
}

export default function ProgressCard({ weeks, grades, now }) {
  const [open, setOpen] = useState(false);
  const series = weeklySeries(weeks, now);
  if (!series.some(w => w.played > 0)) return null;
  const trend = trendText(series);
  const { sections, weakest } = skillBreakdown(grades);
  return (
    <section data-testid="progress-card" className="lobby-panel p-5 text-left space-y-3" aria-label="Your progress">
      <div className="flex items-baseline justify-between gap-2 flex-wrap">
        <h3 className="lobby-title">Your progress</h3>
        {trend && <span data-testid="progress-trend" className="text-[13px]" style={{ color: trend.startsWith('Down') ? 'var(--lobby-red-soft)' : 'var(--lobby-green)' }}>{trend}</span>}
      </div>
      <WeekBars series={series} />
      {weakest && (
        <p data-testid="progress-weakest" className="text-[13px]" style={{ color: 'var(--lobby-muted)' }}>
          Your weakest area lately: <span className="text-white">{weakest.label}</span> ({weakest.rate}% right).
        </p>
      )}
      {sections.length > 0 && (
        <div>
          <button type="button" data-testid="progress-skills-toggle" aria-expanded={open} onClick={() => setOpen(o => !o)}
            className="text-sm underline" style={{ color: 'var(--lobby-gold)', minHeight: 32 }}>
            {open ? 'Hide by skill' : 'By skill'}
          </button>
          {open && (
            <div className="mt-2 space-y-3" data-testid="progress-skills">
              {sections.map(s => (
                <div key={s.id}>
                  <p className="text-[12px] font-medium mb-1" style={{ color: 'var(--lobby-muted)' }}>{s.title}</p>
                  <ul className="space-y-1.5">{s.rows.map(r => <SkillRow key={r.id} row={r} weak={weakest?.id === r.id} />)}</ul>
                </div>
              ))}
              <p className="text-[11px]" style={{ color: 'var(--lobby-muted)' }}>From your last 200 graded spots.</p>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
