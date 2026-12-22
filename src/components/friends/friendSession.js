/**
 * friendSession.js — runs a friends table over the network (no React).
 *
 * HostSession lives in the host's browser. It owns the real table state
 * (engine/friendTable.js), applies everyone's actions, runs the turn clock and
 * the next-hand countdown, and sends every connected player their own view.
 *
 * The host can also fill empty seats with bots ({ t: 'addBot', seat } and
 * { t: 'removeBot', seat } through hostDo; guests can't send these). The bots'
 * brains and the table's reads live here, so the host's browser decides for
 * them (engine/botBrain/friendBots.js) after a short, human-looking pause.
 *
 * Host powers, also only through hostDo: { t: 'adjustChips', seat, delta }
 * (give + / take −), { t: 'hostSitOut', seat }, { t: 'kick', seat } (the
 * player's connection gets { t: 'closed', msg } and they can't sit at this
 * table again) and { t: 'settings', bigBlind?, startingStack? }.
 *
 * GuestSession lives in a friend's browser. It sends "sit", "act", "leave" and
 * "rebuy" requests and shows whatever view the host sends back.
 *
 * Messages (all plain JSON):
 *   guest → host  { t: 'hello', playerId, name, avatar }
 *                 { t: 'sit', seat, buyIn? } | { t: 'act', action } | { t: 'leave' } | { t: 'rebuy', amount? } | { t: 'sitOut' } | { t: 'back' }
 *   host → guest  { t: 'state', view, meta } | { t: 'error', msg } | { t: 'closed', msg? }
 * meta: { code, running, turnMsLeft, nextHandMsLeft, connected: [seat...] }
 */

import {
  createFriendTable, sitDown, standUp, act, applyAction, startHand, rebuy, setAway, sitOut, comeBack,
  viewFor, legalActions, canStartHand, handInProgress, seatOf, TableError,
  addBot, removeBot, isBot, BOT_ID_PREFIX, dealRunout,
  adjustChips, hostSitOut, kickPlayer, changeSettings, isBanned, REMOVED_MSG,
} from '../../engine/friendTable.js';
import { createBrain, createReads } from '../../engine/botBrain/index.js';
import { friendBotAction, friendHandFinished, nextBotIdentity } from '../../engine/botBrain/friendBots.js';
import { newTableCode, NetError } from '../../platform/friendNet.js';

// Time to act before the table checks or folds for you. Everyone gets the full
// clock, someone who lost their connection too (nobody plays for them), and
// running out of time sits you out until you tap "I'm back".
export const TURN_MS = 30_000;
export const NEXT_HAND_MS = 5_000;   // result stays up this long before the next deal
// A bot "thinks" this long before it acts, so its moves read like a person's.
export const BOT_THINK_MS = [700, 1500];
// When everyone is all-in, the next street of the board comes out this long
// after the last one (and the showdown this long after the river), so the
// run-out reads like a dealer dealing it rather than five cards at once.
export const RUNOUT_STREET_MS = 1_600;
const botThinkMs = () => BOT_THINK_MS[0] + Math.random() * (BOT_THINK_MS[1] - BOT_THINK_MS[0]);

export class HostSession {
  constructor({ transport, me, settings, onView, onError, now = () => Date.now(), botDelay = botThinkMs, runoutDelay = RUNOUT_STREET_MS, rng = Math.random, turnMs = TURN_MS }) {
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
    this.botDelay = typeof botDelay === 'function' ? botDelay : () => botDelay;
    this.runoutDelay = runoutDelay;
    this.rng = rng;
    this.turnMs = turnMs;
    this.brains = {};                // bot playerId → its brain (personality + mood)
    this.reads = createReads();      // what the bots have seen of everyone at this table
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
    // While the host's phone is offline friends can't find the table: say so on the host's screen.
    this.link.onStatus?.((online) => { this.offline = !online; this.publish(); });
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
        // Only the host makes bots: a guest can't take a bot's id and play its hand.
        if (entry.playerId.startsWith(BOT_ID_PREFIX)) entry.playerId = `p-${entry.playerId}`;
        // Someone the host removed can't come back to this table.
        if (isBanned(this.state, entry.playerId)) { this.dropConn(entry, REMOVED_MSG); return; }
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
    if (m.t === 'sit') this.update(sitDown(this.state, Number(m.seat), { playerId, name: who.name, avatar: who.avatar, buyIn: m.buyIn }));
    else if (m.t === 'act') this.update(act(this.state, playerId, m.action || {}));
    else if (m.t === 'leave') this.update(standUp(this.state, playerId));
    else if (m.t === 'back') this.update(comeBack(this.state, playerId));
    // Sitting out on purpose: you play out a hand you're in, then aren't dealt in until you tap I'm back.
    else if (m.t === 'sitOut') this.update(sitOut(this.state, playerId));
    else if (m.t === 'rebuy') this.update(rebuy(this.state, playerId, m.amount));
  }

