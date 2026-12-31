// Chat at a friends table: the Chat button in the table bar (with a count of
// new messages), the chat panel (the conversation, one-tap quick messages and a
// box to type in) and the bubble that shows a new message for a few seconds
// while the panel is closed.
//
// A message also pops up in a bubble from the sender's avatar at the table
// (SeatChatBubbles): it goes on whichever side of the avatar covers no cards,
// no action buttons and no other bubble.
//
// The panel drops down from the top of the screen (on a phone held sideways it
// covers the table's half, on a computer it sits at the right under the table bar), so
// your own cards and the action buttons at the bottom stay in view and usable.
// The bubble sits where the table's other notes do, over the table bar, and
// lets taps through. Rules and the quick messages: engine/tableChat.js.
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { QUICK_MESSAGES, CHAT_MAX_LEN, cleanChatText, EMOTES } from '../../engine/tableChat';
import { loadPref, savePref } from '../../platform/storage';
import { useDesktop, useSideLayout } from '../shared/useTableFit';
import { placeBubble } from '../../ui/chatBubble';
import useBackClose from '../shared/useBackClose';
import YourTurnStrip from '../shared/YourTurnStrip';

export const CHAT_BUBBLE_MS = 4_000;
const POPUPS_PREF = 'poker-trainer-chat-popups';
export const chatPopupsOn = () => loadPref(POPUPS_PREF, 'on') !== 'off';

const quiet = { color: '#e5e7eb', borderColor: 'rgba(255,255,255,0.14)', background: 'rgba(255,255,255,0.04)' };

// How many lines came from other people since you last had the panel open.
export function unreadCount(lines, seenId, mySeat, myName = '') {
  const from = seenId ? lines.findIndex(l => l.id === seenId) + 1 : 0;
  return lines.slice(from).filter(l => l.note || !lineIsMine(l, mySeat, myName)).length;
}

export function ChatButton({ unread, open, onClick, className, style }) {
  return (
    <button data-testid="friends-chat-open" onClick={onClick} className={className} aria-expanded={open}
      aria-label={unread ? `Chat, ${unread} new` : 'Chat'} title="Table chat" style={{ ...style, position: 'relative' }}>
      {/* A speech bubble: the bar has little room on a phone. */}
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M21 12a8 8 0 0 1-11.6 7.1L4 20.5l1.4-4.6A8 8 0 1 1 21 12z" />
      </svg>
      {unread > 0 && (
        <span data-testid="friends-chat-unread" className="tabular-nums" style={{
          position: 'absolute', top: -6, right: -6, minWidth: 18, height: 18, padding: '0 5px', borderRadius: 999,
          background: '#e03030', color: '#fff', fontSize: 10, fontWeight: 800, lineHeight: '18px', textAlign: 'center',
        }}>{unread > 9 ? '9+' : unread}</span>
      )}
    </button>
  );
}

// A watcher's line (no seat) is yours when you're watching under that name.
export const lineIsMine = (line, mySeat, myName) => (line.watching
  ? mySeat < 0 && line.name === String(myName || '').slice(0, 16)
  : line.seat === mySeat);

function Line({ line, mySeat, myName }) {
  if (line.note) {
    return <p data-testid="friends-chat-note" className="text-[11px] text-center italic" style={{ color: '#9ca3af' }}>{line.text}</p>;
  }
  const mine = lineIsMine(line, mySeat, myName);
  return (
    <div data-testid="friends-chat-line" data-mine={mine ? 'true' : undefined} className={`flex ${mine ? 'justify-end' : 'justify-start'}`}>
      <p className="rounded-2xl px-3 py-1.5 text-sm max-w-[85%]" style={{
        background: mine ? 'rgba(224,48,48,0.22)' : 'rgba(255,255,255,0.07)',
        border: `1px solid ${line.quick ? 'rgba(240,165,0,0.35)' : 'transparent'}`, color: '#f3f4f6', overflowWrap: 'anywhere',
      }}>
        <span data-testid="friends-chat-from" className="block text-[10px] font-bold" style={{ color: mine ? '#fca5a5' : 'rgba(240,165,0,0.85)' }}>{mine ? 'You' : line.name}{line.watching ? <span data-testid="friends-chat-watching" style={{ color: '#9ca3af', fontWeight: 600 }}> · watching</span> : null}</span>
        {line.text}
      </p>
    </div>
  );
}

