// Asks before leaving a hand that's still being played (Stand Up, or switching
// tabs). Leaving folds the hand, so the player should choose that knowingly.
// altLabel/onAlt: an optional third choice, shown full width above the other two.
// Back keeps playing (backClose: false for the app's own leave question, which
// Back itself opened).
import useDialogFocus from './useDialogFocus';
import useBackClose from './useBackClose';
import YourTurnStrip from './YourTurnStrip';

export default function LeaveConfirm({ title = 'Leave this hand?', body, confirmLabel = 'Fold and leave', onConfirm, onCancel, altLabel, onAlt, backClose = true }) {
  const dialogRef = useDialogFocus();
  useBackClose(onCancel, backClose);
  return (
    <div
      ref={dialogRef}
      data-testid="leave-confirm"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      className="fixed inset-0 z-50 flex items-center justify-center px-4"
      style={{ background: 'rgba(0,0,0,0.6)' }}
      onClick={onCancel}
    >
      <div
        className="w-full max-w-xs rounded-2xl border p-5 space-y-4"
        style={{ background: '#141418', borderColor: 'rgba(255,255,255,0.1)' }}
        onClick={e => e.stopPropagation()}
      >
        <YourTurnStrip onBack={onCancel} className="-mx-5 -mt-5 rounded-t-2xl" />
        <div className="space-y-1.5">
          <p className="text-sm font-bold text-white">{title}</p>
          {body && <p className="text-xs text-gray-400 leading-relaxed">{body}</p>}
        </div>
        {altLabel && (
          <button
            data-testid="leave-confirm-alt"
            onClick={onAlt}
            className="w-full rounded-xl py-2.5 text-xs font-bold border"
            style={{ color: '#fde68a', borderColor: 'rgba(240,165,0,0.45)', background: 'rgba(240,165,0,0.08)' }}
          >
            {altLabel}
          </button>
        )}
        <div className="grid grid-cols-2 gap-2">
          <button
            onClick={onCancel}
            data-autofocus
            className="rounded-xl py-2.5 text-xs font-bold border"
            style={{ color: '#e5e7eb', borderColor: 'rgba(255,255,255,0.14)', background: 'rgba(255,255,255,0.04)' }}
          >
            Keep playing
          </button>
          <button
            data-testid="leave-confirm-yes"
            onClick={onConfirm}
            className="rounded-xl py-2.5 text-xs font-bold"
            style={{ color: '#fff', background: '#b91c1c' }}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
