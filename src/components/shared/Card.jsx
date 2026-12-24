// Unified card component — renders either a face-up card or the premium navy/gold card back.
// Pass faceDown={true} or omit card to show the back. Replaces PlayingCard + CardBack.
import { RANK_LABEL } from '../../engine/handEvaluator';
import { useSyncExternalStore } from 'react';
import { CARD_DESIGNS } from './Cosmetics';
import { getCardDesign, subscribeCardDesign } from '../../ui/cardDesign';

const SUIT_SYMBOL = { s: '♠', h: '♥', d: '♦', c: '♣' };
const IS_RED = { h: true, d: true, s: false, c: false };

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

// Deep navy / gold-diamond card back — Bot Practice visual standard.
// line: the pattern's color as 'r,g,b' (a card design from the item shop), gold by default.
function BackFace({ size, line = '198,161,40' }) {
  const r = (DIMS[size] || DIMS.lg).r;
  const roomy = size !== 'sm';
  const c = (a) => `rgba(${line},${a})`;
  return (
    <>
      <div style={{
        position: 'absolute', inset: 0,
        backgroundImage: [
          `repeating-linear-gradient(45deg,  ${c(0.16)} 0,${c(0.16)} 0.75px,transparent 0.75px,transparent 7px)`,
          `repeating-linear-gradient(-45deg, ${c(0.16)} 0,${c(0.16)} 0.75px,transparent 0.75px,transparent 7px)`,
        ].join(','),
      }} />
      <div style={{
        position: 'absolute',
        inset: roomy ? 4 : 3,
        borderRadius: r - 2,
        border: `1px solid ${c(0.35)}`,
        pointerEvents: 'none',
      }} />
      <div style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        <svg width={size === 'xl' ? 30 : roomy ? 22 : 16} height={size === 'xl' ? 30 : roomy ? 22 : 16} viewBox="0 0 22 22">
          <path d="M11 1 L21 11 L11 21 L1 11 Z" fill="none" stroke={c(0.65)} strokeWidth="1.25" />
          <path d="M11 5 L17 11 L11 17 L5 11 Z" fill={c(0.12)} stroke={c(0.45)} strokeWidth="0.75" />
          <circle cx="11" cy="11" r="1.5" fill={c(0.6)} />
        </svg>
      </div>
      <div style={{
        position: 'absolute', top: 0, left: 0, right: 0, height: '40%',
        borderRadius: `${r}px ${r}px 0 0`,
        background: 'linear-gradient(to bottom, rgba(255,255,255,0.05) 0%, transparent 100%)',
        pointerEvents: 'none',
      }} />
    </>
  );
}

const DIMS = {
  sm: { w: 36, h: 52, r: 6 },
  md: { w: 48, h: 70, r: 7 },
  lg: { w: 64, h: 96, r: 9 },
  xl: { w: 80, h: 116, r: 10 }, // computer screens: your cards and the Trainer's board on a tall window
};

// Face sizes: corner rank and suit, and the centre symbol, per card size.
const FACE = {
  sm: { pad: [3, 4], rank: 9, suit: 7.5, mid: 16 },
  md: { pad: [3, 4], rank: 11, suit: 9, mid: 26 },
  lg: { pad: [5, 6], rank: 14, suit: 11, mid: 34 },
  xl: { pad: [6, 7], rank: 18, suit: 14, mid: 44 },
};

