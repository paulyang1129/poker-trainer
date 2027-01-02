// Sign in, or create an account, for cloud save (opened from the profile menu).
// Two tabs: Sign in (an email with no account is refused, with a button to
// create one) and Create account (player name and email). Both offer Google
// first, which always asks which Google account to use. Email goes on to a
// code step (the emailed link works too). A new account then gets a welcome
// step that sets its player name; a returning one is told it's signed in.
// The sign-in itself lives in platform/cloudSync.js.
import { useEffect, useRef, useState } from 'react';
import Sheet from '../shared/Sheet';
import {
  onCloudState, sendSignInLink, verifySignInCode, signInWithGoogle, googleSignInOn, clearSignInError, isNoAccountError,
} from '../../platform/cloudSync';
import { loadResume, saveResume } from '../../platform/storage';
import { resumeOn } from '../../ui/automation';
import { plainSignInError, signInWays } from './cloudWords';

// Seconds before "Send a new code" works again (Supabase refuses sooner).
export const RESEND_SECS = 60;
export const NAME_MAX = 18;

const field = {
  width: '100%', background: 'rgba(0,0,0,0.35)', border: '1px solid var(--lobby-line)', borderRadius: 10,
  padding: '11px 12px', fontSize: 15, color: '#fff', outline: 'none', fontFamily: 'inherit', boxSizing: 'border-box',
};
const wide = { width: '100%', minHeight: 44, fontSize: 14, cursor: 'pointer' };
const linkBtn = {
  background: 'none', border: 'none', padding: 0, color: 'var(--lobby-red-soft)', cursor: 'pointer',
  fontFamily: 'inherit', fontSize: 12, textDecoration: 'underline', textUnderlineOffset: 2,
};
const muted = { fontSize: 12, color: 'var(--lobby-muted)', margin: 0, lineHeight: 1.5 };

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

function Tabs({ mode, onMode, disabled }) {
  const tab = (id, label) => (
    <button type="button" role="tab" aria-selected={mode === id} data-testid={`sign-in-tab-${id}`} disabled={disabled}
      onClick={() => onMode(id)}
      style={{
        flex: 1, minHeight: 38, borderRadius: 9999, fontSize: 13, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit',
        border: 'none', background: mode === id ? 'var(--lobby-red)' : 'transparent', color: mode === id ? '#fff' : '#bbb',
      }}>
      {label}
    </button>
  );
  return (
    <div role="tablist" aria-label="Sign in or create an account"
      style={{ display: 'flex', gap: 4, padding: 4, borderRadius: 9999, background: 'rgba(0,0,0,0.35)', border: '1px solid var(--lobby-line)' }}>
      {tab('sign-in', 'Sign in')}
      {tab('create', 'Create account')}
    </div>
  );
}

