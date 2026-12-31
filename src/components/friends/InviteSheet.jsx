// Invite friends (the table bar's Invite button): the table's link with a
// QR code to scan across the table, Copy link, Share on phones, and the code.
// The share text says the blinds and starting stack.
import { useMemo, useState } from 'react';
import Sheet from '../shared/Sheet';
import { qrMatrix } from '../../engine/qrCode';
import { fmtChips } from '../../engine/friendTable';

export function QrCode({ text, size = 200 }) {
  const m = useMemo(() => qrMatrix(text), [text]);
  if (!m) return null;
  const n = m.length + 8; // 4 modules of quiet zone each side
  let d = '';
  m.forEach((row, y) => row.forEach((on, x) => { if (on) d += `M${x + 4},${y + 4}h1v1h-1z`; }));
  return (
    <svg data-testid="friends-qr" viewBox={`0 0 ${n} ${n}`} width={size} height={size} role="img" aria-label="QR code for the invite link"
      shapeRendering="crispEdges" style={{ background: '#fff', borderRadius: 8 }}>
      <path d={d} fill="#000" />
    </svg>
  );
}

export function inviteText(code, settings) {
  const s = settings || {};
  const blinds = s.smallBlind && s.bigBlind ? ` Blinds ${fmtChips(s.smallBlind)}/${fmtChips(s.bigBlind)}` : '';
  const stack = s.startingStack ? `, starting stack ${fmtChips(s.startingStack)}` : '';
  return `Join my poker table ${code} (play chips).${blinds}${stack}.`;
}

export default function InviteSheet({ code, link, settings, onClose }) {
  const [copied, setCopied] = useState('');
  const text = inviteText(code, settings);
  const canShare = typeof navigator !== 'undefined' && !!navigator.share;
  const copy = async (what, value) => {
    try { await navigator.clipboard.writeText(value); setCopied(what); setTimeout(() => setCopied(''), 2000); } catch { setCopied('fail'); }
  };
  return (
    <Sheet label="Invite friends" testId="friends-invite-sheet" onClose={onClose}>
      <div className="flex flex-col items-center gap-3 text-center">
        <QrCode text={link} />
        <p className="text-xs" style={{ color: 'var(--lobby-muted)' }}>Friends nearby can scan this with their phone camera.</p>
        <p className="text-sm text-gray-200">{text}</p>
        <p className="text-2xl font-extrabold tracking-[0.3em] text-white" data-testid="friends-invite-code">{code}</p>
        <div className="flex gap-2 flex-wrap justify-center">
          <button type="button" data-testid="friends-invite-copy" className="lobby-btn px-4 text-sm" style={{ minHeight: 38 }}
            onClick={() => copy('link', link)}>
            {copied === 'link' ? 'Link copied' : 'Copy link'}
          </button>
          {canShare && (
            <button type="button" data-testid="friends-invite-share" className="lobby-btn-outline px-4 text-sm" style={{ minHeight: 38 }}
              onClick={() => navigator.share({ title: 'Poker with friends', text, url: link }).catch(() => {})}>
              Share
            </button>
          )}
          <button type="button" data-testid="friends-invite-copy-code" className="lobby-btn-outline px-4 text-sm" style={{ minHeight: 38 }}
            onClick={() => copy('code', code)}>
            {copied === 'code' ? 'Code copied' : 'Copy code'}
          </button>
        </div>
        {copied === 'fail' && <p className="text-xs" style={{ color: '#fca5a5' }}>Couldn't copy. The code is {code}.</p>}
        <p className="text-[11px] break-all" style={{ color: 'var(--lobby-muted)' }} data-testid="friends-invite-link">{link}</p>
      </div>
    </Sheet>
  );
}
