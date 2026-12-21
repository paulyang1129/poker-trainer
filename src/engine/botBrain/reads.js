// What the bots have seen of each player (the human and each other), from the
// actions everyone at the table can see. Kept as simple counts; getRead blends
// them with a typical-player prior, so a few hands don't swing a bot's opinion.
//
// history entries: { street, id, action: 'post'|'fold'|'check'|'call'|'bet'|'raise'|'all-in', total }

import { cardId } from './cards.js';
import { readHand } from './handRead.js';

export function createReads() {
  return { players: {} };
}

const blank = () => ({
  hands: 0, vpip: 0, pfr: 0, threeBetOpp: 0, threeBet: 0,
  postAggr: 0, postCalls: 0, facedBet: 0, foldedToBet: 0,
  riverBets: 0, bluffsShown: 0, valueShown: 0,
});

const AGGR = new Set(['bet', 'raise', 'all-in']);

// Normalise an 'all-in' into what it was: a call if it didn't raise the bet.
function classify(history) {
  const out = [];
  let street = null, top = 0;
  for (const h of history) {
    if (h.street !== street) { street = h.street; top = 0; }
    let action = h.action;
    if (action === 'post') { top = Math.max(top, h.total || 0); out.push({ ...h }); continue; }
    if (action === 'all-in') action = (h.total || 0) > top ? (top === 0 ? 'bet' : 'raise') : 'call';
    if (action === 'bet' && street === 'preflop') action = 'raise';
    if ((h.total || 0) > top) top = h.total || 0;
    out.push({ ...h, action });
  }
  return out;
}
export { classify as classifyHistory };

// Record one finished hand. hand: { players: [ids], history, showdown: [{ id, hole }], board }
// Mutates and returns reads (cheap; the bots share one table-wide record).
export function recordHand(reads, hand) {
  const hist = classify(hand.history || []);
  const p = id => (reads.players[id] = reads.players[id] || blank());
  for (const id of hand.players || []) p(id).hands++;

  // Preflop: voluntarily put in, raised, 3-bet when facing one raise.
  const pre = hist.filter(h => h.street === 'preflop' && h.action !== 'post');
  const seenVpip = new Set(), seenPfr = new Set(), seen3 = new Set();
  let raises = 0;
  for (const h of pre) {
    if (raises === 1 && !seen3.has(h.id)) { seen3.add(h.id); p(h.id).threeBetOpp++; if (h.action === 'raise') p(h.id).threeBet++; }
    if ((h.action === 'call' || h.action === 'raise') && !seenVpip.has(h.id)) { seenVpip.add(h.id); p(h.id).vpip++; }
    if (h.action === 'raise') { if (!seenPfr.has(h.id)) { seenPfr.add(h.id); p(h.id).pfr++; } raises++; }
  }

  // Postflop: aggression, and folding when facing a bet.
  for (const street of ['flop', 'turn', 'river']) {
    let betOut = false;
    const faced = new Set();
    for (const h of hist.filter(x => x.street === street)) {
      if (AGGR.has(h.action)) { p(h.id).postAggr++; if (street === 'river') p(h.id).riverBets++; }
      if (h.action === 'call') p(h.id).postCalls++;
      if (betOut && !faced.has(h.id) && h.action !== 'check') {
        faced.add(h.id);
        p(h.id).facedBet++;
        if (h.action === 'fold') p(h.id).foldedToBet++;
      }
      if (AGGR.has(h.action)) betOut = true;
    }
  }

  // Showdown: did the last river bettor have it?
  const riverAggr = [...hist].reverse().find(h => h.street === 'river' && AGGR.has(h.action));
  if (riverAggr && hand.showdown && hand.board && hand.board.length === 5) {
    const shown = hand.showdown.find(s => s.id === riverAggr.id && s.hole && s.hole.length === 2);
    if (shown) {
      const r = readHand(shown.hole.map(cardId), hand.board.map(cardId));
      if (r.bucket === 'air' || r.bucket === 'weak' || r.bucket === 'draw') p(shown.id).bluffsShown++;
      else p(shown.id).valueShown++;
    }
  }
  return reads;
}

// Blend what's been seen with a typical player. adapt (0..1) is how much this
// bot trusts its reads at all.
export function getRead(reads, id, adapt = 0.5) {
  const s = (reads && reads.players && reads.players[id]) || blank();
  const blend = (hits, n, prior, k = 12) => {
    const observed = (hits + prior * k) / (n + k);
    return prior + adapt * (observed - prior);
  };
  const postN = s.postAggr + s.postCalls;
  return {
    hands: s.hands,
    vpip: blend(s.vpip, s.hands, 0.28),
    pfr: blend(s.pfr, s.hands, 0.18),
    threeBet: blend(s.threeBet, s.threeBetOpp, 0.07, 15),
    aggrFreq: blend(s.postAggr, postN, 0.42),
    foldToBet: blend(s.foldedToBet, s.facedBet, 0.45),
    bluffiness: blend(s.bluffsShown, s.bluffsShown + s.valueShown, 0.3, 4),
  };
}
