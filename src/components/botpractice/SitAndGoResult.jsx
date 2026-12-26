// The end of a Sit & Go: where you finished, what you won against the entry,
// and who went out when.
import { shortChips } from './buyIn';
import { ordinal } from '../../engine/sitAndGo.js';

export default function SitAndGoResult({ sng, canPlayAgain, onAgain, onDone }) {
  const { finish, entry, players } = sng;
  const net = finish.prize - entry;
  const won = finish.place === 1;
  const medal = won ? '🏆' : finish.prize > 0 ? '🥈' : '🎟️';
  const out = [...sng.out].sort((a, b) => a.place - b.place);

  return (
    <div className="text-center space-y-5 py-8" data-testid="sng-result">
      <div className="text-5xl" aria-hidden="true">{medal}</div>
      <div>
        <h2 className="text-2xl font-bold text-white" data-testid="sng-place">
          {won ? 'You won the Sit & Go!' : `You finished ${ordinal(finish.place)}${finish.tied > 1 ? ' (shared)' : ''} of ${players}`}
        </h2>
        <p className="text-sm text-gray-400 mt-2">
          {finish.left ? 'You left the tournament. ' : ''}
          {finish.prize > 0
            ? `You won ${finish.prize.toLocaleString()} chips for a ${shortChips(entry)} entry.`
            : `No prize this time. The entry was ${shortChips(entry)}.`}
        </p>
        <p data-testid="sng-net" className="text-lg font-bold mt-2 font-mono" style={{ color: net > 0 ? '#6ee7b7' : '#fca5a5' }}>
          {net > 0 ? '+' : '−'}{Math.abs(net).toLocaleString()}
        </p>
      </div>
      {out.length > 0 && (
        <div className="mx-auto max-w-xs rounded-2xl border p-3 text-left text-sm space-y-1" style={{ background: '#121215', borderColor: 'rgba(255,255,255,0.08)' }}>
          <p className="text-[10px] uppercase tracking-widest text-gray-500">Knocked out</p>
          {out.map(o => (
            <p key={o.id} className="flex justify-between text-gray-300">
              <span>{o.name}</span><span className="tabular-nums text-gray-500">{ordinal(o.place)}</span>
            </p>
          ))}
        </div>
      )}
      <div className="flex flex-col gap-3 items-center">
        {canPlayAgain && (
          <button
            data-testid="sng-again"
            onClick={onAgain}
            className="text-white font-bold py-4 px-10 text-base uppercase tracking-widest transition-all duration-150 active:scale-95"
            style={{ background: '#e03030', borderRadius: 8, boxShadow: '0 4px 18px rgba(224,48,48,0.35), inset 0 1px 0 rgba(255,255,255,0.1)' }}
          >
            ♠ Play again · {shortChips(entry)}
          </button>
        )}
        <button
          data-testid="sng-done"
          onClick={onDone}
          className="font-semibold py-3 px-8 text-sm rounded-xl border text-gray-300"
          style={{ minHeight: 44, borderColor: 'rgba(255,255,255,0.14)', background: 'rgba(255,255,255,0.04)' }}
        >
          Back to Bot Practice
        </button>
      </div>
    </div>
  );
}
