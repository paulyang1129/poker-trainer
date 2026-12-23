// Shared player seat — used by both game modes for all seat positions.
// Bot Practice visual standard: gold monospace chip amounts, colored ring avatars,
// navy/gold card backs, drop-shadow on hole cards.
//
// variant: 'hero'  — player at bottom (face-up md cards, name/label below)
//          'opp'   — single opponent row in DealMeIn (face-down sm cards beside avatar)
//          'top'   — bot top-row in BotPractice (stacked column, sm cards)
//          'side'  — bot side-column in BotPractice (compact, overlapping sm cards)
//          'row'   — short seat: avatar, name and chips beside overlapped sm cards
//                    (for short screens, phones held sideways)
//          'mini'  — short and narrow: small avatar beside small cards, name and chips under
//                    (crowded tables on short screens)
// The sizes of top/side/row/mini are in src/ui/seatLayout.js (SEAT_SIZES): keep them in step.
import Card from './Card';
import { fmt } from '../../engine/constants';
import { botAvatarStyle, HERO_AVATAR, CHIP_TEXT } from '../../ui/theme';

function EmojiAvatar({ emoji, color, bg, size, folded }) {
  const base = botAvatarStyle(color, size, folded);
  return (
    <div style={bg ? { ...base, background: bg } : base}>
      {emoji}
    </div>
  );
}

// Dealer button and blind tags. Other positions aren't tagged: the button and
// blinds are what tell you where the action starts.
function PositionTag({ position, seatId }) {
  if (!position || !['BTN', 'SB', 'BB'].includes(position)) return null;
  const dealer = position === 'BTN';
  return (
    <span
      data-testid={`seat-pos-${seatId}`}
      title={dealer ? 'Dealer button' : position === 'SB' ? 'Small blind' : 'Big blind'}
      style={{
        display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
        minWidth: dealer ? 14 : 18, height: 14, padding: dealer ? 0 : '0 3px',
        borderRadius: 999, fontSize: 8, fontWeight: 800, lineHeight: 1,
        background: dealer ? '#f5f5f4' : 'rgba(255,255,255,0.12)',
        color: dealer ? '#111' : '#d1d5db',
      }}
    >
      {dealer ? 'D' : position}
    </span>
  );
}

function ActionBubble({ text, seatId }) {
  return (
    <span
      data-testid={`seat-action-${seatId}`}
      style={{
        fontSize: 9, fontWeight: 700, lineHeight: '14px', padding: '0 6px', borderRadius: 999,
        background: 'rgba(0,0,0,0.55)', color: '#e5e7eb', whiteSpace: 'nowrap',
      }}
    >
      {text}
    </span>
  );
}