  // The host's own buttons. Errors come back to the host's screen.
  hostDo(m) {
    try {
      if (m.t === 'addBot') this.addBotAt(Number(m.seat));
      else if (m.t === 'removeBot') this.update(removeBot(this.state, Number(m.seat)));
      else if (m.t === 'adjustChips') this.update(adjustChips(this.state, Number(m.seat), Number(m.delta)));
      else if (m.t === 'hostSitOut') this.update(hostSitOut(this.state, Number(m.seat)));
      else if (m.t === 'settings') this.update(changeSettings(this.state, { bigBlind: m.bigBlind, startingStack: m.startingStack }));
      else if (m.t === 'kick') this.kick(Number(m.seat));
      else this.perform(this.me.playerId, m);
    } catch (e) { if (e instanceof TableError) this.onError(e.message); else throw e; }
  }

  // The host removes a player: off the table now, and their screen goes back
  // to the lobby with a note. The host can't remove themselves (Close table).
  kick(seat) {
    const s = this.state.seats[seat];
    if (s && s.playerId === this.me.playerId) throw new TableError('To leave your own table, close it.');
    this.update(kickPlayer(this.state, seat));
    if (!s || s.bot) return;
    this.conns.forEach(entry => { if (entry.playerId === s.playerId) this.dropConn(entry, REMOVED_MSG); });
  }

  dropConn(entry, msg) {
    entry.conn.send({ t: 'closed', msg });
    entry.playerId = null;   // so closing it doesn't mark anyone away
    setTimeout(() => entry.conn.close(), 200);
  }

  // A bot takes an empty seat: same brains as the Bots tab, each its own blend.
  addBotAt(seat) {
    const who = nextBotIdentity(this.state, this.rng);
    const next = addBot(this.state, seat, who);
    this.brains[who.playerId] = createBrain(undefined, this.rng);
    this.update(next);
  }

  // The bot to act plays its move.
  botMove(key) {
    if (this.stopped || key !== this.turnKey) return;
    const seat = this.state.hand?.toAct;
    if (!isBot(this.state.seats[seat])) return;
    const s = this.state.seats[seat];
    const brain = this.brains[s.playerId] || (this.brains[s.playerId] = createBrain(undefined, this.rng));
    let next;
    try {
      const action = friendBotAction(this.state, seat, brain, this.reads, this.rng);
      if (!action) return;
      next = applyAction(this.state, seat, action);
    } catch (e) {
      // Never let a bot stall the table: check if free, else fold.
      const legal = legalActions(this.state, seat);
      if (!legal) return;
      next = applyAction(this.state, seat, { type: legal.canCheck ? 'check' : 'fold' });
    }
    this.turnKey = '';
    this.update(next);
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
    const before = this.state.hand;
    this.state = next;
    // A hand just ended: the bots remember what they saw and their moods move.
    const h = next.hand;
    if (h?.result && !(before && before.num === h.num && before.result)) {
      this.brains = friendHandFinished(next, this.brains, this.reads);
    }
    this.schedule();
    this.publish();
  }

