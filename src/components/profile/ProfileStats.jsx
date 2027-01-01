// The player's lifetime stats in the profile menu: every hand played at the
// Trainer, the Bots table and Friends tables, all together or one at a time.
// The numbers come from engine/playerStats.js; storage keeps them (no reset).
import { useEffect, useState } from 'react';
import ResultsGraph from './ResultsGraph';
import { loadPlayerStats } from '../../platform/storage';
import { modeTotals, statLines, playStyle, STYLE_MIN_HANDS } from '../../engine/playerStats.js';

const MODES = [
  { id: 'all', label: 'All' },
  { id: 'trainer', label: 'Trainer' },
  { id: 'bots', label: 'Bots' },
  { id: 'friends', label: 'Friends' },
];

const pctText = (v) => (v == null ? '—' : `${v}%`);
const bbText = (v) => {
  // One decimal for small results, whole big blinds once it's 100 or more.
  const n = Math.abs(v) >= 100 ? Math.round(v) : Math.round(v * 10) / 10;
  return `${n > 0 ? '+' : ''}${n.toLocaleString()} BB`;
};

// The three top tiles are narrow (about 80px): longer values step down a size so they stay on one line.
const bigSize = (value) => {
  const n = String(value).length;
  return n <= 5 ? 20 : n <= 8 ? 16 : 13;
};

function Tile({ label, value, hint, color = '#fff', testId, big = false }) {
  return (
    <div data-testid={testId} title={hint}
      style={{ background: '#111115', borderRadius: 8, padding: big ? '8px 6px' : '7px 10px', textAlign: big ? 'center' : 'left' }}>
      <div style={{ fontSize: 10, color: 'var(--lobby-muted)', textTransform: 'uppercase', letterSpacing: '0.08em', marginBottom: 3 }}>{label}</div>
      <div data-testid={testId && `${testId}-value`}
        style={{
          fontSize: big ? bigSize(value) : 17, fontWeight: 800, color,
          fontVariantNumeric: 'tabular-nums', lineHeight: 1.1, whiteSpace: 'nowrap',
        }}>
        {value}
      </div>
      {!big && hint && <div style={{ fontSize: 10, color: 'var(--lobby-muted)', marginTop: 3, lineHeight: 1.3 }}>{hint}</div>}
    </div>
  );
}

export default function ProfileStats() {
  const [stats, setStats] = useState(() => loadPlayerStats());
  const [mode, setMode] = useState('all');

  // A hand that finishes while the profile is open shows up straight away.
  useEffect(() => {
    const onChange = () => setStats(loadPlayerStats());
    window.addEventListener('poker-player-stats-changed', onChange);
    return () => window.removeEventListener('poker-player-stats-changed', onChange);
  }, []);

  const totals = modeTotals(stats, mode);
  const l = statLines(totals);
  const style = playStyle(totals);
  const showAccuracy = (mode === 'all' || mode === 'trainer') && l.accuracy != null;

  return (
    <div data-testid="profile-stats" style={{ padding: '12px 16px' }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
        <p style={{ fontSize: 10, color: 'var(--lobby-muted)', textTransform: 'uppercase', letterSpacing: '0.2em' }}>Your stats</p>
        {style && (
          <span data-testid="stat-style" title="Your play style from how many hands you play and how often you bet or raise"
            style={{ fontSize: 11, fontWeight: 700, color: '#f0a500' }}>{style}</span>
        )}
      </div>

      <div role="tablist" aria-label="Stats for" style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 4, marginBottom: 10 }}>
        {MODES.map(m => {
          const on = m.id === mode;
          return (
            <button key={m.id} role="tab" aria-selected={on} data-testid={`profile-stats-mode-${m.id}`}
              onClick={() => setMode(m.id)}
              style={{
                background: on ? '#2a2a32' : 'transparent', color: on ? '#fff' : '#777',
                border: `1px solid ${on ? '#3a3a44' : '#2a2a32'}`, borderRadius: 999,
                padding: '5px 0', fontSize: 11, fontWeight: 700, cursor: 'pointer', minHeight: 30,
              }}>
              {m.label}
            </button>
          );
        })}
      </div>

      {l.hands === 0 ? (
        <p data-testid="profile-stats-empty" style={{ fontSize: 12, color: '#6b7280', textAlign: 'center', padding: '10px 0' }}>
          {mode === 'all' ? 'Play a hand and your stats start here.' : `No ${MODES.find(m => m.id === mode).label} hands yet.`}
        </p>
      ) : (
        <>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 6, marginBottom: 6 }}>
            <Tile big testId="stat-hands" label="Hands" value={l.hands.toLocaleString()} hint="Hands you were dealt into" />
            <Tile big testId="stat-win-rate" label="Won" value={pctText(l.winRate)} color="#10b981"
              hint="Hands you finished with more chips than you started" />
            <Tile big testId="stat-net" label="Net" value={bbText(l.netBB)}
              color={l.netBB > 0 ? '#10b981' : l.netBB < 0 ? '#f87171' : '#fff'}
              hint="Chips won or lost, in big blinds, so every stake counts the same" />
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
            <Tile testId="stat-vpip" label="Plays hands" value={pctText(l.vpip)} hint="Calls or raises before the flop (VPIP)" />
            <Tile testId="stat-pfr" label="Raises preflop" value={pctText(l.pfr)} hint="Raises before the flop (PFR)" />
            <Tile testId="stat-aggression" label="Aggression" value={pctText(l.aggression)} hint="Bets and raises, not calls" />
            <Tile testId="stat-saw-flop" label="Sees the flop" value={pctText(l.sawFlop)} hint="Still in when the flop comes" />
            <Tile testId="stat-showdown" label="Showdowns won" value={pctText(l.showdownWin)} hint="Pots won when cards are shown" />
            <Tile testId="stat-biggest" label="Biggest win" value={l.biggestWin > 0 ? `$${l.biggestWin.toLocaleString()}` : '—'}
              hint="Most chips won in one hand" />
            {showAccuracy && (
              <Tile testId="stat-accuracy" label="Trainer grade" value={pctText(l.accuracy)} color="#10b981"
                hint="Trainer decisions graded right" />
            )}
          </div>
          <ResultsGraph mode={mode} />
          {!style && (
            <p style={{ fontSize: 10, color: 'var(--lobby-muted)', marginTop: 8, textAlign: 'center' }}>
              Your play style shows after {STYLE_MIN_HANDS} hands.
            </p>
          )}
        </>
      )}
    </div>
  );
}
