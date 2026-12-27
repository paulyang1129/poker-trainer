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
    <section data-testid="daily-goal" className="font-room-sans text-left space-y-1.5">
      <p className="flex flex-wrap items-baseline gap-x-2 text-[12px] uppercase tracking-[0.14em] text-[color:var(--room-ivory-dim)]">
        <span>Today</span>
        <span aria-hidden="true">·</span>
        <span><span data-testid="daily-count" className="text-[color:var(--room-ivory)] font-semibold tabular-nums">{dailyCount(status)}</span> spots</span>
        <span aria-hidden="true">·</span>
        <span data-testid="daily-streak" style={{ color: streak ? 'var(--room-brass-light)' : undefined }}>
          {streak ? `${streak} ${streak === 1 ? 'day' : 'days'} in a row` : 'No streak yet'}
        </span>
      </p>
      <div className="h-0.5 max-w-sm bg-[color:var(--room-rule)]" aria-hidden="true">
        <div className="h-full transition-all" style={{ width: `${pct}%`, background: met ? '#7fc49a' : 'var(--room-brass)' }} />
      </div>
      <p className="text-[13px] text-[color:var(--room-ivory-dim)]">{line}</p>
    </section>
  );
}
