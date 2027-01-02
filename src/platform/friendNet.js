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
 *         Anyone with the code can post on the channel, so nothing that ends a
 *         connection travels in the clear: "I'm leaving" goes inside the
 *         encrypted messages, and a guest won't join while two different host
 *         keys answer it (someone pretending to be the host).
 *         A table can change hosts (friendSession.js hands it on when the
 *         host's browser goes away): each host announces an `epoch` in its
 *         presence, and a host that sees one with a later epoch steps down,
 *         but only when it was just away or its guests have left it (a fake
 *         'host' in presence can't end a table that's playing). Guests trust
 *         only their host's encrypted answers: a 'host' in presence or a
 *         cleartext "knock again" counts once a ping on their key goes unanswered.
 * local — BroadcastChannel between tabs of one browser. Used by the Playwright
 *         tests and for trying a table alone: add ?net=local to the address.
 */
import { APP_RESUME_EVENT } from './native.js';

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
    // Is someone already hosting this code? They answer a probe at once.
    const taken = await new Promise((resolve) => {
      const t = setTimeout(() => resolve(false), 250);
      bc.onmessage = ({ data: m }) => { if (m?.kind === 'here') { clearTimeout(t); resolve(true); } };
      bc.postMessage({ kind: 'probe', to: 'host' });
    });
    if (taken) { bc.close(); throw new NetError('That table code is taken.', 'code-taken'); }
    const conns = new Map();
    const connectCbs = [];
    bc.onmessage = ({ data: m }) => {
      if (!m || m.to !== 'host') return;
      if (m.kind === 'probe') { bc.postMessage({ kind: 'here' }); return; }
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
  async join(code, { findHostMs = 2500 } = {}) {
    const bc = new BroadcastChannel(`poker-friends-${code}`);
    const me = localId();
    const handlers = { msg: [], close: [] };
    let closed = false;
    const fireClose = () => { if (closed) return; closed = true; handlers.close.forEach(cb => cb()); bc.close(); };
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { bc.close(); reject(new NetError('No open table has that code.', 'no-table')); }, findHostMs);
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

// Timings, in one object so the unit tests can make them short.
const T = {
  PRESENCE_GRACE_MS: 8_000,  // a phone that blips off and back on keeps its seat
  HOST_GONE_GRACE_MS: 20_000, // guests wait longer for a host whose phone went to the background
  FIND_HOST_MS: 5_000,        // no host in presence and no answer by then: no such table
  ANSWER_MS: 12_000,          // host seen but never answered
  KNOCK_EVERY_MS: 1_000,
  WATCH_MS: 4_000,            // how often an open table checks it is still connected
  // After the first host answers, a joining guest listens this long more: if a
  // second, different host key answers too, someone on the channel is pretending
  // to be the host (to read that guest's cards), so the guest doesn't join.
  WELCOME_WAIT_MS: 1_200,
  // How long a guest waits for the host's encrypted answer to a ping before it
  // believes the host is gone (a cleartext "stale", or no 'host' it can trust in presence).
  PING_MS: 4_000,
  // A host steps down for a rival with a later epoch only this soon after it
  // opened the table or came back online, or once none of its guests are left
  // on the channel: anyone with the code can pose as a later host in presence.
  RIVAL_WINDOW_MS: 15_000,
};
export function useNetTimingsForTests(over) { Object.assign(T, over); }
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
  const handlers = { msg: [], join: [], leave: [], status: [], sync: [] };
  ch.on('broadcast', { event: 'm' }, ({ payload }) => handlers.msg.forEach(cb => cb(payload)));
  ch.on('presence', { event: 'join' }, ({ key }) => handlers.join.forEach(cb => cb(key)));
  ch.on('presence', { event: 'leave' }, ({ key }) => handlers.leave.forEach(cb => cb(key)));
  let synced;
  const syncedP = new Promise(r => { synced = r; });
  ch.on('presence', { event: 'sync' }, () => { synced(); handlers.sync.forEach(cb => cb()); });
  let joined = false, tracked = false, left = false, online = true, myMeta = {};
  const track = (meta) => {
    if (meta) myMeta = meta;
    tracked = true;
    return Promise.resolve(ch.track({ ...myMeta, at: Date.now() })).catch(() => {});
  };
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
  const metas = (key) => ch.presenceState()[key] || [];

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
    win.addEventListener(APP_RESUME_EVENT, wake); // the phone app back at the front
    if (typeof document !== 'undefined') document.addEventListener('visibilitychange', onVisible);
  }
  const watch = setInterval(wake, T.WATCH_MS);

  return {
    ch, handlers, present, metas, track, wake,
    send: (payload) => ch.send({ type: 'broadcast', event: 'm', payload }),
    leave: () => {
      if (left) return;
      left = true;
      clearInterval(watch);
      if (win) {
        win.removeEventListener('pageshow', wake);
        win.removeEventListener('focus', wake);
        win.removeEventListener('online', wake);
        win.removeEventListener(APP_RESUME_EVENT, wake);
        if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', onVisible);
      }
      try { ch.untrack(); } catch { /* gone */ }
      client.removeChannel(ch);
    },
  };
}

