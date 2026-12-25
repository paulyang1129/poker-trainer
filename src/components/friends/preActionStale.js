// preActionStale.js — pure check for a move queued ahead of your turn at a
// Friends table (no React, so plain node can test it).
//
// A queued Check / Call remembers the price it was queued at (callCost), but that
// price is capped at your stack: once a call would put you all in, a re-raise
// leaves the capped price the same, and the queued "Call (all in)" would answer a
// bigger bet than the one you agreed to. So the table bet at the time is kept too
// (queued.tableBet): if the table bet has gone up since, the queued call is stale
// and is dropped, and you choose again.
export function queuedCallStale(queued, tableBet) {
  if (!queued || queued.id !== 'checkCall') return false;
  if (queued.tableBet == null) return false;
  return (tableBet ?? 0) > queued.tableBet;
}
