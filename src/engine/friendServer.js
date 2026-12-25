/**
 * friendServer.js — a friends table run by a server, not by anyone's browser.
 *
 * The whole table (deck, every hole card, pot, whose turn) lives in one record
 * that a server keeps between requests: the Supabase Edge Function
 * supabase/functions/friends-table (it stores the record in table
 * friend_tables), or, with ?net=local, the same code running in the tab
 * against IndexedDB (platform/friendServerNet.js, used by the e2e tests).
 * Every player's browser only ever gets viewFor(state, theirId): their own two
 * cards and what's public. A refresh, the host's included, loses nothing: the
 * page asks the server for the table again.
 *
 * Pure JS (no React, window, storage or network), so Node unit tests run it.
 *
 *   handleRequest(record, req, ctx) → { record, reply, pushes, changed (save it), pushed (others told) }
 *
 * record: the stored table, or null for a new one (op 'open').
 * req: { op, playerId, name, avatar, look, m?, settings?, code? }
 *   op 'open'   start a table (code given by the caller, who checks it's free); you sit at seat 0 and are its host
 *   op 'hello'  (re)join: your view, the chat so far; puts you back in your seat if you have one
 *   op 'do'     a move or a host button: m is one of the messages listed below
 *   op 'tick'   nothing to say, but a clock may be due (a bot's move, a run-out street, a turn that ran out, the next deal)
 *   op 'away'   m.seats: seats the sender's browser hasn't seen online for a while (a closed tab); only people
 *               the server hasn't heard from lately are sat out
 *   op 'close'  the host ends the table for everyone
 * ctx: { now, rng, timing? } (timing: { turnMs, botDelay(), runoutMs, nextHandMs, awayMs } for tests)
 * reply: what goes back to the caller ({ t: 'state', view, meta, rev } | { t: 'error', msg } | { t: 'closed', msg })
 * pushes: [{ to: playerId, msg }] for everyone else who should hear about it
 *   (a state message each when the table changed, chat lines, a removed player's 'closed').
 *
 * Moves (m.t): sit {seat, buyIn?} · look {look} · act {action} · leave · back · sitOut · rebuy {amount?} ·
 *   chat {text|quick}. Host only: addBot {seat} · removeBot {seat} · adjustChips {seat, delta} ·
 *   setChips {seat, chips} · move {seat, to} · hostSitOut {seat} · kick {seat} · mute {seat, on} ·
 *   settings {bigBlind?, startingStack?} · deal · pause.
 *
 * The clocks are deadlines in the record (no timers: a server forgets between
 * requests). meta.dueMs says when the next one is due, and one player's browser
 * sends a tick then (platform/friendServerNet.js picks which).
 */

import {
  createFriendTable, sitDown, standUp, act, applyAction, startHand, rebuy, setAway, sitOut, comeBack,
  viewFor, legalActions, canStartHand, handInProgress, seatOf, TableError,
  addBot, removeBot, isBot, BOT_ID_PREFIX, dealRunout,
  adjustChips, setChips, moveSeat, hostSitOut, kickPlayer, changeSettings, isBanned, REMOVED_MSG, setLook,
  cleanStartingStack, blindsForStack, FRIEND_DEFAULT_STACK,
} from './friendTable.js';
import { cleanLook } from './cosmetics.js';
import { createBrain, createReads } from './botBrain/index.js';
import { friendBotAction, friendHandFinished, nextBotIdentity } from './botBrain/friendBots.js';
import { chatEntry, chatAllowed, addChatLine, ChatError, SLOW_DOWN_MSG } from './tableChat.js';

