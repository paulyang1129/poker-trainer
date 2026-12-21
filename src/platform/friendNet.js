/**
 * friendNet.js — how browsers at a friends table talk to each other.
 *
 * The host's browser runs the table (src/engine/friendTable.js). Every other
 * player opens a connection to the host and sends actions; the host sends back
 * what they may see. Two transports share one small interface:
 *
 *   host(code)  → Promise<{ onConnect(cb(conn)), close() }>
 *   join(code)  → Promise<conn>
 *   conn        = { id, send(msg), onMessage(cb), onClose(cb), close() }
 *
 * supabase — the real one, once VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY are
 *         set (Vercel env vars). Everyone joins the Supabase Realtime channel
 *         `pokertrainer-<CODE>`; presence says who is there (and when someone
 *         drops), broadcast carries the messages. Broadcast reaches everyone on
 *         the channel, so each guest and the host agree a key (ECDH) and every
 *         message is encrypted (AES-GCM): nobody can read another player's cards
 *         off the wire.
 * local — BroadcastChannel between tabs of one browser. Used by the Playwright
 *         tests and for trying a table alone: add ?net=local to the address.
 */

export class NetError extends Error {
  constructor(message, kind) { super(message); this.kind = kind; }
}

// Table codes: 5 characters with no look-alikes (no 0/O, 1/I/L).
const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export function newTableCode(rng = Math.random) {
  return Array.from({ length: 5 }, () => CODE_ALPHABET[Math.floor(rng() * CODE_ALPHABET.length)]).join('');
}
export function cleanTableCode(raw) {
  return String(raw || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 5);
}
export function isTableCode(code) {
  return code.length === 5 && [...code].every(c => CODE_ALPHABET.includes(c));
}

const SUPABASE_URL = import.meta.env?.VITE_SUPABASE_URL;
const SUPABASE_KEY = import.meta.env?.VITE_SUPABASE_ANON_KEY;
export const supabaseConfigured = !!(SUPABASE_URL && SUPABASE_KEY);

// null when there's no way to connect (Supabase keys not set and not ?net=local).
export function pickTransport() {
  if (typeof window !== 'undefined') {
    const net = new URLSearchParams(window.location.search).get('net');
    if (net === 'local' || window.__POKER_FRIENDS_LOCAL__) return localTransport;
  }
  return supabaseConfigured ? supabaseTransport : null;
}

// ── BroadcastChannel (same browser, for tests) ───────────────────────────────

