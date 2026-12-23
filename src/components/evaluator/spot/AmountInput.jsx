// A box for an amount in the hand's own units (big blinds or chips). The hand
// keeps big blinds; this box shows and takes the unit the player counts in,
// and keeps what they type while they type it.
import { useEffect, useRef, useState } from 'react';

export default function AmountInput({ value, onChange, money, testId, label, placeholder, className = '', min = 0, step = 'any', fallback }) {
  const shown = v => (v === '' || v == null || Number.isNaN(Number(v)) ? '' : String(money.fromBB(Number(v))));
  const [text, setText] = useState(() => shown(value));
  const focused = useRef(false);
  // Outside changes (a quick pick, other units) show at once unless the box is being typed in.
  useEffect(() => { if (!focused.current) setText(shown(value)); }, [value, money.chips, money.blinds.bb]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <input type="number" inputMode="decimal" min={min} step={step} data-testid={testId} aria-label={label}
      placeholder={placeholder} value={text}
      onFocus={() => { focused.current = true; }}
      onChange={e => {
        setText(e.target.value);
        const n = Number(e.target.value);
        onChange(e.target.value === '' ? '' : n > 0 ? money.toBB(n) : '');
      }}
      onBlur={() => {
        focused.current = false;
        if (fallback != null && !(Number(value) > 0)) { onChange(fallback); setText(shown(fallback)); } else setText(shown(value));
      }}
      className={className} />
  );
}
