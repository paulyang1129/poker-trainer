// Clay-style poker chip stack — canonical shared version used by both game modes.
import { useRef } from 'react';
import useMoney from './useMoney';

const DENOMS = [
  { value: 500000, rim: '#7f1d1d', ins: '#fda4af' },
  { value: 100000, rim: '#1e1b4b', ins: '#a5b4fc' },
  { value: 25000,  rim: '#86198f', ins: '#f0abfc' },
  { value: 5000,   rim: '#9a3412', ins: '#fdba74' },
  { value: 1000,   rim: '#92400e', ins: '#fcd34d' },
  { value: 500,    rim: '#4c1d95', ins: '#c4b5fd' },
  { value: 100,    rim: '#111827', ins: '#9ca3af' },
  { value: 25,     rim: '#14532d', ins: '#86efac' },
  { value: 5,      rim: '#991b1b', ins: '#fca5a5' },
  { value: 1,      rim: '#374151', ins: '#e5e7eb' },
];


function chipsFor(amount) {
  if (!amount || amount <= 0) return [];
  const result = [];
  let rem = Math.round(amount);
  for (const d of DENOMS) {
    const n = Math.floor(rem / d.value);
    if (n > 0) {
      result.push({ ...d, count: Math.min(n, 4) });
      rem -= n * d.value;
    }
    const total = result.reduce((s, c) => s + c.count, 0);
    if (result.length >= 3 || total >= 7) break;
  }
  if (result.length === 1 && result[0].count < 3) result[0].count = 3;
  return result;
}

export function PokerChip({ rim, ins, size }) {
  const r = size / 2;
  const innerR = r * 0.54;
  const insertR = r * 0.80;
  const iw = Math.max(1.5, r * 0.20);
  const ih = Math.max(2.0, r * 0.36);

  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} style={{ display: 'block', flexShrink: 0 }}>
      <circle cx={r} cy={r + 0.5} r={r - 0.5} fill="rgba(0,0,0,0.3)" />
      <circle cx={r} cy={r} r={r - 0.5} fill={rim} />
      <ellipse cx={r * 0.82} cy={r * 0.72} rx={r * 0.45} ry={r * 0.22} fill="rgba(255,255,255,0.15)" />
      <circle cx={r} cy={r} r={r - 0.5} fill="none" stroke="rgba(0,0,0,0.42)" strokeWidth="0.75" />
      {Array.from({ length: 8 }, (_, i) => {
        const angle = (i * Math.PI / 4) - Math.PI / 2;
        const cx = r + Math.cos(angle) * insertR;
        const cy = r + Math.sin(angle) * insertR;
        return (
          <ellipse key={i} cx={cx} cy={cy} rx={iw / 2} ry={ih / 2} fill={ins} opacity={0.9}
            transform={`rotate(${i * 45}, ${cx}, ${cy})`} />
        );
      })}
      <circle cx={r} cy={r} r={innerR} fill="#f2e8d4" />
      <circle cx={r} cy={r} r={innerR} fill="none" stroke="rgba(0,0,0,0.12)" strokeWidth="0.6" />
      <circle cx={r} cy={r} r={innerR * 0.72} fill="none" stroke="rgba(0,0,0,0.08)" strokeWidth="0.5" />
      <ellipse cx={r * 0.76} cy={r * 0.68} rx={innerR * 0.4} ry={innerR * 0.24} fill="rgba(255,255,255,0.22)" />
    </svg>
  );
}

// labelSide: 'bottom' (default) puts the amount under the stack; 'right' puts it
// beside the stack so the pile is only as tall as the chips — used where a tall
// stack plus label would run into the community cards or the pot pill.
export default function ChipStack({ amount, size = 'md', hideLabel = false, labelSide = 'bottom' }) {
  const fmt = useMoney();
  const chipPx = { sm: 13, md: 18, lg: 22 }[size] ?? 18;
  const step   = Math.max(2, Math.floor(chipPx * 0.24));
  const textSz = { sm: 9, md: 10, lg: 11 }[size] ?? 10;

  const groups = chipsFor(amount);
  const chips  = groups.flatMap(g => Array(g.count).fill({ rim: g.rim, ins: g.ins }));
  const stackH = chipPx + (chips.length - 1) * step;

  const prevCountRef = useRef(0);
  const prevCount    = prevCountRef.current;
  prevCountRef.current = chips.length;
  const newChipCount = Math.max(0, chips.length - prevCount);
  const firstNewIdx  = chips.length - newChipCount;

  if (!chips.length) return (
    <span style={{ fontSize: textSz, fontFamily: 'monospace', fontWeight: 700, color: '#facc15' }}>
      {fmt(amount)}
    </span>
  );

  return (
    <div style={labelSide === 'right'
      ? { display: 'flex', flexDirection: 'row', alignItems: 'flex-end', gap: 3 }
      : { display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 2 }}>
      <div style={{ position: 'relative', width: chipPx, height: stackH }}>
        {chips.map((c, i) => {
          const isNew = newChipCount > 0 && i >= firstNewIdx;
          const delay = isNew ? (i - firstNewIdx) * 60 : 0;
          return (
            <div
              key={i}
              style={{
                position: 'absolute',
                top: (chips.length - 1 - i) * step,
                left: 0,
                filter: i < chips.length - 1 ? 'brightness(0.68)' : undefined,
                ...(isNew && { animation: `chip-land 0.2s ease-out ${delay}ms both` }),
              }}
            >
              <PokerChip rim={c.rim} ins={c.ins} size={chipPx} />
            </div>
          );
        })}
      </div>
      {!hideLabel && (
        <span style={{
          fontSize: textSz,
          fontFamily: 'ui-monospace, monospace',
          fontVariantNumeric: 'tabular-nums',
          fontWeight: 700,
          color: '#facc15',
          letterSpacing: '0.02em',
          lineHeight: 1,
        }}>
          {fmt(amount)}
        </span>
      )}
    </div>
  );
}
