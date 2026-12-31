// Shared oval poker table — dark-mahogany rail, deep-green felt.
// Handles the table shell, chip animations, and optional pot display.
// Both game modes import this; mode-specific content is passed as children.
import { useRef, useSyncExternalStore } from 'react';
import useTableSounds from './useTableSounds';
import ChipStack from './ChipStack';
import { TABLE } from '../../ui/theme';
import { feltStyle, FELT_DESIGNS } from './Cosmetics';
import { getFeltDesign, subscribeFeltDesign } from '../../ui/feltDesign';
import useMoney from './useMoney';
import { aimAt, rememberPotPile, startAtPotPile } from '../../ui/chipFlight';

// Layout zones (220px table height):
//   top: 14        opp bet anim anchor
//   top: 44        community cards (md size, 70px tall → bottom 114)
//   top: 118       pot chips + pill side by side (≤ 31px tall → bottom ≤ 149)
//   bottom: 14     player bet anchor (= top 206)
//
// ── Seat + chip animation coordinate model ──────────────────────────────────
// SEATS (BotPractice, 1-5 bots): every seat — player AND bots — sits on ONE
// ellipse around the table, evenly spaced (src/ui/seatLayout.js, the source of
// truth; on short screens the bots may close up towards the top of the table). The player is fixed at angle 180°
// (0°=top, clockwise) — bottom-center, which is also where DealMeIn's hero seat
// and BotPractice's pre-ellipse hero seat both already rendered, so the player's
// own markup didn't need to move. Bots fill the other N slots evenly:
//   seatAngleDeg(botIndex, botCount) in BotPractice.jsx
//     = (180 + (botIndex+1) * 360/(botCount+1)) % 360
// Both the SEAT (avatar) and the BET-CHIP position are this SAME angle at two
// different radii (SEAT_RX/RY, CHIP_RX/RY in BotPractice.jsx) — computed from
// ONE ellipsePercent(angle, rx, ry) formula, so they cannot diverge by
// construction. CHIP_RX/RY MUST be SEAT_RX/RY scaled by the same fraction on
// both axes (CHIP_FRACTION), not independently chosen — scaling X and Y by
// different ratios rotates the point off the seat's ray instead of just moving
// it closer to center along that ray. This exact bug happened once (independently
// chosen radii looked plausible individually but chips rendered visibly off the
// line from seat to center) — the shared-fraction rule is what prevents it.
// DealMeIn (always exactly 2 seats) is the degenerate case of this same model:
// player at 180°, one opponent at 0° — already what its fixed top:14/bottom:14
// anchors were, so no change was needed there.
//
// ANIMATIONS: there are four distinct chip movements. Every one of them must
// derive its endpoints from the seat model above — never introduce a new
// hardcoded offset elsewhere without updating this comment first. (The
// chip-arc-opp regression happened because its motion was borrowed from a
// collect-style keyframe without this model existing to catch that its
// endpoint didn't match its actual purpose.)
//
// 1. BET-FLY (seat -> that seat's own bet-chip position). Small local motion,
//    ends at full scale/opacity and STAYS (it hands off to the static pile,
//    it does not travel toward the pot).
//      player: chip-arc-player, wrapper fixed at bottom:14 (centered) — matches
//        the static bet-chip-player anchor exactly, one seat, no variation.
//      bot/opp: chip-arc-opp, wrapper positioned via oppBetAnim.style when
//        provided (BotPractice: getBotBetChipStyle(botIndex, botCount), the
//        same ellipse formula the static bet-chip-{id} pile and the collect
//        ghost use) — falling back to the fixed top:14 centered position for
//        DealMeIn's single opponent, which matches ITS OWN static
//        bet-chip-opp anchor (also top:14 — DealMeIn's angle-0° degenerate case).
// 2. STREET COLLECT (every seat's bet-chip position -> pot center, top:118).
//    Ends at near-zero scale/opacity (chips visually absorbed into the pot).
//    Start positions: same getBotBetChipStyle formula (BotPractice) / fixed
//    top:14 (DealMeIn opp) / bottom:14 (player, both modes) as the bet-fly
//    endpoints above — captureOutgoingBets in each game-mode file.
// 3. POT AWARD (pot center, top:118 -> winning seat). Ends at near-zero
//    scale/opacity (chips absorbed into the winner's stack).
//      player: chip-arc-pot-player, fixed offset (pot is directly above the
//        player's own seat in both modes' layouts).
//      bot (BotPractice, 2+ bots): chip-arc-pot-target, dx/dy from
//        getBotSeatOffset(botId) — a LIVE getBoundingClientRect measurement
//        against bot-seat-{id} (still measurement-based, unlike the seat/chip
//        model above, because it targets the AVATAR — outside the felt — not
//        a point derivable from the same on-felt ellipse radii).
//      opp (DealMeIn, single opponent): chip-arc-pot-opp, fixed offset
//        (DealMeIn's one opponent seat is always directly above the pot,
//        same reasoning as the player case).
// 4. FOLD / MUCK: cards tossed onto the table (card-toss keyframe) — not a
//    chip movement, not part of this model.
//
// flex: true adds flex-1 min-w-0 so the table expands inside BotPractice's flex row.
// pot: renders a "Pot" label + ChipStack at the standard center position.
// playerBetAnim / oppBetAnim: per-action chip fly (fires when a bet is made mid-street).
// potWinAnim: fired at hand end — chip arcs from pot center to the winning player/opp seat.
// children: absolutely-positioned content — bet stacks, community cards, collect ghosts, etc.
export default function PokerTable({
  flex = false,
  height = 220,
  radius = 100,      // corner radius; a computer screen's oval has fully round ends (half the height)
  maxWidth = null,   // widest the table may be (centred); a computer screen keeps it oval
  pot = 0,
  playerBetAnim = null,
  oppBetAnim = null,
  potWinAnim = null,
  potTop = 118,      // the pot row's top; a taller table (Friends) moves it down to stay centred
  playerBetX = 0,    // your bet pile's offset from the centre (the Trainer moves it left, clear of the pot)
  children,
}) {
  const fmt = useMoney();
  const boxRef = useRef(null);
  useTableSounds(boxRef, pot);
  // The felt you wear from the item shop (ui/feltDesign.js), green otherwise.
  const felt = useSyncExternalStore(subscribeFeltDesign, getFeltDesign, getFeltDesign);
  const feltId = felt && FELT_DESIGNS[felt] ? felt : null;
  return (
    <div
      ref={boxRef}
      data-testid="poker-table"
      data-pot-top={potTop}
      data-felt={feltId || undefined}
      className={`relative ${flex ? 'flex-1 min-w-0' : 'w-full'}`}
      style={{
        height,
        borderRadius: radius,
        ...(maxWidth ? { maxWidth, marginLeft: 'auto', marginRight: 'auto' } : {}),
        border: TABLE.border,
        boxShadow: TABLE.boxShadow,
        ...(feltId ? feltStyle(feltId) : { backgroundImage: TABLE.backgroundImage }),
      }}
    >
      {children}

      {/* Collected pot pill — prominent between community cards and player bet zone.
          The pot only grows once a sweep's piles have landed on it (the modes hold the
          old amount until then), so key={pot} remounts the pile with a small bump at
          the moment the chips join it. */}
      {pot > 0 && (
        // Chips sit BESIDE the pill (row, not column) so the pot is only ~30px tall:
        // stacked vertically it reached ~181px and the player's bet pile (top ~164)
        // printed its amount over the pot amount.
        <div className="absolute left-1/2 -translate-x-1/2 flex flex-row items-center gap-1.5" style={{ top: potTop }}>
          <div key={pot} className="pot-collect-pulse" data-testid="pot-chips" ref={rememberPotPile}>
            <ChipStack amount={pot} size="sm" hideLabel />
          </div>
          <div
            className="flex items-center gap-1.5 px-2 py-1 rounded-full"
            style={{
              background: 'rgba(0,0,0,0.60)',
              border: '1px solid rgba(250,204,21,0.30)',
              boxShadow: '0 0 10px rgba(250,204,21,0.12), inset 0 1px 0 rgba(255,255,255,0.04)',
              whiteSpace: 'nowrap',
            }}
          >
<span data-testid="pot-display" style={{ color: '#ffffff', fontSize: 11, fontWeight: 800, fontVariantNumeric: 'tabular-nums', letterSpacing: '0.01em' }}>{fmt(pot)}</span>
          </div>
        </div>
      )}

      {/* Per-action bet chips — outer wrapper pins to the static bet position (a custom
          oppBetAnim.style targets the specific bot's seat in multi-bot games; DealMeIn's
          single opponent uses the default center/top:14, matching its own static pile);
          inner div carries the animation. ChipStack size="sm" — identical props/classes
          to the static bet-chip piles — so the bet-fly reads as that same small stack
          arriving, not a differently-styled element. */}
      {playerBetAnim && (
        <div data-testid="player-bet-anim" style={{ position: 'absolute', left: `calc(50% + ${playerBetX}px)`, bottom: 14, transform: 'translateX(-50%)', pointerEvents: 'none', zIndex: 20 }}>
          <div key={playerBetAnim.id}
               ref={n => aimAt(n, playerBetAnim.from ?? '[data-testid="chip-player"]', '--fx', '--fy')}
               style={{ animation: 'chip-arc-player 340ms var(--ease-out-soft) both' }}>
            <ChipStack amount={playerBetAnim.amount} size="sm" />
          </div>
        </div>
      )}
      {oppBetAnim && (
        <div data-testid="opp-bet-anim" style={oppBetAnim.style
          ? { position: 'absolute', pointerEvents: 'none', zIndex: 20, ...oppBetAnim.style }
          : { position: 'absolute', left: '50%', top: 14, transform: 'translateX(-50%)', pointerEvents: 'none', zIndex: 20 }}>
          <div key={oppBetAnim.id}
               ref={n => aimAt(n, oppBetAnim.from ?? '[data-testid="chip-opp"]', '--fx', '--fy')}
               style={{ animation: 'chip-arc-opp var(--dur-chip) var(--ease-out-soft) both' }}>
            <ChipStack amount={oppBetAnim.amount} size="sm" />
          </div>
        </div>
      )}

      {/* Pot-win arcs — one chip per winner, flying to their seat. Outer div handles
          static centering (transform: translateX(-50%)); the animation's own transform
          (translate/scale keyframes) goes on the inner div so the two don't clobber each
          other — same split used for player-bet-anim above. ChipStack (not a bare
          PokerChip) so the token matches every other chip pile's size and shows an
          amount, instead of an oversized, unlabeled single chip. */}
      {potWinAnim?.map(anim => (
        // top: the pot row's own top, so the flight starts on the pot. Without it the
        // token sat at its static place near the table's top edge (the inner div's
        // top: 118px does nothing, as it isn't positioned): the winnings showed up
        // as a second pile beside the top seat and then flew off short of the winner.
        <div key={anim.id} data-testid="pot-win-anim" className="chip-token" style={{ top: potTop }}>
          <div
            className={anim.animClass}
            ref={n => { startAtPotPile(n, '--sx', '--sy'); if (anim.to) aimAt(n, anim.to, '--pot-dx', '--pot-dy'); }}
            style={anim.dx != null && !anim.to ? { '--pot-dx': `${anim.dx}px`, '--pot-dy': `${anim.dy}px` } : {}}
          >
            <ChipStack amount={anim.amount} size="sm" />
          </div>
        </div>
      ))}
    </div>
  );
}
