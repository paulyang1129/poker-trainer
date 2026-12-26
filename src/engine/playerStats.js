// Lifetime player stats for the profile: how many hands you played, how often
// you won, how loose and how aggressive you play, kept separately for the
// Trainer, the Bots table and Friends tables. Pure JS (no storage, no React):
// platform/storage.js saves the totals, and each table turns its finished hand
// into a summary with one of the helpers below.
//
// What each stat means (these are the usual poker tracker stats):
//   Hands won      hands where you finished with more chips than you started
//   VPIP           "plays hands": you put chips in preflop by choice (call or raise,
//                  not just posting a blind), out of hands where you made a preflop choice
//   PFR            you raised preflop, out of the same hands
//   Aggression     bets and raises out of bets, raises and calls (any street):
//                  how often you put chips in by betting rather than calling
//   Saw the flop   you were still in when the flop came, out of hands played
//   Showdowns won  showdowns you won (all or part of the pot), out of showdowns you reached
//   Won / lost     net result in big blinds, so different stakes compare fairly

import { classifyHistory } from './botBrain/reads.js';
import { recordToHistory } from './botBrain/tableBots.js';

export const STAT_MODES = ['trainer', 'bots', 'friends'];

export const blankModeStats = () => ({
  hands: 0, handsWon: 0,
  net: 0, netBB: 0, biggestWin: 0,
  preflopChoices: 0, vpip: 0, pfr: 0,
  bets: 0, raises: 0, calls: 0, checks: 0, folds: 0,
  sawFlop: 0, showdowns: 0, showdownsWon: 0,
  decisions: 0, goodDecisions: 0,     // graded decisions (Trainer)
});

export const emptyPlayerStats = () => ({
  version: 1,
  modes: Object.fromEntries(STAT_MODES.map(m => [m, blankModeStats()])),
});

// Fill in anything missing (older saves, new fields) and drop junk.
export function normalizePlayerStats(saved) {
  const out = emptyPlayerStats();
  const modes = saved && typeof saved === 'object' ? saved.modes : null;
  if (!modes) return out;
  for (const m of STAT_MODES) {
    const src = modes[m] || {};
    for (const k of Object.keys(out.modes[m])) {
      const v = Number(src[k]);
      if (Number.isFinite(v)) out.modes[m][k] = v;
    }
  }
  return out;
}

/**
 * One finished hand from your seat.
 * history:     [{ street, id, action: 'post'|'fold'|'check'|'call'|'bet'|'raise'|'all-in', total }]
 *              (the shape the bot brains use; 'all-in' is sorted into a bet, raise or call)
 * me:          your id in that history
 * net:         chips you ended with minus chips you started with
 * bigBlind:    the hand's big blind (for the result in big blinds)
 * boardCards:  how many board cards were dealt by the end of the hand
 * showdown:    you were still in at a showdown; wonShowdown: you took (part of) a pot there
 * countFrom:   history entries before this index weren't your choice (a Trainer
 *              situation's set-up action) and don't count toward your play style
 */
export function summarizeHand({ history = [], me = 'player', net = 0, bigBlind = 0, boardCards = 0,
  showdown = false, wonShowdown = false, countFrom = 0 }) {
  const hist = classifyHistory(history);
  const mine = hist.filter((h, i) => h.id === me && h.action !== 'post' && i >= countFrom);
  const pre = mine.filter(h => h.street === 'preflop');
  const count = a => mine.filter(h => h.action === a).length;
  // Folding before the flop means you didn't see it, even if it was dealt later (all-in run-outs).
  const foldedPreflop = hist.some(h => h.id === me && h.street === 'preflop' && h.action === 'fold');
  return {
    won: net > 0,
    net,
    netBB: bigBlind > 0 ? net / bigBlind : 0,
    preflopChoice: pre.length > 0,
    vpip: pre.some(h => h.action === 'call' || h.action === 'raise'),
    pfr: pre.some(h => h.action === 'raise'),
    bets: count('bet'), raises: count('raise'), calls: count('call'),
    checks: count('check'), folds: count('fold'),
    sawFlop: !foldedPreflop && boardCards >= 3,
    showdown: !!showdown,
    wonShowdown: !!showdown && !!wonShowdown,
  };
}

// Add one hand to the totals. graded: { decisions, good } for hands whose
// decisions were graded (the Trainer). Returns a new stats object.
export function addHand(stats, mode, summary, graded = null) {
  if (!STAT_MODES.includes(mode) || !summary) return stats;
  const next = normalizePlayerStats(stats);
  const s = next.modes[mode];
  s.hands += 1;
  if (summary.won) s.handsWon += 1;
  // A Sit & Go hand is won or lost in tournament chips, not bank chips: it
  // counts in big blinds (netBB) but not in the chip totals or the biggest win.
  if (!summary.tournament) {
    s.net += summary.net || 0;
    if ((summary.net || 0) > s.biggestWin) s.biggestWin = summary.net;
  }
  s.netBB = Math.round((s.netBB + (summary.netBB || 0)) * 100) / 100;
  if (summary.preflopChoice) {
    s.preflopChoices += 1;
    if (summary.vpip) s.vpip += 1;
    if (summary.pfr) s.pfr += 1;
  }
  for (const k of ['bets', 'raises', 'calls', 'checks', 'folds']) s[k] += summary[k] || 0;
  if (summary.sawFlop) s.sawFlop += 1;
  if (summary.showdown) s.showdowns += 1;
  if (summary.wonShowdown) s.showdownsWon += 1;
  if (graded && graded.decisions > 0) {
    s.decisions += graded.decisions;
    s.goodDecisions += graded.good || 0;
  }
  return next;
}

