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
 *         off the wire. Phones drop the connection when the app goes to the
 *         background (the Supabase client even hangs up on purpose on
 *         'pagehide'), so each side reconnects when the page comes back and
 *         re-announces itself in presence: a host that silently fell out of
 *         presence looks like "no open table" to everyone trying to join.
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
const HOST_GONE_GRACE_MS = 20_000; // guests wait longer for a host whose phone went to the background
const FIND_HOST_MS = 5_000;        // no host in presence and no answer by then: no such table
const ANSWER_MS = 12_000;          // host seen but never answered
const KNOCK_EVERY_MS = 1_000;
const WATCH_MS = 4_000;            // how often an open table checks it is still connected
export const NO_TABLE_MSG = 'No open table has that code. Check the code with the host, and ask them to keep the app open.';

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
//
// After the first join the channel keeps itself announced: whenever the socket
// comes back (the Supabase client rejoins the channel by itself once it is
// connected) we track presence again, because the server forgets it with the
// old connection. And when the page comes back to the front, or every few
// seconds, we reconnect a socket that was hung up: on 'pagehide' the client
// disconnects cleanly and only reconnects on 'pageshow', which phones don't
// always send, so without this a host's table could vanish for good while its
// game played on.
async function joinChannel(code, presenceKey) {
  const client = await supabase();
  const ch = client.channel(`pokertrainer-${code}`, {
    config: { broadcast: { self: false }, presence: { key: presenceKey, enabled: true } },
  });
  const handlers = { msg: [], join: [], leave: [], status: [] };
  ch.on('broadcast', { event: 'm' }, ({ payload }) => handlers.msg.forEach(cb => cb(payload)));
  ch.on('presence', { event: 'join' }, ({ key }) => handlers.join.forEach(cb => cb(key)));
  ch.on('presence', { event: 'leave' }, ({ key }) => handlers.leave.forEach(cb => cb(key)));
  let synced;
  const syncedP = new Promise(r => { synced = r; });
  ch.on('presence', { event: 'sync' }, () => synced());
  let joined = false, tracked = false, left = false, online = true;
  const track = () => { tracked = true; return Promise.resolve(ch.track({ at: Date.now() })).catch(() => {}); };
  const setOnline = (on) => { if (on !== online) { online = on; handlers.status.forEach(cb => cb(on)); } };
  await new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new NetError('Could not reach the table service. Check your internet and try again.', 'timeout')), 10_000);
    ch.subscribe((status) => {
      if (left) return;
      if (status === 'SUBSCRIBED') {
        clearTimeout(t);
        if (!joined) { joined = true; resolve(); return; }
        // Back after a dropped connection: say we're here again.
        setOnline(true);
        if (tracked) track();
      } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
        if (!joined) {
          clearTimeout(t);
          reject(new NetError('Could not reach the table service. Check your internet and try again.', status));
        } else {
          setOnline(false);
        }
      }
    });
  });
  await Promise.race([syncedP, new Promise(r => setTimeout(r, 2_000))]);
  const present = () => Object.keys(ch.presenceState());

  // Reconnect a socket that was hung up, and re-announce ourselves if presence lost us.
  const rt = client.realtime;
  const wake = () => {
    if (left) return;
    if (rt && typeof rt.isConnected === 'function' && !rt.isConnected()) {
      setOnline(false);
      try { rt.connect(); } catch { /* try again next time */ }
      return;
    }
    const chState = ch.state;
    if (tracked && (chState === undefined || chState === 'joined') && !present().includes(presenceKey)) track();
  };
  const onVisible = () => { if (typeof document === 'undefined' || document.visibilityState !== 'hidden') wake(); };
  const win = typeof window !== 'undefined' && window.addEventListener ? window : null;
  if (win) {
    win.addEventListener('pageshow', wake);
    win.addEventListener('focus', wake);
    win.addEventListener('online', wake);
    if (typeof document !== 'undefined') document.addEventListener('visibilitychange', onVisible);
  }
  const watch = setInterval(wake, WATCH_MS);

  return {
    ch, handlers, present, track, wake,
    send: (payload) => ch.send({ type: 'broadcast', event: 'm', payload }),
    leave: () => {
      if (left) return;
      left = true;
      clearInterval(watch);
      if (win) {
        win.removeEventListener('pageshow', wake);
        win.removeEventListener('focus', wake);
        win.removeEventListener('online', wake);
        if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', onVisible);
      }
      try { ch.untrack(); } catch { /* gone */ }
      client.removeChannel(ch);
    },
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
    const knocking = new Set();      // guest ids whose key is being worked out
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
        // Guests knock until they hear back; one welcome per guest is enough.
        if (conns.has(m.from)) { chan.send({ kind: 'welcome', from: 'host', to: m.from, pub: me.pub }); return; }
        if (knocking.has(m.from)) return;
        knocking.add(m.from);
        const key = await sharedKey(me.pair, m.pub).catch(() => null);
        knocking.delete(m.from);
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
      // cb(true|false): whether friends can reach the table right now.
      onStatus: (cb) => chan.handlers.status.push(cb),
      close: () => { conns.forEach((_, id) => chan.send({ kind: 'bye', from: 'host', to: id })); setTimeout(() => chan.leave(), 300); },
    };
  },
  async join(code) {
    const id = `g-${Math.random().toString(36).slice(2, 12)}`;
    const chan = await joinChannel(code, id);
    await chan.track();
    const me = await newKeyPair();
    // Knock until the host answers. Presence is only a hint: a host whose
    // presence was lost (a phone that came back from the background) still
    // answers a knock, so we don't turn friends away on presence alone.
    return new Promise((resolve, reject) => {
      let conn = null, welcomed = false, settled = false, dropTimer = null;
      const start = Date.now();
      const knock = () => chan.send({ kind: 'knock', from: id, to: 'host', pub: me.pub });
      const fail = (err) => { if (settled) return; settled = true; clearInterval(knocker); chan.leave(); reject(err); };
      const knocker = setInterval(() => {
        const waited = Date.now() - start;
        if (waited >= FIND_HOST_MS && !chan.present().includes('host')) fail(new NetError(NO_TABLE_MSG, 'no-table'));
        else if (waited >= ANSWER_MS) fail(new NetError('The table did not answer. Try again.', 'timeout'));
        else knock();
      }, KNOCK_EVERY_MS);
      chan.handlers.msg.push(async (m) => {
        if (m?.kind === 'batch' && m.from === 'host') { (m.boxes?.[id] || []).forEach(box => conn?.receive(box)); return; }
        if (!m || m.to !== id || m.from !== 'host') return;
        if (m.kind === 'welcome' && m.pub) {
          if (welcomed || settled) return;
          welcomed = true;
          const key = await sharedKey(me.pair, m.pub).catch(() => null);
          if (!key) { welcomed = false; return; }
          if (settled) return;
          settled = true;
          clearInterval(knocker);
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
        dropTimer = setTimeout(() => { if (!chan.present().includes('host')) conn.fireClose(); }, HOST_GONE_GRACE_MS);
      });
      chan.handlers.join.push((key) => { if (key === 'host') clearTimeout(dropTimer); });
      knock();
    });
  },
};
