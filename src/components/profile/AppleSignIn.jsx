// "Sign in with Apple" for the iPhone app (Apple's rule 4.8: an app that offers
// Google sign-in must offer this too). Shown only in the iOS app, never on the
// website or Android. It goes through Supabase's Apple provider in the phone's
// browser and comes back to the app (platform/cloudSync.js signInWithApple).
// Text only for now: Apple's own button artwork can replace it in Xcode's
// review of the design (docs/mobile.md).
import { useState } from 'react';
import { isIOSApp } from '../../platform/native';
import { signInWithApple, clearSignInError } from '../../platform/cloudSync';
import { plainSignInError } from './cloudWords';

export default function AppleSignIn({ style }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  if (!isIOSApp()) return null;
  return (
    <div style={{ display: 'grid', gap: 6, ...style }}>
      <button data-testid="cloud-apple" type="button" disabled={busy}
        onClick={async () => {
          clearSignInError(); setError(''); setBusy(true);
          try { await signInWithApple(); } catch (e) { setError(plainSignInError(e)); setBusy(false); }
        }}
        style={{ width: '100%', minHeight: 38, fontSize: 13, fontWeight: 600, borderRadius: 999, border: 'none', background: '#fff', color: '#000', cursor: 'pointer' }}>
        {busy ? 'Opening Apple\u2026' : 'Sign in with Apple'}
      </button>
      {error && <p role="alert" style={{ fontSize: 12, color: '#f08a70', margin: 0, lineHeight: 1.4 }}>{error}</p>}
    </div>
  );
}