// Totals for one mode, or 'all' for every mode added together.
export function modeTotals(stats, mode = 'all') {
  const st = normalizePlayerStats(stats);
  if (mode !== 'all') return st.modes[mode] || blankModeStats();
  const out = blankModeStats();
  for (const m of STAT_MODES) {
    const s = st.modes[m];
    for (const k of Object.keys(out)) {
      out[k] = k === 'biggestWin' ? Math.max(out[k], s[k]) : out[k] + s[k];
    }
  }
  out.netBB = Math.round(out.netBB * 100) / 100;
  return out;
}

const pct = (n, d) => (d > 0 ? Math.round((n / d) * 100) : null);

// The numbers the profile shows. A percentage is null until there's anything to count.
export function statLines(totals) {
  const t = totals || blankModeStats();
  return {
    hands: t.hands,
    winRate: pct(t.handsWon, t.hands),
    netBB: t.netBB,
    biggestWin: t.biggestWin,
    vpip: pct(t.vpip, t.preflopChoices),
    pfr: pct(t.pfr, t.preflopChoices),
    aggression: pct(t.bets + t.raises, t.bets + t.raises + t.calls),
    sawFlop: pct(t.sawFlop, t.hands),
    showdownWin: pct(t.showdownsWon, t.showdowns),
    accuracy: pct(t.goodDecisions, t.decisions),
  };
}

// A word for a play style from VPIP and aggression, once there are enough hands to say.
export const STYLE_MIN_HANDS = 20;
export function playStyle(totals) {
  const l = statLines(totals);
  if (l.hands < STYLE_MIN_HANDS || l.vpip == null || l.aggression == null) return null;
  const loose = l.vpip >= 30;
  const aggressive = l.aggression >= 50;
  if (loose) return aggressive ? 'Loose-aggressive' : 'Loose-passive';
  return aggressive ? 'Tight-aggressive' : 'Tight-passive';
}

// ── One hand from each table ─────────────────────────────────────────────────

// Bots table: the hand-history record (engine/handHistory.js) after finalizeHandRecord.
export function botsHandSummary(record) {
  if (!record || !record.result) return null;
  const me = (record.players || []).find(p => p.id === 'player');
  const others = (record.players || []).filter(p => p.id !== 'player');
  const inAtEnd = me ? me.foldedOn == null : !(record.actions || []).some(a => a.actor === 'player' && a.action === 'fold');
  const showdown = inAtEnd && others.some(p => p.foldedOn == null);
  const net = record.result.playerNet ?? me?.net ?? 0;
  const summary = summarizeHand({
    history: recordToHistory(record.actions || []),
    me: 'player',
    net,
    bigBlind: record.blinds?.bb || 0,
    boardCards: boardDealt(record),
    showdown,
    // result.won: true = won, null = split pot, false = lost
    wonShowdown: showdown && record.result.won !== false,
  });
  // Played at a Sit & Go (BotPractice marks the record): tournament chips.
  return record.mode === 'sng' ? { ...summary, tournament: true } : summary;
}

// How far the board got in a Bots hand: the record keeps all five cards, so go
// by who was still in and whether anyone acted on a later street.
function boardDealt(record) {
  const acts = record.actions || [];
  const streets = new Set(acts.map(a => a.street));
  if (streets.has('river')) return 5;
  if (streets.has('turn')) return 4;
  if (streets.has('flop')) return 3;
  // No postflop action: the flop came only if two or more were still in (an all-in run-out).
  const inAtEnd = (record.players || []).filter(p => p.foldedOn == null).length;
  return inAtEnd >= 2 ? Math.min(5, (record.board || []).length) : 0;
}

// Friends table: the finished hand as a player's view has it (viewFor in
// engine/friendTable.js, with its public action log) and that player's seat.
export function friendsHandSummary(hand, mySeat, bigBlind) {
  if (!hand || !hand.result || !hand.players || !hand.players[mySeat]) return null;
  const me = hand.players[mySeat];
  const res = hand.result;
  const got = (res.winners || []).filter(w => w.seat === mySeat).reduce((n, w) => n + (w.amount || 0), 0)
    + (res.returned || []).filter(w => w.seat === mySeat).reduce((n, w) => n + (w.amount || 0), 0);
  const history = (hand.log || []).map(e => ({
    street: e.street,
    id: e.seat === mySeat ? 'me' : `seat-${e.seat}`,
    action: /^(sb|bb)$/i.test(e.action) ? 'post' : String(e.action).toLowerCase(),
    total: e.total ?? 0,
  }));
  const showdown = !!res.showdown && !me.folded;
  return summarizeHand({
    history, me: 'me',
    net: got - (me.invested || 0),
    bigBlind,
    boardCards: (hand.board || []).length,
    showdown,
    wonShowdown: showdown && (res.winners || []).some(w => w.seat === mySeat && w.amount > 0),
  });
}
