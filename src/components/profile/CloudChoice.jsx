// Pop-up when this device and the cloud save both have progress (first
// sign-in on a device), or another device saved newer progress. The player
// keeps one; chips can't be added together without making chips out of nothing.
import { useEffect, useState } from 'react';
import { onCloudState, resolveChoice } from '../../platform/cloudSync';
import useDialogFocus from '../shared/useDialogFocus';

function Side({ title, s, testId }) {
  return (
    <div data-testid={testId} style={{ background: '#111115', borderRadius: 10, padding: '10px 12px' }}>
      <div style={{ fontSize: 11, color: '#888', textTransform: 'uppercase', letterSpacing: '0.1em', marginBottom: 4 }}>{title}</div>
      <div style={{ fontSize: 18, fontWeight: 800, color: '#fff', fontVariantNumeric: 'tabular-nums' }}>
        ${s.chips.toLocaleString()}
      </div>
      <div style={{ fontSize: 12, color: '#aaa' }}>
        {s.hands.toLocaleString()} {s.hands === 1 ? 'hand' : 'hands'} played
      </div>
    </div>
  );
}

export default function CloudChoice() {
  const [cloud, setCloud] = useState(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => onCloudState(setCloud), []);
  const shown = !!(cloud && cloud.choice && ['choose', 'newer'].includes(cloud.status));
  const dialogRef = useDialogFocus(shown);
  if (!shown) return null;

  const newer = cloud.status === 'newer';
  const pick = async (which) => { setBusy(true); await resolveChoice(which); setBusy(false); };

  return (
    <div ref={dialogRef} role="dialog" aria-modal="true" aria-labelledby="cloud-choice-title" data-testid="cloud-choice"
      style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.7)', zIndex: 400, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }}>
      <div style={{ width: '100%', maxWidth: 360, background: '#1a1a1f', border: '1px solid #2a2a32', borderRadius: 14, padding: 18 }}>
        <h2 id="cloud-choice-title" style={{ fontSize: 17, fontWeight: 800, color: '#fff', margin: '0 0 6px' }}>
          {newer ? 'Another device saved newer progress' : 'Which progress do you keep?'}
        </h2>
        <p style={{ fontSize: 13, color: '#aaa', margin: '0 0 12px', lineHeight: 1.45 }}>
          {newer
            ? 'Load the newer save, or keep what this device has and replace the cloud copy.'
            : 'This device and your cloud save both have progress. The one you keep replaces the other.'}
        </p>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, marginBottom: 14 }}>
          <Side title="Cloud save" s={cloud.choice.cloud} testId="cloud-choice-cloud" />
          <Side title="This device" s={cloud.choice.local} testId="cloud-choice-device" />
        </div>
        {cloud.choice.error && (
          <p data-testid="cloud-choice-error" role="alert" style={{ fontSize: 12, color: '#e0a050', margin: '0 0 10px', lineHeight: 1.4 }}>
            Couldn{'\u2019'}t reach the cloud, so nothing was saved yet. Try again.
          </p>
        )}
        <div style={{ display: 'grid', gap: 8 }}>
          <button data-testid="cloud-keep-cloud" disabled={busy} onClick={() => pick('cloud')}
            style={{ padding: '10px', borderRadius: 10, border: 'none', background: '#f0a500', color: '#1a1205', fontWeight: 800, fontSize: 14, cursor: 'pointer' }}>
            {newer ? 'Load the newer save' : 'Keep the cloud save'}
          </button>
          <button data-testid="cloud-keep-device" disabled={busy} onClick={() => pick('device')}
            style={{ padding: '10px', borderRadius: 10, border: '1px solid rgba(255,255,255,0.15)', background: 'transparent', color: '#ddd', fontWeight: 700, fontSize: 14, cursor: 'pointer' }}>
            Keep this device's
          </button>
        </div>
      </div>
    </div>
  );
}