// Messages to and from one peer, encrypted, kept in order (crypto is async).
// "I'm leaving" is one of these messages too ({ __net: 'bye' }): sent in the
// clear, anyone on the channel could cut another player off by faking it.
// So is a ping ({ __net: 'ping', n } → { __net: 'pong', n }): only the other end
// of this key can answer it, which is how a guest checks that its host is
// really still there before believing a cleartext hint that it isn't.
const BYE = { __net: 'bye' };
function sealedConn({ id, key, post }) {
  const handlers = { msg: [], close: [] };
  let closed = false, outQ = Promise.resolve(), inQ = Promise.resolve();
  let pingSeq = 0;
  const pings = new Map();   // ping number → resolve
  const fireClose = () => {
    if (closed) return;
    closed = true;
    pings.forEach(done => done(false));
    handlers.close.forEach(cb => cb());
  };
  const send = (msg) => { if (!closed) outQ = outQ.then(() => seal(key, msg)).then(post).catch(() => {}); };
  return {
    id,
    send,
    receive: (box) => {
      inQ = inQ.then(() => open(key, box)).then(m => {
        if (closed) return;
        if (m && m.__net === 'bye') fireClose();
        else if (m && m.__net === 'ping') send({ __net: 'pong', n: m.n });
        else if (m && m.__net === 'pong') pings.get(m.n)?.(true);
        else handlers.msg.forEach(cb => cb(m));
      }).catch(() => {});
    },
    // Resolves true when the other end answers within `ms`, else false.
    ping: (ms) => new Promise((resolve) => {
      if (closed) { resolve(false); return; }
      const n = ++pingSeq;
      const timer = setTimeout(() => done(false), ms);
      const done = (ok) => { clearTimeout(timer); pings.delete(n); resolve(ok); };
      pings.set(n, done);
      send({ __net: 'ping', n });
    }),
    // Tell the other side we're going, then stop.
    sayBye: () => { send(BYE); fireClose(); },
    onMessage: (cb) => handlers.msg.push(cb),
    onClose: (cb) => handlers.close.push(cb),
    fireClose,
    get closed() { return closed; },
  };
}

