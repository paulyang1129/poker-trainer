// The Friends table drawn the way the Bots table is: the same oval PokerTable,
// PlayerSeat seats around the rail (placed by fitSeatLayout), gold chip counts,
// ChipStack bet piles, the pot pill and the same chip flights: a bet flies from
// the seat to the felt, bets slide into the pot when a street ends, and the pot
// flies to the winners. Your own seat sits under the table like the Bots hero.
//
// The host sends a fresh view after every change, so the flights are worked out
// here by comparing each view with the one before it.
import { useEffect, useMemo, useRef, useState } from 'react';
import Card from '../shared/Card';
import ChipStack from '../shared/ChipStack';
import PlayerSeat from '../shared/PlayerSeat';
import PokerTable from '../shared/PokerTable';
import WinBanner from '../shared/WinBanner';
import { SeatAvatar } from '../shared/PlayerAvatars';
import { HERO_AVATAR, CHIP_TEXT, botAvatarStyle } from '../../ui/theme';
import { botLook } from '../../ui/botLook';
import { fitSeatLayout, feltSpots, BOARD_CARD_H, DESK_TABLE_MAX_W, DESK_TABLE_HS, DESK_MIN_SHARE, DESK_SEAT_PAD, DESK_TABLE_ASPECT } from '../../ui/seatLayout';
import { useDesktop, useDeskScale, useSideLayout, useTableRoom } from '../shared/useTableFit';
import SceneScale from '../shared/SceneScale';
import { sceneScaleOf } from '../../ui/sceneScale';
import { collectVars, aimAtPot } from '../../ui/chipFlight';
import { COLLECT_CLEAR_MS, COLLECT_LANDED_MS } from '../../ui/winMoment';
import useMoney from '../shared/useMoney';
import { titleOf } from '../../engine/cosmetics';
import SeatShop from '../shared/SeatShop';

// The table writes "Raise 19,200" for a raise to 19,200; the seat says "Raise
// to 19,200", as Bots seats do, so it can't be read as raising by that much.
export const seatActionText = (a) => (a ? a.replace(/^Raise (?=\d)/, 'Raise to ') : null);

// A 9-seat table needs a taller oval than the Bots one (220px) for eight seats to
// fit around it without touching; when the screen is short, shorter seats let it
// come down to 220. Everything on the felt moves with the height (feltSpots) so
// the board and pot stay in the middle. On a computer screen the table may grow
// wider and taller (DESK_TABLE_HS), down to the same 200 when the window is short.
export const FRIEND_FELT_HS = [280, 260, 240, 220, 200];
const DESK_FELT_HS = [...DESK_TABLE_HS, 200];
export const FRIEND_FELT_H = FRIEND_FELT_HS[0];
const SMALL_AVATAR = { top: 32, side: 28, row: 28, mini: 24 };
const NAME_MAX = { top: 10, side: 8, row: 9, mini: 8 };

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
  return { dx: -(p.x - layout.tableW / 2), dy: feltSpots(layout.tableH).potFromCentre - (p.y - layout.tableH / 2) };
}

// A seat's avatar: a person's chosen avatar, or a bot's emoji ring (as on the Bots tab).
function Avatar({ seat, size, folded = false }) {
  if (seat?.bot) {
    const look = botLook(seat.avatar);
    return <div data-testid="bot-avatar" style={botAvatarStyle(look.color, size, folded)}>{look.emoji}</div>;
  }
  return <SeatAvatar avatarId={seat?.avatar} size={size} look={seat?.look} />;
}

// The small tag on a bot's seat. For the host it's the button that takes the bot off.
function BotTag({ seat, sid, canRemove, send }) {
  const style = {
    // Top-left, by the avatar: on the right it covered the cards and the bet tag on them.
    position: 'absolute', top: -6, left: -10, zIndex: 8, fontSize: 8, fontWeight: 800, lineHeight: '14px',
    padding: '0 5px', borderRadius: 999, letterSpacing: '0.06em',
    background: canRemove ? 'rgba(17,24,39,0.95)' : 'rgba(99,102,241,0.85)', color: canRemove ? '#e5e7eb' : '#fff',
    border: canRemove ? '1px solid #4b5563' : 'none',
  };
  if (!canRemove) return <span data-testid={`friends-bot-tag-${seat}`} style={style}>BOT</span>;
  return (
    <button data-testid={`friends-remove-bot-${seat}`} aria-label="Remove this bot" title="Remove this bot"
      onClick={(e) => { e.stopPropagation(); send({ t: 'removeBot', seat, sid }); }} style={style}>
      BOT ✕
    </button>
  );
}

