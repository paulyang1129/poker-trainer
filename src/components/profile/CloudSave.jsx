// Cloud save in the profile menu: signed out, a button that opens the sign-in
// sheet (SignInSheet.jsx); signed in, who you are, how you can sign in, the
// save's state and Sign out. The saving itself lives in platform/cloudSync.js.
import { useEffect, useState } from 'react';
import { onCloudState, signOutCloud, googleSignInOn, retryCloud } from '../../platform/cloudSync';
import { loadResume } from '../../platform/storage';
import { resumeOn } from '../../ui/automation';
import { plainSignInError, signInWays } from './cloudWords';

function ago(ms) {
  if (!ms) return '';
  const s = Math.max(0, Math.round((Date.now() - ms) / 1000));
  if (s < 45) return 'just now';
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  return h < 24 ? `${h} h ago` : new Date(ms).toLocaleDateString();
}

export default function CloudSave({ onOpenSignIn }) {
  const [cloud, setCloud] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [, tick] = useState(0);
  useEffect(() => onCloudState(s => setCloud(s)), []);
  // "Saved 2 min ago" moves on while the menu is open.
  useEffect(() => { const t = setInterval(() => tick(n => n + 1), 30_000); return () => clearInterval(t); }, []);

  if (!cloud || cloud.status === 'off') return null;

  const signedIn = !['signed-out', 'starting'].includes(cloud.status);
  // A code was sent and not typed yet: the button picks up where it stopped.
  const pending = !signedIn && resumeOn() && loadResume('cloud-sign-in')?.sent === true;
  const statusLine = {
    linking: 'Checking your cloud save\u2026',
    saving: 'Saving\u2026',
    synced: `Saved to the cloud ${ago(cloud.savedAt)}`.trim(),
    offline: 'Can\u2019t reach the cloud. Your progress waits on this device.',
    choose: 'Pick which progress to keep.',
    newer: 'Another device saved newer progress.',
  }[cloud.status] || '';
  const ways = signInWays(cloud.providers, googleSignInOn());

  return (
    <div data-testid="cloud-save" style={{ padding: '12px 16px' }}>
      <p style={{ fontSize: 10, color: 'var(--lobby-muted)', textTransform: 'uppercase', letterSpacing: '0.2em', marginBottom: 8 }}>
        Cloud save
      </p>

      {cloud.status === 'starting' && <p style={{ fontSize: 12, color: '#888' }}>Loading\u2026</p>}

      {cloud.status === 'signed-out' && (
        <div style={{ display: 'grid', gap: 8 }}>
          <p style={{ fontSize: 12, color: '#aaa', lineHeight: 1.4, margin: 0 }}>
            Sign in to keep your chips, stats and hand history on every device.
          </p>
          {cloud.signInError && (
            <p data-testid="cloud-sign-in-error" role="alert" style={{ fontSize: 12, color: '#f08a70', margin: 0, lineHeight: 1.4 }}>
              {cloud.signInError}
            </p>
          )}
          {pending ? (
            <button data-testid="cloud-open-sign-in" type="button" className="lobby-btn"
              onClick={() => onOpenSignIn?.()} style={{ width: '100%', minHeight: 38, fontSize: 13, cursor: 'pointer' }}>
              Finish signing in
            </button>
          ) : (
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
              <button data-testid="cloud-open-create" type="button" className="lobby-btn"
                onClick={() => onOpenSignIn?.('create')} style={{ minHeight: 38, fontSize: 13, cursor: 'pointer' }}>
                Create account
              </button>
              <button data-testid="cloud-open-sign-in" type="button" className="lobby-btn-outline"
                onClick={() => onOpenSignIn?.('sign-in')} style={{ minHeight: 38, fontSize: 13, cursor: 'pointer' }}>
                Sign in
              </button>
            </div>
          )}
        </div>
      )}

      {signedIn && (
        <div style={{ display: 'grid', gap: 8 }}>
          <div style={{ fontSize: 12, color: '#ccc' }}>
            Signed in as <span data-testid="cloud-email-shown" style={{ color: '#fff', fontWeight: 700 }}>{cloud.email}</span>
          </div>
          {ways && <div data-testid="cloud-ways" style={{ fontSize: 11, color: 'var(--lobby-muted)', lineHeight: 1.4 }}>{ways}</div>}
          <div data-testid="cloud-status" data-status={cloud.status}
            style={{ fontSize: 12, color: cloud.status === 'offline' ? '#e0a050' : '#9fd49f' }}>
            {statusLine}
          </div>
          {cloud.status === 'offline' && (
            <button data-testid="cloud-retry" type="button" onClick={() => retryCloud()} className="lobby-btn-outline"
              style={{ width: '100%', minHeight: 34, fontSize: 12 }}>Try again</button>
          )}
          <button data-testid="cloud-sign-out" type="button" disabled={busy} className="lobby-btn-outline"
            style={{ width: '100%', minHeight: 34, fontSize: 12 }}
            onClick={async () => { setBusy(true); setError(''); try { await signOutCloud(); } catch (e) { setError(plainSignInError(e)); } setBusy(false); }}>
            Sign out
          </button>
          <p style={{ fontSize: 11, color: 'var(--lobby-muted)', margin: 0, lineHeight: 1.4 }}>
            Signing out keeps this device's copy. Sign in on another device to carry on there.
          </p>
        </div>
      )}

      {error && <p data-testid="cloud-error" style={{ fontSize: 12, color: '#e07a5f', marginTop: 8, lineHeight: 1.4 }}>{error}</p>}
    </div>
  );
}
