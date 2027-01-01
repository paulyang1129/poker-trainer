// Settings (profile menu → Settings, or Help → Settings): how cards and
// amounts look, table speed, the Trainer's coach, sounds and chat pop-ups.
// Each change shows at once at every table and is saved and cloud-synced
// (ui/settings.js, engine/settings.js).
import { useState } from 'react';
import Sheet, { SettingRow, Toggle, Segmented } from '../shared/Sheet';
import Card from '../shared/Card';
import useSettings from '../shared/useSettings';
import { setSetting, chatPopupsOn, setChatPopups } from '../../ui/settings';
import { ANIM_SPEEDS, DIFFICULTIES } from '../../engine/settings';
import { playSound } from '../../ui/sound';
import { savePref } from '../../platform/storage';
import { WELCOME_PREF, TIPS_PREF } from '../help/welcomeState';
import { setReminders, remindersSupported, reminderPermission } from '../../platform/reminders';

const DIFF_LABELS = { basics: 'Basics', standard: 'Standard', advanced: 'Advanced' };
const SAMPLE = [{ rank: 'A', suit: 's' }, { rank: 'K', suit: 'h' }, { rank: 'Q', suit: 'd' }, { rank: 'J', suit: 'c' }];

function Section({ title, children }) {
  return (
    <section className="mb-4">
      <h3 className="text-[11px] uppercase tracking-[0.18em] mt-1" style={{ color: 'var(--lobby-muted)' }}>{title}</h3>
      {children}
    </section>
  );
}

export default function SettingsSheet({ onClose, onOpenHelp }) {
  const s = useSettings();
  const [popups, setPopups] = useState(chatPopupsOn);
  const [tipsReset, setTipsReset] = useState(false);
  const set = (k) => (v) => setSetting(k, v);
  const [remindNote, setRemindNote] = useState('');
  const toggleReminders = async (v) => {
    const perm = await setReminders(v);
    setRemindNote(perm === 'denied' ? 'Your browser blocks notices from this site. Allow them in the browser’s site settings, then turn this on.'
      : perm === 'unsupported' ? 'This browser can’t show notices.' : '');
  };

  return (
    <Sheet label="Settings" testId="settings-sheet" onClose={onClose}>
      <Section title="Cards and amounts">
        <SettingRow label="Four-color suits" hint="Spades black, hearts red, diamonds blue, clubs green, on any card design." htmlFor="set-four">
          <Toggle id="set-four" label="Four-color suits" checked={s.fourColor} onChange={set('fourColor')} testId="setting-four-color" />
        </SettingRow>
        <div className="flex gap-1.5 py-2" data-testid="settings-card-sample">
          {SAMPLE.map(c => <Card key={c.suit} card={c} size="sm" />)}
        </div>
        <SettingRow label="Amounts in big blinds" hint="Stacks, bets, the pot and the call and raise buttons at every table." htmlFor="set-bb">
          <Toggle id="set-bb" label="Amounts in big blinds" checked={s.bbAmounts} onChange={set('bbAmounts')} testId="setting-bb-amounts" />
        </SettingRow>
      </Section>

      <Section title="Tables">
        <SettingRow label="Animation speed" hint="Fast shortens the pauses at Bots tables. Off also stops card and chip animations.">
          <Segmented label="Animation speed" options={ANIM_SPEEDS} value={s.animSpeed} onChange={set('animSpeed')} testId="setting-anim-speed" />
        </SettingRow>
        <SettingRow label="Run it twice at friends tables" hint="When the host turns run it twice on, an all-in runs twice only if everyone still in picks Twice.">
          <Segmented label="Run it twice at friends tables" options={[{ id: 'twice', label: 'Twice' }, { id: 'once', label: 'Once' }]} value={s.runItTwice} onChange={set('runItTwice')} testId="setting-run-twice" />
        </SettingRow>
        <SettingRow label="Sounds" hint="Cards, chips, your turn and wins." htmlFor="set-sound">
          <Toggle id="set-sound" label="Sounds" checked={s.sound} onChange={(v) => { setSetting('sound', v); if (v) playSound('turn'); }} testId="setting-sound" />
        </SettingRow>
        {s.sound && (
          <SettingRow label="Volume" htmlFor="set-volume">
            <input id="set-volume" data-testid="setting-volume" type="range" min="0" max="1" step="0.1" value={s.volume}
              onChange={e => setSetting('volume', Number(e.target.value))} onPointerUp={() => playSound('chips')}
              aria-label="Volume" style={{ width: 120, accentColor: 'var(--lobby-red)' }} />
          </SettingRow>
        )}
        <SettingRow label="Vibrate at your turn" hint="On phones that support it." htmlFor="set-haptics">
          <Toggle id="set-haptics" label="Vibrate at your turn" checked={s.haptics} onChange={set('haptics')} testId="setting-haptics" />
        </SettingRow>
        <SettingRow label="Chat pop-ups at Friends tables" hint="New messages show in a bubble by the sender's seat." htmlFor="set-popups">
          <Toggle id="set-popups" label="Chat pop-ups" checked={popups} onChange={(v) => { setPopups(v); setChatPopups(v); }} testId="setting-chat-popups" />
        </SettingRow>
      </Section>

      <Section title="Trainer">
        <SettingRow label="Coach mode" hint="See the verdict right after your key decision, with Try again." htmlFor="set-coach">
          <Toggle id="set-coach" label="Coach mode" checked={s.coach} onChange={set('coach')} testId="setting-coach" />
        </SettingRow>
        <SettingRow label="Difficulty" hint="Basics deals clear-cut spots, mostly before the flop. Advanced deals the close ones.">
          <Segmented label="Difficulty" options={DIFFICULTIES.map(id => ({ id, label: DIFF_LABELS[id] }))} value={s.difficulty} onChange={set('difficulty')} testId="setting-difficulty" />
        </SettingRow>
        <SettingRow label="Mixed strategies" hint="In close spots with two good plays, either one counts as right, and the review says how often each is played." htmlFor="set-mixed">
          <Toggle id="set-mixed" label="Mixed strategies" checked={!!s.mixed} onChange={set('mixed')} testId="setting-mixed" />
        </SettingRow>
        {remindersSupported() && (
          <SettingRow label="Remind me when spots are due" hint="One notice a day, from 9 AM, when your review queue has spots due. It shows while Poker Trainer is open, or installed on some phones. Your browser asks first." htmlFor="set-remind">
            <Toggle id="set-remind" label="Remind me when spots are due" checked={!!s.reminders && reminderPermission() === 'granted'} onChange={toggleReminders} testId="setting-reminders" />
          </SettingRow>
        )}
        {remindNote && <p data-testid="setting-reminders-note" className="text-xs pb-2" style={{ color: '#fca5a5' }}>{remindNote}</p>}
      </Section>

      <Section title="Help">
        <SettingRow label="Show the welcome and tips again">
          <button type="button" data-testid="setting-tips-reset" className="lobby-btn-outline text-xs px-3" style={{ minHeight: 32 }}
            onClick={() => { savePref(WELCOME_PREF, ''); savePref(TIPS_PREF, ''); setTipsReset(true); }}>
            {tipsReset ? 'Done' : 'Show again'}
          </button>
        </SettingRow>
        {onOpenHelp && (
          <button type="button" className="text-sm underline mt-3" style={{ color: 'var(--lobby-red-soft)' }} onClick={onOpenHelp}>
            Open Help
          </button>
        )}
      </Section>
    </Sheet>
  );
}
