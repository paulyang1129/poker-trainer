// Sign in or create an account for cloud save (opened from the profile menu).
// One screen for both: an account is made the first time an email signs in.
// Google first, then "or", then email. Email sends a sign-in link with a
// 6-digit code in it; the next step takes the code (or the link, tapped in
// the email, signs this browser in). When the sign-in lands, the sheet says so.
// The sign-in itself lives in platform/cloudSync.js.
import { useEffect, useRef, useState } from 'react';
import Sheet from '../shared/Sheet';
import {
  onCloudState, sendSignInLink, verifySignInCode, signInWithGoogle, googleSignInOn, clearSignInError,
} from '../../platform/cloudSync';
import { loadResume, saveResume } from '../../platform/storage';
import { resumeOn } from '../../ui/automation';
import { plainSignInError, signInWays } from './cloudWords';

// Seconds before "Send a new code" works again (Supabase refuses sooner).
export const RESEND_SECS = 60;

const field = {
  width: '100%', background: 'rgba(0,0,0,0.35)', border: '1px solid var(--lobby-line)', borderRadius: 10,
  padding: '11px 12px', fontSize: 15, color: '#fff', outline: 'none', fontFamily: 'inherit', boxSizing: 'border-box',
};
const wide = { width: '100%', minHeight: 44, fontSize: 14, cursor: 'pointer' };

// Google's own "G" mark, which its sign-in button guidelines ask for.
function GoogleMark() {
  return (
    <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true" focusable="false">
      <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
      <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
      <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
      <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
    </svg>
  );
}

