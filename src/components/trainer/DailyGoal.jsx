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
    <section data-testid="daily-goal" className="rounded-2xl border p-3 text-left space-y-2"
      style={{ background: '#121215', borderColor: met ? 'rgba(52,211,153,0.35)' : 'rgba(255,255,255,0.1)' }}>
      <div className="flex items-center justify-between gap-2">
        <p className="text-[10px] uppercase tracking-widest text-gray-500">Today</p>
        <p data-testid="daily-streak" className="text-[11px] font-semibold" style={{ color: streak ? '#fbbf24' : '#6b7280' }}>
          {streak ? `${streak} ${streak === 1 ? 'day' : 'days'} in a row` : 'No streak yet'}
        </p>
      </div>
      <div className="flex items-baseline gap-2">
        <span data-testid="daily-count" className="text-lg font-extrabold text-white tabular-nums">{dailyCount(status)}</span>
        <span className="text-xs text-gray-400">spots</span>
      </div>
      <div className="h-1.5 rounded-full bg-white/10 overflow-hidden" aria-hidden="true">
        <div className="h-full rounded-full transition-all" style={{ width: `${pct}%`, background: met ? '#34d399' : '#e03030' }} />
      </div>
      <p className="text-[11px] text-gray-400">{line}</p>
    </section>
  );
}