export const SERVER_RECORD_VERSION = 1;
// Same clocks the host's browser used to run.
export const TURN_MS = 30_000;
// Host buttons aimed at the player in a seat (they may carry that seat's sid).
const SEAT_CMDS = new Set(['removeBot', 'adjustChips', 'setChips', 'move', 'hostSitOut', 'kick', 'mute']);
export const NEXT_HAND_MS = 5_000;
export const BOT_THINK_MS = [700, 1500];
export const RUNOUT_STREET_MS = 1_600;
// A seat whose browser hasn't been online (and hasn't sent anything) this long is sat out.
export const AWAY_MS = 20_000;
// People the table still sends news to after their last request (lobby watchers who never sat).
const LISTENER_MS = 6 * 60 * 60 * 1000;

export const NO_TABLE_MSG = 'No open table has that code. Check the code with the host.';
export const CLOSED_MSG = 'The host closed the table.';

// Same alphabet as platform/friendNet.js (no look-alikes: no 0/O, 1/I/L).
const CODE_CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export function newTableCode(rng = Math.random) {
  return Array.from({ length: 5 }, () => CODE_CHARS[Math.floor(rng() * CODE_CHARS.length)]).join('');
}

// The channel a player's own messages go out on. Only that player (who knows
// their id) and the server can work it out, so nobody else can listen in.
export async function playerTopic(code, playerId) {
  const data = new TextEncoder().encode(`pokertrainer:${code}:${playerId}`);
  const hash = await crypto.subtle.digest('SHA-256', data);
  return `ptp-${code}-${[...new Uint8Array(hash)].slice(0, 16).map(b => b.toString(16).padStart(2, '0')).join('')}`;
}
// Everyone at a table: presence (who's online) only, nothing secret.
export const tableTopic = (code) => `ptt-${code}`;

const clean = (v, n, dflt) => String(v || dflt).slice(0, n);
export function cleanPlayerId(raw) {
  let id = String(raw || '').slice(0, 64);
  // Only the server makes bots: nobody can take a bot's id and play its hand.
  if (id.startsWith(BOT_ID_PREFIX)) id = `p-${id}`;
  return id;
}

function defaultTiming(rng) {
  return {
    turnMs: TURN_MS, nextHandMs: NEXT_HAND_MS, runoutMs: RUNOUT_STREET_MS, awayMs: AWAY_MS,
    botDelay: () => BOT_THINK_MS[0] + rng() * (BOT_THINK_MS[1] - BOT_THINK_MS[0]),
  };
}

function timingFor(record, req, ctx, rng) {
  const t = { ...defaultTiming(rng), ...(ctx.timing || {}) };
  const test = ctx.allowTestTiming ? (record?.testTiming || (req.op === 'open' ? req.testTiming : null)) : null;
  if (test) {
    if (Number.isFinite(test.botDelay)) t.botDelay = () => test.botDelay;
    for (const k of ['turnMs', 'runoutMs', 'nextHandMs', 'awayMs']) if (Number.isFinite(test[k])) t[k] = test[k];
  }
  return t;
}

/** A brand-new table record. settings: { startingStack } as the host typed it. */
export function newRecord(code, host, settings = {}, now = Date.now()) {
  const startingStack = cleanStartingStack(settings.startingStack ?? FRIEND_DEFAULT_STACK, 100);
  return {
    v: SERVER_RECORD_VERSION, code, rev: 0, hostId: host.playerId, createdAt: now, updatedAt: now,
    state: createFriendTable({ ...blindsForStack(startingStack), startingStack }),
    running: false, brains: {}, reads: createReads(),
    chat: [], chatSeq: 0, chatTimes: {}, muted: [],
    people: {},                    // playerId → { name, avatar, look, seen }
    turnKey: '', turnDeadline: 0, event: null, nextDeadline: 0,
    closed: false,
  };
}

