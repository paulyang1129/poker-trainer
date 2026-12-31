// Results over time (second gap review #6): the running total of big blinds won
// over your Bots and Friends hands, with an all-in EV line beside it (dashed:
// what heads-up all-ins before the river were worth by your equity, instead of
// how the cards fell). Series colors are the dataviz default palette's dark
// slots 1 and 2 (validated). Hover or touch shows the hand and both totals; the
// numbers are also written under the graph. Rules: engine/results.js.
import { useEffect, useMemo, useRef, useState } from 'react';
import { loadResults } from '../../platform/storage';
import { resultSeries } from '../../engine/results.js';

const WON = '#338ced';
const EV = '#e76624';
const W = 320, H = 140, PAD = { l: 34, r: 8, t: 10, b: 18 };
const bb = (x) => `${x > 0 ? '+' : x < 0 ? '−' : ''}${Math.abs(x).toLocaleString('en-US', { maximumFractionDigits: 1 })} BB`;

export default function ResultsGraph({ mode = 'all' }) {
  const [list, setList] = useState(() => loadResults());
  useEffect(() => {
    const on = () => setList(loadResults());
    window.addEventListener('poker-results-changed', on);
    return () => window.removeEventListener('poker-results-changed', on);
  }, []);
  const s = useMemo(() => resultSeries(list, mode === 'trainer' ? 'none' : mode), [list, mode]);
  const [hover, setHover] = useState(null);
  const svgRef = useRef(null);
  if (mode === 'trainer') return null;
  if (s.hands < 2) {
    return (
      <p data-testid="results-graph-empty" style={{ fontSize: 11, color: 'var(--lobby-muted)', textAlign: 'center', padding: '8px 0' }}>
        Your results graph starts after two Bots or Friends hands.
      </p>
    );
  }
  const all = [...s.won, ...s.ev];
  let lo = Math.min(0, ...all), hi = Math.max(0, ...all);
  if (hi - lo < 1) { hi += 1; lo -= 1; }
  const n = s.won.length - 1;
  const x = (i) => PAD.l + (i / n) * (W - PAD.l - PAD.r);
  const y = (v) => PAD.t + ((hi - v) / (hi - lo)) * (H - PAD.t - PAD.b);
  const path = (pts) => pts.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join('');
  const onMove = (e) => {
    const r = svgRef.current?.getBoundingClientRect();
    if (!r) return;
    const px = ((e.clientX - r.left) / r.width) * W;
    setHover(Math.max(0, Math.min(n, Math.round(((px - PAD.l) / (W - PAD.l - PAD.r)) * n))));
  };
  const h = hover ?? n;
  return (
    <figure data-testid="results-graph" style={{ margin: '10px 0 4px' }}>
      <figcaption className="flex items-center justify-between" style={{ fontSize: 11, color: 'var(--lobby-muted)', marginBottom: 4 }}>
        <span style={{ color: '#e5e7eb', fontWeight: 600 }}>Results over {s.hands.toLocaleString()} hands</span>
        <span className="flex items-center gap-3">
          <span className="flex items-center gap-1"><svg width="14" height="4" aria-hidden="true"><line x1="0" y1="2" x2="14" y2="2" stroke={WON} strokeWidth="2" /></svg>Won</span>
          <span className="flex items-center gap-1"><svg width="14" height="4" aria-hidden="true"><line x1="0" y1="2" x2="14" y2="2" stroke={EV} strokeWidth="2" strokeDasharray="4 3" /></svg>All-in EV</span>
        </span>
      </figcaption>
      <svg ref={svgRef} viewBox={`0 0 ${W} ${H}`} width="100%" role="img" style={{ display: 'block', touchAction: 'pan-y' }}
        aria-label={`Results over ${s.hands} hands: ${bb(s.net)} won, ${bb(s.evNet)} by all-in EV`}
        onPointerMove={onMove} onPointerDown={onMove} onPointerLeave={() => setHover(null)}>
        {[hi, 0, lo].filter((v, i, a) => a.indexOf(v) === i).map(v => (
          <g key={v}>
            <line x1={PAD.l} x2={W - PAD.r} y1={y(v)} y2={y(v)} stroke={v === 0 ? '#4b4b55' : '#2a2a32'} strokeWidth="1" />
            <text x={PAD.l - 4} y={y(v) + 3} textAnchor="end" fontSize="9" fill="#8b8b95">{Math.round(v).toLocaleString()}</text>
          </g>
        ))}
        <path d={path(s.ev)} fill="none" stroke={EV} strokeWidth="2" strokeDasharray="5 4" strokeLinejoin="round" data-testid="results-graph-ev" />
        <path d={path(s.won)} fill="none" stroke={WON} strokeWidth="2" strokeLinejoin="round" data-testid="results-graph-won" />
        {hover != null && <line x1={x(h)} x2={x(h)} y1={PAD.t} y2={H - PAD.b} stroke="#8b8b95" strokeWidth="1" />}
        <circle cx={x(h)} cy={y(s.won[h])} r="4" fill={WON} stroke="#1a1a1f" strokeWidth="2" />
        <circle cx={x(h)} cy={y(s.ev[h])} r="4" fill={EV} stroke="#1a1a1f" strokeWidth="2" />
        <text x={PAD.l} y={H - 4} fontSize="9" fill="#8b8b95">Hand 1</text>
        <text x={W - PAD.r} y={H - 4} fontSize="9" fill="#8b8b95" textAnchor="end">{n.toLocaleString()}</text>
      </svg>
      <p data-testid="results-graph-readout" style={{ fontSize: 11, color: '#d6d6db', marginTop: 2 }}>
        {hover != null ? `After hand ${h}: ` : ''}won <b className="tabular-nums">{bb(s.won[h])}</b> · all-in EV <b className="tabular-nums">{bb(s.ev[h])}</b>
        {hover == null && s.allIns > 0 ? <span style={{ color: 'var(--lobby-muted)' }}> · {s.allIns} all-in{s.allIns === 1 ? '' : 's'} counted by equity</span> : null}
      </p>
    </figure>
  );
}
