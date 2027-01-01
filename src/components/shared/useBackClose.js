// useBackClose — the browser's Back button closes this sheet or dialog
// (ui/backStack.js). While open, it holds a history entry; Back calls onClose
// and the page stays. Closing it any other way gives the entry back.
// open: false while the dialog isn't shown (for a component that stays mounted).
import { useEffect, useRef } from 'react';
import { backStack } from '../../ui/backStack.js';

export default function useBackClose(onClose, open = true) {
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    if (!open) return undefined;
    const stack = backStack();
    if (!stack) return undefined;
    return stack.push(() => closeRef.current?.());
  }, [open]);
}
