// Pot odds and equity calculator (the Odds tab).
//
// Equity: how often each hand wins at showdown, counting a split as a share of
// the pot. Players are given as card lists; a player with fewer than two cards
// gets the missing cards dealt at random ("any hand"). The board can hold 0-5
// cards and the rest is run out.
//
// When the number of possible deals is small (every opponent's hand known, or
// one random hand on the turn or river) every deal is counted, so the answer is
// exact. Otherwise deals are sampled (Monte Carlo), which is close to the true
// number (within about half a percent at the default 20,000 deals).
//
// Pot odds: the share of the final pot you put in by calling, which is the
// equity a call needs to break even. `pot` is everything in the middle,
// including the bet you face; `toCall` is what calling costs you.

import { cardId, scoreIds } from './botBrain/cards.js';

export const MAX_PLAYERS = 6;          // you plus up to five opponents
const EXACT_LIMIT = 120_000;           // most deals counted one by one
export const DEFAULT_SAMPLES = 20_000;

const toIds = cards => cards.filter(Boolean).map(c => (typeof c === 'number' ? c : cardId(c)));

// n choose k (small numbers only).
function choose(n, k) {
  if (k < 0 || k > n) return 0;
  let r = 1;
  for (let i = 0; i < k; i++) r = (r * (n - i)) / (i + 1);
  return Math.round(r);
}

// Checks the inputs and says what's missing or wrong, in words for the screen.
// players: [[card|null, card|null], ...] with you first; board: up to 5 cards.
export function checkInputs(players, board) {
  const all = [...players.flat(), ...board].filter(Boolean);
  const seen = new Set();
  for (const c of all) {
    const id = typeof c === 'number' ? c : cardId(c);
    if (seen.has(id)) return { ok: false, reason: 'The same card is in two places.' };
    seen.add(id);
  }
  if (toIds(players[0] || []).length < 2) return { ok: false, reason: 'Pick your two cards to see your equity.' };
  if (players.length < 2) return { ok: false, reason: 'Add an opponent.' };
  if (players.length > MAX_PLAYERS) return { ok: false, reason: `At most ${MAX_PLAYERS} players.` };
  if (toIds(board).length > 5) return { ok: false, reason: 'The board holds five cards at most.' };
  return { ok: true };
}

// How many different deals there are, and whether counting them all is quick.
export function dealCount(players, board) {
  const known = players.flat().filter(Boolean).length + board.filter(Boolean).length;
  const missing = players.map(p => 2 - toIds(p).length);
  const randomPlayers = missing.filter(m => m > 0);
  const runout = 5 - toIds(board).length;
  let left = 52 - known;
  let count = choose(left, runout);
  left -= runout;
  for (const m of randomPlayers) { count *= choose(left, m); left -= m; }
  // Exact counting walks the run-out and at most one opponent's missing cards.
  const exactOk = randomPlayers.length <= 1 && count <= EXACT_LIMIT;
  return { count, exactOk };
}

// Every k-card set from `pool`, passed to fn as an array (reused, don't keep it).
function eachCombo(pool, k, fn) {
  const pick = new Array(k);
  const rec = (start, depth) => {
    if (depth === k) { fn(pick); return; }
    for (let i = start; i <= pool.length - (k - depth); i++) {
      pick[depth] = pool[i];
      rec(i + 1, depth + 1);
    }
  };
  rec(0, 0);
}

// Adds one finished deal to the tallies: whoever has the best hand wins, ties split.
function settle(hands, boardIds, tally, scores) {
  let best = -1, winners = 0;
  for (let p = 0; p < hands.length; p++) {
    const s = scoreIds([...hands[p], ...boardIds]);
    scores[p] = s;
    if (s > best) { best = s; winners = 1; } else if (s === best) winners++;
  }
  for (let p = 0; p < hands.length; p++) {
    if (scores[p] !== best) continue;
    if (winners === 1) tally[p].win++;
    else { tally[p].tie++; tally[p].share += 1 / winners; }
  }
}

