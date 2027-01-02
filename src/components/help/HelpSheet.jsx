// Help (the header's Help button, "What's this?" links, #help/<section>):
// how a hand works, hand rankings drawn with real cards, positions, the words
// the app uses, how each tab works, play chips, keyboard keys, feedback and the
// privacy and terms pages. Each section folds open; `section` opens one.
import { useEffect, useRef, useState } from 'react';
import Sheet from '../shared/Sheet';
import Card from '../shared/Card';
import PositionsDiagram from './PositionsDiagram';
import FeedbackForm from './FeedbackForm';
import { HELP_SECTIONS, HAND_STEPS, HAND_RANKINGS, POSITIONS, GLOSSARY, TAB_GUIDE, CHIP_FACTS, KEY_SHORTCUTS, SAFETY_FACTS, CONTACT_LINE } from './helpContent';
import { pageLinkProps } from '../../ui/route';

const muted = { color: 'var(--lobby-muted)' };

function Body({ id }) {
  if (id === 'hand') return (
    <ol className="list-decimal pl-5 space-y-1.5 text-sm text-gray-200">{HAND_STEPS.map((s, i) => <li key={i}>{s}</li>)}</ol>
  );
  if (id === 'rankings') return (
    <ol className="space-y-2.5" data-testid="help-rankings">
      {HAND_RANKINGS.map((h, i) => (
        <li key={h.name} data-ranking={h.name}>
          <p className="text-sm font-bold text-white">{i + 1}. {h.name}</p>
          <p className="text-xs mb-1" style={muted}>{h.what}</p>
          <div className="flex gap-1">{h.cards.map((c, j) => <Card key={j} card={c} size="sm" />)}</div>
        </li>
      ))}
    </ol>
  );
  if (id === 'positions') return (
    <div className="space-y-2">
      <PositionsDiagram />
      <dl className="space-y-1.5 text-sm">
        {POSITIONS.map(p => (
          <div key={p.id}><dt className="inline font-bold text-white">{p.id}, {p.name}: </dt><dd className="inline text-gray-300">{p.what}</dd></div>
        ))}
      </dl>
      <p className="text-xs" style={muted}>With fewer players, the early seats go first: heads-up there is only the button (who is also the small blind) and the big blind.</p>
    </div>
  );
  if (id === 'words') return (
    <dl className="space-y-2 text-sm" data-testid="help-glossary">
      {GLOSSARY.map(g => (
        <div key={g.term}><dt className="font-bold text-white">{g.term}</dt><dd className="text-gray-300">{g.what}</dd></div>
      ))}
    </dl>
  );
  if (id === 'tabs') return (
    <dl className="space-y-2 text-sm">
      {TAB_GUIDE.map(t => <div key={t.tab}><dt className="font-bold text-white">{t.tab}</dt><dd className="text-gray-300">{t.what}</dd></div>)}
    </dl>
  );
  if (id === 'chips') return <ul className="list-disc pl-5 space-y-1.5 text-sm text-gray-200">{CHIP_FACTS.map((f, i) => <li key={i}>{f}</li>)}</ul>;
  if (id === 'keys') return (
    <div className="text-sm space-y-1">
      <p className="text-xs mb-1" style={muted}>At any table on a computer, when it's your turn:</p>
      {KEY_SHORTCUTS.map(k => (
        <div key={k.keys} className="flex gap-3"><kbd className="font-mono font-bold text-white rounded px-1.5" style={{ background: '#2a2a30', minWidth: 52, textAlign: 'center' }}>{k.keys}</kbd><span className="text-gray-300">{k.what}</span></div>
      ))}
    </div>
  );
  if (id === 'contact') return (
    <div className="space-y-2 text-sm text-gray-200">
      <ul className="list-disc pl-5 space-y-1.5">{SAFETY_FACTS.map((f, i) => <li key={i}>{f}</li>)}</ul>
      <p data-testid="help-contact-line">{CONTACT_LINE}</p>
    </div>
  );
  if (id === 'feedback') return <FeedbackForm page="help" />;
  return null;
}

export default function HelpSheet({ section = '', onClose, onOpenSettings }) {
  const [open, setOpen] = useState(() => (HELP_SECTIONS.some(s => s.id === section) ? section : 'hand'));
  const refs = useRef({});
  useEffect(() => {
    if (!HELP_SECTIONS.some(s => s.id === section)) return;
    setOpen(section);
    const t = setTimeout(() => refs.current[section]?.scrollIntoView?.({ block: 'start' }), 30);
    return () => clearTimeout(t);
  }, [section]);

  return (
    <Sheet label="Help" testId="help-sheet" onClose={onClose} wide
      footer={(
        <div className="flex gap-4 text-xs flex-wrap" style={muted}>
          <a {...pageLinkProps('privacy')} onClick={(e) => { pageLinkProps('privacy').onClick(e); onClose(); }} className="underline" data-testid="help-privacy">Privacy</a>
          <a {...pageLinkProps('terms')} onClick={(e) => { pageLinkProps('terms').onClick(e); onClose(); }} className="underline" data-testid="help-terms">Terms</a>
          {onOpenSettings && <button type="button" className="underline" onClick={onOpenSettings} data-testid="help-settings">Settings</button>}
        </div>
      )}>
      <div className="space-y-1.5">
        {HELP_SECTIONS.map(s => {
          const on = open === s.id;
          return (
            <section key={s.id} ref={el => { refs.current[s.id] = el; }} className="lobby-panel" data-help-section={s.id}>
              <h3>
                <button type="button" aria-expanded={on} aria-controls={`help-body-${s.id}`} data-testid={`help-section-${s.id}`}
                  onClick={() => setOpen(on ? '' : s.id)}
                  className="w-full flex items-center justify-between px-3 text-left text-sm font-bold text-white" style={{ minHeight: 44 }}>
                  {s.title}
                  <svg width="14" height="14" viewBox="0 0 24 24" aria-hidden="true" style={{ transform: on ? 'rotate(180deg)' : 'none' }}>
                    <path d="M6 9l6 6 6-6" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                </button>
              </h3>
              {on && <div id={`help-body-${s.id}`} data-testid={`help-body-${s.id}`} className="px-3 pb-3">{<Body id={s.id} />}</div>}
            </section>
          );
        })}
      </div>
    </Sheet>
  );
}
