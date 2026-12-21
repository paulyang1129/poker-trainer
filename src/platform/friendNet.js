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
 * peer  — the real one. PeerJS opens a direct (WebRTC) data channel between the
 *         browsers; its free public server (0.peerjs.com) only introduces them.
 *         No account, no keys. The host registers as `pokertrainer-<CODE>`.
 * local — BroadcastChannel between tabs of one browser. Used by the Playwright
 *         tests and for trying a table alone: add ?net=local to the address.
 */

const PEER_PREFIX = 'pokertrainer-';
const JOIN_TIMEOUT_MS = 15_000;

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

export function pickTransport() {
  if (typeof window === 'undefined') return peerTransport;
  const params = new URLSearchParams(window.location.search);
  if (params.get('net') === 'local' || window.__POKER_FRIENDS_LOCAL__) return localTransport;
  return peerTransport;
}

// ── PeerJS ───────────────────────────────────────────────────────────────────

async function loadPeer() {
  const mod = await import('peerjs');
  return mod.Peer || mod.default;
}

function wrapPeerConn(c) {
  const msgCbs = [], closeCbs = [];
  let closed = false;
  const fireClose = () => { if (closed) return; closed = true; closeCbs.forEach(cb => cb()); };
  c.on('data', (d) => msgCbs.forEach(cb => cb(d)));
  c.on('close', fireClose);
  c.on('error', fireClose);
  // Some browsers never fire 'close' when the other side vanishes; watch the ICE state too.
  const pc = c.peerConnection;
  if (pc) pc.addEventListener?.('iceconnectionstatechange', () => {
    if (['failed', 'closed', 'disconnected'].includes(pc.iceConnectionState)) {
      // 'disconnected' can recover; give it a few seconds.
      if (pc.iceConnectionState === 'disconnected') setTimeout(() => { if (pc.iceConnectionState !== 'connected') fireClose(); }, 6000);
      else fireClose();
    }
  });
  return {
    id: c.connectionId || c.peer,
    send: (msg) => { if (!closed && c.open) c.send(msg); },
    onMessage: (cb) => msgCbs.push(cb),
    onClose: (cb) => closeCbs.push(cb),
    close: () => { try { c.close(); } catch { /* already closed */ } fireClose(); },
  };
}

export const peerTransport = {
  name: 'peer',
  async host(code) {
    const Peer = await loadPeer();
    const peer = new Peer(PEER_PREFIX + code, { debug: 0 });
    await new Promise((resolve, reject) => {
      peer.once('open', resolve);
      peer.once('error', (err) => reject(err?.type === 'unavailable-id'
        ? new NetError('That table code is taken.', 'code-taken')
        : new NetError('Could not reach the connection service. Check your internet and try again.', err?.type)));
    });
    const connectCbs = [];
    peer.on('connection', (c) => {
      c.on('open', () => { const w = wrapPeerConn(c); connectCbs.forEach(cb => cb(w)); });
    });
    // Losing the connection service only stops new friends joining; keep trying.
    peer.on('disconnected', () => { if (!peer.destroyed) setTimeout(() => { try { peer.reconnect(); } catch { /* destroyed */ } }, 2000); });
    peer.on('error', () => { /* per-connection errors are handled on the connection */ });
    return { onConnect: (cb) => connectCbs.push(cb), close: () => peer.destroy() };
  },
  async join(code) {
    const Peer = await loadPeer();
    const peer = new Peer({ debug: 0 });
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { peer.destroy(); reject(new NetError('Could not connect to that table. Check the code, and that the host still has it open.', 'timeout')); }, JOIN_TIMEOUT_MS);
      const fail = (msg, kind) => { clearTimeout(timer); peer.destroy(); reject(new NetError(msg, kind)); };
      peer.once('error', (err) => {
        if (err?.type === 'peer-unavailable') fail('No open table has that code.', 'no-table');
        else fail('Could not reach the connection service. Check your internet and try again.', err?.type);
      });
      peer.once('open', () => {
        const c = peer.connect(PEER_PREFIX + code, { reliable: true, serialization: 'json' });
        c.once('open', () => {
          clearTimeout(timer);
          const w = wrapPeerConn(c);
          const close = w.close;
          w.close = () => { close(); peer.destroy(); };
          w.onClose(() => peer.destroy());
          resolve(w);
        });
      });
    });
  },
};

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
