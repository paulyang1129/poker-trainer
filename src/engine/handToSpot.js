// A Bots-table hand (engine/handHistory.js record) turned into a Review-a-hand
// setup (engine/spotBuilder.js), so a hand you just played opens in Review with
// the table, stacks, your cards, the board and every move filled in.
// Amounts are counted in the table's own chips (units 'chips'), like a hand
// typed in from another game. Returns null for a hand the builder can't hold
// (a seat layout it doesn't know, or moves that don't replay).
import { positionsFor, buildSpot, defaultSetup, MIN_PLAYERS, MAX_PLAYERS } from './spotBuilder.js';

const STREET_CARDS = { preflop: 0, flop: 3, turn: 4, river: 5 };
const r4 = x => Math.round(x * 10000) / 10000;

export function handToSpot(record) {
  if (!record || !Array.isArray(record.players) || !Array.isArray(record.actions)) return null;
  const seats = record.players.filter(p => p && p.position);
  const n = seats.length;
  if (n < MIN_PLAYERS || n > MAX_PLAYERS) return null;
  const positions = positionsFor(n);
  const posOf = {};
  for (const p of seats) posOf[String(p.id)] = p.position;
  const used = Object.values(posOf);
  if (new Set(used).size !== n || used.some(pos => !positions.includes(pos))) return null;
  const hero = posOf.player;
  if (!hero) return null;

  const bb = Number(record.blinds?.bb) || 0;
  const sb = Number(record.blinds?.sb) || bb / 2;
  if (!(bb > 0)) return null;
  const toBB = chips => r4(chips / bb);

  const stacks = {};
  for (const p of seats) stacks[p.position] = toBB(Number(p.start) || 0);
  // Everyone the same: one stack for all (the setup's "Everyone" box), not one per seat.
  const allSame = Object.values(stacks).every(v => v === stacks[hero]);
  // "Others" on the set-up screen shows the stack most of the other seats had
  // (each seat still keeps its own stack), not yours.
  const counts = {};
  for (const [pos, v] of Object.entries(stacks)) if (pos !== hero) counts[v] = (counts[v] || 0) + 1;
  const common = Object.keys(counts).length
    ? Number(Object.entries(counts).sort((a, b) => b[1] - a[1])[0][0]) : stacks[hero];

  // Moves: blinds are posted by the builder; every other action becomes
  // fold / check / call / raise-to, counted from each seat's bet this street.
  const actions = [];
  let street = 'preflop';
  let streetBet = {};
  let tableBet = 0;
  let lastStreet = 'preflop';
  let anteChips = 0; // a Sit & Go's late-level ante (each seat's, before the blinds)
  for (const a of record.actions) {
    const pos = posOf[String(a.actor)];
    if (!pos) continue;
    if (a.street && a.street !== street) { street = a.street; streetBet = {}; tableBet = 0; }
    lastStreet = street;
    const amt = Number(a.amount) || 0;
    const before = streetBet[pos] || 0;
    const after = before + amt;
    streetBet[pos] = after;
    if (a.action === 'ante') { streetBet[pos] = before; anteChips = Math.max(anteChips, amt); continue; }
    if (a.action === 'blind') { tableBet = Math.max(tableBet, after); continue; }
    if (a.action === 'fold') { actions.push({ pos, act: 'fold' }); continue; }
    if (a.action === 'check' || (amt === 0 && after >= tableBet)) { actions.push({ pos, act: 'check' }); continue; }
    if (after > tableBet) { actions.push({ pos, act: 'raise', to: toBB(after) }); tableBet = after; continue; }
    actions.push({ pos, act: 'call' });
  }

  const heroCards = (record.playerHoleCards || []).slice(0, 2);
  if (heroCards.length !== 2 || heroCards.some(c => !c?.rank || !c?.suit)) return null;
  const seen = STREET_CARDS[lastStreet] || 0;
  const board = [0, 1, 2, 3, 4].map(i => (i < seen && record.board?.[i] ? { rank: record.board[i].rank, suit: record.board[i].suit } : null));
  const oppCards = {};
  for (const [id, cards] of Object.entries(record.botHoleCards || {})) {
    const pos = posOf[String(id)];
    if (pos && Array.isArray(cards) && cards.length === 2) oppCards[pos] = cards.map(c => ({ rank: c.rank, suit: c.suit }));
  }

  const setup = {
    ...defaultSetup(n),
    players: n, hero, stackBB: allSame ? stacks[hero] : common, stacks: allSame ? {} : stacks, ante: anteChips ? toBB(anteChips) : 0,
    units: 'chips', blinds: { sb, bb },
    heroCards: heroCards.map(c => ({ rank: c.rank, suit: c.suit })),
    board, oppCards, actions,
  };
  // Keep only the moves that replay cleanly (a stray record shouldn't break Review).
  const spot = buildSpot(setup);
  if (spot.error) setup.actions = actions.slice(0, spot.valid);
  return setup;
}
