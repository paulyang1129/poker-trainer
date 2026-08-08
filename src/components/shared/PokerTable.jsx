// Shared oval poker table — dark-mahogany rail, deep-green felt.
// Handles the table shell, chip animations, and optional pot display.
// Both game modes import this; mode-specific content is passed as children.
import ChipStack, { PokerChip } from './ChipStack';
import { TABLE, CHIP_GOLD, TABLE_BET_CONTAINER, TABLE_BET_TEXT } from '../../lib/poker/theme';
import { fmt } from '../../lib/poker/gameState';

// TableBet — gold chip icon + amount on the felt. Exported for use in children.
export function TableBet({ amount }) {
  return (
    <div style={TABLE_BET_CONTAINER}>
      <PokerChip rim={CHIP_GOLD.rim} ins={CHIP_GOLD.ins} size={16} />
      <span style={TABLE_BET_TEXT}>{fmt(amount)}</span>
    </div>
  );
}

// Layout zones (220px table height):
//   top: 14        opp bet anim anchor
//   top: 44        community cards (md size, 70px tall → bottom 114)
//   top: 118       pot pill (4px below cards; pill ~28px tall → bottom ~146)
//   bottom: 14     player bet anchor (= top 206)
//
// flex: true adds flex-1 min-w-0 so the table expands inside BotPractice's flex row.
// pot: renders a "Pot" label + ChipStack at the standard center position.
// playerBetAnim / oppBetAnim: per-action chip fly (fires when a bet is made mid-street).
// potWinAnim: fired at hand end — chip arcs from pot center to the winning player/opp seat.
// children: absolutely-positioned content — bet stacks, community cards, collect ghosts, etc.
export default function PokerTable({
  flex = false,
  height = 220,
  pot = 0,
  playerBetAnim = null,
  oppBetAnim = null,
  potWinAnim = null,
  collectPulseId = null,
  children,
}) {
  return (
    <div
      data-testid="poker-table"
      className={`relative ${flex ? 'flex-1 min-w-0' : 'w-full'}`}
      style={{
        height,
        borderRadius: 100,
        border: TABLE.border,
        boxShadow: TABLE.boxShadow,
        backgroundImage: TABLE.backgroundImage,
      }}
    >
      {children}

      {/* Collected pot pill — prominent between community cards and player bet zone.
          key={collectPulseId} remounts the pulse element per collect so the CSS animation
          (delayed to land when the collect ghosts arrive) reliably retriggers. */}
      {pot > 0 && (
        <div className="absolute left-1/2 -translate-x-1/2 flex flex-col items-center gap-1" style={{ top: 118 }}>
          <div key={collectPulseId ?? 'idle'} className={collectPulseId ? 'pot-collect-pulse' : ''}>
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

      {/* Per-action bet chips — outer wrapper pins to the static bet position; inner div animates */}
      {playerBetAnim && (
        <div data-testid="player-bet-anim" style={{ position: 'absolute', left: '50%', bottom: 14, transform: 'translateX(-50%)', pointerEvents: 'none', zIndex: 20 }}>
          <div key={playerBetAnim.id} style={{ animation: 'chip-arc-player 340ms var(--ease-out-soft) both' }}>
            <TableBet amount={playerBetAnim.amount} />
          </div>
        </div>
      )}
      {oppBetAnim && (
        <div data-testid="opp-bet-anim" style={{ position: 'absolute', left: '50%', top: 14, transform: 'translateX(-50%)', pointerEvents: 'none', zIndex: 20 }}>
          <div key={oppBetAnim.id} style={{ animation: 'chip-arc-opp var(--dur-chip) var(--ease-out-soft) both' }}>
            <TableBet amount={oppBetAnim.amount} />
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
        <div key={anim.id} data-testid="pot-win-anim" className="chip-token">
          <div
            className={anim.animClass}
            style={anim.dx != null ? { '--pot-dx': `${anim.dx}px`, '--pot-dy': `${anim.dy}px` } : {}}
          >
            <ChipStack amount={anim.amount} size="sm" />
          </div>
        </div>
      ))}
    </div>
  );
}
