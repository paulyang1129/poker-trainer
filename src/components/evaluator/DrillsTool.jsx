// Review → Drills: quick questions on the maths of a call (engine/oddsDrill.js).
// Pot odds (the equity a price needs), Equity (your hand against theirs) and
// Call or fold (both together). Instant answer with the working, a score and
// a streak for this visit.
import { useState } from 'react';
import Card from '../shared/Card';
import { Segmented } from '../shared/Sheet';
import { DRILLS } from '../../engine/oddsDrill';

function Hand({ label, cards }) {
  return (
    <div className="flex flex-col items-center gap-1">
      <span className="text-[11px] uppercase tracking-widest" style={{ color: 'var(--lobby-muted)' }}>{label}</span>
      <div className="flex gap-1">{cards.map((c, i) => <Card key={i} card={c} size="md" />)}</div>
    </div>
  );
}

export default function DrillsTool() {
  const [kind, setKind] = useState('price');
  const make = (k) => DRILLS.find(d => d.id === k).make(Math.random);
  const [q, setQ] = useState(() => make('price'));
  const [picked, setPicked] = useState(null);
  const [score, setScore] = useState({ right: 0, played: 0, streak: 0 });
  const switchTo = (k) => { setKind(k); setQ(make(k)); setPicked(null); };
  const choose = (id) => {
    if (picked) return;
    setPicked(id);
    const right = id === q.answer;
    setScore(s => ({ right: s.right + (right ? 1 : 0), played: s.played + 1, streak: right ? s.streak + 1 : 0 }));
  };
  const right = picked === q.answer;
  return (
    <div className="space-y-3" data-testid="drills-tool">
      <Segmented label="Drill" testId="drill-kind" value={kind} onChange={switchTo} options={DRILLS.map(d => ({ id: d.id, label: d.label }))} />
      <div className="flex items-center justify-between text-xs" style={{ color: 'var(--lobby-muted)' }}>
        <span data-testid="drill-score">{score.right} of {score.played} right</span>
        <span style={{ color: 'var(--lobby-gold)' }}>Streak {score.streak}</span>
      </div>
      <div className="lobby-panel p-4 space-y-3" data-testid="drill-question" data-kind={q.kind}>
        {q.board && (
          <div className="flex flex-wrap justify-center gap-4">
            <Hand label="You" cards={q.hero} />
            <Hand label="Board" cards={q.board} />
            <Hand label="Them" cards={q.them} />
          </div>
        )}
        <p className="text-sm font-bold text-white text-center">{q.text}</p>
        <div className="flex flex-wrap gap-2 justify-center">
          {q.options.map(o => (
            <button key={o.id} type="button" data-testid={`drill-option-${o.id}`} disabled={!!picked} onClick={() => choose(o.id)}
              className={picked === o.id ? 'lobby-btn px-4 text-sm' : 'lobby-btn-outline px-4 text-sm'}
              style={{ minHeight: 40, outline: picked && o.id === q.answer ? '2px solid var(--lobby-green)' : 'none', opacity: picked && picked !== o.id && o.id !== q.answer ? 0.5 : 1 }}>
              {o.label}
            </button>
          ))}
        </div>
        {picked && (
          <p data-testid="drill-result" data-right={right ? 'true' : 'false'} role="status" className="text-sm text-center" style={{ color: right ? 'var(--lobby-green)' : '#ff6b62' }}>
            <strong>{right ? 'Right.' : 'Not quite.'}</strong> <span className="text-gray-200">{q.explain}</span>
          </p>
        )}
      </div>
      {picked && <button type="button" data-testid="drill-next" onClick={() => { setQ(make(kind)); setPicked(null); }} className="lobby-btn w-full text-sm" style={{ minHeight: 42 }}>Next question</button>}
    </div>
  );
}
