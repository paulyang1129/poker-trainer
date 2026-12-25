// Reading a hand back from storage (the hand on screen, or one in "Hands
// you've reviewed"). Storage can hold anything (an old app's format, a cloud
// copy, a hand edited by hand), so a setup is checked before the builder
// replays it: a damaged move would otherwise crash the replay.
// No React here, so tests can load it.

const ACTS = new Set(['fold', 'check', 'call', 'raise']);

// One move as the builder stores it: { pos, act, to? (raises) }.
export const validMove = m => !!m && typeof m === 'object' && typeof m.pos === 'string' && ACTS.has(m.act)
  && (m.act !== 'raise' || Number.isFinite(Number(m.to)));

const validCard = c => c === null || (!!c && typeof c === 'object' && typeof c.rank === 'string' && typeof c.suit === 'string');

export const validSetup = s => !!s && typeof s === 'object' && !!s.players
  && Array.isArray(s.actions) && Array.isArray(s.board) && Array.isArray(s.heroCards);

// The setup with its moves kept up to the first damaged one (the moves after
// it can't be replayed without it) and damaged cards emptied. null when it
// isn't a setup at all.
export function cleanSetup(s) {
  if (!validSetup(s)) return null;
  const bad = s.actions.findIndex(m => !validMove(m));
  const actions = bad < 0 ? s.actions : s.actions.slice(0, bad);
  const card = c => (validCard(c) ? c : null);
  return { ...s, actions, heroCards: s.heroCards.map(card), board: s.board.map(card) };
}
