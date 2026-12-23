// The player's avatar choices (profile menu) and the round seat avatar that
// draws one. Used by every game mode and the header.
import { FRAME_LOOKS, TableItemArt } from './Cosmetics';
import { itemById } from '../../engine/cosmetics';

export const PLAYER_AVATARS = [
  {
    id: 'fox', name: 'Fox',
    bg: 'radial-gradient(circle at 30% 25%, #fb923c, #c2410c)', ring: '#ea580c',
    face: (
      <svg viewBox="0 0 100 100" style={{ width: '100%', height: '100%', display: 'block' }}>
        <path d="M22 38 L18 16 L36 30 Z" fill="#9a3412"/><path d="M27 32 L25 22 L32 28 Z" fill="#fed7aa"/>
        <path d="M78 38 L82 16 L64 30 Z" fill="#9a3412"/><path d="M73 32 L75 22 L68 28 Z" fill="#fed7aa"/>
        <ellipse cx="50" cy="56" rx="32" ry="30" fill="#ea580c"/>
        <path d="M30 54 Q50 38 70 54 Q70 78 50 80 Q30 78 30 54 Z" fill="#fef3c7"/>
        <circle cx="40" cy="50" r="3.5" fill="#1c1917"/><circle cx="60" cy="50" r="3.5" fill="#1c1917"/>
        <circle cx="41" cy="49" r="1" fill="#fff"/><circle cx="61" cy="49" r="1" fill="#fff"/>
        <ellipse cx="50" cy="64" rx="4" ry="3" fill="#1c1917"/>
        <path d="M46 70 Q50 74 54 70" stroke="#1c1917" strokeWidth="1.5" fill="none" strokeLinecap="round"/>
      </svg>
    ),
  },
  {
    id: 'owl', name: 'Owl',
    bg: 'radial-gradient(circle at 30% 25%, #92400e, #422006)', ring: '#b45309',
    face: (
      <svg viewBox="0 0 100 100" style={{ width: '100%', height: '100%', display: 'block' }}>
        <path d="M30 26 L25 12 L38 22 Z" fill="#78350f"/>
        <path d="M70 26 L75 12 L62 22 Z" fill="#78350f"/>
        <ellipse cx="50" cy="56" rx="36" ry="34" fill="#9a3412"/>
        <path d="M30 72 Q50 84 70 72" fill="#78350f"/>
        <circle cx="36" cy="48" r="13" fill="#fef3c7"/>
        <circle cx="64" cy="48" r="13" fill="#fef3c7"/>
        <circle cx="36" cy="48" r="5" fill="#1c1917"/>
        <circle cx="64" cy="48" r="5" fill="#1c1917"/>
        <circle cx="37.5" cy="46.5" r="1.5" fill="#fff"/>
        <circle cx="65.5" cy="46.5" r="1.5" fill="#fff"/>
        <path d="M50 56 L45 64 L55 64 Z" fill="#fbbf24"/>
      </svg>
    ),
  },
  {
    id: 'cat', name: 'Cat',
    bg: 'radial-gradient(circle at 30% 25%, #6b7280, #1f2937)', ring: '#4b5563',
    face: (
      <svg viewBox="0 0 100 100" style={{ width: '100%', height: '100%', display: 'block' }}>
        <path d="M20 36 L16 10 L40 28 Z" fill="#374151"/><path d="M26 30 L24 18 L32 26 Z" fill="#9ca3af"/>
        <path d="M80 36 L84 10 L60 28 Z" fill="#374151"/><path d="M74 30 L76 18 L68 26 Z" fill="#9ca3af"/>
        <ellipse cx="50" cy="56" rx="32" ry="30" fill="#4b5563"/>
        <ellipse cx="40" cy="52" rx="5" ry="6" fill="#bef264"/>
        <ellipse cx="60" cy="52" rx="5" ry="6" fill="#bef264"/>
        <rect x="38.5" y="47" width="3" height="11" fill="#1c1917"/>
        <rect x="58.5" y="47" width="3" height="11" fill="#1c1917"/>
        <path d="M50 64 L46 60 L54 60 Z" fill="#f9a8d4"/>
        <path d="M50 64 L50 70" stroke="#1c1917" strokeWidth="1.4" strokeLinecap="round"/>
        <path d="M50 70 Q44 73 41 70" stroke="#1c1917" strokeWidth="1.4" fill="none" strokeLinecap="round"/>
        <path d="M50 70 Q56 73 59 70" stroke="#1c1917" strokeWidth="1.4" fill="none" strokeLinecap="round"/>
        <path d="M20 56 L36 56 M22 62 L36 60" stroke="#e5e7eb" strokeWidth="1" strokeLinecap="round"/>
        <path d="M80 56 L64 56 M78 62 L64 60" stroke="#e5e7eb" strokeWidth="1" strokeLinecap="round"/>
      </svg>
    ),
  },
  {
    id: 'bear', name: 'Bear',
    bg: 'radial-gradient(circle at 30% 25%, #a16207, #422006)', ring: '#92400e',
    face: (
      <svg viewBox="0 0 100 100" style={{ width: '100%', height: '100%', display: 'block' }}>
        <circle cx="24" cy="28" r="10" fill="#78350f"/><circle cx="24" cy="28" r="5" fill="#fbbf24"/>
        <circle cx="76" cy="28" r="10" fill="#78350f"/><circle cx="76" cy="28" r="5" fill="#fbbf24"/>
        <ellipse cx="50" cy="56" rx="32" ry="30" fill="#92400e"/>
        <ellipse cx="50" cy="68" rx="18" ry="13" fill="#fef3c7"/>
        <circle cx="40" cy="50" r="3.4" fill="#1c1917"/>
        <circle cx="60" cy="50" r="3.4" fill="#1c1917"/>
        <ellipse cx="50" cy="62" rx="5" ry="4" fill="#1c1917"/>
        <path d="M50 68 L50 74" stroke="#1c1917" strokeWidth="1.4" strokeLinecap="round"/>
        <path d="M50 74 Q44 77 41 74 M50 74 Q56 77 59 74" stroke="#1c1917" strokeWidth="1.4" fill="none" strokeLinecap="round"/>
      </svg>
    ),
  },
  {
    id: 'mia', name: 'Mia',
    bg: 'radial-gradient(circle at 30% 25%, #be185d, #831843)', ring: '#db2777',
    face: (
      <svg viewBox="0 0 100 100" style={{ width: '100%', height: '100%', display: 'block' }}>
        <path d="M20 50 Q18 30 36 22 Q50 16 64 22 Q82 30 80 50 L78 56 Q70 38 50 38 Q30 38 22 56 Z" fill="#1c1917"/>
        <ellipse cx="50" cy="58" rx="22" ry="25" fill="#f5d0a9"/>
        <path d="M28 42 Q30 30 50 30 Q70 30 72 42 Q60 36 50 36 Q40 36 28 42 Z" fill="#1c1917"/>
        <circle cx="41" cy="56" r="2.4" fill="#1c1917"/>
        <circle cx="59" cy="56" r="2.4" fill="#1c1917"/>
        <path d="M37 50 L45 50 M55 50 L63 50" stroke="#1c1917" strokeWidth="1.6" strokeLinecap="round"/>
        <path d="M50 60 Q49 66 52 67" stroke="#b08968" strokeWidth="1.4" fill="none" strokeLinecap="round"/>
        <path d="M44 72 Q50 76 56 72" stroke="#9d174d" strokeWidth="1.6" fill="none" strokeLinecap="round"/>
        <rect x="42" y="80" width="16" height="14" fill="#e9b890"/>
      </svg>
    ),
  },
  {
    id: 'jordan', name: 'Jordan',
    bg: 'radial-gradient(circle at 30% 25%, #047857, #064e3b)', ring: '#10b981',
    face: (
      <svg viewBox="0 0 100 100" style={{ width: '100%', height: '100%', display: 'block' }}>
        <circle cx="30" cy="34" r="9" fill="#1c1917"/>
        <circle cx="42" cy="26" r="9" fill="#1c1917"/>
        <circle cx="58" cy="26" r="9" fill="#1c1917"/>
        <circle cx="70" cy="34" r="9" fill="#1c1917"/>
        <circle cx="22" cy="46" r="8" fill="#1c1917"/>
        <circle cx="78" cy="46" r="8" fill="#1c1917"/>
        <ellipse cx="50" cy="60" rx="22" ry="24" fill="#8b5a3c"/>
        <circle cx="40" cy="58" r="7" fill="none" stroke="#1c1917" strokeWidth="2"/>
        <circle cx="60" cy="58" r="7" fill="none" stroke="#1c1917" strokeWidth="2"/>
        <path d="M47 58 L53 58" stroke="#1c1917" strokeWidth="2"/>
        <circle cx="40" cy="58" r="1.8" fill="#1c1917"/>
        <circle cx="60" cy="58" r="1.8" fill="#1c1917"/>
        <path d="M44 74 Q50 78 56 74" stroke="#451a03" strokeWidth="1.6" fill="none" strokeLinecap="round"/>
        <rect x="42" y="82" width="16" height="14" fill="#7c4a30"/>
      </svg>
    ),
  },
  {
    id: 'sasha', name: 'Sasha',
    bg: 'radial-gradient(circle at 30% 25%, #1d4ed8, #1e3a8a)', ring: '#3b82f6',
    face: (
      <svg viewBox="0 0 100 100" style={{ width: '100%', height: '100%', display: 'block' }}>
        <path d="M16 56 Q14 30 34 20 Q50 14 66 20 Q86 30 84 56 L84 92 L72 92 L72 60 Q60 66 50 66 Q40 66 28 60 L28 92 L16 92 Z" fill="#eab308"/>
        <ellipse cx="50" cy="58" rx="22" ry="24" fill="#f5d0a9"/>
        <path d="M28 44 Q30 32 50 30 Q70 32 72 44 Q66 40 60 42 Q50 38 40 42 Q34 40 28 44 Z" fill="#eab308"/>
        <circle cx="41" cy="56" r="2.4" fill="#1c1917"/>
        <circle cx="59" cy="56" r="2.4" fill="#1c1917"/>
        <path d="M37 50 L45 50 M55 50 L63 50" stroke="#a16207" strokeWidth="1.6" strokeLinecap="round"/>
        <path d="M44 72 Q50 76 56 72" stroke="#9d174d" strokeWidth="1.6" fill="none" strokeLinecap="round"/>
      </svg>
    ),
  },
  {
    id: 'dex', name: 'Dex',
    bg: 'radial-gradient(circle at 30% 25%, #4c1d95, #3b0764)', ring: '#8b5cf6',
    face: (
      <svg viewBox="0 0 100 100" style={{ width: '100%', height: '100%', display: 'block' }}>
        <path d="M16 38 L84 38 L84 44 L16 44 Z" fill="#1c1917"/>
        <path d="M22 38 L22 18 Q22 14 28 14 L72 14 Q78 14 78 18 L78 38 Z" fill="#1c1917"/>
        <rect x="22" y="32" width="56" height="4" fill="#7c2d12"/>
        <ellipse cx="50" cy="62" rx="22" ry="22" fill="#e9b890"/>
        <path d="M28 64 Q30 86 50 90 Q70 86 72 64 Q66 76 50 78 Q34 76 28 64 Z" fill="#451a03"/>
        <circle cx="41" cy="56" r="2.4" fill="#1c1917"/>
        <circle cx="59" cy="56" r="2.4" fill="#1c1917"/>
        <path d="M37 50 L45 50 M55 50 L63 50" stroke="#1c1917" strokeWidth="1.8" strokeLinecap="round"/>
        <path d="M50 60 Q49 66 52 67" stroke="#b08968" strokeWidth="1.4" fill="none" strokeLinecap="round"/>
        <path d="M40 72 Q50 70 60 72 Q56 76 50 74 Q44 76 40 72 Z" fill="#451a03"/>
      </svg>
    ),
  },
];

