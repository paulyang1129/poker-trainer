// How the item shop's items look (rules and prices: engine/cosmetics.js).
// Frames are a ring drawn round an avatar, table items a small picture that
// sits on the felt beside your seat, titles a short gold line under a name.
// All the art is drawn here in SVG, original to this app.

const svgBox = { width: '100%', height: '100%', display: 'block' };

// Ring colors for each frame: the ring's fill and an optional glow.
export const FRAME_LOOKS = {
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

// Card designs (the Cards kind): how every card you see looks, back and face.
// back: fill, edge and the lattice/emblem color ('r,g,b').
// face: bg (fill), red / black (ink) or ink per suit, font, frame (an inner
// border, frameDouble for two lines), centre ('ring' | 'disc' | 'rank'; else
// the big suit alone), disc (its fill), pattern (a faint background), glow
// (the ink shines), rankScale. Every face keeps a big, high-contrast rank in
// both corners so it reads at a glance on a phone.
const SERIF = "Georgia, 'Times New Roman', serif";
const CONDENSED = "'Barlow Condensed', 'Arial Narrow', sans-serif";
const MONO = "ui-monospace, 'SFMono-Regular', Menlo, Consolas, monospace";
export const CARD_DESIGNS = {
  'cards-crimson': {
    back: { bg: 'linear-gradient(145deg, #9f1239 0%, #4c0519 100%)', edge: 'rgba(255,255,255,0.55)', line: '255,255,255' },
    face: { bg: 'linear-gradient(150deg, #fffaf2 0%, #f8ead8 100%)', red: '#b4122f', black: '#1c1917', font: SERIF, frame: 'rgba(180,18,47,0.45)', centre: 'ring' },
  },
  'cards-emerald': {
    back: { bg: 'linear-gradient(145deg, #065f46 0%, #022c22 100%)', edge: 'rgba(250,204,21,0.6)', line: '250,204,21' },
    face: { bg: 'linear-gradient(150deg, #f4fbf6 0%, #dcefe3 100%)', red: '#be123c', black: '#064e3b', font: CONDENSED, rankScale: 1.15, frame: 'rgba(161,98,7,0.55)',
      pattern: 'radial-gradient(circle at 50% 50%, rgba(6,95,70,0.08) 0, rgba(6,95,70,0.08) 30%, transparent 31%)' },
  },
  'cards-four-color': {
    back: { bg: 'linear-gradient(145deg, #334155 0%, #0f172a 100%)', edge: 'rgba(255,255,255,0.5)', line: '148,163,184' },
    face: { bg: '#ffffff', ink: { s: '#0f0f0f', h: '#d61f1f', d: '#1d4ed8', c: '#15803d' }, centre: 'disc', disc: 'rgba(15,23,42,0.06)', rankScale: 1.1 },
  },
  'cards-midnight': {
    back: { bg: 'linear-gradient(145deg, #1f2937 0%, #030712 100%)', edge: 'rgba(203,213,225,0.6)', line: '203,213,225' },
    face: { bg: 'linear-gradient(150deg, #273449 0%, #111827 100%)', red: '#fb7185', black: '#f1f5f9', frame: 'rgba(203,213,225,0.25)', centre: 'rank' },
  },
  'cards-royal': {
    back: { bg: 'linear-gradient(145deg, #6d28d9 0%, #2e1065 100%)', edge: 'rgba(252,211,77,0.7)', line: '252,211,77' },
    face: { bg: 'linear-gradient(150deg, #fffdf3 0%, #f3e8cf 100%)', red: '#9d174d', black: '#3b0764', font: SERIF, frame: '#b8860b', frameDouble: true, centre: 'ring' },
  },
  'cards-ocean': {
    back: { bg: 'linear-gradient(145deg, #0891b2 0%, #164e63 100%)', edge: 'rgba(165,243,252,0.7)', line: '207,250,254' },
    face: { bg: 'linear-gradient(180deg, #f0fdff 0%, #e0f7fa 60%, #b9ecf4 100%)', red: '#e11d48', black: '#0c4a6e', font: CONDENSED, rankScale: 1.15, centre: 'disc', disc: 'rgba(8,145,178,0.12)',
      pattern: 'repeating-radial-gradient(circle at 50% 130%, transparent 0, transparent 7px, rgba(8,145,178,0.10) 7px, rgba(8,145,178,0.10) 8px)' },
  },
  'cards-gold': {
    back: { bg: 'linear-gradient(145deg, #fbbf24 0%, #b45309 100%)', edge: 'rgba(69,26,3,0.6)', line: '69,26,3' },
    face: { bg: 'linear-gradient(150deg, #fff8dc 0%, #f6dc8f 55%, #fbeec1 100%)', red: '#991b1b', black: '#3f1d06', font: SERIF, frame: '#a16207', frameDouble: true },
  },
  'cards-neon': {
    back: { bg: 'linear-gradient(145deg, #312e81 0%, #0b0b1a 100%)', edge: 'rgba(244,114,182,0.85)', line: '103,232,249' },
    face: { bg: 'linear-gradient(150deg, #1e1b4b 0%, #0b0b1a 100%)', red: '#f472b6', black: '#67e8f9', font: MONO, glow: true, frame: 'rgba(103,232,249,0.35)', centre: 'ring',
      pattern: 'repeating-linear-gradient(0deg, rgba(255,255,255,0.03) 0, rgba(255,255,255,0.03) 1px, transparent 1px, transparent 4px)' },
  },
};
