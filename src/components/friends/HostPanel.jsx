// Host controls at a friends table: give or take chips, set a stack to an exact
// amount, move a player to another seat, sit a player out, remove a player, and
// change the blinds and starting stack. Only the host sees this; every button
// sends a host-only message (friendSession.js hostDo), and the table tells
// everyone what changed. Tapping a player's seat opens it on just that player
// (with a way to the whole list); the Host button opens the whole list.
import { useEffect, useRef, useState } from 'react';
import { SeatAvatar } from '../shared/PlayerAvatars';
import { TitleTag } from '../shared/Cosmetics';
import { titleOf } from '../../engine/cosmetics';
import { botLook } from '../../ui/botLook';
import { botAvatarStyle } from '../../ui/theme';
import { fmtChips, FRIEND_MIN_STACK_BB, FRIEND_MAX_STACK } from '../../engine/friendTable';
import useDialogFocus from '../shared/useDialogFocus';
import useBackClose from '../shared/useBackClose';
import YourTurnStrip from '../shared/YourTurnStrip';
import { TURN_SECS, BANK_SECS } from '../../engine/friendServer';

const digitsOf = (raw) => String(raw ?? '').replace(/\D/g, '').replace(/^0+/, '').slice(0, 9);
const input = { background: '#111113', border: '1px solid var(--lobby-line)', color: '#fff' };
const quiet = { color: '#e5e7eb', borderColor: 'rgba(255,255,255,0.14)', background: 'rgba(255,255,255,0.04)' };

function Amount({ value, setValue, testid, label, placeholder }) {
  const digits = digitsOf(value);
  return (
    <input data-testid={testid} aria-label={label} inputMode="numeric" autoComplete="off"
      value={digits ? fmtChips(Number(digits)) : ''} placeholder={placeholder}
      onChange={e => setValue(digitsOf(e.target.value))}
      className="w-full rounded-lg px-3 py-2 text-base font-bold tabular-nums" style={input} />
  );
}

