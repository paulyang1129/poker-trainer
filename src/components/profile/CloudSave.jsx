// Cloud save in the profile menu: sign in (emailed link or code, or Google)
// so chips, stats and hand history follow you between devices.
// The saving itself lives in platform/cloudSync.js.
import { useEffect, useState } from 'react';
import {
  onCloudState, sendSignInLink, verifySignInCode, signInWithGoogle, signOutCloud, googleSignInOn, retryCloud,
  clearSignInError,
} from '../../platform/cloudSync';
import { loadResume, saveResume } from '../../platform/storage';
import { resumeOn } from '../../ui/automation';

const box = {
  width: '100%', background: 'rgba(0,0,0,0.35)', border: '1px solid rgba(255,255,255,0.1)', borderRadius: 8,
  padding: '7px 10px', fontSize: 13, color: '#fff', outline: 'none', fontFamily: 'inherit', boxSizing: 'border-box',
};
const button = (primary) => ({
  width: '100%', padding: '8px 10px', borderRadius: 8, fontSize: 13, fontWeight: 700, cursor: 'pointer',
  border: primary ? 'none' : '1px solid rgba(255,255,255,0.15)',
  background: primary ? '#f0a500' : 'transparent', color: primary ? '#1a1205' : '#ddd',
});

function ago(ms) {
  if (!ms) return '';
  const s = Math.max(0, Math.round((Date.now() - ms) / 1000));
  if (s < 45) return 'just now';
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  return h < 24 ? `${h} h ago` : new Date(ms).toLocaleDateString();
}

const plainError = (e) => {
  const m = String(e?.message || e || '');
  if (/rate limit|too many/i.test(m)) return 'Too many sign-in emails just now. Try again in a little while.';
  if (/not authori[sz]ed/i.test(m)) return "Sign-in emails can't go to that address yet.";
  if (/invalid|expired/i.test(m)) return 'That code didn\u2019t work. Check the newest email, or ask for a new one.';
  if (/provider is not enabled/i.test(m)) return 'Google sign-in isn\u2019t switched on yet.';
  if (/fetch|network/i.test(m)) return 'Can\u2019t reach the cloud. Check your connection.';
  return m || 'Something went wrong.';
};

