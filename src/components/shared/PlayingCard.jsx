// Reusable playing card rendered in three sizes: sm (picker/community), md (hole cards), lg (table slot).
import { RANK_LABEL } from '../../lib/handEvaluator';

const SUIT_SYMBOL = { s: '♠', h: '♥', d: '♦', c: '♣' };
const IS_RED = { h: true, d: true, s: false, c: false };

// Thin overlay that sharpens the card edge — gives cards physical depth at all sizes.
function CardEdge() {
  return (
    <div style={{
      position: 'absolute', inset: 0,
      border: '1px solid rgba(0,0,0,0.07)',
      borderRadius: 'inherit',
      pointerEvents: 'none',
      zIndex: 10,
    }} />
  );
}

// size: 'sm' (card picker / community) | 'md' (hole cards on table) | 'lg' (table slot)
// animDelay (ms): slide-in deal animation; undefined = no animation
// flipIn: face-up reveal animation (community / showdown)
export default function PlayingCard({ card, size = 'lg', disabled = false, active = false, onClick, animDelay, flipIn = false }) {
  const { rank, suit } = card;
  const red = IS_RED[suit];
  const label = RANK_LABEL[rank];
  const sym = SUIT_SYMBOL[suit];

  // Casino card ink — deep crimson for red suits, near-black for black
  const ink = red ? '#b91c1c' : '#0f0f0f';

  const baseShadow = disabled
    ? {}
    : active
      ? { boxShadow: '0 0 0 2.5px #facc15, 0 0 18px rgba(250,204,21,0.5), 0 4px 14px rgba(0,0,0,0.5)' }
      : { boxShadow: '0 2px 10px rgba(0,0,0,0.4), 0 1px 3px rgba(0,0,0,0.25)' };

  // Warm ivory paper — casino card stock feel
  const baseStyle = {
    background: 'linear-gradient(150deg, #fffef8 0%, #fdf8ec 100%)',
    ...baseShadow,
  };

  let containerCls = 'relative rounded-lg select-none transition-all duration-150 overflow-hidden ';

  if (size === 'sm')      containerCls += 'w-9 h-[52px] flex-shrink-0 ';
  else if (size === 'md') containerCls += 'w-12 h-[70px] flex-shrink-0 ';
  else                    containerCls += 'w-16 h-24 ';

  if (disabled)      containerCls += 'opacity-25 cursor-default ';
  else if (active)   containerCls += 'cursor-pointer scale-105 ';
  else               containerCls += 'cursor-pointer hover:scale-110 ';

  const animStyle = { ...baseStyle };
  let animCls = '';
  if (animDelay !== undefined) {
    animCls = ' card-deal';
    animStyle.animationDelay = `${animDelay}ms`;
  } else if (flipIn) {
    animCls = ' card-flip';
  }

  // ── sm ── compact: centered rank + suit
  if (size === 'sm') {
    return (
      <div className={containerCls + animCls} style={animStyle} onClick={!disabled ? onClick : undefined}>
        <CardEdge />
        {/* Top-left micro index */}
        <div style={{ color: ink, position: 'absolute', top: 3, left: 4, lineHeight: 1 }}>
          <div style={{ fontSize: 9, fontWeight: 900 }}>{label}</div>
          <div style={{ fontSize: 7.5, fontWeight: 700 }}>{sym}</div>
        </div>
        {/* Center suit */}
        <div style={{ color: ink, fontSize: 16, fontWeight: 900, lineHeight: 1 }}
          className="absolute inset-0 flex items-center justify-center">
          {sym}
        </div>
        {/* Bottom-right micro index */}
        <div style={{ color: ink, position: 'absolute', bottom: 3, right: 4, lineHeight: 1, transform: 'rotate(180deg)' }}>
          <div style={{ fontSize: 9, fontWeight: 900 }}>{label}</div>
          <div style={{ fontSize: 7.5, fontWeight: 700 }}>{sym}</div>
        </div>
      </div>
    );
  }

  // ── md ── hole card on table: corner indices + large center suit
  if (size === 'md') {
    return (
      <div className={containerCls + animCls} style={animStyle} onClick={!disabled ? onClick : undefined}>
        <CardEdge />
        <div style={{ color: ink, position: 'absolute', top: 3, left: 4, lineHeight: 1 }}>
          <div style={{ fontSize: 11, fontWeight: 900 }}>{label}</div>
          <div style={{ fontSize: 9, fontWeight: 700 }}>{sym}</div>
        </div>
        <div style={{ color: ink, fontSize: 26, fontWeight: 900 }}
          className="absolute inset-0 flex items-center justify-center">
          {sym}
        </div>
        <div style={{ color: ink, position: 'absolute', bottom: 3, right: 4, lineHeight: 1, transform: 'rotate(180deg)' }}>
          <div style={{ fontSize: 11, fontWeight: 900 }}>{label}</div>
          <div style={{ fontSize: 9, fontWeight: 700 }}>{sym}</div>
        </div>
      </div>
    );
  }

  // ── lg ── evaluator slot: full casino card layout
  return (
    <div className={containerCls + animCls} style={animStyle} onClick={!disabled ? onClick : undefined}>
      <CardEdge />
      <div style={{ color: ink, position: 'absolute', top: 5, left: 6, lineHeight: 1 }}>
        <div style={{ fontSize: 14, fontWeight: 900 }}>{label}</div>
        <div style={{ fontSize: 11, fontWeight: 700 }}>{sym}</div>
      </div>
      <div style={{ color: ink, fontSize: 34, fontWeight: 900 }}
        className="absolute inset-0 flex items-center justify-center">
        {sym}
      </div>
      <div style={{ color: ink, position: 'absolute', bottom: 5, right: 6, lineHeight: 1, transform: 'rotate(180deg)' }}>
        <div style={{ fontSize: 14, fontWeight: 900 }}>{label}</div>
        <div style={{ fontSize: 11, fontWeight: 700 }}>{sym}</div>
      </div>
    </div>
  );
}
