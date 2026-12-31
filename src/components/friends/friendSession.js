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
 * (give + / take −), { t: 'setChips', seat, chips } (an exact stack, between
 * that player's hands), { t: 'move', seat, to } (to an empty seat, between
 * hands), { t: 'hostSitOut', seat }, { t: 'kick', seat } (the
 * player's connection gets { t: 'closed', msg } and they can't sit at this
 * table again) and { t: 'settings', bigBlind?, startingStack? }.
 *
 * Chat (rules in engine/tableChat.js): any seated person sends { t: 'chat', text }
 * or { t: 'chat', quick: id }; the host checks it, adds the sender's seat and
 * name, keeps the last lines and sends each new line to everyone ({ t: 'chat',
 * line }), and a joining player gets the recent ones ({ t: 'chatLog', lines }).
 * The host mutes and unmutes a seated player with { t: 'mute', seat, on }
 * (hostDo only); a muted player's messages go nowhere. Chat lines reach the
 * screen through onChat(lines).
 *
 * GuestSession lives in a friend's browser. It sends "sit", "act", "leave" and
 * "rebuy" requests and shows whatever view the host sends back.
 *
 * When the host's browser goes away (the tab closes, or the phone is offline
 * for a while), the table carries on in a guest's browser. The host keeps every
 * seated guest up to date with a handoff pack ({ t: 'succ', pack }): the table
 * as it would carry on without the host (engine tableForHandoff: a hand being
 * played is called off and the chips go back, the host stays seated but away),
 * who takes over in what order, and the host's epoch. Each person in the pack
 * goes by a one-way hash of their player id (handoffId), so the next host never
 * learns anyone's id and can't pose as them later. When the host is gone, the
 * first guest in the order opens the table again under the same code (epoch + 1)
 * and everyone else rejoins it; a guest further down the order waits a little
 * longer before trying, in case the ones before it are gone too. An old host
 * that comes back finds a host with a later epoch and sits back down as a guest.
 *
 * Messages (all plain JSON):
 *   guest → host  { t: 'hello', playerId, name, avatar, look }
 *                 { t: 'look', look } (put on or took off an item-shop item)
 *                 { t: 'sit', seat, buyIn? } | { t: 'act', action } | { t: 'leave' } | { t: 'rebuy', amount? } | { t: 'sitOut' } | { t: 'back' }
 *                 | { t: 'chat', text } | { t: 'chat', quick }
 *   host → guest  { t: 'state', view, meta } | { t: 'error', msg } | { t: 'closed', msg? }
 *                 | { t: 'succ', pack } | { t: 'hostLeaving' }  (carry on without me, now)
 *                 | { t: 'chat', line } | { t: 'chatLog', lines }
 * meta: { code, running, turnMsLeft, nextHandMsLeft, connected: [seat...], chatMuted: [seat...] }
 */

import {
  createFriendTable, sitDown, standUp, act, applyAction, startHand, rebuy, setAway, sitOut, comeBack,
  viewFor, legalActions, canStartHand, handInProgress, seatOf, TableError,
  addBot, removeBot, isBot, BOT_ID_PREFIX, dealRunout,
  adjustChips, setChips, moveSeat, hostSitOut, kickPlayer, changeSettings, isBanned, REMOVED_MSG, setLook,
  awayUntilBack,
} from '../../engine/friendTable.js';
import { cleanLook } from '../../engine/cosmetics.js';
import { createBrain, createReads } from '../../engine/botBrain/index.js';
import { friendBotAction, friendHandFinished, nextBotIdentity } from '../../engine/botBrain/friendBots.js';
import { newTableCode, NetError } from '../../platform/friendNet.js';
import { tableForHandoff, cleanHandoffTable } from '../../engine/friendTable.js';
import { chatEntry, chatAllowed, addChatLine, ChatError, SLOW_DOWN_MSG } from '../../engine/tableChat.js';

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

// Taking over a table whose host went away.
export const TAKEOVER_STAGGER_MS = 4_000;  // the k-th guest in line waits k × this before opening the table itself
export const CARRY_ON_MS = 45_000;         // after this long with no table to rejoin, give up
export const RESUME_HOLD_MS = 8_000;       // a new host waits this long for everyone to rejoin before dealing
export const HOST_LEFT_NOTE = 'The host left. Keeping the table going…';
export const NOW_HOST_NOTE = "You're running the table now.";