let localSeq = 0;
const localId = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}-${localSeq++}`;

export const localTransport = {
  name: 'local',
  async host(code) {
    const bc = new BroadcastChannel(`poker-friends-${code}`);
    const conns = new Map();
    const connectCbs = [];
    bc.onmessage = ({ data: m }) => {
      if (!m || m.to !== 'host') return;
      if (m.kind === 'knock') {
        const handlers = { msg: [], close: [] };
        const conn = {
          id: m.from,
          send: (msg) => bc.postMessage({ kind: 'msg', from: 'host', to: m.from, data: msg }),
          onMessage: (cb) => handlers.msg.push(cb),
          onClose: (cb) => handlers.close.push(cb),
          close: () => { bc.postMessage({ kind: 'bye', from: 'host', to: m.from }); conns.delete(m.from); handlers.close.forEach(cb => cb()); },
        };
        conns.set(m.from, handlers);
        bc.postMessage({ kind: 'welcome', from: 'host', to: m.from });
        connectCbs.forEach(cb => cb(conn));
      } else if (m.kind === 'msg') {
        conns.get(m.from)?.msg.forEach(cb => cb(m.data));
      } else if (m.kind === 'bye') {
        const h = conns.get(m.from);
        conns.delete(m.from);
        h?.close.forEach(cb => cb());
      }
    };
    // Tell guests when the host tab goes away.
    const onUnload = () => conns.forEach((_, id) => bc.postMessage({ kind: 'bye', from: 'host', to: id }));
    window.addEventListener('pagehide', onUnload);
    return {
      onConnect: (cb) => connectCbs.push(cb),
      close: () => { onUnload(); window.removeEventListener('pagehide', onUnload); bc.close(); },
    };
  },
  async join(code) {
    const bc = new BroadcastChannel(`poker-friends-${code}`);
    const me = localId();
    const handlers = { msg: [], close: [] };
    let closed = false;
    const fireClose = () => { if (closed) return; closed = true; handlers.close.forEach(cb => cb()); bc.close(); };
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { bc.close(); reject(new NetError('No open table has that code.', 'no-table')); }, 2500);
      bc.onmessage = ({ data: m }) => {
        if (!m || m.to !== me) return;
        if (m.kind === 'welcome') {
          clearTimeout(timer);
          const onUnload = () => { if (!closed) bc.postMessage({ kind: 'bye', from: me, to: 'host' }); };
          window.addEventListener('pagehide', onUnload);
          resolve({
            id: me,
            send: (msg) => { if (!closed) bc.postMessage({ kind: 'msg', from: me, to: 'host', data: msg }); },
            onMessage: (cb) => handlers.msg.push(cb),
            onClose: (cb) => handlers.close.push(cb),
            close: () => { onUnload(); window.removeEventListener('pagehide', onUnload); fireClose(); },
          });
        } else if (m.kind === 'msg') {
          handlers.msg.forEach(cb => cb(m.data));
        } else if (m.kind === 'bye') {
          fireClose();
        }
      };
      bc.postMessage({ kind: 'knock', from: me, to: 'host' });
    });
  },
};

// ── Supabase Realtime ────────────────────────────────────────────────────────

const PRESENCE_GRACE_MS = 8_000;  // a phone that blips off and back on keeps its seat
const FIND_HOST_MS = 5_000;

let supabaseClient = null;
// Unit tests pass an in-memory stand-in for the Supabase client.
export function useSupabaseClientForTests(client) { supabaseClient = client; }
async function supabase() {
  if (!supabaseClient) {
    const { createClient } = await import('@supabase/supabase-js');
    supabaseClient = createClient(SUPABASE_URL, SUPABASE_KEY, {
      auth: { persistSession: false, autoRefreshToken: false },
      realtime: { params: { eventsPerSecond: 40 } },
    });
  }
  return supabaseClient;
}

// End-to-end encryption between the host and one guest.
const ECDH = { name: 'ECDH', namedCurve: 'P-256' };
async function newKeyPair() {
  const pair = await crypto.subtle.generateKey(ECDH, false, ['deriveKey']);
  return { pair, pub: await crypto.subtle.exportKey('jwk', pair.publicKey) };
}
async function sharedKey(pair, theirPub) {
  const pub = await crypto.subtle.importKey('jwk', theirPub, ECDH, false, []);
  return crypto.subtle.deriveKey({ name: 'ECDH', public: pub }, pair.privateKey, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}
const b64 = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf)));
const unb64 = (s) => Uint8Array.from(atob(s), c => c.charCodeAt(0));
async function seal(key, msg) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(JSON.stringify(msg)));
  return { iv: b64(iv), ct: b64(ct) };
}
async function open(key, { iv, ct }) {
  const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(iv) }, key, unb64(ct));
  return JSON.parse(new TextDecoder().decode(pt));
}

// One channel per table; resolves once joined and presence has synced.
async function joinChannel(code, presenceKey) {
  const client = await supabase();
  const ch = client.channel(`pokertrainer-${code}`, {
    config: { broadcast: { self: false }, presence: { key: presenceKey, enabled: true } },
  });
  const handlers = { msg: [], join: [], leave: [] };
  ch.on('broadcast', { event: 'm' }, ({ payload }) => handlers.msg.forEach(cb => cb(payload)));
  ch.on('presence', { event: 'join' }, ({ key }) => handlers.join.forEach(cb => cb(key)));
  ch.on('presence', { event: 'leave' }, ({ key }) => handlers.leave.forEach(cb => cb(key)));
  let synced;
  const syncedP = new Promise(r => { synced = r; });
  ch.on('presence', { event: 'sync' }, () => synced());
  await new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new NetError('Could not reach the table service. Check your internet and try again.', 'timeout')), 10_000);
    ch.subscribe((status) => {
      if (status === 'SUBSCRIBED') { clearTimeout(t); resolve(); }
      else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
        clearTimeout(t);
        reject(new NetError('Could not reach the table service. Check your internet and try again.', status));
      }
    });
  });
  await Promise.race([syncedP, new Promise(r => setTimeout(r, 2_000))]);
  const present = () => Object.keys(ch.presenceState());
  return {
    ch, handlers, present,
    send: (payload) => ch.send({ type: 'broadcast', event: 'm', payload }),
    track: () => ch.track({ at: Date.now() }),
    leave: () => { try { ch.untrack(); } catch { /* gone */ } client.removeChannel(ch); },
  };
}

// Messages to and from one peer, encrypted, kept in order (crypto is async).
function sealedConn({ id, key, post }) {
  const handlers = { msg: [], close: [] };
  let closed = false, outQ = Promise.resolve(), inQ = Promise.resolve();
  return {
    id,
    send: (msg) => { if (!closed) outQ = outQ.then(() => seal(key, msg)).then(post).catch(() => {}); },
    receive: (box) => { inQ = inQ.then(() => open(key, box)).then(m => handlers.msg.forEach(cb => cb(m))).catch(() => {}); },
    onMessage: (cb) => handlers.msg.push(cb),
    onClose: (cb) => handlers.close.push(cb),
    fireClose: () => { if (closed) return; closed = true; handlers.close.forEach(cb => cb()); },
    get closed() { return closed; },
  };
}

export const supabaseTransport = {
  name: 'supabase',
  async host(code) {
    const chan = await joinChannel(code, 'host');
    if (chan.present().includes('host')) { chan.leave(); throw new NetError('That table code is taken.', 'code-taken'); }
    await chan.track();
    const me = await newKeyPair();
    const conns = new Map();         // guest id → sealed conn
    const pendingDrop = new Map();   // guest id → timer
    const connectCbs = [];
    // Everything the host sends in one moment goes out as ONE broadcast (a batch
    // of sealed boxes by guest): the free tier counts every delivery, and one
    // table update would otherwise be (players) × (players) deliveries.
    let outbox = null;
    const post = (to, box) => {
      if (!outbox) {
        outbox = {};
        setTimeout(() => { const boxes = outbox; outbox = null; chan.send({ kind: 'batch', from: 'host', to: '*', boxes }); }, 0);
      }
      (outbox[to] ||= []).push(box);
    };
    chan.handlers.msg.push(async (m) => {
      if (!m || m.to !== 'host' || typeof m.from !== 'string') return;
      if (m.kind === 'knock' && m.pub) {
        conns.get(m.from)?.fireClose();
        const key = await sharedKey(me.pair, m.pub).catch(() => null);
        if (!key) return;
        const from = m.from;
        const conn = sealedConn({ id: from, key, post: (box) => post(from, box) });
        conn.close = () => { chan.send({ kind: 'bye', from: 'host', to: from }); conns.delete(from); conn.fireClose(); };
        conns.set(from, conn);
        chan.send({ kind: 'welcome', from: 'host', to: from, pub: me.pub });
        connectCbs.forEach(cb => cb(conn));
      } else if (m.kind === 'msg') {
        const conn = conns.get(m.from);
        if (conn) conn.receive(m);
        else chan.send({ kind: 'bye', from: 'host', to: m.from });   // stale guest: make it rejoin
      } else if (m.kind === 'bye') {
        const conn = conns.get(m.from);
        conns.delete(m.from);
        conn?.fireClose();
      }
    });
    chan.handlers.leave.push((key) => {
      if (!conns.has(key)) return;
      clearTimeout(pendingDrop.get(key));
      pendingDrop.set(key, setTimeout(() => {
        if (chan.present().includes(key)) return;
        const conn = conns.get(key);
        conns.delete(key);
        conn?.fireClose();
      }, PRESENCE_GRACE_MS));
    });
    chan.handlers.join.push((key) => { clearTimeout(pendingDrop.get(key)); });
    return {
      onConnect: (cb) => connectCbs.push(cb),
      close: () => { conns.forEach((_, id) => chan.send({ kind: 'bye', from: 'host', to: id })); setTimeout(() => chan.leave(), 300); },
    };
  },
  async join(code) {
    const id = `g-${Math.random().toString(36).slice(2, 12)}`;
    const chan = await joinChannel(code, id);
    // Wait briefly for the host to show up in presence.
    const start = Date.now();
    while (!chan.present().includes('host') && Date.now() - start < FIND_HOST_MS) await new Promise(r => setTimeout(r, 250));
    if (!chan.present().includes('host')) { chan.leave(); throw new NetError('No open table has that code.', 'no-table'); }
    await chan.track();
    const me = await newKeyPair();
    return new Promise((resolve, reject) => {
      let conn = null, dropTimer = null;
      const timer = setTimeout(() => { chan.leave(); reject(new NetError('The table did not answer. Try again.', 'timeout')); }, 10_000);
      chan.handlers.msg.push(async (m) => {
        if (m?.kind === 'batch' && m.from === 'host') { (m.boxes?.[id] || []).forEach(box => conn?.receive(box)); return; }
        if (!m || m.to !== id || m.from !== 'host') return;
        if (m.kind === 'welcome' && !conn && m.pub) {
          const key = await sharedKey(me.pair, m.pub).catch(() => null);
          if (!key) return;
          clearTimeout(timer);
          conn = sealedConn({ id, key, post: (box) => chan.send({ kind: 'msg', from: id, to: 'host', ...box }) });
          conn.close = () => { chan.send({ kind: 'bye', from: id, to: 'host' }); conn.fireClose(); setTimeout(() => chan.leave(), 300); };
          conn.onClose(() => setTimeout(() => chan.leave(), 300));
          resolve(conn);
        } else if (m.kind === 'msg') {
          conn?.receive(m);
        } else if (m.kind === 'bye') {
          conn?.fireClose();
        }
      });
      chan.handlers.leave.push((key) => {
        if (key !== 'host' || !conn) return;
        clearTimeout(dropTimer);
        dropTimer = setTimeout(() => { if (!chan.present().includes('host')) conn.fireClose(); }, PRESENCE_GRACE_MS);
      });
      chan.handlers.join.push((key) => { if (key === 'host') clearTimeout(dropTimer); });
      chan.send({ kind: 'knock', from: id, to: 'host', pub: me.pub });
    });
  },
};
