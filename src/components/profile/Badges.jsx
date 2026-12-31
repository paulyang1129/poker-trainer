// Badges on the profile (engine/achievements.js): earned ones lit, the rest
// shown with how to earn them. New ones say so until the profile has shown them.
import { useEffect, useState } from 'react';
import { achievementList } from '../../engine/achievements';
import { checkAchievements, markAchievementsSeen } from '../../platform/storage';

function Medal({ on }) {
  return (
    <svg width="28" height="28" viewBox="0 0 28 28" aria-hidden="true">
      <circle cx="14" cy="14" r="12" fill={on ? 'var(--lobby-gold)' : 'none'} stroke={on ? 'var(--lobby-gold)' : 'var(--lobby-line)'} strokeWidth="2" />
      <path d="M14 7.5l1.9 4 4.4.5-3.3 3 .9 4.3L14 17.1l-3.9 2.2.9-4.3-3.3-3 4.4-.5z" fill={on ? '#1a1206' : 'var(--lobby-line)'} />
    </svg>
  );
}

export default function Badges() {
  const [saved, setSaved] = useState(() => checkAchievements().saved);
  useEffect(() => {
    const onChange = () => setSaved(checkAchievements().saved);
    window.addEventListener('poker-achievements-changed', onChange);
    // Shown now: the New marks go once the profile closes.
    return () => { window.removeEventListener('poker-achievements-changed', onChange); markAchievementsSeen(); };
  }, []);
  const list = achievementList(saved);
  const earned = list.filter(a => a.earnedAt).length;
  return (
    <section data-testid="badges" aria-label="Badges" style={{ padding: '12px 16px' }}>
      <div className="flex items-baseline justify-between mb-2">
        <p className="text-[10px] uppercase tracking-[0.2em]" style={{ color: '#777' }}>Badges</p>
        <span data-testid="badges-count" className="text-[12px] tabular-nums" style={{ color: 'var(--lobby-muted)' }}>{earned} of {list.length}</span>
      </div>
      <ul className="grid grid-cols-2 gap-2">
        {list.map(a => (
          <li key={a.id} data-testid="badge" data-id={a.id} data-earned={a.earnedAt ? 'true' : 'false'}
            className="flex items-start gap-2 rounded-xl p-2" style={{ border: '1px solid var(--lobby-line)', opacity: a.earnedAt ? 1 : 0.75 }}>
            <Medal on={!!a.earnedAt} />
            <span className="min-w-0">
              <span className="block text-[13px] font-semibold text-white leading-tight">
                {a.title}{a.unseen && <span data-testid="badge-new" className="ml-1 text-[10px] font-bold" style={{ color: 'var(--lobby-gold)' }}>New</span>}
              </span>
              <span className="block text-[11px] leading-snug" style={{ color: 'var(--lobby-muted)' }}>
                {a.earnedAt ? `Earned ${new Date(a.earnedAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}` : a.how}
              </span>
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
