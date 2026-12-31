// The first visit's welcome: three ways in. New to poker opens Help at How a
// hand works and sets the Trainer to Basics with preflop, first-in spots;
// I know the rules goes to the Trainer; Play with friends opens Friends.
// Shown once (welcomeState.js); "Show the welcome and tips again" in
// Settings brings it back.
import Sheet from '../shared/Sheet';
import { savePref } from '../../platform/storage';
import { WELCOME_PREF } from './welcomeState';

export const TRAINER_FILTERS_EVENT = 'poker-trainer-filters';

const CHOICES = [
  { id: 'new', title: "I'm new to poker", line: 'Learn how a hand works, then practise the first decisions of a hand.' },
  { id: 'rules', title: 'I know the rules', line: 'Go straight to practice spots, with a coach after each decision.' },
  { id: 'friends', title: 'Play with friends', line: 'Host a private table with play chips and send the link.' },
];

export default function WelcomeSheet({ onChoose, onClose }) {
  const done = (id) => { savePref(WELCOME_PREF, id || 'closed'); onChoose?.(id); };
  return (
    <Sheet label="Welcome" title="Welcome to Poker Trainer" testId="welcome-sheet" onClose={() => { done(null); onClose(); }}>
      <p className="text-sm text-gray-300 mb-3">Practise Texas Hold'em with play chips. No real money, ever. Where would you like to start?</p>
      <div className="space-y-2">
        {CHOICES.map((c, i) => (
          <button key={c.id} type="button" data-testid={`welcome-${c.id}`} data-autofocus={i === 0 ? '' : undefined}
            onClick={() => { done(c.id); onClose(); }}
            className="lobby-panel w-full text-left px-4 py-3 hover:bg-[var(--lobby-panel-hi)]">
            <span className="block text-sm font-bold text-white">{c.title}</span>
            <span className="block text-xs mt-0.5" style={{ color: 'var(--lobby-muted)' }}>{c.line}</span>
          </button>
        ))}
      </div>
    </Sheet>
  );
}
