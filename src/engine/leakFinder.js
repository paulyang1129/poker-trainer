// Leak finder: works out where the player loses the most and which Trainer
// spots practise it.
//
// It reads three things the app already keeps:
//   grades      one entry per graded Trainer spot (spotGradeEntry below): which
//               spot, what the player did and what the right play was. This is
//               how it tells "folds too much" from "calls too much".
//   drillStats  played / right per spot (platform/storage.js recordDrill), the
//               longer record, for streets and single spots that keep going wrong.
//   playStats   lifetime profile stats (engine/playerStats.js) from real play at
//               the Bots and Friends tables: how many hands, raises, calls.
//
// findLeaks() returns the leaks ranked worst first, each with the evidence in
// plain words and the spots that work on it ({ id, vi }: a situation id and an
// index into its flat variant list, the same index dealSituation takes).
//
// Pure JS: no React, window or localStorage.

import { SITUATIONS, SITUATION_GROUPS, SITUATION_BY_ID, spotOf, buildState } from './situations.js';
import { dealMultiway } from './multiwaySpots.js';
import { seededRng } from './botBrain/rng.js';
import { modeTotals, statLines } from './playerStats.js';

// How much evidence a leak needs before it's named. Few hands say little.
export const LEAK_MIN = {
  kindChances: 4,     // spots where that mistake was possible
  kindMisses: 2,      // and at least this many of that mistake
  kindRate: 0.3,      // made in at least 30% of those spots
  groupPlayed: 6, groupAccuracy: 0.55,
  spotPlayed: 3, spotAccuracy: 0.4,
  depthPlayed: 5, depthAccuracy: 0.55,
  playHands: 30,      // Bots + Friends hands before style leaks
  showdowns: 15,
  actions: 40,        // bets + raises + calls before the aggression leak
};
// Graded spots before the start screen says there's enough to look at.
export const LEAK_READY_SPOTS = 8;

// The Trainer records 'bet' as a raise and a free call as a check.
const norm = (a, facing) => {
  const n = a === 'bet' ? 'raise' : a;
  return !facing && n === 'call' ? 'check' : n;
};
const uniq = l => l.filter((a, i) => l.indexOf(a) === i);

// ── One graded spot ──────────────────────────────────────────────────────────

/**
 * The entry saved for each graded Trainer spot.
 * deal:    the dealt situation (dealSituation's result)
 * action:  the player's first (key) decision: 'fold' | 'check' | 'call' | 'raise' | 'bet'
 * correct: the grade said it was right
 */
export function spotGradeEntry(deal, action, correct) {
  const facing = deal.oppStreetBet > deal.playerStreetBet;
  const v = deal.variant;
  return {
    id: deal.situation.id,
    vi: deal.variantIndex,
    group: deal.situation.group,
    bb: deal.effBB ?? deal.situation.stackBB,
    facing,
    did: norm(action, facing),
    best: uniq(v.best.map(a => norm(a, facing))),
    ok: uniq((v.ok ?? []).map(a => norm(a, facing))),
    correct: !!correct,
  };
}

// The four kinds of mistake. For each: could the spot have been got wrong this
// way (chance), and was it (miss)? "Close" plays (a variant's ok list) count as
// neither a chance nor a mistake.
export const MISTAKE_KINDS = [
  {
    id: 'folds-too-much', title: 'Folding too often',
    chance: e => e.facing && !e.best.includes('fold') && !e.ok.includes('fold'),
    miss: e => e.did === 'fold',
    evidence: (m, c) => `You folded in ${m} of ${c} spots where calling or raising was right.`,
    tip: 'When the price is good or your hand is ahead of their range, keep playing.',
  },
  {
    id: 'calls-too-much', title: 'Calling when you should fold',
    chance: e => e.facing && e.best.includes('fold') && !e.best.includes('call') && !e.ok.includes('call'),
    miss: e => e.did === 'call',
    evidence: (m, c) => `You called in ${m} of ${c} spots where folding was right.`,
    tip: 'Check what you need to win against what they bet with. If your hand rarely gets there, let it go.',
  },
  {
    id: 'too-passive', title: 'Checking or calling when you should bet',
    chance: e => e.best.includes('raise') && !passiveOk(e),
    miss: e => e.did === 'check' || e.did === 'call',
    evidence: (m, c) => `You checked or called in ${m} of ${c} spots where betting or raising was right.`,
    tip: 'Strong hands and good bluffs win more when you put the chips in first.',
  },
  {
    id: 'too-aggressive', title: 'Betting or raising at the wrong time',
    chance: e => !e.best.includes('raise') && !e.ok.includes('raise'),
    miss: e => e.did === 'raise',
    evidence: (m, c) => `You bet or raised in ${m} of ${c} spots where that was a mistake.`,
    tip: 'A bet needs a reason: worse hands that call, or better hands that fold.',
  },
];
function passiveOk(e) {
  const passive = e.facing ? 'call' : 'check';
  return e.best.includes(passive) || e.ok.includes(passive);
}
const KIND_BY_ID = Object.fromEntries(MISTAKE_KINDS.map(k => [k.id, k]));

