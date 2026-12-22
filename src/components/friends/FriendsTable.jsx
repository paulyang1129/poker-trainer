// Play with friends: host a table, share a code or link, friends take seats.
// The host's browser runs the game (friendSession.js → engine/friendTable.js);
// this screen only shows the view it gets and sends button presses.
import { useEffect, useMemo, useRef, useState } from 'react';
import Card from '../shared/Card';
import { SeatAvatar } from '../trainer/DealMeIn';
import { HostSession, GuestSession } from './friendSession';
import { pickTransport, cleanTableCode, isTableCode } from '../../platform/friendNet';
import { evaluateBestHand } from '../../engine/handEvaluator';
import {
  fmtChips, cleanStartingStack, FRIEND_DEFAULT_STACK, FRIEND_MIN_STACK_BB, FRIEND_MAX_STACK, FRIEND_MAX_SEATS,
} from '../../engine/friendTable';
import {
  FRIEND_SEAT_SPOTS, FRIEND_BET_SPOTS, FRIEND_MINI_LEFT, FRIEND_SHOW_SIDE, FRIEND_SHOW_SCALE, FRIEND_TABLE_H, FRIEND_SEAT_W, spotCss,
} from '../../ui/friendSeats';
import { loadPref, savePref, loadTabPref, saveTabPref } from '../../platform/storage';

const BIG_BLIND = 100;
const MIN_STACK = FRIEND_MIN_STACK_BB * BIG_BLIND;

// Seat and bet spots around the felt, clockwise from the bottom (where you sit).
const SPOTS = FRIEND_SEAT_SPOTS.map(spotCss);
const BET_SPOTS = FRIEND_BET_SPOTS.map(spotCss);

// What the host typed in the stack box: digits only, shown with commas.
const stackDigits = (raw) => String(raw ?? '').replace(/\D/g, '').replace(/^0+/, '').slice(0, 9);

