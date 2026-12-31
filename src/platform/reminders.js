// Due-spot reminders (second gap review #4), the browser side. Off until the
// player turns them on in Settings (which asks the browser for permission).
// While the app is open, it checks every half hour (and when the tab is hidden
// or shown) and shows one notification a day when review spots are due
// (engine/reminders.js). An installed app with periodic background sync (some
// Android browsers) also gets it from the service worker (public/sw.js), which
// reads the next due day this file leaves in the cache 'poker-trainer-meta'.
// Tests: the reminders override shows them in window.__reminders, at any hour.
import { reminderDue, reminderText, dueSpotCount } from '../engine/reminders.js';
import { dayKey } from '../engine/dailyPractice.js';
import { normalizeQueue } from '../engine/reviewQueue.js';
import { testOverrides } from '../engine/testOverrides.js';
import { getSettings, subscribeSettings, setSetting } from '../ui/settings';
import { loadReviewQueue, loadPref, savePref } from './storage';

const DAY_KEY = 'poker-trainer-reminder-day';
const META_CACHE = 'poker-trainer-meta';
const CHECK_MS = 30 * 60 * 1000;
let started = false;

const testMode = () => !!testOverrides().reminders;
export const remindersSupported = () => typeof window !== 'undefined' && (testMode() || 'Notification' in window);
export function reminderPermission() {
  if (testMode()) return 'granted';
  try { return window.Notification?.permission || 'unsupported'; } catch { return 'unsupported'; }
}

// Settings' toggle: on asks the browser first; a refusal leaves it off.
// Returns the permission ('granted' | 'denied' | 'default' | 'unsupported').
export async function setReminders(on) {
  if (!on) { setSetting('reminders', false); writeMeta(); return 'off'; }
  if (!remindersSupported()) return 'unsupported';
  let perm = reminderPermission();
  if (perm === 'default') {
    try { perm = await window.Notification.requestPermission(); } catch { perm = 'denied'; }
  }
  setSetting('reminders', perm === 'granted');
  if (perm === 'granted') { writeMeta(); registerSync(); check(); }
  return perm;
}

async function show(count) {
  const { title, body } = reminderText(count);
  if (testMode()) { (window.__reminders ||= []).push({ title, body }); return; }
  const opts = { body, icon: '/icon-192.png', badge: '/icon-192.png', tag: 'due-spots', data: { url: '/' } };
  try {
    const reg = await Promise.race([navigator.serviceWorker?.ready, new Promise(r => setTimeout(r, 1500))]);
    if (reg?.showNotification) { await reg.showNotification(title, opts); return; }
  } catch {}
  try { new window.Notification(title, opts); } catch {}
}

export function check(now = Date.now()) {
  try {
    const s = getSettings();
    if (!s.reminders || reminderPermission() !== 'granted') return false;
    const queue = loadReviewQueue();
    const lastDay = loadPref(DAY_KEY, '');
    // In tests the hour doesn't matter (the override), only once a day.
    const at = testMode() ? new Date(now).setHours(12, 0, 0, 0) : now;
    if (!reminderDue({ enabled: true, queue, now: at, lastDay })) return false;
    savePref(DAY_KEY, dayKey(now));
    show(dueSpotCount(queue, now));
    return true;
  } catch { return false; }
}

// For the service worker: the first day a spot falls due (9:00 that day) and
// whether reminders are on. Caches are readable from the worker; localStorage isn't.
function writeMeta() {
  try {
    if (typeof caches === 'undefined') return;
    const items = normalizeQueue(loadReviewQueue()).filter(x => x.kind === 'spot');
    const first = items.map(x => x.due).sort()[0] || '';
    const [y, m, d] = first ? first.split('-').map(Number) : [];
    const nextDue = first ? new Date(y, m - 1, d, 9).getTime() : 0;
    const body = JSON.stringify({ on: !!getSettings().reminders, nextDue, count: items.length, lastDay: loadPref(DAY_KEY, '') });
    caches.open(META_CACHE).then(c => c.put('/__due-spots', new Response(body, { headers: { 'content-type': 'application/json' } }))).catch(() => {});
  } catch {}
}

async function registerSync() {
  try {
    const reg = await navigator.serviceWorker?.ready;
    if (reg?.periodicSync) await reg.periodicSync.register('due-spots', { minInterval: 12 * 60 * 60 * 1000 });
  } catch { /* not allowed (not installed, or the browser says no) */ }
}

export function startReminders() {
  if (started || !remindersSupported()) return;
  started = true;
  setTimeout(() => { check(); writeMeta(); }, testMode() ? 300 : 5000);
  setInterval(() => check(), CHECK_MS);
  document.addEventListener('visibilitychange', () => { writeMeta(); check(); });
  subscribeSettings(() => writeMeta());
}
