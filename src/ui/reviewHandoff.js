// Hands sent from a table to the Review tab's "Review a hand". The table calls
// sendToReview(setup); the app switches to Review, and SpotBuilder takes the
// hand (takeReview) whether it was already open or opens because of it.
export const REVIEW_EVENT = 'poker-review-hand';
let pending = null;

export function sendToReview(setup) {
  pending = { setup, nonce: Date.now() };
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent(REVIEW_EVENT));
}

export function takeReview() {
  const p = pending;
  pending = null;
  return p;
}
