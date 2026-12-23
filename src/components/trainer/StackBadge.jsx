// The stack depth of a practice situation, as a colored pill: red for short
// stacks, amber for middle, green for deep. Shown on the situation banner and in
// the review, so the depth is never missed when the right play depends on it.
const TONE = {
  short:       'bg-red-500/15 border-red-400/50 text-red-200',
  mid:         'bg-amber-500/15 border-amber-400/50 text-amber-200',
  deep:        'bg-emerald-500/15 border-emerald-400/50 text-emerald-200',
  'very-deep': 'bg-sky-500/15 border-sky-400/50 text-sky-200',
};

// compact: the short label (depth.short, when given) and no band word, for a
// crowded banner; the colour still shows the band.
export default function StackBadge({ depth, className = '', compact = false }) {
  if (!depth) return null;
  return (
    <span
      data-testid="stack-badge"
      data-band={depth.band}
      className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-bold tabular-nums whitespace-nowrap ${TONE[depth.band] ?? TONE.deep} ${className}`}
    >
      {compact ? depth.short ?? depth.label : depth.label}
      {!compact && <span className="font-medium opacity-80">· {depth.bandLabel}</span>}
    </span>
  );
}
