const STREETS = ['preflop', 'flop', 'turn', 'river'];

export default function StreetIndicator({ currentStreet, decisions, hideResults = false }) {
  const currentIdx = STREETS.indexOf(currentStreet);

  return (
    <div className="street-indicator flex items-center justify-center gap-0">
      {STREETS.map((street, idx) => {
        const decision = decisions.find(d => d.street === street);
        const isCurrent = idx === currentIdx;
        const isPast = idx < currentIdx || !!decision;

        let dot;
        if (decision && !hideResults) {
          dot = decision.isCorrect
            ? <span className="text-emerald-400 text-sm font-bold">✓</span>
            : <span className="text-red-400 text-sm font-bold">✗</span>;
        } else if (isCurrent) {
          dot = <span className="block w-2.5 h-2.5 rounded-full bg-yellow-400 animate-pulse" />;
        } else if (isPast) {
          dot = <span className="block w-2.5 h-2.5 rounded-full bg-gray-500" />;
        } else {
          dot = <span className="block w-2 h-2 rounded-full bg-gray-700 border border-gray-600" />;
        }

        return (
          <div key={street} className="flex items-center">
            <div className="flex flex-col items-center gap-1 w-16">
              <div className="w-6 h-6 flex items-center justify-center">
                {dot}
              </div>
              <span className={`street-label text-[9px] uppercase tracking-widest font-semibold
                ${isCurrent ? 'text-yellow-400' : isPast ? 'text-gray-400' : 'text-gray-600'}`}>
                {street}
              </span>
            </div>
            {idx < STREETS.length - 1 && (
              <span className="text-gray-700 text-xs pb-4 mx-0.5">—</span>
            )}
          </div>
        );
      })}
    </div>
  );
}
