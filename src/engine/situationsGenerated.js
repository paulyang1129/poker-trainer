// The Trainer's generated practice situations: thousands of spots built by
// scripts/gen-situations (a spot type × positions × stack depth × board × hand),
// each graded by the spot advisor, the app's solid regular with no randomness.
//
// situationsGenerated.data.js holds them compactly. A template is
//   { id, title, group (street), n (2 = heads-up table, 6 = six-handed),
//     hero (position), depths: [line], spots: [spot] }
// and a line (one depth of the template, possibly at another bet size):
//   bb    the stack depth in big blinds (the effective stack)
//   st    every seat's stack: { BTN: 100, SB: 62, ... }
//   mv    the action so far: "UTG:f MP:f CO:r2.5 BTN:f SB:f BB:c / BB:k CO:r1.8"
//         (f fold, k check, c call, rN raise or bet to N big blinds, aN all in
//         for a total of N, streets split by " / ")
//   opp   how wide each opponent's range is (share of starting hands) by position
//   mix   preflop only: the share of hands a solid player raises, calls, folds here
// A spot (one hand on one board) is an array:
//   preflop    [line, class, best, ok, costs, size, equity]
//   postflop   [line, cards, board, best, ok, costs, size, equity, foldEquity]
//   best / ok  move letters: f fold, k check, c call, r bet or raise
//   costs      big blinds a mistake gives up: "f2.1c0.6"
//   size       the right bet or raise, to N big blinds ('a' = all in, 0 = none)
//   equity     percent against the opponents' likely hands (null with none yet)
//
// expandGenerated() turns them into templates of the same shape as the
// hand-written ones (situations.js: heads-up; situationsMultiway.js: six-handed),
// so the Trainer deals, plays out, grades and reviews them the same way. The
// explanation for each hand is written the first time it's read.
//
// Pure JS: no React, window or localStorage.

import { GENERATED } from './situationsGenerated.data.js';
import { HAND_PERCENTILE, cardId, CAT } from './botBrain/cards.js';
import { readHand } from './botBrain/handRead.js';
import { startingHandName } from './handNames.js';

const STREETS = ['preflop', 'flop', 'turn', 'river'];
const SIX_SEATS = ['BTN', 'SB', 'BB', 'UTG', 'MP', 'CO'];
const POS_WORD = { UTG: 'UTG', MP: 'middle position', CO: 'cutoff', BTN: 'button', SB: 'small blind', BB: 'big blind' };
const the = pos => (pos === 'UTG' ? 'UTG' : `the ${POS_WORD[pos]}`);
// "on the button", "under the gun", "in the cutoff".
const seatAt = pos => (pos === 'BTN' ? 'on the button' : pos === 'UTG' ? 'under the gun' : `in the ${POS_WORD[pos]}`);
const The = pos => (pos === 'UTG' ? 'UTG' : `The ${POS_WORD[pos]}`);
const ACT = { f: 'fold', k: 'check', c: 'call', r: 'raise' };
const r1 = x => Math.round(x * 10) / 10;
const n1 = x => String(r1(x));
const pct = x => `${Math.round(x)}%`;
const lower = s => s.charAt(0).toLowerCase() + s.slice(1);
const joinAnd = a => (a.length <= 1 ? a.join('') : `${a.slice(0, -1).join(', ')} and ${a[a.length - 1]}`);

// Hand classes, best first, for turning a range width into a list to deal from.
const CLASSES = Object.keys(HAND_PERCENTILE).sort((a, b) => HAND_PERCENTILE[a] - HAND_PERCENTILE[b]);
export const classesWithin = width => {
  const out = CLASSES.filter(c => HAND_PERCENTILE[c] <= Math.max(0.03, width));
  return out.length ? out : CLASSES.slice(0, 5);
};

// ── The action ──────────────────────────────────────────────────────────────