// card: { rank, suit } object, or null
// faceDown: show the card back even if card is provided
// size: 'sm' | 'md' | 'lg' | 'xl'
// animDelay (ms): deal slide-in animation; undefined = no deal animation
// flipIn: face-up reveal flip animation (showdown / community card reveal)
// disabled, active, onClick: picker/slot interaction states
// design: a card design id from the item shop; left out = the design you
// picked (ui/cardDesign.js), null = the standard deck
export default function Card({
  design,
  card,
  faceDown = false,
  size = 'lg',
  disabled = false,
  active = false,
  onClick,
  animDelay,
  flipIn = false,
}) {
  const mine = useSyncExternalStore(subscribeCardDesign, getCardDesign, getCardDesign);
  const designId = design === undefined ? mine : design;
  const isBack = faceDown || !card;
  const look = designId ? CARD_DESIGNS[designId] : null;
  const { w, h, r } = DIMS[size] || DIMS.lg;

  const animStyle = {};
  let animCls = '';
  if (animDelay !== undefined) {
    animCls = ' card-deal';
    animStyle.animationDelay = `${animDelay}ms`;
  } else if (flipIn) {
    animCls = ' card-flip';
  }

  const scaleHover = !disabled && onClick && !isBack ? ' hover:scale-110' : '';
  const scaleActive = active ? ' scale-105' : '';
  const opacityCls = disabled ? ' opacity-25' : '';
  const cursorCls = disabled ? ' cursor-default' : onClick ? ' cursor-pointer' : '';
  const containerCls = `relative select-none overflow-hidden transition-all duration-150 flex-shrink-0${opacityCls}${scaleActive}${scaleHover}${cursorCls}${animCls}`;

  const baseLayout = { width: w, height: h, borderRadius: r, ...animStyle };

  if (isBack) {
    return (
      <div
        data-card="" className={containerCls}
        style={{
          ...baseLayout,
          background: look?.back?.bg || 'linear-gradient(145deg, #0d1f45 0%, #071228 100%)',
          border: `1.5px solid ${look?.back?.edge || 'rgba(198,161,40,0.5)'}`,
          boxShadow: 'inset 0 1px 2px rgba(255,255,255,0.06), 0 2px 10px rgba(0,0,0,0.5)',
        }}
        onClick={!disabled ? onClick : undefined}
        data-design={look?.back ? designId : undefined}
      >
        <BackFace size={size} line={look?.back?.line} />
      </div>
    );
  }

  const { rank, suit } = card;
  const red = IS_RED[suit];
  const label = RANK_LABEL[rank];
  const sym = SUIT_SYMBOL[suit];
  const face = look?.face;
  const ink = face?.ink?.[suit] || (red ? face?.red || '#b91c1c' : face?.black || '#0f0f0f');
  const f = FACE[size] || FACE.lg;

  const shadow = disabled
    ? {}
    : active
      ? { boxShadow: '0 0 0 2.5px #facc15, 0 0 18px rgba(250,204,21,0.5), 0 4px 14px rgba(0,0,0,0.5)' }
      : { boxShadow: '0 2px 10px rgba(0,0,0,0.4), 0 1px 3px rgba(0,0,0,0.25)' };

  const faceStyle = {
    ...baseLayout, ...shadow,
    background: face?.bg || 'linear-gradient(150deg, #fffef8 0%, #fdf8ec 100%)',
  };
  // A design's face is kept plain so it reads at a glance at table size: its
  // own background, ink and rank lettering, and on the bigger cards a thin
  // inner border. The small cards on the felt (opponents, a busy board) keep
  // the standard bold lettering and no border: at 36px wide anything more
  // turns to noise.
  const big = size !== 'sm';
  const text = { color: ink };
  const rankFont = big && face?.font ? face.font : undefined;
  const inset = big && face?.frame ? 2 : 0;
  const pad = inset ? [f.pad[0] + 1, f.pad[1] + 1] : f.pad;
  const corner = (flip) => (
    <div style={{
      ...text, position: 'absolute', lineHeight: 1, textAlign: 'center',
      ...(flip ? { bottom: pad[0], right: pad[1], transform: 'rotate(180deg)' } : { top: pad[0], left: pad[1] }),
    }}>
      <div style={{ fontSize: f.rank, fontWeight: 900, fontFamily: rankFont }}>{label}</div>
      <div style={{ fontSize: f.suit, fontWeight: 700 }}>{sym}</div>
    </div>
  );
  const middle = (
    <div style={{ ...text, fontSize: f.mid, fontWeight: 900, lineHeight: 1 }}
      className="absolute inset-0 flex items-center justify-center">{sym}</div>
  );

  return (
    <div data-card="" className={containerCls} style={faceStyle} onClick={!disabled ? onClick : undefined} data-face-up="true" data-design={face ? designId : undefined}>
      {inset > 0 && (
        <div aria-hidden="true" style={{
          position: 'absolute', inset, borderRadius: Math.max(2, r - inset), border: `1px solid ${face.frame}`, pointerEvents: 'none',
        }} />
      )}
      <CardEdge />
      {corner(false)}
      {middle}
      {corner(true)}
    </div>
  );
}
