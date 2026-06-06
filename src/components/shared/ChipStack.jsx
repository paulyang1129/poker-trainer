// Clay-style poker chip stack component.
// Chips are modeled after casino clay chips: colored rim, cream edge inserts, cream center face.
import { useRef } from 'react';
import { fmt } from '../../lib/gtoLogic';

// Denomination → color mapping (rim color, insert color)
const DENOMS = [
  { value: 500000, rim: '#7f1d1d', ins: '#fda4af' }, // deep red — 500K
  { value: 100000, rim: '#1e1b4b', ins: '#a5b4fc' }, // midnight — 100K
  { value: 25000,  rim: '#86198f', ins: '#f0abfc' }, // fuchsia  — 25K
  { value: 5000,   rim: '#9a3412', ins: '#fdba74' }, // burnt orange — 5K
  { value: 1000,   rim: '#92400e', ins: '#fcd34d' }, // amber/gold — 1K
  { value: 500,    rim: '#4c1d95', ins: '#c4b5fd' }, // violet — 500
  { value: 100,    rim: '#111827', ins: '#9ca3af' }, // near-black — 100
  { value: 25,     rim: '#14532d', ins: '#86efac' }, // forest green — 25
  { value: 5,      rim: '#991b1b', ins: '#fca5a5' }, // red — 5
  { value: 1,      rim: '#374151', ins: '#e5e7eb' }, // gray/white — 1
];

// Returns the rim/insert colors of the highest denomination present in the amount.
export function chipColorFor(amount) {
  if (!amount || amount <= 0) return { rim: '#92400e', ins: '#fcd34d' };
  for (const d of DENOMS) {
    if (amount >= d.value) return { rim: d.rim, ins: d.ins };
  }
  return { rim: DENOMS[DENOMS.length - 1].rim, ins: DENOMS[DENOMS.length - 1].ins };
}

// Break an amount into up to 3 denominations, returning how many chips to show per denom.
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

  // A single-denomination result looks too sparse — bump to at least 3 visual chips.
  if (result.length === 1 && result[0].count < 3) result[0].count = 3;

  return result;
}

// Single clay chip — SVG with rim, 8 inserts, textured center face, and edge shadow ring.
export function PokerChip({ rim, ins, size }) {
  const r = size / 2;
  const innerR = r * 0.54;
  const insertR = r * 0.80;
  const iw = Math.max(1.5, r * 0.20);
  const ih = Math.max(2.0, r * 0.36);

  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} style={{ display: 'block', flexShrink: 0 }}>
      {/* Drop shadow ring */}
      <circle cx={r} cy={r + 0.5} r={r - 0.5} fill="rgba(0,0,0,0.3)" />
      {/* Rim base */}
      <circle cx={r} cy={r} r={r - 0.5} fill={rim} />
      {/* Rim top-edge highlight */}
      <ellipse cx={r * 0.82} cy={r * 0.72} rx={r * 0.45} ry={r * 0.22} fill="rgba(255,255,255,0.15)" />
      {/* Rim outer stroke */}
      <circle cx={r} cy={r} r={r - 0.5} fill="none" stroke="rgba(0,0,0,0.42)" strokeWidth="0.75" />
      {/* 8 edge inserts */}
      {Array.from({ length: 8 }, (_, i) => {
        const angle = (i * Math.PI / 4) - Math.PI / 2;
        const cx = r + Math.cos(angle) * insertR;
        const cy = r + Math.sin(angle) * insertR;
        return (
          <ellipse
            key={i}
            cx={cx} cy={cy}
            rx={iw / 2} ry={ih / 2}
            fill={ins}
            opacity={0.9}
            transform={`rotate(${i * 45}, ${cx}, ${cy})`}
          />
        );
      })}
      {/* Center face — warm ivory */}
      <circle cx={r} cy={r} r={innerR} fill="#f2e8d4" />
      {/* Center face fine ring */}
      <circle cx={r} cy={r} r={innerR} fill="none" stroke="rgba(0,0,0,0.12)" strokeWidth="0.6" />
      {/* Inner decorative ring */}
      <circle cx={r} cy={r} r={innerR * 0.72} fill="none" stroke="rgba(0,0,0,0.08)" strokeWidth="0.5" />
      {/* Face sheen */}
      <ellipse cx={r * 0.76} cy={r * 0.68} rx={innerR * 0.4} ry={innerR * 0.24} fill="rgba(255,255,255,0.22)" />
    </svg>
  );
}

// ChipStack: a vertical stack of clay chips + formatted amount label.
// size: 'sm' (strips) | 'md' (pot on table) | 'lg' (idle screen)
export default function ChipStack({ amount, size = 'md' }) {
  const chipPx = { sm: 13, md: 18, lg: 22 }[size] ?? 18;
  const step   = Math.max(2, Math.floor(chipPx * 0.24));
  const textSz = { sm: 9, md: 10, lg: 11 }[size] ?? 10;

  const groups = chipsFor(amount);
  const chips = groups.flatMap(g => Array(g.count).fill({ rim: g.rim, ins: g.ins }));
  const stackH = chipPx + (chips.length - 1) * step;

  // Track previous chip count so only newly added chips get the drop-in animation.
  // Updated synchronously during render so the correct value is used each time.
  const prevCountRef = useRef(0);
  const prevCount = prevCountRef.current;
  prevCountRef.current = chips.length;
  const newChipCount = Math.max(0, chips.length - prevCount);
  const firstNewIdx = chips.length - newChipCount;

  if (!chips.length) return (
    <span style={{ fontSize: textSz, fontFamily: 'monospace', fontWeight: 700, color: '#facc15' }}>
      {fmt(amount)}
    </span>
  );

  return (
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 2 }}>
      <div style={{ position: 'relative', width: chipPx, height: stackH }}>
        {chips.map((c, i) => {
          const isNew = newChipCount > 0 && i >= firstNewIdx;
          // Stagger each new chip: bottom-most new chip lands first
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
    </div>
  );
}
