// Face-down card back — shown for opponent hole cards and unrevealed community cards.
export default function CardBack({ size = 'sm' }) {
  const w = size === 'md' ? 'w-12' : 'w-9';
  const h = size === 'md' ? 'h-[70px]' : 'h-[52px]';
  const symSize = size === 'md' ? 22 : 16;
  return (
    <div className={`${w} ${h} flex-shrink-0 rounded-md border-2 border-white/20 shadow-md overflow-hidden relative`}
      style={{ background: '#1a3870' }}>
      <div className="absolute inset-[2px] rounded-[3px]"
        style={{ background: 'repeating-linear-gradient(45deg,#1e4494 0,#1e4494 3px,#142d6a 3px,#142d6a 8px)' }} />
      <div className="absolute inset-[2px] rounded-[3px] border border-white/10 flex items-center justify-center">
        <span className="text-white/20 font-bold select-none" style={{ fontSize: symSize }}>♦</span>
      </div>
    </div>
  );
}
