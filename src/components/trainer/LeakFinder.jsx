// The leak finder on the Trainer's start screen: the player's worst leaks
// (engine/leakFinder.js) with the evidence, and a Practice button that makes
// Deal Hand deal spots that work on that leak. While a leak is being practised
// the card turns into a banner with the score so far and a Stop button.
import { LEAK_READY_SPOTS, LEAK_MIN } from '../../engine/leakFinder.js';

const SOURCE = { trainer: 'From your Trainer grades', play: 'From your table play' };

export default function LeakFinder({ result, focus = null, focusScore = null, onPractice, onStop }) {
  if (focus) {
    return (
      <div data-testid="leak-focus" className="rounded-xl border border-amber-500/50 bg-amber-500/10 p-3 text-left space-y-1.5">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="text-[10px] uppercase tracking-widest text-amber-400/90 font-semibold">Working on a leak</p>
            <p data-testid="leak-focus-title" className="text-white font-bold text-sm leading-tight mt-0.5">{focus.title}</p>
          </div>
          <button type="button" data-testid="leak-focus-stop" onClick={onStop}
            className="shrink-0 rounded-lg border border-white/15 px-2.5 py-1 text-[11px] font-semibold text-gray-300 hover:text-white">
            Stop
          </button>
        </div>
        <p className="text-[11px] leading-snug text-gray-300">{focus.tip}</p>
        <p data-testid="leak-focus-score" className="text-[11px] text-amber-200/90 tabular-nums">
          {focusScore?.played
            ? `${focusScore.right} of ${focusScore.played} right so far · ${focus.spots.length} ${focus.spots.length === 1 ? 'spot' : 'spots'} in this drill`
            : `Deal Hand deals from ${focus.spots.length} ${focus.spots.length === 1 ? 'spot' : 'spots'} that work${focus.spots.length === 1 ? 's' : ''} on this.`}
        </p>
      </div>
    );
  }

  const { leaks = [], graded = 0, playHands = 0, ready = false } = result || {};
  return (
    <div data-testid="leak-finder" className="rounded-xl border border-white/10 bg-white/5 p-3 text-left space-y-2">
      <div className="flex items-baseline justify-between gap-2">
        <p className="text-[10px] uppercase tracking-widest text-gray-400 font-semibold">Your leaks</p>
        {ready && (
          <p className="text-[10px] text-gray-500 tabular-nums">
            {graded} graded spot{graded === 1 ? '' : 's'} · {playHands} table hand{playHands === 1 ? '' : 's'}
          </p>
        )}
      </div>

      {!ready && (
        <p data-testid="leak-finder-empty" className="text-xs text-gray-400 leading-snug">
          Play {Math.max(1, LEAK_READY_SPOTS - graded)} more practice spot{LEAK_READY_SPOTS - graded === 1 ? '' : 's'} (or {LEAK_MIN.playHands} hands
          at the Bots table) and your weak spots show here, with practice for each.
        </p>
      )}
      {ready && leaks.length === 0 && (
        <p data-testid="leak-finder-none" className="text-xs text-gray-400 leading-snug">
          No clear leaks so far. Keep playing a mix of spots and this updates after every hand.
        </p>
      )}

      {leaks.map((l, i) => (
        <div key={l.id} data-testid={`leak-${l.id}`}
          className={`flex items-center gap-3 ${i > 0 ? 'border-t border-white/10 pt-2' : ''}`}>
          <div className="min-w-0 flex-1">
            <p className="text-white font-semibold text-sm leading-tight">{l.title}</p>
            <p className="text-[11px] text-gray-400 leading-snug mt-0.5">{l.evidence}</p>
            <p className="text-[10px] text-gray-500 mt-0.5">{SOURCE[l.source]} · {l.spots.length} spots</p>
          </div>
          <button type="button" data-testid={`leak-practice-${l.id}`} onClick={() => onPractice(l)}
            className="shrink-0 rounded-lg bg-amber-500/15 border border-amber-500/60 px-3 py-1.5 text-xs font-bold text-amber-300 hover:bg-amber-500/25">
            Practice
          </button>
        </div>
      ))}
    </div>
  );
}
