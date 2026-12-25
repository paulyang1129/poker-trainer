// How the item shop's items look (rules and prices: engine/cosmetics.js).
// Frames are a ring drawn round an avatar, table items a small picture that
// sits on the felt beside your seat, titles a short gold line under a name.
// All the art is drawn here in SVG, original to this app.

const svgBox = { width: '100%', height: '100%', display: 'block' };

// Ring colors for each frame: the ring's fill and an optional glow.
export const FRAME_LOOKS = {
  'frame-bronze':    { ring: 'linear-gradient(135deg, #fcd9b8, #b45309 40%, #f4a460 60%, #7c2d12)' },
  'frame-rose-gold': { ring: 'linear-gradient(135deg, #ffe4e6, #d68a8f 38%, #fbcfe8 58%, #a85a66)', glow: 'rgba(244,114,182,0.35)' },
  'frame-amethyst':  { ring: 'linear-gradient(135deg, #e9d5ff, #7e22ce 40%, #c084fc 60%, #581c87)', glow: 'rgba(168,85,247,0.5)' },
  'frame-obsidian':  { ring: 'linear-gradient(135deg, #9ca3af, #0a0a0a 40%, #4b5563 60%, #000000)', glow: 'rgba(148,163,184,0.35)' },
  'frame-inferno':   { ring: 'conic-gradient(#fde047, #f97316, #dc2626, #f97316, #fde047)', glow: 'rgba(249,115,22,0.7)' },
  'frame-aurora':    { ring: 'conic-gradient(#34d399, #22d3ee, #818cf8, #e879f9, #34d399)', glow: 'rgba(52,211,153,0.6)' },
  'frame-cosmic':    { ring: 'conic-gradient(#312e81, #7c3aed, #f0abfc, #38bdf8, #312e81, #a78bfa, #312e81)', glow: 'rgba(167,139,250,0.75)' },
  'frame-silver':   { ring: 'linear-gradient(135deg, #f8fafc, #94a3b8 40%, #e2e8f0 60%, #64748b)' },
  'frame-gold':     { ring: 'linear-gradient(135deg, #fde68a, #d97706 40%, #fef3c7 60%, #b45309)', glow: 'rgba(245,158,11,0.45)' },
  'frame-ruby':     { ring: 'linear-gradient(135deg, #fecdd3, #be123c 40%, #fb7185 60%, #881337)', glow: 'rgba(225,29,72,0.5)' },
  'frame-emerald':  { ring: 'linear-gradient(135deg, #a7f3d0, #047857 40%, #34d399 60%, #064e3b)', glow: 'rgba(16,185,129,0.5)' },
  'frame-sapphire': { ring: 'linear-gradient(135deg, #bfdbfe, #1d4ed8 40%, #60a5fa 60%, #1e3a8a)', glow: 'rgba(59,130,246,0.55)' },
  'frame-neon':     { ring: 'conic-gradient(#f0abfc, #22d3ee, #a3e635, #facc15, #f0abfc)', glow: 'rgba(34,211,238,0.75)' },
  'frame-diamond':  { ring: 'conic-gradient(#ffffff, #bae6fd, #e9d5ff, #ffffff, #a5f3fc, #fbcfe8, #ffffff)', glow: 'rgba(255,255,255,0.7)' },
};

