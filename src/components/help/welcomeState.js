// When Help and the welcome open. A first visit shows the welcome once
// (pref WELCOME_PREF), except from an invite link or in an automated browser
// unless a test asks (the `welcome` override). Any screen can open Help at a
// section with openHelp('rankings'): App listens for HELP_EVENT. A URL ending
// in #help or #help/<section> opens it too.
import { loadPref, loadPlayerStats } from '../../platform/storage';
import { isAutomatedBrowser } from '../../ui/automation';
import { testOverrides } from '../../engine/testOverrides';

export const WELCOME_PREF = 'poker-trainer-welcomed';
export const TIPS_PREF = 'poker-trainer-tips-seen';
export const HELP_EVENT = 'poker-open-help';

export function openHelp(section = '') {
  try { window.dispatchEvent(new CustomEvent(HELP_EVENT, { detail: { section } })); } catch {}
}

// Someone who has already played a hand anywhere isn't new: the welcome (added
// after the app had players) asks "where would you like to start?".
function hasPlayed() {
  try { return Object.values(loadPlayerStats().modes || {}).some(m => (m?.hands || 0) > 0); } catch { return false; }
}

export function welcomeDue({ invited }) {
  if (loadPref(WELCOME_PREF)) return false;
  if (hasPlayed()) return false;
  if (invited) return false;
  if (isAutomatedBrowser()) return !!testOverrides().welcome;
  return true;
}

// '#help/rankings' -> 'rankings', '#help' -> '', anything else -> null.
export function helpFromHash(hash) {
  const m = /^#help(?:\/([a-z]+))?$/.exec(hash || '');
  return m ? (m[1] || '') : null;
}
