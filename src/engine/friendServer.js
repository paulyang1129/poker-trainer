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
 *               (every seated browser also sends one every few seconds while it's open: that's how the
 *               server knows who is really there)
 *   op 'away'   m.seats: seats the sender's browser hasn't seen online for a while (a closed tab); only from
 *               someone seated, and only people the server hasn't heard from lately are sat out (a host who's
 *               gone hands the table to the next person who is there)
 *   op 'report' m.seat: report the person in that seat (App Store 1.2 / Google Play user content). The reply
 *               is the table with reported: { name }; the result's `reports` holds the row for the server to
 *               store (friend_reports: table code, the seat's name, the last REPORT_CHAT_LINES chat lines,
 *               the reporter's watcherKey hash, the time). At most REPORTS_PER_PLAYER per person per table.
 *   op 'peek'   is this table open? ({ t: 'peek', open } or { t: 'closed', msg }); saves nothing (an invite link asks first)
 *   op 'close'  the host ends the table for everyone (the record left is just { closed: true }, so a late
 *               visitor hears "The host closed the table."); runs before any clock, so it always works
 * ctx: { now, rng, timing? } (timing: { turnMs, botDelay(), runoutMs, nextHandMs, awayMs } for tests)
 * reply: what goes back to the caller ({ t: 'state', view, meta, rev } | { t: 'error', msg } | { t: 'closed', msg }
 *   | { t: 'upgrade', msg }: the request's protocol (req.protocol, none = 1) is below MIN_PROTOCOL, engine/protocol.js)
 * pushes: [{ to: playerId, msg }] for everyone else who should hear about it
 *   (a state message each when the table changed, chat lines, a removed player's 'closed').
 *
 * Moves (m.t): sit {seat, buyIn?} · look {look} · act {action} · leave · back · sitOut · rebuy {amount?} ·
 *   runPref {twice} (your own run it twice choice) · chat {text|quick} (a watcher without a seat may chat too) · emote {e} (seated; pushed as
 *   { t: 'emote', seat, e, at }, not kept). Host only: addBot {seat} · removeBot {seat} · adjustChips {seat, delta} ·
 *   setChips {seat, chips} · move {seat, to} · hostSitOut {seat} · kick {seat} · mute {seat, on} ·
 *   muteWatcher {watcherKey, on} · removeWatcher {watcherKey} (watchers go by an opaque per-table key, never an id) ·
 *   settings {bigBlind?, startingStack?, turnSecs?, bankSecs?, runTwice?, rabbitHunt?, watcherChat?} · deal · pause · handoff (the host leaves; the next person clockwise
 *   who's there becomes the host). act may carry turn (actTurnKey of the hand it was picked on): a move
 *   whose turn has moved on is refused.
 *
 * The clocks are deadlines in the record (no timers: a server forgets between
 * requests). meta.dueMs says when the next one is due, and one player's browser
 * sends a tick then (platform/friendServerNet.js picks which).
 */

import {
  createFriendTable, sitDown, standUp, act, applyAction, startHand, rebuy, setAway, sitOut, comeBack,
  viewFor, legalActions, canStartHand, handInProgress, seatOf, TableError,
  addBot, removeBot, isBot, BOT_ID_PREFIX, dealRunout, callOffHand, actTurnKey,
  adjustChips, setChips, moveSeat, hostSitOut, kickPlayer, changeSettings, isBanned, REMOVED_MSG, setLook, setRunTwice, setRunPref, setRabbitHunt,
  cleanStartingStack, blindsForStack, FRIEND_DEFAULT_STACK,
} from './friendTable.js';
import { cleanLook } from './cosmetics.js';
import { startSng, stopSng, clearSng, sngBeforeDeal, sngAfterHand, SngError } from './friendSng.js';
import { createBrain, createReads } from './botBrain/index.js';
import { friendBotAction, friendHandFinished, nextBotIdentity } from './botBrain/friendBots.js';
import { chatEntry, chatAllowed, addChatLine, ChatError, SLOW_DOWN_MSG, emoteById, EMOTE_BURST, EMOTE_WINDOW_MS, WATCHER_CHAT_OFF_MSG } from './tableChat.js';
import { tooOld, MIN_PROTOCOL, UPDATE_MSG } from './protocol.js';

export const SERVER_RECORD_VERSION = 1;
// Same clocks the host's browser used to run.
export const TURN_MS = 30_000;
// The host's choices for the turn clock and the time bank (seconds). A time bank
// is extra time each player can use once their turn clock runs out; what they
// use is gone for the rest of the table (the host setting it again fills every
// bank back up).
export const TURN_SECS = [15, 30, 60];
export const BANK_SECS = [0, 30, 60];
// Host buttons aimed at the player in a seat (they may carry that seat's sid).
const SEAT_CMDS = new Set(['removeBot', 'adjustChips', 'setChips', 'move', 'hostSitOut', 'kick', 'mute']);
export const NEXT_HAND_MS = 5_000;
export const BOT_THINK_MS = [700, 1500];
export const RUNOUT_STREET_MS = 1_600;
// A seat whose browser hasn't been online (and hasn't sent anything) this long is sat out.
export const AWAY_MS = 20_000;
// `seen` is saved to this step (peopleFingerprint), so the saved one can be this much behind.
export const SEEN_BUCKET_MS = 10_000;
// People the table still sends news to after their last request (lobby watchers who never sat).
const LISTENER_MS = 6 * 60 * 60 * 1000;
// At most this many people who aren't seated hear about each change (the most
// recently seen): every change is one message to each listener.
export const MAX_WATCHERS = 20;

export const NO_TABLE_MSG = 'No open table has that code. Check the code with the host.';
export const CLOSED_MSG = 'The host closed the table.';

// Reports (op 'report'): what a report carries, and how many one person may send at a table.
export const REPORT_CHAT_LINES = 20;
export const REPORTS_PER_PLAYER = 3;
export const REPORT_LIMIT_MSG = 'You have sent the most reports allowed at this table. The host can mute or remove players.';
export const REPORT_SENT_MSG = 'Thanks. Your report was sent with the recent chat.';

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
// The ids browsers make (p-<time>-<random hex>, or ?player=NAME's p-NAME): letters,
// digits, - and _. Anything else is refused, and so is a name every object already
// has ("constructor", "toString"…), so an id can never reach Object.prototype.
const PLAYER_ID_RE = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;
// A watcher's key for the host's list: a hash of the table code and their id,
// so the host can name a watcher without any id going out. FNV-1a, 2 rounds.
export function watcherKey(code, playerId) {
  const str = `${code}:${playerId}`;
  let a = 0x811c9dc5, b = 0x01000193 ^ 0x5bd1e995;
  for (let i = 0; i < str.length; i++) {
    const c = str.charCodeAt(i);
    a = Math.imul(a ^ c, 0x01000193) >>> 0;
    b = Math.imul(b ^ c, 0x5bd1e995) >>> 0;
  }
  return `w${a.toString(36)}${b.toString(36)}`;
}

const ordinalText = (n) => `${n}${n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th'}`;

export function cleanPlayerId(raw) {
  let id = typeof raw === 'string' ? raw : '';
  if (!PLAYER_ID_RE.test(id) || id in Object.prototype) return '';
  // Only the server makes bots: nobody can take a bot's id and play its hand.
  if (id.startsWith(BOT_ID_PREFIX)) id = `p-${id}`;
  return id;
}
// (Object.prototype.hasOwnProperty, not Object.hasOwn: that is Safari 15.4+, and the iOS app runs from 15.0.)
const own = (map, id) => (map && id != null && Object.prototype.hasOwnProperty.call(map, id) ? map[id] : undefined);

function defaultTiming(rng) {
  return {
    turnMs: TURN_MS, nextHandMs: NEXT_HAND_MS, runoutMs: RUNOUT_STREET_MS, awayMs: AWAY_MS,
    botDelay: () => BOT_THINK_MS[0] + rng() * (BOT_THINK_MS[1] - BOT_THINK_MS[0]),
  };
}

function timingFor(record, req, ctx, rng) {
  const t = { ...defaultTiming(rng) };
  if (TURN_SECS.includes(record?.turnSecs)) t.turnMs = record.turnSecs * 1000;
  Object.assign(t, ctx.timing || {});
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
    turnSecs: TURN_MS / 1000, bankSecs: 0, banks: {}, inBank: null,
    closed: false,
  };
}

export function handleRequest(record, req, ctx = {}) {
  const now = ctx.now ?? Date.now();
  const rng = ctx.rng || Math.random;
  const timing = timingFor(record, req, ctx, rng);
  // A copy of the app older than the server still serves (engine/protocol.js;
  // a request with no version is protocol 1) is asked to update, and nothing
  // it sent is done. ctx.minProtocol: tests only.
  if (tooOld(req, ctx.minProtocol ?? MIN_PROTOCOL)) return { record, reply: { t: 'upgrade', msg: UPDATE_MSG }, pushes: [], changed: false };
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
  // An invite link asks first whether the table is open (before the visitor types a
  // name): nothing is saved and nobody is told.
  if (req.op === 'peek') {
    return { record, reply: isBanned(record.state, playerId) ? { t: 'closed', msg: REMOVED_MSG } : { t: 'peek', open: true }, pushes: [], changed: false };
  }

  const t = new Table(structuredCloneSafe(record), now, rng, timing);
  const removed = { record, reply: { t: 'closed', msg: REMOVED_MSG }, pushes: [], changed: false };
  // Closing comes before any clock runs, so a clock that fails can never keep
  // the host from ending the table.
  if (req.op === 'close') {
    if (playerId !== t.rec.hostId) return { record, reply: { t: 'error', msg: 'Only the host can close the table.' }, pushes: [], changed: false };
    t.rec.closed = true;
    const pushes = Object.keys(t.rec.people).filter(id => id !== playerId).map(to => ({ to, msg: { t: 'closed', msg: CLOSED_MSG } }));
    // What's kept of a closed table (index.ts keeps it a while so a late visitor is told it closed).
    const tomb = { v: SERVER_RECORD_VERSION, code: t.rec.code, closed: true, rev: (t.rec.rev || 0) + 1, updatedAt: now };
    return { record: tomb, reply: { t: 'closed', msg: '' }, pushes, changed: true, closed: true };
  }
  const startJson = t.fingerprint();
  const startPeople = t.peopleFingerprint();
  // changed: what everyone sees moved on (state goes out to all); saved: the record needs writing.
  const done = (reply) => {
    const res = t.finish(playerId, t.fingerprint() !== startJson, t.peopleFingerprint() !== startPeople || t.saveOnly);
    return reply ? { ...res, reply } : res;
  };
  try {
    // Someone the host removed gets nothing more from the table, not even a look.
    if (isBanned(t.rec.state, playerId)) return removed;
    // The caller is here now, before any clock runs (a host whose own tick runs
    // out someone's turn is plainly not gone).
    t.hear(playerId, null);
    t.advance();
    if (req.op === 'hello') {
      const p = t.hear(playerId, req);
      if (seatOf(t.rec.state, playerId) >= 0) t.update(setLook(setAway(t.rec.state, playerId, false), playerId, p.look));
      t.sendChatLog = true;
    } else if (req.op === 'do') {
      const m = req.m && typeof req.m === 'object' ? req.m : {};
      // Only a hello (or taking a seat) makes someone known to the table; other
      // requests from a stranger don't add a listener.
      t.hear(playerId, null, m.t === 'sit');
      if (HOST_ONLY.has(m.t)) {
        if (playerId !== t.rec.hostId) throw new TableError('Only the host can do that.');
        t.hostDo(m, playerId);
      } else t.perform(playerId, m);
    } else if (req.op === 'away') {
      // Only someone at the table may say who's gone (and only people the server
      // hasn't heard from are sat out, markAway).
      if (seatOf(t.rec.state, playerId) >= 0) {
        t.hear(playerId, null, true);
        t.markAway(Array.isArray(req.m?.seats) ? req.m.seats : []);
      }
    } else if (req.op === 'report') {
      t.report(playerId, Number(req.m?.seat));
    } else if (req.op === 'tick') {
      // Also each open browser's "still here" (TableSession's heartbeat).
      t.hear(playerId, null);
    } else {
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
  const res = done();
  if (t.reports?.length) return { ...res, reports: t.reports, reply: { ...res.reply, reported: t.reported } };
  return res;
}

const HOST_ONLY = new Set(['addBot', 'removeBot', 'adjustChips', 'setChips', 'move', 'hostSitOut', 'kick', 'mute', 'muteWatcher', 'removeWatcher', 'settings', 'deal', 'pause', 'handoff', 'startSng', 'stopSng', 'clearSng']);
// What a Sit & Go (engine/friendSng.js) keeps out while it's on: no new chips, no new players.
const SNG_LOCKED = new Set(['addBot', 'removeBot', 'adjustChips', 'setChips']);
const SNG_LOCKED_MSG = 'Not during the Sit & Go: every stack stays as the cards leave it.';

function structuredCloneSafe(o) { return JSON.parse(JSON.stringify(o)); }

class Table {
  constructor(rec, now, rng, timing) {
    this.rec = rec; this.now = now; this.rng = rng; this.timing = timing;
    this.out = [];           // pushes other than state (chat lines, removals)
    this.sendChatLog = false;
  }

  // Names and looks, and when each person was last heard from (to the nearest
  // SEEN_BUCKET_MS, so a tick every second doesn't mean a database write every second).
  peopleFingerprint() {
    return JSON.stringify(Object.entries(this.rec.people).map(([id, p]) => [id, p.name, p.avatar, p.look, Math.floor((p.seen || 0) / SEEN_BUCKET_MS)]));
  }

  fingerprint() {
    const r = this.rec;
    return JSON.stringify([r.state, r.running, r.chatSeq, r.muted, r.turnDeadline, r.nextDeadline, r.event, r.hostId, r.turnSecs, r.bankSecs, r.inBank, r.watcherChat, this.watcherList()]);
  }

  // Remember who this is (their name, look) and that they were just here.
  // create: add them if the table doesn't know them yet (a hello does).
  hear(playerId, req, create = !!req) {
    const people = this.rec.people;
    let p = own(people, playerId);
    if (!p) {
      if (!create) return null;
      p = people[playerId] = { name: 'Player', avatar: 'fox', look: {}, seen: 0 };
    }
    if (req) {
      p.name = clean(req.name, 16, 'Player');
      p.avatar = clean(req.avatar, 24, 'fox');
      p.look = cleanLook(req.look);
    }
    p.seen = this.now;
    return p;
  }

  perform(playerId, m) {
    const who = own(this.rec.people, playerId) || { name: 'Player', avatar: 'fox', look: {} };
    const s = this.rec.state;
    if (s.sng?.active && m.t === 'rebuy') throw new TableError('No rebuys in a Sit & Go.');
    if (s.sng?.active && m.t === 'sit' && seatOf(s, playerId) < 0) throw new TableError('A Sit & Go is on. You can watch until it ends.');
    if (m.t === 'sit') this.update(sitDown(s, Number(m.seat), { playerId, name: who.name, avatar: who.avatar, look: who.look, buyIn: m.buyIn }));
    else if (m.t === 'look') {
      who.look = cleanLook(m.look);
      const next = setLook(s, playerId, who.look);
      if (next !== s) this.update(next);
    }
    else if (m.t === 'act') {
      // Picked on a turn that has moved on (it arrived late, or the clock already
      // checked or folded for them): refused rather than played on another bet.
      if (typeof m.turn === 'string' && m.turn !== actTurnKey(s.hand)) {
        throw new TableError('The turn moved on before your move arrived.');
      }
      this.update(act(s, playerId, m.action && typeof m.action === 'object' ? m.action : {}));
    }
    else if (m.t === 'leave') this.update(standUp(s, playerId));
    else if (m.t === 'back') this.update(comeBack(s, playerId));
    else if (m.t === 'sitOut') this.update(sitOut(s, playerId));
    else if (m.t === 'rebuy') this.update(rebuy(s, playerId, m.amount));
    else if (m.t === 'chat') this.chatFrom(playerId, m);
    else if (m.t === 'emote') this.emoteFrom(playerId, m);
    else if (m.t === 'runPref') {
      if (seatOf(s, playerId) < 0) throw new TableError('Take a seat first.');
      this.update(setRunPref(s, playerId, m.twice !== false));
    }
    else throw new TableError('Something went wrong.');
  }

  hostDo(m, playerId) {
    const s = this.rec.state;
    // A button for one player names that player's sit-down (sid, from the view):
    // if they've left and someone else sat there meanwhile, nothing happens.
    if (m.sid != null && SEAT_CMDS.has(m.t) && s.seats[Number(m.seat)]?.sid !== m.sid) {
      throw new TableError('That seat changed before your tap. Check who sits there now.');
    }
    if (s.sng?.active && (SNG_LOCKED.has(m.t) || (m.t === 'settings' && (m.bigBlind != null || m.startingStack != null)))) throw new TableError(SNG_LOCKED_MSG);
    if (m.t === 'startSng' || m.t === 'stopSng' || m.t === 'clearSng') {
      try {
        if (m.t === 'startSng') {
          this.update(startSng(s, { speed: m.speed }));
          this.postChat({ note: true, text: `The host started a Sit & Go: ${this.rec.state.sng.entrants.length} players, no rebuys.` });
        } else if (m.t === 'stopSng') {
          if (s.sng?.active) { this.update(stopSng(s)); this.postChat({ note: true, text: 'The host stopped the Sit & Go. Stacks stay as they are.' }); }
        } else this.update(clearSng(s));
      } catch (e) { if (e instanceof SngError) throw new TableError(e.message); throw e; }
      return;
    }
    if (m.t === 'addBot') this.addBotAt(Number(m.seat));
    else if (m.t === 'removeBot') this.update(removeBot(s, Number(m.seat)));
    else if (m.t === 'adjustChips') this.update(adjustChips(s, Number(m.seat), Number(m.delta)));
    else if (m.t === 'setChips') this.update(setChips(s, Number(m.seat), Number(m.chips)));
    else if (m.t === 'move') this.update(moveSeat(s, Number(m.seat), Number(m.to)));
    else if (m.t === 'hostSitOut') this.update(hostSitOut(s, Number(m.seat)));
    else if (m.t === 'settings') this.settings(m);
    else if (m.t === 'kick') this.kick(Number(m.seat));
    else if (m.t === 'mute') this.mute(Number(m.seat), m.on !== false);
    else if (m.t === 'muteWatcher') this.muteWatcher(m.watcherKey, m.on !== false);
    else if (m.t === 'removeWatcher') this.removeWatcher(m.watcherKey);
    else if (m.t === 'deal') this.deal();
    else if (m.t === 'pause') this.pause();
    else if (m.t === 'handoff') this.handOff(playerId);
  }

  // ── Who's host ──
  // The host's chair moves when the host leaves ("Leave, keep it going") or is
  // gone (their tab closed and the server hasn't heard from them): otherwise
  // nobody could deal, pause, kick or close. It goes to the next person
  // clockwise from the host's seat who is there (not a bot, not away, heard from
  // lately). The old host stays seated and comes back as a player.
  // The saved `seen` is the first request in its SEEN_BUCKET_MS step: later ones
  // in the same step aren't written (peopleFingerprint), so the person may have
  // been heard from as late as the end of that step. Counting from there, a
  // host whose heartbeats arrive on time is never judged gone (counting from
  // `seen` handed the table over with the host's tab open and ticking).
  heardLately(playerId) {
    const p = own(this.rec.people, playerId);
    if (!p) return false;
    const lastPossible = (Math.floor((p.seen || 0) / SEEN_BUCKET_MS) + 1) * SEEN_BUCKET_MS;
    return this.now - Math.min(lastPossible, this.now) < this.timing.awayMs;
  }

  nextHost(lately = true) {
    const r = this.rec;
    const seats = r.state.seats;
    const n = seats.length;
    const from = seatOf(r.state, r.hostId);
    for (let k = 1; k <= n; k++) {
      const s = seats[((from < 0 ? -1 : from) + k + n) % n];
      if (s && !s.bot && !s.away && !s.leaving && s.playerId !== r.hostId && (!lately || this.heardLately(s.playerId))) return s;
    }
    return null;
  }

  moveHost(to) {
    const r = this.rec;
    r.hostId = to.playerId;
    // The new host can't be left muted (a host can't unmute themselves).
    r.muted = r.muted.filter(id => id !== to.playerId);
    this.postChat({ note: true, text: `${to.name} is the host now.` });
  }

  handOff(playerId) {
    if (playerId !== this.rec.hostId) return;
    const to = this.nextHost(true) || this.nextHost(false);
    if (to) this.moveHost(to);
  }

  // The host's tab has gone and someone else is there: they get the table.
  hostIfGone() {
    if (this.heardLately(this.rec.hostId)) return;
    const to = this.nextHost(true);
    if (to) this.moveHost(to);
  }

  // The host's table settings: blinds and stack (changeSettings), the turn
  // clock, the time bank and run it twice. Each part is optional.
  settings(m) {
    const r = this.rec;
    if (m.bigBlind != null || m.startingStack != null) this.update(changeSettings(r.state, { bigBlind: m.bigBlind, startingStack: m.startingStack }));
    if (m.turnSecs != null) {
      const v = Number(m.turnSecs);
      if (!TURN_SECS.includes(v)) throw new TableError('Pick 15, 30 or 60 seconds.');
      r.turnSecs = v;
    }
    if (m.bankSecs != null) {
      const v = Number(m.bankSecs);
      if (!BANK_SECS.includes(v)) throw new TableError('Pick no time bank, 30 or 60 seconds.');
      // Everyone's bank starts full again at the new size.
      r.bankSecs = v; r.banks = {};
    }
    if (m.runTwice != null) this.update(setRunTwice(r.state, !!m.runTwice));
    if (m.rabbitHunt != null) this.update(setRabbitHunt(r.state, !!m.rabbitHunt));
    if (m.watcherChat != null) {
      const on = !!m.watcherChat;
      if ((r.watcherChat !== false) !== on) {
        r.watcherChat = on;
        this.postChat({ note: true, text: on ? 'The host let watchers chat again.' : 'The host turned off chat for watchers.' });
      }
    }
  }

  // Each player's time bank left (ms): full until they use some.
  bankLeft(playerId) {
    const r = this.rec;
    const full = (BANK_SECS.includes(r.bankSecs) ? r.bankSecs : 0) * 1000;
    const kept = own(r.banks || {}, playerId);
    return Number.isFinite(kept) ? Math.max(0, Math.min(full, kept)) : full;
  }

  emoteFrom(playerId, m) {
    const s = this.rec.state;
    const seat = seatOf(s, playerId);
    if (seat < 0 || s.seats[seat].bot) throw new TableError('Take a seat to send a reaction.');
    const e = emoteById(m.e);
    if (!e) throw new TableError('Something went wrong.');
    const times = (this.rec.emoteTimes ||= {});
    const recent = (times[playerId] || []).filter(t => this.now - t < EMOTE_WINDOW_MS);
    if (recent.length >= EMOTE_BURST) { times[playerId] = recent; this.saveOnly = true; return; }
    times[playerId] = [...recent, this.now];
    this.saveOnly = true;
    this.out.push({ to: '*', msg: { t: 'emote', seat, e: e.id, at: this.now } });
    this.emotes = [...(this.emotes || []), { seat, e: e.id, at: this.now }];
  }

  chatFrom(playerId, m) {
    const s = this.rec.state;
    const seat = seatOf(s, playerId);
    const st = seat >= 0 ? s.seats[seat] : null;
    // Someone watching (known to the table, no seat) may chat as a watcher,
    // unless the host turned watcher chat off.
    const watcher = seat < 0 ? own(this.rec.people, playerId) : null;
    if (watcher && this.rec.watcherChat === false && playerId !== this.rec.hostId) throw new ChatError(WATCHER_CHAT_OFF_MSG);
    const line = chatEntry(m, { seat: st && !st.bot ? seat : -1, name: st?.name ?? watcher?.name, watching: !!watcher, muted: this.rec.muted.includes(playerId) });
    const gate = chatAllowed(this.rec.chatTimes[playerId], this.now);
    this.rec.chatTimes[playerId] = gate.times;
    if (!gate.ok) throw new ChatError(SLOW_DOWN_MSG);
    // key: who said it, as a per-table hash (never the id), so a screen can hide
    // one person's lines ("Hide this player's messages") wherever they sit.
    this.postChat({ ...line, key: watcherKey(this.rec.code, playerId) });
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

  // ── Watchers (people who came by the link and have no seat) ──
  // The host sees them by name with an opaque key per table (watcherKey), so no
  // player id ever goes out; the host can mute one or remove them for good.
  watchers() {
    const r = this.rec;
    const seated = new Set(r.state.seats.filter(x => x && !x.bot).map(x => x.playerId));
    return Object.entries(r.people)
      .filter(([id, p]) => !seated.has(id) && id !== r.hostId && this.now - (p.seen || 0) < LISTENER_MS)
      .sort((a, b) => (b[1].seen || 0) - (a[1].seen || 0))
      .slice(0, MAX_WATCHERS);
  }
  watcherList() {
    const muted = new Set(this.rec.muted);
    return this.watchers().map(([id, p]) => ({ key: watcherKey(this.rec.code, id), name: p.name, muted: muted.has(id) }))
      .sort((x, y) => (x.name === y.name ? (x.key < y.key ? -1 : 1) : x.name < y.name ? -1 : 1));
  }
  watcherId(key) {
    const hit = this.watchers().find(([id]) => watcherKey(this.rec.code, id) === key);
    if (!hit) throw new TableError('That watcher has gone.');
    return hit;
  }
  muteWatcher(key, on) {
    const [id, p] = this.watcherId(String(key || ''));
    const muted = new Set(this.rec.muted);
    if (muted.has(id) === !!on) return;
    if (on) muted.add(id); else muted.delete(id);
    this.rec.muted = [...muted];
    this.postChat({ note: true, text: `The host ${on ? 'muted' : 'unmuted'} ${p.name} (watching).` });
  }
  removeWatcher(key) {
    const [id, p] = this.watcherId(String(key || ''));
    const s = this.rec.state;
    this.update({ ...s, banned: { ...(s.banned || {}), [id]: true } });
    this.rec.muted = this.rec.muted.filter(x => x !== id);
    this.out.push({ to: id, msg: { t: 'closed', msg: REMOVED_MSG } });
    delete this.rec.people[id];
    this.postChat({ note: true, text: `The host removed ${p.name} (watching).` });
  }

  // A report on the person in a seat: what they and the table said lately,
  // stored by the server (index.ts → friend_reports) for someone to read later.
  // Nobody at the table is told. People are named by hash (watcherKey), never by id.
  report(playerId, seat) {
    const r = this.rec;
    if (!own(r.people, playerId) && seatOf(r.state, playerId) < 0) throw new TableError('Join the table to report someone.');
    const s = Number.isInteger(seat) ? r.state.seats[seat] : null;
    if (!s || s.bot) throw new TableError('Nobody to report in that seat.');
    if (s.playerId === playerId) throw new TableError("You can't report yourself.");
    const from = watcherKey(r.code, playerId);
    const counts = (r.reportCounts ||= {});
    const sent = Number.isInteger(own(counts, from)) ? counts[from] : 0;
    if (sent >= REPORTS_PER_PLAYER) throw new TableError(REPORT_LIMIT_MSG);
    counts[from] = sent + 1;
    this.saveOnly = true;
    const chat = (r.chat || []).slice(-REPORT_CHAT_LINES).map(l => ({
      seat: l.seat ?? null, name: l.note ? '' : String(l.name || ''), text: String(l.text || ''), at: l.at || 0,
      ...(l.note ? { note: true } : {}), ...(l.watching ? { watching: true } : {}), ...(l.key ? { key: l.key } : {}),
    }));
    this.reports = [...(this.reports || []), {
      table_code: r.code, reported_name: String(s.name || 'Player').slice(0, 16), reported_key: watcherKey(r.code, s.playerId),
      reporter_key: from, chat, created_at: new Date(this.now).toISOString(),
    }];
    this.reported = { name: s.name, msg: REPORT_SENT_MSG, left: REPORTS_PER_PLAYER - counts[from] };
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
    // A Sit & Go's blinds for this level go in before the cards.
    this.rec.state = sngBeforeDeal(this.rec.state);
    this.update(startHand(this.rec.state, this.rng));
  }

  // Seats the sender's browser hasn't seen online: sat out, unless that player
  // has been in touch lately (so nobody can sit out someone who's there).
  markAway(seats) {
    let s = this.rec.state;
    for (const raw of seats.slice(0, 9)) {
      const seat = s.seats[Number(raw)];
      if (!seat || seat.bot || seat.away) continue;
      if (this.heardLately(seat.playerId)) continue;
      s = setAway(s, seat.playerId, true);
    }
    if (s !== this.rec.state) this.update(s);
    this.hostIfGone();
  }

  update(next) {
    const before = this.rec.state.hand;
    this.rec.state = next;
    const h = next.hand;
    if (h?.result && !(before && before.num === h.num && before.result)) {
      // A Sit & Go: who went out, and the prizes when it's over.
      if (next.sng?.active) {
        const was = next.sng;
        this.rec.state = sngAfterHand(next);
        const g = this.rec.state.sng;
        for (const o of g.out.slice(was.out.length)) if (g.active) this.postChat({ note: true, text: `${o.name} is out in ${ordinalText(o.place)} place.` });
        // Over: the table waits for the host to deal again, so everyone sees the result.
        if (!g.active && g.result) this.rec.running = false;
        if (!g.active && g.result) this.postChat({ note: true, text: `Sit & Go over: ${g.result.filter(p => p.prize > 0).map(p => `${p.name} ${ordinalText(p.place)} (${p.prize.toLocaleString('en-US')})`).join(', ')}.` });
      }
      // The bots' notes on the hand: a slip there must not stop the table.
      try { this.rec.brains = friendHandFinished(next, this.rec.brains, this.rec.reads); } catch (e) { console.error('friends table: bot notes', e); }
    }
    this.forgetGone();
    this.schedule();
  }

  // The bots' notes on bots that have left, and their reads on people the table
  // no longer knows, go: otherwise every bot ever added stays in the record, and
  // a table where the host adds and removes bots grows (and slows) without end.
  // Only bots in a seat (a leaving one too, until the next deal frees it) keep a
  // brain; reads stay for anyone seated or still known to the table.
  forgetGone() {
    const r = this.rec;
    const seated = new Set(r.state.seats.filter(Boolean).map(s => s.playerId));
    for (const id of Object.keys(r.brains || {})) if (!seated.has(id)) delete r.brains[id];
    const players = r.reads?.players;
    if (players) for (const id of Object.keys(players)) if (!seated.has(id) && !own(r.people, id)) delete players[id];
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
      // A turn that ran into its time bank: the time used comes off the bank.
      if (r.inBank && r.inBank.key === r.turnKey) {
        const used = Math.max(0, this.now - r.inBank.at);
        r.banks = { ...(r.banks || {}), [r.inBank.playerId]: Math.max(0, this.bankLeft(r.inBank.playerId) - used) };
      }
      r.inBank = null;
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
  // A step that throws (a bug) is logged and the table moves on anyway (stepFailed),
  // so one bad step can't leave the same due clock failing on every request.
  advance() {
    const r = this.rec;
    for (let i = 0; i < 20; i++) {
      if (r.event && r.event.at <= this.now && r.event.key === r.turnKey) {
        const ev = r.event;
        r.event = null;
        try {
          if (ev.kind === 'bot') this.botMove();
          else if (ev.kind === 'runout') { r.turnKey = ''; this.update(dealRunout(r.state)); }
          else if (ev.kind === 'timeout') this.timeOut();
        } catch (e) { this.stepFailed(ev.kind, e); }
        continue;
      }
      if (r.nextDeadline && r.nextDeadline <= this.now) {
        r.nextDeadline = 0;
        try { if (r.running) this.dealNow(); } catch (e) { this.stepFailed('deal', e); }
        continue;
      }
      break;
    }
  }

  stepFailed(kind, e) {
    console.error(`friends table: the ${kind} step failed`, e);
    const r = this.rec;
    r.event = null;
    if (kind === 'deal') {
      // Dealing failed: stop dealing, so the host sees Deal again rather than a loop.
      r.running = false; r.nextDeadline = 0;
      try { this.schedule(); } catch { /* nothing more to do */ }
      return;
    }
    // A turn (a bot's or one that ran out): check or fold for that seat, as a
    // bot's own fallback does. Failing that, or a run-out street: the hand is
    // called off and everyone gets back what they put in.
    if (kind !== 'runout') {
      try {
        const seat = r.state.hand?.toAct;
        const legal = legalActions(r.state, seat);
        if (legal) { r.turnKey = ''; this.update(applyAction(r.state, seat, { type: legal.canCheck ? 'check' : 'fold' })); return; }
      } catch { /* call it off below */ }
    }
    try {
      r.turnKey = '';
      this.update(callOffHand(r.state));
      this.postChat({ note: true, text: 'Something went wrong with that hand, so it was called off and everyone got their chips back.' });
    } catch (e2) { console.error('friends table: calling the hand off failed', e2); }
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
    // The turn clock ran out: a player with time in the bank goes on to it.
    const who = r.state.seats[seat]?.playerId;
    if (who && !r.inBank) {
      const bank = this.bankLeft(who);
      if (bank > 0) {
        r.inBank = { key: r.turnKey, playerId: who, at: this.now };
        r.turnDeadline = this.now + bank;
        r.event = { kind: 'timeout', key: r.turnKey, at: r.turnDeadline };
        return;
      }
    }
    // Out of time, bank and all.
    if (r.inBank && r.inBank.playerId === who) { r.banks = { ...(r.banks || {}), [who]: 0 }; r.inBank = null; }
    r.turnKey = '';
    const next = applyAction(r.state, seat, { type: legal.canCheck ? 'check' : 'fold' });
    this.update(sitOut(next, r.state.seats[seat].playerId));
    this.hostIfGone();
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
      // The turn clock and time bank the host set; inBank: the player to act is on their bank.
      turnSecs: TURN_SECS.includes(r.turnSecs) ? r.turnSecs : TURN_MS / 1000,
      bankSecs: BANK_SECS.includes(r.bankSecs) ? r.bankSecs : 0,
      inBank: !!r.inBank,
      myBankMs: this.bankLeft(forId),
      // The newest chat line's number: a browser that has fewer missed one and asks again.
      chatSeq: r.chatSeq || 0,
      hostSeat: seatOf(r.state, r.hostId),
      // Each person's per-table hash by seat (as on their chat lines), for Hide and Report on their card.
      seatKeys: r.state.seats.map(s => (s && !s.bot ? watcherKey(r.code, s.playerId) : null)),
      chatMuted: r.state.seats.map(s => !!s && r.muted.includes(s.playerId)),
      // Watcher chat on or off (the host's table setting), and whether this
      // person may not send to the chat (muted, or watching with it off).
      watcherChat: r.watcherChat !== false,
      meMuted: r.muted.includes(forId) || (seatOf(r.state, forId) < 0 && forId !== r.hostId && r.watcherChat === false),
      // Only the host gets the watchers, by name and key.
      ...(forId === r.hostId ? { watcherList: this.watcherList() } : {}),
      server: true,
    };
  }

  stateMsg(forId) {
    return { t: 'state', rev: this.rec.rev, view: viewFor(this.rec.state, forId), meta: this.meta(forId) };
  }

  // Who hears about a change: everyone seated (and the host), and the
  // MAX_WATCHERS people not seated who came by most recently. The rest are
  // forgotten (they get the table again with their next hello).
  listeners() {
    const r = this.rec;
    const ids = new Set();
    r.state.seats.forEach(s => { if (s && !s.bot) ids.add(s.playerId); });
    if (own(r.people, r.hostId)) ids.add(r.hostId);
    const watchers = Object.entries(r.people)
      .filter(([id, p]) => !ids.has(id) && this.now - (p.seen || 0) < LISTENER_MS)
      .sort((a, b) => (b[1].seen || 0) - (a[1].seen || 0))
      .slice(0, MAX_WATCHERS)
      .map(([id]) => id);
    const keep = new Set([...ids, ...watchers]);
    for (const id of Object.keys(r.people)) if (!keep.has(id)) delete r.people[id];
    return [...keep];
  }

  finish(callerId, changed, peopleChanged = false) {
    const r = this.rec;
    // Keep the list of people short (a stream of hellos from new ids can't grow it).
    if (Object.keys(r.people).length > MAX_WATCHERS + r.state.seats.length + 1) { this.listeners(); peopleChanged = true; }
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
    if (this.emotes?.length) reply.emotes = this.emotes;
    return { record: r, reply, pushes, changed: changed || peopleChanged, pushed: changed };
  }
}