const ART = {
  'table-coffee': (
    <svg viewBox="0 0 32 32" style={svgBox}>
      <path d="M11 4 Q9 7 11 9 M15 3 Q13 6 15 9" stroke="#e5e7eb" strokeWidth="1.4" fill="none" strokeLinecap="round" opacity="0.8" />
      <path d="M22 15 h2.5 a3.5 3.5 0 0 1 0 7 H21" stroke="#f5f5f4" strokeWidth="2.2" fill="none" />
      <path d="M6 11 h17 v11 a6 6 0 0 1 -6 6 h-5 a6 6 0 0 1 -6 -6 Z" fill="#f5f5f4" />
      <path d="M7.5 12.5 h14 v2 h-14 Z" fill="#78350f" />
      <path d="M8 19 h13" stroke="#e03030" strokeWidth="1.6" />
    </svg>
  ),
  'table-lemonade': (
    <svg viewBox="0 0 32 32" style={svgBox}>
      <path d="M19 2 L16 14" stroke="#f472b6" strokeWidth="1.8" strokeLinecap="round" />
      <path d="M8 9 h16 l-2 19 a2 2 0 0 1 -2 2 h-8 a2 2 0 0 1 -2 -2 Z" fill="rgba(255,255,255,0.35)" stroke="#e5e7eb" strokeWidth="1" />
      <path d="M8.6 14 h14.8 l-1.4 14 a2 2 0 0 1 -2 1.6 h-8 a2 2 0 0 1 -2 -1.6 Z" fill="#fde047" />
      <circle cx="23" cy="10" r="4.5" fill="#facc15" stroke="#a16207" strokeWidth="1" />
      <path d="M23 6 v8 M19.5 10 h7 M20.5 7.5 l5 5 M25.5 7.5 l-5 5" stroke="#a16207" strokeWidth="0.6" />
      <rect x="12" y="18" width="4" height="4" rx="0.8" fill="rgba(255,255,255,0.7)" />
    </svg>
  ),
  'table-coin': (
    <svg viewBox="0 0 32 32" style={svgBox}>
      <circle cx="16" cy="16" r="13" fill="#f59e0b" stroke="#92400e" strokeWidth="1.5" />
      <circle cx="16" cy="16" r="9.5" fill="none" stroke="#fde68a" strokeWidth="1.2" />
      <path d="M16 8.5 l2.2 4.6 5 0.6 -3.7 3.4 1 5 -4.5 -2.5 -4.5 2.5 1 -5 -3.7 -3.4 5 -0.6 Z" fill="#fef3c7" />
    </svg>
  ),
  'table-dice': (
    <svg viewBox="0 0 32 32" style={svgBox}>
      <rect x="2.5" y="9" width="14" height="14" rx="3" fill="#f8fafc" stroke="#475569" strokeWidth="1" transform="rotate(-12 9.5 16)" />
      <rect x="14.5" y="12" width="14" height="14" rx="3" fill="#e03030" stroke="#7f1d1d" strokeWidth="1" transform="rotate(10 21.5 19)" />
      <g transform="rotate(-12 9.5 16)" fill="#111827">
        <circle cx="6.5" cy="12.5" r="1.3" /><circle cx="9.5" cy="16" r="1.3" /><circle cx="12.5" cy="19.5" r="1.3" />
      </g>
      <g transform="rotate(10 21.5 19)" fill="#fff">
        <circle cx="18" cy="15.5" r="1.3" /><circle cx="25" cy="15.5" r="1.3" /><circle cx="18" cy="22.5" r="1.3" /><circle cx="25" cy="22.5" r="1.3" />
      </g>
    </svg>
  ),
  'table-clover': (
    <svg viewBox="0 0 32 32" style={svgBox}>
      <path d="M16 17 Q19 24 17 30" stroke="#15803d" strokeWidth="2" fill="none" strokeLinecap="round" />
      <g fill="#22c55e" stroke="#14532d" strokeWidth="0.8">
        <path d="M16 15 C10 15 7 9 11 7 C13 6 15 8 16 10 C17 8 19 6 21 7 C25 9 22 15 16 15 Z" transform="rotate(0 16 15)" />
        <path d="M16 15 C10 15 7 9 11 7 C13 6 15 8 16 10 C17 8 19 6 21 7 C25 9 22 15 16 15 Z" transform="rotate(90 16 15)" />
        <path d="M16 15 C10 15 7 9 11 7 C13 6 15 8 16 10 C17 8 19 6 21 7 C25 9 22 15 16 15 Z" transform="rotate(180 16 15)" />
        <path d="M16 15 C10 15 7 9 11 7 C13 6 15 8 16 10 C17 8 19 6 21 7 C25 9 22 15 16 15 Z" transform="rotate(270 16 15)" />
      </g>
      <circle cx="16" cy="15" r="1.6" fill="#86efac" />
    </svg>
  ),
  'table-cocktail': (
    <svg viewBox="0 0 32 32" style={svgBox}>
      <path d="M4 5 h24 L16 18 Z" fill="rgba(255,255,255,0.3)" stroke="#e5e7eb" strokeWidth="1" />
      <path d="M7.5 8.5 h17 L16 17.5 Z" fill="#fb7185" />
      <path d="M16 18 V27 M10 29 h12" stroke="#e5e7eb" strokeWidth="1.8" strokeLinecap="round" />
      <path d="M12 3 L20 12" stroke="#a16207" strokeWidth="1" />
      <circle cx="18.5" cy="10.5" r="2.2" fill="#65a30d" stroke="#365314" strokeWidth="0.6" />
    </svg>
  ),
  'table-gold-chip': (
    <svg viewBox="0 0 32 32" style={svgBox}>
      <circle cx="16" cy="16" r="13.5" fill="#d97706" stroke="#78350f" strokeWidth="1" />
      <circle cx="16" cy="16" r="13.5" fill="none" stroke="#fef3c7" strokeWidth="3.4" strokeDasharray="5 5.6" />
      <circle cx="16" cy="16" r="8.5" fill="#fbbf24" stroke="#92400e" strokeWidth="1" />
      <path d="M16 10.5 C13 13.5 11 15 11 17.3 C11 19 12.6 20 14 19.4 L13 22 H19 L18 19.4 C19.4 20 21 19 21 17.3 C21 15 19 13.5 16 10.5 Z" fill="#78350f" />
    </svg>
  ),
  'table-trophy': (
    <svg viewBox="0 0 32 32" style={svgBox}>
      <path d="M9 7 H4 v3 a6 6 0 0 0 6 6 M23 7 h5 v3 a6 6 0 0 1 -6 6" stroke="#f59e0b" strokeWidth="2" fill="none" />
      <path d="M8 4 h16 v6 a8 8 0 0 1 -16 0 Z" fill="#fbbf24" stroke="#92400e" strokeWidth="1" />
      <path d="M14 18 h4 v4 h-4 Z" fill="#d97706" />
      <rect x="9" y="22" width="14" height="6" rx="1.5" fill="#78350f" />
      <rect x="12" y="24" width="8" height="2" rx="0.5" fill="#fde68a" />
      <path d="M12 7 v4" stroke="#fef3c7" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  ),
  'table-crown': (
    <svg viewBox="0 0 32 32" style={svgBox}>
      <path d="M4 11 L10 17 L16 6 L22 17 L28 11 L25.5 25 H6.5 Z" fill="#facc15" stroke="#92400e" strokeWidth="1.2" strokeLinejoin="round" />
      <rect x="6.5" y="24" width="19" height="4" rx="1" fill="#eab308" stroke="#92400e" strokeWidth="1" />
      <circle cx="16" cy="18" r="2.2" fill="#e03030" /><circle cx="10.5" cy="21" r="1.5" fill="#3b82f6" /><circle cx="21.5" cy="21" r="1.5" fill="#22c55e" />
      <circle cx="4" cy="11" r="1.6" fill="#fef3c7" /><circle cx="16" cy="6" r="1.6" fill="#fef3c7" /><circle cx="28" cy="11" r="1.6" fill="#fef3c7" />
    </svg>
  ),
  'table-tea': (
    <svg viewBox="0 0 32 32" style={svgBox}>
      <ellipse cx="15" cy="28.5" rx="11" ry="2" fill="#e7e5e4" />
      <path d="M23 14 h2 a3 3 0 0 1 0 6 h-2.5" stroke="#fafaf9" strokeWidth="2" fill="none" />
      <path d="M7 11 h16 v11 a6 6 0 0 1 -6 6 h-4 a6 6 0 0 1 -6 -6 Z" fill="#fafaf9" />
      <path d="M8.5 12.5 h13 v2 h-13 Z" fill="#65a30d" />
      <path d="M13 12.5 L17.5 4.5" stroke="#d6d3d1" strokeWidth="0.8" />
      <rect x="16.3" y="1.6" width="4.4" height="4.4" rx="0.6" fill="#84cc16" stroke="#3f6212" strokeWidth="0.6" transform="rotate(18 18.5 3.8)" />
    </svg>
  ),
  'table-cupcake': (
    <svg viewBox="0 0 32 32" style={svgBox}>
      <path d="M8 17 h16 l-2.5 12 h-11 Z" fill="#f472b6" stroke="#9d174d" strokeWidth="0.8" />
      <path d="M11.5 17 l1 12 M16 17 v12 M20.5 17 l-1 12" stroke="#fbcfe8" strokeWidth="1" />
      <path d="M6.5 17.5 C5 13.5 9.5 12.5 10.5 10.5 C12 7.5 20 7.5 21.5 10.5 C22.5 12.5 27 13.5 25.5 17.5 Z" fill="#fef3c7" stroke="#d6d3d1" strokeWidth="0.8" />
      <path d="M10 14.5 Q16 12.5 22 14.5" stroke="#fde68a" strokeWidth="1.2" fill="none" />
      <path d="M10.5 12 l1.5 -0.6 M19.5 11.2 l1.3 0.8 M14 15.6 l1.4 0.3 M22 15.8 l1 -0.9" stroke="#3b82f6" strokeWidth="1" strokeLinecap="round" />
      <path d="M13 10.8 l1.3 -0.8 M17.5 14.4 l1.4 0.2 M8.6 15.8 l1.2 0.6" stroke="#22c55e" strokeWidth="1" strokeLinecap="round" />
      <path d="M16 5 Q16.8 2.2 19.6 1.8" stroke="#15803d" strokeWidth="1" fill="none" />
      <circle cx="16" cy="7.2" r="2.6" fill="#dc2626" stroke="#7f1d1d" strokeWidth="0.6" />
    </svg>
  ),
  'table-shades': (
    <svg viewBox="0 0 32 32" style={svgBox}>
      <g transform="translate(0 3)">
        <path d="M2 11.5 L5 10.5 M30 11.5 L27 10.5" stroke="#facc15" strokeWidth="1.6" strokeLinecap="round" />
        <path d="M4.5 10.5 h9 v4 a4.5 4.5 0 0 1 -9 0 Z" fill="#111827" stroke="#facc15" strokeWidth="1.1" />
        <path d="M18.5 10.5 h9 v4 a4.5 4.5 0 0 1 -9 0 Z" fill="#111827" stroke="#facc15" strokeWidth="1.1" />
        <path d="M13.5 11.5 Q16 10 18.5 11.5" stroke="#facc15" strokeWidth="1.3" fill="none" />
        <path d="M6.5 13 l3 -1.2 M20.5 13 l3 -1.2" stroke="rgba(255,255,255,0.65)" strokeWidth="1" strokeLinecap="round" />
      </g>
    </svg>
  ),
  'table-horseshoe': (
    <svg viewBox="0 0 32 32" style={svgBox}>
      <g transform="translate(0 2)">
        <path d="M8 4 V14 a8 8 0 0 0 16 0 V4" stroke="#b45309" strokeWidth="5.5" fill="none" strokeLinecap="round" />
        <path d="M8 4 V14 a8 8 0 0 0 16 0 V4" stroke="#fcd34d" strokeWidth="2.4" fill="none" strokeLinecap="round" />
        <g fill="#78350f"><circle cx="8" cy="8" r="0.9" /><circle cx="8" cy="14" r="0.9" /><circle cx="24" cy="8" r="0.9" /><circle cx="24" cy="14" r="0.9" /><circle cx="12" cy="20" r="0.9" /><circle cx="20" cy="20" r="0.9" /></g>
      </g>
    </svg>
  ),
  'table-headphones': (
    <svg viewBox="0 0 32 32" style={svgBox}>
      <path d="M6.5 19 V15 a9.5 9.5 0 0 1 19 0 V19" stroke="#d1d5db" strokeWidth="2.6" fill="none" />
      <rect x="3" y="16" width="7.5" height="11.5" rx="3.2" fill="#ef4444" stroke="#7f1d1d" strokeWidth="1" />
      <rect x="21.5" y="16" width="7.5" height="11.5" rx="3.2" fill="#ef4444" stroke="#7f1d1d" strokeWidth="1" />
      <rect x="5" y="18.5" width="2.2" height="6.5" rx="1.1" fill="#fca5a5" />
      <rect x="23.5" y="18.5" width="2.2" height="6.5" rx="1.1" fill="#fca5a5" />
    </svg>
  ),
  'table-rose': (
    <svg viewBox="0 0 32 32" style={svgBox}>
      <path d="M16 15 Q15 22 17 30" stroke="#15803d" strokeWidth="1.8" fill="none" strokeLinecap="round" />
      <path d="M16.4 22.5 C19.5 19.5 24.5 20 24.5 20 C22.5 24 18.5 24.5 16.4 22.5 Z" fill="#22c55e" stroke="#14532d" strokeWidth="0.6" />
      <circle cx="16" cy="10" r="7" fill="#dc2626" stroke="#7f1d1d" strokeWidth="1" />
      <path d="M12.2 10.2 C12 6.2 20 6 20 10 C20 13.2 13.4 13.4 14 9.6 C14.6 7.6 17.8 8 17.4 10" stroke="#7f1d1d" strokeWidth="1" fill="none" strokeLinecap="round" />
      <path d="M9.6 12.4 C10.6 16.6 21.4 16.6 22.4 12.4" stroke="#991b1b" strokeWidth="1" fill="none" />
    </svg>
  ),
  'table-diamond': (
    <svg viewBox="0 0 32 32" style={svgBox}>
      <path d="M4.5 12 L10 5 H22 L27.5 12 L16 28 Z" fill="#a5f3fc" stroke="#0e7490" strokeWidth="1" strokeLinejoin="round" />
      <path d="M10 5 L13 12 L4.5 12 Z" fill="#ecfeff" />
      <path d="M22 5 L19 12 L27.5 12 Z" fill="#67e8f9" />
      <path d="M4.5 12 H27.5 M10 5 L13 12 L16 5 L19 12 L22 5 M13 12 L16 28 L19 12" stroke="#0e7490" strokeWidth="0.8" fill="none" strokeLinejoin="round" />
      <path d="M7.5 9.5 l2 -2.4" stroke="#fff" strokeWidth="1.1" strokeLinecap="round" />
    </svg>
  ),
  'table-gold-bars': (
    <svg viewBox="0 0 32 32" style={svgBox}>
      <g stroke="#92400e" strokeWidth="1" strokeLinejoin="round">
        <path d="M2 28 L5 21 H15 L18 28 Z" fill="#f59e0b" />
        <path d="M14 28 L17 21 H27 L30 28 Z" fill="#f59e0b" />
        <path d="M8 21 L11 14 H21 L24 21 Z" fill="#fbbf24" />
      </g>
      <path d="M6 22.5 H14 M18 22.5 H26 M12 15.5 H20" stroke="#fef3c7" strokeWidth="1" strokeLinecap="round" />
    </svg>
  ),
  'table-dragon-egg': (
    <svg viewBox="0 0 32 32" style={svgBox}>
      <ellipse cx="16" cy="29" rx="9.5" ry="2" fill="#78350f" />
      <path d="M16 4 C22 4 25.5 13.5 25.5 19 C25.5 25 21.5 29 16 29 C10.5 29 6.5 25 6.5 19 C6.5 13.5 10 4 16 4 Z" fill="#7c3aed" stroke="#2e1065" strokeWidth="1" />
      <path d="M10 12 q1.5 1.6 3 0 q1.5 1.6 3 0 q1.5 1.6 3 0 q1.5 1.6 3 0" stroke="#c4b5fd" strokeWidth="0.9" fill="none" />
      <path d="M8 17 q2 2 4 0 q2 2 4 0 q2 2 4 0 q2 2 4 0" stroke="#c4b5fd" strokeWidth="0.9" fill="none" />
      <path d="M7.5 22 q2.1 2 4.2 0 q2.1 2 4.2 0 q2.1 2 4.2 0 q2.1 2 4.2 0" stroke="#c4b5fd" strokeWidth="0.9" fill="none" />
      <path d="M12 7.5 C11 9 10.5 10.5 10.2 12" stroke="#ede9fe" strokeWidth="1.3" fill="none" strokeLinecap="round" />
      <path d="M17 14 l1.4 3 -1 2.4 1.6 2.6" stroke="#fbbf24" strokeWidth="0.9" fill="none" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  ),
};

