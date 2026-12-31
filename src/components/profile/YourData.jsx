// Profile → Your data: download a copy of everything the app keeps (the
// cloud-saved keys, engine/dataExport.js), and delete it. Signed in, Delete
// account deletes the cloud save and the sign-in (platform/cloudSync.js
// deleteCloudAccount), then erases this device. Signed out, Erase this device
// removes everything the app keeps in this browser. Both ask you to type
// DELETE first, then the app starts again as a new player.
import { useEffect, useState } from 'react';
import Sheet from '../shared/Sheet';
import { readSyncedItems, eraseDeviceData } from '../../platform/storage';
import { onCloudState, deleteCloudAccount } from '../../platform/cloudSync';
import { buildExport, exportFileName } from '../../engine/dataExport';
import { pageLinkProps } from '../../ui/route';

let reloadPage = () => { try { window.location.assign(window.location.pathname); } catch {} };
export function setDataReloadForTests(fn) { reloadPage = fn; }

function download() {
  const blob = new Blob([JSON.stringify(buildExport(readSyncedItems()), null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = exportFileName(); a.dataset.testid = 'data-download-link';
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export default function YourData({ onClose }) {
  const [cloud, setCloud] = useState(null);
  useEffect(() => onCloudState(setCloud), []);
  const signedIn = !!cloud && !['signed-out', 'starting', 'off'].includes(cloud.status);
  const [confirm, setConfirm] = useState(false);
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState(null);
  const ok = typed.trim().toUpperCase() === 'DELETE';

  const erase = async () => {
    if (!ok || busy) return;
    setBusy(true); setError('');
    try {
      let r = { deletedSignIn: false, deletedSave: false };
      if (signedIn) r = await deleteCloudAccount();
      eraseDeviceData();
      setResult({ ...r, signedIn });
    } catch (e) {
      setError("Your cloud save couldn't be deleted just now. Check your connection and try again. Nothing was erased.");
    } finally { setBusy(false); }
  };

  if (result) {
    return (
      <Sheet label="Your data" testId="your-data" onClose={() => reloadPage()}>
        <div data-testid="data-erased" className="space-y-3 text-sm text-gray-200">
          <p className="font-bold text-white">{result.signedIn ? 'Your account was deleted.' : 'This device was erased.'}</p>
          {result.signedIn && !result.deletedSignIn && (
            <p data-testid="data-signin-kept">Your cloud save is gone. Your email sign-in itself couldn't be removed right now; it holds no progress and you can ask for it to be removed with Help → Send feedback.</p>
          )}
          <p>The app will start again as a new player.</p>
          <button type="button" data-testid="data-restart" className="lobby-btn px-4 text-sm" style={{ minHeight: 36 }} onClick={() => reloadPage()}>Start again</button>
        </div>
      </Sheet>
    );
  }

  return (
    <Sheet label="Your data" testId="your-data" onClose={onClose}>
      <div className="space-y-4 text-sm text-gray-200">
        <section className="space-y-2">
          <h3 className="font-bold text-white">Download my data</h3>
          <p className="text-xs" style={{ color: 'var(--lobby-muted)' }}>A file with your chips, items, stats, results, hand history and settings.</p>
          <button type="button" data-testid="data-download" onClick={download} className="lobby-btn-outline px-4 text-sm" style={{ minHeight: 36 }}>Download my data</button>
        </section>
        <section className="space-y-2" style={{ borderTop: '1px solid var(--lobby-line)', paddingTop: 12 }}>
          <h3 className="font-bold text-white">{signedIn ? 'Delete account' : 'Erase this device'}</h3>
          <p className="text-xs" style={{ color: 'var(--lobby-muted)' }}>
            {signedIn
              ? `Deletes your cloud save and your sign-in (${cloud?.email || 'your email'}), then everything on this device. This can't be undone.`
              : "Removes your chips, items, stats, results and settings from this browser. This can't be undone."}
          </p>
          {!confirm ? (
            <button type="button" data-testid="data-delete" onClick={() => setConfirm(true)} className="lobby-btn-outline px-4 text-sm" style={{ minHeight: 36 }}>
              {signedIn ? 'Delete account' : 'Erase this device'}
            </button>
          ) : (
            <div className="space-y-2">
              <label htmlFor="data-confirm" className="block text-xs">Type DELETE to confirm</label>
              <input id="data-confirm" data-testid="data-confirm" value={typed} onChange={e => setTyped(e.target.value)} autoComplete="off"
                className="w-full rounded-lg px-3 py-2 text-sm text-white" style={{ background: 'rgba(0,0,0,0.35)', border: '1px solid var(--lobby-line)' }} />
              <div className="flex gap-2">
                <button type="button" data-testid="data-delete-confirm" disabled={!ok || busy} onClick={erase}
                  className="lobby-btn px-4 text-sm" style={{ minHeight: 36, opacity: ok ? 1 : 0.5 }}>
                  {busy ? 'Deleting…' : signedIn ? 'Delete account' : 'Erase this device'}
                </button>
                <button type="button" onClick={() => { setConfirm(false); setTyped(''); }} className="lobby-btn-outline px-4 text-sm" style={{ minHeight: 36 }}>Cancel</button>
              </div>
              {error && <p role="alert" data-testid="data-delete-error" className="text-xs" style={{ color: '#fca5a5' }}>{error}</p>}
            </div>
          )}
        </section>
        <p className="text-xs" style={{ color: 'var(--lobby-muted)' }}>
          <a {...pageLinkProps('privacy')} onClick={(e) => { pageLinkProps('privacy').onClick(e); onClose(); }} className="underline">Privacy policy</a>
          {' · '}
          <a {...pageLinkProps('terms')} onClick={(e) => { pageLinkProps('terms').onClick(e); onClose(); }} className="underline">Terms</a>
        </p>
      </div>
    </Sheet>
  );
}
