// Visual progress bar showing hand strength tier and percentage for the Hand Evaluator.

// Gradient colours keyed by tier — must be full class strings so Tailwind JIT includes them.
const GRADIENTS = {
  weak:    'from-slate-400 to-slate-500',
  medium:  'from-blue-400 to-indigo-500',
  strong:  'from-violet-500 to-pink-500',
  monster: 'from-yellow-400 to-amber-500',
};

const TIER_LABEL = {
  weak:    '😐 Weak',
  medium:  '🙂 Decent',
  strong:  '💪 Strong',
  monster: '🔥 Monster',
};

export default function StrengthMeter({ pct, tier }) {
  const gradient = GRADIENTS[tier] || GRADIENTS.weak;
  const label = TIER_LABEL[tier] || '';

  return (
    <div className="space-y-2">
      <div className="flex justify-between items-center text-xs">
        <span className="text-gray-400 uppercase tracking-widest">Hand Strength</span>
        <span className="text-gray-300 font-mono">{pct}%</span>
      </div>

      {/* Bar track */}
      <div className="relative h-3 bg-gray-800 rounded-full overflow-hidden">
        <div
          className={`h-full rounded-full bg-gradient-to-r ${gradient} transition-all duration-500 ease-out`}
          style={{ width: `${pct}%` }}
        />
      </div>

      <div className="flex justify-between text-[10px] text-gray-600">
        <span>High Card</span>
        <span className="text-gray-400 text-[11px]">{label}</span>
        <span>Royal Flush</span>
      </div>
    </div>
  );
}