// Every variant of every situation as an entry-shaped record (no 'did'), so a
// leak can find the spots where its mistake can happen.
let catalog = null;
export function spotCatalog() {
  if (catalog) return catalog;
  catalog = [];
  for (const sit of SITUATIONS) {
    sit.variants.forEach((v, vi) => {
      const spot = spotOf(sit, v);
      // A generated spot knows whether there's a bet to face; a hand-written
      // multiway spot's comes from playing its set-up on a table.
      let facing, bb;
      if (spot.generated) { facing = !!spot.facing; bb = spot.effBB; }
      else {
        const st = sit.multiway ? dealMultiway(sit, { rng: seededRng(vi + 1), variantIndex: vi }) : buildState(spot);
        facing = st.oppStreetBet > st.playerStreetBet;
        bb = sit.multiway ? spot.effBB : st.effBB;
      }
      catalog.push({
        id: sit.id, vi, group: sit.group, bb, facing,
        best: uniq(v.best.map(a => norm(a, facing))),
        ok: uniq((v.ok ?? []).map(a => norm(a, facing))),
      });
    });
  }
  return catalog;
}
const ref = c => ({ id: c.id, vi: c.vi });

// The spots that practise a mistake kind, optionally only preflop or postflop.
export function spotsForKind(kindId, street = 'any') {
  const kind = KIND_BY_ID[kindId];
  if (!kind) return [];
  return spotCatalog()
    .filter(c => kind.chance(c))
    .filter(c => street === 'any' || (street === 'preflop' ? c.group === 'preflop' : c.group !== 'preflop'))
    .map(ref);
}

// ── Finding the leaks ────────────────────────────────────────────────────────

const conf = (n, full) => Math.min(1, n / full);

// Only entries for spots that still exist (a saved spot may have been removed).
// The saved list is cloud-synced, so an entry may come back damaged: best and
// ok are kept to their strings (ok missing reads as no close plays), so the
// mistake tests never call .includes on something that isn't a list.
const validEntry = e => e && typeof e === 'object' && SITUATION_BY_ID[e.id] && Array.isArray(e.best) && typeof e.did === 'string';
const strings = l => (Array.isArray(l) ? l.filter(a => typeof a === 'string') : []);
const normalEntry = e => ({ ...e, best: strings(e.best), ok: strings(e.ok), facing: !!e.facing, correct: !!e.correct });

function kindLeaks(grades) {
  const out = [];
  for (const k of MISTAKE_KINDS) {
    const chances = grades.filter(k.chance);
    const misses = chances.filter(k.miss).length;
    const rate = chances.length ? misses / chances.length : 0;
    if (chances.length < LEAK_MIN.kindChances || misses < LEAK_MIN.kindMisses || rate < LEAK_MIN.kindRate) continue;
    // The spots that went wrong this way first, then the rest of that kind.
    const missed = chances.filter(k.miss).map(ref);
    out.push({
      id: k.id, source: 'trainer', title: k.title,
      evidence: k.evidence(misses, chances.length), tip: k.tip,
      score: rate * conf(chances.length, 8),
      spots: mergeSpots(missed, spotsForKind(k.id)),
      missed: mergeSpots(missed).length, // the first `missed` spots are ones you got wrong
    });
  }
  return out;
}

function groupLeaks(drillStats) {
  const out = [];
  for (const g of SITUATION_GROUPS.filter(x => x.id !== 'mix')) {
    let played = 0, correct = 0;
    for (const s of SITUATIONS.filter(x => x.group === g.id)) {
      played += drillStats[s.id]?.played ?? 0;
      correct += drillStats[s.id]?.correct ?? 0;
    }
    if (played < LEAK_MIN.groupPlayed) continue;
    const acc = correct / played;
    if (acc >= LEAK_MIN.groupAccuracy) continue;
    out.push({
      id: `street-${g.id}`, source: 'trainer', title: `${g.label} decisions`,
      evidence: `You got ${correct} of ${played} ${g.label.toLowerCase()} spots right.`,
      tip: `Practise the ${g.label.toLowerCase()} spots until the right play feels obvious.`,
      score: (1 - acc) * conf(played, 12) * 0.9,
      spots: spotCatalog().filter(c => c.group === g.id).map(ref),
    });
  }
  return out;
}

