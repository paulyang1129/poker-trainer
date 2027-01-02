// Words for cloud save's sign-in (SignInSheet.jsx, CloudSave.jsx).

export function plainSignInError(e) {
  const m = String(e?.message || e || '');
  if (/rate limit|too many|for security purposes/i.test(m)) return 'Too many sign-in emails just now. Wait a minute, then try again.';
  if (/not authori[sz]ed/i.test(m)) return 'Sign-in emails can\u2019t go to that address yet.';
  if (/invalid|expired/i.test(m)) return 'That code didn\u2019t work. Check the newest email, or send a new code.';
  if (/provider is not enabled/i.test(m)) return 'Google sign-in isn\u2019t switched on yet.';
  if (/fetch|network/i.test(m)) return 'Can\u2019t reach the cloud. Check your connection.';
  if (/email/i.test(m) && /valid|format/i.test(m)) return 'That doesn\u2019t look like an email address.';
  return m || 'Something went wrong.';
}

// "You can sign in with Google or your email." from the account's providers.
export function signInWays(providers = [], googleOn = false) {
  const g = providers.includes('google');
  const e = providers.includes('email');
  if (g && e) return 'You can sign in with Google or with this email.';
  if (g) return 'You signed in with Google. You can also sign in with this email.';
  if (e && googleOn) return 'You can sign in with this email, or with Google if it uses this email.';
  return '';
}
