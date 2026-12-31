// A bot-only table for tests and tuning: plays whole hands in plain JS with the
// real betting loop (bettingRound.js), side pots (sidePots.js) and showdown
// (compareHands), every seat driven by the bot brain. Seeded, so a run can be
// repeated exactly. Used by tests/unit/bot-soak.test.mjs and scripts/dev/sim-bots.mjs.

import { runBotTurns, firstToActSeat } from '../bettingRound.js';
import { buildSidePots } from '../sidePots.js';
import { compareHands } from '../gtoLogic.js';
import { RANKS, SUITS } from './cards.js';
import { createBrain, decideBotAction, brainAfterHand, createReads, recordHand, seededRng } from './index.js';
import { normalizeAction, POSITIONS_BY_COUNT } from './adapter.js';

const BB = 1000, SB = 500, RAISE_CAP = 4;

function shuffled(rng) {
  const deck = SUITS.flatMap(suit => RANKS.map(rank => ({ rank, suit })));
  for (let i = deck.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }
  return deck;
}

/**
 * players: [{ style, level?, chips?, scripted? }] (level: a botLevels.js id, for a blended bot at that level). scripted(sit) → action overrides the
 * brain (used for "the human" in adaptation tests).
 * blindsFor(h) → { sb, bb, ante? } sets each hand's blinds and ante (rising blinds for a Sit & Go); 500/1,000 by default.
 * Returns { problems, perPlayer, reads, handsPlayed }.
 */