// One player's controls.
function PlayerControls({ seat, s, view, isMe, inHand, liveHand, send, muted, onMove }) {
  const [text, setText] = useState('');
  const [confirmKick, setConfirmKick] = useState(false);
  const n = Number(digitsOf(text));
  const stack = view.settings.startingStack;
  const quick = [
    { id: 'bb', label: `${fmtChips(view.settings.bigBlind * 10)}`, amount: view.settings.bigBlind * 10 },
    { id: 'half', label: `${fmtChips(Math.round(stack / 2))}`, amount: Math.round(stack / 2) },
    { id: 'stack', label: `${fmtChips(stack)}`, amount: stack },
  ];
  // Every message names this sit-down (sid): if the player has gone and someone
  // else took the seat meanwhile, the host's tap doesn't land on the newcomer.
  const sid = s.sid;
  const adjust = (sign) => { if (n > 0) { send({ t: 'adjustChips', seat, sid, delta: sign * n }); setText(''); } };
  const setExact = () => { if (n > 0 && n !== s.chips) { send({ t: 'setChips', seat, sid, chips: n }); setText(''); } };
  // Somewhere to move to: an empty seat nobody else is moving to.
  const saved = view.seats.map(x => x?.movingTo).filter(x => x != null);
  const canMove = view.seats.some((x, i) => !x && !saved.includes(i));
  const moving = s.movingTo != null;
  const btn = 'rounded-lg py-2 text-xs font-bold border disabled:opacity-40';
  return (
    <div data-testid={`friends-host-player-${seat}`} className="space-y-2 pt-2">
      <Amount value={text} setValue={setText} testid="friends-host-amount" label={`Chips for ${s.name}`} placeholder="Amount" />
      <div className="grid grid-cols-3 gap-2">
        {quick.map(q => (
          <button key={q.id} data-testid={`friends-host-quick-${q.id}`} onClick={() => setText(String(q.amount))}
            className="rounded-lg py-1.5 text-xs font-bold border tabular-nums"
            style={{ ...quiet, color: n === q.amount ? '#bbf7d0' : '#d1d5db', borderColor: n === q.amount ? '#166534' : quiet.borderColor }}>
            {q.label}
          </button>
        ))}
      </div>
      <div className="grid grid-cols-2 gap-2">
        <button data-testid="friends-host-take" disabled={!n} onClick={() => adjust(-1)} className={btn}
          style={{ color: '#fecaca', borderColor: '#7f1d1d', background: 'rgba(127,29,29,0.25)' }}>
          {n ? `Take ${fmtChips(n)}` : 'Take chips'}
        </button>
        <button data-testid="friends-host-give" disabled={!n} onClick={() => adjust(1)} className={btn}
          style={{ color: '#fff', borderColor: '#15803d', background: '#15803d' }}>
          {n ? `Give ${fmtChips(n)}` : 'Give chips'}
        </button>
      </div>
      <button data-testid="friends-host-set" disabled={!n || n === s.chips || inHand} onClick={setExact} className={`${btn} w-full`}
        style={{ color: '#fde68a', borderColor: 'rgba(240,165,0,0.45)', background: 'rgba(240,165,0,0.08)' }}>
        {n && !inHand ? `Set ${isMe ? 'your' : 'their'} stack to ${fmtChips(n)}` : `Set ${isMe ? 'your' : 'their'} stack to an amount`}
      </button>
      {inHand && (
        <p className="text-[11px]" style={{ color: '#9ca3af' }}>{isMe ? 'You’re' : `${s.name} is`} in this hand, so a give or take lands when it ends. An exact stack can be set once it’s over.</p>
      )}
      {moving ? (
        <div className="flex items-center gap-2">
          <p data-testid="friends-host-moving" className="flex-1 text-[11px]" style={{ color: '#fde68a' }}>
            {isMe ? 'You move' : `${s.name} moves`} to the new seat when this hand ends.
          </p>
          <button data-testid="friends-host-move-stay" onClick={() => send({ t: 'move', seat, sid, to: seat })} className={`${btn} px-3`} style={quiet}>
            Stay here
          </button>
        </div>
      ) : (
        <button data-testid="friends-host-move" disabled={!canMove} onClick={() => onMove?.(seat)} className={`${btn} w-full`} style={quiet}>
          {canMove ? (isMe ? 'Move to another seat' : `Move ${s.name} to another seat`) : 'No empty seat to move to'}
        </button>
      )}
      {liveHand && !moving && canMove && (
        <p className="text-[11px]" style={{ color: '#9ca3af' }}>A hand is on, so the move happens when it ends.</p>
      )}
      {!isMe && (
        <div className="flex gap-2">
          {!s.bot && !s.sittingOut && (
            <button data-testid="friends-host-sit-out" onClick={() => send({ t: 'hostSitOut', seat, sid })} className={`${btn} flex-1`} style={quiet}>
              {inHand ? 'Sit out after this hand' : 'Sit out'}
            </button>
          )}
          {confirmKick ? (
            <button data-testid="friends-host-kick-confirm" onClick={() => send({ t: 'kick', seat, sid })} className={`${btn} flex-1`}
              style={{ color: '#fff', borderColor: '#b91c1c', background: '#b91c1c' }}>
              {s.bot ? 'Yes, remove the bot' : `Yes, remove ${s.name}`}
            </button>
          ) : (
            <button data-testid="friends-host-kick" onClick={() => setConfirmKick(true)} className={`${btn} flex-1`}
              style={{ color: '#fca5a5', borderColor: 'rgba(248,113,113,0.4)', background: 'transparent' }}>
              {s.bot ? 'Remove bot' : 'Remove from table'}
            </button>
          )}
        </div>
      )}
      {!isMe && !s.bot && (
        <button data-testid="friends-host-mute" onClick={() => send({ t: 'mute', seat, sid, on: !muted })} className={`${btn} w-full`}
          style={muted ? { color: '#bbf7d0', borderColor: '#166534', background: 'rgba(22,101,52,0.2)' } : quiet}>
          {muted ? `Unmute ${s.name} in chat` : `Mute ${s.name} in chat`}
        </button>
      )}
      {confirmKick && !s.bot && (
        <p className="text-[11px]" style={{ color: '#9ca3af' }}>{s.name} leaves the table{inHand ? ' (folding this hand)' : ''} and can’t sit here again.</p>
      )}
    </div>
  );
}

