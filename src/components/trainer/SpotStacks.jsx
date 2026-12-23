// Every player's stack at the start of a multiway practice spot, in big blinds
// and seat order from the button, so the different depths are seen at a glance.
// Your own stack is highlighted; players who folded before your decision are
// dimmed. Shown on the situation banner.
// inline: the chips flow into the parent's row (beside the stack badge).
export default function SpotStacks({ seats, folded = [], className = '', inline = false }) {
  if (!seats?.length) return null;
  return (
    <div data-testid="spot-stacks" className={inline ? 'contents' : `flex flex-wrap gap-1 ${className}`} aria-label="Stacks at the start of the hand">
      {seats.map((s, i) => (
        <span key={s.pos} data-testid="spot-stack" data-pos={s.pos} data-hero={s.hero ? 'true' : undefined}
          className={`inline-flex items-baseline gap-1 rounded-md border px-1.5 py-px text-[10px] tabular-nums
            ${s.hero ? 'border-amber-400/60 bg-amber-500/15 text-amber-200 font-bold'
              : folded.includes(i) ? 'border-white/5 bg-white/[0.02] text-gray-600 line-through decoration-gray-600/60'
              : 'border-white/10 bg-white/5 text-gray-300'}`}>
          <span className="font-semibold">{s.hero ? `You ${s.pos}` : s.pos}</span>
          <span>{s.stackBB} BB</span>
        </span>
      ))}
    </div>
  );
}