export function simulate({ players, hands = 500, seed = 1, iterations = 90, startChips = 100 * BB, rebuy = true, onHand, blindsFor = null } = {}) {
  const rng = seededRng(seed);
  const bots = players.map((p, i) => ({
    id: p.id ?? `p${i}`, name: p.id ?? `P${i}`, style: p.style,
    level: p.level ?? null, brain: createBrain(p.style, rng, p.level ?? null), scripted: p.scripted || null,
    chips: p.chips ?? startChips, folded: false, streetBet: 0, holeCards: [],
    net: 0, rebuys: 0, tiltMax: 0,
  }));
  const reads = createReads();
  const problems = [];
  let dealer = 0;
  let bank = bots.reduce((s, b) => s + b.chips, 0);

  for (let h = 0; h < hands; h++) {
    const { sb: SBh, bb: BBh, ante: ANTEh = 0 } = blindsFor ? blindsFor(h) : { sb: SB, bb: BB };
    // Re-buy busted players so the table stays full.
    for (const b of bots) if (b.chips <= 0 && rebuy) { b.chips = startChips; b.rebuys++; bank += startChips; }
    const live = bots.map((b, i) => i).filter(i => bots[i].chips > 0);
    if (live.length < 2) break;
    while (bots[dealer].chips <= 0) dealer = (dealer + 1) % bots.length;
    const n = live.length;
    const dPos = live.indexOf(dealer);
    const positions = POSITIONS_BY_COUNT[Math.min(6, n)];
    const posOf = {};
    live.forEach((seatIdx, k) => { posOf[seatIdx] = positions[Math.min(positions.length - 1, (k - dPos + n) % n)]; });

    const deck = shuffled(rng);
    const stackBefore = {};
    for (const i of bots.keys()) {
      const b = bots[i];
      stackBefore[b.id] = b.chips;
      b.folded = b.chips <= 0; b.streetBet = 0; b.invested = 0;
      b.holeCards = b.folded ? [] : [deck.pop(), deck.pop()];
      b.position = posOf[i];
    }
    const board = [deck.pop(), deck.pop(), deck.pop(), deck.pop(), deck.pop()];
    const history = [];

    // Blinds (heads-up: the button posts the small blind).
    const sbIdx = n === 2 ? dealer : live[(dPos + 1) % n];
    const bbIdx = n === 2 ? live[(dPos + 1) % n] : live[(dPos + 2) % n];
    const post = (i, amt) => {
      const a = Math.min(amt, bots[i].chips);
      bots[i].chips -= a; bots[i].streetBet += a; bots[i].invested += a;
      history.push({ street: 'preflop', id: bots[i].id, action: 'post', total: bots[i].streetBet });
    };
    // Antes (a Sit & Go's late levels) go straight into the pot, before the blinds.
    let antes = 0;
    if (ANTEh > 0) for (const i of live) {
      const a = Math.min(ANTEh, bots[i].chips);
      bots[i].chips -= a; bots[i].invested += a; antes += a;
    }
    post(sbIdx, SBh); post(bbIdx, BBh);
    let pot = antes + bots.reduce((s, b) => s + b.streetBet, 0);

    // Seats for runBotTurns: seat 0 = an absent hero, seat k = bots[k-1].
    const numSeats = bots.length + 1;
    const dealerSeat = dealer + 1;
    let ended = false;

    for (const street of ['preflop', 'flop', 'turn', 'river']) {
      const vis = street === 'preflop' ? [] : street === 'flop' ? board.slice(0, 3) : street === 'turn' ? board.slice(0, 4) : board;
      if (street !== 'preflop') bots.forEach(b => { b.streetBet = 0; });
      const canAct = bots.map((b, i) => i).filter(i => !bots[i].folded && bots[i].chips > 0);
      const inHand = bots.filter(b => !b.folded);
      if (inHand.length < 2) { ended = true; break; }
      const tableBet0 = street === 'preflop' ? Math.max(...bots.map(b => b.streetBet)) : 0;
      const needsAction = canAct.length >= 2 || canAct.some(i => bots[i].streetBet < tableBet0);
      if (!needsAction) continue;

      const pending = new Set(canAct.map(i => i + 1));
      // firstToActSeat works on the full ring, empty seats are skipped by the walk.
      let start = street === 'preflop'
        ? (n === 2 ? dealerSeat : bbIdx + 2)
        : firstToActSeat(street, dealerSeat, numSeats);
      if (start === 0) start = 1;

      let tableBetNow = tableBet0;
      const decide = (bot, botIdx, { tableBet, toCall, pot: potNow, raiseCount }) => {
        const sit = {
          street, hole: bot.holeCards, board: vis, bigBlind: BBh, pot: potNow,
          tableBet, streetBet: bot.streetBet, stack: bot.chips,
          minRaiseTo: Math.max(BBh, tableBet * 2), raiseCount,
          position: bot.position, numPlayers: n, selfId: bot.id,
          opponents: bots.filter((o, j) => j !== botIdx && !o.folded && (o.chips > 0 || o.streetBet > 0 || o.invested > 0))
            .map(o => ({ id: o.id, stack: o.chips, streetBet: o.streetBet, position: o.position, folded: o.folded })),
          history,
        };
        const d = bot.scripted ? bot.scripted(sit, rng) : decideBotAction(sit, bot.brain, reads, rng, { iterations });
        const norm = normalizeAction(d, { toCall, tableBet, streetBet: bot.streetBet, stack: bot.chips, raiseCount, raiseCap: RAISE_CAP });
        history.push({ street, id: bot.id, action: norm.action === 'fold' ? 'fold' : norm.label, total: norm.total });
        if (norm.action === 'raise') tableBetNow = norm.total;
        return norm.action === 'raise' ? { action: 'raise', target: norm.total } : { action: norm.action };
      };
      const r = runBotTurns({
        bots, startSeat: start, pending, tableBet: tableBet0, raiseCount: 0, raiseCap: RAISE_CAP,
        heroCanAct: false, decide, pot,
      });
      // Copy back chips/bets/folds.
      r.bots.forEach((nb, i) => {
        const added = (nb.streetBet || 0) - (bots[i].streetBet || 0);
        bots[i].chips = nb.chips; bots[i].folded = nb.folded;
        bots[i].invested += Math.max(0, added); bots[i].streetBet = nb.streetBet;
      });
      pot += r.potAdded;
      if (bots.filter(b => !b.folded).length < 2) { ended = true; break; }
    }

    // Award pots.
    const participants = bots.map(b => ({ id: b.id, investment: b.invested, folded: b.folded, holeCards: b.holeCards }));
    const pots = buildSidePots(participants);
    const win = {};
    const contenders = bots.filter(b => !b.folded);
    for (const p of pots) {
      let winners;
      if (p.eligible.length === 1) winners = p.eligible;
      else {
        winners = [p.eligible[0]];
        for (const q of p.eligible.slice(1)) {
          const c = compareHands([...q.holeCards, ...board], [...winners[0].holeCards, ...board]);
          if (c === 'win') winners = [q]; else if (c === 'split') winners.push(q);
        }
      }
      const share = Math.floor(p.amount / winners.length);
      winners.forEach((w, k) => { win[w.id] = (win[w.id] || 0) + share + (k === 0 ? p.amount - share * winners.length : 0); });
    }
    for (const b of bots) b.chips += win[b.id] || 0;

    // Checks.
    const total = bots.reduce((s, b) => s + b.chips, 0);
    if (total !== bank) problems.push(`hand ${h}: chips ${total} != ${bank}`);
    if (bots.some(b => b.chips < 0)) problems.push(`hand ${h}: negative stack`);

    // Reads and moods.
    const showdown = contenders.length >= 2 ? contenders.map(b => ({ id: b.id, hole: b.holeCards })) : [];
    recordHand(reads, { players: bots.filter(b => stackBefore[b.id] > 0).map(b => b.id), history, showdown, board });
    for (const b of bots) {
      if (stackBefore[b.id] <= 0) continue;
      const net = b.chips - stackBefore[b.id];
      b.net += net;
      const lostAsFavorite = net < 0 && showdown.length && contenders.includes(b) && bigHand(b.holeCards, board);
      b.brain = brainAfterHand(b.brain, { net, stackBefore: stackBefore[b.id], bigBlind: BBh, lostAsFavorite });
      b.tiltMax = Math.max(b.tiltMax, b.brain.mood.tilt);
    }
    onHand?.({ h, bots, history, board, win, stackBefore });
    dealer = (dealer + 1) % bots.length;
  }
  return { problems, bots, reads };
}

function bigHand(hole, board) {
  // Lost holding two pair or better: counts as a bad beat for tilt.
  const ranks = [...hole, ...board].map(c => c.rank);
  const cnt = {}; ranks.forEach(r => { cnt[r] = (cnt[r] || 0) + 1; });
  const pairs = Object.values(cnt).filter(c => c >= 2).length;
  return pairs >= 2 || Object.values(cnt).some(c => c >= 3);
}

export function styleStats(result) {
  const rows = [];
  for (const b of result.bots) {
    const s = result.reads.players[b.id];
    if (!s) continue;
    rows.push({
      id: b.id, style: b.style, level: b.level ?? null, hands: s.hands,
      vpip: s.vpip / s.hands, pfr: s.pfr / s.hands,
      threeBet: s.threeBetOpp ? s.threeBet / s.threeBetOpp : 0,
      af: s.postCalls ? s.postAggr / s.postCalls : s.postAggr,
      foldToBet: s.facedBet ? s.foldedToBet / s.facedBet : 0,
      bbPer100: (b.net / BB) / (s.hands / 100), tiltMax: b.tiltMax,
    });
  }
  return rows;
}

