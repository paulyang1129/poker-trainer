// Profile → Your data → Download my data: every saved value cloud save
// carries (SYNCED_KEYS), as one JSON file. Values that are JSON are kept as
// data, anything else as the string it is. Pure JS.
import { SYNCED_KEYS } from './cloudSave.js';

export const EXPORT_VERSION = 1;

export function buildExport(items, { now = Date.now(), app = 'Poker Trainer' } = {}) {
  const data = {};
  for (const key of SYNCED_KEYS) {
    const v = items?.[key];
    if (typeof v !== 'string') continue;
    try { data[key] = JSON.parse(v); } catch { data[key] = v; }
  }
  return { app, version: EXPORT_VERSION, exportedAt: new Date(now).toISOString(), keys: SYNCED_KEYS.filter(k => k in data), data };
}

export function exportFileName(now = Date.now()) {
  const d = new Date(now);
  const pad = n => String(n).padStart(2, '0');
  return `poker-trainer-data-${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}.json`;
}
