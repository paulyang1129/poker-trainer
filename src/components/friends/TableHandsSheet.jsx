// Table hands at a Friends table (engine/friendHands.js): who's up and down, and
// the last 30 hands with Copy and Review this hand. The table keeps no history,
// so this is what this tab saw since you opened the table.
import { useState } from 'react';
import Sheet from '../shared/Sheet';
import Card from '../shared/Card';
import CopyHandButton from '../shared/CopyHandButton';
import useMoney from '../shared/useMoney';
import { friendLedger, friendToRecord } from '../../engine/friendHands';
import { handText } from '../../engine/handText';
import { handToSpot } from '../../engine/handToSpot';
import { sendToReview } from '../../ui/reviewHandoff';
import HandReplayer from '../botpractice/HandReplayer';
import useBackClose from '../shared/useBackClose';

function Net({ n }) {
  const fmt = useMoney();
  const color = n > 0 ? 'var(--lobby-green)' : n < 0 ? 'var(--lobby-red-soft)' : 'var(--lobby-muted)';
  return <span className="tabular-nums font-semibold" style={{ color }}>{n > 0 ? '+' : ''}{fmt(n)}</span>;
}

function HandRow({ rec, onReview, onReplay }) {
  const [open, setOpen] = useState(false);
  const record = friendToRecord(rec);
  const setup = rec.myHole ? handToSpot(record) : null;
  const mine = rec.seats.find(s => s.me);
  const win = rec.winners.map(w => `${w.seat === rec.mySeat ? 'You' : w.name}${w.handName ? ` (${w.handName})` : ''}`).join(', ');
  return (
    <li data-testid="table-hand" data-num={rec.num} className="py-2.5" style={{ borderTop: '1px solid var(--lobby-line)' }}>
      <button type="button" onClick={() => setOpen(o => !o)} aria-expanded={open} className="w-full flex items-center gap-3 text-left" style={{ minHeight: 44 }}>
        <span className="text-[12px] w-14 shrink-0" style={{ color: 'var(--lobby-muted)' }}>Hand {rec.num}</span>
        <span className="flex gap-0.5 shrink-0">
          {rec.myHole ? rec.myHole.map((c, i) => <Card key={i} card={c} size="sm" />) : <span className="text-[12px]" style={{ color: 'var(--lobby-muted)' }}>Watching</span>}
        </span>
        <span className="flex-1 min-w-0 text-[13px] text-gray-200 truncate">{win ? `Won by ${win}` : 'No winner'}</span>
        {mine && <Net n={mine.net} />}
      </button>
      {open && (
        <div className="mt-2 space-y-2">
          {rec.board.length > 0 && (
            <div className="flex gap-1 items-center">
              <span className="text-[11px] mr-1" style={{ color: 'var(--lobby-muted)' }}>Board</span>
              {rec.board.map((c, i) => <Card key={i} card={c} size="sm" />)}
            </div>
          )}
          <pre data-testid="table-hand-text" className="whitespace-pre-wrap text-[12px] text-gray-300 font-sans">{handText(record)}</pre>
          <button type="button" data-testid="table-hand-replay" onClick={() => onReplay(record)} className="lobby-btn-outline w-full text-sm" style={{ minHeight: 40 }}>
            Replay this hand
          </button>
          <div className="grid grid-cols-2 gap-2">
            <CopyHandButton getText={() => handText(record)} testId="table-hand-copy" label="Copy as text" />
            {setup ? (
              <button type="button" data-testid="table-hand-review" onClick={() => onReview(setup)} className="lobby-btn px-3 text-sm" style={{ minHeight: 40 }}>
                Review this hand
              </button>
            ) : (
              <span className="text-[11px] self-center" style={{ color: 'var(--lobby-muted)' }}>
                {rec.myHole ? 'This hand can’t open in Review.' : 'You watched this hand, so there are no cards of yours to review.'}
              </span>
            )}
          </div>
        </div>
      )}
    </li>
  );
}

export default function TableHandsSheet({ hands, onClose }) {
  const [tab, setTab] = useState('ledger');
  // The hand being replayed (a hand-history record, friendToRecord), step by step like Bots history.
  const [replay, setReplay] = useState(null);
  useBackClose(() => setReplay(null), !!replay);
  const rows = friendLedger(hands);
  const review = (setup) => { onClose(); sendToReview(setup); };
  return (
    <Sheet title="Table hands" testId="table-hands" onClose={onClose} wide>
      {replay ? (
        <div data-testid="table-hand-replayer">
          <HandReplayer record={replay} onExit={() => setReplay(null)} />
        </div>
      ) : (<>
      <div role="tablist" aria-label="Table hands" className="flex gap-2 mb-3">
        {[['ledger', 'Ledger'], ['hands', `Hands (${hands.length})`]].map(([id, label]) => (
          <button key={id} role="tab" aria-selected={tab === id} data-testid={`table-hands-tab-${id}`} onClick={() => setTab(id)}
            className={tab === id ? 'lobby-btn px-4 text-sm' : 'lobby-btn-outline px-4 text-sm'} style={{ minHeight: 36 }}>{label}</button>
        ))}
      </div>
      <p className="text-[12px] mb-2" style={{ color: 'var(--lobby-muted)' }}>
        From the hands this screen saw since you opened the table{hands.length >= 30 ? ' (the last 30)' : ''}.
      </p>
      {hands.length === 0 && <p data-testid="table-hands-empty" className="text-sm text-gray-300">No hands finished yet.</p>}
      {tab === 'ledger' && rows.length > 0 && (
        <table data-testid="table-ledger" className="w-full text-sm">
          <thead><tr className="text-[11px]" style={{ color: 'var(--lobby-muted)' }}>
            <th className="text-left font-medium py-1">Player</th><th className="text-right font-medium">Hands</th><th className="text-right font-medium">Up or down</th>
          </tr></thead>
          <tbody>
            {rows.map(r => (
              <tr key={r.name} data-testid="ledger-row" data-name={r.name} style={{ borderTop: '1px solid var(--lobby-line)' }}>
                <td className="py-2 text-gray-200">{r.name}{r.me ? ' (you)' : ''}</td>
                <td className="text-right tabular-nums text-gray-300">{r.hands}</td>
                <td className="text-right"><Net n={r.net} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {tab === 'hands' && hands.length > 0 && (
        <ul data-testid="table-hands-list">
          {[...hands].reverse().map(rec => <HandRow key={rec.num} rec={rec} onReview={review} onReplay={setReplay} />)}
        </ul>
      )}
      </>)}
    </Sheet>
  );
}
