// useTableSounds — the table's sounds, from what the table shows: a card turned
// face up (dealt: one, two or a flop's three), chips into the pot. Only for the table on screen (each mode
// stays mounted, hidden, when you switch tabs), and silent unless sounds are on in
// Settings (off by default in automated browsers). Your-turn, fold, check and win
// sounds come from the action buttons and the win banner.
import { useEffect, useRef } from 'react';
import { playSound } from '../../ui/sound';
import { onScreen } from '../../ui/shortcuts';

export default function useTableSounds(boxRef, pot) {
  const seen = useRef({ faceUp: null, pot: null });
  useEffect(() => {
    const box = boxRef.current;
    if (!box) return;
    const faceUp = box.querySelectorAll('[role="img"][aria-label]:not([aria-label="Face-down card"])').length;
    const prev = seen.current;
    const visible = onScreen(box) && (typeof document === 'undefined' || !document.hidden);
    if (visible && prev.faceUp != null && faceUp > prev.faceUp) {
      const more = faceUp - prev.faceUp;
      playSound(more >= 3 ? 'flop' : more === 2 ? 'deal2' : 'deal');
    }
    else if (visible && prev.pot != null && pot > prev.pot) playSound('chips');
    seen.current = { faceUp, pot };
  });
}