// Blinds and starting stack. Applies now between hands, else from the next deal.
function TableSettings({ view, liveHand, send }) {
  const cur = { ...view.settings, ...(view.nextSettings || {}) };
  const [bbText, setBbText] = useState(String(cur.bigBlind));
  const [stackText, setStackText] = useState(String(cur.startingStack));
  const bb = Number(digitsOf(bbText));
  const stack = Number(digitsOf(stackText));
  const problem = !bb || bb < 2 ? 'The big blind must be at least 2.'
    : !stack ? 'Pick a starting stack.'
      : stack > FRIEND_MAX_STACK ? `The largest stack is ${fmtChips(FRIEND_MAX_STACK)}.`
        : stack < FRIEND_MIN_STACK_BB * bb ? `The stack must be at least ${FRIEND_MIN_STACK_BB} big blinds (${fmtChips(FRIEND_MIN_STACK_BB * bb)}).`
          : '';
  const changed = bb !== cur.bigBlind || stack !== cur.startingStack;
  return (
    <section className="space-y-2">
      <h3 className="text-xs uppercase tracking-[0.14em] font-semibold" style={{ color: 'rgba(240,165,0,0.75)' }}>Table</h3>
      <div className="grid grid-cols-2 gap-2">
        <label className="block">
          <span className="block text-[11px] mb-1" style={{ color: '#9ca3af' }}>Big blind</span>
          <Amount value={bbText} setValue={setBbText} testid="friends-host-bb" label="Big blind" placeholder={fmtChips(cur.bigBlind)} />
        </label>
        <label className="block">
          <span className="block text-[11px] mb-1" style={{ color: '#9ca3af' }}>Starting stack</span>
          <Amount value={stackText} setValue={setStackText} testid="friends-host-stack" label="Starting stack" placeholder={fmtChips(cur.startingStack)} />
        </label>
      </div>
      <p data-testid="friends-host-settings-note" className="text-[11px]" style={{ color: problem ? '#fca5a5' : '#9ca3af' }}>
        {problem || `Blinds ${fmtChips(Math.floor(bb / 2))}/${fmtChips(bb)}. The starting stack is also the most anyone can buy back in for.${liveHand ? ' Starts with the next hand.' : ''}`}
      </p>
      <button data-testid="friends-host-save-settings" disabled={!!problem || !changed}
        onClick={() => send({ t: 'settings', bigBlind: bb, startingStack: stack })}
        className="w-full rounded-lg py-2 text-xs font-bold disabled:opacity-40" style={{ color: '#fff', background: '#e03030' }}>
        Save table settings
      </button>
    </section>
  );
}

// The turn clock, the time bank and run it twice: each tap saves at once.
// clock: { turnSecs, bankSecs } as the table has them (meta).
function Pick({ label, options, value, onPick, testid }) {
  return (
    <div>
      <span className="block text-[11px] mb-1" style={{ color: '#9ca3af' }}>{label}</span>
      <div role="radiogroup" aria-label={label} className="flex gap-1.5" data-testid={testid}>
        {options.map(([v, text]) => (
          <button key={String(v)} type="button" role="radio" aria-checked={value === v} data-value={String(v)}
            onClick={() => value !== v && onPick(v)}
            className="flex-1 rounded-lg py-1.5 text-xs font-bold border"
            style={value === v ? { color: '#fff', background: '#e03030', borderColor: '#e03030' } : quiet}>
            {text}
          </button>
        ))}
      </div>
    </div>
  );
}