export function handleRequest(record, req, ctx = {}) {
  const now = ctx.now ?? Date.now();
  const rng = ctx.rng || Math.random;
  const timing = timingFor(record, req, ctx, rng);
  const playerId = cleanPlayerId(req.playerId);
  if (!playerId) return { record, reply: { t: 'error', msg: 'Something went wrong.' }, pushes: [], changed: false };

  if (req.op === 'open') {
    const rec = newRecord(req.code, { playerId }, req.settings || {}, now);
    // Quicker bots for the e2e tests (only ?net=local passes allowTestTiming).
    if (ctx.allowTestTiming && req.testTiming && typeof req.testTiming === 'object') rec.testTiming = req.testTiming;
    const t = new Table(rec, now, rng, timing);
    t.hear(playerId, req);
    t.perform(playerId, { t: 'sit', seat: 0 });
    return t.finish(playerId, true, true);
  }
  if (!record || record.closed) return { record, reply: { t: 'closed', msg: record?.closed ? CLOSED_MSG : NO_TABLE_MSG }, pushes: [], changed: false };

  const t = new Table(structuredCloneSafe(record), now, rng, timing);
  const startJson = t.fingerprint();
  const startPeople = t.peopleFingerprint();
  // changed: what everyone sees moved on (state goes out to all); saved: the record needs writing.
  const done = (reply) => {
    const res = t.finish(playerId, t.fingerprint() !== startJson, t.peopleFingerprint() !== startPeople);
    return reply ? { ...res, reply } : res;
  };
  try {
    t.advance();
    if (req.op === 'hello') {
      if (isBanned(t.rec.state, playerId)) return { record, reply: { t: 'closed', msg: REMOVED_MSG }, pushes: [], changed: false };
      t.hear(playerId, req);
      const p = t.rec.people[playerId];
      if (seatOf(t.rec.state, playerId) >= 0) t.update(setLook(setAway(t.rec.state, playerId, false), playerId, p.look));
      t.sendChatLog = true;
    } else if (req.op === 'do') {
      if (isBanned(t.rec.state, playerId)) return { record, reply: { t: 'closed', msg: REMOVED_MSG }, pushes: [], changed: false };
      t.hear(playerId, null);
      const m = req.m && typeof req.m === 'object' ? req.m : {};
      if (HOST_ONLY.has(m.t)) {
        if (playerId !== t.rec.hostId) throw new TableError('Only the host can do that.');
        t.hostDo(m);
      } else t.perform(playerId, m);
    } else if (req.op === 'away') {
      t.hear(playerId, null);
      t.markAway(Array.isArray(req.m?.seats) ? req.m.seats : []);
    } else if (req.op === 'close') {
      if (playerId !== t.rec.hostId) throw new TableError('Only the host can close the table.');
      t.rec.closed = true;
      const pushes = Object.keys(t.rec.people).filter(id => id !== playerId).map(to => ({ to, msg: { t: 'closed', msg: CLOSED_MSG } }));
      return { record: t.rec, reply: { t: 'closed', msg: '' }, pushes, changed: true, closed: true };
    } else if (req.op !== 'tick') {
      throw new TableError('Something went wrong.');
    }
    t.advance();
  } catch (e) {
    if (e instanceof TableError || e instanceof ChatError) {
      // The move was refused, but a clock that was due may still have run: the
      // refusal carries the table as it is now, so the sender's screen catches up.
      const res = done();
      return { ...res, reply: { t: 'error', msg: e.message, state: res.reply } };
    }
    throw e;
  }
  return done();
}

const HOST_ONLY = new Set(['addBot', 'removeBot', 'adjustChips', 'setChips', 'move', 'hostSitOut', 'kick', 'mute', 'settings', 'deal', 'pause']);

function structuredCloneSafe(o) { return JSON.parse(JSON.stringify(o)); }

class Table {
  constructor(rec, now, rng, timing) {
    this.rec = rec; this.now = now; this.rng = rng; this.timing = timing;
    this.out = [];           // pushes other than state (chat lines, removals)
    this.sendChatLog = false;
  }

  // Names and looks, and when each person was last heard from (to the nearest 10s,
  // so a tick every second doesn't mean a database write every second).
  peopleFingerprint() {
    return JSON.stringify(Object.entries(this.rec.people).map(([id, p]) => [id, p.name, p.avatar, p.look, Math.floor((p.seen || 0) / 10_000)]));
  }