// Replays a line's moves: every move with its street and what it did, the pot
// and the bet to call when the player decides, and each opponent's line.
export function replayLine(n, hero, st, mv) {
  const seats = n === 2 ? ['BTN', 'BB'] : SIX_SEATS;
  const P = Object.fromEntries(seats.map(p => [p, { pos: p, stack: st[p], street: 0, put: 0, folded: false }]));
  const put = (p, to) => { const add = Math.min(p.stack, to - p.street); p.stack = r1(p.stack - add); p.street = r1(p.street + add); p.put = r1(p.put + add); return add; };
  put(P[n === 2 ? 'BTN' : 'SB'], 0.5);
  put(P.BB, 1);
  const moves = [];
  const parts = mv.split(' / ');
  let table = 1;
  parts.forEach((part, si) => {
    const street = STREETS[si];
    if (si > 0) { seats.forEach(p => { P[p].street = 0; }); table = 0; }
    let bets = 0;
    for (const tok of part.split(' ').filter(Boolean)) {
      const [pos, a] = tok.split(':');
      const p = P[pos];
      const potBefore = seats.reduce((s, q) => s + P[q].put, 0);
      const m = { street, pos, hero: pos === hero, facing: table - p.street, potBefore };
      if (a === 'f') { p.folded = true; m.act = 'fold'; }
      else if (a === 'k') m.act = 'check';
      else if (a === 'c') { m.add = put(p, table); m.to = p.street; m.act = 'call'; m.allIn = p.stack === 0; }
      else {
        const to = Number(a.slice(1));
        m.add = put(p, to); m.to = to; m.act = a[0] === 'a' ? 'allin' : 'raise';
        m.first = street !== 'preflop' && table === 0;
        m.raises = street === 'preflop' ? ++bets + 1 : ++bets;
        table = Math.max(table, to);
        m.allIn = p.stack === 0;
      }
      moves.push(m);
    }
  });
  const street = STREETS[parts.length - 1];
  const me = P[hero];
  const pot = r1(seats.reduce((s, q) => s + P[q].put, 0));
  const live = seats.filter(p => p !== hero && !P[p].folded);
  // Each opponent's line after the flop, as the advisor reads it.
  const lines = {};
  for (const pos of live) {
    const l = { bets: 0, calls: 0, checks: 0, bluffiness: 0.3 };
    for (const m of moves) {
      if (m.pos !== pos || m.street === 'preflop') continue;
      if (m.act === 'raise' || m.act === 'allin') l.bets++; else if (m.act === 'call') l.calls++; else if (m.act === 'check') l.checks++;
    }
    lines[pos] = l;
  }
  return {
    seats, moves, street, pot, live, lines,
    toCall: r1(Math.min(me.stack, table - me.street)),
    heroBehind: me.stack,
    othersAllIn: live.every(p => P[p].stack === 0),
  };
}

// What each opponent did before the flop, in words.
function preWord(moves, pos) {
  const pre = moves.filter(m => m.street === 'preflop' && m.pos === pos && m.act !== 'fold');
  const last = pre[pre.length - 1];
  if (!last) return 'is in the hand';
  if (last.act === 'allin') return 'went all in';
  if (last.act === 'raise') return last.raises === 2 ? 'opened' : `${last.raises}-bet`;
  return pre.some(m => m.act === 'raise') ? 'raised and called' : 'called';
}

