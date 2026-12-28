// The Trainer's daily goal: today's spots against the goal, and the streak of
// days you reached it (engine/dailyPractice.js). Sits at the top of the start
// screen so the set you're in the middle of is the first thing you see.
// The count beside "spots": "4 of 10" on the way, "10 of 10" at the goal, and
// past it just today's total ("20"), never "20 of 10".
export const dailyCount = ({ today, goal }) => (today > goal ? `${today}` : `${today} of ${goal}`);

export default function DailyGoal({ status }) {
  const { today, goal, met, left, streak, inSet } = status;
  const shown = met ? (inSet || goal) : today;
  const pct = Math.min(100, Math.round((shown / goal) * 100));
  const line = !today
    ? `Play ${goal} spots today to reach your goal.`
    : met
      ? (inSet ? `Goal reached. ${goal - inSet} more ${goal - inSet === 1 ? 'finishes' : 'finish'} your next set.` : `Goal reached: ${today} spots today.`)
      : `${left} more ${left === 1 ? 'spot' : 'spots'} to reach today's goal.`;
  return (
    <section data-testid="daily-goal" className="text-left space-y-2 px-3">
      <div className="flex items-baseline justify-between gap-2 text-[14px]">
        <span className="font-medium text-white">Today</span>
        <span style={{ color: 'var(--lobby-muted)' }}><span data-testid="daily-count" className="text-white font-bold tabular-nums">{dailyCount(status)}</span> spots</span>
      </div>
      <div className="h-1.5 rounded-full overflow-hidden" style={{ background: 'var(--lobby-line)' }} aria-hidden="true">
        <div className="h-full rounded-full transition-all" style={{ width: `${pct}%`, background: met ? 'var(--lobby-green)' : 'var(--lobby-red)' }} />
      </div>
      <p data-testid="daily-streak" className="text-[13px]" style={{ color: streak ? 'var(--lobby-gold)' : 'var(--lobby-muted)' }}>
        {streak ? `${streak} ${streak === 1 ? 'day' : 'days'} in a row` : 'No streak yet'}
      </p>
      <p className="text-[13px]" style={{ color: 'var(--lobby-muted)' }}>{line}</p>
    </section>
  );
}