// Equity for every player.
//   players: [[card|null, card|null], ...], you first
//   board:   [card|null x 0..5]
// Returns { players: [{ win, tie, equity }], exact, deals } with win/tie/equity
// as fractions (0..1), or { error } when the inputs can't be worked out.
export function calcEquity({ players, board = [], samples = DEFAULT_SAMPLES, rng = Math.random }) {
  const check = checkInputs(players, board);
  if (!check.ok) return { error: check.reason };

  const known = players.map(toIds);
  const boardIds = toIds(board);
  const used = new Set([...known.flat(), ...boardIds]);
  const free = [];
  for (let i = 0; i < 52; i++) if (!used.has(i)) free.push(i);
  const runout = 5 - boardIds.length;
  const tally = players.map(() => ({ win: 0, tie: 0, share: 0 }));
  const scores = new Array(players.length);
  const { exactOk } = dealCount(players, board);
  let deals = 0;

  if (exactOk) {
    const openSeat = known.findIndex(h => h.length < 2); // -1 when every hand is known
    const missing = openSeat < 0 ? 0 : 2 - known[openSeat].length;
    eachCombo(free, runout, (run) => {
      const fullBoard = [...boardIds, ...run];
      if (!missing) { settle(known, fullBoard, tally, scores); deals++; return; }
      const rest = free.filter(id => !run.includes(id));
      eachCombo(rest, missing, (extra) => {
        const hands = known.map((h, i) => (i === openSeat ? [...h, ...extra] : h));
        settle(hands, fullBoard, tally, scores);
        deals++;
      });
    });
  } else {
    // Sample deals: shuffle just enough of the free cards for each one.
    const deck = free.slice();
    const need = known.reduce((n, h) => n + (2 - h.length), 0) + runout;
    for (let it = 0; it < samples; it++) {
      for (let i = 0; i < need; i++) {
        const j = i + Math.floor(rng() * (deck.length - i));
        const t = deck[i]; deck[i] = deck[j]; deck[j] = t;
      }
      let k = 0;
      const hands = known.map(h => {
        if (h.length === 2) return h;
        const out = h.slice();
        while (out.length < 2) out.push(deck[k++]);
        return out;
      });
      const fullBoard = boardIds.slice();
      for (let i = 0; i < runout; i++) fullBoard.push(deck[k++]);
      settle(hands, fullBoard, tally, scores);
      deals++;
    }
  }

  return {
    exact: exactOk,
    deals,
    players: tally.map(t => ({
      win: t.win / deals,
      tie: t.tie / deals,
      equity: (t.win + t.share) / deals,
    })),
  };
}

// Pot odds for a call. Amounts can be any unit (chips, dollars, big blinds).
//   pot:    everything in the middle now, including the bet you face
//   toCall: what calling costs you
// Returns null for amounts that make no sense, else
//   { need, ratio, winTotal } — need is the break-even equity (0..1), ratio is
//   pot : call (3 means 3 to 1), winTotal is the pot you'd win after calling.
export function potOdds(pot, toCall) {
  if (!(pot > 0) || !(toCall > 0)) return null;
  return { need: toCall / (pot + toCall), ratio: pot / toCall, winTotal: pot + toCall };
}

// What a call is worth on average, counting only this call (no later bets):
// win the final pot `equity` of the time, and the call is spent either way.
export function callEV(equity, pot, toCall) {
  return equity * (pot + toCall) - toCall;
}

// "3 : 1" or "2.5 : 1" style ratio text.
export function ratioText(ratio) {
  const r = Math.round(ratio * 10) / 10;
  return `${Number.isInteger(r) ? r : r.toFixed(1)} : 1`;
}

// 0.4237 -> "42.4%"; tiny non-zero values show as "<0.1%".
export function pctText(x) {
  if (x > 0 && x < 0.0005) return '<0.1%';
  return `${(x * 100).toFixed(1)}%`;
}