// The story of how the hand got here.
function storyOf(t, d, rp) {
  const { moves } = rp;
  const hero = t.hero;
  const out = [];
  const others = rp.seats.filter(p => p !== hero);
  if (t.n === 2) {
    const opp = others[0];
    out.push(d.st[hero] === d.st[opp] ? `Heads-up, ${d.st[hero]} big blinds each.` : `Heads-up: you have ${d.st[hero]} big blinds, they have ${d.st[opp]}.`);
    out.push(hero === 'BTN' ? 'You have the button.' : 'You’re in the big blind.');
  } else {
    const inHand = [hero, ...rp.live];
    const deep = inHand.every(p => d.st[p] === d.st[hero]);
    out.push(`Six-handed. You have ${d.st[hero]} big blinds ${seatAt(hero)}${deep ? '' : `, ${joinAnd(rp.live.map(p => `${the(p)} ${d.st[p]}`))}`}.`);
  }
  const who = (m, cap) => (m.hero ? (cap ? 'You' : 'you') : t.n === 2 ? (cap ? 'They' : 'they') : cap ? The(m.pos) : the(m.pos));
  const verb = (m) => {
    const you = m.hero || t.n === 2;
    const s = (a, b) => (you ? a : b);
    if (m.act === 'fold') return s('fold', 'folds');
    if (m.act === 'check') return s('check', 'checks');
    if (m.act === 'call') return m.allIn ? s('call all in', 'calls all in') : s('call', 'calls');
    const bb = `${n1(m.to)} BB`;
    if (m.act === 'allin') return s(`go all in for ${bb}`, `goes all in for ${bb}`);
    if (m.street === 'preflop') return m.raises === 2 ? s(`open to ${bb}`, `opens to ${bb}`) : s(`${m.raises}-bet to ${bb}`, `${m.raises}-bets to ${bb}`);
    if (m.first) return s(`bet ${bb}`, `bets ${bb}`);
    return s(`raise to ${bb}`, `raises to ${bb}`);
  };
  STREETS.slice(0, STREETS.indexOf(rp.street) + 1).forEach(street => {
    const ms = moves.filter(m => m.street === street);
    const clauses = [];
    if (street === 'preflop') {
      const firstIn = ms.findIndex(m => m.act !== 'fold');
      const folds = firstIn < 0 ? ms.length : firstIn;
      let rest = ms;
      if (folds > 0) {
        const opener = ms[firstIn];
        if (!opener) clauses.push(`everyone folds to you`);
        else if (opener.hero) clauses.push(`it folds to you and you ${verb(opener)}`);
        else clauses.push(`it folds to ${the(opener.pos)}, who ${verb(opener)}`);
        rest = ms.slice(folds + 1);
      }
      // Folds after the action starts: only those between you and the action matter.
      for (const m of rest) if (m.act !== 'fold') clauses.push(`${who(m)} ${verb(m)}`);
      const s = clauses.join(', ');
      if (s) out.push(`${s.charAt(0).toUpperCase()}${s.slice(1)}.`);
      else if (!ms.length && rp.street === 'preflop') out.push(hero === 'BTN' && t.n === 2 ? 'You act first.' : 'You’re first to act.');
      return;
    }
    for (const m of ms) clauses.push(`${who(m)} ${verb(m)}`);
    const s = clauses.join(', ');
    out.push(s ? `On the ${street}, ${s}.` : `You’re first to act on the ${street}.`);
  });
  const unopened = rp.street === 'preflop' && !rp.moves.some(m => m.act === 'raise' || m.act === 'allin');
  const facing = unopened ? '' : rp.toCall > 0 ? ` You have ${n1(rp.toCall)} BB to call into a pot of ${n1(rp.pot)} BB.` : rp.street !== 'preflop' ? ` The pot is ${n1(rp.pot)} BB.` : '';
  return `${out.join(' ')}${facing}`.replace(/\s+/g, ' ').trim();
}

// ── Explanations ────────────────────────────────────────────────────────────

const ids = s => s.match(/../g).map(x => ({ rank: x[0], suit: x[1] }));

// "top pair with a good kicker and a flush draw", from the hand and the board.
export function describeHand(hole, board) {
  const r = readHand(hole.map(cardId), board.map(cardId));
  const hv = hole.map(c => c.rank);
  let made;
  if (!r.usesHole) made = 'only the board';
  else if (r.cat === CAT.STRAIGHT_FLUSH) made = 'a straight flush';
  else if (r.cat === CAT.QUADS) made = 'four of a kind';
  else if (r.cat === CAT.BOAT) made = 'a full house';
  else if (r.cat === CAT.FLUSH) made = 'a flush';
  else if (r.cat === CAT.STRAIGHT) made = 'a straight';
  else if (r.cat === CAT.TRIPS || (r.cat == null && hv[0] === hv[1] && board.some(c => c.rank === hv[0]))) {
    made = hv[0] === hv[1] ? 'a set' : 'trips';
  } else if (r.pair === 'over') made = 'an overpair';
  else if (r.pair === 'top') made = `top pair${r.kickerGood ? ' with a good kicker' : ''}`;
  else if (r.pair === 'second') made = 'second pair';
  else if (r.pair === 'bottom') made = 'bottom pair';
  else if (r.pair === 'under') made = 'a pocket pair below the top card';
  else if (r.cat === CAT.TWO_PAIR || (r.cat == null && new Set(hv).size === 2 && hv.every(v => board.some(c => c.rank === v)))) made = 'two pair';
  else made = hv.includes('A') ? 'ace high' : 'no pair';
  const draws = [];
  if (r.flushDraw) draws.push(r.nutFlushDraw ? 'the nut flush draw' : 'a flush draw');
  if (r.oesd) draws.push('an open-ended straight draw');
  else if (r.gutshot) draws.push('a gutshot');
  if (!draws.length) return made;
  return made === 'no pair' || made === 'ace high' ? `${made} with ${joinAnd(draws)}` : `${made} and ${joinAnd(draws)}`;
}