// People watching by the link (no seat): name, Mute, Remove. They go by a key
// the server made for this table (never an id). watcherChat: the table setting.
function Watchers({ list, watcherChat, send, focus }) {
  const ref = useRef(null);
  const [confirm, setConfirm] = useState(null);
  useEffect(() => { if (focus) ref.current?.scrollIntoView?.({ block: 'nearest' }); }, [focus]);
  const btn = 'rounded-lg px-3 py-1.5 text-xs font-bold border';
  return (
    <section ref={ref} className="space-y-2" data-testid="friends-host-watchers">
      <h3 className="text-xs uppercase tracking-[0.14em] font-semibold" style={{ color: 'rgba(240,165,0,0.75)' }}>Watchers</h3>
      {list.length === 0 && <p className="text-[11px]" style={{ color: '#9ca3af' }}>Nobody is watching right now.</p>}
      {list.map(w => (
        <div key={w.key} data-testid="friends-host-watcher" data-name={w.name} className="flex items-center gap-2">
          <span className="flex-1 min-w-0 text-sm text-white truncate">{w.name}{w.muted ? <span className="text-[11px]" style={{ color: '#9ca3af' }}> · muted</span> : null}</span>
          <button type="button" data-testid="friends-host-watcher-mute" onClick={() => send({ t: 'muteWatcher', watcherKey: w.key, on: !w.muted })}
            className={btn} style={w.muted ? { color: '#bbf7d0', borderColor: '#166534', background: 'rgba(22,101,52,0.2)' } : quiet}>
            {w.muted ? 'Unmute' : 'Mute'}
          </button>
          {confirm === w.key ? (
            <button type="button" data-testid="friends-host-watcher-remove-confirm" onClick={() => { setConfirm(null); send({ t: 'removeWatcher', watcherKey: w.key }); }}
              className={btn} style={{ color: '#fff', borderColor: '#b91c1c', background: '#b91c1c' }}>Yes, remove</button>
          ) : (
            <button type="button" data-testid="friends-host-watcher-remove" onClick={() => setConfirm(w.key)}
              className={btn} style={{ color: '#fca5a5', borderColor: 'rgba(248,113,113,0.4)', background: 'transparent' }}>Remove</button>
          )}
        </div>
      ))}
      <Pick label="Watchers can chat" testid="friends-host-watcher-chat" value={watcherChat !== false}
        options={[[true, 'On'], [false, 'Off']]} onPick={(v) => send({ t: 'settings', watcherChat: v })} />
      <p className="text-[11px]" style={{ color: '#9ca3af' }}>Someone you remove can’t watch or sit at this table again.</p>
    </section>
  );
}

// A Sit & Go at this table (engine/friendSng.js): rising blinds, no rebuys, prizes.
function SitAndGo({ view, liveHand, send, server }) {
  const [speed, setSpeed] = useState('regular');
  if (!server) return null;
  const g = view.sng;
  const ins = view.seats.filter(x => x && !x.sittingOut && !x.away && !x.leaving);
  const canStart = !liveHand && ins.length >= 2 && ins.some(x => !x.bot);
  return (
    <section className="space-y-2" data-testid="friends-host-sng">
      <h3 className="text-xs uppercase tracking-[0.14em] font-semibold" style={{ color: 'rgba(240,165,0,0.75)' }}>Sit &amp; Go</h3>
      {g?.active ? (
        <>
          <p className="text-[12px] text-gray-200" data-testid="friends-host-sng-status">Level {g.level} · blinds {fmtChips(g.sb)}/{fmtChips(g.bb)} · {g.left} of {g.entrants} left.</p>
          <button type="button" data-testid="friends-host-sng-stop" disabled={liveHand} onClick={() => send({ t: 'stopSng' })}
            className="w-full rounded-lg py-2 text-xs font-bold border" style={quiet}>
            {liveHand ? 'Stop it after this hand (between hands)' : 'Stop the Sit & Go'}
          </button>
        </>
      ) : (
        <>
          <p className="text-[11px]" style={{ color: '#9ca3af' }}>
            Everyone seated starts on {fmtChips(view.settings.startingStack)}, the blinds go up every {speed === 'turbo' ? 4 : 8} hands and there are no rebuys.
            Winner takes the chips with 2 or 3 players; with 4 or more, 65% and 35%. Play chips only.
          </p>
          <Pick label="Speed" testid="friends-host-sng-speed" value={speed} options={[['regular', 'Regular'], ['turbo', 'Turbo']]} onPick={setSpeed} />
          <button type="button" data-testid="friends-host-sng-start" disabled={!canStart} onClick={() => send({ t: 'startSng', speed })}
            className="w-full rounded-lg py-2 text-xs font-bold" style={canStart ? { color: '#fff', background: '#e03030' } : { ...quiet, opacity: 0.6 }}>
            {liveHand ? 'Start a Sit & Go (between hands)' : `Start a Sit & Go with ${ins.length} players`}
          </button>
        </>
      )}
    </section>
  );
}

