/**
 * tableSession.js — one player's seat at a server-run friends table (no React).
 *
 * The server (engine/friendServer.js behind platform/friendServerNet.js) holds
 * the table; this only sends your requests, takes the views it gets back or
 * has pushed to it (your own cards and what's public), and keeps two small
 * jobs a server without timers can't do itself:
 *   - Ticking: when a clock is due (a bot's move, the next run-out street, a turn
 *     that ran out, the next deal) one browser asks the server to run it. The
 *     player in the lowest seat that's online goes first; everyone else waits a
 *     little longer, so it still happens if that player's tab is gone.
 *   - Away: a seated person whose tab has been gone a while is reported, and the
 *     server sits them out if it hasn't heard from them either. So the server
 *     always hears from a seated player whose tab is open: a heartbeat tick goes
 *     out whenever nothing else has for HEARTBEAT_MS.
 *   - Catching up: a push can go missing, so a table that's gone quiet is asked
 *     for again (with its chat), and so is one whose newest chat line (meta.chatSeq)
 *     never arrived.
 *
 * Same hooks as the old host-run sessions: onView(view, meta), onError(msg),
 * onClosed(msg), onChat(lines). meta.connected comes from presence here.
 */
import { APP_RESUME_EVENT } from '../../platform/native.js';
import { playerTopic, AWAY_MS } from '../../engine/friendServer.js';
import { actTurnKey } from '../../engine/friendTable.js';
import { NetError } from '../../platform/friendNet.js';
import { UPDATE_MSG } from '../../engine/protocol.js';

const TICK_SLACK_MS = 60;        // a little after the deadline, so the server sees it as due
const TICK_STAGGER_MS = 1_200;   // each browser further down the line waits this much longer
// A push can go missing (a dropped connection). While a hand is on and nothing
// has come from the table for this long, ask for it again.
const QUIET_RESYNC_MS = 12_000;
// Between hands (nothing due, so maybe nothing for a long while): ask now and then.
const QUIET_IDLE_RESYNC_MS = 30_000;
// A seated player's browser says it's still here at least this often (well inside
// AWAY_MS, allowing for the server keeping "last heard" to the nearest 10s).
export const HEARTBEAT_MS = 8_000;
// A chat line the table says exists but hasn't arrived after this long was missed.
const CHAT_CATCHUP_MS = 1_500;

// A table that hasn't answered in this long shows "Reconnecting…".
export const SLOW_MS = 3000;
const visible = () => typeof document === 'undefined' || document.visibilityState === 'visible';
const chatNum = (line) => { const m = /^s-(\d+)$/.exec(String(line?.id || '')); return m ? Number(m[1]) : 0; };

export class TableSession {
  constructor({ net, me, onView, onError, onClosed, onChat, onNote, onEmote }) {
    Object.assign(this, { net, me, onView, onError, onClosed, onChat, onNote, onEmote });
    this.rev = -1;
    this.view = null; this.meta = null;
    this.missing = new Map();    // seat → when presence last lost it
    this.chatSeq = 0;            // the newest chat line this screen has
    this.trackedSeat = undefined;
    this.sentAt = 0;
    this.slowMs = SLOW_MS;       // tests shorten it
  }

  get isHost() { return !!this.meta?.isHost; }

  async open(settings) {
    const reply = await this.net.call({ op: 'open', ...this.me, settings });
    // This copy of the app is older than the server serves: nothing to retry.
    if (reply.t === 'upgrade') throw new NetError(UPDATE_MSG, 'closed');
    if (reply.t !== 'state') throw new NetError(reply.msg || 'Could not open a table. Try again.');
    this.code = reply.meta.code;
    await this.attach();
    this.take(reply);
    return this.code;
  }

  async join(code) {
    this.code = code;
    const reply = await this.net.call({ op: 'hello', code, ...this.me });
    if (reply.t === 'closed') throw new NetError(reply.msg || 'That table has closed.', 'closed');
    if (reply.t === 'upgrade') throw new NetError(UPDATE_MSG, 'closed');
    if (reply.t !== 'state') throw new NetError(reply.msg || 'Could not join that table.');
    await this.attach();
    this.take(reply);
  }

