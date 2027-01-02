/**
 * friendServerNet.js — how a browser talks to the server that runs a friends
 * table (engine/friendServer.js).
 *
 *   call(req)              one request to the server; resolves with its reply (the app version and
 *                          protocol are added to every request: platform/appVersion.js)
 *   listen(topic, onMsg)   messages the server pushes to this player (their own channel)
 *   presence(code, onSync) who's online at the table: { set(meta), list(), close() }
 *
 * Real: the Supabase Edge Function `friends-table` (supabase/functions/friends-table)
 * for requests, Supabase Realtime for pushes and presence. Needs the same Vercel env
 * vars as before, VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY.
 *
 * ?net=local: the server's code runs in this tab against IndexedDB, one
 * request at a time across tabs (Web Locks), and pushes travel between tabs of
 * the browser by BroadcastChannel. The e2e tests play whole tables this way.
 */
import { handleRequest, newTableCode, playerTopic, tableTopic } from '../engine/friendServer.js';
import { NetError } from './friendNet.js';
import { withVersion } from './appVersion.js';

const SUPABASE_URL = import.meta.env?.VITE_SUPABASE_URL;
const SUPABASE_KEY = import.meta.env?.VITE_SUPABASE_ANON_KEY;
export const FUNCTION_NAME = 'friends-table';
const UNREACHABLE = 'Could not reach the table service. Check your internet and try again.';

export function pickServerNet() {
  if (typeof window !== 'undefined') {
    const net = new URLSearchParams(window.location.search).get('net');
    if (net === 'local' || window.__POKER_FRIENDS_LOCAL__) return localServerNet;
  }
  return SUPABASE_URL && SUPABASE_KEY ? supabaseServerNet : null;
}

// How long the last few requests took there and back (shown to tests and the console).
export const roundTrips = [];
function noteTrip(ms) {
  roundTrips.push(Math.round(ms));
  if (roundTrips.length > 200) roundTrips.shift();
  if (typeof window !== 'undefined') window.__friendsRoundTrips = roundTrips;
}

// ── Supabase ────────────────────────────────────────────────────────────────

let client = null;
async function supabase() {
  if (!client) {
    const { createClient } = await import('@supabase/supabase-js');
    client = createClient(SUPABASE_URL, SUPABASE_KEY, {
      auth: { persistSession: false, autoRefreshToken: false },
      realtime: { params: { eventsPerSecond: 40 } },
    });
  }
  return client;
}