// A table item's picture, size px square.
export function TableItemArt({ itemId, size = 24 }) {
  const art = ART[itemId];
  if (!art) return null;
  return (
    <span aria-hidden="true" style={{ display: 'inline-block', width: size, height: size, flexShrink: 0, filter: 'drop-shadow(0 1px 2px rgba(0,0,0,0.6))' }}>
      {art}
    </span>
  );
}

// A title line: small gold capitals.
export function TitleTag({ title, size = 10, testId }) {
  if (!title) return null;
  return (
    <span data-testid={testId} style={{
      display: 'inline-block', fontSize: size, fontWeight: 800, letterSpacing: '0.08em', textTransform: 'uppercase',
      color: '#fcd34d', lineHeight: 1.2, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', maxWidth: '100%',
    }}>
      {title}
    </span>
  );
}

// Card designs (the Cards kind) live in ui/cardDesigns.js (plain data, so the
// unit tests can check every face's contrast).
export { CARD_DESIGNS } from '../../ui/cardDesigns.js';

// Table felts (the Felt kind): the felt of every table you see (your screen
// only). colors: four stops of the felt's spotlight, from the middle out, like
// the standard green (ui/theme.js TABLE.backgroundImage). pattern (optional):
// a design woven into the felt, as CSS layers drawn over the spotlight; k
// scales it (1 at a table, smaller on a shop swatch). Patterns stay faint
// (white or gold at under 10%) so cards, chips and bets read cleanly on top.
const px = (n, k) => `${Math.max(1, Math.round(n * k * 10) / 10)}px`;
export const FELT_DESIGNS = {
  'felt-blue':     { colors: ['#2f6fd1', '#1d4fa3', '#123673', '#0a1f45'] },
  'felt-red':      { colors: ['#c23a3a', '#9b2323', '#6e1515', '#3f0a0a'] },
  'felt-teal':     { colors: ['#23a59a', '#157c74', '#0d5751', '#06302d'] },
  'felt-purple':   { colors: ['#7b4bc4', '#5b2f9c', '#3e1e70', '#220f40'] },
  'felt-slate':    { colors: ['#6b7686', '#4b5563', '#333b47', '#1c2129'] },
  'felt-black':    { colors: ['#3a3a3a', '#232323', '#141414', '#070707'] },
  'felt-burgundy': { colors: ['#8e2a45', '#6d1a31', '#4c1022', '#2a0812'] },
  // Thin gold pinstripes on charcoal, like a suit.
  'felt-pinstripe': {
    colors: ['#3d4250', '#2b2f3a', '#1c1f27', '#0e1015'],
    pattern: (k) => [
      { img: `repeating-linear-gradient(90deg, rgba(250,204,21,0.09) 0 ${px(1, k)}, transparent ${px(1, k)} ${px(16, k)})` },
    ],
  },
  // A diamond lattice over royal blue, with a faint stitched cross line.
  'felt-argyle': {
    colors: ['#2c5fc0', '#1d4492', '#132f68', '#0a1a3d'],
    pattern: (k) => [
      { img: `repeating-linear-gradient(45deg, rgba(255,255,255,0.07) 0 ${px(1.5, k)}, transparent ${px(1.5, k)} ${px(26, k)})` },
      { img: `repeating-linear-gradient(-45deg, rgba(255,255,255,0.07) 0 ${px(1.5, k)}, transparent ${px(1.5, k)} ${px(26, k)})` },
      { img: `repeating-linear-gradient(45deg, rgba(250,204,21,0.05) 0 ${px(1, k)}, transparent ${px(1, k)} ${px(13, k)})` },
    ],
  },
  // A tartan of crossing bands on a deep green.
  'felt-tartan': {
    colors: ['#1f7a4a', '#165c37', '#0f4027', '#072313'],
    pattern: (k) => [
      { img: `repeating-linear-gradient(0deg, rgba(220,38,38,0.12) 0 ${px(6, k)}, transparent ${px(6, k)} ${px(30, k)}, rgba(250,204,21,0.07) ${px(30, k)} ${px(32, k)}, transparent ${px(32, k)} ${px(60, k)})` },
      { img: `repeating-linear-gradient(90deg, rgba(220,38,38,0.12) 0 ${px(6, k)}, transparent ${px(6, k)} ${px(30, k)}, rgba(250,204,21,0.07) ${px(30, k)} ${px(32, k)}, transparent ${px(32, k)} ${px(60, k)})` },
    ],
  },
  // Rings spreading from the middle, like a drop in still water.
  'felt-ripple': {
    colors: ['#1fa3a6', '#147a7d', '#0d5658', '#062f31'],
    pattern: (k) => [
      { img: `repeating-radial-gradient(ellipse at 50% 50%, rgba(255,255,255,0.07) 0 ${px(1.5, k)}, transparent ${px(1.5, k)} ${px(22, k)})` },
    ],
  },
  // Gold rays from the middle of the table on purple.
  'felt-sunburst': {
    colors: ['#8a4fd0', '#6431a8', '#44207a', '#25104a'],
    pattern: () => [
      { img: 'repeating-conic-gradient(from 0deg at 50% 50%, rgba(250,204,21,0.07) 0deg 5deg, transparent 5deg 15deg)' },
    ],
  },
  // A night sky: two soft nebulas and a scatter of small stars.
  'felt-galaxy': {
    colors: ['#24305e', '#18204a', '#0f1433', '#06081b'],
    pattern: (k) => [
      { img: 'radial-gradient(ellipse 30% 40% at 22% 30%, rgba(217,70,239,0.22), transparent 70%)' },
      { img: 'radial-gradient(ellipse 35% 45% at 80% 70%, rgba(56,189,248,0.2), transparent 70%)' },
      { img: `radial-gradient(circle at 20% 30%, rgba(255,255,255,0.55) 0 ${px(0.9, k)}, transparent ${px(1.4, k)})`, size: `${px(53, k)} ${px(47, k)}` },
      { img: `radial-gradient(circle at 70% 60%, rgba(255,255,255,0.4) 0 ${px(0.7, k)}, transparent ${px(1.2, k)})`, size: `${px(37, k)} ${px(41, k)}` },
      { img: `radial-gradient(circle at 45% 85%, rgba(254,240,138,0.45) 0 ${px(0.8, k)}, transparent ${px(1.3, k)})`, size: `${px(71, k)} ${px(63, k)}` },
    ],
  },
  // Scenes in the style of Galaxy (Paul asked Dec 25 for more like it, each its
  // own): soft glows of color and a scatter of small lights, kept dark in the
  // middle where the board and the pot sit.
  'felt-northern-lights': {
    colors: ['#123a4a', '#0c2a38', '#081c27', '#030d14'],
    pattern: (k) => [
      { img: 'radial-gradient(ellipse 70% 16% at 35% 22%, rgba(52,211,153,0.28), transparent 70%)' },
      { img: 'radial-gradient(ellipse 60% 14% at 65% 30%, rgba(34,211,238,0.22), transparent 70%)' },
      { img: 'radial-gradient(ellipse 55% 12% at 30% 78%, rgba(168,85,247,0.18), transparent 70%)' },
      { img: `radial-gradient(circle at 30% 40%, rgba(255,255,255,0.5) 0 ${px(0.8, k)}, transparent ${px(1.3, k)})`, size: `${px(47, k)} ${px(53, k)}` },
      { img: `radial-gradient(circle at 70% 20%, rgba(209,250,229,0.4) 0 ${px(0.7, k)}, transparent ${px(1.2, k)})`, size: `${px(61, k)} ${px(43, k)}` },
    ],
  },
  'felt-deep-sea': {
    colors: ['#0f4c75', '#0a3a5c', '#062742', '#021424'],
    pattern: (k) => [
      { img: 'radial-gradient(ellipse 60% 30% at 50% 0%, rgba(125,211,252,0.3), transparent 75%)' },
      { img: 'radial-gradient(ellipse 30% 25% at 15% 75%, rgba(45,212,191,0.18), transparent 70%)' },
      { img: 'radial-gradient(ellipse 28% 22% at 85% 65%, rgba(56,189,248,0.16), transparent 70%)' },
      { img: `radial-gradient(circle at 50% 50%, transparent 0 ${px(1.6, k)}, rgba(186,230,253,0.35) ${px(1.7, k)} ${px(2.4, k)}, transparent ${px(2.5, k)})`, size: `${px(67, k)} ${px(59, k)}` },
      { img: `radial-gradient(circle at 30% 70%, transparent 0 ${px(1, k)}, rgba(186,230,253,0.3) ${px(1.1, k)} ${px(1.6, k)}, transparent ${px(1.7, k)})`, size: `${px(41, k)} ${px(47, k)}` },
    ],
  },
  'felt-lava': {
    colors: ['#3a1410', '#2a0d0a', '#1c0806', '#0d0303'],
    pattern: (k) => [
      { img: 'radial-gradient(ellipse 28% 22% at 12% 25%, rgba(249,115,22,0.35), transparent 70%)' },
      { img: 'radial-gradient(ellipse 30% 24% at 88% 72%, rgba(239,68,68,0.32), transparent 70%)' },
      { img: 'radial-gradient(ellipse 22% 18% at 78% 18%, rgba(251,146,60,0.25), transparent 70%)' },
      { img: 'radial-gradient(ellipse 24% 18% at 22% 85%, rgba(234,88,12,0.28), transparent 70%)' },
      { img: `radial-gradient(circle at 40% 40%, rgba(253,186,116,0.55) 0 ${px(0.9, k)}, transparent ${px(1.5, k)})`, size: `${px(43, k)} ${px(57, k)}` },
    ],
  },
  'felt-rose-nebula': {
    colors: ['#3b1640', '#2b0f30', '#1c0920', '#0d0410'],
    pattern: (k) => [
      { img: 'radial-gradient(ellipse 45% 35% at 70% 30%, rgba(244,114,182,0.3), transparent 70%)' },
      { img: 'radial-gradient(ellipse 35% 30% at 25% 70%, rgba(192,132,252,0.28), transparent 70%)' },
      { img: 'radial-gradient(ellipse 20% 15% at 50% 50%, rgba(251,207,232,0.1), transparent 70%)' },
      { img: `radial-gradient(circle at 25% 25%, rgba(255,255,255,0.6) 0 ${px(0.7, k)}, transparent ${px(1.2, k)})`, size: `${px(29, k)} ${px(31, k)}` },
      { img: `radial-gradient(circle at 60% 80%, rgba(251,207,232,0.5) 0 ${px(1, k)}, transparent ${px(1.6, k)})`, size: `${px(73, k)} ${px(67, k)}` },
    ],
  },
  'felt-fireflies': {
    colors: ['#173d26', '#10301d', '#0a2114', '#04120a'],
    pattern: (k) => [
      { img: 'radial-gradient(ellipse 50% 40% at 50% 110%, rgba(21,128,61,0.35), transparent 75%)' },
      { img: `radial-gradient(circle at 30% 40%, rgba(253,224,71,0.85) 0 ${px(1.2, k)}, rgba(253,224,71,0.18) ${px(2, k)}, transparent ${px(5, k)})`, size: `${px(83, k)} ${px(71, k)}` },
      { img: `radial-gradient(circle at 70% 65%, rgba(190,242,100,0.75) 0 ${px(1, k)}, rgba(190,242,100,0.15) ${px(1.8, k)}, transparent ${px(4.5, k)})`, size: `${px(59, k)} ${px(97, k)}` },
      { img: `radial-gradient(circle at 15% 85%, rgba(253,230,138,0.6) 0 ${px(0.8, k)}, transparent ${px(3, k)})`, size: `${px(47, k)} ${px(53, k)}` },
    ],
  },
  'felt-frost': {
    colors: ['#3a5f80', '#2b4a68', '#1d354d', '#0f1f30'],
    pattern: (k) => [
      { img: 'radial-gradient(ellipse 35% 40% at 0% 0%, rgba(224,242,254,0.3), transparent 70%)' },
      { img: 'radial-gradient(ellipse 35% 40% at 100% 100%, rgba(224,242,254,0.26), transparent 70%)' },
      { img: 'radial-gradient(ellipse 25% 30% at 100% 0%, rgba(186,230,253,0.18), transparent 70%)' },
      { img: `radial-gradient(circle at 50% 50%, rgba(255,255,255,0.65) 0 ${px(0.8, k)}, transparent ${px(1.3, k)})`, size: `${px(37, k)} ${px(41, k)}` },
      { img: `radial-gradient(circle at 20% 70%, rgba(224,242,254,0.45) 0 ${px(1.1, k)}, transparent ${px(1.7, k)})`, size: `${px(79, k)} ${px(61, k)}` },
    ],
  },
  'felt-twilight': {
    colors: ['#3b2a5c', '#2c1f47', '#1e1533', '#0f0a1c'],
    pattern: (k) => [
      { img: 'radial-gradient(ellipse 80% 35% at 50% 105%, rgba(251,146,60,0.4), transparent 70%)' },
      { img: 'radial-gradient(ellipse 60% 25% at 50% 100%, rgba(244,63,94,0.3), transparent 70%)' },
      { img: `radial-gradient(circle at 30% 30%, rgba(255,255,255,0.6) 0 ${px(0.7, k)}, transparent ${px(1.2, k)})`, size: `${px(41, k)} ${px(37, k)}` },
      { img: `radial-gradient(circle at 70% 15%, rgba(254,240,138,0.5) 0 ${px(0.9, k)}, transparent ${px(1.4, k)})`, size: `${px(67, k)} ${px(53, k)}` },
    ],
  },
};
const STANDARD_FELT = ['#2a8a52', '#186b3a', '#0d4d28', '#072c17'];
const WEAVE = 'repeating-linear-gradient(45deg,rgba(0,0,0,0.022) 0px,rgba(0,0,0,0.022) 1px,transparent 1px,transparent 10px)';