const MOVE_PHRASE = { f: 'folding', k: 'checking', c: 'calling', r: 'raising' };
function movePhrase(c, rp, street) {
  if (c === 'r') return rp.toCall > 0 || street === 'preflop' ? 'raising' : 'betting';
  return MOVE_PHRASE[c];
}
const potShare = (bet, pot) => {
  const x = bet / pot;
  const hit = [[1 / 3, '⅓ pot'], [1 / 2, '½ pot'], [2 / 3, '⅔ pot'], [3 / 4, '¾ pot'], [1, 'the pot']].find(([v]) => Math.abs(x - v) <= 0.06);
  return hit ? hit[1] : `${Math.round(x * 100)}% of the pot`;
};

// Who they are and how wide their range is, in words.
function oppSentence(t, d, rp) {
  const acted = pos => rp.street !== 'preflop' || rp.moves.some(m => m.pos === pos && m.street === 'preflop' && m.act !== 'fold');
  return rp.live.filter(acted).map(pos => {
    const w = d.opp?.[pos];
    const name = t.n === 2 ? 'They' : The(pos);
    const did = preWord(rp.moves, pos);
    const l = rp.lines[pos];
    const post = [];
    if (l.bets) post.push(l.bets > 1 ? `bet or raised ${l.bets} times` : 'bet');
    if (l.calls) post.push(l.calls > 1 ? `called ${l.calls} times` : 'called');
    const width = w == null ? '' : w >= 0.99 ? ': any two cards' : `: about the top ${pct(w * 100)} of hands`;
    return `${name} ${did}${post.length ? ` and since the flop ${joinAnd(post)}` : ''}${width}.`;
  }).join(' ');
}

function whyOf(t, d, rp, s) {
  const pre = rp.street === 'preflop';
  const best = s.best.split('');
  const out = [];
  if (pre) {
    const cls = s.cls;
    const name = startingHandName(classCards(cls));
    out.push(`${name} is in the top ${pct(Math.max(1, HAND_PERCENTILE[cls] * 100))} of starting hands.`);
    if (rp.live.length && rp.moves.some(m => !m.hero && m.act !== 'fold')) out.push(oppSentence(t, d, rp));
  } else {
    const hole = ids(s.cards), board = ids(s.board);
    const read = describeHand(hole, board);
    out.push(`You have ${read}${s.eq != null ? `: about ${pct(s.eq)} against the hands they’re likely to hold` : ''}.`);
    out.push(oppSentence(t, d, rp));
  }
  const unopened = pre && !rp.moves.some(m => m.act === 'raise' || m.act === 'allin');
  if (rp.toCall > 0 && t.n === 2 && !unopened) {
    // "to win" the pot the story names ("X BB to call into a pot of Y BB"), as
    // the multiway price reads, so the two lines give the same pot.
    const need = Math.round((rp.toCall / (rp.pot + rp.toCall)) * 100);
    out.push(`Calling ${n1(rp.toCall)} BB to win ${n1(rp.pot)} BB needs ${need}%${pre && s.eq != null ? `, and you have about ${pct(s.eq)}` : ''}.`);
  } else if (pre && s.eq != null && rp.toCall > 0) out.push(`You have about ${pct(s.eq)} against those hands.`);
  if (pre && d.mix) {
    const [r, c, f] = d.mix;
    if (unopened) out.push(`${cap1(seatAt(t.hero))}, a solid player opens about ${r}% of hands${c ? ` and limps ${c}%` : ''}.`);
    else {
      const parts = [r && `raises ${r}%`, c && `calls ${c}%`, f && `folds ${f}%`].filter(Boolean);
      out.push(`Across every starting hand, a solid player here ${joinAnd(parts)}.`);
    }
  }
  if (pre && rp.othersAllIn && rp.toCall > 0) out.push('Calling ends the betting, so only the price matters.');
  // The verdict.
  const bestWords = best.map(c => movePhrase(c, rp, rp.street));
  const sz = s.size ? sizeWords(s, rp) : '';
  let verdict = best.length > 1 ? `${cap1(joinAnd(bestWords))} are about equally good` : `${cap1(bestWords[0])}${best[0] === 'r' && sz ? ` ${sz}` : ''} ${pre ? 'is the right play here' : 'wins the most here'}`;
  if (best[0] === 'r' && s.fe != null && !pre && best.length === 1) verdict += `, and it makes them fold about ${s.fe}% of the time`;
  const worst = Object.entries(s.costs).sort((a, b) => a[1] - b[1]);
  const next = worst[0];
  if (next && !pre) verdict += `; ${movePhrase(next[0], rp, rp.street)} gives up about ${n1(next[1])} BB`;
  out.push(`${verdict}.`);
  return out.join(' ');
}
const cap1 = s => s.charAt(0).toUpperCase() + s.slice(1);

