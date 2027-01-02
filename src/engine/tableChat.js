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
 * opts.filter: also star out blocked words (filterChatWords). The server sets it
 * for typed chat (chatEntry) and nowhere else: names and notes aren't filtered.
 */
export function cleanChatText(raw, opts = {}) {
  if (typeof raw !== 'string') return '';
  // eslint-disable-next-line no-control-regex
  const flat = raw.replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, ' ')
    .replace(/\s+/g, ' ').trim();
  const cut = [...flat].slice(0, CHAT_MAX_LEN).join('').trim();
  return opts.filter ? filterChatWords(cut) : cut;
}

// ── Word filter (typed chat only) ──
// App Store guideline 1.2 and Google Play's user-content policy ask for a filter
// on what people type to each other. A short built-in list of slurs and sexual
// terms, matched on whole words only (so "class", "grape" or "Scunthorpe" pass),
// after undoing the usual letter swaps (0→o, 1→i, 3→e, 4→a, 5→s, 7→t, @→a, $→s),
// dots or dashes inside the word ("f.u.c.k") and letters typed over and over
// ("fuuuck"). A blocked word becomes asterisks, the same length as typed.
// Kept short on purpose: it catches the obvious, and Report and Hide on a
// player's card deal with the rest.
const BLOCKED_WORDS = [
  // slurs
  'nigger', 'nigga', 'faggot', 'fag', 'dyke', 'tranny', 'retard', 'spic', 'chink', 'gook', 'kike', 'wetback',
  'coon', 'paki', 'raghead', 'towelhead', 'beaner', 'kyke',
  // sexual terms and the worst insults
  'fuck', 'fuk', 'fucker', 'fucking', 'motherfucker', 'cunt', 'cock', 'dick', 'dickhead', 'pussy', 'penis', 'vagina', 'cum', 'jizz', 'porn',
  'blowjob', 'handjob', 'dildo', 'slut', 'whore', 'hoe', 'rape', 'rapist', 'tits', 'boobs', 'anal', 'anus', 'wank',
  'wanker', 'twat', 'nude', 'nudes', 'horny', 'sex', 'sexy', 'milf', 'orgasm', 'masturbate', 'bitch',
];
const SWAPS = { '0': 'o', '1': 'i', '!': 'i', '|': 'i', '3': 'e', '4': 'a', '@': 'a', '5': 's', '$': 's', '7': 't', '8': 'b', '9': 'g' };
// Endings a blocked word may carry and still count (fucks, sluts, fucked, dicking).
const ENDINGS = '(?:s|es|ed|er|ers|ing|y)?';
// One pattern for the whole list: each letter may be typed over and over
// ("fuuuck"), but never fewer times than the word has it, so "niger" (the
// country) and "con" stay clear of "nigger" and "coon".
const BLOCKED_RE = new RegExp(`^(?:${BLOCKED_WORDS.map(w => w.replace(/(.)\1*/g, (run) => `${run[0]}{${run.length},}`)).join('|')})${ENDINGS}$`);

function blockedWord(token) {
  const base = token.toLowerCase().split('').map(c => SWAPS[c] ?? c).join('')
    .normalize('NFKD').replace(/[\u0300-\u036f]/g, '')      // é → e
    .replace(/[^a-z]/g, '');                                  // f.u.c.k → fuck
  return base.length >= 3 && BLOCKED_RE.test(base);
}

/** The text with every blocked whole word turned into asterisks. */
export function filterChatWords(text) {
  if (typeof text !== 'string' || !text) return '';
  // A word: a run of letters, digits and the swap signs, with dots, dashes,
  // underscores or stars inside it ("f-u-c-k", "f*ck" stays as typed: starred already).
  return text.replace(/[\p{L}\p{N}@$!|]+(?:[._\-][\p{L}\p{N}@$!|]+)*/gu, (tok) => {
    // A word that is only digits or signs ("100", "!!!") is never a word from the list.
    if (!/\p{L}/u.test(tok)) return tok;
    // Keep the signs around a word (like "!" after it) when the word itself is blocked.
    const m = /^([!|]*)(.*?)([!|]*)$/u.exec(tok);
    const [, lead, core, tail] = m;
    if (core && blockedWord(core)) return lead + '*'.repeat([...core].length) + tail;
    return blockedWord(tok) ? '*'.repeat([...tok].length) : tok;
  });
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
  // The word filter runs here, on the server, for typed chat only.
  const text = cleanChatText(m?.text, { filter: true });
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
 * { id, seat, name, text, quick?, note?, key?, at }: note lines are the table's own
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
  // key: the sender as a per-table hash (engine/friendServer.js watcherKey), for Hide.
  const key = typeof raw.key === 'string' && /^w[a-z0-9]{1,30}$/.test(raw.key) ? raw.key : null;
  return { ...line, seat, name: String(raw.name || 'Player').slice(0, 16), ...(watching ? { watching: true } : {}), ...(raw.quick != null ? { quick: String(raw.quick) } : {}), ...(key ? { key } : {}) };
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

// ── Hide this player's messages (on this screen only) ──
// hidden: the per-table keys (line.key, meta.seatKeys) this screen hides.
// Notes (the table's own news) are never hidden.
export function visibleChat(lines, hidden) {
  if (!hidden || !hidden.size) return lines || [];
  return (lines || []).filter(l => l.note || !l.key || !hidden.has(l.key));
}
