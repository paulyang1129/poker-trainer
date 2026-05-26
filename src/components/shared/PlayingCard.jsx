// Reusable playing card rendered in three sizes: sm (picker/community), md (hole cards), lg (table slot).
import { RANK_LABEL } from '../../lib/handEvaluator';

const SUIT_SYMBOL = { s: '♠', h: '♥', d: '♦', c: '♣' };
const IS_RED = { h: true, d: true, s: false, c: false };

// size: 'sm' (card picker / community) | 'md' (hole cards on table) | 'lg' (table slot)
// animDelay (ms): slide-in deal animation with this delay; undefined = no animation
// flipIn: face-up reveal animation (community / showdown)
export default function PlayingCard({ card, size = 'lg', disabled = false, active = false, onClick, animDelay, flipIn = false }) {
  const { rank, suit } = card;
  const red = IS_RED[suit];
  const label = RANK_LABEL[rank];
  const sym = SUIT_SYMBOL[suit];

  const textColor = red ? 'text-red-600' : 'text-gray-900';

  let containerCls =
    'relative rounded-lg bg-white select-none font-bold transition-all duration-150 ';

  if (size === 'sm') {
    containerCls += 'w-9 h-[52px] text-[11px] flex-shrink-0 ';
  } else if (size === 'md') {
    containerCls += 'w-12 h-[70px] flex-shrink-0 ';
  } else {
    containerCls += 'w-16 h-24 ';
  }

  if (disabled) {
    containerCls += 'opacity-25 cursor-default shadow-none ';
  } else if (active) {
    containerCls += 'cursor-pointer shadow-lg ring-2 ring-yellow-400 scale-105 ';
  } else {
    containerCls += 'cursor-pointer shadow-md hover:shadow-xl hover:scale-110 ';
  }

  let animCls = '';
  const animStyle = {};
  if (animDelay !== undefined) {
    animCls = ' card-deal';
    animStyle.animationDelay = `${animDelay}ms`;
  } else if (flipIn) {
    animCls = ' card-flip';
  }

  return (
    <div className={containerCls + animCls} style={animStyle} onClick={!disabled ? onClick : undefined}>
      {size === 'sm' ? (
        // Compact layout for card picker / community cards
        <div className={`h-full flex flex-col items-center justify-center gap-0 ${textColor}`}>
          <span className="font-extrabold leading-none text-[12px]">{label}</span>
          <span className="leading-none text-[11px]">{sym}</span>
        </div>
      ) : size === 'md' ? (
        // Medium layout for player hole cards on the table
        <>
          <div className={`absolute top-1 left-1 leading-none ${textColor}`}>
            <div className="text-xs font-extrabold">{label}</div>
            <div className="text-[10px]">{sym}</div>
          </div>
          <div className={`absolute inset-0 flex items-center justify-center text-2xl ${textColor}`}>
            {sym}
          </div>
          <div className={`absolute bottom-1 right-1 leading-none rotate-180 ${textColor}`}>
            <div className="text-xs font-extrabold">{label}</div>
            <div className="text-[10px]">{sym}</div>
          </div>
        </>
      ) : (
        // Full layout for large table slots
        <>
          <div className={`absolute top-1 left-1.5 leading-none ${textColor}`}>
            <div className="text-sm font-extrabold">{label}</div>
            <div className="text-xs">{sym}</div>
          </div>
          <div className={`absolute inset-0 flex items-center justify-center text-3xl ${textColor}`}>
            {sym}
          </div>
          <div className={`absolute bottom-1 right-1.5 leading-none rotate-180 ${textColor}`}>
            <div className="text-sm font-extrabold">{label}</div>
            <div className="text-xs">{sym}</div>
          </div>
        </>
      )}
    </div>
  );
}
