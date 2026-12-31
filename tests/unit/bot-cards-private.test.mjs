/**
 * bot-cards-private.test.mjs — a Friends-table bot decides from its own two cards
 * and the board cards that are face up, nothing else (second audit, Dec 31: the
 * first audit listed this as "read in code only").
 *
 * The same table is copied with every other player's hole cards, and the board
 * cards still face down, swapped for other unseen cards. With the same random
 * numbers the bot must make exactly the same move on both copies.
 *
 * Run: node tests/unit/bot-cards-private.test.mjs
 */
import assert from 'node:assert/strict';
import * as T from '../../src/engine/friendTable.js';
import { friendBotAction } from '../../src/engine/botBrain/friendBots.js';
import { createBrain, createReads } from '../../src/engine/botBrain/index.js';

function seeded(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const RANKS = '23456789TJQKA'.split(''), SUITS = 'hdcs'.split('');
const key = (c) => (typeof c === 'string' ? c : `${c.rank}${c.suit}`);

const rng = seeded(11);
let checks = 0;
const moves = {};
const streets = {};
for (let g = 0; g < 400; g++) {
  let st = T.createFriendTable({ bigBlind: 100, startingStack: 10_000 });
  const n = 2 + (g % 5);
  st = T.addBot(st, 0, { playerId: 'bot-x', name: 'Bot', avatar: 'fox' });
  for (let i = 1; i < n; i++) st = T.sitDown(st, i, { playerId: `p${i}`, name: `P${i}`, buyIn: 10_000 });
  st = T.setRunTwice(st, g % 2 === 0);
  st = T.startHand(st, rng);
  // Everyone (the bot too) checks or calls until the bot's turn on the street
  // this hand stops at: preflop, flop, turn or river in turn.
  const target = ['preflop', 'flop', 'turn', 'river'][g % 4];
  for (let k = 0; st.hand && !st.hand.result && k < 80; k++) {
    if (st.hand.runout) { st = T.dealRunout(st); continue; }
    const seat = st.hand.toAct;
    if (seat === 0 && st.hand.street === target) break;
    const l = T.legalActions(st, seat);
    st = T.applyAction(st, seat, { type: l.canCheck ? 'check' : 'call' });
  }
  if (!st.hand || st.hand.result || st.hand.toAct !== 0 || st.hand.street !== target) continue;
  streets[target] = (streets[target] || 0) + 1;

  const h = st.hand;
  const seen = new Set([...h.players[0].hole, ...h.board.slice(0, h.shown)].map(key));
  const inPlay = new Set([...seen, ...Object.values(h.players).flatMap(p => p.hole).map(key), ...h.board.map(key), ...(h.board2 || []).map(key)]);
  const sample = h.players[0].hole[0];
  const make = (r, s) => (typeof sample === 'string' ? `${r}${s}` : { ...sample, rank: r, suit: s });
  const spare = [];
  RANKS.forEach(r => SUITS.forEach(s => { if (!inPlay.has(`${r}${s}`)) spare.push(make(r, s)); }));
  const other = JSON.parse(JSON.stringify(st));
  let k = 0;
  Object.keys(other.hand.players).forEach(seat => { if (seat !== '0') other.hand.players[seat].hole = [spare[k++], spare[k++]]; });
  for (let i = other.hand.shown; i < 5; i++) other.hand.board[i] = spare[k++];
  if (other.hand.board2) for (let i = 0; i < 5; i++) other.hand.board2[i] = spare[k++];

  const brain = createBrain('gto', seeded(3));
  const a = friendBotAction(st, 0, brain, createReads(), seeded(g + 100), { iterations: 200 });
  const b = friendBotAction(other, 0, brain, createReads(), seeded(g + 100), { iterations: 200 });
  assert.deepEqual(b, a, `hand ${g}: the bot's move changed when only cards it can't see changed`);
  moves[a.type] = (moves[a.type] || 0) + 1;
  checks++;
}
assert.ok(checks > 300, `decisions checked: ${checks}`);
assert.ok(Object.keys(streets).length === 4, `decisions on every street: ${JSON.stringify(streets)}`);
assert.ok(Object.keys(moves).length >= 2, `the bot made different kinds of move: ${JSON.stringify(moves)}`);
console.log(`bot-cards-private: ${checks} decisions, the same whatever the hidden cards ${JSON.stringify(moves)} ${JSON.stringify(streets)}`);