  // Turn clock and next-hand countdown.
  schedule() {
    const h = this.state.hand;
    const live = handInProgress(this.state);
    // The turn's identity: hand, street, who's to act and how many times they've
    // acted this street. Someone else's move that doesn't change the turn (another
    // player leaving and folding out of turn) keeps the same clock running.
    const key = live
      ? `${h.num}:${h.street}:${h.toAct}:${h.log.filter(e => e.seat === h.toAct && e.street === h.street).length}`
      : '';
    if (key !== this.turnKey) {
      clearTimeout(this.turnTimer); this.turnDeadline = 0; this.turnKey = key;
      if (live && h.runout) {
        // All-in: deal the next street (or go to the showdown) after a pause.
        this.turnTimer = setTimeout(() => this.runoutStep(key), Math.max(0, this.runoutDelay));
      } else if (live && h.toAct >= 0 && isBot(this.state.seats[h.toAct])) {
        // A bot's turn: no clock on screen, it acts after a short pause.
        this.turnTimer = setTimeout(() => this.botMove(key), Math.max(0, this.botDelay()));
      } else if (live && h.toAct >= 0) {
        const ms = this.turnMs;
        this.turnDeadline = this.now() + ms;
        this.turnTimer = setTimeout(() => this.timeOut(key), ms);
      }
    }
    if (!live && this.running && !this.nextDeadline && canStartHand(this.state)) {
      const wait = h ? NEXT_HAND_MS : 300;
      this.nextDeadline = this.now() + wait;
      this.nextTimer = setTimeout(() => { this.nextDeadline = 0; if (this.running) this.dealNow(); }, wait);
    }
    if (live) { clearTimeout(this.nextTimer); this.nextDeadline = 0; }
  }

  // The next street of an all-in run-out, for everyone at once.
  runoutStep(key) {
    if (this.stopped || key !== this.turnKey) return;
    this.turnKey = '';
    this.update(dealRunout(this.state));
  }

  // Out of time: check if that's free, otherwise fold, and sit the player out
  // of the next hands until they tap "I'm back".
  timeOut(key) {
    if (this.stopped || key !== this.turnKey) return;
    const seat = this.state.hand?.toAct;
    const legal = legalActions(this.state, seat);
    if (!legal) return;
    this.turnKey = '';
    const next = applyAction(this.state, seat, { type: legal.canCheck ? 'check' : 'fold' });
    this.update(sitOut(next, this.state.seats[seat].playerId));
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
      connected: this.state.seats.map(s => !!s && (!!s.bot || connected.has(s.playerId))),
    };
  }

  sendView(entry, meta = this.meta()) {
    entry.conn.send({ t: 'state', view: viewFor(this.state, entry.playerId), meta });
  }

  publish() {
    if (this.stopped) return;
    const meta = this.meta();
    this.conns.forEach(entry => { if (entry.playerId) this.sendView(entry, meta); });
    this.onView(viewFor(this.state, this.me.playerId), { ...meta, isHost: true, offline: !!this.offline });
  }
}

// ── Screen decisions (pure, so they're tested in Node) ──────────────────────

/**
 * The move a queued pre-action plays when your turn comes, or null if it's
 * dropped. queued: { id: 'fold'|'checkCall'|'raise', callCost } (callCost: the
 * price to call when it was queued); legal: legalActions for your turn.
 * Returns { type } to send, { openRaise: true } to open the raise sheet, or null.
 */
export function preActionMove(queued, legal) {
  if (!queued || !legal) return null;
  // A queued fold checks instead when checking is free: never fold for nothing.
  // (The engine still accepts a fold with nothing to call if you tap Fold yourself.)
  if (queued.id === 'fold') return { type: legal.canCheck ? 'check' : 'fold' };
  if (queued.id === 'checkCall') {
    // Dropped if it was a check and someone bet, or the call got bigger.
    const ok = queued.callCost === 0 ? legal.toCall === 0 : legal.toCall <= queued.callCost;
    return ok ? { type: 'call' } : null;
  }
  if (queued.id === 'raise' && legal.canRaise) return { openRaise: true };
  return null;
}

// The host's Close table ends the game for everyone, so it asks first while a
// hand is being played or other people (not bots) are sitting at the table.
export function closeNeedsConfirm(view, isHost) {
  if (!isHost || !view) return false;
  const handOn = !!view.hand && !view.hand.result;
  const othersSeated = view.seats.some((s, i) => !!s && !s.bot && i !== view.mySeat);
  return handOn || othersSeated;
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
      else if (m.t === 'closed') { this.hostClosed = true; this.onClosed?.(typeof m.msg === 'string' && m.msg ? m.msg.slice(0, 120) : 'The host closed the table.'); }
    });
    this.conn.onClose(() => { if (!this.left && !this.hostClosed) this.onClosed?.('Lost the connection to the table.'); });
    this.conn.send({ t: 'hello', ...this.me });
  }

  send(m) { this.conn?.send(m); }
  stop() { this.left = true; this.conn?.send({ t: 'leave' }); setTimeout(() => this.conn?.close(), 150); }
}
