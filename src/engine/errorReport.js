// Client error reports (second gap review #8): turn an error into the short
// report the app sends (platform/errorReports.js), with nothing personal in it.
// Pure: no window, storage or network.
//
// A report keeps the error's message (300 characters), the first 6 lines of
// its stack with web addresses cut down to the file name and line, the screen
// (tab) it happened on and the app's version. Long digit runs and anything that
// looks like an email address are blanked, in case a message carries one.

export const REPORT_KINDS = ['render', 'error', 'rejection'];
export const MAX_REPORTS_PER_LOAD = 5;

const scrub = (text) => String(text ?? '')
  .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, '[email]')
  .replace(/\d{6,}/g, '[number]');

// "at foo (https://site.app/assets/index-abc.js?v=1:12:34)" → "at foo (index-abc.js:12:34)"
export function cleanStack(stack) {
  return String(stack ?? '')
    .split('\n')
    .map(l => l.trim())
    .filter(Boolean)
    .slice(0, 6)
    .map(l => scrub(l.replace(/\b(?:https?|file|capacitor|webpack|blob):\/\/[^\s)]*?([^/\s)?#]+)(?:\?[^\s):#]*)?(?:#[^\s):]*)?(:\d+(?::\d+)?)?(?=[\s)]|$)/g, (_, file, pos) => `${file}${pos || ''}`)))
    .join('\n')
    .slice(0, 1000);
}

export function buildErrorReport({ error, message, kind = 'error', screen = '', version = '', visitor = '' } = {}) {
  const msg = scrub(message ?? (error && (error.message || String(error))) ?? '').replace(/\s+/g, ' ').trim().slice(0, 300) || 'Unknown error';
  return {
    kind: REPORT_KINDS.includes(kind) ? kind : 'error',
    message: msg,
    stack: cleanStack(error?.stack),
    screen: String(screen || '').slice(0, 60),
    version: String(version || '').slice(0, 40),
    visitor: String(visitor || '').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 40),
  };
}

// Whether to send this report: one of each message per page load, at most
// MAX_REPORTS_PER_LOAD in all. sent: the set of keys sent so far (kept by the caller).
export function shouldSend(sent, report) {
  if (!report) return false;
  if (sent.size >= MAX_REPORTS_PER_LOAD) return false;
  const key = `${report.kind}:${report.message}`;
  if (sent.has(key)) return false;
  sent.add(key);
  return true;
}

// Errors that aren't the app's: browser extensions, cross-site scripts the
// browser hides ("Script error."), the network going away, and the resize
// observer's harmless loop note.
export function isNoise(message) {
  const m = String(message || '');
  return !m || /^Script error\.?$/i.test(m) || /ResizeObserver loop/i.test(m)
    || /chrome-extension:|moz-extension:|safari-extension:/i.test(m)
    || /^(Failed to fetch|NetworkError when attempting to fetch resource\.?|Load failed)$/i.test(m);
}
