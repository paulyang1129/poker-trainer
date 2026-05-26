// Texas Hold'em hand evaluator — finds the best 5-card hand from up to 7 cards.

export const RANKS = ['2', '3', '4', '5', '6', '7', '8', '9', 'T', 'J', 'Q', 'K', 'A'];
export const SUITS = ['s', 'h', 'd', 'c'];

// Numeric value for each rank (used in comparisons and straight detection)
const RV = { '2':2,'3':3,'4':4,'5':5,'6':6,'7':7,'8':8,'9':9,'T':10,'J':11,'Q':12,'K':13,'A':14 };
const VR = Object.fromEntries(Object.entries(RV).map(([r,v])=>[v,r]));

// Display label on card face (T → 10)
export const RANK_LABEL = { '2':'2','3':'3','4':'4','5':'5','6':'6','7':'7','8':'8','9':'9','T':'10','J':'J','Q':'Q','K':'K','A':'A' };

// Full word used in descriptions
const RANK_WORD = { '2':'2','3':'3','4':'4','5':'5','6':'6','7':'7','8':'8','9':'9','T':'10','J':'Jack','Q':'Queen','K':'King','A':'Ace' };

const word = v => RANK_WORD[VR[v]] || String(v);

// All k-length combinations from arr
function combos(arr, k) {
  if (k === 0) return [[]];
  if (arr.length < k) return [];
  const [h, ...t] = arr;
  return [...combos(t, k-1).map(c=>[h,...c]), ...combos(t, k)];
}

// Evaluate exactly 5 cards. Returns { score, name, desc }.
function eval5(hand) {
  const vals = hand.map(c => RV[c.rank]).sort((a, b) => b - a);
  const isFlush = new Set(hand.map(c => c.suit)).size === 1;

  // Straight detection including the wheel A-2-3-4-5
  let straight = false, sHigh = vals[0];
  if (new Set(vals).size === 5) {
    if (vals[0] - vals[4] === 4) {
      straight = true;
    } else if (vals[0] === 14 && vals[1] === 5 && vals[4] === 2) {
      straight = true;
      sHigh = 5; // five-high straight (wheel)
    }
  }

  // Group by value, sorted by count desc then value desc
  const cm = {};
  vals.forEach(v => { cm[v] = (cm[v] || 0) + 1; });
  const grps = Object.entries(cm)
    .map(([v, c]) => [+v, c])
    .sort((a, b) => b[1] - a[1] || b[0] - a[0]);
  const [g0v, g0c] = grps[0];
  const [g1v, g1c] = grps[1] || [0, 0];

  if (isFlush && straight) {
    if (sHigh === 14) return { score:9, name:'Royal Flush',    desc:'A-K-Q-J-10 suited — the absolute nuts!' };
    return               { score:8, name:'Straight Flush',   desc:`${word(sHigh)}-high straight flush` };
  }
  if (g0c === 4) return  { score:7, name:'Four of a Kind',   desc:`Four ${word(g0v)}s` };
  if (g0c === 3 && g1c === 2) return { score:6, name:'Full House', desc:`${word(g0v)}s full of ${word(g1v)}s` };
  if (isFlush)   return  { score:5, name:'Flush',            desc:`${word(vals[0])}-high flush` };
  if (straight)  return  { score:4, name:'Straight',         desc:`${word(sHigh)}-high straight` };
  if (g0c === 3) return  { score:3, name:'Three of a Kind',  desc:`Three ${word(g0v)}s` };
  if (g0c === 2 && g1c === 2) return { score:2, name:'Two Pair', desc:`${word(g0v)}s and ${word(g1v)}s` };
  if (g0c === 2) return  { score:1, name:'One Pair',         desc:`Pair of ${word(g0v)}s` };
  return                 { score:0, name:'High Card',        desc:`${word(vals[0])} high` };
}

// For fewer than 5 cards, show the best partial info we can (no flush/straight possible yet)
function evalPartial(cards) {
  const cm = {};
  cards.forEach(c => { cm[c.rank] = (cm[c.rank] || 0) + 1; });
  const grps = Object.entries(cm).sort((a, b) => b[1] - a[1] || RV[b[0]] - RV[a[0]]);
  const ww = r => RANK_WORD[r] || r;

  if (grps[0][1] === 4) return { score:7, name:'Four of a Kind',  desc:`Four ${ww(grps[0][0])}s`, partial:true };
  if (grps[0][1] === 3) return { score:3, name:'Three of a Kind', desc:`Three ${ww(grps[0][0])}s`, partial:true };
  if (grps[0][1] === 2 && grps[1]?.[1] === 2)
    return { score:2, name:'Two Pair', desc:`${ww(grps[0][0])}s and ${ww(grps[1][0])}s`, partial:true };
  if (grps[0][1] === 2)
    return { score:1, name:'One Pair', desc:`Pair of ${ww(grps[0][0])}s`, partial:true };

  const hi = cards.reduce((b, c) => RV[c.rank] > RV[b.rank] ? c : b, cards[0]);
  return { score:0, name:'High Card', desc:`${ww(hi.rank)} high`, partial:true };
}

// Main export — evaluates the best hand from 1–7 cards (nulls are ignored).
export function evaluateBestHand(cards) {
  const valid = cards.filter(Boolean);
  if (!valid.length) return null;
  if (valid.length < 5) return evalPartial(valid);
  return combos(valid, 5).reduce((best, hand) => {
    const r = eval5(hand);
    return !best || r.score > best.score ? r : best;
  }, null);
}

// Static metadata for each hand rank — used by the strength meter and result panel.
export const HAND_INFO = [
  { score:0, name:'High Card',       pct:5,   tier:'weak'    },
  { score:1, name:'One Pair',        pct:15,  tier:'weak'    },
  { score:2, name:'Two Pair',        pct:28,  tier:'medium'  },
  { score:3, name:'Three of a Kind', pct:42,  tier:'medium'  },
  { score:4, name:'Straight',        pct:57,  tier:'strong'  },
  { score:5, name:'Flush',           pct:68,  tier:'strong'  },
  { score:6, name:'Full House',      pct:78,  tier:'strong'  },
  { score:7, name:'Four of a Kind',  pct:88,  tier:'monster' },
  { score:8, name:'Straight Flush',  pct:95,  tier:'monster' },
  { score:9, name:'Royal Flush',     pct:100, tier:'monster' },
];
