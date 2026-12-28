// The leak finder on the Trainer's start screen: the player's worst leaks
// (engine/leakFinder.js) with the evidence, and a Practice button that makes
// Deal Hand deal spots that work on that leak. While a leak is being practised
// the card turns into a banner with the score so far and a Stop button.
import { LEAK_READY_SPOTS, LEAK_MIN } from '../../engine/leakFinder.js';

const SOURCE = { trainer: 'From your Trainer grades', play: 'From your table play' };

export default function LeakFinder({ result, focus = null, focusScore = null, onPractice, onStop }) {
  if (focus) {
    return (
      <div data-testid="leak-focus" className="font-room-sans rounded-md border border-[color:var(--room-brass)] p-4 text-left space-y-1.5">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="text-[11px] uppercase tracking-[0.12em] text-[color:var(--room-brass-light)]">Working on a leak</p>
            <p data-testid="leak-focus-title" className="font-room-serif text-[color:var(--room-ivory)] text-[20px] leading-tight mt-0.5" style={{ fontWeight: 600 }}>{focus.title}</p>
          </div>
          <button type="button" data-testid="leak-focus-stop" onClick={onStop}
            className="shrink-0 rounded-full border border-[color:var(--room-brass)] px-3 py-1 text-[12px] text-[color:var(--room-ivory)] hover:bg-white/5">
            Stop
          </button>
        </div>
        <p className="text-[13px] leading-snug text-[color:var(--room-ivory-dim)]">{focus.tip}</p>
        <p data-testid="leak-focus-score" className="text-[13px] text-[color:var(--room-brass-light)] tabular-nums">
          {focusScore?.played
            ? `${focusScore.right} of ${focusScore.played} right so far · ${focus.spots.length} ${focus.spots.length === 1 ? 'spot' : 'spots'} in this drill`
            : `Deal hand deals from ${focus.spots.length} ${focus.spots.length === 1 ? 'spot' : 'spots'} that work${focus.spots.length === 1 ? 's' : ''} on this.`}
        </p>
      </div>
    );
  }

  const { leaks = [], graded = 0, playHands = 0, ready = false } = result || {};
  return (
    <div data-testid="leak-finder" className="font-room-sans border-t border-dashed border-[color:var(--room-brass)] pt-3 text-left space-y-2">
      <div className="flex items-baseline justify-between gap-2">
        <p className="text-[11px] uppercase tracking-[0.12em] text-[color:var(--room-ivory-dim)]">Your leaks</p>
        {ready && (
          <p className="text-[11px] text-[color:var(--room-ivory-dim)] tabular-nums">
            {graded} graded spot{graded === 1 ? '' : 's'} · {playHands} table hand{playHands === 1 ? '' : 's'}
          </p>
        )}
      </div>

      {!ready && (
        <p data-testid="leak-finder-empty" className="font-room-serif text-[16px] italic leading-snug text-[color:var(--room-ivory)]">
          After {Math.max(1, LEAK_READY_SPOTS - graded)} more practice spot{LEAK_READY_SPOTS - graded === 1 ? '' : 's'}, or {LEAK_MIN.playHands} hands
          at the Bots table, your leaks show here with a drill for each.
        </p>
      )}
      {ready && leaks.length === 0 && (
        <p data-testid="leak-finder-none" className="font-room-serif text-[16px] italic leading-snug text-[color:var(--room-ivory)]">
          No clear leaks yet. This updates after every hand you play.
        </p>
      )}

      {leaks.map((l, i) => (
        <div key={l.id} data-testid={`leak-${l.id}`}
          className={`flex items-center gap-3 ${i > 0 ? 'border-t border-[color:var(--room-rule)] pt-2' : ''}`}>
          <div className="min-w-0 flex-1">
            <p className="font-room-serif text-[color:var(--room-ivory)] text-[17px] leading-tight" style={{ fontWeight: 600 }}>{l.title}</p>
            <p className="text-[13px] text-[color:var(--room-ivory-dim)] leading-snug mt-0.5">{l.evidence}</p>
            <p className="text-[11px] text-[color:var(--room-ivory-dim)] mt-0.5">{SOURCE[l.source]} · {l.spots.length} spots</p>
          </div>
          <button type="button" data-testid={`leak-practice-${l.id}`} onClick={() => onPractice(l)}
            className="shrink-0 rounded-full border border-[color:var(--room-brass)] px-3.5 py-1.5 text-[13px] font-medium text-[color:var(--room-ivory)] hover:bg-white/5">
            Practice
          </button>
        </div>
      ))}
    </div>
  );
}