// Where a seat's chat bubble points from (TableChat.jsx SeatChatBubbles finds it on screen).
const ChatAnchor = ({ seat, children }) => <span data-chat-anchor={seat} style={{ display: 'flex' }}>{children}</span>;

const POSITION = (h, seat) => (!h ? null : h.dealer === seat ? 'BTN' : h.sb === seat ? 'SB' : h.bb === seat ? 'BB' : null);
const shortName = (name, max) => (name.length > max ? `${name.slice(0, max - 1)}…` : name);

// top: the table's bar (code, host, invite, leave) and street; bar: the action
// bar. Upright they go above and below the table; on a phone held sideways (side)
// they go in a column beside it, with your seat. onManageSeat (host only) opens
// the host panel for a seat (yours too, by tapping your avatar). moveFrom (host
// only): the seat whose player the host is moving; the empty seats become
// "Move here" buttons that call onMoveTo(seat).
// mode: the data-mode of the tab it's drawn in (the Trainer's multiway spots use it too),
// so your chips fly to and from your own seat. botTags: the BOT tag on bot seats
// (off in the Trainer, where everyone else is a bot). topAside: on a computer
// screen, `top` goes in a column beside the table instead of above it (the
// Trainer's practice situation story).
export default function FriendsFelt({ view, meta, stamp, send, onSit, onManageSeat, onViewSeat, moveFrom = null, onMoveTo, top = null, bar = null, mode = 'friends', botTags = true, topAside = false, onShop = null }) {
  const fmt = useMoney();
  const myChipSel = `[data-mode="${mode}"] [data-testid="chip-player"]`;
  const h = view.hand;
  const n = view.seats.length;
  // Your seat is at the bottom. Before you sit, the bottom is the first open seat,
  // so you can take it from there.
  const firstOpen = view.seats.findIndex(s => !s);
  const anchor = view.mySeat >= 0 ? view.mySeat : firstOpen >= 0 ? firstOpen : Math.max(0, meta.hostSeat);
  const others = useMemo(() => Array.from({ length: n - 1 }, (_, k) => (anchor + k + 1) % n), [anchor, n]);

  // ── Seat layout (same fit as the Bots table) ──────────────────────────────
  const side = useSideLayout();
  const desk = useDesktop() && !side;
  // A computer screen draws the whole table scene larger (SceneScale).
  const deskScale = useDeskScale();
  // dealtIn: the record at your seat is yours, not the last player's in a seat you just took.
  const inHand = !!h?.dealtIn;
  const { room, areaRef, blockRef, heroRef } = useTableRoom({ side, heroKey: `${view.mySeat}:${inHand}:${h?.num ?? ''}` });
  const layout = useMemo(() => fitSeatLayout({
    containerW: room.width, botCount: n - 1, tableHs: desk ? DESK_FELT_HS : FRIEND_FELT_HS, availH: room.availH,
    heroH: side ? 0 : room.heroH, heroHalfW: side ? 0 : room.heroHalfW,
    ...(desk ? { maxTableW: DESK_TABLE_MAX_W, minShare: DESK_MIN_SHARE, seatPad: DESK_SEAT_PAD, maxAspect: DESK_TABLE_ASPECT, roundEnds: true, bigCards: true } : {}),
  }), [room, side, desk, n]);
  const boardSize = layout.boardSize;
  const spots = feltSpots(layout.tableH, BOARD_CARD_H[boardSize]);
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
    // it is added from what that player put in since; a bet nobody called came
    // back to its stack (invested went down), so only the called part slides.
    let swept = [];
    if (streetOver) {
      swept = Object.keys(p.bets)
        .map(k => ({ seat: Number(k), amount: Math.max(0, (p.bets[k] || 0) + (inv[k] ?? p.inv[k] ?? 0) - (p.inv[k] ?? 0)) }))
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
      const meIn = !!h.dealtIn;
      const mine = wins.find(w => w.seat === view.mySeat);
      if (meIn && mine && h.result.showdown) {
        // What you're up on the hand: won plus your own chips handed back, less what you put in.
        const back = (h.result.returned || []).filter(r => r.seat === view.mySeat).reduce((t, r) => t + r.amount, 0);
        const net = mine.amount + back - (h.players[view.mySeat]?.invested ?? 0);
        setBanner({ handName: mine.handName, amount: Math.max(0, net) });
      }
      later(() => {
        setGhosts(null);
        setPaying(true);
        setPotWin(wins.map((w, i) => ({
          id: id * 10 + i, amount: w.amount, seatId: w.seat, animClass: 'chip-fly-pot-target',
          to: w.seat === view.mySeat ? myChipSel : `[data-testid="friends-seat-${w.seat}"]`,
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
  // (No bots added during a Sit & Go: its players are set when it starts.)
  const hostSeated = meta.isHost && view.mySeat >= 0 && !view.sng?.active;
  // Moving a player: every empty seat nobody else is moving to takes them.
  const savedSeats = view.seats.map(x => x?.movingTo).filter(x => x != null);
  const movingNow = moveFrom != null && !!view.seats[moveFrom] && !!onMoveTo;
  const moveHereBtn = (seat, size) => (
    <button data-testid={`friends-move-to-${seat}`} onClick={() => onMoveTo(seat)} aria-label="Move here"
      className="seat-move-here rounded-full flex flex-col items-center justify-center text-[9px] font-bold leading-tight"
      style={{ width: size, height: size, border: '1.5px dashed #f0a500', color: '#fde68a', background: 'rgba(240,165,0,0.16)' }}>
      Move<br />here
    </button>
  );

  // ── Your seat, under the table ────────────────────────────────────────────
  const me = view.mySeat >= 0 ? view.seats[view.mySeat] : null;
  const myP = me && h?.dealtIn ? h.players[view.mySeat] : null;
  const anchorSeat = view.seats[anchor];

  // The host taps their own avatar for their own controls.
  const myAvatar = (node) => (onManageSeat && !movingNow ? (
    <button type="button" data-testid="friends-manage-me" aria-label="Manage your seat" onClick={() => onManageSeat(view.mySeat)}
      className="rounded-full" style={{ cursor: 'pointer' }}>{node}</button>
  ) : node);
  let hero;
  if (me) {
    hero = myP ? (
      <PlayerSeat
        variant="hero"
        avatarNode={myAvatar(<ChatAnchor seat={view.mySeat}><SeatAvatar avatarId={me.avatar} size={HERO_AVATAR.size} look={me.look} /></ChatAnchor>)}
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
        onShop={onShop}
      />
    ) : (
      // Seated but not in this hand (or no hand yet): no cards to show.
      <div className="flex flex-col items-center gap-1">
        <SeatShop onShop={onShop}>{myAvatar(<ChatAnchor seat={view.mySeat}><SeatAvatar avatarId={me.avatar} size={HERO_AVATAR.size} look={me.look} /></ChatAnchor>)}</SeatShop>
        <span key={flash || 'none'} data-testid="chip-player" style={CHIP_TEXT.lg}
          className={flash === 'win' ? 'chip-flash-win' : flash === 'lose' ? 'chip-flash-lose' : ''}>{fmt(me.chips)}</span>
        <span style={{ fontSize: 9, color: '#6b7280', fontWeight: 600, letterSpacing: '0.12em', textTransform: 'uppercase' }}>
          {me.name} (you){me.chips === 0 ? ' · out of chips' : me.sittingOut ? ' · sitting out' : h ? ' · next hand' : ''}
        </span>
      </div>
    );
  } else if (!anchorSeat) {
    hero = <div className="flex justify-center py-2">{savedSeats.includes(anchor) ? openSpot(64) : movingNow ? moveHereBtn(anchor, 64) : sitBtn(anchor, 64)}</div>;
  } else {
    // A full table, watching: the seat at the bottom belongs to someone else.
    const ap = h?.players?.[anchor];
    hero = (
      <PlayerSeat variant="opp" avatarNode={<ChatAnchor seat={anchor}><Avatar seat={anchorSeat} size={46} /></ChatAnchor>}
        cards={ap?.hole || []} faceDown={!ap?.hole} dealKey={h?.num ?? 0} seatId={anchor}
        chips={chipsAt(anchor)} name={anchorSeat.name} />
    );
  }

  const heroInHand = !!myP;
  const showBets = h && !h.result && !ghosts;

  const tableArea = (
      <div ref={areaRef} data-fit={`${room.width}x${room.availH} you ${room.heroH}/${room.heroHalfW}: ${layout.tableW}x${layout.tableH} ${layout.variants.join(',')} spread ${layout.spread} ${layout.fitsHeight ? 'fits' : 'scrolls'}`} style={{ paddingTop: layout.padTop, paddingBottom: side ? Math.max(layout.padBottom, layout.sideBelow) : layout.padBottom }}>
        <div className="relative mx-auto" style={{ width: layout.tableW, maxWidth: '100%' }}>
          <PokerTable
            height={layout.tableH}
            radius={layout.radius}
            potTop={spots.potTop}
            pot={pot}
            potWinAnim={potWin}
            playerBetAnim={heroInHand && flights[view.mySeat]
              ? { id: flights[view.mySeat].id, amount: flights[view.mySeat].amount, from: myChipSel }
              : null}
          >
            {/* Everyone else, around the rail */}
            {others.map(seat => {
              const i = layoutIndex(seat);
              const s = view.seats[seat];
              if (!s) {
                return (
                  <div key={`open-${seat}`} style={seatStyle(layout, i)}>
                    {/* A seat kept free for someone moving there after this hand takes nobody else. */}
                    {savedSeats.includes(seat) ? openSpot(SMALL_AVATAR[layout.variants[i]] + 4)
                      : movingNow ? moveHereBtn(seat, SMALL_AVATAR[layout.variants[i]] + 10)
                      : view.mySeat < 0 ? sitBtn(seat, SMALL_AVATAR[layout.variants[i]] + 22)
                      : hostSeated ? addBotBtn(seat, SMALL_AVATAR[layout.variants[i]] + 10)
                      : openSpot(SMALL_AVATAR[layout.variants[i]] + 4)}
                  </div>
                );
              }
              const p = h?.players?.[seat];
              const away = s.away || meta.connected?.[seat] === false;
              const out = !away && s.sittingOut && !p;
              // The host taps a seat to manage that player (Host controls); anyone
              // else taps a person's seat to see their card (name, title, items).
              const onTap = movingNow ? null : onManageSeat || (!s.bot && onViewSeat ? onViewSeat : null);
              const tapLabel = onManageSeat ? `Manage ${s.name}` : `See ${s.name}`;
              return (
                <div key={`seat-${seat}`} data-testid={`friends-seat-${seat}`} data-bot={s.bot ? 'true' : undefined}
                  title={titleOf(s.look) ? `${s.name} · ${titleOf(s.look)}` : undefined}
                  {...(onTap ? { role: 'button', tabIndex: 0, 'aria-label': tapLabel, onClick: () => onTap(seat),
                    onKeyDown: (e) => { if (e.key === 'Enter') onTap(seat); } } : {})}
                  data-moving={movingNow && moveFrom === seat ? 'true' : undefined}
                  style={{ ...seatStyle(layout, i), opacity: (away || s.sittingOut) && !p ? 0.6 : 1, cursor: onTap ? 'pointer' : undefined,
                    ...(movingNow && moveFrom === seat ? { outline: '2px solid #f0a500', outlineOffset: 3, borderRadius: 12 } : {}) }}>
                  {s.bot && botTags && <BotTag seat={seat} sid={s.sid} canRemove={meta.isHost && !s.leaving} send={send} />}
                  <PlayerSeat
                    variant={layout.variants[i]}
                    avatarNode={<ChatAnchor seat={seat}><Avatar seat={s} size={SMALL_AVATAR[layout.variants[i]]} folded={!!p?.folded} /></ChatAnchor>}
                    cards={p?.hole || []}
                    faceDown={!p?.hole}
                    showCards={!!p}
                    dealKey={h?.num ?? 0}
                    seatId={seat}
                    chips={chipsAt(seat)}
                    name={shortName(s.name, NAME_MAX[layout.variants[i]])}
                    folded={!!p?.folded}
                    position={POSITION(h, seat)}
                    acting={!!h && !h.result && h.toAct === seat}
                    lastAction={away ? 'Away' : out ? 'Sitting out' : h?.result ? null : seatActionText(p?.lastAction)}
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
                         const sc = sceneScaleOf(node);
                         node.style.setProperty('--fx', `${Math.round((b.left + b.width / 2 - (a.left + a.width / 2)) / sc)}px`);
                         node.style.setProperty('--fy', `${Math.round((b.top + b.height / 2 - (a.top + a.height / 2)) / sc)}px`);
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
                  <div className="chip-collect-to-pot" ref={aimAtPot} style={collectVars(isMe ? { dx: 0, dy: spots.potFromCentre - spots.heroBetFromCentre } : chipToPot(layout, i))}>
                    <ChipStack amount={b.amount} size="sm" />
                  </div>
                </div>
              );
            })}

            {/* Board */}
            {h && h.board.length > 0 && (
              <div data-testid="friends-board" className="absolute left-1/2 -translate-x-1/2 flex gap-1.5" style={{ top: spots.boardTop }}>
                {h.board.map((c, i) => (
                  <Card key={`${h.num}-c${i}`} card={c} size={boardSize} animDelay={i < 3 ? i * 150 : 0} />
                ))}
              </div>
            )}
            {/* Run it twice: the second run's board just under the first (small). */}
            {h && Array.isArray(h.board2) && h.board2.length > 0 && (
              <div data-testid="friends-board-2" aria-label="Second run" className="absolute left-1/2 -translate-x-1/2 flex gap-1 items-center" style={{ top: spots.boardTop + (BOARD_CARD_H[boardSize] || 60) + 4, zIndex: 2 }}>
                <span className="text-[9px] font-bold uppercase tracking-wider mr-0.5" style={{ color: 'rgba(240,165,0,0.85)' }}>Run 2</span>
                {h.board2.map((c, i) => <Card key={`${h.num}-r${i}`} card={c} size="sm" />)}
              </div>
            )}

            <WinBanner win={banner} />
          </PokerTable>
        </div>
      </div>
  );

  // Your seat (data-testid friends-seat-N, as the seats round the rail).
  const heroNode = (
    <div data-testid={view.mySeat >= 0 ? `friends-seat-${view.mySeat}` : undefined} style={{ paddingTop: !side && !heroInHand ? 6 : 0 }}>
      <div ref={side ? undefined : heroRef} data-testid="friends-my-cards" data-cards={myP?.hole?.length ?? 0} className="w-fit mx-auto" style={{ pointerEvents: 'auto' }}>{hero}</div>
    </div>
  );

  if (side) {
    return (
      <div className="table-screen-side">
        <div ref={blockRef}>{tableArea}</div>
        <div className="table-side">
          {top}
          {heroNode}
          {bar}
        </div>
      </div>
    );
  }
  const main = (
    <>
      <SceneScale scale={desk ? deskScale : 1}>
      <div ref={blockRef}>
        {tableArea}
        {/* Under the table: a little below it, or up on the rail when space is
            short (heroTop < 0); at least as tall as the seats hanging below the
            table beside it, so the action bar never runs into them. */}
        <div style={{ position: 'relative', zIndex: 6, pointerEvents: 'none', marginTop: layout.heroTop - layout.padBottom, minHeight: Math.max(0, layout.sideBelow - layout.heroTop) }}>
          {heroNode}
        </div>
      </div>
      </SceneScale>
      {bar}
    </>
  );
  if (desk && topAside && top) {
    return (
      <div className="desk-hand">
        <div className="desk-aside">{top}</div>
        <div className="space-y-2">{main}</div>
      </div>
    );
  }
  return (
    <div className="space-y-2">
      {top}
      {main}
    </div>
  );
}
