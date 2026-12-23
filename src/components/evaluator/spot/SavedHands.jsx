// Hands you've reviewed, kept on this device so you can come back to one and
// compare. A hand is kept when you start a new one; the newest comes first.
import { useState } from 'react';

const when = t => {
  try { return new Date(t).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }); } catch { return ''; }
};

export default function SavedHands({ hands, onOpen, onDelete }) {
  const [open, setOpen] = useState(false);
  if (!hands.length) return null;
  return (
    <section data-testid="saved-hands" className="rounded-xl border border-white/10 bg-white/5">
      <button type="button" data-testid="saved-hands-toggle" aria-expanded={open} onClick={() => setOpen(!open)}
        className="w-full flex items-center justify-between px-3 py-2.5 text-left">
        <span className="text-[10px] uppercase tracking-widest text-gray-400 font-semibold">Hands you've reviewed ({hands.length})</span>
        <span className="text-[11px] font-semibold text-sky-300">{open ? 'Hide' : 'Show'}</span>
      </button>
      {open && (
        <ul className="px-2 pb-2 space-y-1">
          {hands.map(h => (
            <li key={h.id} className="flex items-center gap-2 rounded-lg bg-black/25 px-2.5 py-2">
              <button type="button" data-testid={`saved-hand-${h.id}`} onClick={() => onOpen(h)} className="flex-1 min-w-0 text-left">
                <span className="block text-sm font-semibold text-white truncate">{h.title}</span>
                <span className="block text-[11px] text-gray-400">{when(h.savedAt)}{h.line ? ` · ${h.line}` : ''}</span>
              </button>
              <button type="button" aria-label={`Remove ${h.title}`} data-testid={`saved-hand-remove-${h.id}`} onClick={() => onDelete(h.id)}
                className="shrink-0 text-gray-500 hover:text-red-400 px-1.5" style={{ minHeight: 32 }}>✕</button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