  async attach() {
    this.topic = await playerTopic(this.code, this.me.playerId);
    this.unlisten = this.net.listen(this.topic, (m) => this.take(m), () => this.resync());
    this.pres = this.net.presence(this.code, () => this.presenceChanged());
    this.awayTimer = setInterval(() => { this.checkAway(); this.checkQuiet(); }, 4_000);
    // Back from the background (a phone): pushes may have been missed.
    this.onVisible = () => { if (document.visibilityState === 'visible') this.resync(); };
    if (typeof document !== 'undefined') document.addEventListener('visibilitychange', this.onVisible);
    // The connection: say so at once when it drops, and catch up when it's back.
    this.onOffline = () => this.setOffline(true);
    this.onOnline = () => this.resync();
    if (typeof window !== 'undefined') { window.addEventListener('offline', this.onOffline); window.addEventListener('online', this.onOnline); }
    // The phone app back at the front (platform/nativeStart.js): ask again.
    this.onResume = () => this.resync();
    if (typeof window !== 'undefined') window.addEventListener(APP_RESUME_EVENT, this.onResume);
  }

  setOffline(on) {
    if (this.done || !!this.offline === on) return;
    this.offline = on;
    this.emit();
  }

  gotChat(lines) {
    for (const l of lines) this.chatSeq = Math.max(this.chatSeq, chatNum(l));
    this.onChat?.(lines);
  }

  // Everything from the server lands here: replies and pushes alike.
  take(m) {
    if (this.done || !m || typeof m !== 'object') return;
    this.note(`in ${m.t}${m.rev != null ? ` r${m.rev}` : ''}${m.view?.hand ? ` h${m.view.hand.num} ${m.view.hand.street} act${m.view.hand.toAct}${m.view.hand.result ? ' result' : ''}` : ''}${m.meta ? ` due${m.meta.dueMs}` : ''}${m.msg ? ` ${m.msg}` : ''}`);
    if (m.chatLog && Array.isArray(m.chatLog)) this.gotChat(m.chatLog);
    if (Array.isArray(m.chat)) this.gotChat(m.chat);
    // Reactions (yours come back on the reply, everyone else's are pushed).
    if (Array.isArray(m.emotes)) m.emotes.forEach(e => this.onEmote?.(e));
    if (m.t === 'state') {
      // Pushes can overtake each other: an older table than we have is ignored.
      if (typeof m.rev === 'number' && m.rev < this.rev) return;
      // The same table again (a tick that found nothing due yet): don't ask again straight away.
      this.sameRev = typeof m.rev === 'number' && m.rev === this.rev;
      this.rev = typeof m.rev === 'number' ? m.rev : this.rev;
      this.view = m.view; this.meta = m.meta; this.metaAt = Date.now(); this.heardAt = Date.now();
      // Presence only when the seat changed: each update goes to everyone at the table.
      const seat = m.view?.mySeat ?? -1;
      if (seat !== this.trackedSeat) { this.trackedSeat = seat; this.pres?.set({ seat }); }
      this.emit();
      this.scheduleTick();
      this.checkChat();
    } else if (m.t === 'chat' && m.line) this.gotChat([m.line]);
    else if (m.t === 'emote') this.onEmote?.(m);
    else if (m.t === 'error') { if (m.state) this.take(m.state); this.onError?.(m.msg); }
    // The server stopped serving this copy of the app mid-table (engine/protocol.js).
    else if (m.t === 'upgrade') { this.finish(); this.onClosed?.(UPDATE_MSG); }
    else if (m.t === 'closed') { this.finish(); this.onClosed?.(typeof m.msg === 'string' && m.msg ? m.msg.slice(0, 120) : 'The host closed the table.'); }
  }

  onlineSeats() {
    const seats = new Set();
    for (const p of this.pres?.list() || []) if (Number.isInteger(p?.seat) && p.seat >= 0) seats.add(p.seat);
    return seats;
  }

