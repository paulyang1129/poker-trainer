// A random id for this browser, sent with feedback and error reports so the
// database can cap how many one visitor sends (and nothing else: it isn't tied
// to a name, an account or the cloud save). Kept in localStorage, not synced.
import { loadPref, savePref } from './storage';

const KEY = 'poker-trainer-visitor';
export function visitorId() {
  let id = loadPref(KEY, '');
  if (!/^[A-Za-z0-9_-]{8,40}$/.test(id)) {
    const bytes = new Uint8Array(12);
    try { crypto.getRandomValues(bytes); } catch { for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256); }
    id = `v${[...bytes].map(b => b.toString(16).padStart(2, '0')).join('')}`;
    savePref(KEY, id);
  }
  return id;
}
