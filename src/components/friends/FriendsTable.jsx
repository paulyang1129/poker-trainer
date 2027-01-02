// Play with friends: host a table, share a code or link, friends take seats.
// A server runs the game (engine/friendServer.js, through tableSession.js and
// platform/friendServerNet.js): this screen only shows the view it gets (your
// own cards and what's public) and sends button presses. Nobody's browser holds
// the deck, so a refresh, the host's included, just picks the table up again.
import { useEffect, useMemo, useRef, useState } from 'react';
import PlayerCard from './PlayerCard';
import { cleanLook } from '../../engine/cosmetics';
import { SeatAvatar, PLAYER_AVATARS } from '../shared/PlayerAvatars';
import ActionButtons from '../shared/ActionButtons';
import RaiseMenu from '../shared/RaiseMenu';
import PreActionButtons from '../shared/PreActionButtons';
import RebuyDialog from './RebuyDialog';
import LeaveConfirm from '../shared/LeaveConfirm';
import HostPanel from './HostPanel';
import FriendsFelt from './FriendsFelt';
import { ChatButton, ChatPanel, ChatBubble, SeatChatBubbles, unreadCount, chatPopupsOn, CHAT_BUBBLE_MS } from './TableChat';
import { mergeChat, emoteById, EMOTE_MS, visibleChat } from '../../engine/tableChat';
import { UPDATE_MSG } from '../../engine/protocol.js';
import { preActionMove, closeNeedsConfirm } from './friendSession';
import { queuedCallStale } from './preActionStale';
import { TableSession } from './tableSession';
import { cleanTableCode, isTableCode } from '../../platform/friendNet';
import { pickServerNet, roundTrips } from '../../platform/friendServerNet';
import {
  fmtChips, cleanStartingStack, blindsForStack, FRIEND_DEFAULT_STACK, FRIEND_MIN_STACK_BB, FRIEND_MAX_STACK, FRIEND_MAX_SEATS,
  friendCallCost,
} from '../../engine/friendTable';
import { BIG_BLIND, fmt } from '../../engine/constants';
import { loadPref, savePref, loadTabPref, saveTabPref, recordPlayerHand, recordResultHand, loadResume, saveResume, loadHiddenChat, saveHiddenChat } from '../../platform/storage';
import { resumeOn } from '../../ui/automation';
import { friendsHandSummary } from '../../engine/playerStats.js';
import { setTableBB } from '../../ui/tableMoney';
import InviteSheet from './InviteSheet';
import TableHandsSheet from './TableHandsSheet';
import { setYourTurn, crossedWarning } from '../../ui/yourTurn';
import useSettings from '../shared/useSettings';
import { yourTurnCue } from '../../ui/sound';
import { friendHandRecord, addFriendHand, normalizeFriendHands, friendToRecord } from '../../engine/friendHands';
import Card from '../shared/Card';
import { isNativeApp } from '../../platform/native';
import { publicInviteLink } from '../../platform/appLinks';
import { askForTurnAlerts } from '../../platform/push';

// Same blinds as the Bots table (500/1,000), so a 100,000 stack is 100 big blinds there and here.
const MIN_STACK = FRIEND_MIN_STACK_BB * BIG_BLIND;

// What the host typed in the stack box: digits only, shown with commas.
const stackDigits = (raw) => String(raw ?? '').replace(/\D/g, '').replace(/^0+/, '').slice(0, 9);

// The note this browser tab keeps of the table you're at, and how long a reload
// keeps knocking to get back in.
const RESUME_KEY = 'friends';
const REJOIN_MS = 10_000;

// Who you are at a table, kept so a reload puts you back in your seat. With
// ?net=local every tab is its own player, so the id lives in the tab instead.
function playerId() {
  const perTab = pickServerNet()?.name === 'local';
  // ?player=NAME fixes the id, so one browser can hold several players (testing).
  // Only with ?net=local or in development: the id is what proves who you are to
  // the real server, so a link that set it would let its sender play as you.
  const fixed = (perTab || import.meta.env?.DEV) ? new URLSearchParams(window.location.search).get('player') : null;
  const fixedName = fixed ? fixed.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 32) : '';
  if (fixedName) return `p-${fixedName}`;
  const key = 'poker-trainer-friends-id';
  let id = perTab ? loadTabPref(key) : loadPref(key);
  if (!id) {
    // Your id is what proves it's you when you come back to a seat, so it's hard to guess.
    const rnd = globalThis.crypto?.getRandomValues
      ? [...crypto.getRandomValues(new Uint8Array(12))].map(b => b.toString(16).padStart(2, '0')).join('')
      : Math.random().toString(36).slice(2, 12) + Math.random().toString(36).slice(2, 12);
    id = `p-${Date.now().toString(36)}-${rnd}`;
    (perTab ? saveTabPref : savePref)(key, id);
  }
  return id;
}

// In the app the page is https://localhost, so the link is the public site's
// (platform/appLinks.js), which opens the app where it's installed.
function inviteLink(code) {
  if (isNativeApp()) return publicInviteLink(code);
  const url = new URL(window.location.href);
  url.search = '';
  url.hash = '';
  url.searchParams.set('table', code);
  if (new URLSearchParams(window.location.search).get('net') === 'local') url.searchParams.set('net', 'local');
  return url.toString();
}

// A countdown that ticks locally from the milliseconds the host sent.
function useCountdown(msLeft, stamp) {
  const [, tick] = useState(0);
  const deadline = useMemo(() => (msLeft ? Date.now() + msLeft : 0), [msLeft, stamp]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!deadline) return;
    const id = setInterval(() => tick(t => t + 1), 250);
    return () => clearInterval(id);
  }, [deadline]);
  return deadline ? Math.max(0, Math.ceil((deadline - Date.now()) / 1000)) : 0;
}

