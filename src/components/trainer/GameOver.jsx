import { fmt } from '../../engine/constants';

export default function GameOver({ playerChips, oppChips, onRebuy, stats }) {
  const playerBroke = playerChips <= 0;
  const accuracy = stats?.totalDecisions > 0
    ? Math.round((stats.correctDecisions / stats.totalDecisions) * 100)
    : null;

  return (
    <div className="text-center space-y-6 py-8">
      <div className="text-6xl">{playerBroke ? '💸' : '🏆'}</div>
      <div>
        <h2 className="text-2xl font-extrabold text-white">
          {playerBroke ? "You're Broke!" : 'Opponent is Broke!'}
        </h2>
        <p className="text-sm text-gray-400 mt-1">
          {playerBroke ? 'You ran out of chips.' : 'You cleaned out the opponent!'}
        </p>
      </div>

      <div className="lobby-panel p-4 space-y-2 text-left max-w-xs mx-auto">
        <div className="flex justify-between text-sm">
          <span className="text-gray-400">Your chips</span>
          <span className="font-bold" style={{ color: playerBroke ? '#ef4444' : '#f0a500' }}>
            {fmt(Math.max(0, playerChips))}
          </span>
        </div>
        <div className="flex justify-between text-sm">
          <span className="text-gray-400">Opponent chips</span>
          <span className="font-bold" style={{ color: !playerBroke ? '#ef4444' : '#f0a500' }}>
            {fmt(Math.max(0, oppChips))}
          </span>
        </div>
        {stats && (
          <>
            <div className="border-t border-white/10 pt-2 mt-1" />
            <div className="flex justify-between text-sm">
              <span className="text-gray-400">Hands played</span>
              <span className="font-bold text-white">{stats.totalHands}</span>
            </div>
            <div className="flex justify-between text-sm">
              <span className="text-gray-400">Decision accuracy</span>
              <span className="font-bold" style={{ color: accuracy === null ? '#6b7280' : accuracy >= 70 ? '#10b981' : accuracy >= 50 ? '#f0a500' : '#ef4444' }}>
                {accuracy !== null ? `${accuracy}%` : '—'}
              </span>
            </div>
          </>
        )}
      </div>

      <button
        onClick={onRebuy}
        className="text-white font-bold py-4 px-10 text-base
          transition-all duration-150 active:scale-95"
        style={{
          background: '#e0312b',
          borderRadius: 9999

        }}
      >
        Rebuy — 1,000,000 Chips
      </button>
    </div>
  );
}