// Who you are at a table, kept so a reload puts you back in your seat. With
// ?net=local every tab is its own player, so the id lives in the tab instead.
function playerId() {
  // ?player=NAME fixes the id, so one browser can hold several players (testing).
  const fixed = new URLSearchParams(window.location.search).get('player');
  if (fixed) return `p-${fixed.slice(0, 32)}`;
  const perTab = pickTransport()?.name === 'local';
  const key = 'poker-trainer-friends-id';
  let id = perTab ? loadTabPref(key) : loadPref(key);
  if (!id) {
    id = `p-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
    (perTab ? saveTabPref : savePref)(key, id);
  }
  return id;
}

function inviteLink(code) {
  const url = new URL(window.location.href);
  url.search = '';
  url.hash = '';
  url.searchParams.set('table', code);
  if (new URLSearchParams(window.location.search).get('net') === 'local') url.searchParams.set('net', 'local');
  return url.toString();
}

function useWide(query = '(min-width: 440px)') {
  const [wide, setWide] = useState(() => typeof window !== 'undefined' && !!window.matchMedia?.(query).matches);
  useEffect(() => {
    const mq = window.matchMedia?.(query);
    if (!mq) return;
    const on = () => setWide(mq.matches);
    mq.addEventListener?.('change', on);
    return () => mq.removeEventListener?.('change', on);
  }, [query]);
  return wide;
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

export default function FriendsTable({ playerName = '', playerAvatar = 'fox', onHandActiveChange }) {
  const [phase, setPhase] = useState('lobby');       // lobby | connecting | table | closed
  const [name, setName] = useState(playerName || '');
  const [joinCode, setJoinCode] = useState(() => {
    if (typeof window === 'undefined') return '';
    return cleanTableCode(new URLSearchParams(window.location.search).get('table'));
  });
  const [invited] = useState(() => isTableCode(joinCode));
  const [stackText, setStackText] = useState(String(FRIEND_DEFAULT_STACK));
  const [view, setView] = useState(null);
  const [meta, setMeta] = useState(null);
  const [stamp, setStamp] = useState(0);
  const [toast, setToast] = useState('');
  const [closedMsg, setClosedMsg] = useState('');
  const [copied, setCopied] = useState(false);
  const sessionRef = useRef(null);
  const lastCodeRef = useRef('');

  useEffect(() => { if (playerName && !name) setName(playerName); }, [playerName]); // eslint-disable-line react-hooks/exhaustive-deps

  const toastTimer = useRef(null);
  const showError = (msg) => { setToast(msg); clearTimeout(toastTimer.current); toastTimer.current = setTimeout(() => setToast(''), 3500); };

  // Views can still arrive for a moment after you leave; only the current session's count.
  const onView = (v, m) => {
    if (!sessionRef.current) return;
    setView(v); setMeta(m); setStamp(s => s + 1); setPhase('table');
  };

  const me = () => ({ playerId: playerId(), name: (name.trim() || 'Player').slice(0, 16), avatar: playerAvatar });

  const host = async () => {
    setPhase('connecting');
    const s = new HostSession({
      transport: pickTransport(), me: me(), onView, onError: showError,
      settings: { bigBlind: BIG_BLIND, startingStack: cleanStartingStack(stackText, BIG_BLIND) },
    });
    sessionRef.current = s;
    try {
      const code = await s.start();
      lastCodeRef.current = code;
      s.hostDo({ t: 'sit', seat: 0 });
    } catch (e) {
      sessionRef.current = null;
      setPhase('lobby');
      showError(e.message || 'Could not open a table.');
    }
  };

  const join = async (codeArg) => {
    const code = cleanTableCode(codeArg ?? joinCode);
    if (!isTableCode(code)) { showError('Table codes are 5 letters and numbers.'); return; }
    setPhase('connecting');
    const s = new GuestSession({
      transport: pickTransport(), code, me: me(), onView, onError: showError,
      onClosed: (msg) => { sessionRef.current = null; setClosedMsg(msg); setPhase('closed'); },
    });
    sessionRef.current = s;
    try {
      await s.start();
      lastCodeRef.current = code;
    } catch (e) {
      sessionRef.current = null;
      setPhase('lobby');
      showError(e.message || 'Could not join that table.');
    }
  };

  const leave = () => {
    sessionRef.current?.stop();
    sessionRef.current = null;
    setView(null); setMeta(null);
    setPhase('lobby');
    const url = new URL(window.location.href);
    if (url.searchParams.has('table')) { url.searchParams.delete('table'); window.history.replaceState(null, '', url); }
  };

  // Close the table cleanly when this screen goes away.
  useEffect(() => () => sessionRef.current?.stop(), []);

  // A host closing the tab ends the table for everyone: ask first.
  useEffect(() => {
    if (phase !== 'table' || !meta?.isHost) return;
    const warn = (e) => { e.preventDefault(); e.returnValue = ''; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [phase, meta?.isHost]);

  const send = (m) => {
    const s = sessionRef.current;
    if (!s) return;
    if (s instanceof HostSession) s.hostDo(m);
    else s.send(m);
  };

  const myHandLive = !!view?.hand && !view.hand.result && view.mySeat >= 0 && !!view.hand.players[view.mySeat] && !view.hand.players[view.mySeat].folded;
  useEffect(() => { onHandActiveChange?.(myHandLive); }, [myHandLive]); // eslint-disable-line react-hooks/exhaustive-deps

  const copyCode = async () => {
    try {
      await navigator.clipboard.writeText(meta.code);
      setCopied('code'); setTimeout(() => setCopied(false), 2000);
    } catch {
      showError(`Couldn't copy. The code is ${meta.code}.`);
    }
  };

  const share = async () => {
    const link = inviteLink(meta.code);
    try {
      if (navigator.share && window.matchMedia?.('(pointer: coarse)').matches) {
        await navigator.share({ title: 'Poker with friends', text: `Join my poker table: ${meta.code}`, url: link });
        return;
      }
      await navigator.clipboard.writeText(link);
      setCopied('link'); setTimeout(() => setCopied(false), 2000);
    } catch {
      showError(`Couldn't copy. The code is ${meta.code}.`);
    }
  };

  return (
    <div data-testid="friends-screen" className="space-y-3">
      {toast && (
        <div role="alert" data-testid="friends-toast" className="fixed left-1/2 -translate-x-1/2 z-50 px-3 py-2 rounded-lg text-sm font-semibold"
          style={{ top: 64, background: '#3b0d0d', border: '1px solid #7f1d1d', color: '#fecaca', maxWidth: 340 }}>
          {toast}
        </div>
      )}

      {phase === 'lobby' && (
        <Lobby {...{ name, setName, joinCode, setJoinCode, invited, stackText, setStackText, host, join, playerAvatar }} />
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
              <button className="px-4 py-2 rounded-lg font-semibold text-sm" style={{ background: '#e03030' }}
                onClick={() => join(lastCodeRef.current)}>Rejoin</button>
            )}
            <button className="px-4 py-2 rounded-lg font-semibold text-sm" style={{ background: '#1f2937' }} onClick={leave}>Back</button>
          </div>
        </div>
      )}

      {phase === 'table' && view && meta && (
        <TableScreen {...{ view, meta, stamp, send, leave, share, copyCode, copied }}
          deal={() => sessionRef.current?.deal?.()} pause={() => sessionRef.current?.pause?.()} />
      )}
    </div>
  );
}