// A player's id as the next host knows them: a slow one-way hash, salted with
// the table code, so the pack that every seated guest holds gives nobody
// another player's id (their id is what proves who they are when they rejoin).
export const HANDOFF_ID_ROUNDS = 60_000;
export async function handoffId(code, playerId, rounds = HANDOFF_ID_ROUNDS) {
  const enc = new TextEncoder();
  const base = await crypto.subtle.importKey('raw', enc.encode(String(playerId)), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: enc.encode(`pokertrainer:${code}`), iterations: rounds }, base, 128);
  return `h-${[...new Uint8Array(bits)].map(b => b.toString(16).padStart(2, '0')).join('')}`;
}
// Host messages aimed at the player in a seat (they may carry that seat's sid).
const SEAT_CMDS = new Set(['removeBot', 'adjustChips', 'setChips', 'move', 'hostSitOut', 'kick', 'mute']);
const isHashedId = (id) => typeof id === 'string' && id.startsWith('h-');
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

// A pack from the network, made safe, or null.
function cleanPack(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const table = cleanHandoffTable(raw.table);
  if (!table || !Array.isArray(raw.order)) return null;
  const epoch = Number.isInteger(raw.epoch) && raw.epoch >= 0 ? raw.epoch : 0;
  const muted = Array.isArray(raw.muted) ? raw.muted.slice(0, 9).map(x => String(x).slice(0, 64)) : [];
  return { epoch, running: !!raw.running, order: raw.order.slice(0, 9).map(x => String(x).slice(0, 64)), table, muted };
}

export class HostSession {
  constructor({
    transport, me, settings, onView, onError, now = () => Date.now(), botDelay = botThinkMs, runoutDelay = RUNOUT_STREET_MS, rng = Math.random, turnMs = TURN_MS,
    code = null, handoff = null, onNote, onSwitch, onClosed, onChat, hashRounds = HANDOFF_ID_ROUNDS, resumeHoldMs = RESUME_HOLD_MS,
    restore = null,
  }) {
    this.transport = transport;
    this.me = me;                    // { playerId, name, avatar }
    this.rawMe = me;                 // the same, with the id as this browser knows it
    this.settings = settings;
    this.onView = onView;
    this.onError = onError || (() => {});
    // Taking over: the code stays, the table comes from the old host's pack.
    this.fixedCode = code;
    this.handoff = handoff;
    this.epoch = handoff ? handoff.epoch + 1 : 0;
    this.hashRounds = hashRounds;
    this.resumeHoldMs = resumeHoldMs;
    this.hashes = new Map();         // player id → handoffId (worked out once each)
    this.hooks = { onView, onError, onNote, onSwitch, onClosed, onChat };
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
    this.chat = [];                  // the table's last chat lines (engine/tableChat.js)
    this.chatSeq = 0;
    this.chatTimes = new Map();      // player id → when their recent messages came (flood guard)
    this.muted = new Set(handoff?.muted || []);   // player ids the host muted
    // The same browser opening its own table again after a reload (hostSnapshot):
    // the whole table, the hand being played included, carries on under its code.
    this.restore = restore && restore.state && Array.isArray(restore.state.seats) ? restore : null;
    if (this.restore) this.epoch = (Number(this.restore.epoch) || 0) + 1;
  }

  // What a reload needs to open this table again in the same browser.
  snapshot() {
    return {
      state: this.state, running: this.running, brains: this.brains, reads: this.reads,
      chat: this.chat, chatSeq: this.chatSeq, muted: [...this.muted], epoch: this.epoch, settings: this.settings,
    };
  }

