// The Bots hand in progress, as a note a reload can bring back.
//
// BotPractice keeps two notes for this browser tab (platform/storage.js
// loadResume): the table ('bots': level, bots, reserve, button, this sitting)
// and the hand being played ('bots-hand', made here). The hand note is written
// the moment anything in the hand is decided: when the bots' moves are worked
// out (before they are drawn one by one), and when the hand's result is worked
// out (before the pot flies to the winner). So a reload never re-deals a hand,
// never lets you take a move back, and never re-asks a bot for a move it made.
//
//   then: null      you are to act (or the board runs out on its own)
//   then: 'end'     the betting is over: settle the hand with these stacks
//   then: 'advance' the street is over: deal the next one with these stacks
//   then: 'watch'   you folded: the bots finish the hand from this street
//   ended: {...}    the hand is settled: show its result and carry on
//
// Pure JS: no React, window or storage, so the rules are tested in Node.

import { STREETS } from './constants.js';

export const HAND_NOTE_VERSION = 1;

const isCard = (c) => !!c && typeof c === 'object' && typeof c.rank === 'string' && typeof c.suit === 'string';
const cards = (a, n) => Array.isArray(a) && a.length === n && a.every(isCard);
const chips = (n) => Number.isFinite(n) && n >= 0 && Math.floor(n) === n;
const plain = (v) => JSON.parse(JSON.stringify(v ?? null));

// The betting round's sets (seats still to act, seats that may only call) as arrays.
export function roundToNote(round) {
  return {
    pending: [...(round?.pending ?? [])],
    raiseCount: round?.raiseCount ?? 0,
    lastRaise: round?.lastRaise ?? 0,
    callOnly: [...(round?.callOnly ?? [])],
  };
}

export function roundFromNote(r) {
  return {
    pending: new Set((r?.pending ?? []).filter(Number.isInteger)),
    raiseCount: Number(r?.raiseCount) || 0,
    lastRaise: Number(r?.lastRaise) || 0,
    callOnly: new Set((r?.callOnly ?? []).filter(Number.isInteger)),
  };
}

// A note of the hand in progress. s holds the table as it stands once the
// moves just worked out have happened.
export function makeHandNote(s, then = null) {
  return plain({
    v: HAND_NOTE_VERSION,
    handNum: s.handNum, mode: s.mode,
    phase: s.phase,
    fullBoard: s.fullBoard, playerHoleCards: s.playerHoleCards,
    playerChips: s.playerChips, playerStreetBet: s.playerStreetBet,
    pot: s.pot, streetPot: s.streetPot, tableBet: s.tableBet,
    bots: s.bots,
    round: roundToNote(s.round),
    raiseLocked: !!s.raiseLocked,
    folded: !!s.folded,
    playerActedThisStreet: !!s.playerActedThisStreet,
    lastActions: s.lastActions || {},
    dealerIdx: s.dealerIdx, playerPosition: s.playerPosition ?? null,
    handStartChips: s.handStartChips,
    record: s.record ?? null,
    reads: s.reads ?? null,
    then: then ?? null,
    ended: null,
  });
}

// A note of a hand whose result has been worked out but not yet shown.
export function makeEndedNote(s) {
  return plain({
    v: HAND_NOTE_VERSION,
    handNum: s.handNum, mode: s.mode,
    ended: {
      heroChips: s.heroChips, startChips: s.startChips,
      bots: s.bots, result: s.result,
      revealed: !!s.revealed, resultBoardStreet: s.resultBoardStreet,
      board: s.board, playerHoleCards: s.playerHoleCards,
      record: s.record ?? null,
    },
  });
}

const botOk = (b) => b && typeof b === 'object' && b.id != null && chips(b.chips) && chips(b.handStartChips ?? -1);

// Chips at the table now (behind + in the pot) against chips at the deal.
function conserved(heroStart, heroNow, bots, pot) {
  const start = heroStart + bots.reduce((n, b) => n + b.handStartChips, 0);
  const now = heroNow + bots.reduce((n, b) => n + b.chips, 0) + pot;
  return start === now;
}

function thenOk(t, botIds) {
  if (t == null) return true;
  if (typeof t !== 'object' || !['end', 'advance', 'watch'].includes(t.kind)) return false;
  if (!chips(t.pot) || !chips(t.playerChips) || !chips(t.playerBet)) return false;
  if (!Array.isArray(t.bots) || t.bots.length !== botIds.length || !t.bots.every(botOk)) return false;
  if (t.kind === 'advance' && !(Number.isInteger(t.streetIdx) && t.streetIdx > 0 && t.streetIdx < STREETS.length)) return false;
  if (t.kind === 'watch' && !(Number.isInteger(t.streetIdx) && t.streetIdx >= 0 && t.streetIdx < STREETS.length)) return false;
  return true;
}

// The hand note if it belongs to this table's hand and adds up, else null (the
// table then deals its next hand, as before). table: { handNum, mode, botIds }.
export function checkHandNote(note, table) {
  if (!note || typeof note !== 'object' || note.v !== HAND_NOTE_VERSION) return null;
  if (note.handNum !== table.handNum || note.mode !== table.mode) return null;
  const ids = (table.botIds || []).map(String);

  if (note.ended) {
    const e = note.ended;
    if (!chips(e.heroChips) || !chips(e.startChips)) return null;
    if (!Array.isArray(e.bots) || !e.bots.every(botOk)) return null;
    if (e.bots.map(b => String(b.id)).join() !== ids.join()) return null;
    if (!cards(e.playerHoleCards, 2) || !cards(e.board, 5)) return null;
    if (!e.result || typeof e.result.message !== 'string') return null;
    if (!conserved(e.startChips, e.heroChips, e.bots, 0)) return null;
    return note;
  }

  if (!STREETS.includes(note.phase)) return null;
  if (!cards(note.playerHoleCards, 2) || !cards(note.fullBoard, 5)) return null;
  if (![note.playerChips, note.playerStreetBet, note.pot, note.streetPot, note.tableBet, note.handStartChips].every(chips)) return null;
  if (!Array.isArray(note.bots) || !note.bots.every(b => botOk(b) && cards(b.holeCards, 2) && chips(b.streetBet ?? -1))) return null;
  if (note.bots.map(b => String(b.id)).join() !== ids.join()) return null;
  if (!note.bots.some(b => !b.folded)) { if (!note.then) return null; }
  if (!conserved(note.handStartChips, note.playerChips, note.bots, note.pot)) return null;
  if (!thenOk(note.then, ids)) return null;
  if (note.folded && note.then?.kind !== 'watch') return null; // after your fold the bots carry on
  if (note.then && !conserved(note.handStartChips, note.then.playerChips, note.then.bots, note.then.pot)) return null;
  // Every card dealt once.
  const all = [...note.playerHoleCards, ...note.fullBoard, ...note.bots.flatMap(b => b.holeCards)].map(c => c.rank + c.suit);
  if (new Set(all).size !== all.length) return null;
  return note;
}