export default function SignInSheet({ onClose }) {
  const [cloud, setCloud] = useState(null);
  useEffect(() => onCloudState(s => setCloud(s)), []);
  // A sign-in under way (the email typed, the code sent) comes back after a
  // reload, so the code from the email can still be typed. The code isn't kept.
  const [note0] = useState(() => (resumeOn() ? loadResume('cloud-sign-in') : null) || {});
  const [email, setEmail] = useState(() => (typeof note0.email === 'string' ? note0.email : ''));
  const [step, setStep] = useState(() => (note0.sent === true && note0.email ? 'code' : 'start'));
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [sentAt, setSentAt] = useState(() => (typeof note0.sentAt === 'number' ? note0.sentAt : 0));
  const [now, setNow] = useState(() => Date.now());
  const codeRef = useRef(null);
  const google = googleSignInOn();

  useEffect(() => {
    saveResume('cloud-sign-in', step === 'code' ? { email, sent: true, sentAt } : (email ? { email } : null));
  }, [email, step, sentAt]);
  useEffect(() => { if (step !== 'code') return undefined; const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, [step]);
  useEffect(() => { if (step === 'code') codeRef.current?.focus?.({ preventScroll: true }); }, [step]);

  const signedIn = !!cloud && !['signed-out', 'starting', 'off'].includes(cloud.status);
  useEffect(() => { if (signedIn) { saveResume('cloud-sign-in', null); setCode(''); setError(''); } }, [signedIn]);
  // Both this device and the account have progress: the pick-one pop-up
  // (CloudChoice.jsx) takes over from here.
  const choosing = cloud?.status === 'choose' || cloud?.status === 'newer';
  useEffect(() => { if (choosing) onClose?.(); }, [choosing]); // eslint-disable-line react-hooks/exhaustive-deps

  const run = async (kind, fn) => {
    setBusy(kind); setError('');
    try { await fn(); } catch (e) { setError(plainSignInError(e)); }
    setBusy('');
  };
  const sendCode = () => run('send', async () => {
    clearSignInError();
    await sendSignInLink(email);
    setSentAt(Date.now()); setNow(Date.now()); setCode(''); setStep('code');
  });
  const waitSecs = Math.max(0, RESEND_SECS - Math.floor((now - sentAt) / 1000));

  if (cloud && cloud.status === 'off') return null;

  return (
    <Sheet label="Sign in" title={signedIn ? 'You\u2019re signed in' : step === 'code' ? 'Check your email' : 'Sign in or create an account'}
      onClose={onClose} testId="sign-in-sheet">
      {signedIn ? (
        <div data-testid="cloud-signed-in" style={{ display: 'grid', gap: 12, paddingBottom: 6 }}>
          <p style={{ fontSize: 14, color: '#ddd', margin: 0, lineHeight: 1.5 }}>
            Signed in as <strong style={{ color: '#fff' }}>{cloud.email}</strong>. Your chips, stats and hand history now save to your account.
          </p>
          {signInWays(cloud.providers, google) && (
            <p style={{ fontSize: 12, color: 'var(--lobby-muted)', margin: 0, lineHeight: 1.5 }}>{signInWays(cloud.providers, google)}</p>
          )}
          <button type="button" className="lobby-btn" style={wide} onClick={onClose} data-autofocus>Done</button>
        </div>
      ) : step === 'start' ? (
        <div style={{ display: 'grid', gap: 12, paddingBottom: 6 }}>
          <p style={{ fontSize: 13, color: '#bbb', margin: 0, lineHeight: 1.5 }}>
            Keep your chips, stats and hand history on every device. New here? Signing in makes your account.
          </p>
          {cloud?.signInError && (
            <p data-testid="cloud-sign-in-error" role="alert" style={{ fontSize: 13, color: '#f08a70', margin: 0, lineHeight: 1.4 }}>
              {cloud.signInError}
            </p>
          )}
          {google && (
            <>
              <button data-testid="cloud-google" type="button" disabled={!!busy}
                onClick={() => { clearSignInError(); run('google', signInWithGoogle); }}
                style={{ ...wide, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 10, borderRadius: 9999,
                  background: '#fff', color: '#1f1f1f', fontWeight: 600, border: '1px solid #dadce0' }}>
                <GoogleMark />
                {busy === 'google' ? 'Opening Google\u2026' : 'Continue with Google'}
              </button>
              <div aria-hidden="true" style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: 12, color: 'var(--lobby-muted)' }}>
                <span style={{ flex: 1, height: 1, background: 'var(--lobby-line)' }} />
                or
                <span style={{ flex: 1, height: 1, background: 'var(--lobby-line)' }} />
              </div>
            </>
          )}
          <form onSubmit={(e) => { e.preventDefault(); if (email.trim()) sendCode(); }} style={{ display: 'grid', gap: 10 }}>
            <label style={{ display: 'grid', gap: 6, fontSize: 12, color: '#ccc' }}>
              Email
              <input data-testid="cloud-email" type="email" required value={email} placeholder="you@example.com"
                autoComplete="email" onChange={e => setEmail(e.target.value)} style={field} data-autofocus={google ? undefined : true} />
            </label>
            <button data-testid="cloud-send-link" type="submit" disabled={!!busy || !email.trim()}
              className={google ? 'lobby-btn-outline' : 'lobby-btn'} style={wide}>
              {busy === 'send' ? 'Sending\u2026' : 'Continue with email'}
            </button>
          </form>
          {google && (
            <p style={{ fontSize: 12, color: 'var(--lobby-muted)', margin: 0, lineHeight: 1.5 }}>
              Google and email open the same account when they use the same email.
            </p>
          )}
        </div>
      ) : (
        <form onSubmit={(e) => { e.preventDefault(); run('verify', () => verifySignInCode(email, code)); }}
          style={{ display: 'grid', gap: 12, paddingBottom: 6 }}>
          <p data-testid="cloud-link-sent" style={{ fontSize: 13, color: '#ccc', margin: 0, lineHeight: 1.5 }}>
            We sent a sign-in email to <strong style={{ color: '#fff' }}>{email}</strong>. Enter the 6-digit code from it, or tap the link in it.
          </p>
          <input ref={codeRef} data-testid="cloud-code" inputMode="numeric" autoComplete="one-time-code" value={code}
            aria-label="6-digit code" placeholder="000000" maxLength={10}
            onChange={e => setCode(e.target.value.replace(/\D/g, ''))}
            style={{ ...field, fontSize: 22, letterSpacing: '0.4em', textAlign: 'center', fontVariantNumeric: 'tabular-nums' }} />
          <button data-testid="cloud-verify" type="submit" disabled={!!busy || code.length < 6} className="lobby-btn" style={wide}>
            {busy === 'verify' ? 'Signing in\u2026' : 'Sign in'}
          </button>
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, fontSize: 12 }}>
            <button type="button" data-testid="cloud-resend" disabled={!!busy || waitSecs > 0} onClick={sendCode}
              style={{ background: 'none', border: 'none', padding: 0, color: waitSecs > 0 ? 'var(--lobby-muted)' : 'var(--lobby-red-soft)', cursor: 'pointer', fontFamily: 'inherit', fontSize: 12 }}>
              {waitSecs > 0 ? `Send a new code in ${waitSecs}s` : 'Send a new code'}
            </button>
            <button type="button" data-testid="cloud-change-email" disabled={!!busy}
              onClick={() => { setStep('start'); setCode(''); setError(''); }}
              style={{ background: 'none', border: 'none', padding: 0, color: 'var(--lobby-red-soft)', cursor: 'pointer', fontFamily: 'inherit', fontSize: 12 }}>
              {google ? 'Use Google or another email' : 'Use another email'}
            </button>
          </div>
          <p style={{ fontSize: 12, color: 'var(--lobby-muted)', margin: 0, lineHeight: 1.5 }}>
            Can’t find it? Check your spam or promotions folder.
          </p>
        </form>
      )}

      {error && <p data-testid="cloud-error" role="alert" style={{ fontSize: 13, color: '#f08a70', marginTop: 10, lineHeight: 1.4 }}>{error}</p>}

      {!signedIn && (
        <p style={{ fontSize: 11, color: 'var(--lobby-muted)', margin: '14px 0 4px', lineHeight: 1.5 }}>
          By continuing you agree to the <a href="/terms" style={{ color: '#ccc', textDecoration: 'underline' }}>Terms</a> and
          {' '}<a href="/privacy" style={{ color: '#ccc', textDecoration: 'underline' }}>Privacy policy</a>.
        </p>
      )}
    </Sheet>
  );
}
