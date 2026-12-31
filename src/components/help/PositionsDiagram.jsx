// Six seats round a small table, labelled with their positions, the button's
// dealer disc beside BTN. Drawn as SVG in the lobby colours.
const SEATS = [
  { id: 'BTN', x: 150, y: 150 },
  { id: 'SB', x: 50, y: 118 },
  { id: 'BB', x: 50, y: 42 },
  { id: 'UTG', x: 150, y: 10 },
  { id: 'HJ', x: 250, y: 42 },
  { id: 'CO', x: 250, y: 118 },
];

export default function PositionsDiagram() {
  return (
    <svg viewBox="0 0 300 170" width="100%" style={{ maxWidth: 320 }} role="img"
      aria-label="Six seats round a table: button, small blind, big blind, under the gun, hijack and cutoff, clockwise from the button">
      <ellipse cx="150" cy="80" rx="100" ry="52" fill="#0f3d24" stroke="var(--lobby-line)" strokeWidth="6" />
      <circle cx="176" cy="122" r="8" fill="#fff" /><text x="176" y="125.5" textAnchor="middle" fontSize="9" fontWeight="800" fill="#111">D</text>
      {SEATS.map(s => (
        <g key={s.id}>
          <rect x={s.x - 22} y={s.y - 10} width="44" height="20" rx="10" fill="var(--lobby-panel-hi)" stroke="var(--lobby-red)" />
          <text x={s.x} y={s.y + 4} textAnchor="middle" fontSize="11" fontWeight="700" fill="#fff">{s.id}</text>
        </g>
      ))}
    </svg>
  );
}