function sizeWords(s, rp) {
  if (s.size === 'a') return 'all in';
  if (rp.street === 'preflop') return `to ${n1(s.size)} big blinds`;
  if (rp.toCall > 0) return `to ${n1(s.size)} big blinds`;
  return `${n1(s.size)} big blinds (${potShare(s.size, rp.pot)})`;
}

function missOf(rp, s) {
  const best = s.best.split('');
  const bestWord = movePhrase(best[0], rp, rp.street);
  const out = {};
  for (const c of ['f', 'k', 'c', 'r']) {
    if (best.includes(c)) continue;
    const cost = s.costs[c];
    const act = ACT[c];
    const word = movePhrase(c, rp, rp.street);
    if (s.ok.includes(c)) continue;
    if (cost == null) continue;
    let reason = '';
    if (c === 'f' && best.includes('c')) reason = ' The price is good enough to continue.';
    else if (c === 'c' && best.includes('f')) reason = ' The hand doesn’t have the equity this price needs.';
    else if ((c === 'k' || c === 'c') && best.includes('r')) reason = ' A bet or raise wins more from worse hands, or folds out better ones.';
    else if (c === 'r' && (best.includes('k') || best.includes('c'))) reason = ' Raising here mostly gets called by better hands and folds out worse ones.';
    else if (c === 'r' && best.includes('f')) reason = ' This hand is too weak to put more chips in.';
    // Before the flop the advisor reads ranges rather than chips, so a mistake's
    // size is an estimate; only an all-in call has an exact figure.
    const exact = rp.street !== 'preflop' || (rp.othersAllIn && rp.toCall > 0);
    out[act] = exact ? `${cap1(word)} gives up about ${n1(cost)} BB next to ${bestWord}.${reason}` : `${cap1(word)} is a mistake here: a solid player ${verbOf(best[0], rp)} with this hand.${reason}`;
    if (c === 'r') out.bet = out[act];
  }
  return out;
}

const verbOf = (c, rp) => ({ f: 'folds', k: 'checks', c: 'calls', r: rp.street === 'preflop' && !rp.moves.some(m => m.act === 'raise' || m.act === 'allin') ? 'opens' : 'raises' }[c]);

// Two cards for a hand class (for its name only).
function classCards(cls) {
  const s = cls[2] === 's';
  return [{ rank: cls[0], suit: 's' }, { rank: cls[1], suit: s ? 's' : 'h' }];
}

// Concrete cards as suit-variable specs ('A:x K:y'), so every deal draws the
// suits at random but keeps the same hand and board texture.
function specOf(cardsStr, map) {
  return ids(cardsStr).map(c => {
    if (!map[c.suit]) map[c.suit] = ['x', 'y', 'z', 'w'][Object.keys(map).length];
    return `${c.rank}:${map[c.suit]}`;
  });
}

const letters = s => (s ? s.split('').map(c => ACT[c]) : []);
const costMap = s => Object.fromEntries([...(s || '').matchAll(/([fkcr])([\d.]+)/g)].map(m => [ACT[m[1]], Number(m[2])]));

// ── Expansion ───────────────────────────────────────────────────────────────