  fingerprint() {
    const r = this.rec;
    return JSON.stringify([r.state, r.running, r.chatSeq, r.muted, r.turnDeadline, r.nextDeadline, r.event, r.hostId]);
  }

  // Remember who this is (their name, look) and that they were just here.
  hear(playerId, req) {
    const people = this.rec.people;
    const p = people[playerId] || (people[playerId] = { name: 'Player', avatar: 'fox', look: {}, seen: 0 });
    if (req) {
      p.name = clean(req.name, 16, 'Player');
      p.avatar = clean(req.avatar, 24, 'fox');
      p.look = cleanLook(req.look);
    }
    p.seen = this.now;
  }

  perform(playerId, m) {
    const who = this.rec.people[playerId] || { name: 'Player', avatar: 'fox', look: {} };
    const s = this.rec.state;
    if (m.t === 'sit') this.update(sitDown(s, Number(m.seat), { playerId, name: who.name, avatar: who.avatar, look: who.look, buyIn: m.buyIn }));
    else if (m.t === 'look') {
      who.look = cleanLook(m.look);
      const next = setLook(s, playerId, who.look);
      if (next !== s) this.update(next);
    }
    else if (m.t === 'act') this.update(act(s, playerId, m.action || {}));
    else if (m.t === 'leave') this.update(standUp(s, playerId));
    else if (m.t === 'back') this.update(comeBack(s, playerId));
    else if (m.t === 'sitOut') this.update(sitOut(s, playerId));
    else if (m.t === 'rebuy') this.update(rebuy(s, playerId, m.amount));
    else if (m.t === 'chat') this.chatFrom(playerId, m);
    else throw new TableError('Something went wrong.');
  }

  hostDo(m) {
    const s = this.rec.state;
    // A button for one player names that player's sit-down (sid, from the view):
    // if they've left and someone else sat there meanwhile, nothing happens.
    if (m.sid != null && SEAT_CMDS.has(m.t) && s.seats[Number(m.seat)]?.sid !== m.sid) {
      throw new TableError('That seat changed before your tap. Check who sits there now.');
    }
    if (m.t === 'addBot') this.addBotAt(Number(m.seat));
    else if (m.t === 'removeBot') this.update(removeBot(s, Number(m.seat)));
    else if (m.t === 'adjustChips') this.update(adjustChips(s, Number(m.seat), Number(m.delta)));
    else if (m.t === 'setChips') this.update(setChips(s, Number(m.seat), Number(m.chips)));
    else if (m.t === 'move') this.update(moveSeat(s, Number(m.seat), Number(m.to)));
    else if (m.t === 'hostSitOut') this.update(hostSitOut(s, Number(m.seat)));
    else if (m.t === 'settings') this.update(changeSettings(s, { bigBlind: m.bigBlind, startingStack: m.startingStack }));
    else if (m.t === 'kick') this.kick(Number(m.seat));
    else if (m.t === 'mute') this.mute(Number(m.seat), m.on !== false);
    else if (m.t === 'deal') this.deal();
    else if (m.t === 'pause') this.pause();
  }

  chatFrom(playerId, m) {
    const s = this.rec.state;
    const seat = seatOf(s, playerId);
    const st = seat >= 0 ? s.seats[seat] : null;
    const line = chatEntry(m, { seat: st && !st.bot ? seat : -1, name: st?.name, muted: this.rec.muted.includes(playerId) });
    const gate = chatAllowed(this.rec.chatTimes[playerId], this.now);
    this.rec.chatTimes[playerId] = gate.times;
    if (!gate.ok) throw new ChatError(SLOW_DOWN_MSG);
    this.postChat(line);
  }

  postChat(line) {
    const full = { id: `s-${++this.rec.chatSeq}`, ...line, at: this.now };
    this.rec.chat = addChatLine(this.rec.chat, full);
    this.out.push({ to: '*', msg: { t: 'chat', line: full } });
  }

