// One way to show a panel over the page (Settings, Help, Your data, the
// welcome): a sheet from the bottom on phones, a centred dialog on bigger
// screens, like the shop. role="dialog" with its label, Esc closes, focus
// moves into it when it opens and goes back to what had it when it closes,
// Tab stays inside, the page behind doesn't scroll, and Back closes it.
import { useEffect, useRef } from 'react';
import useBackClose from './useBackClose';
import YourTurnStrip from './YourTurnStrip';

const FOCUSABLE = 'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

export default function Sheet({ label, title, onClose, children, testId, wide = false, footer = null, z = 320 }) {
  const ref = useRef(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useBackClose(() => closeRef.current?.());

  useEffect(() => {
    const before = document.activeElement;
    const html = document.documentElement;
    const overflow = html.style.overflow;
    html.style.overflow = 'hidden';
    // Focus the first thing to use, else the sheet itself.
    const el = ref.current;
    const first = el?.querySelector('[data-autofocus]') || el?.querySelector(FOCUSABLE);
    (first || el)?.focus?.({ preventScroll: true });
    const onKey = (e) => {
      if (e.key === 'Escape') { e.stopPropagation(); closeRef.current?.(); return; }
      if (e.key !== 'Tab' || !ref.current) return;
      const items = [...ref.current.querySelectorAll(FOCUSABLE)].filter(n => n.offsetParent !== null);
      if (!items.length) return;
      const a = items[0], b = items[items.length - 1];
      if (e.shiftKey && document.activeElement === a) { e.preventDefault(); b.focus(); }
      else if (!e.shiftKey && document.activeElement === b) { e.preventDefault(); a.focus(); }
    };
    document.addEventListener('keydown', onKey, true);
    return () => {
      document.removeEventListener('keydown', onKey, true);
      html.style.overflow = overflow;
      try { before?.focus?.({ preventScroll: true }); } catch {}
    };
  }, []);

  return (
    <div className="shop-overlay fixed inset-0 flex items-end sm:items-center justify-center px-3 pb-3 sm:pb-0"
      style={{ background: 'rgba(0,0,0,0.6)', zIndex: z }} onClick={() => closeRef.current?.()}>
      <div ref={ref} data-testid={testId} role="dialog" aria-modal="true" aria-label={label ?? title} tabIndex={-1}
        className={`shop-sheet w-full ${wide ? 'max-w-lg' : 'max-w-sm'} rounded-2xl border flex flex-col lobby-sheet`}
        style={{ background: 'var(--lobby-panel)', borderColor: 'var(--lobby-line)', outline: 'none' }}
        onClick={e => e.stopPropagation()}>
        <YourTurnStrip onBack={() => closeRef.current?.()} className="rounded-t-2xl shrink-0" />
        <div className="flex items-center justify-between gap-3 shrink-0 px-4 pt-4 pb-3" style={{ borderBottom: '1px solid var(--lobby-line)' }}>
          <h2 className="text-base font-bold text-white">{title ?? label}</h2>
          <button type="button" onClick={() => closeRef.current?.()} data-testid={testId ? `${testId}-close` : undefined}
            className="lobby-btn-outline text-sm px-4" style={{ minHeight: 36 }}>
            Done
          </button>
        </div>
        <div className="shop-sheet-body overflow-y-auto px-4 py-3">{children}</div>
        {footer && <div className="shrink-0 px-4 pb-4 pt-2" style={{ borderTop: '1px solid var(--lobby-line)' }}>{footer}</div>}
      </div>
    </div>
  );
}

// A row with a label, a line under it and a control on the right.
export function SettingRow({ label, hint, children, htmlFor }) {
  return (
    <div className="flex items-center justify-between gap-3 py-3" style={{ borderBottom: '1px solid var(--lobby-line)' }}>
      <div className="min-w-0">
        <label htmlFor={htmlFor} className="block text-sm font-semibold text-white">{label}</label>
        {hint && <p className="text-xs mt-0.5" style={{ color: 'var(--lobby-muted)' }}>{hint}</p>}
      </div>
      <div className="shrink-0">{children}</div>
    </div>
  );
}

// An on/off switch (a checkbox drawn as a pill).
export function Toggle({ id, checked, onChange, testId, label }) {
  return (
    <button id={id} type="button" role="switch" aria-checked={checked} aria-label={label} data-testid={testId}
      onClick={() => onChange(!checked)}
      className="relative rounded-full transition-colors"
      style={{ width: 46, height: 26, background: checked ? 'var(--lobby-red)' : '#3a3a40' }}>
      <span aria-hidden="true" className="absolute rounded-full bg-white transition-all"
        style={{ top: 3, left: checked ? 23 : 3, width: 20, height: 20 }} />
    </button>
  );
}

// A row of choices, one on (Normal / Fast / Off).
export function Segmented({ options, value, onChange, testId, label }) {
  return (
    <div role="radiogroup" aria-label={label} className="flex flex-wrap rounded-full p-0.5" style={{ background: '#2a2a30' }} data-testid={testId}>
      {options.map(o => (
        <button key={o.id} type="button" role="radio" aria-checked={value === o.id} data-value={o.id}
          onClick={() => onChange(o.id)}
          className="rounded-full px-3 text-xs font-bold"
          style={{ minHeight: 30, background: value === o.id ? 'var(--lobby-red)' : 'transparent', color: value === o.id ? '#fff' : 'var(--lobby-muted)' }}>
          {o.label}
        </button>
      ))}
    </div>
  );
}