// The felt's style for a table ({ backgroundImage, backgroundSize }): the
// pattern's layers on top of the spotlight. The standard green when id is not
// a felt. k: the pattern's scale.
export function feltStyle(id, k = 1) {
  const felt = FELT_DESIGNS[id];
  const [a, b, c, d] = felt?.colors || STANDARD_FELT;
  const layers = [
    ...(felt?.pattern ? felt.pattern(k) : []),
    { img: `radial-gradient(ellipse at 50% 35%, ${a} 0%, ${b} 38%, ${c} 68%, ${d} 100%)` },
    { img: WEAVE },
  ];
  const style = { backgroundImage: layers.map(l => l.img).join(', ') };
  if (layers.some(l => l.size)) style.backgroundSize = layers.map(l => l.size || 'auto').join(', ');
  return style;
}

// Just the backgroundImage (for callers that need one string).
export const feltBackground = (id) => feltStyle(id).backgroundImage;

export const isPatternedFelt = (id) => !!FELT_DESIGNS[id]?.pattern;

// A panel tinted like a felt (the shop preview, a player's card).
export function feltPanel(id) {
  const [, b, , d] = FELT_DESIGNS[id]?.colors || ['', '#1d6b40', '', '#0e3d25'];
  return `linear-gradient(160deg, ${b}, ${d})`;
}

// A felt's swatch on its shop row: a small table with its wooden rail, the
// pattern drawn smaller so it reads at that size.
export function FeltSwatch({ feltId, width = 46, height = 30 }) {
  return (
    <span aria-hidden="true" data-felt-swatch={feltId} style={{
      display: 'inline-block', width, height, flexShrink: 0, borderRadius: height / 2, boxSizing: 'border-box',
      border: '3px solid #2a0f05', boxShadow: '0 0 0 1px rgba(100,42,8,0.6), 0 2px 6px rgba(0,0,0,0.6)',
      ...feltStyle(feltId, 0.45),
    }} />
  );
}
