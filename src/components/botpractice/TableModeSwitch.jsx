// The Bots tab's two ways to play: a cash table (buy in, stand up any time) or
// a Sit & Go tournament (pay an entry, rising blinds, last one standing wins).
const MODES = [
  { id: 'cash', label: 'Cash table' },
  { id: 'sng', label: 'Sit & Go' },
];

export default function TableModeSwitch({ mode, onChange }) {
  return (
    <div className="flex rounded-2xl border p-1 gap-1" role="group" aria-label="Game type"
      style={{ background: 'rgba(255,255,255,0.04)', borderColor: 'rgba(255,255,255,0.1)' }}>
      {MODES.map(m => {
        const on = m.id === mode;
        return (
          <button
            key={m.id}
            data-testid={`mode-${m.id}`}
            aria-pressed={on}
            onClick={() => onChange(m.id)}
            className="flex-1 rounded-xl font-bold text-sm transition-all duration-150 active:scale-[0.98]"
            style={{
              minHeight: 44,
              background: on ? '#c02020' : 'transparent',
              color: on ? '#fff' : '#9ca3af',
              boxShadow: on ? '0 2px 10px rgba(224,48,48,0.3)' : 'none',
            }}
          >
            {m.label}
          </button>
        );
      })}
    </div>
  );
}
