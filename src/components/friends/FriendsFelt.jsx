// The Friends table drawn the way the Bots table is: the same oval PokerTable,
// PlayerSeat seats around the rail (placed by fitSeatLayout), gold chip counts,
// ChipStack bet piles, the pot pill and the same chip flights: a bet flies from
// the seat to the felt, bets slide into the pot when a street ends, and the pot
// flies to the winners. Your own seat sits under the table like the Bots hero.
//
// The host sends a fresh view after every change, so the flights are worked out
// here by comparing each view with the one before it.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Card from '../shared/Card';
import ChipStack from '../shared/ChipStack';
import PlayerSeat from '../shared/PlayerSeat';
import PokerTable from '../shared/PokerTable';
import WinBanner from '../shared/WinBanner';
import { SeatAvatar } from '../shared/PlayerAvatars';
import { HERO_AVATAR, CHIP_TEXT, botAvatarStyle } from '../../ui/theme';
import { botLook } from '../../ui/botLook';
import { fitSeatLayout, SEAT_SIZES } from '../../ui/seatLayout';
import { collectVars, aimAtPot } from '../../ui/chipFlight';
import { COLLECT_CLEAR_MS, COLLECT_LANDED_MS } from '../../ui/winMoment';
import { fmt } from '../../engine/constants';

// A 9-seat table needs a taller oval than the Bots one (220px) for eight seats to
// fit around it without touching. Everything on the felt moves down by the same
// 30px so the board and pot stay in the middle.
export const FRIEND_FELT_H = 280;
const SHIFT = (FRIEND_FELT_H - 220) / 2;
const BOARD_TOP = 52 + SHIFT;
const POT_TOP = 118 + SHIFT;
const POT_FROM_CENTRE = POT_TOP + 13 - (FRIEND_FELT_H - 40) / 2; // pot pill centre below the felt's centre
const HERO_BET_FROM_CENTRE = (FRIEND_FELT_H - 40) / 2 - 14 - 12;  // your bet pile (bottom 14) below the centre

const BET_FLY_MS = 360;
const COLLECT_MS = COLLECT_CLEAR_MS;   // the piles come off the table (and the pot grows) when they land
const POT_FLY_MS = 850;

function centreOffset(layout, p) {
  return { left: `calc(50% + ${p.x - layout.tableW / 2}px)`, top: `calc(50% + ${p.y - layout.tableH / 2}px)` };
}
function seatStyle(layout, i) {
  const p = layout.seats[i];
  return { position: 'absolute', ...centreOffset(layout, p), transform: 'translate(-50%, -50%)', zIndex: 5 };
}
function chipStyle(layout, i) {
  const p = layout.chips[i];
  return { position: 'absolute', ...centreOffset(layout, p), transform: 'translate(-50%, -50%)' };
}
function chipToPot(layout, i) {
  const p = layout.chips[i];
  return { dx: -(p.x - layout.tableW / 2), dy: POT_FROM_CENTRE - (p.y - layout.tableH / 2) };
}

// A seat's avatar: a person's chosen avatar, or a bot's emoji ring (as on the Bots tab).
function Avatar({ seat, size, folded = false }) {
  if (seat?.bot) {
    const look = botLook(seat.avatar);
    return <div data-testid="bot-avatar" style={botAvatarStyle(look.color, size, folded)}>{look.emoji}</div>;
  }
  return <SeatAvatar avatarId={seat?.avatar} size={size} />;
}

// The small tag on a bot's seat. For the host it's the button that takes the bot off.
function BotTag({ seat, canRemove, send }) {
  const style = {
    position: 'absolute', top: -6, right: -10, zIndex: 8, fontSize: 8, fontWeight: 800, lineHeight: '14px',
    padding: '0 5px', borderRadius: 999, letterSpacing: '0.06em',
    background: canRemove ? 'rgba(17,24,39,0.95)' : 'rgba(99,102,241,0.85)', color: canRemove ? '#e5e7eb' : '#fff',
    border: canRemove ? '1px solid #4b5563' : 'none',
  };
  if (!canRemove) return <span data-testid={`friends-bot-tag-${seat}`} style={style}>BOT</span>;
  return (
    <button data-testid={`friends-remove-bot-${seat}`} aria-label="Remove this bot" title="Remove this bot"
      onClick={(e) => { e.stopPropagation(); send({ t: 'removeBot', seat }); }} style={style}>
      BOT ✕
    </button>
  );
}