  mute(seat, on) {
    const s = this.rec.state.seats[seat];
    if (!s || s.bot) throw new TableError('Nobody to mute in that seat.');
    if (s.playerId === this.rec.hostId) throw new TableError("You can't mute yourself.");
    const muted = new Set(this.rec.muted);
    if (muted.has(s.playerId) === !!on) return;
    if (on) muted.add(s.playerId); else muted.delete(s.playerId);
    this.rec.muted = [...muted];
    this.postChat({ note: true, text: `The host ${on ? 'muted' : 'unmuted'} ${s.name}.` });
  }

  kick(seat) {
    const s = this.rec.state.seats[seat];
    if (s && s.playerId === this.rec.hostId) throw new TableError('To leave your own table, close it.');
    this.update(kickPlayer(this.rec.state, seat));
    if (!s || s.bot) return;
    this.out.push({ to: s.playerId, msg: { t: 'closed', msg: REMOVED_MSG } });
    delete this.rec.people[s.playerId];
  }

  addBotAt(seat) {
    const who = nextBotIdentity(this.rec.state, this.rng);
    const next = addBot(this.rec.state, seat, who);
    this.rec.brains[who.playerId] = createBrain(undefined, this.rng);
    this.update(next);
  }

  deal() {
    this.rec.running = true;
    if (canStartHand(this.rec.state)) this.dealNow();
    else this.schedule();
  }

  pause() { this.rec.running = false; this.rec.nextDeadline = 0; this.schedule(); }

  dealNow() {
    this.rec.nextDeadline = 0;
    if (!canStartHand(this.rec.state)) return;
    this.update(startHand(this.rec.state, this.rng));
  }

  // Seats the sender's browser hasn't seen online: sat out, unless that player
  // has been in touch lately (so nobody can sit out someone who's there).
  markAway(seats) {
    let s = this.rec.state;
    for (const raw of seats.slice(0, 9)) {
      const seat = s.seats[Number(raw)];
      if (!seat || seat.bot || seat.away) continue;
      const seen = this.rec.people[seat.playerId]?.seen || 0;
      if (this.now - seen < this.timing.awayMs) continue;
      s = setAway(s, seat.playerId, true);
    }
    if (s !== this.rec.state) this.update(s);
  }

  update(next) {
    const before = this.rec.state.hand;
    this.rec.state = next;
    const h = next.hand;
    if (h?.result && !(before && before.num === h.num && before.result)) {
      this.rec.brains = friendHandFinished(next, this.rec.brains, this.rec.reads);
    }
    this.schedule();
  }

  // The turn clock, a bot's pause, the next run-out street and the next deal,
  // as deadlines (the same rules as the host's browser used to time).
  schedule() {
    const r = this.rec;
    const h = r.state.hand;
    const live = handInProgress(r.state);
    const key = live
      ? `${h.num}:${h.street}:${h.toAct}:${h.log.filter(e => e.seat === h.toAct && e.street === h.street).length}`
      : '';
    if (key !== r.turnKey) {
      r.turnKey = key; r.turnDeadline = 0; r.event = null;
      if (live && h.runout) r.event = { kind: 'runout', key, at: this.now + Math.max(0, this.timing.runoutMs) };
      else if (live && h.toAct >= 0 && isBot(r.state.seats[h.toAct])) r.event = { kind: 'bot', key, at: this.now + Math.max(0, this.timing.botDelay()) };
      else if (live && h.toAct >= 0) {
        r.turnDeadline = this.now + this.timing.turnMs;
        r.event = { kind: 'timeout', key, at: r.turnDeadline };
      }
    }
    if (!live && r.running && !r.nextDeadline && canStartHand(r.state)) {
      r.nextDeadline = this.now + (h ? this.timing.nextHandMs : 300);
    }
    if (live || !r.running) r.nextDeadline = 0;
  }