  async start() {
    if (this.fixedCode) {
      this.link = await this.transport.host(this.fixedCode, { epoch: this.epoch });
      this.code = this.fixedCode;
    }
    for (let tries = 0; !this.code && tries < 5; tries++) {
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
    // Friends can knock the moment the table is open, while the table below is
    // still being set up (working out hashed ids takes a moment): take their
    // connections now, and read what they send once it's ready.
    let ready;
    this.ready = new Promise((r) => { ready = r; });
    this.link.onConnect((conn) => this.addConn(conn));
    try {
      await this.setUp();
    } finally {
      ready();
    }
    // The table moved on to another host while this browser was away.
    this.link.onRival?.(() => this.becomeGuest('Someone else is running this table now, so you are back as a player.'));
    // While the host's phone is offline friends can't find the table: say so on the host's screen.
    this.link.onStatus?.((online) => { this.offline = !online; this.publish(); });
    if (this.restore) this.schedule();
    this.publish();
    return this.code;
  }

  // The table this host carries on: a reload's snapshot, or the pack it took over.
  async setUp() {
    if (this.restore) {
      const r = this.restore;
      this.state = r.state;
      this.running = !!r.running;
      this.brains = r.brains && typeof r.brains === 'object' ? r.brains : {};
      this.reads = r.reads && typeof r.reads === 'object' && r.reads.players ? r.reads : createReads();
      this.chat = Array.isArray(r.chat) ? r.chat : [];
      this.chatSeq = Number(r.chatSeq) || 0;
      this.muted = new Set(Array.isArray(r.muted) ? r.muted : []);
    }
    if (this.handoff) {
      this.state = this.handoff.table;
      this.running = this.handoff.running;
      this.me = { ...this.me, playerId: await this.idFor(this.me.playerId) };
      // Everyone else counts as away until they rejoin (their hello), so a
      // player who never comes back isn't dealt in to time out every hand.
      this.state = awayUntilBack(this.state, this.me.playerId);
      // Give everyone a moment to rejoin before the next deal.
      this.holdUntil = this.now() + this.resumeHoldMs;
    }
  }

  stop() {
    clearTimeout(this.turnTimer); clearTimeout(this.nextTimer);
    this.conns.forEach(({ conn }) => { conn.send({ t: 'closed' }); setTimeout(() => conn.close(), 200); });
    this.conns.clear();
    setTimeout(() => this.link?.close(), 300);
    this.stopped = true;
  }

  // The host goes, the table stays: guests carry on without this browser
  // (the tab is closing, or the host chose to leave and keep it going).
  handOff() {
    if (this.stopped) return;
    clearTimeout(this.turnTimer); clearTimeout(this.nextTimer);
    this.conns.forEach(({ conn, playerId }) => { if (playerId) conn.send({ t: 'hostLeaving' }); });
    this.stopped = true;
    this.handedOff = true;
    const link = this.link;
    setTimeout(() => (link?.drop ? link.drop() : link?.close()), 250);
  }

  // Back at this table as a player, under whoever runs it now.
  becomeGuest(note) {
    if (!this.handedOff) {
      if (this.stopped) return;
      this.stopped = true;
      clearTimeout(this.turnTimer); clearTimeout(this.nextTimer);
      this.link?.drop ? this.link.drop() : this.link?.close();
    }
    this.handedOff = false;
    const g = new GuestSession({ transport: this.transport, code: this.code, me: this.rawMe, ...this.hooks, hashRounds: this.hashRounds });
    this.hooks.onSwitch?.(g);
    if (note) this.hooks.onNote?.(note);
    return g.start().then(() => g, (e) => { this.hooks.onClosed?.(e?.message || 'Lost the connection to the table.'); return null; });
  }

  // The id this table knows a player by. On a table that was handed on, people
  // from before go by their hashed id; a newcomer keeps their own. Nobody may
  // send an id that looks hashed (that's how they'd take someone else's seat).
  async idFor(raw) {
    let id = String(raw || '').slice(0, 64);
    if (isHashedId(id)) id = `p-${id}`;
    if (!this.handoff || !id) return id;
    const hashed = await this.hashOf(id);
    const s = this.state;
    const known = s.seats.some(x => x && x.playerId === hashed)
      || [s.banked, s.banned, s.pendingChips].some(o => o && hashed in o);
    return known ? hashed : id;
  }

  async hashOf(id) {
    if (!this.hashes.has(id)) this.hashes.set(id, handoffId(this.code, id, this.hashRounds));
    return this.hashes.get(id);
  }

  // Who takes over if this host goes: seated people who are here, clockwise from the host.
  successors() {
    const n = this.state.seats.length;
    const mine = Math.max(0, seatOf(this.state, this.me.playerId));
    const bySeat = new Map();
    this.conns.forEach((e) => {
      if (!e.playerId) return;
      const seat = seatOf(this.state, e.playerId);
      const s = this.state.seats[seat];
      if (seat >= 0 && !s.bot && !s.away && !bySeat.has(seat)) bySeat.set(seat, e.conn.id);
    });
    return [...bySeat.keys()].sort((a, b) => ((a - mine + n) % n) - ((b - mine + n) % n)).map(seat => bySeat.get(seat));
  }

  // Keep every seated guest's handoff pack current (only sent when it changes).
  shareHandoff() {
    if (this.stopped) return;
    if (this.sharing) { this.shareAgain = true; return; }
    this.sharing = true;
    (async () => {
      try {
        do {
          this.shareAgain = false;
          // One moment's table and mutes: an id added while the hashes are worked
          // out waits for the next round (never goes out unhashed).
          const state = this.state;
          const mutedNow = [...this.muted];
          const ids = new Set();
          state.seats.forEach(x => { if (x && !x.bot) ids.add(x.playerId); });
          [state.banked, state.banned, state.pendingChips].forEach(o => o && Object.keys(o).forEach(id => ids.add(id)));
          mutedNow.forEach(id => ids.add(id));
          const renamed = new Map();
          for (const id of ids) {
            if (!isHashedId(id) && !String(id).startsWith(BOT_ID_PREFIX)) renamed.set(id, await this.hashOf(id));
          }
          if (this.stopped) return;
          const pack = {
            epoch: this.epoch, running: this.running, order: this.successors(),
            table: tableForHandoff(state, this.me.playerId, (id) => renamed.get(id) || id),
            // Mutes carry on with the table (by the same hashed ids).
            muted: mutedNow.map(id => renamed.get(id) || id),
          };
          const json = JSON.stringify(pack);
          if (json !== this.packJson) {
            this.packJson = json;
            this.pack = pack;
            this.conns.forEach(e => { if (e.playerId) e.conn.send({ t: 'succ', pack }); });
          }
        } while (this.shareAgain && !this.stopped);
      } finally {
        // At once, not a tick later: a change made in between would be lost.
        this.sharing = false;
      }
    })().catch((e) => console.error(e));
  }

  addConn(conn) {
    const entry = { conn, playerId: null, name: 'Player', avatar: 'fox', look: {} };
    this.conns.set(conn.id, entry);
    // One message at a time per player: working out an id can take a moment.
    // Nothing is read before the table is set up (start).
    let queue = this.ready || Promise.resolve();
    conn.onMessage((m) => { queue = queue.then(() => this.onMessage(entry, m)); });
    conn.onClose(() => {
      this.conns.delete(conn.id);
      if (!entry.playerId) return;
      // Same player may have reconnected on another connection already.
      if ([...this.conns.values()].some(e => e.playerId === entry.playerId)) return;
      this.update(setAway(this.state, entry.playerId, true));
    });
  }

  async onMessage(entry, m) {
    if (this.stopped || !m || typeof m !== 'object') return;
    try {
      if (m.t === 'hello') {
        entry.playerId = (await this.idFor(m.playerId)) || entry.conn.id;
        if (this.stopped) return;
        entry.name = String(m.name || 'Player').slice(0, 16);
        entry.avatar = String(m.avatar || 'fox').slice(0, 24);
        entry.look = cleanLook(m.look);
        if (entry.playerId === this.me.playerId) entry.playerId = `${entry.playerId}-guest`;
        // Only the host makes bots: a guest can't take a bot's id and play its hand.
        if (entry.playerId.startsWith(BOT_ID_PREFIX)) entry.playerId = `p-${entry.playerId}`;
        // Someone the host removed can't come back to this table.
        if (isBanned(this.state, entry.playerId)) { this.dropConn(entry, REMOVED_MSG); return; }
        if (seatOf(this.state, entry.playerId) >= 0) this.update(setLook(setAway(this.state, entry.playerId, false), entry.playerId, entry.look));
        else this.sendView(entry);
        if (this.pack) entry.conn.send({ t: 'succ', pack: this.pack });
        if (this.chat.length) entry.conn.send({ t: 'chatLog', lines: this.chat });
        return;
      }
      if (!entry.playerId) return;
      this.perform(entry.playerId, m, entry);
    } catch (e) {
      if (e instanceof TableError || e instanceof ChatError) entry.conn.send({ t: 'error', msg: e.message });
      else { console.error(e); entry.conn.send({ t: 'error', msg: 'Something went wrong.' }); }
    }
  }

  // An action from any player, the host included.
  perform(playerId, m, who = this.me) {
    if (m.t === 'sit') this.update(sitDown(this.state, Number(m.seat), { playerId, name: who.name, avatar: who.avatar, look: who.look, buyIn: m.buyIn }));
    else if (m.t === 'look') {
      // Kept for the next time they sit down, and shown now if they're seated.
      who.look = cleanLook(m.look);
      const next = setLook(this.state, playerId, who.look);
      if (next !== this.state) this.update(next);
    }
    else if (m.t === 'act') this.update(act(this.state, playerId, m.action || {}));
    else if (m.t === 'leave') this.update(standUp(this.state, playerId));
    else if (m.t === 'back') this.update(comeBack(this.state, playerId));
    // Sitting out on purpose: you play out a hand you're in, then aren't dealt in until you tap I'm back.
    else if (m.t === 'sitOut') this.update(sitOut(this.state, playerId));
    else if (m.t === 'rebuy') this.update(rebuy(this.state, playerId, m.amount));
    else if (m.t === 'chat') this.chatFrom(playerId, m);
  }

  // A chat message from a seated player: checked, stamped and sent to everyone.
  chatFrom(playerId, m) {
    const seat = seatOf(this.state, playerId);
    const s = seat >= 0 ? this.state.seats[seat] : null;
    const line = chatEntry(m, { seat: s && !s.bot ? seat : -1, name: s?.name, muted: this.muted.has(playerId) });
    const gate = chatAllowed(this.chatTimes.get(playerId), this.now());
    this.chatTimes.set(playerId, gate.times);
    if (!gate.ok) throw new ChatError(SLOW_DOWN_MSG);
    this.postChat(line);
  }

  postChat(line) {
    const full = { id: `${this.epoch}-${++this.chatSeq}`, ...line, at: this.now() };
    this.chat = addChatLine(this.chat, full);
    this.conns.forEach(e => { if (e.playerId) e.conn.send({ t: 'chat', line: full }); });
    this.hooks.onChat?.([full]);
  }

  // The host mutes (on) or unmutes a seated player's chat. Everyone sees a note.
  mute(seat, on) {
    const s = this.state.seats[seat];
    if (!s || s.bot) throw new TableError('Nobody to mute in that seat.');
    if (s.playerId === this.me.playerId) throw new TableError("You can't mute yourself.");
    if (this.muted.has(s.playerId) === !!on) return;
    if (on) this.muted.add(s.playerId); else this.muted.delete(s.playerId);
    this.postChat({ note: true, text: `The host ${on ? 'muted' : 'unmuted'} ${s.name}.` });
    this.publish();
  }

  // The host's own buttons. Errors come back to the host's screen.
  // A button for one player carries that player's sit-down (sid, from the view):
  // if they've left the seat since and someone else sits there, nothing happens.
  hostDo(m) {
    try {
      if (m.sid != null && SEAT_CMDS.has(m.t) && this.state.seats[Number(m.seat)]?.sid !== m.sid) {
        throw new TableError('That seat changed before your tap. Check who sits there now.');
      }
      if (m.t === 'addBot') this.addBotAt(Number(m.seat));
      else if (m.t === 'removeBot') this.update(removeBot(this.state, Number(m.seat)));
      else if (m.t === 'adjustChips') this.update(adjustChips(this.state, Number(m.seat), Number(m.delta)));
      else if (m.t === 'setChips') this.update(setChips(this.state, Number(m.seat), Number(m.chips)));
      else if (m.t === 'move') this.update(moveSeat(this.state, Number(m.seat), Number(m.to)));
      else if (m.t === 'hostSitOut') this.update(hostSitOut(this.state, Number(m.seat)));
      else if (m.t === 'settings') this.update(changeSettings(this.state, { bigBlind: m.bigBlind, startingStack: m.startingStack }));
      else if (m.t === 'kick') this.kick(Number(m.seat));
      else if (m.t === 'mute') this.mute(Number(m.seat), m.on !== false);
      else this.perform(this.me.playerId, m);
    } catch (e) { if (e instanceof TableError || e instanceof ChatError) this.onError(e.message); else throw e; }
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
      const wait = Math.max(h ? NEXT_HAND_MS : 300, (this.holdUntil || 0) - this.now());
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
      chatMuted: this.state.seats.map(s => !!s && this.muted.has(s.playerId)),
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
    this.shareHandoff();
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
  if (queued.id === 'callAny') return { type: legal.canCheck ? 'check' : 'call' };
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
  constructor({ transport, code, me, onView, onError, onClosed, onNote, onSwitch, onChat, hashRounds, stagger = TAKEOVER_STAGGER_MS, carryOnMs = CARRY_ON_MS, resumeHoldMs }) {
    Object.assign(this, { transport, code, me, onView, onError, onClosed, onNote, onSwitch, onChat, hashRounds, stagger, carryOnMs, resumeHoldMs });
  }

  async start() {
    this.conn = await this.transport.join(this.code);
    this.wire(this.conn);
  }

  wire(conn) {
    conn.onMessage((m) => {
      if (!m || this.left || conn !== this.conn) return;   // after Leave, ignore what's still in flight
      if (m.t === 'state') this.onView(m.view, { ...m.meta, isHost: false });
      else if (m.t === 'error') this.onError?.(m.msg);
      else if (m.t === 'succ') this.pack = cleanPack(m.pack) || this.pack;
      else if (m.t === 'chat') this.onChat?.([m.line]);
      else if (m.t === 'chatLog' && Array.isArray(m.lines)) this.onChat?.(m.lines);
      else if (m.t === 'hostLeaving') this.carryOn(true);
      else if (m.t === 'closed') { this.hostClosed = true; this.onClosed?.(typeof m.msg === 'string' && m.msg ? m.msg.slice(0, 120) : 'The host closed the table.'); }
    });
    conn.onClose(() => {
      if (this.left || this.hostClosed || conn !== this.conn) return;
      if (this.pack || conn.stale) this.carryOn(false, conn.stale);
      else this.onClosed?.('Lost the connection to the table.');
    });
    conn.send({ t: 'hello', ...this.me });
  }

  // The host is gone: rejoin whoever runs the table now, or run it ourselves
  // if we're next in line and nobody has opened it yet.
  // stale: the host is there and only asked us to knock again.
  async carryOn(hostSaidSo, stale = false) {
    if (this.carrying || this.left || (!this.pack && !stale)) return;
    this.carrying = true;
    const old = this.conn;
    const myId = old?.id;
    this.conn = null;
    try { old?.close(); } catch { /* gone */ }
    if (!stale) this.onNote?.(HOST_LEFT_NOTE);
    const pack = this.pack;
    const place = pack ? pack.order.indexOf(myId) : -1;
    const start = Date.now();
    // A host that said goodbye takes a moment to leave the channel.
    if (hostSaidSo) await sleep(800);
    while (!this.left && Date.now() - start < this.carryOnMs) {
      // Rejoin whoever runs the table now. Only when nobody answers, and it's
      // our turn in line, open it ourselves: the transport refuses while a host
      // is still on the channel, so a live host never loses the table this way.
      try {
        const conn = await this.transport.join(this.code, { findHostMs: 2_500 });
        if (this.left) { conn.close(); return; }
        this.conn = conn;
        this.carrying = false;
        this.wire(conn);
        return;
      } catch { /* nobody answered */ }
      if (this.left) return;
      if (place >= 0 && Date.now() - start >= place * this.stagger) {
        const host = new HostSession({
          transport: this.transport, me: this.me, settings: pack.table.settings, code: this.code, handoff: pack,
          onView: this.onView, onError: this.onError, onNote: this.onNote, onSwitch: this.onSwitch, onClosed: this.onClosed, onChat: this.onChat,
          ...(this.hashRounds ? { hashRounds: this.hashRounds } : {}),
          ...(this.resumeHoldMs != null ? { resumeHoldMs: this.resumeHoldMs } : {}),
        });
        try {
          await host.start();
          if (this.left) { host.stop(); return; }
          this.left = true;
          this.onSwitch?.(host);
          this.onNote?.(NOW_HOST_NOTE);
          host.publish();
          return;
        } catch (e) {
          if (!(e instanceof NetError)) console.error(e);
        }
      }
      await sleep(700);
    }
    if (!this.left) this.onClosed?.('The host left and the table could not carry on.');
  }

  send(m) { this.conn?.send(m); }
  stop() { this.left = true; this.conn?.send({ t: 'leave' }); setTimeout(() => this.conn?.close(), 150); }
}
