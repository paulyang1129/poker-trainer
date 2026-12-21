/**
 * friendSession.js — runs a friends table over the network (no React).
 *
 * HostSession lives in the host's browser. It owns the real table state
 * (engine/friendTable.js), applies everyone's actions, runs the turn clock and
 * the next-hand countdown, and sends every connected player their own view.
 *
 * GuestSession lives in a friend's browser. It sends "sit", "act", "leave" and
 * "rebuy" requests and shows whatever view the host sends back.
 *
 * Messages (all plain JSON):
 *   guest → host  { t: 'hello', playerId, name, avatar }
 *                 { t: 'sit', seat } | { t: 'act', action } | { t: 'leave' } | { t: 'rebuy' }
 *   host → guest  { t: 'state', view, meta } | { t: 'error', msg } | { t: 'closed' }
 * meta: { code, running, turnMsLeft, nextHandMsLeft, connected: [seat...] }
 */

import {
  createFriendTable, sitDown, standUp, act, applyAction, startHand, rebuy, setAway,
  viewFor, legalActions, canStartHand, handInProgress, seatOf, TableError,
} from '../../engine/friendTable.js';
import { newTableCode, NetError } from '../../platform/friendNet.js';

export const TURN_MS = 30_000;       // time to act before the table checks or folds for you
export const AWAY_TURN_MS = 2_000;   // someone who lost their connection is skipped quickly
export const NEXT_HAND_MS = 5_000;   // result stays up this long before the next deal

export class HostSession {
  constructor({ transport, me, settings, onView, onError, now = () => Date.now() }) {
    this.transport = transport;
    this.me = me;                    // { playerId, name, avatar }
    this.settings = settings;
    this.onView = onView;
    this.onError = onError || (() => {});
    this.now = now;
    this.state = createFriendTable(settings);
    this.conns = new Map();          // conn.id → { conn, playerId, name, avatar }
    this.running = false;            // deal the next hand by itself
    this.turnTimer = null; this.turnDeadline = 0; this.turnKey = '';
    this.nextTimer = null; this.nextDeadline = 0;
    this.code = null;
  }

  async start() {
    for (let tries = 0; tries < 5; tries++) {
      const code = newTableCode();
      try {
        this.link = await this.transport.host(code);
        this.code = code;
        break;
      } catch (e) {
        if (!(e instanceof NetError) || e.kind !== 'code-taken') throw e;
      }
    }
    if (!this.code) throw new NetError('Could not open a table. Try again.');
    this.link.onConnect((conn) => this.addConn(conn));
    this.publish();
    return this.code;
  }

  stop() {
    clearTimeout(this.turnTimer); clearTimeout(this.nextTimer);
    this.conns.forEach(({ conn }) => { conn.send({ t: 'closed' }); setTimeout(() => conn.close(), 200); });
    this.conns.clear();
    setTimeout(() => this.link?.close(), 300);
    this.stopped = true;
  }

  addConn(conn) {
    const entry = { conn, playerId: null, name: 'Player', avatar: 'fox' };
    this.conns.set(conn.id, entry);
    conn.onMessage((m) => this.onMessage(entry, m));
    conn.onClose(() => {
      this.conns.delete(conn.id);
      if (!entry.playerId) return;
      // Same player may have reconnected on another connection already.
      if ([...this.conns.values()].some(e => e.playerId === entry.playerId)) return;
      this.update(setAway(this.state, entry.playerId, true));
    });
  }

  onMessage(entry, m) {
    if (this.stopped || !m || typeof m !== 'object') return;
    try {
      if (m.t === 'hello') {
        entry.playerId = String(m.playerId || '').slice(0, 64) || entry.conn.id;
        entry.name = String(m.name || 'Player').slice(0, 16);
        entry.avatar = String(m.avatar || 'fox').slice(0, 24);
        if (entry.playerId === this.me.playerId) entry.playerId = `${entry.playerId}-guest`;
        if (seatOf(this.state, entry.playerId) >= 0) this.update(setAway(this.state, entry.playerId, false));
        else this.sendView(entry);
        return;
      }
      if (!entry.playerId) return;
      this.perform(entry.playerId, m, entry);
    } catch (e) {
      if (e instanceof TableError) entry.conn.send({ t: 'error', msg: e.message });
      else { console.error(e); entry.conn.send({ t: 'error', msg: 'Something went wrong.' }); }
    }
  }

  // An action from any player, the host included.
  perform(playerId, m, who = this.me) {
    if (m.t === 'sit') this.update(sitDown(this.state, Number(m.seat), { playerId, name: who.name, avatar: who.avatar }));
    else if (m.t === 'act') this.update(act(this.state, playerId, m.action || {}));
    else if (m.t === 'leave') this.update(standUp(this.state, playerId));
    else if (m.t === 'rebuy') this.update(rebuy(this.state, playerId));
  }

