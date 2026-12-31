// useDialogFocus — keyboard focus for a dialog: on open, focus moves into it (its
// [data-autofocus] element, else the first button or field); Tab and Shift+Tab
// stay inside it; on close, focus goes back to where it was. Return the ref and
// put it on the dialog's element. open: false while the dialog isn't shown (for a
// component that renders nothing until it is).
import { useEffect, useRef } from 'react';

export const FOCUSABLE = 'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

export default function useDialogFocus(open = true) {
  const ref = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    const before = document.activeElement;
    const el = ref.current;
    if (el && !el.contains(document.activeElement)) {
      const first = el.querySelector('[data-autofocus]') || el.querySelector(FOCUSABLE);
      try { (first || el).focus?.({ preventScroll: true }); } catch {}
    }
    const onKey = (e) => {
      if (e.key !== 'Tab' || !ref.current) return;
      const items = [...ref.current.querySelectorAll(FOCUSABLE)].filter(n => n.getClientRects().length > 0);
      if (!items.length) return;
      const a = items[0], b = items[items.length - 1];
      if (!ref.current.contains(document.activeElement)) { e.preventDefault(); (e.shiftKey ? b : a).focus(); }
      else if (e.shiftKey && document.activeElement === a) { e.preventDefault(); b.focus(); }
      else if (!e.shiftKey && document.activeElement === b) { e.preventDefault(); a.focus(); }
    };
    document.addEventListener('keydown', onKey, true);
    return () => {
      document.removeEventListener('keydown', onKey, true);
      try { if (before && document.contains(before)) before.focus?.({ preventScroll: true }); } catch {}
    };
  }, [open]);
  return ref;
}
