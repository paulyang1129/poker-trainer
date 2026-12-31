// Card designs (the Cards kind of the item shop, engine/cosmetics.js): how
// every card you see looks, back and face. Plain data (no React), so the unit
// tests can check every face's contrast.
// back: fill (any CSS background, layers too), edge and the lattice/emblem
// color ('r,g,b'); plain: true leaves the lattice off so a painted back shows.
// face: bg (fill), red / black ink (or ink per suit), font (the rank's
// lettering on the bigger cards) and frame (a thin inner border on the bigger
// cards). Faces stay plain on purpose: a big, high-contrast rank and suit
// (at least 4.5:1 against the face, tests/unit/item-shop.test.mjs), no
// patterns, glows or rings, so every design reads cleanly when dealt.
const SERIF = "Georgia, 'Times New Roman', serif";
const CONDENSED = "'Barlow Condensed', 'Arial Narrow', sans-serif";
export const CARD_DESIGNS = {
  'cards-crimson': {
    back: { bg: 'linear-gradient(145deg, #9f1239 0%, #4c0519 100%)', edge: 'rgba(255,255,255,0.55)', line: '255,255,255' },
    face: { bg: 'linear-gradient(150deg, #fffaf2 0%, #f6e7d4 100%)', red: '#b4122f', black: '#1c1917', font: SERIF, frame: 'rgba(180,18,47,0.35)' },
  },
  'cards-emerald': {
    back: { bg: 'linear-gradient(145deg, #065f46 0%, #022c22 100%)', edge: 'rgba(250,204,21,0.6)', line: '250,204,21' },
    face: { bg: 'linear-gradient(150deg, #f3faf5 0%, #dcefe2 100%)', red: '#be123c', black: '#064e3b', font: CONDENSED, frame: 'rgba(6,78,59,0.3)' },
  },
  'cards-four-color': {
    back: { bg: 'linear-gradient(145deg, #334155 0%, #0f172a 100%)', edge: 'rgba(255,255,255,0.5)', line: '148,163,184' },
    face: { bg: '#ffffff', ink: { s: '#111111', h: '#d61f1f', d: '#1d4ed8', c: '#15803d' } },
  },
  'cards-midnight': {
    back: { bg: 'linear-gradient(145deg, #1f2937 0%, #030712 100%)', edge: 'rgba(203,213,225,0.6)', line: '203,213,225' },
    face: { bg: 'linear-gradient(150deg, #283548 0%, #172033 100%)', red: '#ff8a9a', black: '#f8fafc', frame: 'rgba(203,213,225,0.25)' },
  },
  'cards-royal': {
    back: { bg: 'linear-gradient(145deg, #6d28d9 0%, #2e1065 100%)', edge: 'rgba(252,211,77,0.7)', line: '252,211,77' },
    face: { bg: 'linear-gradient(150deg, #fffdf5 0%, #f2e8d2 100%)', red: '#9d174d', black: '#3b0764', font: SERIF, frame: 'rgba(161,98,7,0.55)' },
  },
  'cards-ocean': {
    back: { bg: 'linear-gradient(145deg, #0891b2 0%, #164e63 100%)', edge: 'rgba(165,243,252,0.7)', line: '207,250,254' },
    face: { bg: 'linear-gradient(180deg, #f2fdff 0%, #d7f2f7 100%)', red: '#be123c', black: '#0c4a6e', font: CONDENSED, frame: 'rgba(8,145,178,0.35)' },
  },
  'cards-gold': {
    back: { bg: 'linear-gradient(145deg, #fbbf24 0%, #b45309 100%)', edge: 'rgba(69,26,3,0.6)', line: '69,26,3' },
    face: { bg: 'linear-gradient(150deg, #fffaf0 0%, #f8e3a6 100%)', red: '#991b1b', black: '#3f1d06', font: SERIF, frame: 'rgba(161,98,7,0.6)' },
  },
  'cards-neon': {
    back: { bg: 'linear-gradient(145deg, #312e81 0%, #0b0b1a 100%)', edge: 'rgba(244,114,182,0.85)', line: '103,232,249' },
    face: { bg: 'linear-gradient(150deg, #1e1b4b 0%, #111027 100%)', red: '#ff7ac6', black: '#7ff0ff', font: CONDENSED, frame: 'rgba(103,232,249,0.4)' },
  },
  'cards-classic-blue': {
    back: { bg: 'linear-gradient(145deg, #1d4ed8 0%, #1e3a8a 100%)', edge: 'rgba(255,255,255,0.6)', line: '255,255,255' },
    face: { bg: '#ffffff', red: '#c81e1e', black: '#111111', frame: 'rgba(29,78,216,0.3)' },
  },
  'cards-rose': {
    back: { bg: 'linear-gradient(145deg, #ec4899 0%, #9d174d 100%)', edge: 'rgba(255,255,255,0.65)', line: '255,240,246' },
    face: { bg: 'linear-gradient(150deg, #fffafc 0%, #fbe4ee 100%)', red: '#be123c', black: '#3f0d23', font: SERIF, frame: 'rgba(190,18,60,0.3)' },
  },
  'cards-sunset': {
    back: { bg: 'linear-gradient(145deg, #fb923c 0%, #be123c 100%)', edge: 'rgba(254,243,199,0.7)', line: '254,243,199' },
    face: { bg: 'linear-gradient(150deg, #fffbf5 0%, #fde9d3 100%)', red: '#c2261a', black: '#3b1408', font: CONDENSED, frame: 'rgba(194,65,12,0.35)' },
  },
  'cards-arctic': {
    back: { bg: 'linear-gradient(145deg, #e0f2fe 0%, #7dd3fc 100%)', edge: 'rgba(14,116,144,0.55)', line: '12,74,110' },
    face: { bg: '#ffffff', red: '#dc2626', black: '#0c4a6e', frame: 'rgba(14,116,144,0.3)' },
  },
  'cards-obsidian': {
    back: { bg: 'linear-gradient(145deg, #27272a 0%, #000000 100%)', edge: 'rgba(250,204,21,0.7)', line: '250,204,21' },
    face: { bg: 'linear-gradient(150deg, #1f1f23 0%, #0d0d10 100%)', red: '#ff7070', black: '#fde68a', font: SERIF, frame: 'rgba(250,204,21,0.35)' },
  },
  'cards-platinum': {
    back: { bg: 'linear-gradient(145deg, #e5e7eb 0%, #6b7280 100%)', edge: 'rgba(17,24,39,0.5)', line: '31,41,55' },
    face: { bg: 'linear-gradient(150deg, #ffffff 0%, #e5e7eb 100%)', red: '#b91c1c', black: '#111827', font: CONDENSED, frame: 'rgba(75,85,99,0.4)' },
  },
  'cards-mint': {
    back: { bg: 'linear-gradient(145deg, #34d399 0%, #0f766e 100%)', edge: 'rgba(255,255,255,0.65)', line: '255,255,255' },
    face: { bg: '#ffffff', red: '#c81e3a', black: '#0f3d33', frame: 'rgba(15,118,110,0.3)' },
  },
  'cards-coral': {
    back: { bg: 'linear-gradient(145deg, #ff8a65 0%, #c2410c 100%)', edge: 'rgba(255,247,237,0.75)', line: '255,247,237' },
    face: { bg: 'linear-gradient(150deg, #fffaf5 0%, #fdeee3 100%)', red: '#b42318', black: '#2b1a12', font: SERIF, frame: 'rgba(194,65,12,0.3)' },
  },
  'cards-lavender': {
    back: { bg: 'linear-gradient(145deg, #a78bfa 0%, #5b21b6 100%)', edge: 'rgba(255,255,255,0.65)', line: '245,243,255' },
    face: { bg: 'linear-gradient(150deg, #fcfbff 0%, #efe9fb 100%)', red: '#be123c', black: '#2e1065', font: CONDENSED, frame: 'rgba(91,33,182,0.3)' },
  },
  'cards-forest': {
    back: { bg: 'linear-gradient(145deg, #166534 0%, #052e16 100%)', edge: 'rgba(234,179,8,0.65)', line: '234,179,8' },
    face: { bg: 'linear-gradient(150deg, #fbfdf7 0%, #eef3e4 100%)', red: '#b91c1c', black: '#14301f', font: SERIF, frame: 'rgba(22,101,52,0.35)' },
  },
  // Scenic backs (a night sky, an aurora, embers, the deep sea) are painted in
  // the back's own layers, with the lattice left off so the scene shows; the
  // faces stay plain and high-contrast like every other design.
  'cards-cosmos': {
    back: {
      bg: [
        'radial-gradient(circle at 30% 25%, rgba(255,255,255,0.9) 0 0.8px, transparent 1.3px) 0 0 / 11px 13px',
        'radial-gradient(circle at 70% 60%, rgba(255,255,255,0.6) 0 0.6px, transparent 1.1px) 0 0 / 7px 9px',
        'radial-gradient(ellipse 60% 45% at 25% 30%, rgba(236,72,153,0.55), transparent 70%)',
        'radial-gradient(ellipse 60% 50% at 80% 75%, rgba(56,189,248,0.5), transparent 70%)',
        'linear-gradient(160deg, #1e1b4b 0%, #0b0a24 100%)',
      ].join(', '),
      edge: 'rgba(196,181,253,0.7)', line: '226,232,240', plain: true,
    },
    face: { bg: 'linear-gradient(150deg, #ffffff 0%, #eef0ff 100%)', red: '#c0164d', black: '#1e1b4b', font: CONDENSED, frame: 'rgba(79,70,229,0.3)' },
  },
  'cards-aurora': {
    back: {
      bg: [
        'radial-gradient(circle at 50% 50%, rgba(255,255,255,0.8) 0 0.7px, transparent 1.2px) 0 0 / 9px 12px',
        'radial-gradient(ellipse 90% 22% at 40% 35%, rgba(52,211,153,0.6), transparent 70%)',
        'radial-gradient(ellipse 80% 20% at 60% 55%, rgba(34,211,238,0.5), transparent 70%)',
        'radial-gradient(ellipse 70% 18% at 45% 72%, rgba(168,85,247,0.4), transparent 70%)',
        'linear-gradient(180deg, #071a2b 0%, #031018 100%)',
      ].join(', '),
      edge: 'rgba(110,231,183,0.7)', line: '209,250,229', plain: true,
    },
    face: { bg: 'linear-gradient(150deg, #f7fffc 0%, #e6f7f1 100%)', red: '#be123c', black: '#0b3b33', frame: 'rgba(13,148,136,0.3)' },
  },
  'cards-ember': {
    back: {
      bg: [
        'radial-gradient(circle at 40% 40%, rgba(253,186,116,0.9) 0 0.8px, transparent 1.4px) 0 0 / 10px 14px',
        'radial-gradient(circle at 70% 70%, rgba(251,146,60,0.7) 0 0.6px, transparent 1.2px) 0 0 / 13px 9px',
        'radial-gradient(ellipse 70% 45% at 50% 100%, rgba(249,115,22,0.65), transparent 75%)',
        'radial-gradient(ellipse 50% 35% at 30% 75%, rgba(220,38,38,0.45), transparent 70%)',
        'linear-gradient(180deg, #1c0a05 0%, #2d0f06 100%)',
      ].join(', '),
      edge: 'rgba(253,186,116,0.7)', line: '254,215,170', plain: true,
    },
    face: { bg: 'linear-gradient(150deg, #fffaf3 0%, #fdebd8 100%)', red: '#b42318', black: '#2a1608', font: SERIF, frame: 'rgba(194,65,12,0.35)' },
  },
  'cards-deep-sea': {
    back: {
      bg: [
        'radial-gradient(circle at 50% 50%, transparent 0 1.2px, rgba(186,230,253,0.55) 1.3px 1.8px, transparent 1.9px) 0 0 / 12px 16px',
        'radial-gradient(ellipse 70% 40% at 50% 0%, rgba(125,211,252,0.55), transparent 75%)',
        'radial-gradient(ellipse 40% 30% at 75% 70%, rgba(45,212,191,0.3), transparent 70%)',
        'linear-gradient(180deg, #0c4a6e 0%, #04192b 100%)',
      ].join(', '),
      edge: 'rgba(125,211,252,0.7)', line: '224,242,254', plain: true,
    },
    face: { bg: 'linear-gradient(150deg, #f5fbff 0%, #e3f1fb 100%)', red: '#c81e1e', black: '#0b2545', font: CONDENSED, frame: 'rgba(12,74,110,0.3)' },
  },
};

// Four-color suits (Settings): spades black, hearts red, diamonds blue, clubs
// green on any design. Light faces get dark inks, dark faces light ones, each
// at least 4.5:1 against the face (tests/unit/settings.test.mjs).
export const FOUR_COLOR_ON_LIGHT = { s: '#111111', h: '#b91c1c', d: '#1d4ed8', c: '#166534' };
export const FOUR_COLOR_ON_DARK = { s: '#f8fafc', h: '#ff8a9a', d: '#93c5fd', c: '#86efac' };

const lightness = (hex) => {
  if (!/^#[0-9a-f]{6}$/i.test(hex || '')) return 0;
  const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};

// design: an entry of CARD_DESIGNS, or null for the standard deck.
export function fourColorInk(design) {
  const face = design?.face;
  const sample = face?.ink?.s || face?.black || '#0f0f0f';
  return lightness(sample) > 0.5 ? FOUR_COLOR_ON_DARK : FOUR_COLOR_ON_LIGHT;
}