  // Hands the screen the latest view. Presence alone (who's online) only
  // redraws when someone came or went, and the clocks are counted down from
  // when the server sent them, so a redraw never restarts the turn clock.
  emit(onlyIfOnlineChanged = false) {
    if (!this.view) return;
    const online = this.onlineSeats();
    if (this.view.mySeat >= 0) online.add(this.view.mySeat);
    const connected = this.view.seats.map((s, i) => !!s && (!!s.bot || online.has(i)));
    const key = `${connected.join()}|${(this.pres?.list() || []).length}`;
    if (onlyIfOnlineChanged && key === this.connectedKey) return;
    this.connectedKey = key;
    const gone = Date.now() - (this.metaAt || Date.now());
    const left = (ms) => (ms > 0 ? Math.max(1, ms - gone) : ms);
    // A move sent and not yet answered: meta.moving greys your buttons straight
    // away, so a second tap can't go in on the old turn (legal stays, so the
    // pre-action row doesn't flash up meanwhile).
    // People here without a seat (presence says seat -1), you included if you're watching.
    const watchers = (this.pres?.list() || []).filter(p => !(Number.isInteger(p?.seat) && p.seat >= 0)).length;
    this.onView(this.view, {
      ...this.meta, connected, watchers, moving: !!this.moving, offline: !!this.offline, slow: !!this.slow,
      turnMsLeft: left(this.meta?.turnMsLeft), nextHandMsLeft: left(this.meta?.nextHandMsLeft),
    });
  }

  presenceChanged() {
    this.emit(true);
    // Whoever goes first at ticking may have changed.
    this.scheduleTick();
  }

  // My place in line to send a due tick: the lowest online seat goes first.
  tickRank() {
    const online = [...this.onlineSeats()].filter(i => this.view?.seats[i] && !this.view.seats[i].bot).sort((a, b) => a - b);
    const mine = this.view?.mySeat ?? -1;
    const i = online.indexOf(mine);
    return i >= 0 ? i : online.length;
  }

  scheduleTick() {
    clearTimeout(this.tickTimer);
    const due = this.meta?.dueMs;
    if (this.done || !(due >= 0)) return;
    const wait = due + TICK_SLACK_MS + this.tickRank() * TICK_STAGGER_MS - (Date.now() - (this.metaAt || Date.now()));
    this.tickTimer = setTimeout(() => this.request({ op: 'tick' }, true), Math.max(this.sameRev ? 300 : 0, wait));
  }

  checkAway() {
    if (this.done || !this.view || this.tickRank() !== 0) return;
    const online = this.onlineSeats();
    const now = Date.now();
    const report = [];
    this.view.seats.forEach((s, i) => {
      if (!s || s.bot || s.away || online.has(i) || i === this.view.mySeat) { this.missing.delete(i); return; }
      if (!this.missing.has(i)) this.missing.set(i, now);
      else if (now - this.missing.get(i) >= AWAY_MS) report.push(i);
    });
    if (report.length) { report.forEach(i => this.missing.set(i, now)); this.request({ op: 'away', m: { seats: report } }, true); }
  }

  // Every 4s: a seated player's heartbeat, and asking again when the table has
  // gone quiet (a missed push), during a hand or between them.
  checkQuiet() {
    if (this.done || !this.view) return;
    const now = Date.now();
    const h = this.view.hand;
    const quietFor = (h && !h.result) ? QUIET_RESYNC_MS : QUIET_IDLE_RESYNC_MS;
    if (now - (this.heardAt || 0) >= quietFor) {
      this.heardAt = now;
      // A hello also brings back chat lines that were missed (a tab in the background just ticks).
      if (visible()) this.resync(); else this.request({ op: 'tick' }, true);
    } else if (this.view.mySeat >= 0 && now - this.sentAt >= HEARTBEAT_MS) {
      // Hidden or not: a player whose tab is in the background is still at the
      // table (pushes keep heardAt fresh there, so the branch above doesn't
      // fire), and a host the server stops hearing from is handed over.
      this.request({ op: 'tick' }, true);
    }
  }

  // The table has a newer chat line than this screen: its push may just be on
  // its way, so wait a moment, then ask for the table (and its chat) again.
  checkChat() {
    const want = Number(this.meta?.chatSeq) || 0;
    if (want <= this.chatSeq || this.chatTimer) return;
    this.chatTimer = setTimeout(() => {
      this.chatTimer = null;
      if (!this.done && (Number(this.meta?.chatSeq) || 0) > this.chatSeq) this.resync();
    }, CHAT_CATCHUP_MS);
  }

  resync() { if (!this.done && this.code) this.request({ op: 'hello', ...this.me }, true); }