const POSITION = (h, seat) => (!h ? null : h.dealer === seat ? 'BTN' : h.sb === seat ? 'SB' : h.bb === seat ? 'BB' : null);
const shortName = (name, max) => (name.length > max ? `${name.slice(0, max - 1)}…` : name);

export default function FriendsFelt({ view, meta, stamp, send, onSit, onManageSeat }) {
  const h = view.hand;
  const n = view.seats.length;
  // Your seat is at the bottom. Before you sit, the bottom is the first open seat,
  // so you can take it from there.
  const firstOpen = view.seats.findIndex(s => !s);
  const anchor = view.mySeat >= 0 ? view.mySeat : firstOpen >= 0 ? firstOpen : Math.max(0, meta.hostSeat);
  const others = useMemo(() => Array.from({ length: n - 1 }, (_, k) => (anchor + k + 1) % n), [anchor, n]);

  // ── Seat layout (same fit as the Bots table) ──────────────────────────────
  const [areaW, setAreaW] = useState(360);
  const obs = useRef(null);
  const areaRef = useCallback((node) => {
    obs.current?.disconnect();
    obs.current = null;
    if (!node) return;
    setAreaW(node.clientWidth);
    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(entries => { const w = entries[0]?.contentRect?.width; if (w) setAreaW(w); });
      ro.observe(node);
      obs.current = ro;
    }
  }, []);
  const layout = useMemo(() => fitSeatLayout({ containerW: areaW, botCount: n - 1, tableH: FRIEND_FELT_H }), [areaW, n]);
  const layoutIndex = (seat) => others.indexOf(seat);

  // ── Chip flights, worked out from the change between two views ────────────
  const prev = useRef(null);
  const timers = useRef([]);
  const [flights, setFlights] = useState({});    // seat → { id, amount }: a bet flying seat → felt
  const [ghosts, setGhosts] = useState(null);     // { id, bets: [{ seat, amount }] }: bets sliding into the pot
  const [potWin, setPotWin] = useState(null);     // pot → winners
  const [paying, setPaying] = useState(false);    // the pot has left the middle
  const [pending, setPending] = useState({});     // seat → winnings not yet landed (not counted in the stack yet)
  const [banner, setBanner] = useState(null);
  const [flash, setFlash] = useState(null);
  const later = (fn, ms) => { timers.current.push(setTimeout(fn, ms)); };
  useEffect(() => () => timers.current.forEach(clearTimeout), []);

  useEffect(() => {
    const p = prev.current;
    const bets = {}, inv = {};
    if (h) Object.entries(h.players).forEach(([k, q]) => { bets[k] = q.streetBet; inv[k] = q.invested; });
    prev.current = h ? { num: h.num, street: h.street, result: !!h.result, bets, inv } : null;

    const reset = () => {
      timers.current.forEach(clearTimeout); timers.current = [];
      setFlights({}); setGhosts(null); setPotWin(null); setPaying(false); setPending({}); setBanner(null);
    };
    if (!h || !p || p.num !== h.num) { reset(); if (h && p && p.num !== h.num) setFlash(null); return; }

    const id = Date.now();
    const streetOver = p.street !== h.street || (!!h.result && !p.result);

    // A bet that grew on this street flies in from its seat.
    if (!streetOver) {
      Object.keys(bets).forEach(k => {
        if (bets[k] > (p.bets[k] ?? 0)) {
          const fid = id + Number(k);
          setFlights(f => ({ ...f, [k]: { id: fid, amount: bets[k] } }));
          later(() => setFlights(f => (f[k]?.id === fid ? (({ [k]: _, ...rest }) => rest)(f) : f)), BET_FLY_MS);
        }
      });
    }

    // The street ended: what everyone put in on it slides into the pot. The last
    // action (the call that closed it) is already in the pot in the new view, so
    // it is added from what that player put in since.
    let swept = [];
    if (streetOver) {
      swept = Object.keys(p.bets)
        .map(k => ({ seat: Number(k), amount: (p.bets[k] || 0) + Math.max(0, (inv[k] ?? 0) - (p.inv[k] ?? 0)) }))
        .filter(b => b.amount > 0);
      setFlights({});
      if (swept.length) {
        // The pot keeps its old amount until the piles land on it, as in Bots.
        const swTotal = swept.reduce((t, b) => t + b.amount, 0);
        const nowPot = h.result ? h.result.winners.reduce((t, w) => t + w.amount, 0) : h.pot;
        setGhosts({ id, bets: swept, potBefore: Math.max(0, nowPot - swTotal) });
        later(() => setGhosts(g => (g?.id === id ? null : g)), COLLECT_MS);
      }
    }

    // The hand is over: the pot flies to the winners, and their stacks count it
    // when it lands.
    if (h.result && !p.result) {
      const wins = h.result.winners.filter(w => w.amount > 0);
      const pend = {};
      wins.forEach(w => { pend[w.seat] = (pend[w.seat] || 0) + w.amount; });
      setPending(pend);
      const meIn = view.mySeat >= 0 && !!h.players[view.mySeat];
      const mine = wins.find(w => w.seat === view.mySeat);
      if (mine && h.result.showdown) {
        const net = mine.amount - (h.players[view.mySeat]?.invested ?? 0);
        setBanner({ handName: mine.handName, amount: Math.max(0, net) });
      }
      later(() => {
        setGhosts(null);
        setPaying(true);
        setPotWin(wins.map((w, i) => ({
          id: id * 10 + i, amount: w.amount, seatId: w.seat, animClass: 'chip-fly-pot-target',
          to: w.seat === view.mySeat ? '[data-mode="friends"] [data-testid="chip-player"]' : `[data-testid="friends-seat-${w.seat}"]`,
        })));
        later(() => {
          setPotWin(null); setPending({}); setBanner(null);
          if (meIn) setFlash(mine ? 'win' : 'lose');
        }, POT_FLY_MS);
      }, swept.length ? COLLECT_LANDED_MS : 150);
    }
  }, [stamp]); // eslint-disable-line react-hooks/exhaustive-deps

  const chipsAt = (seat) => Math.max(0, (view.seats[seat]?.chips ?? 0) - (pending[seat] || 0));
  const resultPot = h?.result ? h.result.winners.reduce((t, w) => t + w.amount, 0) : 0;
  const pot = !h ? 0 : ghosts ? ghosts.potBefore : h.result ? (paying ? 0 : resultPot) : h.pot;
  const sitBtn = (seat, size) => (
    <button data-testid={`friends-sit-${seat}`} onClick={() => (onSit ? onSit(seat) : send({ t: 'sit', seat }))}
      className="rounded-full text-[10px] font-bold leading-tight"
      style={{ width: size, height: size, background: 'rgba(224,48,48,0.9)', border: '2px solid #fca5a5', color: '#fff' }}>
      Sit here
    </button>
  );
  const openSpot = (size) => (
    <div className="rounded-full flex items-center justify-center text-[9px]"
      style={{ width: size, height: size, border: '1.5px dashed rgba(255,255,255,0.18)', color: '#6b7280' }}>
      Open
    </div>
  );
  // The host can put a bot in any empty seat.
  const addBotBtn = (seat, size) => (
    <button data-testid={`friends-add-bot-${seat}`} onClick={() => send({ t: 'addBot', seat })} aria-label="Add a bot to this seat"
      className="rounded-full flex flex-col items-center justify-center text-[9px] font-bold leading-tight"
      style={{ width: size, height: size, border: '1.5px dashed rgba(165,180,252,0.6)', color: '#c7d2fe', background: 'rgba(99,102,241,0.12)' }}>
      <span style={{ fontSize: 13, lineHeight: 1 }}>+</span>Bot
    </button>
  );
  const hostSeated = meta.isHost && view.mySeat >= 0;
  const smallAvatar = layout.variant === 'top' ? 32 : 28;

  // ── Your seat, under the table ────────────────────────────────────────────
  const me = view.mySeat >= 0 ? view.seats[view.mySeat] : null;
  const myP = me && h ? h.players[view.mySeat] : null;
  const anchorSeat = view.seats[anchor];

  let hero;
  if (me) {
    hero = myP ? (
      <PlayerSeat
        variant="hero"
        avatarNode={<SeatAvatar avatarId={me.avatar} size={HERO_AVATAR.size} />}
        cards={myP.hole || []}
        faceDown={false}
        dealKey={h.num}
        seatId="player"
        chips={chipsAt(view.mySeat)}
        name={`${me.name} (you)`}
        // No hand-strength label at a friends table: reading your hand is part of the game.
        label=""
        folded={myP.folded}
        chipFlash={flash}
        position={POSITION(h, view.mySeat)}
      />
    ) : (
      // Seated but not in this hand (or no hand yet): no cards to show.
      <div className="flex flex-col items-center gap-1">
        <SeatAvatar avatarId={me.avatar} size={HERO_AVATAR.size} />
        <span key={flash || 'none'} data-testid="chip-player" style={CHIP_TEXT.lg}
          className={flash === 'win' ? 'chip-flash-win' : flash === 'lose' ? 'chip-flash-lose' : ''}>{fmt(me.chips)}</span>
        <span style={{ fontSize: 9, color: '#6b7280', fontWeight: 600, letterSpacing: '0.12em', textTransform: 'uppercase' }}>
          {me.name} (you){me.chips === 0 ? ' · out of chips' : me.sittingOut ? ' · sitting out' : h ? ' · next hand' : ''}
        </span>
      </div>
    );
  } else if (!anchorSeat) {
    hero = <div className="flex justify-center py-2">{sitBtn(anchor, 64)}</div>;
  } else {
    // A full table, watching: the seat at the bottom belongs to someone else.
    const ap = h?.players?.[anchor];
    hero = (
      <PlayerSeat variant="opp" avatarNode={<Avatar seat={anchorSeat} size={46} />}
        cards={ap?.hole || []} faceDown={!ap?.hole} dealKey={h?.num ?? 0} seatId={anchor}
        chips={chipsAt(anchor)} name={anchorSeat.name} />
    );
  }

  const heroInHand = !!myP;
  // How far the lowest seat around the rail reaches below the padded table area.
  const seatH = SEAT_SIZES[layout.variant]?.h ?? 0;
  const sideBelow = Math.max(0, Math.ceil(Math.max(0, ...layout.seats.map(q => q.y + seatH / 2)) - layout.tableH - layout.padBottom) + 6);
  const showBets = h && !h.result && !ghosts;

  return (
    <div>
      <div ref={areaRef} style={{ paddingTop: layout.padTop, paddingBottom: layout.padBottom }}>
        <div className="relative mx-auto" style={{ width: layout.tableW, maxWidth: '100%' }}>
          <PokerTable
            height={FRIEND_FELT_H}
            potTop={POT_TOP}
            pot={pot}
            potWinAnim={potWin}
            playerBetAnim={heroInHand && flights[view.mySeat]
              ? { id: flights[view.mySeat].id, amount: flights[view.mySeat].amount, from: '[data-mode="friends"] [data-testid="chip-player"]' }
              : null}
          >
            {/* Everyone else, around the rail */}
            {others.map(seat => {
              const i = layoutIndex(seat);
              const s = view.seats[seat];
              if (!s) {
                return (
                  <div key={`open-${seat}`} style={seatStyle(layout, i)}>
                    {view.mySeat < 0 ? sitBtn(seat, smallAvatar + 22) : hostSeated ? addBotBtn(seat, smallAvatar + 10) : openSpot(smallAvatar + 4)}
                  </div>
                );
              }
              const p = h?.players?.[seat];
              const away = s.away || meta.connected?.[seat] === false;
              const out = !away && s.sittingOut && !p;
              return (
                <div key={`seat-${seat}`} data-testid={`friends-seat-${seat}`} data-bot={s.bot ? 'true' : undefined}
                  // The host taps a seat to manage that player (Host controls).
                  {...(onManageSeat ? { role: 'button', tabIndex: 0, 'aria-label': `Manage ${s.name}`, onClick: () => onManageSeat(seat),
                    onKeyDown: (e) => { if (e.key === 'Enter') onManageSeat(seat); } } : {})}
                  style={{ ...seatStyle(layout, i), opacity: (away || s.sittingOut) && !p ? 0.6 : 1, cursor: onManageSeat ? 'pointer' : undefined }}>
                  {s.bot && <BotTag seat={seat} canRemove={meta.isHost && !s.leaving} send={send} />}
                  <PlayerSeat
                    variant={layout.variant}
                    avatarNode={<Avatar seat={s} size={smallAvatar} folded={!!p?.folded} />}
                    cards={p?.hole || []}
                    faceDown={!p?.hole}
                    showCards={!!p}
                    dealKey={h?.num ?? 0}
                    seatId={seat}
                    chips={chipsAt(seat)}
                    name={shortName(s.name, layout.variant === 'top' ? 10 : 8)}
                    folded={!!p?.folded}
                    position={POSITION(h, seat)}
                    acting={!!h && !h.result && h.toAct === seat}
                    lastAction={away ? 'Away' : out ? 'Sitting out' : h?.result ? null : p?.lastAction || null}
                  />
                </div>
              );
            })}

            {/* Bet piles on the felt */}
            {showBets && others.map(seat => {
              const p = h.players[seat];
              if (!p || p.streetBet <= 0 || flights[seat]) return null;
              return (
                <div key={`bet-${h.num}-${seat}`} data-testid={`friends-bet-${seat}`} style={chipStyle(layout, layoutIndex(seat))}>
                  <div className="chip-post"><ChipStack amount={p.streetBet} size="sm" /></div>
                </div>
              );
            })}
            {showBets && heroInHand && myP.streetBet > 0 && !flights[view.mySeat] && (
              <div key={`bet-${h.num}-me`} data-testid={`friends-bet-${view.mySeat}`} className="absolute left-1/2 -translate-x-1/2" style={{ bottom: 14 }}>
                <div className="chip-post"><ChipStack amount={myP.streetBet} size="sm" /></div>
              </div>
            )}

            {/* Bets flying from a seat to the felt (yours goes through PokerTable) */}
            {Object.entries(flights).map(([k, f]) => {
              const seat = Number(k);
              if (seat === view.mySeat) return null;
              const i = layoutIndex(seat);
              if (i < 0) return null;
              return (
                <div key={`fly-${f.id}`} data-testid={`friends-fly-${seat}`} style={{ ...chipStyle(layout, i), pointerEvents: 'none', zIndex: 20 }}>
                  <div ref={node => {
                         if (!node) return;
                         const seatEl = node.closest('[data-testid="poker-table"]')?.querySelector(`[data-testid="friends-seat-${seat}"]`);
                         if (!seatEl) return;
                         const a = node.parentElement.getBoundingClientRect(), b = seatEl.getBoundingClientRect();
                         node.style.setProperty('--fx', `${Math.round(b.left + b.width / 2 - (a.left + a.width / 2))}px`);
                         node.style.setProperty('--fy', `${Math.round(b.top + b.height / 2 - (a.top + a.height / 2))}px`);
                       }}
                       style={{ animation: 'chip-arc-opp 340ms var(--ease-out-soft) both' }}>
                    <ChipStack amount={f.amount} size="sm" />
                  </div>
                </div>
              );
            })}

            {/* The street's bets sliding into the pot */}
            {ghosts?.bets.map(b => {
              const isMe = b.seat === view.mySeat;
              const i = layoutIndex(b.seat);
              if (!isMe && i < 0) return null;
              return (
                <div key={`out-${ghosts.id}-${b.seat}`}
                  className={isMe ? 'absolute left-1/2 -translate-x-1/2' : undefined}
                  style={isMe ? { bottom: 14 } : chipStyle(layout, i)}>
                  {/* Aimed from where the pile is on screen (aimAtPot); the layout math is
                      only the fallback: it sent some piles about 45px wide of the pot. */}
                  <div className="chip-collect-to-pot" ref={aimAtPot} style={collectVars(isMe ? { dx: 0, dy: POT_FROM_CENTRE - HERO_BET_FROM_CENTRE } : chipToPot(layout, i))}>
                    <ChipStack amount={b.amount} size="sm" />
                  </div>
                </div>
              );
            })}

            {/* Board */}
            {h && h.board.length > 0 && (
              <div data-testid="friends-board" className="absolute left-1/2 -translate-x-1/2 flex gap-1.5" style={{ top: BOARD_TOP }}>
                {h.board.map((c, i) => (
                  <Card key={`${h.num}-c${i}`} card={c} size="sm" animDelay={i < 3 ? i * 150 : 0} />
                ))}
              </div>
            )}

            <WinBanner win={banner} />
          </PokerTable>
        </div>
      </div>

      {/* Your seat. It is at least as tall as the seats that hang below the
          table beside it, so the status line under it never runs into them. */}
      <div data-testid={view.mySeat >= 0 ? `friends-seat-${view.mySeat}` : undefined}
        style={{ minHeight: sideBelow, paddingTop: heroInHand ? 0 : 6 }}>
        <div data-testid="friends-my-cards" data-cards={myP?.hole?.length ?? 0}>{hero}</div>
      </div>
    </div>
  );
}
