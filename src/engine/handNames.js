// "Ace-King suited", "Pair of eights", "8-7 offsuit" — the hero's label preflop.
const RANK_WORD = { A: 'Ace', K: 'King', Q: 'Queen', J: 'Jack', T: 'Ten', '9': 'Nine', '8': 'Eight', '7': 'Seven', '6': 'Six', '5': 'Five', '4': 'Four', '3': 'Three', '2': 'Two' };
const RANK_PLURAL = { Six: 'sixes' };
const RANK_ORDER = 'AKQJT98765432';
export function startingHandName(cards) {
  if (!cards || cards.length < 2 || !cards[0] || !cards[1]) return null;
  const [a, b] = [...cards].sort((x, y) => RANK_ORDER.indexOf(x.rank) - RANK_ORDER.indexOf(y.rank));
  if (a.rank === b.rank) {
    const w = RANK_WORD[a.rank];
    return `Pair of ${RANK_PLURAL[w] ?? w.toLowerCase() + 's'}`;
  }
  const short = (r) => (/[AKQJ]/.test(r) ? RANK_WORD[r] : r === 'T' ? '10' : r);
  return `${short(a.rank)}-${short(b.rank)} ${a.suit === b.suit ? 'suited' : 'offsuit'}`;
}