export default function FriendsTable({ playerName = '', playerAvatar = 'fox', playerLook = null, onHandActiveChange, onOpenShop = null, onPlayerName = null, onPlayerAvatar = null }) {
  const [phase, setPhase] = useState('lobby');       // lobby | connecting | table | closed
  // What you typed in the lobby comes back after a reload.
  const [lobby0] = useState(() => (resumeOn() ? loadResume('friends-lobby') : null) || {});
  const [name, setName] = useState(() => (typeof lobby0.name === 'string' && lobby0.name ? lobby0.name : playerName || ''));
  const [joinCode, setJoinCode] = useState(() => {
    if (typeof window === 'undefined') return '';
    return cleanTableCode(new URLSearchParams(window.location.search).get('table'))
      || (typeof lobby0.joinCode === 'string' ? cleanTableCode(lobby0.joinCode) : '');
  });
  const [invited] = useState(() => typeof window !== 'undefined' && isTableCode(cleanTableCode(new URLSearchParams(window.location.search).get('table'))));
  const [joinError, setJoinError] = useState('');
  const [stackText, setStackText] = useState(() => (typeof lobby0.stackText === 'string' && lobby0.stackText ? lobby0.stackText : String(FRIEND_DEFAULT_STACK)));
  useEffect(() => { saveResume('friends-lobby', { name, joinCode, stackText }); }, [name, joinCode, stackText]);
  const [view, setView] = useState(null);
  // Settings → Amounts in big blinds counts this table's big blind.
  useEffect(() => { setTableBB('friends', view?.settings?.bigBlind || 0); }, [view?.settings?.bigBlind]);
  // The app asks once, at your first seat, whether to alert you when it's your turn (platform/push.js).
  const seated = (view?.mySeat ?? -1) >= 0;
  useEffect(() => { if (seated) askForTurnAlerts(); }, [seated]);
  const [meta, setMeta] = useState(null);
  const [stamp, setStamp] = useState(0);
  const [toast, setToast] = useState('');
  const [note, setNote] = useState('');
  const [closedMsg, setClosedMsg] = useState('');
  const [copied, setCopied] = useState(false);
  // The table's chat as this screen has seen it.
  const [chat, setChat] = useState([]);
  const sessionRef = useRef(null);
  const lastCodeRef = useRef('');

  useEffect(() => { if (playerName && !name) setName(playerName); }, [playerName]); // eslint-disable-line react-hooks/exhaustive-deps

  const toastTimer = useRef(null);
  const showError = (msg) => { setToast(msg); clearTimeout(toastTimer.current); toastTimer.current = setTimeout(() => setToast(''), 3500); };
  // News for everyone at the table (someone added chips), shown like the error toast but calm.
  const noteTimer = useRef(null);
  const showNote = (msg) => { setNote(msg); clearTimeout(noteTimer.current); noteTimer.current = setTimeout(() => setNote(''), 3500); };

  // Views can still arrive for a moment after you leave; only the current session's count.
  const onView = (v, m) => {
    if (!sessionRef.current) return;
    setView(v); setMeta(m); setStamp(s => s + 1); setPhase('table');
  };

  const me = () => ({ playerId: playerId(), name: (name.trim() || 'Player').slice(0, 16), avatar: playerAvatar, look: cleanLook(playerLook) });
  // Put on or took off an item while at a table: everyone sees it with the
  // next view, and a later reconnect or takeover carries the new look.
  const lookKey = JSON.stringify(cleanLook(playerLook));
  useEffect(() => {
    const s = sessionRef.current;
    if (!s) return;
    const look = cleanLook(playerLook);
    if (s.me) s.me = { ...s.me, look };
    send({ t: 'look', look });
  }, [lookKey]); // eslint-disable-line react-hooks/exhaustive-deps

  // A closed table can't be joined again, so its code leaves the Join box.
  const forgetCode = (code) => { if (code) setJoinCode(c => (c === code ? '' : c)); };
  const onClosed = (msg) => { sessionRef.current = null; forgetCode(lastCodeRef.current); setClosedMsg(msg); setPhase('closed'); };
  const onChat = (lines) => { if (sessionRef.current) setChat(c => mergeChat(c, lines)); };
  // A reaction from a seat (emote): shown by that seat for a moment.
  const [emote, setEmote] = useState(null);
  const onEmote = (e) => { if (sessionRef.current && e && Number.isInteger(e.seat)) setEmote({ ...e, id: `e-${e.seat}-${e.at}-${e.e}` }); };
  const hooks = { onView, onError: showError, onNote: showNote, onClosed, onChat, onEmote };
  const newSession = () => new TableSession({ net: pickServerNet(), me: me(), ...hooks });

  const host = async () => {
    setJoinError('');
    setPhase('connecting');
    setChat([]);
    const s = newSession();
    sessionRef.current = s;
    try {
      // The server seats you at seat 0. (e2e tests' quicker bots: platform/friendServerNet.js, ?net=local only.)
      const code = await s.open({ startingStack: cleanStartingStack(stackText, BIG_BLIND) });
      lastCodeRef.current = code;
    } catch (e) {
      sessionRef.current = null;
      setPhase('lobby');
      showError(e.message || 'Could not open a table.');
      // An old copy of the app: the lobby keeps saying so (not just for a moment).
      if (e.message === UPDATE_MSG) setJoinError(UPDATE_MSG);
    }
  };

  const join = async (codeArg) => {
    const code = cleanTableCode(codeArg ?? joinCode);
    setJoinError('');
    if (!isTableCode(code)) { showError('Table codes are 5 letters and numbers.'); setJoinError('Table codes are 5 letters and numbers.'); return; }
    setPhase('connecting');
    setChat([]);
    const s = newSession();
    sessionRef.current = s;
    try {
      await s.join(code);
      lastCodeRef.current = code;
    } catch (e) {
      sessionRef.current = null;
      setPhase('lobby');
      showError(e.message || 'Could not join that table.');
      setJoinError(e.message || 'Could not join that table.');
    }
  };

  // keepGoing: the host leaves and the table carries on with the others: the
  // next person there becomes the host (the old host can come back to the seat
  // by the code, as a player). Otherwise the host's Leave closes the table, and
  // anyone else's gives up their seat.
  const leave = (keepGoing = false) => {
    const s = sessionRef.current;
    if (s?.isHost) { if (keepGoing === true) s.handOff(); else { s.close(); forgetCode(lastCodeRef.current); } }
    else s?.leaveSeat();
    sessionRef.current = null;
    setView(null); setMeta(null); setChat([]);
    setPhase('lobby');
    const url = new URL(window.location.href);
    if (url.searchParams.has('table')) { url.searchParams.delete('table'); window.history.replaceState(null, '', url); }
  };

  // This screen going away (another tab of the app): a guest gives up the seat
  // as before; the host's table stays open on the server.
  useEffect(() => () => { const s = sessionRef.current; if (s?.isHost) s.detach(); else s?.leaveSeat(); }, []);

  // A reload puts you back at the table you were at, host or not: the table is
  // on the server, the hand being played included, so this browser tab notes
  // the code and asks for it again.
  const mySeatNow = phase === 'table' && view && view.mySeat >= 0 ? view.seats[view.mySeat] : null;
  const mePlaying = !!mySeatNow && !mySeatNow.sittingOut && !mySeatNow.away;
  useEffect(() => {
    if (phase === 'table' && meta?.code) saveResume(RESUME_KEY, { code: meta.code, playing: mePlaying });
    else if (phase !== 'connecting') saveResume(RESUME_KEY, null);
  }, [phase, meta?.code, mePlaying, stamp]); // eslint-disable-line react-hooks/exhaustive-deps
  // A tab that was gone a while gets sat out; a reload isn't you stepping away,
  // so if you were playing you're dealt in again as soon as the table has you back.
  const backRef = useRef(false);
  useEffect(() => {
    if (!backRef.current || phase !== 'table' || !view || view.mySeat < 0) return;
    backRef.current = false;
    const seat = view.seats[view.mySeat];
    if (seat && (seat.sittingOut || seat.away)) send({ t: 'back' });
  }, [phase, view]); // eslint-disable-line react-hooks/exhaustive-deps
  // (An invite link to another table wins; the link you came in by is the same table.)
  const [resumeNote] = useState(() => {
    const r = resumeOn() ? loadResume(RESUME_KEY) : null;
    return r && (!invited || r.code === joinCode) ? r : null;
  });
  useEffect(() => {
    const r = resumeNote;
    if (!r || !isTableCode(r.code)) return;
    // Started just after mounting: React's development double mount runs this
    // twice in a row, and only the second run may knock.
    let cancelled = false;
    const timer = setTimeout(async () => {
      const code = r.code;
      backRef.current = !!r.playing;
      setJoinCode(code);
      setPhase('connecting');
      setChat([]);
      // A dropped connection (a phone waking up) can take a moment to come back.
      const until = Date.now() + REJOIN_MS;
      let failed = null;
      while (!cancelled) {
        const s = newSession();
        sessionRef.current = s;
        try { await s.join(code); lastCodeRef.current = code; return; } catch (e) {
          if (sessionRef.current === s) sessionRef.current = null;
          failed = e;
          if (e?.kind === 'closed') break;
        }
        if (Date.now() >= until) break;
        await new Promise(ok => setTimeout(ok, 800));
      }
      if (cancelled) return;
      setPhase('lobby');
      // The table's own word when it said no (closed, or you were removed);
      // otherwise it couldn't be reached, and the code stays in the box to try again.
      showError(failed?.kind === 'closed' ? (failed.message || 'That table has closed.') : 'Could not reach the table. Try again.');
    }, 0);
    return () => { cancelled = true; clearTimeout(timer); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const send = (m) => { sessionRef.current?.send(m); };

  // dealtIn: the hand's record at your seat is yours (not whoever sat there before you).
  const myHandLive = !!view?.hand?.dealtIn && !view.hand.result && !view.hand.players[view.mySeat].folded;
  useEffect(() => { onHandActiveChange?.(myHandLive); }, [myHandLive]); // eslint-disable-line react-hooks/exhaustive-deps

  const copyCode = async () => {
    try {
      await navigator.clipboard.writeText(meta.code);
      setCopied('code'); setTimeout(() => setCopied(false), 2000);
    } catch {
      showError(`Couldn't copy. The code is ${meta.code}.`);
    }
  };

  // Table hands (engine/friendHands.js): each finished hand this tab sees, kept
  // for the tab (a reload keeps them) per table code.
  const handsKey = meta?.code ? `poker-friends-hands-${meta.code}` : null;
  const [tableHands, setTableHands] = useState([]);
  const [handsOpen, setHandsOpen] = useState(false);
  useEffect(() => {
    if (!handsKey) { setTableHands([]); return; }
    try { setTableHands(normalizeFriendHands(JSON.parse(loadTabPref(handsKey, '[]')))); } catch { setTableHands([]); }
  }, [handsKey]);
  useEffect(() => {
    if (!handsKey || !view?.hand?.result || view.hand.runout) return;
    const rec = friendHandRecord(view, view.mySeat ?? -1);
    if (!rec) return;
    setTableHands(prev => {
      if (prev.some(r => r.num === rec.num)) return prev;
      const next = addFriendHand(prev, rec);
      saveTabPref(handsKey, JSON.stringify(next));
      return next;
    });
  }, [view, handsKey]);

  // Invite: a sheet with the link, a QR code, Copy and Share.
  const [inviteOpen, setInviteOpen] = useState(false);
  const share = () => setInviteOpen(true);
  // Invite and Table hands close by themselves when your turn starts, so the
  // turn clock never runs out under them.
  const myTurnNow = !!view?.legal && !!view?.hand && !view.hand.result;
  useEffect(() => { if (myTurnNow) { setInviteOpen(false); setHandsOpen(false); } }, [myTurnNow]);

  return (
    <div data-testid="friends-screen" className="space-y-3">
      {toast && (
        <div role="alert" data-testid="friends-toast" className="fixed left-1/2 -translate-x-1/2 z-50 px-3 py-2 rounded-lg text-sm font-semibold"
          style={{ top: 64, background: '#3b0d0d', border: '1px solid #7f1d1d', color: '#fecaca', maxWidth: 340 }}>
          {toast}
        </div>
      )}
      {note && !toast && (
        <div role="status" data-testid="friends-note" className="fixed left-1/2 -translate-x-1/2 z-50 px-3 py-2 rounded-lg text-sm font-semibold"
          style={{ top: 64, background: '#0f2a1c', border: '1px solid #166534', color: '#bbf7d0', maxWidth: 340 }}>
          {note}
        </div>
      )}

      {phase === 'lobby' && (
        <Lobby {...{ name, setName, joinCode, setJoinCode, invited, stackText, setStackText, host, join, playerAvatar, playerLook, joinError, onPlayerName, onPlayerAvatar }} />
      )}

      {phase === 'connecting' && (
        <div className="text-center py-16 text-sm" style={{ color: '#9ca3af' }} data-testid="friends-connecting">
          Connecting…
        </div>
      )}

      {phase === 'closed' && (
        <div className="text-center py-12 space-y-4" data-testid="friends-closed">
          <p className="text-sm" style={{ color: '#e5e7eb' }}>{closedMsg}</p>
          <div className="flex gap-2 justify-center">
            {closedMsg.startsWith('Lost') && (
              <button className="px-4 py-2 rounded-full font-semibold text-sm" style={{ background: '#e0312b' }}
                onClick={() => join(lastCodeRef.current)}>Rejoin</button>
            )}
            <button className="px-4 py-2 rounded-lg font-semibold text-sm" style={{ background: '#1f2937' }} onClick={leave}>Back</button>
          </div>
        </div>
      )}

      {inviteOpen && phase === 'table' && meta && (
        <InviteSheet code={meta.code} link={inviteLink(meta.code)} settings={view?.settings} onClose={() => setInviteOpen(false)} />
      )}

      {handsOpen && phase === 'table' && (
        <TableHandsSheet hands={tableHands} onClose={() => setHandsOpen(false)} />
      )}

      {phase === 'table' && view && meta && (
        <TableScreen {...{ view, meta, stamp, send, leave, share, copyCode, copied, showNote, chat, onOpenShop }} noteUp={!!(toast || note)}
          onHands={() => setHandsOpen(true)} emote={emote} myName={name}
          report={(seat) => sessionRef.current?.report(seat) ?? Promise.resolve({ ok: false, msg: 'You left the table.' })}
          deal={() => sessionRef.current?.deal?.()} pause={() => sessionRef.current?.pause?.()} />
      )}
    </div>
  );
}

// ── Lobby ────────────────────────────────────────────────────────────────────

function Lobby({ name, setName, joinCode, setJoinCode, invited, stackText, setStackText, host, join, playerAvatar, playerLook, joinError = '', onPlayerName = null, onPlayerAvatar = null }) {
  const panel = { background: 'var(--lobby-panel)', border: '1px solid var(--lobby-line)' };
  const input = { background: '#111113', border: '1px solid var(--lobby-line)', color: '#fff' };
  const ready = !!pickServerNet();
  const [hostOpen, setHostOpen] = useState(false);
  // An invite link checks the table first: a closed or unknown table says so
  // before asking for a name (server op 'peek').
  const [inviteGone, setInviteGone] = useState('');
  useEffect(() => {
    if (!invited || !isTableCode(joinCode)) return undefined;
    let live = true;
    const net = pickServerNet();
    net?.call({ op: 'peek', code: joinCode, playerId: playerId() })
      .then(r => {
        if (live && r?.t === 'closed') setInviteGone(r.msg || 'That table has closed.');
        else if (live && r?.t === 'upgrade') setInviteGone(UPDATE_MSG);
      })
      .catch(() => { /* can't tell: the invite stays and Join says why */ });
    return () => { live = false; };
  }, [invited]); // eslint-disable-line react-hooks/exhaustive-deps
  // The name typed here is your profile name too.
  const typeName = (v) => { setName(v); onPlayerName?.(v.slice(0, 16)); };
  const nameRow = (
    <label className="flex items-center gap-3 pt-1">
      <SeatAvatar avatarId={playerAvatar} size={36} look={playerLook} showTable={false} />
      <input data-testid="friends-name" aria-label="Your name at the table" value={name} maxLength={16}
        onChange={e => typeName(e.target.value)} placeholder="Your name"
        className="flex-1 min-w-0 rounded-lg px-3 py-2" style={input} />
    </label>
  );
  const joinBlock = (
    <section className="rounded-xl p-5 space-y-3" style={panel}>
      <h2 className="text-[18px] font-medium">Join a table</h2>
      <div className="flex gap-2">
        <input data-testid="friends-join-code" aria-label="Table code" value={joinCode} maxLength={5}
          onChange={e => setJoinCode(cleanTableCode(e.target.value))}
          onKeyDown={e => { if (e.key === 'Enter') join(); }}
          placeholder="CODE" autoCapitalize="characters" autoComplete="off" spellCheck={false}
          className="flex-1 min-w-0 rounded-lg px-3 py-2 text-lg font-bold tracking-[0.3em] uppercase" style={input} />
        <button data-testid="friends-join-btn" onClick={() => join()} disabled={!ready}
          className="px-5 rounded-full font-semibold" style={{ background: ready && isTableCode(joinCode) ? '#e0312b' : '#2a2a33' }}>
          Join
        </button>
      </div>
      {joinError && <p data-testid="friends-join-error" role="alert" className="text-sm" style={{ color: '#fca5a5' }}>{joinError}</p>}
    </section>
  );
  const hostBlock = (
    <section className="rounded-xl p-5 space-y-3" style={panel}>
      <h2 className="text-[18px] font-medium">Host a table</h2>
      <StackField stackText={stackText} setStackText={setStackText} input={input} />
      <button data-testid="friends-host-btn" onClick={host} disabled={!ready} className="w-full rounded-full py-3 font-bold" style={{ background: ready ? '#e0312b' : '#2a2a33' }}>
        Host a table
      </button>
    </section>
  );
  const notReady = !ready && (
    <p data-testid="friends-not-ready" className="rounded-xl px-3 py-2 text-sm" style={{ background: '#2a2110', border: '1px solid #5c4515', color: '#fde68a' }}>
      Play with friends isn’t switched on for this site yet: it needs its Supabase settings.
    </p>
  );

  // From an invite link: only the invite at first (your name, your avatar,
  // Join table). Hosting your own table folds away underneath.
  if (invited) {
    return (
      <div data-testid="friends-lobby" className="space-y-3 desk-narrow">
        <section data-testid="friends-invite-card" className="rounded-xl p-5 space-y-3" style={panel}>
          <h1 className="lobby-title">You're invited to table {joinCode}</h1>
          {inviteGone ? (
            <p data-testid="friends-invite-gone" role="alert" className="text-sm" style={{ color: '#fca5a5' }}>{inviteGone} You can host a table of your own below.</p>
          ) : (<>
          <p className="text-sm" style={{ color: '#9ca3af' }}>A private table with play chips. Pick a name and an avatar, then join to watch and take a seat.</p>
          {nameRow}
          <div role="radiogroup" aria-label="Your avatar" className="grid gap-1" style={{ gridTemplateColumns: `repeat(${PLAYER_AVATARS.length}, minmax(0, 1fr))` }}>
            {PLAYER_AVATARS.map(av => (
              <button key={av.id} type="button" role="radio" aria-checked={playerAvatar === av.id} aria-label={av.name}
                data-testid={`friends-avatar-${av.id}`} onClick={() => onPlayerAvatar?.(av.id)}
                className="flex justify-center" style={{ minHeight: 40 }}>
                <SeatAvatar avatarId={av.id} size={32} selected={playerAvatar === av.id} />
              </button>
            ))}
          </div>
          <button data-testid="friends-join-btn" onClick={() => join()} disabled={!ready}
            className="w-full rounded-full py-3 font-bold" style={{ background: ready ? '#e0312b' : '#2a2a33' }}>
            Join table
          </button>
          {joinError && <p data-testid="friends-join-error" role="alert" className="text-sm" style={{ color: '#fca5a5' }}>{joinError}</p>}
          </>)}
        </section>
        {notReady}
        <button type="button" data-testid="friends-host-toggle" aria-expanded={hostOpen} onClick={() => setHostOpen(o => !o)}
          className="text-sm underline px-1" style={{ color: 'var(--lobby-muted)', minHeight: 32 }}>
          Or host your own table
        </button>
        {hostOpen && hostBlock}
      </div>
    );
  }

  return (
    <div data-testid="friends-lobby" className="space-y-3 desk-narrow">
      <section className="rounded-xl p-5 space-y-2" style={panel}>
        <h1 className="lobby-title">Play with friends</h1>
        <p className="text-sm" style={{ color: '#9ca3af' }}>
          Host a table and we'll make a code for you to share. Up to {FRIEND_MAX_SEATS} players, play chips only.
          At your table you can fill empty seats with bots.
        </p>
        {nameRow}
      </section>
      {notReady}
      {/* On a computer, hosting and joining sit side by side. */}
      <div className="space-y-3 desk-cols">
        {hostBlock}
        {joinBlock}
      </div>
    </div>
  );
}

// The host's starting stack: any whole number of chips, the same for every player.
function StackField({ stackText, setStackText, input }) {
  const digits = stackDigits(stackText);
  const stack = cleanStartingStack(digits, BIG_BLIND);
  const n = Number(digits);
  const note = !digits ? `Empty: everyone starts with ${fmtChips(FRIEND_DEFAULT_STACK)}.`
    : n < MIN_STACK ? `The smallest stack is ${fmtChips(MIN_STACK)}, so everyone starts with that.`
      : n > FRIEND_MAX_STACK ? `The largest stack is ${fmtChips(FRIEND_MAX_STACK)}.`
        : `Everyone at the table starts with ${fmtChips(stack)}. Blinds ${fmtChips(blindsForStack(stack).smallBlind)}/${fmtChips(blindsForStack(stack).bigBlind)}.`;
  return (
    <label className="block">
      <span className="block text-xs mb-1.5" style={{ color: '#9ca3af' }}>Starting stack for every player</span>
      <input data-testid="friends-stack" aria-label="Starting stack for every player" inputMode="numeric" autoComplete="off"
        value={digits ? fmtChips(n) : ''} placeholder={fmtChips(FRIEND_DEFAULT_STACK)}
        onChange={e => setStackText(stackDigits(e.target.value))}
        className="w-full rounded-lg px-3 py-2 text-lg font-bold tabular-nums" style={input} />
      <span data-testid="friends-stack-note" className="block text-xs mt-1.5" style={{ color: n && (n < MIN_STACK || n > FRIEND_MAX_STACK) ? '#fca5a5' : '#9ca3af' }}>
        {note}
      </span>
    </label>
  );
}

// ── The table ────────────────────────────────────────────────────────────────

// ?rtt=1: how long requests to the table's server take there and back (for checking play speed).
const showTrips = typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('rtt') === '1';
function TripTimes() {
  const t = [...roundTrips].slice(-40).sort((a, b) => a - b);
  if (!t.length) return null;
  const at = (q) => t[Math.min(t.length - 1, Math.floor(q * t.length))];
  return (
    <span data-testid="friends-rtt" className="block text-[10px] leading-4 text-gray-400 whitespace-nowrap">
      Server {roundTrips[roundTrips.length - 1]}ms · median {at(0.5)}ms · slowest {t[t.length - 1]}ms · {roundTrips.length} calls
    </span>
  );
}

function TableScreen({ view, meta, stamp, send, leave, share, copyCode, copied, deal, pause, showNote, chat: allChat = [], noteUp = false, onOpenShop = null, onHands = null, emote = null, myName = '', report = null }) {
  const [raising, setRaising] = useState(false);
  // A move picked while it isn't your turn ('fold' | 'checkCall' | 'raise'),
  // played when your turn comes, as on the Bots table. It only counts for the
  // betting round it was picked in.
  const [preAction, setPreAction] = useState(null); // { id, callCost, tableBet, key }
  const [rebuyOpen, setRebuyOpen] = useState(false);
  // The open seat you tapped: pick your buy-in before you sit. Someone coming
  // back to the table sits straight down with the stack they left with.
  const [sitSeat, setSitSeat] = useState(-1);
  const onSit = (seat) => (view.myBanked != null ? send({ t: 'sit', seat }) : setSitSeat(seat));
  useEffect(() => { if (view.mySeat >= 0 || (sitSeat >= 0 && view.seats[sitSeat])) setSitSeat(-1); }, [view.mySeat, sitSeat >= 0 && !!view.seats[sitSeat]]); // eslint-disable-line react-hooks/exhaustive-deps
  // Host controls: null when closed, else the seat to open on (-1 = none).
  const [hostPanel, setHostPanel] = useState(null);
  // The host is moving this seat's player: the empty seats on the felt say
  // "Move here" until one is tapped (or Cancel).
  // movingSid: who sat there when the host picked them (a newcomer in that seat ends it).
  const [moving, setMoving] = useState(null);
  const [movingSid, setMovingSid] = useState(null);
  const movingWho = moving == null ? null : view.seats[moving] ? `sid:${view.seats[moving].sid ?? ''}` : 'empty';
  useEffect(() => { if (moving != null && movingWho !== `sid:${movingSid ?? ''}`) setMoving(null); }, [moving, movingWho]); // eslint-disable-line react-hooks/exhaustive-deps
  // Someone's seat you tapped (not the host): their card.
  const [cardSeat, setCardSeat] = useState(null);
  // The host's Close table asks first while it would end a game: a hand is
  // being played, or other people are sitting at the table.
  const [confirmClose, setConfirmClose] = useState(false);
  // Watching after you join: a one-time note with the table's blinds, stacks
  // and turn time, and how to sit (once per table in this browser tab).
  const watchKey = `poker-trainer-watch-note-${meta.code}`;
  const [watchNote, setWatchNote] = useState(() => view.mySeat < 0 && !meta.isHost && !loadTabPref(watchKey));
  const hideWatchNote = () => { setWatchNote(false); saveTabPref(watchKey, '1'); };
  useEffect(() => { if (view.mySeat >= 0 && watchNote) hideWatchNote(); }, [view.mySeat]); // eslint-disable-line react-hooks/exhaustive-deps
  const h = view.hand;
  const turnSecs = useCountdown(h && !h.result ? meta.turnMsLeft : 0, stamp);
  const nextSecs = useCountdown(meta.nextHandMsLeft, stamp);
  const seated = view.seats.filter(Boolean).length;
  const bots = view.seats.filter(s => s?.bot).length;
  // The next empty seat that isn't kept free for a player moving there after this hand.
  const openSeat = (() => {
    const n = view.seats.length, from = Math.max(0, view.mySeat);
    const saved = view.seats.map(x => x?.movingTo).filter(x => x != null);
    for (let k = 1; k <= n; k++) { const i = (from + k) % n; if (!view.seats[i] && !saved.includes(i)) return i; }
    return -1;
  })();
  const me = view.mySeat >= 0 ? view.seats[view.mySeat] : null;
  // Only your own record: a seat you took after the hand ended still holds the
  // last player's (it mustn't count in your stats or show as your hand).
  const myPlayer = h?.dealtIn ? h.players[view.mySeat] : null;
  const nameAt = (s) => view.seats[s]?.name || 'A player';
  const legal = view.legal;

  // Your run it twice choice (Settings) goes to the table, so an all-in runs
  // once when you picked Once (engine/friendTable.js setRunPref).
  const runPref = useSettings().runItTwice !== 'once';
  useEffect(() => {
    if (meta.server && view.mySeat >= 0 && view.myRunTwice !== undefined && view.myRunTwice !== runPref) send({ t: 'runPref', twice: runPref });
  }, [runPref, view.mySeat, view.myRunTwice]); // eslint-disable-line react-hooks/exhaustive-deps

  // ── Your turn under sheets (ui/yourTurn.js): every sheet shows how long you
  // have left, and at 5 seconds the your-turn sound plays again (and a buzz).
  const myTurnLive = !!legal && !!h && !h.result && !h.runout && turnSecs > 0;
  useEffect(() => {
    setYourTurn(myTurnLive ? { secs: turnSecs, inBank: !!meta.inBank, tab: 'friends' } : null);
  }, [myTurnLive, turnSecs, meta.inBank]);
  useEffect(() => () => setYourTurn(null), []);
  const lastSecs = useRef(null);
  useEffect(() => {
    if (myTurnLive && crossedWarning(lastSecs.current, turnSecs)) yourTurnCue();
    lastSecs.current = myTurnLive ? turnSecs : null;
  }, [myTurnLive, turnSecs]);

  // ── Chat ──
  // Players whose messages you hid (their card's "Hide this player's messages"):
  // per-table keys, kept on this device for this table. Their lines and bubbles
  // leave this screen only; the table's notes stay.
  const [hidden, setHidden] = useState(() => new Set(loadHiddenChat(meta.code)));
  const chat = useMemo(() => visibleChat(allChat, hidden), [allChat, hidden]);
  const seatKey = (seat) => meta.seatKeys?.[seat] || null;
  const toggleHide = (seat) => {
    const key = seatKey(seat);
    if (!key) return;
    setHidden(h => {
      const next = new Set(h);
      if (next.has(key)) next.delete(key); else next.add(key);
      saveHiddenChat(meta.code, [...next]);
      return next;
    });
    // A bubble from them already on screen goes at once.
    setSeatBubbles(b => (b[seat] ? (({ [seat]: _, ...rest }) => rest)(b) : b));
  };
  const [chatOpen, setChatOpen] = useState(false);
  const [seenId, setSeenId] = useState(null);   // the last line you've had on screen with the panel open
  const lastLine = chat[chat.length - 1];
  useEffect(() => { if (chatOpen && lastLine) setSeenId(lastLine.id); }, [chatOpen, lastLine?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const unread = chatOpen ? 0 : unreadCount(chat, seenId, view.mySeat, myName);
  // A new message pops up in a bubble from the sender's avatar at the table
  // (yours too) for a few seconds; the table's own notes, and a message from a
  // seat that isn't on screen, show over the table bar instead while the panel
  // is closed. Not the backlog you get when you join.
  const [bubble, setBubble] = useState(null);
  const [seatBubbles, setSeatBubbles] = useState({});   // seat → line
  const bubbleFrom = useRef(undefined);
  useEffect(() => {
    const prevId = bubbleFrom.current;
    bubbleFrom.current = lastLine?.id ?? null;
    if (!lastLine || lastLine.id === prevId) return;
    if (prevId === undefined && chat.length > 1) return;
    if (!chatPopupsOn()) return;
    const line = lastLine;
    if (!line.note && document.querySelector(`[data-chat-anchor="${line.seat}"]`)) {
      setSeatBubbles(b => ({ ...b, [line.seat]: line }));
      setTimeout(() => setSeatBubbles(b => (b[line.seat]?.id === line.id ? (({ [line.seat]: _, ...rest }) => rest)(b) : b)), CHAT_BUBBLE_MS);
      return;
    }
    if (chatOpen || (!line.note && line.seat === view.mySeat)) return;
    setBubble(line);
    setTimeout(() => setBubble(b => (b?.id === line.id ? null : b)), CHAT_BUBBLE_MS);
  }, [lastLine?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (chatOpen) setBubble(null); }, [chatOpen]);
  // A reaction pops up by the seat it came from (shown even with chat pop-ups off:
  // that's all a reaction is), as a bubble like a chat line.
  useEffect(() => {
    const em = emote && emoteById(emote.e);
    if (em && hidden.has(seatKey(emote.seat))) return;
    if (!em || !document.querySelector(`[data-chat-anchor="${emote.seat}"]`)) return;
    const line = { id: emote.id, seat: emote.seat, name: view.seats[emote.seat]?.name || '', text: em.text, emote: true };
    setSeatBubbles(b => ({ ...b, [emote.seat]: line }));
    setTimeout(() => setSeatBubbles(b => (b[emote.seat]?.id === line.id ? (({ [emote.seat]: _, ...rest }) => rest)(b) : b)), EMOTE_MS);
  }, [emote?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  // Muted by the host, or watching while the host has watcher chat off.
  const iMuted = (view.mySeat >= 0 && !!meta.chatMuted?.[view.mySeat]) || !!meta.meMuted;

  const onLeaveClick = () => (closeNeedsConfirm(view, meta.isHost) ? setConfirmClose(true) : leave());
  // Other people (not bots) at the table: they can carry on without the host.
  const othersSeated = view.seats.some((s, i) => !!s && !s.bot && i !== view.mySeat);

  // A finished hand you were dealt into adds to your profile stats, once: the
  // hand's key is kept for the tab so a reload on the result doesn't count it again.
  const doneKey = h?.result && myPlayer ? `${meta.code}:${h.num}` : '';
  useEffect(() => {
    if (!doneKey || loadTabPref('poker-friends-stats-hand') === doneKey) return;
    saveTabPref('poker-friends-stats-hand', doneKey);
    try { recordPlayerHand('friends', friendsHandSummary(h, view.mySeat, view.settings?.bigBlind || 0)); } catch {}
    try { recordResultHand('friends', friendToRecord(friendHandRecord(view, view.mySeat))); } catch {}
  }, [doneKey]); // eslint-disable-line react-hooks/exhaustive-deps

  // The raise sheet closes when the turn moves on.
  const turnKey = h ? `${h.num}-${h.street}-${h.tableBet}-${h.toAct}` : '';
  useEffect(() => { setRaising(false); }, [turnKey]);

  // ── Moves picked ahead of your turn ──
  const roundKey = h && !h.result ? `${h.num}-${h.street}` : '';
  const toCallNow = myPlayer && me ? friendCallCost(h, view.seats, view.mySeat) : 0;
  // Calling puts your whole stack in (the bet is as big as your stack or bigger).
  const callAllInNow = toCallNow > 0 && toCallNow >= (me?.chips ?? 0);
  // Not during an all-in run-out: nobody acts until the showdown.
  const waitingInHand = !!h && !h.result && !h.runout && !!myPlayer && !myPlayer.folded && !legal && (me?.chips ?? 0) > 0;
  const myHandLive = !!h && !h.result && !!myPlayer && !myPlayer.folded;
  useEffect(() => { setPreAction(p => (p && p.key === roundKey ? p : null)); }, [roundKey]);
  // A queued Check / Call is dropped as soon as someone raises past the bet it
  // was queued against (queuedCallStale: the capped call price alone can't tell
  // an all-in call of a bigger bet from the one you agreed to).
  const tableBetNow = h?.tableBet ?? 0;
  useEffect(() => { setPreAction(p => (p && queuedCallStale(p, tableBetNow) ? null : p)); }, [tableBetNow]);
  useEffect(() => {
    if (!legal || !preAction) return;
    const queued = preAction;
    setPreAction(null);
    if (queued.key !== roundKey) return;
    if (queuedCallStale(queued, tableBetNow)) return;
    // preActionMove: a queued fold checks when checking is free; a queued call is
    // dropped if the price went up; a queued raise opens the raise sheet.
    const move = preActionMove(queued, legal);
    if (move?.openRaise) setRaising(true);
    else if (move) send({ t: 'act', action: { type: move.type } });
  }, [turnKey, !!legal]); // eslint-disable-line react-hooks/exhaustive-deps

  // ── Out of chips: the add-chips pop-up opens once you're out of a hand ──
  // (No rebuys in a Sit & Go: the pop-up waits until it's over.)
  const busted = !!me && me.chips === 0 && !(h && !h.result && myPlayer) && !view.sng?.active;
  useEffect(() => {
    if (!busted) { setRebuyOpen(false); return undefined; }
    // Let the pot reach the winner before the pop-up covers the table.
    const t = setTimeout(() => setRebuyOpen(true), h?.result ? 1500 : 0);
    return () => clearTimeout(t);
  }, [busted]); // eslint-disable-line react-hooks/exhaustive-deps

  // Tell everyone when someone adds chips (not on the screen of the one who did).
  const seenRebuy = useRef(view.lastRebuy?.seq ?? 0);
  useEffect(() => {
    const r = view.lastRebuy;
    if (!r || r.seq <= seenRebuy.current) return;
    seenRebuy.current = r.seq;
    if (r.seat !== view.mySeat) showNote?.(`${nameAt(r.seat)} added ${fmtChips(r.amount)} chips.`);
  }, [view.lastRebuy?.seq]); // eslint-disable-line react-hooks/exhaustive-deps

  // Tell everyone what the host changed: chips given or taken, new blinds.
  const seenAdjust = useRef(view.lastAdjust?.seq ?? 0);
  useEffect(() => {
    const a = view.lastAdjust;
    if (!a || a.seq <= seenAdjust.current) return;
    seenAdjust.current = a.seq;
    const mine = a.seat === view.mySeat;
    const who = mine ? 'you' : nameAt(a.seat);
    const amt = fmtChips(Math.abs(a.amount));
    if (a.set != null) {
      showNote?.(`The host set ${mine ? 'your' : `${nameAt(a.seat)}’s`} stack to ${fmtChips(a.set)}.`);
    } else if (a.later) {
      showNote?.(`${mine ? 'You' : nameAt(a.seat)} ${a.amount > 0 ? (mine ? 'get' : 'gets') : (mine ? 'lose' : 'loses')} ${amt} chips from the host when this hand ends.`);
    } else {
      showNote?.(a.amount > 0 ? `The host gave ${who} ${amt} chips.` : `The host took ${amt} chips from ${who}.`);
    }
  }, [view.lastAdjust?.seq]); // eslint-disable-line react-hooks/exhaustive-deps
  const seenMove = useRef(view.lastMove?.seq ?? 0);
  useEffect(() => {
    const m = view.lastMove;
    if (!m || m.seq <= seenMove.current) return;
    seenMove.current = m.seq;
    const mine = m.later || m.stay ? m.from === view.mySeat : m.to === view.mySeat;
    if (m.stay) showNote?.(`${mine ? 'You stay' : `${m.name} stays`} in the same seat.`);
    else if (m.later) showNote?.(`${mine ? 'You move' : `${m.name} moves`} to a new seat when this hand ends.`);
    else showNote?.(`The host moved ${mine ? 'you' : m.name} to a new seat.`);
  }, [view.lastMove?.seq]); // eslint-disable-line react-hooks/exhaustive-deps
  const seenSettings = useRef(view.lastSettings?.seq ?? 0);
  useEffect(() => {
    const c = view.lastSettings;
    if (!c || c.seq <= seenSettings.current) return;
    seenSettings.current = c.seq;
    showNote?.(`${c.later ? 'From the next hand: blinds' : 'Blinds are now'} ${fmtChips(c.smallBlind)}/${fmtChips(c.bigBlind)}, starting stack ${fmtChips(c.startingStack)}.`);
  }, [view.lastSettings?.seq]); // eslint-disable-line react-hooks/exhaustive-deps

  let status;
  if (h && !h.result && h.runout) {
    status = 'All in · running out the board';
  } else if (h && !h.result) {
    // The turn clock; once it runs out, the player's time bank (if the host gave one).
    const clock = turnSecs ? ` · ${meta.inBank ? 'time bank ' : ''}${turnSecs}s` : '';
    status = legal
      ? `Your turn${legal.toCall > 0 ? ` · ${fmt(legal.toCall)} to call${legal.toCall >= (me?.chips ?? 0) ? ' (all in)' : ''}` : ' · no bet to you'}${clock}`
      : `Waiting for ${nameAt(h.toAct)}${clock}`;
  } else if (h?.result) {
    status = resultText(h.result, nameAt, view.mySeat) + (nextSecs ? ` · next hand in ${nextSecs}s` : '');
  } else if (seated < 2) {
    status = meta.isHost ? `Share code ${meta.code}, or add a bot to play now.` : `Share code ${meta.code} so friends can join.`;
  } else if (meta.isHost) {
    status = meta.running ? 'Dealing…' : 'Everyone ready? Deal when you are.';
  } else {
    status = 'Waiting for the host to deal.';
  }
  if (!h?.result && view.mySeat < 0) status = `You're watching. Pick an open seat to play. ${status}`;
  else if (me?.sittingOut && !legal && !h?.result) status = `You're sitting out. ${status}`;

  const headerBtn = 'header-btn text-xs font-semibold flex items-center gap-1 px-3 rounded-lg border whitespace-nowrap';
  const won = h?.result && h.result.winners.some(w => w.seat === view.mySeat && w.amount > 0);
  const maxOppTotal = h ? Math.max(0, ...Object.entries(h.players)
    .filter(([k, q]) => Number(k) !== view.mySeat && !q.folded && (view.seats[k]?.chips ?? 0) > 0)
    .map(([k, q]) => view.seats[k].chips + q.streetBet)) : 0;

  // The table's bar and street go above the table (beside it on a phone held
  // sideways) and the action bar below it: FriendsFelt places them.
  const top = (
    <>
      {/* Table bar: code (tap to copy), invite link, leave — styled like the Bots header */}
      <div className="friends-bar flex items-center gap-2 px-1">
        <button data-testid="friends-copy-code" onClick={copyCode} className="flex-1 min-w-0 text-left" aria-label={`Table code ${meta.code}. Copy it`}>
          <span className="flex items-baseline gap-2 min-w-0">
            <span data-testid="friends-table-code" className="bar-code text-lg leading-6 font-extrabold tracking-[0.25em] text-white">{meta.code}</span>
            <span className="bar-copy text-[10px] uppercase tracking-[0.12em] font-semibold whitespace-nowrap truncate" style={{ color: 'rgba(240,165,0,0.7)' }}>
              {copied === 'code' ? 'Copied' : 'Copy'}
            </span>
          </span>
          <span data-testid="friends-table-stack" className="block text-[10px] leading-4 text-gray-500 whitespace-nowrap truncate">
            Stacks {fmt(view.settings.startingStack)} · {fmt(view.settings.smallBlind)}/{fmt(view.settings.bigBlind)}
            {view.nextSettings ? ` → ${fmt(view.nextSettings.smallBlind)}/${fmt(view.nextSettings.bigBlind)} next hand` : ''}
            {meta.watchers > 0 && !meta.isHost ? <span data-testid="friends-watchers"> · {meta.watchers} watching</span> : null}
          </span>
          {showTrips && <TripTimes stamp={stamp} />}
        </button>
        {meta.isHost && meta.watchers > 0 && (
          // The host taps the watcher count for the watchers (mute, remove).
          <button data-testid="friends-watchers" onClick={() => setHostPanel('watchers')} className="text-[11px] font-semibold px-2 rounded-lg border whitespace-nowrap"
            style={{ color: '#9ca3af', borderColor: '#2a2a32', minHeight: 40 }} aria-label={`${meta.watchers} watching. Manage watchers`}>
            {meta.watchers} watching
          </button>
        )}
        {meta.isHost && (
          <button data-testid="friends-host-open" onClick={() => setHostPanel(-1)} className={headerBtn}
            style={{ color: '#fde68a', borderColor: 'rgba(240,165,0,0.45)', background: 'rgba(240,165,0,0.08)', minHeight: 40 }}>
            Host
          </button>
        )}
        <ChatButton unread={unread} open={chatOpen} onClick={() => setChatOpen(o => !o)} className={headerBtn}
          style={{ color: unread ? '#fde68a' : '#9ca3af', borderColor: unread ? 'rgba(240,165,0,0.45)' : '#2a2a32', background: 'transparent', minHeight: 40 }} />
        <button data-testid="friends-invite" onClick={share} className={headerBtn}
          style={{ color: '#9ca3af', borderColor: '#2a2a32', background: 'transparent', minHeight: 40 }}>
          Invite<span className="bar-long"> link</span>
        </button>
        <button data-testid="friends-leave" onClick={onLeaveClick} className={headerBtn}
          style={{ color: '#9ca3af', borderColor: '#2a2a32', background: 'transparent', minHeight: 40 }}>
          {meta.isHost ? <>Close<span className="bar-long"> table</span></> : '↩ Leave'}
        </button>
      </div>
      {meta.offline && (
        <p data-testid="friends-offline" role="status" className="text-xs font-semibold px-3 py-2 rounded-lg"
          style={{ background: '#3b2a0d', border: '1px solid #7a5a12', color: '#fde68a' }}>
          Reconnecting… Your moves can't reach the table until you're back online.
        </p>
      )}
      {meta.slow && !meta.offline && (
        <p data-testid="friends-slow" role="status" className="text-xs font-semibold px-3 py-2 rounded-lg"
          style={{ background: 'var(--lobby-panel)', border: '1px solid var(--lobby-line)', color: '#fde68a' }}>
          Reconnecting…
        </p>
      )}
      {watchNote && view.mySeat < 0 && (
        <div data-testid="friends-watch-note" role="status" className="flex items-start gap-3 text-xs px-3 py-2 rounded-lg"
          style={{ background: 'var(--lobby-panel)', border: '1px solid var(--lobby-line)', color: '#e5e7eb' }}>
          <p className="flex-1">
            Blinds {fmtChips(view.settings.smallBlind)}/{fmtChips(view.settings.bigBlind)} · starting stack {fmtChips(view.settings.startingStack)} · {meta.turnSecs || 30} seconds a turn{meta.bankSecs ? ` and a ${meta.bankSecs}-second time bank` : ''}.
            {' '}<strong>Tap an open seat to sit down.</strong>
          </p>
          <button type="button" data-testid="friends-watch-note-close" onClick={hideWatchNote} className="underline shrink-0" style={{ color: 'var(--lobby-muted)' }}>Got it</button>
        </div>
      )}
      {view.sng?.active && (
        <p data-testid="friends-sng-bar" className="text-[12px] font-semibold px-3 py-1.5 rounded-lg" style={{ background: '#1f1a0c', border: '1px solid #5c4515', color: '#fde68a' }}>
          Sit &amp; Go · level {view.sng.level} · blinds {fmtChips(view.sng.sb)}/{fmtChips(view.sng.bb)} · {view.sng.handsLeft === 1 ? 'last hand at these blinds' : `${view.sng.handsLeft} hands to ${fmtChips(view.sng.next.sb)}/${fmtChips(view.sng.next.bb)}`} · {view.sng.left} of {view.sng.entrants} left
        </p>
      )}
      {view.sng && !view.sng.active && view.sng.result && (
        <div data-testid="friends-sng-result" className="rounded-lg px-3 py-2 space-y-1" style={{ background: '#1f1a0c', border: '1px solid #5c4515' }}>
          <p className="text-sm font-bold" style={{ color: '#fde68a' }}>Sit &amp; Go over</p>
          <ol className="text-[12px] text-gray-200 space-y-0.5">
            {view.sng.result.map(p => (
              <li key={`${p.place}-${p.name}`} data-testid="friends-sng-place">{p.place}. {p.name}{p.prize > 0 ? <span style={{ color: '#f5c518' }}> · {fmtChips(p.prize)} chips</span> : null}</li>
            ))}
          </ol>
          {meta.isHost && (
            <button type="button" data-testid="friends-sng-clear" onClick={() => send({ t: 'clearSng' })} className="text-[11px] underline" style={{ color: '#9ca3af' }}>Done</button>
          )}
        </div>
      )}
      {h?.result && Array.isArray(h.rabbit) && h.rabbit.length > 0 && (
        <div data-testid="friends-rabbit" className="flex items-center gap-1.5 px-1" aria-label="Rabbit hunt: the cards that would have come">
          <span className="text-[11px] uppercase tracking-[0.12em]" style={{ color: 'var(--lobby-muted)' }}>Rabbit hunt</span>
          {h.rabbit.map((c, i) => <span key={i} style={{ opacity: 0.75 }}><Card card={c} size="sm" /></span>)}
        </div>
      )}
      {h?.runOnce && !h.result && h.runout && (
        <p data-testid="friends-run-once" className="text-[11px] px-1" style={{ color: 'var(--lobby-muted)' }}>Running it once: a player still in picked Once.</p>
      )}
      {/* The street, with the sit-out and pause links beside it (here and not
          under the action buttons, so the table keeps its room on a phone). */}
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 px-1" style={{ minHeight: 16 }}>
        <p data-testid="friends-street" className="text-xs uppercase tracking-[0.2em] font-semibold" style={{ color: 'rgba(240,165,0,0.7)', minHeight: 16, lineHeight: '16px' }}>
          {h && !h.result ? (STREET_LABEL[h.street] || '') : ''}
        </p>
        <div className="flex flex-wrap justify-end gap-x-3 gap-y-1 ml-auto min-w-0">
          {/* Hands and ledger. While the host's two "after this hand" links show,
              it waits for the hand to end (one row of links, so the action
              buttons stay on a phone held sideways). */}
          {onHands && !(meta.isHost && meta.running && h && !h.result) && (
            <button data-testid="friends-hands" onClick={onHands} aria-label="Hands and ledger" className="text-[11px] leading-4 underline whitespace-nowrap" style={{ color: '#9ca3af' }}>
              Hands
            </button>
          )}
          {me && !me.sittingOut && me.chips > 0 && (
            <button data-testid="friends-sit-out" onClick={() => send({ t: 'sitOut' })} className="text-[11px] leading-4 underline whitespace-nowrap" style={{ color: '#9ca3af' }}>
              {h && !h.result && myPlayer ? 'Sit out after this hand' : 'Sit out'}
            </button>
          )}
          {meta.isHost && meta.running && h && !h.result && (
            <button data-testid="friends-pause" onClick={pause} className="text-[11px] leading-4 underline whitespace-nowrap" style={{ color: '#9ca3af' }}>
              Pause after this hand
            </button>
          )}
        </div>
      </div>
    </>
  );
  // Bottom action bar, as on the Bots table
  const bar = (
      <div data-testid="action-bar" className="action-bar sticky bottom-0 z-30 -mx-3 px-3 pt-2 space-y-2">
        {h?.result ? (
          <div data-testid="hand-result" role="status" className="rounded-2xl border px-4 py-3" style={{ background: '#121215', borderColor: 'rgba(255,255,255,0.08)' }}>
            <p data-testid="friends-status" className="text-base font-extrabold" style={{ color: won ? '#6ee7b7' : '#e5e7eb' }}>{status}</p>
            {h.result.runs && <RunsSummary runs={h.result.runs} nameAt={nameAt} mySeat={view.mySeat} />}
          </div>
        ) : (
          <p data-testid="turn-status" className="flex justify-between text-xs px-1" aria-live="polite">
            <span data-testid="friends-status" style={{ color: legal ? '#f5c518' : '#9ca3af', fontWeight: 700 }}>{status}</span>
            {h && <span data-testid="friends-pot" style={{ color: '#d1d5db', fontVariantNumeric: 'tabular-nums' }}>Pot {fmt(h.potTotal)}</span>}
          </p>
        )}

        {(legal || waitingInHand) && h && !h.result && (
          <div className="relative">
            {legal && raising && legal.canRaise && (
              <RaiseMenu
                pot={h.potTotal}
                playerSB={myPlayer?.streetBet ?? 0}
                oppSB={h.tableBet}
                playerChips={me?.chips ?? 0}
                maxOppTotal={maxOppTotal}
                minRaiseTotal={legal.minTarget}
                bigBlind={view.settings.bigBlind}
                onRaise={(total) => { setRaising(false); send({ t: 'act', action: { type: 'raise', amount: Math.min(total, legal.maxTarget) } }); }}
                onCancel={() => setRaising(false)}
              />
            )}
            <ActionButtons
              onAction={(a) => (a === 'raise' ? setRaising(true) : send({ t: 'act', action: { type: a } }))}
              disabled={!legal || !!meta.moving}
              toCall={legal ? legal.toCall : toCallNow}
              callAllIn={legal ? legal.toCall > 0 && legal.toCall >= (me?.chips ?? 0) : callAllInNow}
              raiseLocked={legal ? !legal.canRaise : false}
              chipsIn={myPlayer?.streetBet ?? 0}
            />
            {!legal && !meta.moving && (
              <PreActionButtons
                toCall={toCallNow}
                callAllIn={callAllInNow}
                chipsIn={myPlayer?.streetBet ?? 0}
                preAction={preAction?.key === roundKey ? preAction.id : null}
                onPreAction={(id) => setPreAction(id ? { id, callCost: toCallNow, tableBet: tableBetNow, key: roundKey } : null)}
              />
            )}
          </div>
        )}

        {/* Between hands */}
        {(!h || h.result) && (
          <div className="flex flex-wrap gap-2 justify-center">
            {meta.isHost && !meta.running && (
              <button data-testid="friends-deal" disabled={!view.canStart} onClick={deal}
                className="w-full text-white font-bold py-4 text-base transition-all duration-150 active:scale-95 disabled:opacity-40"
                style={{ background: view.canStart ? '#e0312b' : '#2a2a33', borderRadius: 9999 }}>
                Deal
              </button>
            )}
            {meta.isHost && view.mySeat >= 0 && (openSeat >= 0 || seated > 1) && (
              <div className="flex gap-2 justify-center w-full">
                {openSeat >= 0 && !view.sng?.active && (
                  <button data-testid="friends-add-bot" onClick={() => send({ t: 'addBot', seat: openSeat })}
                    className="rounded-lg px-4 py-2 text-sm font-semibold border" style={{ color: '#c7d2fe', borderColor: 'rgba(165,180,252,0.45)', background: 'rgba(99,102,241,0.12)' }}>
                    + Add a bot
                  </button>
                )}
                {seated > 1 && (
                  <span data-testid="friends-host-hint" className="self-center text-xs" style={{ color: '#6b7280' }}>Tap a player to change their chips or seat</span>
                )}
              </div>
            )}
            {meta.isHost && meta.running && (
              <button data-testid="friends-pause" onClick={pause} className="rounded-lg px-4 py-2 text-sm font-semibold border"
                style={{ color: '#9ca3af', borderColor: '#2a2a32' }}>
                Pause dealing
              </button>
            )}
            {busted && !rebuyOpen && (
              <button data-testid="friends-rebuy-open" onClick={() => setRebuyOpen(true)} className="rounded-lg px-4 py-2 text-sm font-semibold" style={{ background: '#14532d' }}>
                Add chips
              </button>
            )}
          </div>
        )}
        {/* Sitting out. While you're still playing a hand, a small link (the
            table stays clear); between hands, a big I'm back button. */}
        {me && me.sittingOut && (myHandLive ? (
          <p className="text-xs text-center" style={{ color: '#9ca3af' }}>
            You’ll sit out after this hand.{' '}
            <button data-testid="friends-back" onClick={() => send({ t: 'back' })} className="underline" style={{ color: '#e5e7eb' }}>
              Keep playing
            </button>
          </p>
        ) : (
          <div className="flex flex-col items-center gap-1">
            <button data-testid="friends-back" onClick={() => send({ t: 'back' })}
              className="w-full text-white font-bold py-3 text-base tracking-widest uppercase transition-all duration-150 active:scale-95"
              style={{ background: '#e0312b', borderRadius: 9999 }}>
              I'm back
            </button>
            <span className="text-xs" style={{ color: '#9ca3af' }}>You’re dealt in from the next hand after you tap I’m back.</span>
          </div>
        ))}
      </div>
  );

  return (
    <div data-testid="friends-table">
      <FriendsFelt view={view} meta={meta} stamp={stamp} send={send} onSit={onSit} top={top} bar={bar}
        onManageSeat={meta.isHost ? (seat) => setHostPanel(seat) : undefined}
        moveFrom={meta.isHost ? moving : null}
        onMoveTo={(to) => { send({ t: 'move', seat: moving, sid: movingSid, to }); setMoving(null); }}
        onViewSeat={meta.isHost ? undefined : (seat) => setCardSeat(seat)}
        onShop={onOpenShop} />
      {cardSeat != null && view.seats[cardSeat] && !meta.isHost && (
        <PlayerCard seat={view.seats[cardSeat]} onClose={() => setCardSeat(null)}
          canModerate={!!meta.server && cardSeat !== view.mySeat && !view.seats[cardSeat].bot && !!seatKey(cardSeat)}
          hidden={hidden.has(seatKey(cardSeat))} onToggleHide={() => toggleHide(cardSeat)}
          onReport={() => report?.(cardSeat)} />
      )}
      {sitSeat >= 0 && view.mySeat < 0 && (
        <RebuyDialog
          kind="sit"
          startingStack={view.settings.startingStack}
          bigBlind={view.settings.bigBlind}
          onAdd={(buyIn) => { const seat = sitSeat; setSitSeat(-1); send({ t: 'sit', seat, buyIn }); }}
          onLater={() => setSitSeat(-1)}
        />
      )}
      {hostPanel != null && meta.isHost && (
        <HostPanel view={view} focusSeat={typeof hostPanel === 'number' && hostPanel >= 0 ? hostPanel : null} send={send} onClose={() => setHostPanel(null)}
          watchers={meta.server ? (meta.watcherList || []) : null} watcherChat={meta.watcherChat !== false} focusWatchers={hostPanel === 'watchers'} onHands={onHands}
          onMove={(seat) => { setHostPanel(null); setMovingSid(view.seats[seat]?.sid ?? null); setMoving(seat); }}
          chatMuted={meta.chatMuted || []} clock={meta.server ? { turnSecs: meta.turnSecs, bankSecs: meta.bankSecs } : null} />
      )}
      {moving != null && meta.isHost && view.seats[moving] && (
        <div role="status" data-testid="friends-move-banner" className="fixed left-1/2 -translate-x-1/2 z-50 flex items-center gap-3 pl-3 pr-1.5 py-1.5 rounded-lg text-sm font-semibold"
          style={{ top: 64, background: '#2a1f06', border: '1px solid #a16207', color: '#fde68a', maxWidth: 'calc(100vw - 24px)', whiteSpace: 'nowrap' }}>
          <span className="truncate">Tap an empty seat for {moving === view.mySeat ? 'you' : view.seats[moving].name}</span>
          <button data-testid="friends-move-cancel" onClick={() => setMoving(null)} className="rounded-md px-2.5 py-1 text-xs font-bold border"
            style={{ color: '#e5e7eb', borderColor: 'rgba(255,255,255,0.2)' }}>Cancel</button>
        </div>
      )}
      {chatOpen && (
        <ChatPanel lines={chat} mySeat={view.mySeat} myName={myName} canChat={view.mySeat >= 0 || !!meta.server} muted={iMuted} mutedText={view.mySeat < 0 && meta.watcherChat === false ? 'The host turned off chat for watchers. Take a seat to chat.' : ''} send={send} onClose={() => setChatOpen(false)} />
      )}
      {!chatOpen && <ChatBubble line={bubble} below={noteUp} />}
      <SeatChatBubbles bubbles={seatBubbles} stamp={stamp} />
      {confirmClose && meta.isHost && (
        <LeaveConfirm
          title="Close this table?"
          body={h && !h.result
            ? (othersSeated
              ? 'A hand is being played. Closing the table ends it and sends everyone back to the lobby. If you leave instead, the others keep playing, the next player becomes the host, and your seat waits for you: come back with the code.'
              // No other person seated: there is no "leave" button, so don't offer it.
              : 'A hand is being played. Closing the table ends it and the table is gone.')
            : othersSeated
              ? 'Everyone at the table goes back to the lobby and the table is gone. If you leave instead, the others keep playing, the next player becomes the host, and your seat and chips wait for you.'
              : 'Everyone at the table goes back to the lobby and the table is gone.'}
          confirmLabel="Close table"
          onConfirm={() => { setConfirmClose(false); leave(); }}
          onCancel={() => setConfirmClose(false)}
          {...(othersSeated ? { altLabel: 'Leave, keep it going', onAlt: () => { setConfirmClose(false); leave(true); } } : {})}
        />
      )}
      {rebuyOpen && busted && (
        <RebuyDialog
          startingStack={view.settings.startingStack}
          bigBlind={view.settings.bigBlind}
          onAdd={(amount) => { setRebuyOpen(false); send({ t: 'rebuy', amount }); }}
          onLater={() => setRebuyOpen(false)}
        />
      )}
    </div>
  );
}

const STREET_LABEL = { preflop: 'Pre-flop', flop: 'Flop', turn: 'Turn', river: 'River' };

// Run it twice: each run's board and who won it.
function RunsSummary({ runs, nameAt, mySeat }) {
  return (
    <div data-testid="friends-runs" className="mt-2 space-y-1.5">
      {runs.map((run, r) => (
        <div key={r} data-testid="friends-run" className="flex items-center gap-2 flex-wrap text-xs" style={{ color: '#d1d5db' }}>
          <span className="font-bold w-12 shrink-0" style={{ color: 'rgba(240,165,0,0.85)' }}>Run {r + 1}</span>
          <span className="flex gap-0.5">{run.board.map((c, i) => <Card key={i} card={c} size="sm" />)}</span>
          <span className="min-w-0">{run.winners.filter(w => w.amount > 0).map(w => `${w.seat === mySeat ? 'You' : nameAt(w.seat)} ${fmtChips(w.amount)}${w.handName ? ` (${w.handName})` : ''}`).join(', ')}</span>
        </div>
      ))}
    </div>
  );
}

function resultText(result, nameAt, mySeat) {
  const won = result.winners.filter(w => w.amount > 0);
  if (!won.length) return 'Hand over.';
  const who = (s) => (s === mySeat ? 'You' : nameAt(s));
  const parts = won.map(w => `${who(w.seat)} ${w.seat === mySeat ? 'win' : 'wins'} ${fmtChips(w.amount)}${w.handName && result.showdown ? ` with ${w.handName}` : ''}`);
  return parts.join(', ');
}
