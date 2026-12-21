// Shared game-state constants and utilities used by both game modes.
export {
  compareHands, fmt, BIG_BLIND, SMALL_BLIND,
  getOppAction, getOppRaiseResponse, seatPosition, isInPositionRange,
  BOT_STYLES, BOT_STYLE_IDS,
} from './gtoLogic.js';

export const STREETS = ['preflop', 'flop', 'turn', 'river'];
export const STREET_LABEL = { preflop: 'Pre-Flop', flop: 'Flop', turn: 'Turn', river: 'River' };
export const STARTING_CHIPS = 1_000_000;
export const BOT_ACTION_DELAY = 420; // ms between each bot's action reveal
