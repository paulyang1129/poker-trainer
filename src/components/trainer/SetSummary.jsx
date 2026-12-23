// Shown in the review when a set of spots is done (engine/dailyPractice.js
// setSummary): your score for the set, and the one spot to fix with a button
// that drills just that spot.
export default function SetSummary({ summary, streak, onDrill }) {
  const { right, played, fix } = summary;
  return (
    <section data-testid="set-summary" className="rounded-2xl border p-4 space-y-3"
      style={{ background: 'rgba(52,211,153,0.06)', borderColor: 'rgba(52,211,153,0.35)' }}>
      <div className="flex items-center justify-between gap-2">
        <p className="text-[10px] uppercase tracking-widest" style={{ color: '#6ee7b7' }}>Set done</p>
        {streak > 0 && <p className="text-[11px] font-semibold" style={{ color: '#fbbf24' }}>{streak} {streak === 1 ? 'day' : 'days'} in a row</p>}
      </div>
      <p data-testid="set-score" className="text-white font-bold">{right} of {played} right</p>
      {fix ? (
        <>
          <p className="text-sm text-gray-300">
            The spot to fix: <span className="font-semibold text-white">{fix.title}</span>
            <span className="text-gray-400"> · missed {fix.count === 1 ? 'once' : `${fix.count} times`}</span>
          </p>
          <button type="button" data-testid="set-drill" onClick={() => onDrill(fix)}
            className="w-full rounded-lg py-2.5 text-sm font-bold text-gray-950 bg-amber-400 hover:bg-amber-300 active:scale-95 transition">
            Drill this spot
          </button>
        </>
      ) : (
        <p className="text-sm text-gray-300">Nothing to fix in this set. Nicely played.</p>
      )}
    </section>
  );
}
