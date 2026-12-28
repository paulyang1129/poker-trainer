// The Bots tab's two ways to play: a cash table (buy in, stand up any time) or
// a Sit & Go tournament (pay an entry, rising blinds, last one standing wins).
const MODES = [
  { id: 'cash', label: 'Cash table' },
  { id: 'sng', label: 'Sit & Go' },
];

export default function TableModeSwitch({ mode, onChange }) {
  return (
    <div className="flex" role="group" aria-label="Game type" style={{ borderBottom: '1px solid var(--lobby-line)' }}>
      {MODES.map(m => {
        const on = m.id === mode;
        return (
          <button
            key={m.id}
            data-testid={`mode-${m.id}`}
            aria-pressed={on}
            onClick={() => onChange(m.id)}
            className="flex-1 font-medium text-[16px] transition-colors duration-150 hover:bg-white/5"
            style={{
              minHeight: 48,
              background: on ? 'var(--lobby-red-deep)' : 'transparent',
              color: on ? '#fff' : 'var(--lobby-muted)',
              borderBottom: `3px solid ${on ? 'var(--lobby-red)' : 'transparent'}`,
              marginBottom: -1,
            }}
          >
            {m.label}
          </button>
        );
      })}
    </div>
  );
}