function spotLeaks(drillStats) {
  const out = [];
  for (const s of SITUATIONS) {
    const st = drillStats[s.id];
    if (!st || st.played < LEAK_MIN.spotPlayed) continue;
    const acc = st.correct / st.played;
    if (acc > LEAK_MIN.spotAccuracy) continue;
    out.push({
      id: `spot-${s.id}`, source: 'trainer', title: s.title,
      evidence: `You got ${st.correct} of ${st.played} right in this spot.`,
      tip: 'Read the review after each one: the reason is the part to remember.',
      score: (1 - acc) * conf(st.played, 6) * 0.85,
      spots: spotCatalog().filter(c => c.id === s.id).map(ref),
    });
  }
  return out;
}

function depthLeaks(grades) {
  const short = grades.filter(e => e.bb <= 25);
  const deep = grades.filter(e => e.bb >= 100);
  if (short.length < LEAK_MIN.depthPlayed) return [];
  const right = l => l.filter(e => e.correct).length;
  const acc = right(short) / short.length;
  const deepAcc = deep.length >= LEAK_MIN.depthPlayed ? right(deep) / deep.length : null;
  // Short stacks are the leak only when they go worse than deep ones (or there's no deep record).
  if (acc >= LEAK_MIN.depthAccuracy || (deepAcc != null && deepAcc - acc < 0.15)) return [];
  return [{
    id: 'short-stacks', source: 'trainer', title: 'Short-stack spots',
    evidence: `You got ${right(short)} of ${short.length} spots at 25 big blinds or less right`
      + (deepAcc != null ? `, and ${right(deep)} of ${deep.length} deep ones.` : '.'),
    tip: 'Short stacks change the answer: more shoves, fewer small raises, and calls get cheaper to justify.',
    score: (1 - acc) * conf(short.length, 10) * 0.85,
    spots: spotCatalog().filter(c => c.bb <= 25).map(ref),
  }];
}

// Leaks in how the player plays real hands at the Bots and Friends tables.
function styleLeaks(playStats) {
  const bots = modeTotals(playStats, 'bots');
  const friends = modeTotals(playStats, 'friends');
  const t = Object.fromEntries(Object.keys(bots).map(k => [k, k === 'biggestWin' ? Math.max(bots[k], friends[k]) : bots[k] + friends[k]]));
  const l = statLines(t);
  const out = [];
  const where = 'at the Bots and Friends tables';
  const n = t.preflopChoices;
  if (n >= LEAK_MIN.playHands && l.vpip != null) {
    if (l.vpip < 18) out.push({
      id: 'play-tight', source: 'play', title: 'Folding too many hands before the flop',
      evidence: `You play ${l.vpip}% of hands ${where}.`,
      tip: 'With few players at the table, more hands are worth playing, above all on the button and in the big blind.',
      score: (0.4 + (18 - l.vpip) / 40) * conf(n, 60),
      spots: spotsForKind('folds-too-much', 'preflop'),
    });
    if (l.vpip > 60) out.push({
      id: 'play-loose', source: 'play', title: 'Playing too many hands',
      evidence: `You play ${l.vpip}% of hands ${where}.`,
      tip: 'Folding the weakest starting hands saves chips you would lose after the flop.',
      score: (0.4 + (l.vpip - 60) / 80) * conf(n, 60),
      spots: spotsForKind('calls-too-much', 'preflop').concat(
        spotCatalog().filter(c => c.group === 'preflop' && c.best.includes('fold')).map(ref)),
    });
    if (l.pfr != null && l.vpip - l.pfr >= 20) out.push({
      id: 'play-limp', source: 'play', title: 'Calling instead of raising before the flop',
      evidence: `You play ${l.vpip}% of hands but raise ${l.pfr}% ${where}.`,
      tip: 'Raising first can win the pot right away and takes the lead into the flop.',
      score: (0.4 + (l.vpip - l.pfr - 20) / 50) * conf(n, 60),
      spots: spotsForKind('too-passive', 'preflop'),
    });
  }
  const actions = t.bets + t.raises + t.calls;
  if (actions >= LEAK_MIN.actions && l.aggression != null && l.aggression < 30) out.push({
    id: 'play-passive', source: 'play', title: 'Calling more than betting',
    evidence: `Only ${l.aggression}% of your bets, raises and calls ${where} are bets or raises.`,
    tip: 'Betting your good hands and some draws wins more than waiting to call.',
    score: (0.4 + (30 - l.aggression) / 60) * conf(actions, 80),
    spots: spotsForKind('too-passive', 'postflop'),
  });
  if (t.showdowns >= LEAK_MIN.showdowns && l.showdownWin != null && l.showdownWin < 40) out.push({
    id: 'play-calldown', source: 'play', title: 'Calling down with hands that lose',
    evidence: `You win ${l.showdownWin}% of the showdowns you reach ${where}.`,
    tip: 'Reaching showdown and losing often means calling bets that were telling the truth.',
    score: (0.4 + (40 - l.showdownWin) / 60) * conf(t.showdowns, 30),
    spots: spotsForKind('calls-too-much', 'postflop'),
  });
  return out.map(x => ({ ...x, score: Math.min(0.9, x.score) }));
}