// ── Lobby ────────────────────────────────────────────────────────────────────

function Lobby({ name, setName, joinCode, setJoinCode, invited, stackText, setStackText, host, join, playerAvatar }) {
  const panel = { background: '#121216', border: '1px solid #1e1e26' };
  const input = { background: '#0b0b0e', border: '1px solid #2a2a33', color: '#fff' };
  const ready = !!pickTransport();
  const joinBlock = (
    <section className="rounded-2xl p-4 space-y-3" style={panel}>
      <h2 className="font-bold">{invited ? `You're invited to table ${joinCode}` : 'Join a table'}</h2>
      <div className="flex gap-2">
        <input data-testid="friends-join-code" aria-label="Table code" value={joinCode} maxLength={5}
          onChange={e => setJoinCode(cleanTableCode(e.target.value))}
          onKeyDown={e => { if (e.key === 'Enter') join(); }}
          placeholder="CODE" autoCapitalize="characters" autoComplete="off" spellCheck={false}
          className="flex-1 min-w-0 rounded-lg px-3 py-2 text-lg font-bold tracking-[0.3em] uppercase" style={input} />
        <button data-testid="friends-join-btn" onClick={() => join()} disabled={!ready}
          className="px-4 rounded-lg font-semibold" style={{ background: ready && isTableCode(joinCode) ? '#e03030' : '#2a2a33' }}>
          Join
        </button>
      </div>
    </section>
  );
  return (
    <div data-testid="friends-lobby" className="space-y-3">
      <section className="rounded-2xl p-4 space-y-2" style={panel}>
        <h1 className="text-lg font-bold">Play with friends</h1>
        <p className="text-sm" style={{ color: '#9ca3af' }}>
          Host a table and we'll make a code for you to share. Up to {FRIEND_MAX_SEATS} players, play chips only.
        </p>
        <label className="flex items-center gap-3 pt-1">
          <SeatAvatar avatarId={playerAvatar} size={36} />
          <input data-testid="friends-name" aria-label="Your name at the table" value={name} maxLength={16}
            onChange={e => setName(e.target.value)} placeholder="Your name"
            className="flex-1 min-w-0 rounded-lg px-3 py-2" style={input} />
        </label>
      </section>

      {!ready && (
        <p data-testid="friends-not-ready" className="rounded-xl px-3 py-2 text-sm" style={{ background: '#2a2110', border: '1px solid #5c4515', color: '#fde68a' }}>
          Play with friends isn’t switched on for this site yet: it needs its Supabase settings.
        </p>
      )}

      {invited && joinBlock}

      <section className="rounded-2xl p-4 space-y-3" style={panel}>
        <h2 className="font-bold">Host a table</h2>
        <StackField stackText={stackText} setStackText={setStackText} input={input} />
        <button data-testid="friends-host-btn" onClick={host} disabled={!ready} className="w-full rounded-lg py-3 font-bold" style={{ background: ready ? '#e03030' : '#2a2a33' }}>
          Host a table
        </button>
      </section>

      {!invited && joinBlock}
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
        : `Everyone at the table starts with ${fmtChips(stack)}. Blinds 50/100.`;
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

function TableScreen({ view, meta, stamp, send, leave, share, copyCode, copied, deal, pause }) {
  const wide = useWide();
  const h = view.hand;
  const n = view.seats.length;
  const anchor = view.mySeat >= 0 ? view.mySeat : (meta.hostSeat >= 0 ? meta.hostSeat : 0);
  const spotOf = (seat) => (seat - anchor + n) % n;
  const turnSecs = useCountdown(h && !h.result ? meta.turnMsLeft : 0, stamp);
  const nextSecs = useCountdown(meta.nextHandMsLeft, stamp);
  const seated = view.seats.filter(Boolean).length;
  const me = view.mySeat >= 0 ? view.seats[view.mySeat] : null;
  const myPlayer = h && view.mySeat >= 0 ? h.players[view.mySeat] : null;
  const winners = new Set((h?.result?.winners || []).map(w => w.seat));
  const nameAt = (s) => view.seats[s]?.name || 'A player';

  let status;
  if (h && !h.result) {
    status = view.legal
      ? `Your turn${turnSecs ? ` · ${turnSecs}s` : ''}`
      : `Waiting for ${nameAt(h.toAct)}${turnSecs ? ` · ${turnSecs}s` : ''}`;
  } else if (h?.result) {
    status = resultText(h.result, nameAt, view.mySeat) + (nextSecs ? ` · next hand in ${nextSecs}s` : '');
  } else if (seated < 2) {
    status = `Share code ${meta.code} so friends can join.`;
  } else if (meta.isHost) {
    status = meta.running ? 'Dealing…' : 'Everyone ready? Deal when you are.';
  } else {
    status = 'Waiting for the host to deal.';
  }
  if (!h?.result && view.mySeat < 0) status = `Pick an open seat to play. ${status}`;

  // Before the flop only a pocket pair is worth naming.
  const myHandName = myPlayer?.hole && h && (h.board.length > 0 || myPlayer.hole[0].rank === myPlayer.hole[1].rank)
    ? evaluateBestHand([...myPlayer.hole, ...h.board])?.name : null;

  return (
    <div data-testid="friends-table" className="space-y-3">
      {/* Table bar: code (tap to copy), invite link, leave */}
      <div className="flex items-center gap-2">
        <button data-testid="friends-copy-code" onClick={copyCode} className="flex-1 min-w-0 text-left" aria-label={`Table code ${meta.code}. Copy it`}>
          <p className="text-[10px] uppercase tracking-[0.2em]" style={{ color: '#9ca3af' }}>
            {copied === 'code' ? 'Code copied' : 'Table code · tap to copy'}
          </p>
          <p data-testid="friends-table-code" className="text-xl font-extrabold tracking-[0.25em]">{meta.code}</p>
          <p data-testid="friends-table-stack" className="text-[10px]" style={{ color: '#9ca3af' }}>
            Stacks {fmtChips(view.settings.startingStack)} · blinds {fmtChips(view.settings.smallBlind)}/{fmtChips(view.settings.bigBlind)}
          </p>
        </button>
        <button data-testid="friends-invite" onClick={share} className="rounded-lg px-3 py-2 text-sm font-semibold" style={{ background: '#1f2937' }}>
          {copied === 'link' ? 'Link copied' : 'Invite link'}
        </button>
        <button data-testid="friends-leave" onClick={leave} className="rounded-lg px-3 py-2 text-sm font-semibold" style={{ background: '#2a1215', color: '#fca5a5' }}>
          {meta.isHost ? 'Close table' : 'Leave'}
        </button>
      </div>

      {/* Felt and seats */}
      <div className="relative" style={{ height: wide ? FRIEND_TABLE_H.wide : FRIEND_TABLE_H.phone }}>
        <div className="absolute rounded-[999px]" style={{
          inset: '38px 46px',
          background: 'radial-gradient(ellipse at 50% 40%, #1d6b40 0%, #145230 55%, #0e3d25 100%)',
          border: '8px solid #5a3018', boxShadow: '0 0 0 2px #3a1d0a, 0 18px 40px rgba(0,0,0,0.7)',
        }} />
        {/* Board and pot */}
        <div className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 flex flex-col items-center gap-1.5">
          <div data-testid="friends-board" className="flex gap-1" style={{ minHeight: wide ? 70 : 52 }}>
            {(h?.board || []).map((c, i) => <Card key={`${h.num}-${i}`} card={c} size={wide ? 'md' : 'sm'} flipIn />)}
          </div>
          {h && (
            <p data-testid="friends-pot" className="text-xs font-bold px-2 py-0.5 rounded-full"
              style={{ background: 'rgba(0,0,0,0.45)', color: '#fde68a' }}>
              Pot {fmtChips(h.result ? h.result.winners.reduce((t, w) => t + w.amount, 0) : h.potTotal)}
            </p>
          )}
        </div>
        {/* Bets in front of each seat */}
        {h && !h.result && Object.entries(h.players).map(([k, p]) => p.streetBet > 0 && (
          <div key={`bet-${k}`} data-testid={`friends-bet-${k}`} className="absolute -translate-x-1/2 -translate-y-1/2 flex items-center gap-1 text-[11px] font-bold px-1.5 py-0.5 rounded-full"
            style={{ ...BET_SPOTS[spotOf(Number(k))], background: 'rgba(0,0,0,0.55)', color: '#fff' }}>
            <span className="inline-block rounded-full" style={{ width: 9, height: 9, background: '#f5c518', border: '1.5px dashed #92400e' }} />
            {fmtChips(p.streetBet)}
          </div>
        ))}
        {view.seats.map((s, seat) => (
          <div key={seat} className="absolute -translate-x-1/2 -translate-y-1/2" style={SPOTS[spotOf(seat)]}>
            {s ? (
              <Seat seat={seat} s={s} p={h?.players?.[seat]} h={h} me={seat === view.mySeat}
                miniLeft={FRIEND_MINI_LEFT[spotOf(seat)]} showSide={FRIEND_SHOW_SIDE[spotOf(seat)]}
                connected={meta.connected?.[seat] !== false} winner={winners.has(seat)} />
            ) : view.mySeat < 0 ? (
              <button data-testid={`friends-sit-${seat}`} onClick={() => send({ t: 'sit', seat })}
                className="rounded-full text-xs font-bold" style={{ width: 58, height: 58, background: 'rgba(224,48,48,0.9)', border: '2px solid #fca5a5' }}>
                Sit here
              </button>
            ) : (
              <div className="rounded-full flex items-center justify-center text-[10px]" style={{ width: 46, height: 46, border: '1.5px dashed #3a3a44', color: '#55555f' }}>
                Open
              </div>
            )}
          </div>
        ))}
      </div>

      {/* Your cards */}
      {myPlayer?.hole && (
        <div className="flex items-center justify-center gap-3">
          <div className="flex gap-1.5" data-testid="friends-my-cards" style={{ opacity: myPlayer.folded ? 0.45 : 1 }}>
            {myPlayer.hole.map((c, i) => <Card key={`${h.num}-${i}`} card={c} size="md" animDelay={i * 80} />)}
          </div>
          {(myPlayer.folded || myHandName) && <p className="text-sm font-semibold" style={{ color: '#fde68a' }}>{myPlayer.folded ? 'Folded' : myHandName}</p>}
        </div>
      )}

      <p data-testid="friends-status" className="text-center text-sm font-semibold" style={{ color: view.legal ? '#fde68a' : '#d1d5db' }}>
        {status}
      </p>

      {view.legal && <ActionBar legal={view.legal} hand={h} me={me} myPlayer={myPlayer} send={send} key={`${h.num}-${h.street}-${h.tableBet}`} />}

      {/* Between hands */}
      {(!h || h.result) && (
        <div className="flex flex-wrap gap-2 justify-center">
          {meta.isHost && !meta.running && (
            <button data-testid="friends-deal" disabled={!view.canStart} onClick={deal}
              className="rounded-lg px-6 py-3 font-bold" style={{ background: view.canStart ? '#e03030' : '#2a2a33', color: view.canStart ? '#fff' : '#6b7280' }}>
              Deal
            </button>
          )}
          {meta.isHost && meta.running && (
            <button data-testid="friends-pause" onClick={pause} className="rounded-lg px-4 py-2 text-sm font-semibold" style={{ background: '#1f2937' }}>
              Pause dealing
            </button>
          )}
          {me && me.chips === 0 && (
            <button data-testid="friends-rebuy" onClick={() => send({ t: 'rebuy' })} className="rounded-lg px-4 py-2 text-sm font-semibold" style={{ background: '#14532d' }}>
              Take a new stack ({fmtChips(view.settings.startingStack)})
            </button>
          )}
        </div>
      )}
      {meta.isHost && meta.running && h && !h.result && (
        <div className="flex justify-center">
          <button data-testid="friends-pause" onClick={pause} className="text-xs underline" style={{ color: '#9ca3af' }}>
            Pause after this hand
          </button>
        </div>
      )}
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

function Seat({ seat, s, p, h, me, connected, winner, miniLeft, showSide }) {
  const acting = h && !h.result && h.toAct === seat;
  const tag = h ? (h.dealer === seat ? 'D' : h.sb === seat ? 'SB' : h.bb === seat ? 'BB' : null) : null;
  const away = s.away || !connected;
  return (
    <div data-testid={`friends-seat-${seat}`} className="relative flex flex-col items-center" style={{ width: FRIEND_SEAT_W, opacity: p?.folded ? 0.5 : away ? 0.6 : 1 }}>
      {p?.lastAction && !h?.result && (
        <span className="text-[10px] font-bold px-1.5 rounded mb-0.5 whitespace-nowrap" style={{ background: '#111827', color: '#e5e7eb' }}>
          {p.lastAction}
        </span>
      )}
      <div className="relative">
        <div className="rounded-full" style={{
          boxShadow: acting ? '0 0 0 3px #f5c518, 0 0 14px rgba(245,197,24,0.6)' : winner ? '0 0 0 3px #22c55e, 0 0 16px rgba(34,197,94,0.6)' : 'none',
        }}>
          <SeatAvatar avatarId={s.avatar} size={me ? 40 : 36} />
        </div>
        {tag && (
          <span className="absolute -right-2 -top-1 rounded-full text-[9px] font-black flex items-center justify-center"
            style={{ width: 18, height: 18, background: tag === 'D' ? '#fff' : '#1f2937', color: tag === 'D' ? '#111' : '#fde68a', border: '1px solid #000' }}>
            {tag}
          </span>
        )}
        {/* Face-down cards for others in the hand, beside the avatar toward the middle */}
        {p && !me && !p.folded && !p.hole && (
          <div className="absolute flex" style={{ ...(miniLeft ? { right: 30 } : { left: 30 }), top: 10, gap: 1, zIndex: 2 }}>
            {[0, 1].map(i => <div key={i} style={{ width: 13, height: 19, borderRadius: 3, background: '#0d1f45', border: '1px solid rgba(198,161,40,0.6)' }} />)}
          </div>
        )}
        {p && !me && !p.folded && p.hole && (showSide === 'left' || showSide === 'right') && <ShowCards hole={p.hole} style={{ [showSide === 'left' ? 'right' : 'left']: 'calc(100% + 2px)', top: -3 }} />}
      </div>
      {/* Face-up cards at a showdown, above the seat for the bottom and low side seats */}
      {p && !me && !p.folded && p.hole && showSide === 'up' && <ShowCards hole={p.hole} style={{ bottom: 'calc(100% + 2px)', left: '50%', transform: 'translateX(-50%)' }} />}
      <div className="mt-0.5 rounded-md px-1.5 text-center leading-tight" style={{ background: 'rgba(0,0,0,0.65)', minWidth: 60, maxWidth: FRIEND_SEAT_W }}>
        <p className="text-[11px] font-semibold truncate" style={{ maxWidth: FRIEND_SEAT_W - 6, color: me ? '#fde68a' : '#fff' }}>{me ? `${s.name} (you)` : s.name}</p>
        <p className="text-[11px] tabular-nums" style={{ color: '#a7f3d0' }}>{away ? 'away' : fmtChips(s.chips)}</p>
      </div>
    </div>
  );
}

// A player's two face-up cards at a showdown, drawn a little smaller than 'sm'.
function ShowCards({ hole, style }) {
  const w = 36 * FRIEND_SHOW_SCALE, hgt = 52 * FRIEND_SHOW_SCALE;
  return (
    <div className="absolute flex" style={{ ...style, gap: 2, zIndex: 3 }} data-testid="friends-show-cards">
      {hole.map((c, i) => (
        <div key={i} style={{ width: w, height: hgt }}>
          <div style={{ transform: `scale(${FRIEND_SHOW_SCALE})`, transformOrigin: 'top left' }}>
            <Card card={c} size="sm" flipIn />
          </div>
        </div>
      ))}
    </div>
  );
}

function ActionBar({ legal, hand, me, myPlayer, send }) {
  const [raising, setRaising] = useState(false);
  const [target, setTarget] = useState(legal.minTarget);
  const facing = legal.toCall > 0;
  const potAfterCall = hand.potTotal + legal.toCall;
  const clamp = (v) => Math.max(legal.minTarget, Math.min(legal.maxTarget, Math.round(v / 50) * 50 || legal.minTarget));
  const presets = [
    ['Min', legal.minTarget],
    ['½ Pot', clamp(hand.tableBet + potAfterCall / 2)],
    ['Pot', clamp(hand.tableBet + potAfterCall)],
    ['All-in', legal.maxTarget],
  ];
  const btn = 'rounded-xl py-3 font-bold text-sm active:scale-95 transition-transform';
  const act = (action) => send({ t: 'act', action });

  if (raising) {
    return (
      <div data-testid="friends-raise-panel" className="rounded-2xl p-3 space-y-3" style={{ background: '#121216', border: '1px solid #2a2a33' }}>
        <div className="grid grid-cols-4 gap-1.5">
          {presets.map(([label, v]) => (
            <button key={label} onClick={() => setTarget(v)} className="rounded-lg py-1.5 text-xs font-semibold"
              style={{ background: target === v ? '#78350f' : '#1f2937' }}>{label}</button>
          ))}
        </div>
        <input type="range" aria-label="Amount" min={legal.minTarget} max={legal.maxTarget} step={50} value={target}
          onChange={e => setTarget(clamp(Number(e.target.value)))} className="w-full" />
        <div className="grid grid-cols-3 gap-2">
          <button onClick={() => setRaising(false)} className={btn} style={{ background: '#1f2937' }}>Cancel</button>
          <button data-testid="friends-raise-confirm" onClick={() => act({ type: 'raise', amount: target })}
            className={`${btn} col-span-2`} style={{ background: 'linear-gradient(170deg,#78350f,#d97706 45%,#78350f)', color: '#fff7ed' }}>
            {target >= legal.maxTarget ? `All-in ${fmtChips(target)}` : legal.betLabel === 'Bet' ? `Bet ${fmtChips(target)}` : `Raise to ${fmtChips(target)}`}
          </button>
        </div>
      </div>
    );
  }
  return (
    <div data-testid="friends-actions" className="grid grid-cols-3 gap-2">
      <button data-testid="friends-fold" onClick={() => act({ type: 'fold' })} className={btn}
        style={{ background: 'linear-gradient(170deg,#7f1d1d,#991b1b 45%,#7f1d1d)', color: '#fecaca' }}>Fold</button>
      {facing ? (
        <button data-testid="friends-call" onClick={() => act({ type: 'call' })} className={btn}
          style={{ background: 'linear-gradient(170deg,#1e3a8a,#2563eb 45%,#1e3a8a)', color: '#dbeafe' }}>
          {legal.toCall >= (me?.chips ?? 0) ? 'All-in' : 'Call'} {fmtChips(legal.toCall)}
        </button>
      ) : (
        <button data-testid="friends-check" onClick={() => act({ type: 'check' })} className={btn}
          style={{ background: 'linear-gradient(170deg,#1f2937,#374151 45%,#1f2937)', color: '#e5e7eb' }}>Check</button>
      )}
      <button data-testid="friends-raise" disabled={!legal.canRaise} onClick={() => { setTarget(legal.minTarget); setRaising(true); }} className={btn}
        style={legal.canRaise
          ? { background: 'linear-gradient(170deg,#78350f,#d97706 45%,#78350f)', color: '#fde68a' }
          : { background: '#1a1a1f', color: '#4b5563' }}>
        {legal.betLabel}
      </button>
    </div>
  );
}