function ActingRing({ acting, children }) {
  return (
    <div
      className={acting ? 'seat-acting' : ''}
      data-acting={acting ? 'true' : undefined}
      style={{ borderRadius: '50%', boxShadow: acting ? '0 0 0 3px #f5c518' : 'none', transition: 'box-shadow 150ms' }}
    >
      {children}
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
// badge: extra React node: below the chip amount (opp), beside the name (hero)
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
  position = null,   // 'BTN' | 'SB' | 'BB' | ... — shown as a small tag (BTN as the dealer "D")
  acting = false,    // this seat is deciding right now: gold ring on the avatar
  lastAction = null, // what this seat did last on this street, e.g. "Call 2,000"
  showCards = true,  // false: a seat that isn't in this hand (Friends), no card backs
  cardDesign = null, // the seat's card design from the item shop (engine/cosmetics.js)
}) {
  const avatarSizes = { hero: HERO_AVATAR.size, opp: 46, top: 32, side: 28, row: 28, mini: 24 };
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
  // A grid, so index.css can lay it out two ways (.hero-seat): stacked (avatar and
  // cards, then chips, name and hand name underneath) or, on short screens, in one
  // row (avatar over chips, the cards, name over hand name) that is ~70px tall.
  if (variant === 'hero') {
    return (
      <div className="hero-seat" data-testid="hero-seat">
        <div className="hero-avatar drop-shadow-lg">{avatar}</div>
        <div className="hero-cards flex gap-2 drop-shadow-lg">
          {[0, 1].map(i => (
            // On a fold the card turns face down where it lies, then slides flat onto
            // the table (index.css, card-toss): the back is laid over the front and
            // the two swap at the turn's midpoint.
            <div
              key={`${dealKey}-${seatId}-${i}`}
              className={folded ? 'card-toss' : undefined}
              style={{
                display: 'inline-block',
                position: 'relative',
                // Each card slides a little toward the other and turns its own way,
                // the second a beat behind.
                ...(folded ? {
                  '--toss-x': i === 0 ? '22px' : '-12px',
                  '--toss-rot': i === 0 ? '26deg' : '-17deg',
                  animationDelay: `${i * 50}ms`,
                } : {}),
              }}>
              <div
                className={folded ? 'card-toss-front' : undefined}
                style={folded ? { animationDelay: `${i * 50}ms` } : undefined}
              >
                <Card design={cardDesign}
                  card={cards[i] ?? null}
                  faceDown={faceDown || !cards[i]}
                  size="md"
                  animDelay={folded ? undefined : i * 150}
                />
              </div>
              {folded && (
                <div
                  className="card-toss-back"
                  style={{ position: 'absolute', top: 0, left: 0, pointerEvents: 'none', animationDelay: `${i * 50}ms` }}
                >
                  <Card design={cardDesign} card={null} faceDown size="md" />
                </div>
              )}
            </div>
          ))}
        </div>
        <span
          key={chipFlash || 'none'}
          data-testid="chip-player"
          style={CHIP_TEXT.lg}
          className={`hero-chips ${chipFlash === 'win' ? 'chip-flash-win' : chipFlash === 'lose' ? 'chip-flash-lose' : ''}`}
        >{fmt(chips)}</span>
        {(name || position || badge) && (
          <span className="hero-name flex items-center gap-1.5">
            {name && (
              <span style={{ fontSize: 9, color: '#6b7280', fontWeight: 600, letterSpacing: '0.12em', textTransform: 'uppercase' }}>
                {name}
              </span>
            )}
            <PositionTag position={position} seatId={seatId} />
            {badge}
          </span>
        )}
        {label && <span className="hero-label text-xs font-semibold bg-yellow-900/30 px-2 py-0.5 rounded" style={{ color: '#f0a500' }}>{label}</span>}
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
              <Card design={cardDesign}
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
        <ActingRing acting={acting}>{avatar}</ActingRing>
        <span className="flex items-center gap-1">
          {name && <span style={{ fontSize: 9, color: '#9ca3af', fontWeight: 600 }}>{name}</span>}
          <PositionTag position={position} seatId={seatId} />
        </span>
        {showCards ? (
          <div className="flex gap-0.5">
            {[0, 1].map(i => (
              <Card design={cardDesign}
                key={`${dealKey}-${seatId}-${i}-${faceDown}`}
                card={faceDown ? null : cards[i] ?? null}
                faceDown={faceDown || !cards[i]}
                size="sm"
                flipIn={!faceDown && !!cards[i]}
              />
            ))}
          </div>
        ) : (
          // Not in this hand: the chip count sits under the name, no card backs
          <span data-testid={`chip-bot-${seatId}`} style={CHIP_TEXT.md}>{fmt(chips)}</span>
        )}
        {showCards && <span data-testid={`chip-bot-${seatId}`} style={CHIP_TEXT.md}>{fmt(chips)}</span>}
        {folded
          ? <span style={{ fontSize: 8, color: '#ef4444', fontWeight: 700, letterSpacing: '0.06em' }}>FOLD</span>
          : lastAction
          ? <ActionBubble text={lastAction} seatId={seatId} />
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
        <ActingRing acting={acting}>{avatar}</ActingRing>
        <span className="flex items-center gap-0.5">
          {name && <span style={{ fontSize: 8, color: '#9ca3af', fontWeight: 600 }}>{name}</span>}
          <PositionTag position={position} seatId={seatId} />
        </span>
        {showCards ? (
          <div style={{ position: 'relative', width: 49, height: 52, flexShrink: 0 }}>
            {[0, 1].map(i => (
              <div key={i} style={{ position: 'absolute', left: i * 13, top: 0 }}>
                <Card design={cardDesign}
                  card={faceDown ? null : cards[i] ?? null}
                  faceDown={faceDown || !cards[i]}
                  size="sm"
                  flipIn={!faceDown && !!cards[i]}
                />
              </div>
            ))}
          </div>
        ) : (
          <span data-testid={`chip-bot-${seatId}`} style={CHIP_TEXT.md}>{fmt(chips)}</span>
        )}
        {showCards && <span data-testid={`chip-bot-${seatId}`} style={CHIP_TEXT.md}>{fmt(chips)}</span>}
        {folded
          ? <span style={{ fontSize: 8, color: '#ef4444', fontWeight: 700 }}>FOLD</span>
          : lastAction
          ? <ActionBubble text={lastAction} seatId={seatId} />
          : <span style={{ fontSize: 8, color: 'transparent' }}>·</span>
        }
      </div>
    );
  }

  // ── row (short seat: avatar, name and chips beside the cards) ───────────────
  // 102 × 56. The last action sits on the top edge of the cards (on the bottom
  // edge it covered the chip count beside them); FOLD on the bottom edge.
  if (variant === 'row') {
    return (
      <div
        className="flex items-start gap-1 transition-opacity duration-300"
        style={{ width: 102, height: 56, opacity: folded ? 0.35 : 1 }}
      >
        <div className="flex flex-col items-center" style={{ width: 54, gap: 1 }}>
          <ActingRing acting={acting}>{avatar}</ActingRing>
          <span className="flex items-center gap-0.5 max-w-full" style={{ height: 14 }}>
            {name && <span className="truncate" style={{ fontSize: 8, lineHeight: '11px', color: '#9ca3af', fontWeight: 600, maxWidth: position ? 36 : 54 }}>{name}</span>}
            <PositionTag position={position} seatId={seatId} />
          </span>
          <span data-testid={`chip-bot-${seatId}`} style={{ ...CHIP_TEXT.sm, lineHeight: '12px', whiteSpace: 'nowrap' }}>{fmt(chips)}</span>
        </div>
        <SeatCards {...{ cards, faceDown, showCards, dealKey, seatId, folded, lastAction, cardDesign, scale: 1, offset: 9, actionAtTop: true }} />
      </div>
    );
  }

  // ── mini (short and narrow: small avatar beside small cards) ────────────────
  // 60 × 68.
  if (variant === 'mini') {
    return (
      <div
        className="flex flex-col items-center transition-opacity duration-300"
        style={{ width: 60, height: 68, opacity: folded ? 0.35 : 1, gap: 1 }}
      >
        <div className="flex items-center gap-0.5">
          <ActingRing acting={acting}>{avatar}</ActingRing>
          <SeatCards {...{ cards, faceDown, showCards, dealKey, seatId, folded, lastAction, cardDesign, scale: 0.7, offset: 13 }} />
        </div>
        <span className="flex items-center gap-0.5 max-w-full" style={{ height: 14 }}>
          {name && <span className="truncate" style={{ fontSize: 8, lineHeight: '11px', color: '#9ca3af', fontWeight: 600, maxWidth: position ? 40 : 60 }}>{name}</span>}
          <PositionTag position={position} seatId={seatId} />
        </span>
        <span data-testid={`chip-bot-${seatId}`} style={{ ...CHIP_TEXT.sm, lineHeight: '12px', whiteSpace: 'nowrap' }}>{fmt(chips)}</span>
      </div>
    );
  }

  return null;
}

// Two overlapped sm cards (scaled down for 'mini'), with the seat's last action or
// FOLD on their bottom edge (the action on the top edge with actionAtTop). A seat
// that isn't in the hand shows no cards.
function SeatCards({ cards, faceDown, showCards, dealKey, seatId, folded, lastAction, scale, offset, actionAtTop = false, cardDesign = null }) {
  const w = Math.round((36 + offset) * scale), h = Math.round(52 * scale);
  return (
    <div style={{ position: 'relative', width: w, height: h + 4, flexShrink: 0 }}>
      {showCards && (
        <div style={{ position: 'absolute', left: 0, top: 0, width: 36 + offset, height: 52, transform: scale !== 1 ? `scale(${scale})` : undefined, transformOrigin: 'top left' }}>
          {[0, 1].map(i => (
            <div key={i} style={{ position: 'absolute', left: i * offset, top: 0 }}>
              <Card design={cardDesign}
                key={`${dealKey}-${seatId}-${i}-${faceDown}`}
                card={faceDown ? null : cards[i] ?? null}
                faceDown={faceDown || !cards[i]}
                size="sm"
                flipIn={!faceDown && !!cards[i]}
              />
            </div>
          ))}
        </div>
      )}
      {(folded || lastAction) && (
        <span style={{ position: 'absolute', left: '50%', ...(actionAtTop && !folded ? { top: -4 } : { bottom: 0 }), transform: 'translateX(-50%)', zIndex: 1 }}>
          {folded
            ? <span style={{ fontSize: 8, color: '#ef4444', fontWeight: 800, letterSpacing: '0.06em', background: 'rgba(0,0,0,0.6)', borderRadius: 999, padding: '0 5px', lineHeight: '13px', display: 'inline-block' }}>FOLD</span>
            : <ActionBubble text={lastAction} seatId={seatId} />}
        </span>
      )}
    </div>
  );
}
