/**
 * tableChat.js — the rules for chat at a friends table (pure: no React, window
 * or storage, so it runs in Node tests).
 *
 * The host's browser keeps the table's chat (friendSession.js): a player sends
 * { t: 'chat', text } or { t: 'chat', quick: id }, the host checks it here
 * (cleanChatText, quickMessage, chatAllowed), stamps it with the sender's seat
 * and name, and passes the entry on to everyone at the table. Nothing is saved:
 * the chat lives as long as the table does, and only the last CHAT_LOG_MAX
 * lines are kept.
 *
 * Only seated people chat (so the host can mute anyone who does: muting goes by
 * seat in the host controls). Bots don't chat.
 */

export const CHAT_MAX_LEN = 120;        // characters in one typed message
export const CHAT_LOG_MAX = 50;         // lines the table keeps (and a joining player is sent)
// Flood guard: at most CHAT_BURST messages from one player in CHAT_WINDOW_MS.
export const CHAT_BURST = 5;
export const CHAT_WINDOW_MS = 10_000;

export const MUTED_MSG = 'The host muted you, so your messages don’t go to the table.';
export const WATCHER_CHAT_OFF_MSG = 'The host turned off chat for watchers. Take a seat to chat.';
export const SEAT_TO_CHAT_MSG = 'Take a seat to chat.';
export const SLOW_DOWN_MSG = 'Slow down a little: too many messages at once.';

// The ready-made messages, sent with one tap. Sent by id, so nobody can pass
// their own words off as a quick message.
export const QUICK_MESSAGES = [
  { id: 'nh', text: 'Nice hand' },
  { id: 'bluff', text: 'Good bluff' },
  { id: 'wp', text: 'Well played' },
  { id: 'call', text: 'Nice call' },
  { id: 'unlucky', text: 'Unlucky' },
  { id: 'gl', text: 'Good luck' },
  { id: 'ty', text: 'Thanks' },
  { id: 'lol', text: 'Ha ha' },
  { id: 'gg', text: 'Good game' },
];
const QUICK_BY_ID = new Map(QUICK_MESSAGES.map(q => [q.id, q]));

export const quickMessage = (id) => QUICK_BY_ID.get(String(id)) || null;

// Emotes: a quick reaction that pops up by your seat for a moment and isn't
// kept in the chat. Words, not pictures, so every screen shows them the same.
export const EMOTES = [
  { id: 'nice', text: 'Nice!' },
  { id: 'wow', text: 'Wow' },
  { id: 'ha', text: 'Ha!' },
  { id: 'ouch', text: 'Ouch' },
  { id: 'gg', text: 'GG' },
  { id: 'hmm', text: 'Hmm…' },
];
const EMOTE_BY_ID = new Map(EMOTES.map(e => [e.id, e]));
export const emoteById = (id) => EMOTE_BY_ID.get(String(id)) || null;
export const EMOTE_MS = 2_500;     // how long an emote shows
export const EMOTE_BURST = 4;      // emotes in EMOTE_WINDOW_MS before the rest are dropped
export const EMOTE_WINDOW_MS = 10_000;

/**
 * A typed message made safe to show: control characters and line breaks become
 * spaces, runs of spaces shrink to one, and it's cut to CHAT_MAX_LEN characters
 * (whole characters, so an emoji is never cut in half). '' if nothing is left.
 */
export function cleanChatText(raw) {
  if (typeof raw !== 'string') return '';
  // eslint-disable-next-line no-control-regex
  const flat = raw.replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, ' ')
    .replace(/\s+/g, ' ').trim();
  return [...flat].slice(0, CHAT_MAX_LEN).join('').trim();
}

/**
 * May this player send another message now? times: when their recent messages
 * were sent (ms). Returns { ok, times } with the times to keep (the new one
 * added when ok).
 */
export function chatAllowed(times = [], now) {
  const recent = times.filter(t => now - t < CHAT_WINDOW_MS);
  if (recent.length >= CHAT_BURST) return { ok: false, times: recent };
  return { ok: true, times: [...recent, now] };
}

/**
 * Turns a player's chat message into the line everyone sees, or throws a
 * ChatError with what to tell them. from: { seat, name, muted }.
 * Returns { seat, name, text, quick? } (quick: the quick message's id).
 */
export class ChatError extends Error {}
// from.watching: someone at the table without a seat (the server-run tables
// let watchers chat; their lines carry seat -1 and watching).
export function chatEntry(m, from) {
  const watching = !!from?.watching && !(from.seat >= 0);
  if (!from || (!(from.seat >= 0) && !watching)) throw new ChatError(SEAT_TO_CHAT_MSG);
  if (from.muted) throw new ChatError(MUTED_MSG);
  const name = String(from.name || 'Player').slice(0, 16);
  const who = watching ? { seat: -1, name, watching: true } : { seat: from.seat, name };
  if (m && m.quick != null) {
    const q = quickMessage(m.quick);
    if (!q) throw new ChatError('That message isn’t one of the quick ones.');
    return { ...who, text: q.text, quick: q.id };
  }
  const text = cleanChatText(m?.text);
  if (!text) throw new ChatError('Type a message first.');
  return { ...who, text };
}

/** The log with one more line, keeping the newest CHAT_LOG_MAX. */
export function addChatLine(log, line) {
  const next = [...(log || []), line];
  return next.length > CHAT_LOG_MAX ? next.slice(next.length - CHAT_LOG_MAX) : next;
}

/**
 * A line that came over the network, made safe, or null. Lines are
 * { id, seat, name, text, quick?, note?, at }: note lines are the table's own
 * news ("The host muted Sam.") and have no seat.
 */
export function cleanChatLine(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const id = String(raw.id ?? '').slice(0, 40);
  const text = raw.quick != null ? quickMessage(raw.quick)?.text : cleanChatText(raw.text);
  if (!id || !text) return null;
  const line = { id, text, at: Number.isFinite(raw.at) ? raw.at : 0 };
  if (raw.note) return { ...line, note: true };
  const seat = Number(raw.seat);
  const watching = raw.watching === true && seat === -1;
  if (!watching && (!Number.isInteger(seat) || seat < 0 || seat > 8)) return null;
  return { ...line, seat, name: String(raw.name || 'Player').slice(0, 16), ...(watching ? { watching: true } : {}), ...(raw.quick != null ? { quick: String(raw.quick) } : {}) };
}

/**
 * The chat as one screen keeps it: lines arrive one at a time, or a whole log
 * when you join (or rejoin after the table moved to a new host). Lines already
 * held are kept, so a new host's shorter log never wipes what you've seen.
 */
export function mergeChat(mine, incoming) {
  const out = [...(mine || [])];
  const have = new Set(out.map(l => l.id));
  for (const raw of incoming || []) {
    const l = cleanChatLine(raw);
    if (l && !have.has(l.id)) { out.push(l); have.add(l.id); }
  }
  return out.length > CHAT_LOG_MAX ? out.slice(out.length - CHAT_LOG_MAX) : out;
}
