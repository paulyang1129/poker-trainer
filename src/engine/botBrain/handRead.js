// Reads a hand the way a player would: not just "one pair" but top pair with a
// good kicker, a pair that's only on the board, a flush draw, two overcards...
// Works on card ids (see cards.js).

import { idVal, idSuit, scoreIds, scoreCategory, CAT } from './cards.js';

function straightWindows(vals) {
  // vals: Set of values present (ace also counts as 1). Returns best draw type.
  let oesd = false, gut = false, made = false;
  const has = v => vals.has(v) || (v === 1 && vals.has(14));
  for (let lo = 1; lo <= 10; lo++) {
    let n = 0;
    for (let v = lo; v < lo + 5; v++) if (has(v)) n++;
    if (n === 5) made = true;
    if (n === 4) {
      // Open-ended if the four are consecutive and both ends can still be filled.
      const four = [lo, lo + 1, lo + 2, lo + 3].every(has) || [lo + 1, lo + 2, lo + 3, lo + 4].every(has);
      const openLow  = [lo, lo + 1, lo + 2, lo + 3].every(has) && lo > 1 && lo + 4 <= 14;
      const openHigh = [lo + 1, lo + 2, lo + 3, lo + 4].every(has) && lo + 4 < 14 && lo >= 1;
      if (four && (openLow || openHigh)) oesd = true; else gut = true;
    }
  }
  return { made, oesd, gut };
}