// Spots in order, first occurrence kept.
function mergeSpots(...lists) {
  const seen = new Set();
  const out = [];
  for (const s of lists.flat()) {
    const k = `${s.id}#${s.vi}`;
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(s);
  }
  return out;
}

/**
 * The player's leaks, worst first.
 *   grades      saved spot grades (spotGradeEntry), oldest first
 *   drillStats  { [situationId]: { played, correct } }
 *   playStats   lifetime profile stats (engine/playerStats.js)
 *   max         how many to return
 * Returns { leaks, graded, playHands, ready }:
 *   graded      graded Trainer spots on record
 *   playHands   Bots + Friends hands on record
 *   ready       there's enough to say something (or a leak was found anyway)
 */
export function findLeaks({ grades = [], drillStats = {}, playStats = null, max = 3 } = {}) {
  const g = (Array.isArray(grades) ? grades : []).filter(validEntry).map(normalEntry);
  const drill = drillStats && typeof drillStats === 'object' ? drillStats : {};
  let leaks = [
    ...kindLeaks(g),
    ...groupLeaks(drill),
    ...spotLeaks(drill),
    ...depthLeaks(g),
    ...styleLeaks(playStats),
  ]
    .map(l => ({ ...l, spots: mergeSpots(l.spots).filter(s => SITUATION_BY_ID[s.id]) }))
    .filter(l => l.spots.length > 0);

  // A street leak and a single spot on that street say much the same: the street
  // leak stays (it practises them all) and takes the worse score of the two.
  const groupOf = l => SITUATION_BY_ID[l.id.slice(5)]?.group;
  for (const street of leaks.filter(l => l.id.startsWith('street-'))) {
    const g = street.id.slice(7);
    const inside = leaks.filter(l => l.id.startsWith('spot-') && groupOf(l) === g);
    street.score = Math.max(street.score, ...inside.map(l => l.score));
    leaks = leaks.filter(l => !inside.includes(l));
  }
  const kept = leaks.sort((a, b) => b.score - a.score);

  const played = Object.values(drill).reduce((n, s) => n + (Number(s?.played) || 0), 0);
  const graded = Math.max(g.length, played);
  const playHands = playStats ? modeTotals(playStats, 'bots').hands + modeTotals(playStats, 'friends').hands : 0;
  return {
    leaks: kept.slice(0, max),
    graded,
    playHands,
    ready: kept.length > 0 || graded >= LEAK_READY_SPOTS || playHands >= LEAK_MIN.playHands,
  };
}

// The next spot to deal for a leak's practice: one not dealt recently
// (`recent` holds 'id#vi' keys, newest last), picked with rng(). Half the time
// it's one of the spots the player got wrong this way (leak.missed counts
// those, at the front of leak.spots), so the mistakes come back.
export function pickLeakSpot(leak, recent = [], rng = Math.random) {
  const pool = (leak?.spots ?? []).filter(s => SITUATION_BY_ID[s.id]?.variants[s.vi]);
  if (!pool.length) return null;
  const fresh = l => {
    const avoid = new Set(recent.slice(-Math.min(l.length - 1, 4)));
    const f = l.filter(s => !avoid.has(`${s.id}#${s.vi}`));
    return f.length ? f : l;
  };
  const missed = pool.slice(0, Math.max(0, leak.missed || 0));
  const from = missed.length && rng() < 0.5 ? fresh(missed) : fresh(pool);
  return from[Math.floor(rng() * from.length)];
}
