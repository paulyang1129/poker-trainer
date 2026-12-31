// Copy a hand as text (engine/handText.js) to paste into a chat. Uses the
// clipboard where the browser allows it; otherwise shows the text in a box to
// select and copy by hand.
import { useState } from 'react';

export default function CopyHandButton({ getText, testId = 'copy-hand', className = '', label = 'Copy hand as text' }) {
  const [state, setState] = useState('idle'); // idle | copied | manual
  const [text, setText] = useState('');
  const copy = async () => {
    const t = getText();
    setText(t);
    try {
      if (!navigator.clipboard?.writeText) throw new Error('no clipboard');
      await navigator.clipboard.writeText(t);
      setState('copied');
      setTimeout(() => setState(s => (s === 'copied' ? 'idle' : s)), 2000);
    } catch {
      setState('manual');
    }
  };
  return (
    <div className="space-y-2">
      <button type="button" data-testid={testId} onClick={copy}
        className={className || 'lobby-btn-outline w-full px-4 text-sm'} style={{ minHeight: 40 }}>
        {state === 'copied' ? 'Copied' : label}
      </button>
      <span role="status" className="sr-only">{state === 'copied' ? 'Hand copied' : ''}</span>
      {state === 'manual' && (
        <textarea data-testid={`${testId}-text`} readOnly value={text} rows={Math.min(10, text.split('\n').length + 1)}
          onFocus={(e) => e.target.select()} aria-label="Hand as text"
          className="w-full rounded-lg bg-black/40 border p-2 text-[12px] text-gray-200 font-mono"
          style={{ borderColor: 'var(--lobby-line)' }} />
      )}
    </div>
  );
}