export const supabaseServerNet = {
  name: 'supabase',
  async call(req) {
    const t0 = performance.now();
    let res;
    try {
      res = await fetch(`${SUPABASE_URL}/functions/v1/${FUNCTION_NAME}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json', apikey: SUPABASE_KEY, Authorization: `Bearer ${SUPABASE_KEY}`,
          // Run next to the database (the project lives in us-west-2).
          'x-region': 'us-west-2',
        },
        // Every request says which app and protocol it is (engine/protocol.js).
        body: JSON.stringify(withVersion(req)),
        signal: AbortSignal.timeout?.(12_000),
      });
    } catch {
      throw new NetError(UNREACHABLE, 'offline');
    }
    noteTrip(performance.now() - t0);
    let body = null;
    try { body = await res.json(); } catch { /* not JSON */ }
    if (!res.ok || !body) throw new NetError(body?.msg || UNREACHABLE, 'server');
    return body;
  },
  listen(topic, onMsg, onReconnect) {
    let ch = null, closed = false, first = true;
    supabase().then((c) => {
      if (closed) return;
      ch = c.channel(topic, { config: { broadcast: { self: false } } });
      ch.on('broadcast', { event: 'm' }, ({ payload }) => onMsg(payload));
      ch.subscribe((status) => {
        if (status !== 'SUBSCRIBED') return;
        // Back after a dropped connection: pushes may have been missed, so ask again.
        if (!first) onReconnect?.();
        first = false;
      });
    });
    return () => { closed = true; if (ch) client.removeChannel(ch); };
  },
  presence(code, onSync) {
    const key = `k-${Math.random().toString(36).slice(2, 10)}`;
    let ch = null, closed = false, meta = {}, joined = false;
    const track = () => { if (ch && joined) Promise.resolve(ch.track(meta)).catch(() => {}); };
    supabase().then((c) => {
      if (closed) return;
      ch = c.channel(tableTopic(code), { config: { presence: { key, enabled: true } } });
      ch.on('presence', { event: 'sync' }, () => onSync());
      ch.subscribe((status) => { if (status === 'SUBSCRIBED') { joined = true; track(); } });
    });
    return {
      set(m) { meta = m; track(); },
      list: () => (ch ? Object.values(ch.presenceState()).flat() : []),
      close() { closed = true; if (ch) { try { ch.untrack(); } catch { /* gone */ } client.removeChannel(ch); } },
    };
  },
};

// ── This browser only (?net=local) ──────────────────────────────────────────

// The tables live in IndexedDB, not localStorage: another tab's localStorage
// write can reach this tab late, so a request here could build on an old table
// and undo someone's move. IndexedDB reads inside the lock always see the last write.
let dbP = null;
function db() {
  if (!dbP) {
    dbP = new Promise((ok, fail) => {
      const req = indexedDB.open('pt-friend-server', 1);
      req.onupgradeneeded = () => req.result.createObjectStore('tables');
      req.onsuccess = () => ok(req.result);
      req.onerror = () => fail(req.error);
    });
  }
  return dbP;
}
async function store(mode, fn) {
  const d = await db();
  return new Promise((ok, fail) => {
    const tx = d.transaction('tables', mode);
    const req = fn(tx.objectStore('tables'));
    tx.oncomplete = () => ok(req?.result);
    tx.onerror = () => fail(tx.error);
  });
}
const getTable = (code) => store('readonly', s => s.get(code));
const putTable = (code, rec) => store('readwrite', s => s.put(rec, code));

const sleep = (ms) => new Promise(r => setTimeout(r, ms));
function withLock(fn) {
  if (typeof navigator !== 'undefined' && navigator.locks?.request) return navigator.locks.request('pt-friend-server', fn);
  return fn();
}
const testTiming = () => {
  try {
    const o = typeof window !== 'undefined' ? window.__POKER_TEST_OVERRIDES__ : null;
    return o && o.friendBotDelay != null ? { botDelay: Number(o.friendBotDelay) } : null;
  } catch { return null; }
};

// e2e: the server's MIN_PROTOCOL raised (the friendMinProtocol override), to see
// an old copy of the app turned away with "please update".
const testMinProtocol = () => {
  try {
    const o = typeof window !== 'undefined' ? window.__POKER_TEST_OVERRIDES__ : null;
    return o && Number.isInteger(o.friendMinProtocol) ? { minProtocol: o.friendMinProtocol } : {};
  } catch { return {}; }
};

// Kept open: a channel closed straight after posting can lose the message.
const outChannels = new Map();
function outChannel(topic) {
  if (!outChannels.has(topic)) outChannels.set(topic, new BroadcastChannel(topic));
  return outChannels.get(topic);
}

export async function localHandle(req, now = Date.now()) {
  return withLock(async () => {
    let code = req.code;
    let record = null;
    if (req.op === 'open') {
      for (let i = 0; i < 20; i++) {
        code = newTableCode();
        if (!(await getTable(code))) break;
      }
    } else {
      record = (await getTable(code)) || null;
    }
    const rng = () => crypto.getRandomValues(new Uint32Array(1))[0] / 2 ** 32;
    const res = handleRequest(record, { ...req, code, testTiming: testTiming() }, { now, rng, allowTestTiming: true, ...testMinProtocol() });
    // A closed table leaves a note behind (res.record), so a late visitor is told it closed.
    if (res.changed) await putTable(code, JSON.parse(JSON.stringify(res.record)));
    // Reports (op 'report') go where the e2e tests can read them: this tab's
    // window.__friendReports (the real server stores them in friend_reports).
    if (res.reports?.length && typeof window !== 'undefined') (window.__friendReports ||= []).push(...JSON.parse(JSON.stringify(res.reports)));
    for (const p of res.pushes) outChannel(await playerTopic(code, p.to)).postMessage(p.msg);
    return res.reply;
  });
}

export const localServerNet = {
  name: 'local',
  async call(req) {
    const t0 = performance.now();
    await sleep(5);
    const reply = await localHandle(withVersion(req));
    noteTrip(performance.now() - t0);
    return reply;
  },
  listen(topic, onMsg) {
    const ch = new BroadcastChannel(topic);
    ch.onmessage = (e) => onMsg(e.data);
    return () => ch.close();
  },
  // Every tab says it's here once a second; a tab not heard from for 3s is gone.
  presence(code, onSync) {
    const key = `k-${Math.random().toString(36).slice(2, 10)}`;
    const ch = new BroadcastChannel(`ptt-local-${code}`);
    const seen = new Map();   // key → { meta, at }
    let meta = {};
    const say = () => ch.postMessage({ key, meta, at: Date.now() });
    ch.onmessage = (e) => {
      const d = e.data || {};
      if (d.bye) seen.delete(d.key); else seen.set(d.key, { meta: d.meta || {}, at: Date.now() });
      onSync();
    };
    const beat = setInterval(() => {
      say();
      const before = seen.size;
      for (const [k, v] of seen) if (Date.now() - v.at > 3_000) seen.delete(k);
      if (seen.size !== before) onSync();
    }, 1_000);
    const bye = () => ch.postMessage({ key, bye: true });
    if (typeof window !== 'undefined') window.addEventListener('pagehide', bye);
    say();
    return {
      set(m) { meta = m; say(); onSync(); },
      list: () => [meta, ...[...seen.values()].map(v => v.meta)],
      close() { clearInterval(beat); bye(); if (typeof window !== 'undefined') window.removeEventListener('pagehide', bye); ch.close(); },
    };
  },
};