  // Run whatever clock is due. Each step schedules the next one from now, so
  // a late tick plays one step at a time rather than the whole hand at once.
  advance() {
    const r = this.rec;
    for (let i = 0; i < 20; i++) {
      if (r.event && r.event.at <= this.now && r.event.key === r.turnKey) {
        const ev = r.event;
        r.event = null;
        if (ev.kind === 'bot') this.botMove();
        else if (ev.kind === 'runout') { r.turnKey = ''; this.update(dealRunout(r.state)); }
        else if (ev.kind === 'timeout') this.timeOut();
        continue;
      }
      if (r.nextDeadline && r.nextDeadline <= this.now) {
        r.nextDeadline = 0;
        if (r.running) this.dealNow();
        continue;
      }
      break;
    }
  }

  botMove() {
    const r = this.rec;
    const seat = r.state.hand?.toAct;
    const s = r.state.seats[seat];
    if (!isBot(s)) return;
    const brain = r.brains[s.playerId] || (r.brains[s.playerId] = createBrain(undefined, this.rng));
    let next;
    try {
      const action = friendBotAction(r.state, seat, brain, r.reads, this.rng);
      if (!action) return;
      next = applyAction(r.state, seat, action);
    } catch {
      const legal = legalActions(r.state, seat);
      if (!legal) return;
      next = applyAction(r.state, seat, { type: legal.canCheck ? 'check' : 'fold' });
    }
    r.turnKey = '';
    this.update(next);
  }

  timeOut() {
    const r = this.rec;
    const seat = r.state.hand?.toAct;
    const legal = legalActions(r.state, seat);
    if (!legal) return;
    r.turnKey = '';
    const next = applyAction(r.state, seat, { type: legal.canCheck ? 'check' : 'fold' });
    this.update(sitOut(next, r.state.seats[seat].playerId));
  }

  meta(forId) {
    const r = this.rec;
    const due = [r.event?.at, r.nextDeadline].filter(x => x > 0);
    return {
      code: r.code,
      running: r.running,
      isHost: forId === r.hostId,
      turnMsLeft: r.turnDeadline ? Math.max(0, r.turnDeadline - this.now) : 0,
      nextHandMsLeft: r.nextDeadline ? Math.max(0, r.nextDeadline - this.now) : 0,
      dueMs: due.length ? Math.max(0, Math.min(...due) - this.now) : -1,
      hostSeat: seatOf(r.state, r.hostId),
      chatMuted: r.state.seats.map(s => !!s && r.muted.includes(s.playerId)),
      server: true,
    };
  }

  stateMsg(forId) {
    return { t: 'state', rev: this.rec.rev, view: viewFor(this.rec.state, forId), meta: this.meta(forId) };
  }

  // Who hears about a change: everyone seated, and anyone who came by lately.
  listeners() {
    const r = this.rec;
    const ids = new Set();
    r.state.seats.forEach(s => { if (s && !s.bot) ids.add(s.playerId); });
    Object.entries(r.people).forEach(([id, p]) => {
      if (this.now - (p.seen || 0) < LISTENER_MS) ids.add(id);
      else if (!ids.has(id)) delete r.people[id];
    });
    return [...ids];
  }

  finish(callerId, changed, peopleChanged = false) {
    const r = this.rec;
    if (changed || peopleChanged) { r.rev = (r.rev || 0) + 1; r.updatedAt = this.now; }
    const pushes = [];
    if (changed) {
      for (const id of this.listeners()) if (id !== callerId) pushes.push({ to: id, msg: this.stateMsg(id) });
    }
    for (const o of this.out) {
      if (o.to === '*') { for (const id of this.listeners()) if (id !== callerId) pushes.push({ to: id, msg: o.msg }); }
      else if (o.to !== callerId) pushes.push(o);
    }
    const reply = this.stateMsg(callerId);
    if (this.sendChatLog) reply.chatLog = r.chat;
    const mine = this.out.filter(o => o.to === '*' && o.msg.t === 'chat').map(o => o.msg.line);
    if (mine.length) reply.chat = mine;
    return { record: r, reply, pushes, changed: changed || peopleChanged, pushed: changed };
  }
}