function TimingSettings({ view, clock, send }) {
  if (!clock) return null;
  return (
    <section className="space-y-2" data-testid="friends-host-timing">
      <h3 className="text-xs uppercase tracking-[0.14em] font-semibold" style={{ color: 'rgba(240,165,0,0.75)' }}>Turns</h3>
      <Pick label="Time for each turn" testid="friends-host-turn" value={clock.turnSecs || 30}
        options={TURN_SECS.map(v => [v, `${v}s`])} onPick={(v) => send({ t: 'settings', turnSecs: v })} />
      <Pick label="Time bank (extra time each player can use once, for the whole table)" testid="friends-host-bank" value={clock.bankSecs || 0}
        options={BANK_SECS.map(v => [v, v ? `${v}s` : 'Off'])} onPick={(v) => send({ t: 'settings', bankSecs: v })} />
      <Pick label="Run it twice (an all-in before the river deals two boards, each wins half the pot; it runs once if a player still in picked Once in Settings)" testid="friends-host-run-twice"
        value={!!view.settings.runTwice} options={[[false, 'Off'], [true, 'On']]} onPick={(v) => send({ t: 'settings', runTwice: v })} />
      <Pick label="Rabbit hunt (when a hand ends early, show the cards that would have come)" testid="friends-host-rabbit"
        value={!!view.settings.rabbitHunt} options={[[false, 'Off'], [true, 'On']]} onPick={(v) => send({ t: 'settings', rabbitHunt: v })} />
      <p className="text-[11px]" style={{ color: '#9ca3af' }}>Changes start with the next turn or hand. Setting the time bank fills everyone’s bank again.</p>
    </section>
  );
}