// canChat: you're seated (or watching at a server-run table). muted: the host
// muted you. myName: your name (a watcher's own lines). Seated, you can also
// send a reaction (emote) that pops up by your seat.
export function ChatPanel({ lines, mySeat, myName = '', canChat, muted, mutedText = '', send, onClose }) {
  useBackClose(onClose);
  const side = useSideLayout();
  const desk = useDesktop() && !side;
  const [text, setText] = useState('');
  const [popups, setPopups] = useState(chatPopupsOn);
  const listRef = useRef(null);
  const last = lines[lines.length - 1]?.id;
  useEffect(() => { const el = listRef.current; if (el) el.scrollTop = el.scrollHeight; }, [last]);
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const clean = cleanChatText(text);
  const left = CHAT_MAX_LEN - [...text].length;
  const sendText = () => { if (!clean) return; send({ t: 'chat', text: clean }); setText(''); };
  const togglePopups = () => { const on = !popups; setPopups(on); savePref(POPUPS_PREF, on ? 'on' : 'off'); };

  const place = side
    ? { left: 0, top: 0, bottom: 0, width: '52%', borderRadius: '0 16px 16px 0' }
    : desk
      ? { right: 16, top: 116, width: 360, maxHeight: 'min(560px, calc(100dvh - 140px))', borderRadius: 16 }
      : { left: 0, right: 0, top: 0, maxHeight: '45dvh', borderRadius: '0 0 16px 16px', margin: '0 auto', maxWidth: 640 };

  return (
    <div data-testid="friends-chat-panel" role="dialog" aria-label="Table chat"
      className="fixed z-[60] flex flex-col border shadow-2xl"
      style={{ ...place, background: 'rgba(20,20,24,0.97)', borderColor: 'rgba(255,255,255,0.1)', backdropFilter: 'blur(6px)' }}>
      <YourTurnStrip onBack={onClose} />
      <div className="flex items-center justify-between px-3 pt-3 pb-2">
        <p className="text-sm font-bold text-white">Table chat</p>
        <button data-testid="friends-chat-close" onClick={onClose} className="text-xs px-3 py-1.5 rounded-lg border" style={quiet}>Close</button>
      </div>

      <div ref={listRef} data-testid="friends-chat-log" className="flex-1 min-h-[72px] overflow-y-auto px-3 space-y-1.5" aria-live="polite">
        {lines.length === 0
          ? <p className="text-xs py-3 text-center" style={{ color: '#6b7280' }}>No messages yet. Say hi to the table.</p>
          : lines.map(l => <Line key={l.id} line={l} mySeat={mySeat} myName={myName} />)}
      </div>

      <div className="px-3 pt-2 pb-3 space-y-2 border-t" style={{ borderColor: 'rgba(255,255,255,0.06)' }}>
        {!canChat ? (
          <p data-testid="friends-chat-cant" className="text-xs" style={{ color: '#9ca3af' }}>Take a seat to chat.</p>
        ) : muted ? (
          <p data-testid="friends-chat-muted" className="text-xs" style={{ color: '#fca5a5' }}>{mutedText || 'The host muted you, so you can read the chat but not send messages.'}</p>
        ) : (
          <>
            {mySeat < 0 && <p data-testid="friends-chat-as-watcher" className="text-[11px]" style={{ color: '#9ca3af' }}>You’re watching: your messages say so.</p>}
            <div data-testid="friends-chat-quick" className="flex gap-1.5 overflow-x-auto pb-1" style={{ scrollbarWidth: 'none' }}>
              {QUICK_MESSAGES.map(q => (
                <button key={q.id} data-testid={`friends-chat-quick-${q.id}`} onClick={() => send({ t: 'chat', quick: q.id })}
                  className="shrink-0 rounded-full px-3 py-1.5 text-xs font-semibold border whitespace-nowrap"
                  style={{ color: '#fde68a', borderColor: 'rgba(240,165,0,0.4)', background: 'rgba(240,165,0,0.08)' }}>
                  {q.text}
                </button>
              ))}
              {/* Reactions share the quick messages' row, so the panel is no taller. */}
              {mySeat >= 0 && (
                <span data-testid="friends-emotes" role="group" aria-label="React at the table" className="shrink-0 flex items-center gap-1.5 pl-1.5 border-l" style={{ borderColor: 'rgba(255,255,255,0.14)' }}>
                  {EMOTES.map(e => (
                    <button key={e.id} type="button" data-testid={`friends-emote-${e.id}`} onClick={() => send({ t: 'emote', e: e.id })}
                      className="shrink-0 rounded-full px-3 py-1.5 text-xs font-bold border whitespace-nowrap"
                      style={{ color: '#e5e7eb', borderColor: 'rgba(255,255,255,0.18)', background: 'rgba(255,255,255,0.05)' }}>
                      {e.text}
                    </button>
                  ))}
                </span>
              )}
            </div>
            <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); sendText(); }}>
              <input data-testid="friends-chat-input" aria-label="Message to the table" value={text} maxLength={CHAT_MAX_LEN}
                onChange={e => setText(e.target.value)} placeholder="Type a message" enterKeyHint="send" autoComplete="off"
                className="flex-1 min-w-0 rounded-lg px-3 py-2 text-base" style={{ background: '#0b0b0e', border: '1px solid #2a2a33', color: '#fff' }} />
              <button data-testid="friends-chat-send" type="submit" disabled={!clean}
                className="px-4 rounded-lg text-sm font-bold disabled:opacity-40" style={{ background: '#e03030', color: '#fff' }}>
                Send
              </button>
            </form>
            {left <= 20 && <p data-testid="friends-chat-left" className="text-[10px] text-right" style={{ color: left <= 0 ? '#fca5a5' : '#9ca3af' }}>{Math.max(0, left)} characters left</p>}
          </>
        )}
        <label className="flex items-center gap-2 text-[11px]" style={{ color: '#9ca3af' }}>
          <input data-testid="friends-chat-popups" type="checkbox" checked={popups} onChange={togglePopups} />
          Show new messages over the table
        </label>
      </div>
    </div>
  );
}

