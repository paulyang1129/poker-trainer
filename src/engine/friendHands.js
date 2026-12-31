// friendHands.js — a Friends table's hand history and ledger, kept by each
// player's own browser from what the table showed them (no browser, no React).
//
// The table server keeps no history, so this starts when you sit down (or open
// the table) in this tab and holds the last MAX_HANDS hands. Each hand:
//   { num, ts, mySeat, sb, bb, dealer, board, myHole, showdown,
//     seats: [{ seat, name, start, end, invested, net, folded, shown, me }],
//     winners: [{ seat, name, amount, handName }], log }
// The ledger adds up each player's net over those hands, by name.
import { positionsFor } from './spotBuilder.js';

export const MAX_HANDS = 30;

const num = (n) => (Number.isFinite(Number(n)) ? Number(n) : 0);

// A finished hand from a table view (friendTable.tableView), or null while the
// hand is still running. mySeat: this viewer's seat (-1 when watching).
export function friendHandRecord(view, mySeat = -1, ts = Date.now()) {
  const h = view?.hand;
  if (!h || !h.result || !h.players) return null;
  const won = {};
  for (const w of h.result.winners || []) won[w.seat] = (won[w.seat] || 0) + num(w.amount);
  for (const r of h.result.returned || []) won[r.seat] = (won[r.seat] || 0) + num(r.amount);
  const seats = Object.entries(h.players).map(([k, p]) => {
    const seat = Number(k);
    const s = view.seats?.[seat];
    const end = num(s?.chips);
    const invested = num(p.invested);
    const back = won[seat] || 0;
    return {
      seat, name: s?.name || `Seat ${seat + 1}`,
      start: end + invested - back, end, invested, net: back - invested,
      folded: !!p.folded, shown: h.result.shown?.[seat] || null, me: seat === mySeat,
    };
  }).sort((a, b) => a.seat - b.seat);
  const nameOf = (seat) => seats.find(s => s.seat === seat)?.name || `Seat ${seat + 1}`;
  const me = h.players[mySeat];
  return {
    // h.sb / h.bb are the blinds' seats; the amounts are the table's settings.
    num: h.num, ts, mySeat, sb: num(view.settings?.smallBlind), bb: num(view.settings?.bigBlind), dealer: h.dealer,
    board: (h.board || []).map(c => ({ rank: c.rank, suit: c.suit })),
    myHole: me?.hole ? me.hole.map(c => ({ rank: c.rank, suit: c.suit })) : null,
    showdown: !!h.result.showdown,
    seats,
    winners: (h.result.winners || []).map(w => ({ seat: w.seat, name: nameOf(w.seat), amount: num(w.amount), handName: w.handName || null })),
    // Run it twice: each run's board and winners.
    ...(Array.isArray(h.result.runs) ? { runs: h.result.runs.map(r => ({
      board: (r.board || []).map(c => ({ rank: c.rank, suit: c.suit })),
      winners: (r.winners || []).map(w => ({ seat: w.seat, name: nameOf(w.seat), amount: num(w.amount), handName: w.handName || null })),
    })) } : {}),
    log: (h.log || []).map(e => ({ seat: e.seat, street: e.street, action: e.action, amount: num(e.amount), total: num(e.total) })),
  };
}

export function normalizeFriendHands(list) {
  if (!Array.isArray(list)) return [];
  return list.filter(r => r && typeof r === 'object' && Number.isFinite(r.num) && Array.isArray(r.seats)).slice(-MAX_HANDS);
}

// A hand added once (by its number), newest last, the last MAX_HANDS kept.
export function addFriendHand(list, rec) {
  const all = normalizeFriendHands(list);
  if (!rec || all.some(r => r.num === rec.num)) return all;
  return [...all, rec].slice(-MAX_HANDS);
}

// Who's up and down over the hands kept: [{ name, hands, net, me }], biggest
// winner first.
export function friendLedger(list) {
  const rows = new Map();
  for (const r of normalizeFriendHands(list)) {
    for (const s of r.seats) {
      const row = rows.get(s.name) || { name: s.name, hands: 0, net: 0, me: false };
      row.hands += 1;
      row.net += num(s.net);
      row.me = row.me || !!s.me;
      rows.set(s.name, row);
    }
  }
  return [...rows.values()].sort((a, b) => b.net - a.net || a.name.localeCompare(b.name));
}

// The seats in the hand from the button round the table, with their position names.
function positionsOf(rec) {
  const order = rec.seats.map(s => s.seat).sort((a, b) => a - b);
  const n = order.length;
  const names = positionsFor(n);
  if (!names || names.length !== n) return null;
  // The button: the dealer's seat if it's in the hand, else the next one after it.
  let start = order.findIndex(s => s >= rec.dealer);
  if (start < 0) start = 0;
  if (order[start] !== rec.dealer && n > 2) start = (start - 1 + n) % n;
  const pos = {};
  for (let i = 0; i < n; i++) pos[order[(start + i) % n]] = names[i];
  return pos;
}

// A Friends hand as a Bots-style hand record (engine/handHistory.js), so it can be
// copied as text (handText.js) and opened in Review a hand (handToSpot.js).
// You are 'player'; everyone else is their seat number.
export function friendToRecord(rec) {
  if (!rec) return null;
  const pos = positionsOf(rec) || {};
  const id = (seat) => (seat === rec.mySeat ? 'player' : String(seat));
  const totals = {};
  let street = 'preflop';
  const actions = rec.log.map(e => {
    if (e.street !== street) { street = e.street; for (const k of Object.keys(totals)) delete totals[k]; }
    const before = totals[e.seat] || 0;
    totals[e.seat] = e.total;
    const added = Math.max(0, e.total - before);
    const a = String(e.action).toLowerCase();
    const action = a === 'sb' || a === 'bb' ? 'blind' : a === 'all-in' ? 'all-in' : a;
    return { actor: id(e.seat), action, amount: action === 'fold' || action === 'check' ? 0 : added, street: e.street };
  });
  const botHoleCards = {};
  for (const s of rec.seats) if (s.shown && s.seat !== rec.mySeat) botHoleCards[String(s.seat)] = s.shown;
  return {
    handNum: rec.num, timestamp: rec.ts,
    playerPosition: pos[rec.mySeat] || null,
    blinds: { sb: rec.sb, bb: rec.bb },
    playerHoleCards: rec.myHole || [],
    botHoleCards, board: rec.board, actions, showdown: rec.showdown,
    players: rec.seats.map(s => ({ id: id(s.seat), name: s.me ? 'You' : s.name, position: pos[s.seat] || null, start: s.start, end: s.end, net: s.net })),
    result: { winners: rec.winners.map(w => ({ ...w, name: w.seat === rec.mySeat ? 'You' : w.name })) },
    ...(rec.runs ? { runs: rec.runs.map(r => ({ board: r.board, winners: r.winners.map(w => ({ ...w, name: w.seat === rec.mySeat ? 'You' : w.name })) })) } : {}),
  };
}