  // The host's own buttons. Errors come back to the host's screen.
  hostDo(m) {
    try { this.perform(this.me.playerId, m); }
    catch (e) { if (e instanceof TableError) this.onError(e.message); else throw e; }
  }

  deal() {
    this.running = true;
    if (canStartHand(this.state)) this.dealNow();
    else this.publish();
  }

  pause() { this.running = false; clearTimeout(this.nextTimer); this.nextDeadline = 0; this.publish(); }

  dealNow() {
    clearTimeout(this.nextTimer); this.nextDeadline = 0;
    if (!canStartHand(this.state)) { this.publish(); return; }
    this.update(startHand(this.state));
  }

  update(next) {
    this.state = next;
    this.schedule();
    this.publish();
  }

  // Turn clock and next-hand countdown.
  schedule() {
    const h = this.state.hand;
    const live = handInProgress(this.state);
    const key = live ? `${h.num}:${h.street}:${h.toAct}:${h.log.length}` : '';
    if (key !== this.turnKey) {
      clearTimeout(this.turnTimer); this.turnDeadline = 0; this.turnKey = key;
      if (live && h.toAct >= 0) {
        const seat = this.state.seats[h.toAct];
        const ms = seat?.away ? AWAY_TURN_MS : TURN_MS;
        this.turnDeadline = this.now() + ms;
        this.turnTimer = setTimeout(() => this.timeOut(key), ms);
      }
    } else if (live && h.toAct >= 0 && this.state.seats[h.toAct]?.away && this.turnDeadline - this.now() > AWAY_TURN_MS) {
      // The player to act just dropped: shorten their clock.
      clearTimeout(this.turnTimer);
      this.turnDeadline = this.now() + AWAY_TURN_MS;
      this.turnTimer = setTimeout(() => this.timeOut(key), AWAY_TURN_MS);
    }
    if (!live && this.running && !this.nextDeadline && canStartHand(this.state)) {
      const wait = h ? NEXT_HAND_MS : 300;
      this.nextDeadline = this.now() + wait;
      this.nextTimer = setTimeout(() => { this.nextDeadline = 0; if (this.running) this.dealNow(); }, wait);
    }
    if (live) { clearTimeout(this.nextTimer); this.nextDeadline = 0; }
  }

  // Out of time: check if that's free, otherwise fold.
  timeOut(key) {
    if (this.stopped || key !== this.turnKey) return;
    const seat = this.state.hand?.toAct;
    const legal = legalActions(this.state, seat);
    if (!legal) return;
    this.turnKey = '';
    this.update(applyAction(this.state, seat, { type: legal.canCheck ? 'check' : 'fold' }));
  }

  meta() {
    const connected = new Set([this.me.playerId, ...[...this.conns.values()].map(e => e.playerId)]);
    return {
      code: this.code,
      running: this.running,
      isHost: false,
      turnMsLeft: this.turnDeadline ? Math.max(0, this.turnDeadline - this.now()) : 0,
      nextHandMsLeft: this.nextDeadline ? Math.max(0, this.nextDeadline - this.now()) : 0,
      hostSeat: seatOf(this.state, this.me.playerId),
      connected: this.state.seats.map(s => !!s && connected.has(s.playerId)),
    };
  }

  sendView(entry, meta = this.meta()) {
    entry.conn.send({ t: 'state', view: viewFor(this.state, entry.playerId), meta });
  }

  publish() {
    if (this.stopped) return;
    const meta = this.meta();
    this.conns.forEach(entry => { if (entry.playerId) this.sendView(entry, meta); });
    this.onView(viewFor(this.state, this.me.playerId), { ...meta, isHost: true });
  }
}

export class GuestSession {
  constructor({ transport, code, me, onView, onError, onClosed }) {
    Object.assign(this, { transport, code, me, onView, onError, onClosed });
  }

  async start() {
    this.conn = await this.transport.join(this.code);
    this.conn.onMessage((m) => {
      if (!m || this.left) return;   // after Leave, ignore what's still in flight
      if (m.t === 'state') this.onView(m.view, { ...m.meta, isHost: false });
      else if (m.t === 'error') this.onError?.(m.msg);
      else if (m.t === 'closed') { this.hostClosed = true; this.onClosed?.('The host closed the table.'); }
    });
    this.conn.onClose(() => { if (!this.left && !this.hostClosed) this.onClosed?.('Lost the connection to the table.'); });
    this.conn.send({ t: 'hello', ...this.me });
  }

  send(m) { this.conn?.send(m); }
  stop() { this.left = true; this.conn?.send({ t: 'leave' }); setTimeout(() => this.conn?.close(), 150); }
}