// look: what you wear from the item shop ({ frame, table } item ids,
// engine/cosmetics.js). A frame replaces the avatar's own ring; a table item
// sits on the felt by the avatar's lower left. showTable false leaves it off
// (the header, the avatar picker).
export function SeatAvatar({ avatarId, size = 46, selected = false, look = null, showTable = true }) {
  const av = PLAYER_AVATARS.find(a => a.id === avatarId) || PLAYER_AVATARS[0];
  const frame = look?.frame ? FRAME_LOOKS[look.frame] : null;
  const shadow = selected
    ? `0 0 0 2px #facc15, 0 0 14px rgba(250,204,21,0.55), 0 4px 14px rgba(0,0,0,0.65)`
    : frame?.glow
      ? `0 0 0 1px rgba(0,0,0,0.55), 0 0 ${Math.max(6, Math.round(size * 0.28))}px ${frame.glow}, 0 4px 14px rgba(0,0,0,0.65)`
      : '0 0 0 1.5px rgba(0,0,0,0.5), 0 4px 14px rgba(0,0,0,0.65)';
  const ringW = Math.max(3, Math.round(size * 0.09));
  const circle = frame ? (
    <div data-frame={look.frame} style={{
      width: size, height: size, borderRadius: '50%', flexShrink: 0, padding: ringW, boxSizing: 'border-box',
      background: frame.ring, boxShadow: shadow,
    }}>
      <div style={{
        width: '100%', height: '100%', borderRadius: '50%', background: av.bg, overflow: 'hidden',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
      }}>
        {av.face}
      </div>
    </div>
  ) : (
    <div style={{
      width: size, height: size, borderRadius: '50%', flexShrink: 0,
      background: av.bg,
      border: `2.5px solid ${av.ring}`,
      display: 'flex', alignItems: 'center', justifyContent: 'center',
      overflow: 'hidden',
      boxShadow: shadow,
    }}>
      {av.face}
    </div>
  );
  const item = showTable && look?.table ? look.table : null;
  if (!item) return circle;
  const itemSize = Math.max(14, Math.round(size * 0.55));
  return (
    <div style={{ position: 'relative', width: size, height: size, flexShrink: 0 }}>
      {circle}
      <span data-testid="seat-table-item" data-item={item} title={itemById(item)?.name}
        style={{ position: 'absolute', left: -Math.round(itemSize * 0.55), bottom: -Math.round(itemSize * 0.12), lineHeight: 0, pointerEvents: 'none' }}>
        <TableItemArt itemId={item} size={itemSize} />
      </span>
    </div>
  );
}
