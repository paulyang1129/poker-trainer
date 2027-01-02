// The /delete-account page's request (DeleteAccountPage.jsx), plain so the
// unit test can check it.
export const looksLikeEmail = (s) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(s || '').trim());

// The message that reaches the feedback table.
export function deleteRequestText(email, note = '') {
  const n = String(note || '').trim().slice(0, 500);
  return `Delete my account. Account email: ${String(email || '').trim()}${n ? `\nNote: ${n}` : ''}`;
}