export default function HostPanel({ view, focusSeat, send, onClose, onMove, chatMuted = [], clock = null, watchers = null, watcherChat = true, focusWatchers = false, onHands = null }) {
  const dialogRef = useDialogFocus();
  useBackClose(onClose);
  const [open, setOpen] = useState(focusSeat ?? null);
  // Opened from a seat: just that player until "All players and table".
  const [only, setOnly] = useState(focusSeat ?? null);
  const single = only != null && !!view.seats[only];
  const h = view.hand;
  const liveHand = !!h && !h.result;
  const seats = view.seats.map((s, i) => ({ s, i })).filter(x => x.s);
  const status = (s, i) => [
    s.bot ? 'bot' : null,
    s.away ? 'away' : s.sittingOut ? 'sitting out' : null,
    s.chips === 0 ? 'out of chips' : null,
    chatMuted[i] ? 'muted in chat' : null,
    liveHand && h.players[i] && !h.players[i].folded ? 'in hand' : null,
    s.movingTo != null ? 'moving seats after this hand' : null,
  ].filter(Boolean).join(' · ');
  const shown = single ? seats.filter(x => x.i === only) : seats;

  return (
    <div ref={dialogRef} data-testid="friends-host-panel" role="dialog" aria-modal="true" aria-label="Host controls"
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center" style={{ background: 'rgba(0,0,0,0.6)' }}
      onClick={onClose}>
      <div className="w-full max-w-sm rounded-t-2xl sm:rounded-2xl border p-4 space-y-4 overflow-y-auto"
        style={{ background: '#141418', borderColor: 'rgba(255,255,255,0.1)', maxHeight: '88vh' }}
        onClick={e => e.stopPropagation()}>
        <YourTurnStrip onBack={onClose} className="-mx-4 -mt-4 rounded-t-2xl" />
        <div className="flex items-center justify-between gap-2">
          <p className="min-w-0 truncate text-sm font-bold text-white">{single ? `Host controls · ${view.seats[only].name}${only === view.mySeat ? ' (you)' : ''}` : 'Host controls'}</p>
          <button data-testid="friends-host-close" onClick={onClose} className="text-xs px-3 py-1.5 rounded-lg border" style={quiet}>Done</button>
        </div>

        {/* Hands and ledger, any time (on the table it waits for the hand to end). */}
        {onHands && !single && (
          <button type="button" data-testid="friends-host-hands" onClick={() => { onClose(); onHands(); }}
            className="w-full rounded-lg py-2 text-xs font-bold border" style={quiet}>
            Hands and ledger
          </button>
        )}

        <section className="space-y-1">
          {!single && <h3 className="text-xs uppercase tracking-[0.14em] font-semibold" style={{ color: 'rgba(240,165,0,0.75)' }}>Players</h3>}
          {shown.map(({ s, i }) => {
            const expanded = single || open === i;
            const isMe = i === view.mySeat;
            const pend = s.pendingChips || 0;
            return (
              <div key={i} className="rounded-xl px-3 py-2" style={{ background: expanded ? 'rgba(255,255,255,0.05)' : 'transparent' }}>
                <button data-testid={`friends-host-row-${i}`} onClick={() => { if (!single) setOpen(open === i ? null : i); }}
                  className="w-full flex items-center gap-3 text-left" aria-expanded={expanded}>
                  {s.bot
                    ? <span style={botAvatarStyle(botLook(s.avatar).color, 28, false)}>{botLook(s.avatar).emoji}</span>
                    : <SeatAvatar avatarId={s.avatar} size={28} look={s.look} showTable={false} />}
                  <span className="flex-1 min-w-0">
                    <span className="block text-sm font-semibold text-white truncate">{s.name}{isMe ? ' (you)' : ''}</span>
                    {titleOf(s.look) && <span className="block"><TitleTag title={titleOf(s.look)} size={9} /></span>}
                    <span className="block text-[11px]" style={{ color: '#9ca3af' }}>{status(s, i) || 'playing'}</span>
                  </span>
                  <span className="text-right">
                    <span data-testid={`friends-host-chips-${i}`} className="block text-sm font-bold tabular-nums" style={{ color: '#f5c518' }}>{fmtChips(s.chips)}</span>
                    {pend !== 0 && (
                      <span data-testid={`friends-host-pending-${i}`} className="block text-[10px] tabular-nums" style={{ color: pend > 0 ? '#86efac' : '#fca5a5' }}>
                        {pend > 0 ? '+' : '−'}{fmtChips(Math.abs(pend))} after hand
                      </span>
                    )}
                  </span>
                </button>
                {expanded && (
                  // Keyed by the sit-down: a new player in this seat starts with fresh controls
                  // (no half-typed amount or "Yes, remove" left over from the last one).
                  <PlayerControls key={`${i}:${s.sid ?? ''}`} seat={i} s={s} view={view} isMe={isMe} muted={!!chatMuted[i]} liveHand={liveHand}
                    inHand={liveHand && !!h.players[i] && !h.players[i].folded} send={send} onMove={onMove} />
                )}
              </div>
            );
          })}
        </section>

        {single ? (
          <button data-testid="friends-host-all" onClick={() => { setOpen(only); setOnly(null); }}
            className="w-full rounded-lg py-2 text-xs font-bold border" style={quiet}>
            All players and table settings
          </button>
        ) : (
          <>
            {watchers && <Watchers list={watchers} watcherChat={watcherChat} send={send} focus={focusWatchers} />}
            <SitAndGo view={view} liveHand={liveHand} send={send} server={!!clock} />
            <TableSettings view={view} liveHand={liveHand} send={send} />
            <TimingSettings view={view} clock={clock} send={send} />
          </>
        )}
      </div>
    </div>
  );
}