// Returns {
//   cat, score, bucket: 'monster'|'strong'|'medium'|'weak'|'draw'|'air',
//   pair: 'over'|'top'|'second'|'under'|'bottom'|'board'|null, kickerGood,
//   flushDraw, nutFlushDraw, oesd, gutshot, backdoorFlush, overcards, outs,
//   strength: 0..1 rough made-hand strength,
// }
export function readHand(hole, board) {
  const all = [...hole, ...board];
  const score = scoreIds(all.length >= 5 ? all : [...all]);
  const cat = all.length >= 5 ? scoreCategory(score) : null;
  const hv = hole.map(idVal).sort((a, b) => b - a);
  const bv = board.map(idVal);
  const boardSorted = [...new Set(bv)].sort((a, b) => b - a);
  const topBoard = boardSorted[0] || 0;

  const bCount = {};
  bv.forEach(v => { bCount[v] = (bCount[v] || 0) + 1; });
  const boardPairs = Object.values(bCount).filter(c => c >= 2).length;
  const boardTrips = Object.values(bCount).some(c => c >= 3);

  const res = {
    cat, score, bucket: 'air', pair: null, kickerGood: false,
    flushDraw: false, nutFlushDraw: false, oesd: false, gutshot: false,
    backdoorFlush: false, overcards: false, outs: 0, strength: 0,
    usesHole: true, boardFlushThreat: false, boardStraightThreat: false,
  };

  // Board threats (for sizing and caution).
  const bSuit = [0, 0, 0, 0];
  board.forEach(id => bSuit[idSuit(id)]++);
  res.boardFlushThreat = Math.max(...bSuit) >= 3;
  res.boardStraightThreat = board.length >= 3 && (() => {
    const s = new Set(bv);
    const has = v => s.has(v) || (v === 1 && s.has(14));
    for (let lo = 1; lo <= 10; lo++) {
      let n = 0;
      for (let v = lo; v < lo + 5; v++) if (has(v)) n++;
      if (n >= 3) return true;
    }
    return false;
  })();

  // Draws (only meaningful before the river).
  if (board.length >= 3 && board.length < 5) {
    const sCnt = [0, 0, 0, 0];
    all.forEach(id => sCnt[idSuit(id)]++);
    for (let s = 0; s < 4; s++) {
      const holeOfSuit = hole.filter(id => idSuit(id) === s);
      if (!holeOfSuit.length) continue;
      if (sCnt[s] === 4) {
        res.flushDraw = true;
        const top = Math.max(...holeOfSuit.map(idVal));
        const higherOnBoardMissing = [];
        for (let v = 14; v > top; v--) {
          if (!board.some(id => idSuit(id) === s && idVal(id) === v)) higherOnBoardMissing.push(v);
        }
        res.nutFlushDraw = higherOnBoardMissing.length === 0;
      }
      if (sCnt[s] === 3 && board.length === 3) res.backdoorFlush = true;
    }
    const withHole = straightWindows(new Set(all.map(idVal)));
    const boardOnly = straightWindows(new Set(bv));
    if (!withHole.made) {
      if (withHole.oesd && !boardOnly.oesd) res.oesd = true;
      else if ((withHole.gut || withHole.oesd) && !(boardOnly.gut || boardOnly.oesd)) res.gutshot = true;
    }
    res.outs = (res.flushDraw ? 9 : 0) + (res.oesd ? 8 : res.gutshot ? 4 : 0);
    if (res.flushDraw && (res.oesd || res.gutshot)) res.outs -= 2;
  }
  res.overcards = board.length > 0 && hv[1] > topBoard;

  // Made hand relative to the board.
  if (board.length === 0) return res;
  const holeVals = hv;
  const pocket = holeVals[0] === holeVals[1];
  const matches = holeVals.filter(v => bCount[v]);

  let bucket = 'air', strength = 0.1;
  const c = cat ?? (pocket || matches.length ? CAT.PAIR : CAT.HIGH);

  // Did the hole cards actually improve on the board? (Board two pair + our ace
  // kicker is not "two pair" for us.)
  const boardScore = board.length >= 5 ? scoreIds(board) : null;
  if (boardScore !== null && boardScore === score) res.usesHole = false;

  if (c >= CAT.STRAIGHT && res.usesHole) {
    bucket = 'monster'; strength = 0.85 + 0.015 * c;
    // A small flush or a low straight on a scary board is strong, not a monster.
    if (c === CAT.FLUSH && Math.max(...hole.map(idVal)) < 10 && boardPairs === 0) { bucket = 'strong'; strength = 0.78; }
    if (c === CAT.STRAIGHT && res.boardFlushThreat && Math.max(...bSuit) >= 4) { bucket = 'medium'; strength = 0.55; }
  } else if (c === CAT.TRIPS || c === CAT.BOAT && !res.usesHole) {
    if (pocket && bCount[holeVals[0]] === 1) { bucket = 'monster'; strength = 0.86; }       // set
    else if (boardTrips && !matches.length) { bucket = holeVals[0] >= 13 ? 'weak' : 'air'; strength = 0.2; }
    else { bucket = 'strong'; strength = 0.74 + (holeVals.find(v => !bCount[v]) || 0) / 200; } // trips
  } else if (c === CAT.TWO_PAIR) {
    const bothUsed = !pocket && matches.length === 2;
    if (bothUsed) { bucket = boardPairs ? 'strong' : 'strong'; strength = 0.75; }
    else if (pocket && holeVals[0] > topBoard) { bucket = 'strong'; strength = 0.7; res.pair = 'over'; }
    else if (matches.length === 1) {
      // One pair of ours plus a pair on the board.
      const pv = matches[0];
      const kicker = holeVals.find(v => v !== pv) ?? 0;
      res.kickerGood = kicker >= 12 || (kicker >= 10 && pv === 14);
      res.pair = pv === topBoard ? 'top' : 'second';
      bucket = pv === topBoard ? 'medium' : 'weak';
      strength = pv === topBoard ? 0.55 : 0.38;
    } else if (pocket) { bucket = 'weak'; strength = 0.35; res.pair = 'under'; }
    else { bucket = 'air'; strength = 0.15; res.pair = 'board'; }
  } else if (c === CAT.PAIR) {
    if (pocket) {
      if (holeVals[0] > topBoard) { res.pair = 'over'; bucket = holeVals[0] >= 11 ? 'strong' : 'medium'; strength = 0.6 + holeVals[0] / 100; }
      else {
        res.pair = 'under';
        const above = boardSorted.filter(v => v > holeVals[0]).length;
        bucket = above <= 1 ? 'medium' : 'weak'; strength = above <= 1 ? 0.45 : 0.3;
      }
    } else if (matches.length) {
      const pv = matches[0];
      const kicker = holeVals.find(v => v !== pv) ?? 0;
      res.kickerGood = kicker >= 12 || (kicker >= 10 && pv === 14);
      const rank = boardSorted.indexOf(pv);
      if (rank === 0) {
        res.pair = 'top';
        bucket = res.kickerGood || pv === 14 ? 'strong' : 'medium';
        strength = 0.55 + pv / 140 + (res.kickerGood ? 0.06 : 0);
      } else if (rank === 1) { res.pair = 'second'; bucket = 'medium'; strength = 0.42 + pv / 200; }
      else { res.pair = 'bottom'; bucket = 'weak'; strength = 0.3; }
    } else {
      res.pair = 'board'; bucket = 'air'; strength = 0.12 + (holeVals[0] === 14 ? 0.08 : 0);
    }
  }

  // Draws upgrade weak hands; a big draw is worth more than a weak pair.
  if ((bucket === 'air' || bucket === 'weak') && res.outs >= 8) bucket = 'draw';
  else if (bucket === 'air' && res.outs >= 4) bucket = 'draw';
  res.bucket = bucket;
  res.strength = strength;
  return res;
}
