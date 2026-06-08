// Single source of truth for all poker UI visuals.
// Bot Practice is the canonical visual standard — every value here comes from that mode.

export const TABLE = {
  border: '20px solid #2a0f05',
  boxShadow: [
    '0 0 0 1px #0a0200',
    '0 0 0 3px rgba(100,42,8,0.5)',
    'inset 0 0 0 2px rgba(170,100,40,0.28)',
    'inset 0 0 0 3px rgba(0,0,0,0.6)',
    'inset 0 5px 14px rgba(255,255,255,0.13)',
    'inset 0 -5px 12px rgba(0,0,0,0.55)',
    'inset 0 0 70px rgba(0,0,0,0.3)',
    '0 14px 52px rgba(0,0,0,0.9)',
    '0 5px 14px rgba(0,0,0,0.6)',
  ].join(', '),
  backgroundImage: [
    'radial-gradient(ellipse at 50% 35%, #2a8a52 0%, #186b3a 38%, #0d4d28 68%, #072c17 100%)',
    'repeating-linear-gradient(45deg,rgba(0,0,0,0.022) 0px,rgba(0,0,0,0.022) 1px,transparent 1px,transparent 10px)',
  ].join(', '),
};

// Gold chip used for on-felt bet amount labels
export const CHIP_GOLD = { rim: '#6b4f16', ins: '#fde68a' };

// Pot label on felt
export const POT_LABEL_STYLE = {
  fontSize: 8,
  letterSpacing: '0.18em',
  color: 'rgba(110,231,183,0.55)',
  textTransform: 'uppercase',
  fontWeight: 600,
};

// On-felt bet display: gold chip icon + monospace amount
export const TABLE_BET_CONTAINER = {
  display: 'inline-flex',
  alignItems: 'center',
  gap: 5,
  filter: 'drop-shadow(0 2px 6px rgba(0,0,0,0.95))',
};
export const TABLE_BET_TEXT = {
  fontSize: 10,
  fontFamily: 'ui-monospace,monospace',
  fontWeight: 800,
  color: '#ffffff',
  lineHeight: 1,
  textShadow: '0 1px 4px rgba(0,0,0,0.95), 0 0 8px rgba(0,0,0,0.8)',
  letterSpacing: '0.03em',
};

// Hero (player) avatar — green casino dealer style
export const HERO_AVATAR = {
  size: 38,
  bg: 'radial-gradient(circle at 30% 25%, #10b981, #047857)',
  border: '2.5px solid #34d399',
  boxShadow: '0 0 10px rgba(16,185,129,0.35), 0 4px 14px rgba(0,0,0,0.65)',
  emoji: '🧑',
  fontSize: 18,
};

// Bot emoji avatar — colored ring + glow from the bot's style.color
export function botAvatarStyle(color, size = 32, folded = false) {
  return {
    width: size,
    height: size,
    borderRadius: '50%',
    flexShrink: 0,
    background: 'linear-gradient(145deg,#1e293b,#374151)',
    border: `2px solid ${color}`,
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    fontSize: Math.floor(size * 0.47),
    lineHeight: 1,
    boxShadow: folded ? 'none' : `0 0 8px ${color}44`,
  };
}

// Chip amount displayed in player seats — gold bold monospace (HUD standard)
export const CHIP_TEXT = {
  lg: { fontFamily: 'ui-monospace,monospace', fontSize: 12, fontWeight: 800, color: '#facc15', textShadow: '0 1px 3px rgba(0,0,0,0.8)' },
  md: { fontFamily: 'ui-monospace,monospace', fontSize: 10, fontWeight: 800, color: '#facc15', textShadow: '0 1px 3px rgba(0,0,0,0.8)' },
  sm: { fontFamily: 'ui-monospace,monospace', fontSize: 9,  fontWeight: 800, color: '#facc15', textShadow: '0 1px 3px rgba(0,0,0,0.8)' },
};
