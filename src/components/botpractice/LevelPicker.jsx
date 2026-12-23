// The Bots table's level picker: one row per level, each with a casino chip in
// the level's color showing its buy-in, its blinds and how tough the bots are.
// The right column is the buy-in range (100 to 500 big blinds). Rows sit on
// a "ladder" line so the stakes read as steps; a locked level shows
// how much of its buy-in the bank already holds.
import { BOT_LEVELS, levelUnlocked, minBuyIn, maxBuyIn } from '../../engine/botLevels.js';
import { shortChips } from './buyIn';

// A casino chip with the level's buy-in printed in the middle.
export function LevelChip({ rim, ins, label, size = 48, dim = false }) {
  const r = size / 2;
  const insertR = r * 0.8;
  const innerR = r * 0.58;
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden="true"
      style={{ display: 'block', flexShrink: 0, opacity: dim ? 0.55 : 1, filter: dim ? 'grayscale(0.6)' : 'none' }}>
      <circle cx={r} cy={r + 1} r={r - 1} fill="rgba(0,0,0,0.45)" />
      <circle cx={r} cy={r} r={r - 1} fill={rim} stroke="rgba(255,255,255,0.25)" strokeWidth="1" />
      {Array.from({ length: 8 }, (_, i) => {
        const a = (i * Math.PI) / 4 - Math.PI / 2;
        const cx = r + Math.cos(a) * insertR, cy = r + Math.sin(a) * insertR;
        return <rect key={i} x={cx - r * 0.09} y={cy - r * 0.17} width={r * 0.18} height={r * 0.34} rx={r * 0.05}
          fill={ins} transform={`rotate(${i * 45} ${cx} ${cy})`} />;
      })}
      <circle cx={r} cy={r} r={innerR} fill="#f2e8d4" />
      <circle cx={r} cy={r} r={innerR * 0.82} fill="none" stroke={rim} strokeOpacity="0.45" strokeWidth="1" strokeDasharray="2 2" />
      <text x={r} y={r + 3.5} textAnchor="middle" fontSize={label.length > 4 ? 9 : 10.5} fontWeight="800"
        fontFamily="ui-sans-serif, system-ui, sans-serif" fill="#1f2937">{label}</text>
    </svg>
  );
}

// Difficulty as five rising bars.
function DifficultyBars({ rank, total, color }) {
  return (
    <span className="inline-flex items-end gap-[2px]" aria-label={`Difficulty ${rank} of ${total}`}>
      {Array.from({ length: total }, (_, k) => (
        <span key={k} className="rounded-sm" style={{ width: 3, height: 5 + k * 2.5, background: k < rank ? color : 'rgba(255,255,255,0.14)' }} />
      ))}
    </span>
  );
}

// The accent for text and borders: a black chip uses its gold inserts.
const accentOf = L => (L.chip.rim === '#111827' ? L.chip.ins : L.chip.rim === '#e5e7eb' ? '#f3f4f6' : L.chip.ins);

// priceLabel / priceSub: the right column's heading and the line under each
// price (a Sit & Go shows its entry there instead of the buy-in range).
export default function LevelPicker({ levelId, bank, onPick, priceLabel = 'Buy-in', priceSub = L => `to ${shortChips(maxBuyIn(L))}`, showBlinds = true }) {
  return (
    <div className="bg-white/5 border border-white/10 rounded-2xl p-4 space-y-3">
      <div className="flex items-baseline justify-between">
        <p className="text-[10px] uppercase tracking-widest text-gray-500">Table Level</p>
        <p className="text-[10px] uppercase tracking-widest text-gray-500">{priceLabel}</p>
      </div>
      <div className="relative space-y-2" role="group" aria-label="Table level">
        {/* The ladder: a line through the chips, from the lowest stakes to the highest */}
        <span aria-hidden="true" className="absolute" style={{ left: 35, top: 28, bottom: 28, width: 2, background: 'linear-gradient(#e5e7eb33, #dc262666, #15803d66, #fbbf2466, #7e22ce88)' }} />
        {BOT_LEVELS.map((L, i) => {
          const open = levelUnlocked(L, bank);
          const on = L.id === levelId;
          const need = minBuyIn(L);
          const accent = accentOf(L);
          return (
            <button
              key={L.id}
              data-testid={`level-${L.id}`}
              disabled={!open}
              aria-pressed={on}
              onClick={() => onPick(L.id)}
              className="relative w-full rounded-xl border text-left px-3 py-2.5 transition-all duration-150 active:scale-[0.99] disabled:cursor-not-allowed"
              style={{
                background: on ? `linear-gradient(90deg, ${L.chip.rim}38, rgba(255,255,255,0.03))` : 'rgba(18,18,21,0.92)',
                borderColor: on ? accent : 'rgba(255,255,255,0.09)',
                boxShadow: on ? `0 0 0 1px ${accent}55, 0 4px 16px ${L.chip.rim}33` : 'none',
              }}
            >
              <span className="flex items-center gap-3">
                <LevelChip rim={L.chip.rim} ins={L.chip.ins} label={shortChips(need)} dim={!open} />
                <span className="flex-1 min-w-0">
                  <span className="flex items-center gap-2">
                    <span className="text-sm font-bold" style={{ color: open ? '#fff' : '#9ca3af' }}>{L.name}</span>
                    <DifficultyBars rank={i + 1} total={BOT_LEVELS.length} color={open ? accent : '#6b7280'} />
                  </span>
                  <span className="block text-[11px] leading-snug text-gray-400">{L.blurb}</span>
                  {showBlinds && <span className="block text-[10px] text-gray-500 tabular-nums mt-0.5">Blinds {shortChips(L.sb)}/{shortChips(L.bb)}</span>}
                </span>
                <span className="text-right shrink-0 tabular-nums">
                  <span className="block text-base font-extrabold" style={{ color: open ? '#f0a500' : '#6b7280' }}>{shortChips(need)}</span>
                  <span className="block text-[10px]" style={{ color: '#9ca3af' }}>{open ? priceSub(L) : '🔒 locked'}</span>
                </span>
              </span>
              {!open && (
                // How close the bank is to this level's buy-in.
                <span className="block mt-2" data-testid={`level-progress-${L.id}`}>
                  <span className="block h-1.5 rounded-full overflow-hidden" style={{ background: 'rgba(255,255,255,0.08)' }}>
                    <span className="block h-full rounded-full" style={{ width: `${Math.max(2, Math.min(100, (bank / need) * 100))}%`, background: accent }} />
                  </span>
                  <span className="block text-[10px] text-gray-500 mt-1 tabular-nums">
                    You have {shortChips(bank)} of {shortChips(need)} · win {shortChips(need - bank)} more to unlock
                  </span>
                </span>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}