export default function CloudSave() {
  const [cloud, setCloud] = useState(null);
  // A sign-in under way (the email typed, the link sent) comes back after a
  // reload, so you can still type the code from the email. The code isn't kept.
  const [note0] = useState(() => (resumeOn() ? loadResume('cloud-sign-in') : null) || {});
  const [email, setEmail] = useState(() => (typeof note0.email === 'string' ? note0.email : ''));
  const [code, setCode] = useState('');
  const [sent, setSent] = useState(() => note0.sent === true && typeof note0.email === 'string' && !!note0.email);
  useEffect(() => { saveResume('cloud-sign-in', email || sent ? { email, sent } : null); }, [email, sent]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [, tick] = useState(0);

  useEffect(() => onCloudState(s => setCloud(s)), []);
  // Once signed in, the sign-in form starts over: after signing out it asks for an email again.
  const signedInNow = !!cloud && !['signed-out', 'starting', 'off'].includes(cloud.status);
  useEffect(() => { if (signedInNow) { setSent(false); setCode(''); setError(''); } }, [signedInNow]);
  // "Saved 2 min ago" moves on while the menu is open.
  useEffect(() => { const t = setInterval(() => tick(n => n + 1), 30_000); return () => clearInterval(t); }, []);

  if (!cloud || cloud.status === 'off') return null;
  const google = googleSignInOn();

  const run = async (fn) => {
    setBusy(true); setError('');
    try { await fn(); } catch (e) { setError(plainError(e)); }
    setBusy(false);
  };

  const signedIn = !['signed-out', 'starting'].includes(cloud.status);
  const statusLine = {
    linking: 'Checking your cloud save…',
    saving: 'Saving…',
    synced: `Saved to the cloud ${ago(cloud.savedAt)}`.trim(),
    offline: 'Can\u2019t reach the cloud. Your progress waits on this device.',
    choose: 'Pick which progress to keep.',
    newer: 'Another device saved newer progress.',
  }[cloud.status] || '';

  return (
    <div data-testid="cloud-save" style={{ padding: '12px 16px' }}>
      <p style={{ fontSize: 10, color: 'var(--lobby-muted)', textTransform: 'uppercase', letterSpacing: '0.2em', marginBottom: 8 }}>
        Cloud save
      </p>

      {cloud.status === 'starting' && <p style={{ fontSize: 12, color: '#888' }}>Loading…</p>}

      {cloud.status === 'signed-out' && (
        <div style={{ display: 'grid', gap: 8 }}>
          <p style={{ fontSize: 12, color: '#aaa', lineHeight: 1.4, margin: 0 }}>
            {google
              ? 'Sign in to keep your chips, stats and hand history on every device. Use Google or your email: the same email opens the same save either way.'
              : 'Sign in to keep your chips, stats and hand history on every device.'}
          </p>
          {cloud.signInError && (
            <p data-testid="cloud-sign-in-error" style={{ fontSize: 12, color: '#e07a5f', margin: 0, lineHeight: 1.4 }}>
              {cloud.signInError}
            </p>
          )}
          {google && !sent && (
            <>
              <button data-testid="cloud-google" type="button" disabled={busy}
                onClick={() => { clearSignInError(); run(signInWithGoogle); }} style={button(true)}>
                Continue with Google
              </button>
              <div aria-hidden="true" style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 11, color: 'var(--lobby-muted)' }}>
                <span style={{ flex: 1, height: 1, background: 'rgba(255,255,255,0.12)' }} />
                or use your email
                <span style={{ flex: 1, height: 1, background: 'rgba(255,255,255,0.12)' }} />
              </div>
            </>
          )}
          {!sent ? (
            <form onSubmit={(e) => { e.preventDefault(); clearSignInError(); run(async () => { await sendSignInLink(email); setSent(true); }); }}
              style={{ display: 'grid', gap: 8 }}>
              <input data-testid="cloud-email" type="email" required value={email} placeholder="Your email"
                aria-label="Your email" autoComplete="email" onChange={e => setEmail(e.target.value)} style={box} />
              <button data-testid="cloud-send-link" type="submit" disabled={busy || !email.trim()} style={button(!google)}>
                {busy ? 'Sending…' : 'Email me a sign-in link'}
              </button>
            </form>
          ) : (
            <form onSubmit={(e) => { e.preventDefault(); run(() => verifySignInCode(email, code)); }}
              style={{ display: 'grid', gap: 8 }}>
              <p data-testid="cloud-link-sent" style={{ fontSize: 12, color: '#9fd49f', margin: 0, lineHeight: 1.4 }}>
                Check {email} and tap the link. If the email shows a 6-digit code, you can type it here instead.
              </p>
              <input data-testid="cloud-code" inputMode="numeric" autoComplete="one-time-code" value={code}
                placeholder="6-digit code" maxLength={10} onChange={e => setCode(e.target.value.replace(/\D/g, ''))} style={box} />
              <button data-testid="cloud-verify" type="submit" disabled={busy || code.length < 6} style={button(true)}>
                {busy ? 'Signing in…' : 'Sign in with the code'}
              </button>
              <button type="button" onClick={() => { setSent(false); setCode(''); setError(''); }} style={button(false)}>
                {google ? 'Use Google or another email' : 'Use another email'}
              </button>
            </form>
          )}
        </div>
      )}

      {signedIn && (
        <div style={{ display: 'grid', gap: 8 }}>
          <div style={{ fontSize: 12, color: '#ccc' }}>
            Signed in as <span data-testid="cloud-email-shown" style={{ color: '#fff', fontWeight: 700 }}>{cloud.email}</span>
          </div>
          <div data-testid="cloud-status" data-status={cloud.status}
            style={{ fontSize: 12, color: cloud.status === 'offline' ? '#e0a050' : '#9fd49f' }}>
            {statusLine}
          </div>
          {cloud.status === 'offline' && (
            <button data-testid="cloud-retry" type="button" onClick={() => retryCloud()} style={button(false)}>Try again</button>
          )}
          <button data-testid="cloud-sign-out" type="button" disabled={busy}
            onClick={() => run(signOutCloud)} style={button(false)}>
            Sign out
          </button>
          <p style={{ fontSize: 11, color: 'var(--lobby-muted)', margin: 0, lineHeight: 1.4 }}>
            Signing out keeps this device's copy. Sign in on another device to carry on there{googleSignInOn() ? ', with Google or this email' : ''}.
          </p>
        </div>
      )}

      {error && <p data-testid="cloud-error" style={{ fontSize: 12, color: '#e07a5f', marginTop: 8, lineHeight: 1.4 }}>{error}</p>}
    </div>
  );
}
