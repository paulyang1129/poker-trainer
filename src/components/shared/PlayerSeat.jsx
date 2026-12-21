// Shared player seat — used by both game modes for all seat positions.
// Bot Practice visual standard: gold monospace chip amounts, colored ring avatars,
// navy/gold card backs, drop-shadow on hole cards.
//
// variant: 'hero'  — player at bottom (face-up md cards, name/label below)
//          'opp'   — single opponent row in DealMeIn (face-down sm cards beside avatar)
//          'top'   — bot top-row in BotPractice (stacked column, sm cards)
//          'side'  — bot side-column in BotPractice (compact, overlapping sm cards)
import Card from './Card';
import { fmt } from '../../lib/poker/gameState';
import { botAvatarStyle, HERO_AVATAR, CHIP_TEXT } from '../../lib/poker/theme';

function EmojiAvatar({ emoji, color, bg, size, folded }) {
  const base = botAvatarStyle(color, size, folded);
  return (
    <div style={bg ? { ...base, background: bg } : base}>
      {emoji}
    </div>
  );
}

// variant: 'hero' | 'opp' | 'top' | 'side'
// avatarNode: custom React element (takes priority over emoji props)
// avatarEmoji, avatarColor, avatarBg: for the standard emoji circle avatar
// cards: array of {rank,suit} — length ≤ 2 expected
// faceDown: render card backs
// dealKey: changes on new hand (forces card remount for deal animation)
// seatId: unique id used in card animation keys
// chips: chip count to display
// name: display label (empty = hide)
// label: secondary label below name (e.g. hand name)
// folded: dims the seat and shows FOLD badge
// badge: extra React node rendered below chip amount (e.g. style badge)
// actionBadge: React node shown inline with avatar+cards row (opp variant)
export default function PlayerSeat({
  variant = 'hero',
  avatarNode = null,
  avatarEmoji = '🤖',
  avatarColor = '#6366f1',
  avatarBg = null,
  cards = [],
  faceDown = false,
  dealKey = 0,
  seatId = 0,
  chips = 0,
  name = '',
  label = '',
  folded = false,
  badge = null,
  actionBadge = null,
  chipFlash = null,
}) {
  const avatarSizes = { hero: HERO_AVATAR.size, opp: 46, top: 32, side: 28 };
  const avSize = avatarSizes[variant] ?? HERO_AVATAR.size;

  const avatar = avatarNode ?? (
    <EmojiAvatar
      emoji={avatarEmoji}
      color={avatarColor}
      bg={variant === 'hero' ? (avatarBg ?? HERO_AVATAR.bg) : avatarBg}
      size={avSize}
      folded={folded}
    />
  );

  // ── hero ────────────────────────────────────────────────────────────────────
  if (variant === 'hero') {
    return (
      <div className="flex flex-col items-center gap-1">
        <div className="flex items-center gap-3 drop-shadow-lg">
          {avatar}
          <div className="flex gap-2">
            {[0, 1].map(i => (
              // Perspective wrapper provides the 3D viewing context
              <div key={`${dealKey}-${seatId}-${i}`} style={{ perspective: '600px', display: 'inline-block' }}>
                {/* Flip container: both faces live here; animation flies + rotates the whole thing */}
                <div style={{
                  position: 'relative',
                  transformStyle: 'preserve-3d',
                  ...(folded ? { animation: `card-muck 400ms ${i * 70}ms ease-in both` } : {}),
                }}>
                  {/* Front face — hidden once rotateY passes 90° */}
                  <div style={{ backfaceVisibility: 'hidden' }}>
                    <Card
                      card={cards[i] ?? null}
                      faceDown={faceDown || !cards[i]}
                      size="md"
                      animDelay={folded ? undefined : i * 150}
                    />
                  </div>
                  {/* Back face — pre-rotated 180° so it appears after the flip */}
                  <div style={{
                    position: 'absolute', top: 0, left: 0,
                    backfaceVisibility: 'hidden',
                    transform: 'rotateY(180deg)',
                    pointerEvents: 'none',
                  }}>
                    <Card card={null} faceDown size="md" />
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
        <span
          key={chipFlash || 'none'}
          data-testid="chip-player"
          style={CHIP_TEXT.lg}
          className={chipFlash === 'win' ? 'chip-flash-win' : chipFlash === 'lose' ? 'chip-flash-lose' : ''}
        >{fmt(chips)}</span>
        {name && (
          <span style={{ fontSize: 9, color: '#6b7280', fontWeight: 600, letterSpacing: '0.12em', textTransform: 'uppercase' }}>
            {name}
          </span>
        )}
        {label && <span className="text-xs font-semibold bg-yellow-900/30 px-2 py-0.5 rounded" style={{ color: '#f0a500' }}>{label}</span>}
      </div>
    );
  }

  // ── opp (DealMeIn single opponent) ─────────────────────────────────────────
  if (variant === 'opp') {
    return (
      <div className="flex flex-col items-center gap-1">
        <div className="flex items-center gap-2">
          {avatar}
          <div className="flex gap-1">
            {[0, 1].map(i => (
              <Card
                key={`${dealKey}-${seatId}-${i}-${faceDown}`}
                card={faceDown ? null : cards[i] ?? null}
                faceDown={faceDown || !cards[i]}
                size="sm"
                flipIn={!faceDown && !!cards[i]}
              />
            ))}
          </div>
          {actionBadge}
        </div>
        <span data-testid="chip-opp" style={CHIP_TEXT.lg}>{fmt(chips)}</span>
        {badge}
      </div>
    );
  }

  // ── top (BotPractice top-row bot) ──────────────────────────────────────────
  if (variant === 'top') {
    return (
      <div
        className="flex flex-col items-center gap-0.5 transition-opacity duration-300"
        style={{ minWidth: 56, opacity: folded ? 0.35 : 1 }}
      >
        {avatar}
        {name && <span style={{ fontSize: 9, color: '#9ca3af', fontWeight: 600 }}>{name}</span>}
        <div className="flex gap-0.5">
          {[0, 1].map(i => (
            <Card
              key={`${dealKey}-${seatId}-${i}-${faceDown}`}
              card={faceDown ? null : cards[i] ?? null}
              faceDown={faceDown || !cards[i]}
              size="sm"
              flipIn={!faceDown && !!cards[i]}
            />
          ))}
        </div>
        <span data-testid={`chip-bot-${seatId}`} style={CHIP_TEXT.md}>{fmt(chips)}</span>
        {folded
          ? <span style={{ fontSize: 8, color: '#ef4444', fontWeight: 700, letterSpacing: '0.06em' }}>FOLD</span>
          : <span style={{ fontSize: 8, color: 'transparent' }}>·</span>
        }
      </div>
    );
  }

  // ── side (BotPractice side bot) ────────────────────────────────────────────
  if (variant === 'side') {
    return (
      <div
        className="flex flex-col items-center gap-0.5 transition-opacity duration-300"
        style={{ width: 50, opacity: folded ? 0.35 : 1 }}
      >
        {avatar}
        {name && <span style={{ fontSize: 8, color: '#9ca3af', fontWeight: 600 }}>{name}</span>}
        <div style={{ position: 'relative', width: 49, height: 52, flexShrink: 0 }}>
          {[0, 1].map(i => (
            <div key={i} style={{ position: 'absolute', left: i * 13, top: 0 }}>
              <Card
                card={faceDown ? null : cards[i] ?? null}
                faceDown={faceDown || !cards[i]}
                size="sm"
                flipIn={!faceDown && !!cards[i]}
              />
            </div>
          ))}
        </div>
        <span data-testid={`chip-bot-${seatId}`} style={CHIP_TEXT.md}>{fmt(chips)}</span>
        {folded
          ? <span style={{ fontSize: 8, color: '#ef4444', fontWeight: 700 }}>FOLD</span>
          : <span style={{ fontSize: 8, color: 'transparent' }}>·</span>
        }
      </div>
    );
  }

  return null;
}
