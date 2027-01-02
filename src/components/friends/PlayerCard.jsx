// The card that opens when you tap another person's seat at a Friends table:
// their avatar with the frame and table item they wear, name, title and stack.
// Tap outside the card (or Escape) to close.
//
// For another person (not you, not a bot) it also has the chat safety the app
// stores ask for (APP_READINESS.md blocker 3):
//   - Hide this player's messages: their chat lines and bubbles leave your screen
//     only, kept on this device for this table (FriendsTable: storage loadHiddenChat).
//   - Report this player: after one more tap, the server stores a report with the
//     recent chat (engine/friendServer.js op 'report'). Nobody at the table is told.
import { useEffect, useState } from 'react';
import useBackClose from '../shared/useBackClose';
import { SeatAvatar } from '../shared/PlayerAvatars';
import { TitleTag } from '../shared/Cosmetics';
import { itemById, titleOf } from '../../engine/cosmetics';
import { fmtChips } from '../../engine/friendTable.js';

export default function PlayerCard({ seat, onClose, canModerate = false, hidden = false, onToggleHide = null, onReport = null }) {
  useBackClose(onClose);
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);
  // Report: 'idle' → 'confirm' → 'sending' → 'done' (msg says how it went).
  const [report, setReport] = useState({ step: 'idle', msg: '', ok: false });
  const look = seat.look || {};
  const extras = ['frame', 'table'].map(k => itemById(look[k])?.name).filter(Boolean);
  const stop = (e) => e.stopPropagation();
  const sendReport = async () => {
    setReport({ step: 'sending', msg: '', ok: false });
    let res;
    try { res = await onReport?.(); } catch { res = null; }
    setReport({ step: 'done', ok: !!res?.ok, msg: res?.msg || 'Could not send the report. Try again later.' });
  };
  const btn = 'w-full rounded-full px-3 py-2 text-sm font-semibold border';
  return (
    <div data-testid="friends-player-card" role="dialog" aria-modal="true" aria-label={`${seat.name}'s card`}
      className="fixed inset-0 z-[300] flex items-center justify-center px-6" style={{ background: 'rgba(0,0,0,0.55)' }} onClick={onClose}>
      <div className="rounded-2xl border px-5 py-4 w-full max-w-xs" onClick={canModerate ? stop : undefined}
        style={{ background: 'linear-gradient(160deg, #1d6b40, #0e3d25)', borderColor: 'rgba(255,255,255,0.12)' }}>
        <div className="flex items-center gap-4">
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
        {canModerate && (
          <div className="mt-4 space-y-2">
            <button type="button" data-testid="friends-hide-player" aria-pressed={hidden} onClick={onToggleHide || undefined}
              className={btn} style={{ color: '#e5e7eb', borderColor: 'rgba(255,255,255,0.25)', background: 'rgba(0,0,0,0.2)' }}>
              {hidden ? 'Show this player\u2019s messages' : 'Hide this player\u2019s messages'}
            </button>
            {hidden && <p className="text-[11px] text-gray-300" data-testid="friends-hide-note">Their messages are hidden on this screen only.</p>}
            {report.step === 'idle' && (
              <button type="button" data-testid="friends-report-player" onClick={() => setReport({ step: 'confirm', msg: '', ok: false })}
                className={btn} style={{ color: '#fca5a5', borderColor: 'rgba(252,165,165,0.45)', background: 'rgba(0,0,0,0.2)' }}>
                Report this player
              </button>
            )}
            {report.step === 'confirm' && (
              <div className="space-y-2" data-testid="friends-report-confirm">
                <p className="text-xs text-gray-200">Send a report about {seat.name}? The last 20 chat messages go with it. Nobody at the table is told.</p>
                <div className="flex gap-2">
                  <button type="button" data-testid="friends-report-send" onClick={sendReport}
                    className="flex-1 rounded-full px-3 py-2 text-sm font-bold" style={{ background: '#e0312b', color: '#fff' }}>Send report</button>
                  <button type="button" data-testid="friends-report-cancel" onClick={() => setReport({ step: 'idle', msg: '', ok: false })}
                    className="flex-1 rounded-full px-3 py-2 text-sm font-semibold border" style={{ color: '#e5e7eb', borderColor: 'rgba(255,255,255,0.25)' }}>Cancel</button>
                </div>
              </div>
            )}
            {report.step === 'sending' && <p className="text-xs text-gray-200" role="status">Sending the report…</p>}
            {report.step === 'done' && (
              <p data-testid="friends-report-result" data-ok={report.ok ? '1' : '0'} role="status" className="text-xs"
                style={{ color: report.ok ? '#bbf7d0' : '#fca5a5' }}>{report.msg}</p>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
