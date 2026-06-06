import { fmt } from '../../lib/poker/gameState';

export default function GameOver({ playerChips, oppChips, onRebuy }) {
  const playerBroke = playerChips <= 0;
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

      <div className="bg-white/5 border border-white/10 rounded-2xl p-4 space-y-2 text-left max-w-xs mx-auto">
        <div className="flex justify-between text-sm">
          <span className="text-gray-400">Your chips</span>
          <span className={`font-bold ${playerBroke ? 'text-red-400' : 'text-emerald-400'}`}>
            {fmt(Math.max(0, playerChips))}
          </span>
        </div>
        <div className="flex justify-between text-sm">
          <span className="text-gray-400">Opponent chips</span>
          <span className={`font-bold ${!playerBroke ? 'text-red-400' : 'text-emerald-400'}`}>
            {fmt(Math.max(0, oppChips))}
          </span>
        </div>
      </div>

      <button
        onClick={onRebuy}
        className="bg-gradient-to-r from-emerald-600 to-emerald-500 hover:from-emerald-500 hover:to-emerald-400
          text-white font-bold py-4 px-10 rounded-2xl text-base tracking-wide
          transition-all duration-150 active:scale-95 shadow-lg shadow-emerald-900/40"
      >
        Rebuy — 1,000,000 chips ♠
      </button>
    </div>
  );
}
