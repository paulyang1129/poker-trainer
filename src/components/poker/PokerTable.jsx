// Shared oval poker table — dark-mahogany rail, deep-green felt.
// Handles the table shell, chip animations, and optional pot display.
// Both game modes import this; mode-specific content is passed as children.
import ChipStack, { PokerChip } from './ChipStack';
import { TABLE, CHIP_GOLD, TABLE_BET_CONTAINER, TABLE_BET_TEXT, POT_LABEL_STYLE } from '../../lib/poker/theme';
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
//   top: 52        community cards (52px tall → bottom 104)
//   top: 118       pot display (14px below cards; max 68px tall → bottom 186)
//   bottom: 14     player bet anchor (= top 206; 20px above max pot bottom)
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
  children,
}) {
  return (
    <div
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

      {/* Collected pot — sits between community cards and player bet zone */}
      {pot > 0 && (
        <div className="absolute left-1/2 -translate-x-1/2 flex flex-col items-center gap-0.5" style={{ top: 118 }}>
          <span style={{ ...POT_LABEL_STYLE, color: 'rgba(255,255,255,0.55)' }}>Pot</span>
          <ChipStack amount={pot} size="md" />
        </div>
      )}

      {/* Per-action bet chips — outer wrapper pins to the static bet position; inner div animates */}
      {playerBetAnim && (
        <div style={{ position: 'absolute', left: '50%', bottom: 14, transform: 'translateX(-50%)', pointerEvents: 'none', zIndex: 20 }}>
          <div key={playerBetAnim.id} style={{ animation: 'chip-arc-player 340ms var(--ease-out-soft) both' }}>
            <TableBet amount={playerBetAnim.amount} />
          </div>
        </div>
      )}
      {oppBetAnim && (
        <div style={{ position: 'absolute', left: '50%', top: 14, transform: 'translateX(-50%)', pointerEvents: 'none', zIndex: 20 }}>
          <div key={oppBetAnim.id} style={{ animation: 'chip-arc-opp var(--dur-chip) var(--ease-out-soft) both' }}>
            <TableBet amount={oppBetAnim.amount} />
          </div>
        </div>
      )}

      {/* Pot-win arc — chip slides from center to winner's seat */}
      {potWinAnim && (
        <div
          key={potWinAnim.id}
          className={`chip-token ${potWinAnim.toPlayer ? 'chip-fly-pot-player' : 'chip-fly-pot-opp'}`}
        >
          <PokerChip rim={potWinAnim.rim} ins={potWinAnim.ins} size={22} />
        </div>
      )}
    </div>
  );
}