function expandTemplate(t) {
  const hero = t.hero;
  const rps = t.depths.map(d => replayLine(t.n, hero, d.st, d.mv));
  const depthFields = t.depths.map((d, di) => {
    const rp = rps[di];
    const story = storyOf(t, d, rp);
    const oppModels = rp.live.map(pos => ({ pos, width: d.opp?.[pos] ?? 1, line: rp.street === 'preflop' ? null : rp.lines[pos] }));
    if (t.n === 2) {
      const opp = rp.seats.find(p => p !== hero);
      const script = rp.moves.map(m => [m.street, m.hero ? 'hero' : 'opp',
        m.act === 'call' ? 'call' : m.act === 'check' ? 'check' : m.first ? 'bet' : 'raise', m.to ?? 0]);
      return {
        stackBB: d.st[hero], ...(d.st[opp] !== d.st[hero] ? { oppStackBB: d.st[opp] } : {}),
        story, script, oppRange: classesWithin(d.opp?.[opp] ?? 1), oppModels, facing: rp.toCall > 0, lineBB: d.bb,
      };
    }
    const players = SIX_SEATS.map(pos => ({ pos, stackBB: d.st[pos], ...(pos === hero ? { hero: true } : {}) }));
    const script = rp.moves.map(m => [m.street, m.pos, m.act === 'allin' ? 'allin' : m.act, m.to ?? 0]);
    const ranges = Object.fromEntries(rp.live.map(pos => [pos, classesWithin(d.opp?.[pos] ?? 1)]));
    return { players, story, script, ranges, oppModels, facing: rp.toCall > 0, lineBB: d.bb };
  });

  // Variants, in data order, grouped by depth (the template's own variants are
  // those of its first depth; otherDepths carry the rest).
  const variantsByDepth = t.depths.map(() => []);
  for (const raw of t.spots) {
    const di = raw[0];
    const rp = rps[di];
    const pre = rp.street === 'preflop';
    const s = pre
      ? { cls: raw[1], best: raw[2], ok: raw[3], costs: costMap(raw[4]), size: raw[5], eq: raw[6] }
      : { cards: raw[1], board: raw[2], best: raw[3], ok: raw[4], costs: costMap(raw[5]), size: raw[6], eq: raw[7], fe: raw[8] };
    // costs keyed by letter for the explanation, by move word for grading.
    const costsByLetter = Object.fromEntries(Object.entries(s.costs).map(([k, v]) => [k[0] === 'f' ? 'f' : k === 'check' ? 'k' : k[0], v]));
    const sv = { ...s, costs: costsByLetter };
    const suitMap = {};
    const v = {
      generated: true,
      hero: pre ? s.cls : specOf(s.cards, suitMap).join(' '),
      ...(pre ? {} : { board: specOf(s.board, suitMap), cards: s.cards, boardCards: s.board }),
      best: letters(s.best),
      ...(s.ok ? { ok: letters(s.ok) } : {}),
      costs: s.costs,
      ...(s.size ? { size: s.size === 'a' ? { allIn: true } : { bb: s.size } } : {}),
      equity: s.eq,
    };
    let why = null, miss = null;
    Object.defineProperty(v, 'why', { enumerable: true, get: () => (why ??= whyOf(t, t.depths[di], rp, sv)) });
    Object.defineProperty(v, 'miss', { enumerable: true, get: () => (miss ??= missOf(rp, sv)) });
    if (s.size) {
      const sizeWhy = s.size === 'a'
        ? 'All in is the size a solid player uses here.'
        : `A solid player ${pre ? 'raises' : rp.toCall > 0 ? 'raises' : 'bets'} ${sizeWords(sv, rp)} here.`;
      v.sizeWhy = sizeWhy;
    }
    variantsByDepth[di].push(v);
  }

  const street = STREETS.indexOf(rps[0].street) >= 0 ? rps[0].street : t.group;
  const [first, ...rest] = depthFields;
  const base = {
    id: t.id, generated: true, group: t.group, title: t.title, heroPos: hero, street,
    ...(t.n === 2 ? {} : { multiway: true }),
    ...first,
    variants: variantsByDepth[0],
    otherDepths: rest.map((d, i) => ({ ...d, variants: variantsByDepth[i + 1] })),
  };
  return base;
}

// The generated templates, in the shape situations.js normalizes.
export function expandGenerated(data = GENERATED) {
  return data.map(expandTemplate);
}

export const GENERATED_COUNTS = {
  templates: GENERATED.length,
  lines: GENERATED.reduce((n, t) => n + t.depths.length, 0),
  spots: GENERATED.reduce((n, t) => n + t.spots.length, 0),
};
