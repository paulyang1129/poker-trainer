// shortcuts.js — whether a key press may act as a table shortcut.
//
// Keys only act when nothing else wants them: not while typing in a box, not with
// Ctrl / Cmd / Alt held (browser shortcuts), and not while a panel (Help,
// Settings, a dialog) is open over the table. A shortcut never does anything the
// matching button couldn't do at that moment: the callers check the button.

function typingIn(el) {
  if (!el || typeof el !== 'object') return false;
  const tag = (el.tagName || '').toLowerCase();
  if (tag === 'textarea' || tag === 'select') return true;
  if (tag === 'input') {
    const type = (el.type || 'text').toLowerCase();
    return !['button', 'checkbox', 'radio', 'range', 'submit', 'reset'].includes(type);
  }
  return !!el.isContentEditable;
}

export function shortcutAllowed(e) {
  if (!e || e.defaultPrevented || e.repeat) return false;
  if (e.ctrlKey || e.metaKey || e.altKey) return false;
  if (typingIn(e.target) || typingIn(typeof document !== 'undefined' ? document.activeElement : null)) return false;
  if (typeof document !== 'undefined' && document.querySelector('[role="dialog"][aria-modal="true"]')) return false;
  return true;
}

// The key's meaning at the action buttons: 'fold' | 'call' | 'raise' | null.
export function actionKey(key) {
  const k = String(key || '').toLowerCase();
  if (k === 'f') return 'fold';
  if (k === 'c' || k === 'k') return 'call';
  if (k === 'r' || k === 'b') return 'raise';
  return null;
}

// Whether an element is on screen (not inside a display:none parent).
export function onScreen(el) {
  return !!el && el.getClientRects().length > 0;
}
