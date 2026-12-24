// The Bots tab's Sit & Go setup: table level (entry and how tough the bots
// are), number of opponents, speed, the prizes, your record, and Start.
// Rules live in engine/sitAndGo.js.
import LevelPicker from './LevelPicker';
import { shortChips } from './buyIn';
import {
  SNG_START_STACK, SNG_BLINDS, SNG_SPEEDS, sngEntry, payouts, ordinal, sngRecord,
} from '../../engine/sitAndGo.js';

const card = 'bg-white/5 border border-white/10 rounded-2xl p-4 space-y-3';
const label = 'text-[10px] uppercase tracking-widest text-gray-500';

// Hand history from the setup screen, as a link after the screen's intro line.
export function SetupHistoryLink({ onClick }) {
  if (!onClick) return null;
  return (
    <button type="button" data-testid="setup-history-btn" onClick={onClick}
      className="whitespace-nowrap font-semibold text-gray-300 underline underline-offset-2 hover:text-white">
      Hand history
    </button>
  );
}

export default function SitAndGoSetup({ bank, levelId, onPickLevel, botCount, onBotCount, speedId, onSpeed, results, onStart, onHistory }) {
  const entry = sngEntry(levelId);
  const players = botCount + 1;
  const prizes = payouts(entry, players);
  const canPlay = bank >= entry;
  const rec = sngRecord(results);
  const [sb, bb] = SNG_BLINDS[0];

  return (
    <div className="space-y-4" data-testid="sng-setup">
      <div className="text-center">
        <h2 className="text-xl font-bold text-white">Sit & Go</h2>
        <p className="text-sm text-gray-400 mt-1">
          Everyone starts with {SNG_START_STACK.toLocaleString()} chips ({SNG_START_STACK / bb} big blinds at {sb}/{bb}).
          The blinds keep rising and there are no rebuys: last one standing wins. <SetupHistoryLink onClick={onHistory} />
        </p>
      </div>

      {/* On a computer the levels and the rest of the setup sit side by side (.desk-cols). */}
      <div className="space-y-4 desk-cols">
      <LevelPicker
        levelId={levelId}
        bank={bank}
        onPick={onPickLevel}
        priceLabel="Entry"
        priceSub={() => 'per player'}
        showBlinds={false}
      />

      <div className="space-y-4">
      <div className={card}>
        <p className={`${label} text-center`}>Opponents</p>
        <div className="flex justify-center gap-3">
          {[1, 2, 3, 4, 5].map(n => (
            <button
              key={n}
              data-testid={`sng-bots-${n}`}
              onClick={() => onBotCount(n)}
              aria-pressed={botCount === n}
              className={`w-12 h-12 rounded-2xl font-bold text-lg border-2 transition-all duration-150 active:scale-95
                ${botCount === n ? 'text-white shadow-lg' : 'bg-white/5 border-white/15 text-gray-400 hover:bg-white/10 hover:text-white'}`}
              style={botCount === n ? { background: '#c02020', borderColor: '#e03030' } : {}}
            >
              {n}
            </button>
          ))}
        </div>

        <p className={`${label} text-center pt-1`}>Speed</p>
        <div className="grid grid-cols-2 gap-2" role="group" aria-label="Speed">
          {SNG_SPEEDS.map(s => {
            const on = s.id === speedId;
            return (
              <button
                key={s.id}
                data-testid={`sng-speed-${s.id}`}
                aria-pressed={on}
                onClick={() => onSpeed(s.id)}
                className="rounded-xl border text-sm transition-all duration-150 active:scale-95 px-2 py-2"
                style={{
                  minHeight: 44,
                  background: on ? '#c02020' : 'rgba(255,255,255,0.05)',
                  borderColor: on ? '#e03030' : 'rgba(255,255,255,0.12)',
                  color: on ? '#fff' : '#d1d5db',
                }}
              >
                <span className="block font-bold">{s.name}</span>
                <span className="block text-[10px]" style={{ color: on ? '#fecaca' : '#9ca3af' }}>Up every {s.handsPerLevel} hands</span>
              </button>
            );
          })}
        </div>
      </div>

      <div className={card} data-testid="sng-prizes">
        <div className="flex justify-between items-center">
          <span className={label}>Chip Bank</span>
          <span className="font-bold font-mono" style={{ color: '#f0a500', fontSize: 13 }}>{bank.toLocaleString()}</span>
        </div>
        <div className="grid grid-cols-3 gap-2 text-center">
          <div className="rounded-xl py-2" style={{ background: 'rgba(255,255,255,0.04)' }}>
            <p className="text-base font-bold text-white tabular-nums" data-testid="sng-entry">{shortChips(entry)}</p>
            <p className="text-[10px] text-gray-400">entry</p>
          </div>
          {prizes.map((p, i) => (
            <div key={i} className="rounded-xl py-2" style={{ background: 'rgba(255,255,255,0.04)' }}>
              <p className="text-base font-bold tabular-nums" style={{ color: i === 0 ? '#f0a500' : '#e5e7eb' }} data-testid={`sng-prize-${i + 1}`}>{shortChips(p)}</p>
              <p className="text-[10px] text-gray-400">{ordinal(i + 1)} prize</p>
            </div>
          ))}
        </div>
        <p className="text-[11px] text-gray-400 text-center">
          {players} players × {shortChips(entry)} = {shortChips(entry * players)} prize pool ·{' '}
          {prizes.length === 1 ? 'winner takes all' : '1st 65%, 2nd 35%'}
        </p>
        {rec.played > 0 && (
          <p className="text-[11px] text-center tabular-nums" data-testid="sng-record" style={{ color: '#9ca3af' }}>
            Your record: {rec.played} played · {rec.won} won · {rec.cashed} in the money ·{' '}
            <span style={{ color: rec.net > 0 ? '#6ee7b7' : rec.net < 0 ? '#fca5a5' : '#e5e7eb' }}>
              {rec.net > 0 ? '+' : rec.net < 0 ? '−' : ''}{shortChips(Math.abs(rec.net))}
            </span>
          </p>
        )}
        {!canPlay && (
          <p className="text-xs text-center" style={{ color: '#ef4444' }}>
            Not enough chips. The entry is {entry.toLocaleString()}.
          </p>
        )}
      </div>

      {/* Pinned above the tab bar on phones (index.css .setup-start). */}
      <div className="setup-start">
      <button
        data-testid="sng-start"
        disabled={!canPlay}
        onClick={onStart}
        className="w-full text-white font-bold py-4 text-base tracking-widest uppercase transition-all duration-150 active:scale-95 disabled:opacity-40 disabled:cursor-not-allowed"
        style={{ background: '#e03030', borderRadius: 8, boxShadow: canPlay ? '0 4px 18px rgba(224,48,48,0.35), inset 0 1px 0 rgba(255,255,255,0.1)' : 'none' }}
      >
        ♠ Pay {shortChips(entry)} and start
      </button>
      </div>
      </div>
      </div>
    </div>
  );
}