  // The last few things this session saw and sent, for the e2e tests' failure output (?net=local only).
  note(line) {
    if (this.net?.name !== 'local') return;
    const t = (this.trace ||= []);
    t.push(`${(performance.now() / 1000).toFixed(2)} ${line}`);
    if (t.length > 80) t.shift();
    if (typeof window !== 'undefined') window.__friendsTrace = t;
  }

  async request(req, quiet = false) {
    if (this.done) return;
    this.note(`out ${req.op}${req.m?.t ? ` ${req.m.t}` : ''}${req.m?.action?.type ? ` ${req.m.action.type}` : ''} (had r${this.rev})`);
    this.inFlight = (this.inFlight || 0) + 1;
    this.sentAt = Date.now();
    // No answer after SLOW_MS: the screen says it's reconnecting (meta.slow)
    // until this or a later request is answered.
    const slowTimer = setTimeout(() => this.setSlow(true), this.slowMs);
    try {
      const reply = await this.net.call({ ...req, code: this.code, playerId: this.me.playerId });
      this.setOffline(false);
      this.setSlow(false);
      this.take(reply);
    } catch (e) {
      // No answer at all (not a refusal): the screen says it's reconnecting.
      if (e?.kind === 'offline') this.setOffline(true);
      else this.setSlow(false);
      if (!quiet) this.onError?.(e?.message || 'Could not reach the table service.');
    } finally { clearTimeout(slowTimer); this.inFlight -= 1; }
  }

  setSlow(on) {
    if (this.done || !!this.slow === on) return;
    this.slow = on;
    this.emit();
  }

  // Report the person in a seat (server op 'report'). Resolves { ok, msg } for
  // the player's card; the table itself comes back as usual.
  async report(seat) {
    if (this.done) return { ok: false, msg: 'You left the table.' };
    let reply;
    try {
      reply = await this.net.call({ op: 'report', m: { seat }, code: this.code, playerId: this.me.playerId });
    } catch (e) {
      return { ok: false, msg: e?.message || 'Could not reach the table service.' };
    }
    if (reply?.t === 'error') { if (reply.state) this.take(reply.state); return { ok: false, msg: reply.msg || 'Could not send the report.' }; }
    this.take(reply);
    return reply?.reported ? { ok: true, msg: reply.reported.msg || 'Thanks. Your report was sent.' } : { ok: false, msg: 'Could not send the report. Try again later.' };
  }

  // A move or a host button (the server checks which you may do). A move says
  // which turn it was picked on, so the server refuses it if that turn is over.
  async send(m) {
    if (m?.t !== 'act') return this.request({ op: 'do', m });
    if (this.moving) return;
    this.moving = true; this.emit();
    const turn = actTurnKey(this.view?.hand);
    try { await this.request({ op: 'do', m: turn ? { ...m, turn } : m }); } finally { this.moving = false; this.emit(); }
  }
  hostDo(m) { return this.send(m); }
  deal() { return this.send({ t: 'deal' }); }
  pause() { return this.send({ t: 'pause' }); }

  finish() {
    if (this.done) return;
    this.done = true;
    clearTimeout(this.tickTimer); clearInterval(this.awayTimer); clearTimeout(this.chatTimer);
    this.unlisten?.(); this.pres?.close();
    if (typeof document !== 'undefined' && this.onVisible) document.removeEventListener('visibilitychange', this.onVisible);
    if (typeof window !== 'undefined' && this.onOffline) { window.removeEventListener('offline', this.onOffline); window.removeEventListener('online', this.onOnline); }
    if (typeof window !== 'undefined' && this.onResume) window.removeEventListener(APP_RESUME_EVENT, this.onResume);
  }

  // Off this screen, seat kept (the table carries on without you watching).
  detach() { this.finish(); }
  // The host leaves and the table carries on: the next person there becomes host
  // (the server picks them); the old host keeps the seat as a player.
  handOff() { const r = this.request({ op: 'do', m: { t: 'handoff' } }, true); this.finish(); return r; }
  // Give up the seat (chips are kept for you if you sit down again).
  leaveSeat() { const r = this.request({ op: 'do', m: { t: 'leave' } }, true); this.finish(); return r; }
  // The host ends the table for everyone.
  close() { const code = this.code; this.finish(); return this.net.call({ op: 'close', code, playerId: this.me.playerId }).catch(() => {}); }
}