export const supabaseTransport = {
  name: 'supabase',
  // epoch: 0 for a new table, one more each time the table changes hosts.
  async host(code, { epoch = 0 } = {}) {
    const chan = await joinChannel(code, 'host');
    if (chan.present().includes('host')) { chan.leave(); throw new NetError('That table code is taken.', 'code-taken'); }
    const inst = Math.random().toString(36).slice(2, 12);
    await chan.track({ epoch, inst });
    const me = await newKeyPair();
    const conns = new Map();         // guest id → sealed conn
    const knocking = new Set();      // guest ids whose key is being worked out
    const pendingDrop = new Map();   // guest id → timer
    const staleSaid = new Map();     // guest id → when we last told it to knock again
    const connectCbs = [];
    const rivalCbs = [];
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
    const welcome = (to) => chan.send({ kind: 'welcome', from: 'host', to, pub: me.pub, epoch });
    chan.handlers.msg.push(async (m) => {
      if (!m || m.to !== 'host' || typeof m.from !== 'string') return;
      if (m.kind === 'knock' && m.pub) {
        // Guests knock until they hear back; one welcome per guest is enough.
        if (conns.has(m.from)) { welcome(m.from); return; }
        if (knocking.has(m.from)) return;
        knocking.add(m.from);
        const key = await sharedKey(me.pair, m.pub).catch(() => null);
        knocking.delete(m.from);
        if (!key) return;
        const from = m.from;
        const conn = sealedConn({ id: from, key, post: (box) => post(from, box) });
        conn.close = () => conn.sayBye();
        conn.onClose(() => { if (conns.get(from) === conn) conns.delete(from); });
        conns.set(from, conn);
        welcome(from);
        connectCbs.forEach(cb => cb(conn));
      } else if (m.kind === 'msg') {
        // Only what opens with this guest's key counts (a goodbye included).
        const conn = conns.get(m.from);
        if (conn) conn.receive(m);
        else if (Date.now() - (staleSaid.get(m.from) || 0) > 5_000) {
          // A guest we dropped (offline too long) is still talking: tell it to
          // knock again. Anyone could fake this, but all it does is make a
          // guest reconnect, so it needs no key.
          staleSaid.set(m.from, Date.now());
          chan.send({ kind: 'stale', from: 'host', to: m.from });
        }
      }
    });
    chan.handlers.leave.push((key) => {
      if (!conns.has(key)) return;
      clearTimeout(pendingDrop.get(key));
      pendingDrop.set(key, setTimeout(() => {
        if (chan.present().includes(key)) return;
        conns.get(key)?.fireClose();
      }, T.PRESENCE_GRACE_MS));
    });
    chan.handlers.join.push((key) => { clearTimeout(pendingDrop.get(key)); });
    // Another host on this code that outranks us: the table moved on while we
    // were away (a later epoch), or two players took over at the same moment
    // (the lower id keeps it).
    const outranked = () => chan.metas('host').some(x => x && x.inst && x.inst !== inst
      && (Number(x.epoch) > epoch || (Number(x.epoch) === epoch && String(x.inst) < inst)));
    // But anyone with the code can join presence as 'host' with any epoch, so a
    // host whose guests are still on the channel with it keeps the table: when
    // the table really moved on, this browser was away (it only just opened, or
    // only just came back online) or its guests already left for the new host.
    let calmSince = Date.now();
    chan.handlers.status.push((on) => { if (on) calmSince = Date.now(); });
    const serving = () => {
      const here = new Set(chan.present());
      return [...conns.keys()].some(k => here.has(k));
    };
    let yielded = false;
    chan.handlers.sync.push(() => {
      if (yielded || !outranked()) return;
      if (serving() && Date.now() - calmSince > T.RIVAL_WINDOW_MS) return;
      yielded = true;
      rivalCbs.forEach(cb => cb());
    });
    return {
      epoch,
      onConnect: (cb) => connectCbs.push(cb),
      // cb(true|false): whether friends can reach the table right now.
      onStatus: (cb) => chan.handlers.status.push(cb),
      // cb(): someone else runs this table now; stop being its host.
      onRival: (cb) => rivalCbs.push(cb),
      close: () => { [...conns.values()].forEach(c => c.sayBye()); conns.clear(); setTimeout(() => chan.leave(), 300); },
      // Leave without a word (the guests already know, or talk to a new host now).
      drop: () => { conns.forEach(c => c.fireClose()); conns.clear(); chan.leave(); },
    };
  },
  async join(code, { findHostMs = T.FIND_HOST_MS } = {}) {
    const id = `g-${Math.random().toString(36).slice(2, 12)}`;
    const chan = await joinChannel(code, id);
    await chan.track();
    const me = await newKeyPair();
    // Knock until the host answers. Presence is only a hint: a host whose
    // presence was lost (a phone that came back from the background) still
    // answers a knock, so we don't turn friends away on presence alone.
    return new Promise((resolve, reject) => {
      let conn = null, hostPub = null, settled = false, dropTimer = null, twoHosts = false;
      const start = Date.now();
      const knock = () => chan.send({ kind: 'knock', from: id, to: 'host', pub: me.pub });
      const fail = (err) => { if (settled) return; settled = true; clearInterval(knocker); chan.leave(); reject(err); };
      const knocker = setInterval(() => {
        const waited = Date.now() - start;
        if (waited >= findHostMs && !chan.present().includes('host')) fail(new NetError(NO_TABLE_MSG, 'no-table'));
        else if (waited >= T.ANSWER_MS) fail(new NetError('The table did not answer. Try again.', 'timeout'));
        else knock();
      }, T.KNOCK_EVERY_MS);
      const pubId = (pub) => `${pub?.x}|${pub?.y}`;
      const finish = async () => {
        if (settled) return;
        if (twoHosts) {
          fail(new NetError('Two tables answered at once, so it wasn\'t safe to join. Try again in a moment.', 'two-hosts'));
          return;
        }
        const key = await sharedKey(me.pair, hostPub).catch(() => null);
        if (settled) return;
        if (!key) { fail(new NetError('The table did not answer. Try again.', 'timeout')); return; }
        settled = true;
        conn = sealedConn({ id, key, post: (box) => chan.send({ kind: 'msg', from: id, to: 'host', ...box }) });
        conn.close = () => { conn.sayBye(); };
        conn.onClose(() => { clearTimeout(dropTimer); setTimeout(() => chan.leave(), 300); });
        resolve(conn);
      };
      chan.handlers.msg.push((m) => {
        if (m?.kind === 'batch' && m.from === 'host') { (m.boxes?.[id] || []).forEach(box => conn?.receive(box)); return; }
        if (!m || m.to !== id || m.from !== 'host') return;
        if (m.kind === 'welcome' && m.pub) {
          if (settled) return;
          if (!hostPub) {
            hostPub = m.pub;
            clearInterval(knocker);
            setTimeout(finish, T.WELCOME_WAIT_MS);
          } else if (pubId(m.pub) !== pubId(hostPub)) {
            twoHosts = true;
          }
        } else if (m.kind === 'msg') {
          conn?.receive(m);
        } else if (m.kind === 'stale' && conn && !conn.closed && !conn.checking) {
          // "Knock again" comes in the clear, so anyone could send it: believe
          // it only when the host on our key doesn't answer a ping.
          const c = conn;
          c.checking = true;
          c.ping(T.PING_MS).then((ok) => {
            c.checking = false;
            if (!ok && !c.closed) { c.stale = true; c.fireClose(); }
          });
        }
      });
      // The host left presence: after the grace time, carry on without it unless
      // it's back. Anyone can show up in presence as 'host', so a 'host' there
      // only counts if our host answers a ping on our key.
      chan.handlers.leave.push((key) => {
        if (key !== 'host' || !conn) return;
        clearTimeout(dropTimer);
        dropTimer = setTimeout(async () => {
          if (conn.closed) return;
          if (chan.present().includes('host') && await conn.ping(T.PING_MS)) return;
          conn.fireClose();
        }, T.HOST_GONE_GRACE_MS);
      });
      knock();
    });
  },
};
