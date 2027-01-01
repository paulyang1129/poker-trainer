// The card that opens when you tap another person's seat at a Friends table:
// their avatar with the frame and table item they wear, name, title and stack.
// Tap anywhere (or Escape) to close.
import { useEffect } from 'react';
import useBackClose from '../shared/useBackClose';
import { SeatAvatar } from '../shared/PlayerAvatars';
import { TitleTag } from '../shared/Cosmetics';
import { itemById, titleOf } from '../../engine/cosmetics';
import { fmtChips } from '../../engine/friendTable.js';

export default function PlayerCard({ seat, onClose }) {
  useBackClose(onClose);
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);
  const look = seat.look || {};
  const extras = ['frame', 'table'].map(k => itemById(look[k])?.name).filter(Boolean);
  return (
    <div data-testid="friends-player-card" role="dialog" aria-modal="true" aria-label={`${seat.name}'s card`}
      className="fixed inset-0 z-[300] flex items-center justify-center px-6" style={{ background: 'rgba(0,0,0,0.55)' }} onClick={onClose}>
      <div className="rounded-2xl border px-5 py-4 flex items-center gap-4 w-full max-w-xs"
        style={{ background: 'linear-gradient(160deg, #1d6b40, #0e3d25)', borderColor: 'rgba(255,255,255,0.12)' }}>
        <div style={{ paddingLeft: look.table ? 18 : 0 }}>
          <SeatAvatar avatarId={seat.avatar} size={56} look={look} />
        </div>
        <div className="min-w-0">
          <p className="text-base font-bold text-white truncate">{seat.name}</p>
          {titleOf(look) && <TitleTag title={titleOf(look)} size={11} testId="friends-player-title" />}
          <p className="text-xs font-bold tabular-nums mt-1" style={{ color: '#f5c518' }}>{fmtChips(seat.chips)} chips</p>
          {extras.length > 0 && <p className="text-[11px] text-gray-300 mt-0.5">{extras.join(' · ')}</p>}
        </div>
      </div>
    </div>
  );
}
