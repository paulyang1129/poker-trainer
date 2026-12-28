// The leak finder on the Trainer's start screen: the player's worst leaks
// (engine/leakFinder.js) with the evidence, and a Practice button that makes
// Deal Hand deal spots that work on that leak. While a leak is being practised
// the card turns into a banner with the score so far and a Stop button.
import { LEAK_READY_SPOTS, LEAK_MIN } from '../../engine/leakFinder.js';

const SOURCE = { trainer: 'From your Trainer grades', play: 'From your table play' };

export default function LeakFinder({ result, focus = null, focusScore = null, onPractice, onStop }) {
  if (focus) {
    return (
      <div data-testid="leak-focus" className="lobby-panel p-4 text-left space-y-1.5" style={{ borderColor: 'var(--lobby-red)' }}>
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="text-[12px] font-medium" style={{ color: 'var(--lobby-red-soft)' }}>Working on a leak</p>
            <p data-testid="leak-focus-title" className="text-white font-bold text-[18px] leading-tight mt-0.5">{focus.title}</p>
          </div>
          <button type="button" data-testid="leak-focus-stop" onClick={onStop}
            className="lobby-btn-outline shrink-0 px-3.5 py-1 text-[13px]">
            Stop
          </button>
        </div>
        <p className="text-[14px] leading-snug" style={{ color: 'var(--lobby-muted)' }}>{focus.tip}</p>
        <p data-testid="leak-focus-score" className="text-[14px] tabular-nums" style={{ color: 'var(--lobby-gold)' }}>
          {focusScore?.played
            ? `${focusScore.right} of ${focusScore.played} right so far · ${focus.spots.length} ${focus.spots.length === 1 ? 'spot' : 'spots'} in this drill`
            : `Deal hand deals from ${focus.spots.length} ${focus.spots.length === 1 ? 'spot' : 'spots'} that work${focus.spots.length === 1 ? 's' : ''} on this.`}
        </p>
      </div>
    );
  }

  const { leaks = [], graded = 0, playHands = 0, ready = false } = result || {};
  return (
    <div data-testid="leak-finder" className="lobby-panel p-5 text-left space-y-3">
      <div className="flex items-baseline justify-between gap-2">
        <h3 className="lobby-title">Your leaks</h3>
        {ready && (
          <p className="text-[12px] tabular-nums" style={{ color: 'var(--lobby-muted)' }}>
            {graded} graded spot{graded === 1 ? '' : 's'} · {playHands} table hand{playHands === 1 ? '' : 's'}
          </p>
        )}
      </div>

      {!ready && (
        <p data-testid="leak-finder-empty" className="text-[14px] leading-snug" style={{ color: 'var(--lobby-muted)' }}>
          Play {Math.max(1, LEAK_READY_SPOTS - graded)} more practice spot{LEAK_READY_SPOTS - graded === 1 ? '' : 's'}, or {LEAK_MIN.playHands} hands
          at the Bots table, and your weak spots show here with a drill for each.
        </p>
      )}
      {ready && leaks.length === 0 && (
        <p data-testid="leak-finder-none" className="text-[14px] leading-snug" style={{ color: 'var(--lobby-muted)' }}>
          No clear leaks yet. This updates after every hand you play.
        </p>
      )}

      {leaks.map((l) => (
        <div key={l.id} data-testid={`leak-${l.id}`}
          className="flex items-center gap-3 pt-3" style={{ borderTop: '1px solid var(--lobby-line)' }}>
          <div className="min-w-0 flex-1">
            <p className="text-white font-bold text-[15px] leading-tight">{l.title}</p>
            <p className="text-[13px] leading-snug mt-0.5" style={{ color: 'var(--lobby-muted)' }}>{l.evidence}</p>
            <p className="text-[12px] mt-0.5" style={{ color: 'var(--lobby-green)' }}>{SOURCE[l.source]} · {l.spots.length} spots</p>
          </div>
          <button type="button" data-testid={`leak-practice-${l.id}`} onClick={() => onPractice(l)}
            className="lobby-btn-outline shrink-0 px-4 py-1.5 text-[14px]">
            Practice
          </button>
        </div>
      ))}
    </div>
  );
}