// A new message from someone else, for a few seconds. Taps go through it.
export function ChatBubble({ line, below = false }) {
  if (!line) return null;
  return (
    <div data-testid="friends-chat-bubble" role="status" aria-live="polite"
      className="fixed left-1/2 -translate-x-1/2 z-50 px-3 py-1.5 rounded-2xl text-sm"
      style={{
        top: below ? 112 : 64, maxWidth: 320, pointerEvents: 'none', background: 'rgba(17,17,22,0.94)',
        border: `1px solid ${line.quick ? 'rgba(240,165,0,0.5)' : 'rgba(255,255,255,0.14)'}`, color: '#f3f4f6',
        display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden', overflowWrap: 'anywhere',
      }}>
      {line.note ? <span style={{ color: '#9ca3af' }}>{line.text}</span>
        : <><span className="font-bold" style={{ color: 'rgba(240,165,0,0.9)' }}>{line.name}: </span>{line.text}</>}
    </div>
  );
}

// ── Bubbles from the seats ───────────────────────────────────────────────────

// What a bubble must not cover, and how much each counts against a spot:
// cards and the action bar fully, chip counts a little.
const HARD = '[data-card], [data-testid="action-bar"], [data-testid="friends-chat-panel"]';
const SOFT = '[data-testid^="chip-bot-"], [data-testid="chip-player"], [data-testid="friends-pot"]';
// One bubble, drawn where SeatChatBubbles placed it (spot null: not placed, hidden).
function SeatBubble({ seat, line, spot, setRef }) {
  const tailStyle = !spot ? {} : spot.side === 'top' ? { left: spot.tail - 5, bottom: -5 }
    : spot.side === 'bottom' ? { left: spot.tail - 5, top: -5 }
      : spot.side === 'right' ? { top: spot.tail - 5, left: -5 } : { top: spot.tail - 5, right: -5 };
  const banner = spot?.side === 'banner';
  const edge = line.quick ? 'rgba(240,165,0,0.6)' : 'rgba(255,255,255,0.22)';
  return (
    <div ref={setRef} data-testid="friends-seat-bubble" data-seat={seat} data-placed={spot ? 'true' : 'false'} data-side={spot?.side}
      role="status" className="fixed z-[45] rounded-2xl px-2.5 py-1 text-xs"
      style={{
        left: spot ? spot.left : -9999, top: spot ? spot.top : -9999, pointerEvents: 'none',
        ...(banner ? { width: spot.w, maxHeight: spot.h, overflow: 'hidden' } : { maxWidth: 150, width: 'max-content' }),
        background: 'rgba(250,250,250,0.97)', color: '#111827', border: `1px solid ${edge}`, boxShadow: '0 4px 14px rgba(0,0,0,0.45)',
        visibility: spot ? 'visible' : 'hidden', animation: spot ? 'chat-pop 180ms ease-out both' : 'none',
      }}>
      <span style={{ display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden', overflowWrap: 'anywhere', lineHeight: '16px' }}>
 {banner && <b data-testid="friends-seat-bubble-name">{line.name}: </b>}{line.text}
      </span>
      {!banner && <span aria-hidden="true" style={{ position: 'absolute', width: 10, height: 10, transform: 'rotate(45deg)', background: 'rgba(250,250,250,0.97)', ...tailStyle }} />}
    </div>
  );
}

// bubbles: { [seat]: line }, each shown until it's replaced or times out.
// All the bubbles are placed together, in seat order, each clear of the ones
// placed before it, so two never land on each other while the table moves.
export function SeatChatBubbles({ bubbles, stamp }) {
  const els = useRef({});
  const [spots, setSpots] = useState({});
  const key = Object.entries(bubbles).map(([seat, l]) => `${seat}:${l.id}`).join(',');
  useLayoutEffect(() => {
    let frame = 0;
    const place = () => {
      const rects = (sel) => [...document.querySelectorAll(sel)].map(n => n.getBoundingClientRect()).filter(r => r.width && r.height);
      const hard = rects(HARD), soft = rects(SOFT);
      const header = document.querySelector('header')?.getBoundingClientRect().bottom || 0;
      const next = {};
      for (const seat of Object.keys(bubbles).map(Number).sort((a, b) => a - b)) {
        const el = els.current[seat];
        const anchor = document.querySelector(`[data-chat-anchor="${seat}"]`);
        if (!el || !anchor) continue;
        // Measured as a plain bubble (a banner has its own fixed size).
        if (el.dataset.side !== 'banner') { el.dataset.w = el.offsetWidth; el.dataset.h = el.offsetHeight; }
        const seatEl = document.querySelector(`[data-testid="friends-seat-${seat}"]`);
        const spot = placeBubble(anchor.getBoundingClientRect(), Number(el.dataset.w), Number(el.dataset.h), {
          vw: window.innerWidth, vh: window.innerHeight, minTop: header, hard, soft,
          seat: seatEl ? seatEl.getBoundingClientRect() : null,
        });
        // Nowhere clear: no bubble (the message is still in the chat and on the Chat count).
        if (!spot || spot.hardHit > 0) continue;
        next[seat] = spot;
        hard.push({ left: spot.left, top: spot.top, right: spot.left + spot.w, bottom: spot.top + spot.h });
      }
      setSpots(prev => (JSON.stringify(prev) === JSON.stringify(next) ? prev : next));
    };
    place();
    const again = () => { cancelAnimationFrame(frame); frame = requestAnimationFrame(place); };
    window.addEventListener('resize', again);
    window.addEventListener('scroll', again, true);
    // The table moves under them (cards dealt, a seat filled, the chat closed): look again now and then.
    const t = setInterval(again, 300);
    return () => { cancelAnimationFrame(frame); clearInterval(t); window.removeEventListener('resize', again); window.removeEventListener('scroll', again, true); };
  }, [key, stamp]); // eslint-disable-line react-hooks/exhaustive-deps
  return Object.entries(bubbles).map(([seat, line]) => (
    <SeatBubble key={`${seat}-${line.id}`} seat={Number(seat)} line={line} spot={spots[seat] || null}
      setRef={(n) => { if (n) els.current[seat] = n; else delete els.current[seat]; }} />
  ));
}
