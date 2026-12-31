// Client error reports (second gap review #8). The error screen
// (shared/ErrorBoundary.jsx) and any script error or unhandled rejection that
// reaches the window send a short report to the client_errors table
// (supabase/migrations/…_client_errors.sql): message, stack lines of the app's
// own files, the open tab and the app's version, built by engine/errorReport.js
// with nothing personal in it. Only in the built app (not in development or the
// end-to-end suite, unless the errorReports test override is on, which keeps
// reports in window.__clientErrors instead of sending them).
import { buildErrorReport, shouldSend, isNoise } from '../engine/errorReport.js';
import { testOverrides } from '../engine/testOverrides.js';
import { sendClientError } from './cloudSync';
import { visitorId } from './visitor';
import { loadTabPref, loadPref } from './storage';
import { isAutomatedBrowser } from '../ui/automation';

// eslint-disable-next-line no-undef
const VERSION = typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : 'dev';
const sent = new Set();
let started = false;

function capture() { return !!testOverrides().errorReports; }
function on() {
  if (capture()) return true;
  return !!import.meta.env?.PROD && !isAutomatedBrowser();
}

function screen() {
  try {
    const path = window.location.pathname.replace(/\/+$/, '');
    // The tab on screen (each tab's box is in the page, the others hidden).
    const shown = document.querySelector('[data-mode]:not([hidden])')?.getAttribute('data-mode');
    const tab = shown || loadTabPref('poker-trainer-tab', '') || loadPref('poker-trainer-tab', '');
    return path && path !== '' && path !== '/index.html' ? path.slice(0, 30) : (tab || 'lobby');
  } catch { return ''; }
}

export function reportError(error, kind = 'error', message) {
  try {
    if (!on()) return false;
    const msg = message ?? error?.message ?? String(error ?? '');
    if (isNoise(msg)) return false;
    const report = buildErrorReport({ error, message: msg, kind, screen: screen(), version: VERSION, visitor: visitorId() });
    if (!shouldSend(sent, report)) return false;
    if (capture()) { (window.__clientErrors ||= []).push(report); return true; }
    sendClientError(report);
    return true;
  } catch { return false; }
}

export function startErrorReports() {
  if (started || typeof window === 'undefined') return;
  started = true;
  window.addEventListener('error', (e) => {
    // A resource that failed to load (an image) has no error object: not ours to report.
    if (!e || (!e.error && !e.message)) return;
    reportError(e.error || new Error(e.message), 'error', e.message);
  });
  window.addEventListener('unhandledrejection', (e) => {
    const r = e?.reason;
    reportError(r instanceof Error ? r : new Error(String(r)), 'rejection');
  });
}
