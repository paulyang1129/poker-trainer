// The live copy of the Settings sheet's choices (engine/settings.js): read
// once from storage, changed by the sheet, and heard by every screen that
// draws with them (cards, table amounts, sounds, table speed, the Trainer's
// coach). Also marks <html> so CSS can follow: data-motion="off" stops
// animations, data-motion="fast" shortens them.
import { loadSettings, saveSettings, loadPref, savePref, SETTINGS_KEY } from '../platform/storage.js';
import { isAutomatedBrowser } from './automation.js';
import { testOverrides } from '../engine/testOverrides.js';

const opts = () => ({ automated: isAutomatedBrowser() });
const subs = new Set();
let current = null;

// Tests can set any setting with the `settings` override ({ coach: true }).
function withOverrides(s) {
  const o = testOverrides().settings;
  return o && typeof o === 'object' ? { ...s, ...o } : s;
}

function mark(s) {
  try {
    const root = document.documentElement;
    root.dataset.motion = s.animSpeed;
    root.dataset.fourColor = s.fourColor ? 'on' : 'off';
  } catch {}
}

export function getSettings() {
  if (!current) { current = withOverrides(loadSettings(opts())); mark(current); }
  return current;
}

export function setSetting(key, value) {
  const next = saveSettings({ ...getSettings(), [key]: value }, opts());
  current = next;
  mark(next);
  subs.forEach(f => f());
  return next;
}

export function subscribeSettings(f) {
  subs.add(f);
  return () => subs.delete(f);
}

// Another tab (or a cloud save that just loaded) changed the saved settings.
if (typeof window !== 'undefined') {
  window.addEventListener('storage', (e) => {
    if (e.key !== SETTINGS_KEY && e.key !== null) return;
    current = withOverrides(loadSettings(opts()));
    mark(current);
    subs.forEach(f => f());
  });
}

// Chat pop-ups at Friends tables keep their own older pref, so the chat's own
// switch and the Settings sheet's are the same setting.
const POPUPS_PREF = 'poker-trainer-chat-popups';
export const chatPopupsOn = () => loadPref(POPUPS_PREF, 'on') !== 'off';
export function setChatPopups(on) {
  savePref(POPUPS_PREF, on ? 'on' : 'off');
  subs.forEach(f => f());
}