export default function SignInSheet({ onClose, startMode = 'sign-in', playerName = '', onPlayerName }) {
  const [cloud, setCloud] = useState(null);
  useEffect(() => onCloudState(s => setCloud(s)), []);
  // A sign-in under way (the tab, name and email typed, the code sent) comes
  // back after a reload, so the code from the email can still be typed. The
  // code itself isn't kept.
  const [note0] = useState(() => (resumeOn() ? loadResume('cloud-sign-in') : null) || {});
  const [mode, setMode] = useState(() => (note0.mode === 'create' || note0.mode === 'sign-in' ? note0.mode : startMode));
  const [email, setEmail] = useState(() => (typeof note0.email === 'string' ? note0.email : ''));
  const [name, setName] = useState(() => (typeof note0.name === 'string' ? note0.name : (playerName || '')).slice(0, NAME_MAX));
  const [step, setStep] = useState(() => (note0.sent === true && note0.email ? 'code' : 'start'));
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [noAccount, setNoAccount] = useState(false);
  const [sentAt, setSentAt] = useState(() => (typeof note0.sentAt === 'number' ? note0.sentAt : 0));
  const [now, setNow] = useState(() => Date.now());
  const [welcomeName, setWelcomeName] = useState(null); // the new account's name, while it's being set
  const [nameSaved, setNameSaved] = useState(false);
  const codeRef = useRef(null);
  const google = googleSignInOn();
  const creating = mode === 'create';

  useEffect(() => {
    const note = step === 'code' ? { mode, email, name, sent: true, sentAt } : (email || name ? { mode, email, name } : null);
    saveResume('cloud-sign-in', note);
  }, [mode, email, name, step, sentAt]);
  useEffect(() => { if (step !== 'code') return undefined; const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, [step]);
  useEffect(() => { if (step === 'code') codeRef.current?.focus?.({ preventScroll: true }); }, [step]);

  const signedIn = !!cloud && !['signed-out', 'starting', 'off'].includes(cloud.status);
  const isNew = signedIn && !!cloud.newAccount;
  useEffect(() => {
    if (!signedIn) return;
    saveResume('cloud-sign-in', null); setCode(''); setError('');
    // A new account: its player name, from what was typed, Google, or the one in use.
    if (cloud.newAccount && welcomeName == null) {
      setWelcomeName(((creating && name.trim()) || cloud.accountName || playerName || '').slice(0, NAME_MAX));
    }
  }, [signedIn]); // eslint-disable-line react-hooks/exhaustive-deps
  // Both this device and the account have progress: the pick-one pop-up
  // (CloudChoice.jsx) takes over from here.
  const choosing = cloud?.status === 'choose' || cloud?.status === 'newer';
  useEffect(() => { if (choosing) onClose?.(); }, [choosing]); // eslint-disable-line react-hooks/exhaustive-deps

  const switchMode = (m) => { setMode(m); setError(''); setNoAccount(false); setStep('start'); setCode(''); };
  const run = async (kind, fn) => {
    setBusy(kind); setError(''); setNoAccount(false);
    try { await fn(); } catch (e) {
      if (!creating && isNoAccountError(e)) setNoAccount(true);
      else setError(plainSignInError(e));
    }
    setBusy('');
  };
  const sendCode = () => run('send', async () => {
    clearSignInError();
    await sendSignInLink(email, { create: creating });
    setSentAt(Date.now()); setNow(Date.now()); setCode(''); setStep('code');
  });
  const waitSecs = Math.max(0, RESEND_SECS - Math.floor((now - sentAt) / 1000));
  const saveName = () => {
    const n = (welcomeName || '').trim().slice(0, NAME_MAX);
    if (n) onPlayerName?.(n);
    setNameSaved(true);
  };

  if (cloud && cloud.status === 'off') return null;

  const title = signedIn
    ? (isNew ? 'Welcome to Poker Trainer' : 'You\u2019re signed in')
    : step === 'code' ? (creating ? 'Confirm your email' : 'Check your email')
      : (creating ? 'Create your account' : 'Sign in');

  const googleButton = google && (
    <>
      <button data-testid="cloud-google" type="button" disabled={!!busy}
        onClick={() => { clearSignInError(); run('google', signInWithGoogle); }}
        style={{ ...wide, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 10, borderRadius: 9999,
          background: '#fff', color: '#1f1f1f', fontWeight: 600, border: '1px solid #dadce0' }}>
        <GoogleMark />
        {busy === 'google' ? 'Opening Google\u2026' : creating ? 'Sign up with Google' : 'Continue with Google'}
      </button>
      <div aria-hidden="true" style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: 12, color: 'var(--lobby-muted)' }}>
        <span style={{ flex: 1, height: 1, background: 'var(--lobby-line)' }} />
        or
        <span style={{ flex: 1, height: 1, background: 'var(--lobby-line)' }} />
      </div>
    </>
  );

  return (
    <Sheet label={title} title={title} onClose={onClose} testId="sign-in-sheet">
      {signedIn && isNew ? (
        <div data-testid="cloud-welcome" style={{ display: 'grid', gap: 12, paddingBottom: 6 }}>
          <p style={{ fontSize: 14, color: '#ddd', margin: 0, lineHeight: 1.5 }}>
            Your account is set up for <strong style={{ color: '#fff' }}>{cloud.email}</strong>. Your chips, stats and hand history now save to it.
          </p>
          {!nameSaved ? (
            <form onSubmit={(e) => { e.preventDefault(); saveName(); }} style={{ display: 'grid', gap: 10 }}>
              <label style={{ display: 'grid', gap: 6, fontSize: 12, color: '#ccc' }}>
                Your player name
                <input data-testid="cloud-welcome-name" value={welcomeName ?? ''} maxLength={NAME_MAX} autoComplete="nickname"
                  placeholder="The name at the table" onChange={e => setWelcomeName(e.target.value)} style={field} data-autofocus />
              </label>
              <button data-testid="cloud-welcome-save" type="submit" className="lobby-btn" style={wide}>
                Save and start playing
              </button>
              <p style={muted}>Other players see this name at a Friends table. You can change it in the profile any time.</p>
            </form>
          ) : (
            <>
              <p data-testid="cloud-welcome-done" style={{ fontSize: 13, color: '#9fd49f', margin: 0 }}>
                You&rsquo;re all set{(welcomeName || '').trim() ? `, ${(welcomeName || '').trim()}` : ''}.
              </p>
              <button type="button" className="lobby-btn" style={wide} onClick={onClose} data-autofocus>Start playing</button>
            </>
          )}
        </div>
      ) : signedIn ? (
        <div data-testid="cloud-signed-in" style={{ display: 'grid', gap: 12, paddingBottom: 6 }}>
          <p style={{ fontSize: 14, color: '#ddd', margin: 0, lineHeight: 1.5 }}>
            Welcome back. You&rsquo;re signed in as <strong style={{ color: '#fff' }}>{cloud.email}</strong>, and your progress saves to your account.
          </p>
          {signInWays(cloud.providers, google) && <p style={muted}>{signInWays(cloud.providers, google)}</p>}
          <button type="button" className="lobby-btn" style={wide} onClick={onClose} data-autofocus>Done</button>
        </div>
      ) : step === 'start' ? (
        <div style={{ display: 'grid', gap: 12, paddingBottom: 6 }}>
          <Tabs mode={mode} onMode={switchMode} disabled={!!busy} />
          <p style={{ fontSize: 13, color: '#bbb', margin: 0, lineHeight: 1.5 }}>
            {creating
              ? 'Make a free account to keep your chips, stats and hand history on every device.'
              : 'Welcome back. Sign in to pick up your chips, stats and hand history.'}
          </p>
          {cloud?.signInError && (
            <p data-testid="cloud-sign-in-error" role="alert" style={{ fontSize: 13, color: '#f08a70', margin: 0, lineHeight: 1.4 }}>
              {cloud.signInError}
            </p>
          )}
          {googleButton}
          <form onSubmit={(e) => { e.preventDefault(); if (email.trim()) sendCode(); }} style={{ display: 'grid', gap: 10 }}>
            {creating && (
              <label style={{ display: 'grid', gap: 6, fontSize: 12, color: '#ccc' }}>
                Player name
                <input data-testid="cloud-name" value={name} maxLength={NAME_MAX} autoComplete="nickname"
                  placeholder="The name at the table" onChange={e => setName(e.target.value)} style={field} />
              </label>
            )}
            <label style={{ display: 'grid', gap: 6, fontSize: 12, color: '#ccc' }}>
              Email
              <input data-testid="cloud-email" type="email" required value={email} placeholder="you@example.com"
                autoComplete="email" onChange={e => { setEmail(e.target.value); setNoAccount(false); }} style={field}
                data-autofocus={google ? undefined : true} />
            </label>
            {noAccount && (
              <div data-testid="cloud-no-account" role="alert"
                style={{ display: 'grid', gap: 8, padding: 10, borderRadius: 10, background: 'rgba(224,49,43,0.1)', border: '1px solid var(--lobby-red-deep)' }}>
                <p style={{ fontSize: 13, color: '#eee', margin: 0, lineHeight: 1.4 }}>
                  There&rsquo;s no account for {email.trim()} yet.
                </p>
                <button type="button" data-testid="cloud-create-instead" className="lobby-btn" style={{ ...wide, minHeight: 38, fontSize: 13 }}
                  onClick={() => switchMode('create')}>
                  Create an account with this email
                </button>
              </div>
            )}
            <button data-testid="cloud-send-link" type="submit" disabled={!!busy || !email.trim()}
              className={google ? 'lobby-btn-outline' : 'lobby-btn'} style={wide}>
              {busy === 'send' ? 'Sending\u2026' : creating ? 'Create account' : 'Continue with email'}
            </button>
          </form>
          <p style={{ ...muted, textAlign: 'center' }}>
            {creating ? 'Already have an account? ' : 'New to Poker Trainer? '}
            <button type="button" data-testid="sign-in-switch" style={linkBtn} disabled={!!busy}
              onClick={() => switchMode(creating ? 'sign-in' : 'create')}>
              {creating ? 'Sign in' : 'Create an account'}
            </button>
          </p>
        </div>
      ) : (
        <form onSubmit={(e) => {
          e.preventDefault();
          run('verify', async () => {
            await verifySignInCode(email, code);
            if (creating && name.trim()) onPlayerName?.(name.trim().slice(0, NAME_MAX));
          });
        }} style={{ display: 'grid', gap: 12, paddingBottom: 6 }}>
          <p data-testid="cloud-link-sent" style={{ fontSize: 13, color: '#ccc', margin: 0, lineHeight: 1.5 }}>
            We sent an email to <strong style={{ color: '#fff' }}>{email}</strong>. Enter the 6-digit code from it, or tap the link in it{creating ? ' to finish making your account' : ''}.
          </p>
          <input ref={codeRef} data-testid="cloud-code" inputMode="numeric" autoComplete="one-time-code" value={code}
            aria-label="6-digit code" placeholder="000000" maxLength={10}
            onChange={e => setCode(e.target.value.replace(/\D/g, ''))}
            style={{ ...field, fontSize: 22, letterSpacing: '0.4em', textAlign: 'center', fontVariantNumeric: 'tabular-nums' }} />
          <button data-testid="cloud-verify" type="submit" disabled={!!busy || code.length < 6} className="lobby-btn" style={wide}>
            {busy === 'verify' ? (creating ? 'Creating your account\u2026' : 'Signing in\u2026') : (creating ? 'Confirm and create account' : 'Sign in')}
          </button>
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12 }}>
            <button type="button" data-testid="cloud-resend" disabled={!!busy || waitSecs > 0} onClick={sendCode}
              style={{ ...linkBtn, color: waitSecs > 0 ? 'var(--lobby-muted)' : 'var(--lobby-red-soft)', textDecoration: 'none' }}>
              {waitSecs > 0 ? `Send a new code in ${waitSecs}s` : 'Send a new code'}
            </button>
            <button type="button" data-testid="cloud-change-email" disabled={!!busy}
              onClick={() => { setStep('start'); setCode(''); setError(''); }} style={{ ...linkBtn, textDecoration: 'none' }}>
              {google ? 'Use Google or another email' : 'Use another email'}
            </button>
          </div>
          <p style={muted}>Can&rsquo;t find it? Check your spam or promotions folder.</p>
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
