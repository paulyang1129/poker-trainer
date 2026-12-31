import { useState, useRef, useEffect } from 'react';
import { GradeBadge, GradeAdvice } from './gradeView';
import HandReplayer from './HandReplayer';
import Card from '../shared/Card';
import { loadHandHistory, clearHandHistory, loadResume, saveResume } from '../../platform/storage';
import { resumeOn } from '../../ui/automation';
import { fmt } from '../../engine/constants';
import { bigHandKind, netInBigBlinds, BIG_HAND_BB } from '../../engine/handHistory';
import { handToSpot } from '../../engine/handToSpot';
import { sendToReview } from '../../ui/reviewHandoff';
import CopyHandButton from '../shared/CopyHandButton';
import { handText } from '../../engine/handText';
import useBackClose from '../shared/useBackClose';

// ─── Helpers ─────────────────────────────────────────────────────────────────

// Look of a big win / big loss: tinted row, coloured edge, small tag.
const BIG_STYLE = {
  win:  { label: 'Big win',  color: '#34d399', edge: '#10b981', tint: 'rgba(16,185,129,0.10)', tagBg: 'rgba(16,185,129,0.18)' },
  loss: { label: 'Big loss', color: '#f87171', edge: '#ef4444', tint: 'rgba(239,68,68,0.10)',  tagBg: 'rgba(239,68,68,0.18)' },
};

function safeBigKind(record) {
  try { return bigHandKind(record); } catch { return null; }
}

// "Big win · +32 BB" tag shown on big hands in the list and the detail header.
function BigHandTag({ record, kind }) {
  const s = BIG_STYLE[kind];
  if (!s) return null;
  const bbs = Math.round(netInBigBlinds(record));
  return (
    <span
      data-testid="big-hand-tag"
      data-kind={kind}
      className="inline-flex items-center text-[10px] font-bold uppercase tracking-wide px-1.5 py-0.5 rounded shrink-0"
      style={{ color: s.color, background: s.tagBg }}
    >
      {s.label} · {bbs > 0 ? '+' : ''}{bbs} BB
    </span>
  );
}

function getBotName(record, actorId) {
  const bot = record?.startingStacks?.bots?.find(b => String(b.id) === actorId);
  return bot?.name ?? `Bot ${actorId}`;
}

// `to` is the seat's total on this street after the action, so a raise reads
// "raises to $6,000" and a shove "goes all in for $20,000", as in the replayer
// (engine/handReplay.js actionWords): the amount in the record is only the chips
// added, so a big blind's shove read "all-in ($19,000)".
function actionText(entry, record, to) {
  const isPlayer = entry.actor === 'player';
  const name = isPlayer ? 'You' : getBotName(record, entry.actor);
  const { action, amount } = entry;
  switch (action) {
    case 'blind':  return `${name} post${isPlayer ? '' : 's'} ${fmt(amount)}`;
    case 'ante':   return `${name} post${isPlayer ? '' : 's'} an ante of ${fmt(amount)}`;
    case 'fold':   return `${name} fold${isPlayer ? '' : 's'}`;
    case 'check':  return `${name} check${isPlayer ? '' : 's'}`;
    case 'call':   return `${name} call${isPlayer ? '' : 's'} ${fmt(amount)}`;
    case 'bet':    return `${name} bet${isPlayer ? '' : 's'} ${fmt(amount)}`;
    case 'raise':  return `${name} raise${isPlayer ? '' : 's'} to ${fmt(to ?? amount)}`;
    case 'all-in': return `${name} ${isPlayer ? 'go' : 'goes'} all in for ${fmt(to ?? amount)}`;
    default:       return `${name} ${action}`;
  }
}

// New community cards introduced on each street
function streetNewCards(board, street) {
  if (!board?.length) return [];
  if (street === 'flop')  return board.slice(0, 3);
  if (street === 'turn')  return board.length >= 4 ? [board[3]] : [];
  if (street === 'river') return board.length >= 5 ? [board[4]] : [];
  return [];
}

// Grade dot: worst verdict across all graded player decisions in this hand
function handGradeInfo(record) {
  const graded = record?.actions?.filter(a => a.actor === 'player' && a.grade) ?? [];
  if (!graded.length) return null;
  if (graded.some(a => a.grade.verdict === 'mistake'))     return { color: '#ef4444', label: 'Mistake' };
  if (graded.some(a => a.grade.verdict === 'slightly-off')) return { color: '#f0a500', label: 'Slightly off' };
  return { color: '#10b981', label: 'Optimal' };
}

// ─── Detail view ──────────────────────────────────────────────────────────────

const STREETS_ORDER = ['preflop', 'flop', 'turn', 'river'];
const STREET_LABEL_MAP = { preflop: 'PREFLOP', flop: 'FLOP', turn: 'TURN', river: 'RIVER' };

function DetailView({ record, onBack, onReplay, onReview }) {
  const board = record.board || [];
  const playerFolded = record.actions?.some(a => a.actor === 'player' && a.action === 'fold');
  // A hand where everyone else folded never reached a showdown — label it "Result".
  const allFolded    = /all folded/i.test(record.result?.message || '');
  const atShowdown   = !playerFolded && !allFolded && (record.result?.won !== undefined);
  const net          = record.result?.playerNet ?? 0;
  const bigKind      = safeBigKind(record);
  // The same hand set up in Review a hand (null when it can't be).
  let reviewSetup = null;
  try { reviewSetup = handToSpot(record); } catch { reviewSetup = null; }

  return (
    <div className="flex flex-col h-full" data-testid="history-detail">
      {/* Header */}
      <div
        className="flex items-center gap-3 px-4 py-3 border-b border-white/10 shrink-0"
        style={bigKind ? { background: BIG_STYLE[bigKind].tint, boxShadow: `inset 3px 0 0 ${BIG_STYLE[bigKind].edge}` } : undefined}
      >
        <button
          onClick={onBack}
          data-testid="history-back-btn"
          className="text-gray-400 hover:text-white transition-colors text-sm"
        >
          ← Back
        </button>
        <span className="text-white font-bold">Hand #{record.handNum}</span>
        {bigKind && <BigHandTag record={record} kind={bigKind} />}
        <span className="text-[10px] text-gray-500 ml-auto">{record.playerPosition}</span>
      </div>

      {/* Step through the hand street by street, with the advice at each decision */}
      <div className="px-4 pt-3 shrink-0">
        <button
          type="button"
          onClick={onReplay}
          data-testid="history-replay-btn"
          className="w-full h-11 rounded-xl text-sm font-semibold bg-amber-500 text-gray-950 hover:bg-amber-400 transition-colors"
        >
          ▶ Replay this hand
        </button>
        {onReview && reviewSetup && (
          <button
            type="button"
            onClick={() => onReview(reviewSetup)}
            data-testid="history-review-btn"
            className="mt-2 w-full h-10 rounded-xl text-sm font-semibold text-white bg-white/10 hover:bg-white/15 transition-colors"
          >
            Review this hand: the right move at each decision
          </button>
        )}
        <div className="mt-2">
          <CopyHandButton getText={() => handText(record)} testId="history-copy-btn"
            className="w-full h-10 rounded-xl text-sm font-semibold text-white bg-white/10 hover:bg-white/15 transition-colors" />
        </div>
      </div>

      {/* Scrollable content */}
      <div className="flex-1 overflow-y-auto p-4 space-y-5 pb-8">

        {/* Street-by-street action log */}
        {STREETS_ORDER.map(street => {
          const acts = (record.actions || []).filter(a => a.street === street);
          if (!acts.length) return null;
          // Each seat's running total on this street, for "raises to".
          const streetTotals = {};
          const totalsAfter = acts.map(a => {
            // An ante goes into the pot, not toward a bet.
            if (a.action !== 'ante') streetTotals[a.actor] = (streetTotals[a.actor] || 0) + Math.max(0, a.amount || 0);
            return streetTotals[a.actor];
          });
          const newCards = streetNewCards(board, street);
          return (
            <div key={street}>
              {/* Street header: label + new community cards */}
              <div className="flex items-center gap-2 mb-2">
                <span className="text-[10px] font-bold uppercase tracking-widest text-gray-500">
                  {STREET_LABEL_MAP[street]}
                </span>
                {newCards.map((c, i) => (
                  <Card key={i} card={c} size="sm" />
                ))}
              </div>

              {/* Action entries */}
              <div className="space-y-1.5 pl-1">
                {acts.map((entry, i) => {
                  const isPlayerAct = entry.actor === 'player';
                  const text = actionText(entry, record, totalsAfter[i]);
                  const showGrade = isPlayerAct && entry.grade && entry.action !== 'blind';
                  return (
                    <div
                      key={i}
                      data-testid="history-detail-action"
                      className="flex items-center gap-2 flex-wrap"
                    >
                      <span className={`text-sm ${isPlayerAct ? 'text-white font-medium' : 'text-gray-400'}`}>
                        {text}
                      </span>
                      {showGrade && <GradeBadge grade={entry.grade} />}
                      {showGrade && <GradeAdvice entry={entry} />}
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })}

        {/* Chip movement for every seat (hands saved before this was added have none) */}
        {record.players?.length > 0 && (
          <div data-testid="history-chip-flows" className="border-t border-white/10 pt-4">
            <p className="text-[10px] uppercase tracking-widest text-gray-500 mb-2">Chips</p>
            <table className="w-full text-xs tabular-nums">
              <thead>
                <tr className="text-[10px] text-gray-500 text-right">
                  <th className="text-left font-normal pb-1">Seat</th>
                  <th className="font-normal pb-1">Start</th>
                  <th className="font-normal pb-1">Put in</th>
                  <th className="font-normal pb-1">Got back</th>
                  <th className="font-normal pb-1">Net</th>
                </tr>
              </thead>
              <tbody>
                {record.players.map(p => (
                  <tr key={p.id} data-testid="history-chip-row" className="text-right border-t border-white/5">
                    <td className={`text-left py-1.5 ${p.id === 'player' ? 'text-white font-semibold' : 'text-gray-300'}`}>
                      {p.name}
                      {p.position && <span className="text-[10px] text-gray-500"> · {p.position}</span>}
                      {p.foldedOn && <span className="block text-[10px] text-gray-500">folded {p.foldedOn === 'preflop' ? 'preflop' : `on the ${p.foldedOn}`}</span>}
                      {!p.foldedOn && p.allIn && <span className="block text-[10px] text-amber-500">all in</span>}
                    </td>
                    <td className="text-gray-400">{fmt(p.start)}</td>
                    <td className="text-gray-300">{p.putIn ? fmt(p.putIn) : '—'}</td>
                    <td className="text-gray-300">{p.got ? fmt(p.got) : '—'}</td>
                    <td className="font-bold" style={{ color: p.net > 0 ? '#10b981' : p.net < 0 ? '#ef4444' : '#9ca3af' }}>
                      {p.net > 0 ? '+' : ''}{fmt(p.net)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="text-[10px] text-gray-500 mt-2">Got back counts pots won and any bet nobody called.</p>
          </div>
        )}

        {/* Showdown / Result section */}
        <div className="border-t border-white/10 pt-4 space-y-3">
          <p className="text-[10px] uppercase tracking-widest text-gray-500">
            {atShowdown ? 'Showdown' : 'Result'}
          </p>

          {/* Player hole cards */}
          {record.playerHoleCards?.length > 0 && (
            <div className="flex items-center gap-2 flex-wrap">
              <div className="flex gap-1">
                {record.playerHoleCards.map((c, i) => (
                  <Card key={i} card={c} size="sm" />
                ))}
              </div>
              {record.result?.handName && (
                <span className="text-sm text-white font-medium">{record.result.handName}</span>
              )}
              <span className="text-[10px] text-gray-500 ml-auto">You</span>
            </div>
          )}

          {/* Bot hole cards — only at showdown (player didn't fold) */}
          {atShowdown && record.startingStacks?.bots?.map(botInfo => {
            const id = String(botInfo.id);
            const cards = record.botHoleCards?.[id];
            const folded = record.actions?.some(a => a.actor === id && a.action === 'fold');
            if (folded) return null;
            return (
              <div key={id} className="flex items-center gap-2 flex-wrap">
                <div className="flex gap-1">
                  {cards
                    ? cards.map((c, i) => <Card key={i} card={c} size="sm" />)
                    : [0, 1].map(i => <Card key={i} faceDown size="sm" />)
                  }
                </div>
                {!cards && <span className="text-xs text-gray-600 italic">mucked</span>}
                <span className="text-[10px] text-gray-500 ml-auto">{botInfo.name}</span>
              </div>
            );
          })}

          {/* Net result line */}
          {record.result && (
            <div className="flex items-center justify-between gap-2 mt-1">
              <span className="text-xs text-gray-400">{record.result.message}</span>
              <span
                className="text-sm font-bold tabular-nums shrink-0"
                style={{ color: net > 0 ? '#10b981' : net < 0 ? '#ef4444' : '#9ca3af' }}
              >
                {net > 0 ? '+' : ''}{fmt(net)}
              </span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

// "Lost to Blake at showdown", "Won, everyone folded", "Folded on the flop"
function resultWords(record) {
  const msg = record.result?.message || '';
  const fold = record.actions?.find(a => a.actor === 'player' && a.action === 'fold');
  const onStreet = st => (st === 'preflop' ? 'preflop' : `on the ${st}`);
  // Standing up mid-hand is saved as a fold with its own message.
  if (/^You left/i.test(msg)) return `Left mid-hand ${onStreet(fold?.street ?? 'preflop')}`;
  if (fold && /^You folded and left/i.test(msg)) return `Folded ${onStreet(fold.street)}, then left`;
  if (fold) return `Folded ${onStreet(fold.street)}`;
  if (/all folded/i.test(msg)) return 'Won, everyone folded';
  // "You win!" first: the bots' pattern below ("Alex wins!", "Alex and Blake win!")
  // also matches it, and read your own win as "Lost to You".
  if (/^You win/i.test(msg)) return `Won at showdown${record.result?.handName ? ` · ${record.result.handName}` : ''}`;
  const m = msg.match(/^(.+?) wins?!/);
  if (m) return `Lost to ${m[1]} at showdown`;
  if (/split/i.test(msg)) return 'Split pot';
  return msg;
}

// ─── List row ─────────────────────────────────────────────────────────────────

function HandRow({ record, onClick, isError }) {
  if (isError) {
    return (
      <div
        data-testid="history-error-row"
        className="w-full px-4 py-3 border-b border-white/5 flex items-center gap-2 text-xs text-gray-600 italic"
      >
        <span className="text-amber-700">⚠</span> Couldn't load this hand
      </div>
    );
  }

  const net       = record.result?.playerNet ?? 0;
  const gradeInfo = handGradeInfo(record);
  const bigKind   = safeBigKind(record);
  const big       = bigKind ? BIG_STYLE[bigKind] : null;
  const ts        = record.timestamp
    ? new Date(record.timestamp).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
    : '';

  return (
    <button
      data-testid="history-row"
      data-big={bigKind || undefined}
      onClick={onClick}
      className="w-full text-left px-4 py-3 border-b border-white/5 flex items-center gap-3
        hover:bg-white/5 active:bg-white/8 transition-colors"
      style={big ? { background: big.tint, boxShadow: `inset 4px 0 0 ${big.edge}` } : undefined}
    >
      {/* Hand number + date */}
      <div className="shrink-0 w-10">
        <div className="text-[10px] font-bold text-gray-500 tabular-nums">#{record.handNum}</div>
        {ts && <div className="text-[9px] text-gray-700 mt-0.5">{ts}</div>}
      </div>

      {/* Hole cards */}
      <div className="flex gap-0.5 shrink-0">
        {(record.playerHoleCards ?? []).slice(0, 2).map((c, i) => (
          <Card key={i} card={c} size="sm" />
        ))}
      </div>

      {/* Result in words */}
      <div className="min-w-0 flex-1">
        <div className="text-xs text-gray-400 truncate" data-testid="history-row-result">
          {resultWords(record)}
        </div>
        {bigKind && <div className="mt-1"><BigHandTag record={record} kind={bigKind} /></div>}
      </div>

      {/* Net result (larger on big hands) */}
      <div
        className={`ml-auto font-bold tabular-nums shrink-0 ${big ? 'text-base' : 'text-sm'}`}
        style={{ color: big ? big.color : net > 0 ? '#10b981' : net < 0 ? '#ef4444' : '#9ca3af' }}
      >
        {net > 0 ? '+' : ''}{fmt(net)}
      </div>

      {/* Grade dot */}
      {gradeInfo && (
        <div
          data-testid="grade-dot"
          className="w-2 h-2 rounded-full shrink-0"
          style={{ background: gradeInfo.color }}
          title={gradeInfo.label}
        />
      )}

      {/* Chevron */}
      <span className="text-gray-700 text-xs shrink-0">›</span>
    </button>
  );
}

// Records come newest first. Hand numbers restart at 1 each time you sit down,
// so a hand #1 closes a session (reading newest to oldest).
function groupSessions(records) {
  const groups = [];
  let cur = null;
  records.forEach(rec => {
    if (!cur) { cur = { records: [] }; groups.push(cur); }
    cur.records.push(rec);
    if (!rec || typeof rec !== 'object' || rec.handNum === 1) cur = null;
  });
  groups.forEach(g => {
    const first = g.records[g.records.length - 1];
    const ts = first?.timestamp;
    g.label = ts
      ? new Date(ts).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })
      : 'Session';
  });
  return groups;
}

// ─── Panel ────────────────────────────────────────────────────────────────────

export default function HandHistoryPanel({ open, onClose }) {
  const [records,      setRecords]      = useState(null); // null = loading
  const [detailRecord, setDetailRecord] = useState(null);
  const [scrollPos,    setScrollPos]    = useState(0);
  const [confirmClear, setConfirmClear] = useState(false);
  const [mistakesOnly, setMistakesOnly] = useState(false);
  const [bigOnly,      setBigOnly]      = useState(false);
  const [replaying,    setReplaying]    = useState(false);
  const listRef = useRef(null);
  // The hand you had open (and whether it was replaying) and the filters come
  // back after a reload, found again by the hand's time and number.
  const [note0] = useState(() => (resumeOn() ? loadResume('hand-history') : null));
  const reopenRef = useRef(note0);
  useEffect(() => { if (note0) { setMistakesOnly(!!note0.mistakesOnly); setBigOnly(!!note0.bigOnly); } }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!open) return;
    saveResume('hand-history', {
      mistakesOnly, bigOnly, replaying,
      detail: detailRecord ? { ts: detailRecord.timestamp ?? null, n: detailRecord.handNum ?? null } : null,
    });
  }, [open, detailRecord, replaying, mistakesOnly, bigOnly]);
  useEffect(() => {
    const r = reopenRef.current;
    if (!open || !records || !r) return;
    reopenRef.current = null;
    const rec = r.detail && records.find(x => (x.timestamp ?? null) === r.detail.ts && (x.handNum ?? null) === r.detail.n);
    if (rec) { setDetailRecord(rec); setReplaying(!!r.replaying); }
  }, [open, records]);

  // Both filters can be on at once (big hands that were also mistakes).
  const keepRow = (r) =>
    (!mistakesOnly || handGradeInfo(r)?.label === 'Mistake') &&
    (!bigOnly || safeBigKind(r) != null);
  const bigCount = records ? records.filter(r => safeBigKind(r) != null).length : 0;

  // Back (like Escape) closes the replay first, then the hand, then the panel.
  useBackClose(onClose, open);
  useBackClose(() => setDetailRecord(null), open && !!detailRecord);
  useBackClose(() => setReplaying(false), open && !!detailRecord && replaying);

  // Escape closes the detail view first, then the panel.
  useEffect(() => {
    if (!open) return;
    const onKey = (e) => {
      if (e.key !== 'Escape') return;
      if (replaying) setReplaying(false);
      else if (detailRecord) setDetailRecord(null);
      else onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, detailRecord, replaying]); // eslint-disable-line react-hooks/exhaustive-deps

  // Load lazily on open; reset detail/confirm on close
  useEffect(() => {
    if (!open) {
      setDetailRecord(null);
      setReplaying(false);
      setConfirmClear(false);
      return;
    }
    try {
      setRecords([...loadHandHistory()].reverse()); // newest first
    } catch {
      setRecords([]);
    }
  }, [open]);

  // Re-read when a new hand is saved while the panel is open.
  // 'poker-history-updated' fires in the same tab (same-tab writes don't trigger 'storage').
  // 'storage' fires in other tabs for free cross-tab refresh.
  useEffect(() => {
    if (!open) return;
    const handler = () => {
      try { setRecords([...loadHandHistory()].reverse()); } catch { /* ignore */ }
    };
    window.addEventListener('poker-history-updated', handler);
    window.addEventListener('storage', handler);
    return () => {
      window.removeEventListener('poker-history-updated', handler);
      window.removeEventListener('storage', handler);
    };
  }, [open]);

  const handleRowClick = (rec) => {
    setScrollPos(listRef.current?.scrollTop ?? 0);
    setDetailRecord(rec);
    setReplaying(false);
  };

  const handleBack = () => {
    setDetailRecord(null);
    requestAnimationFrame(() => {
      if (listRef.current) listRef.current.scrollTop = scrollPos;
    });
  };

  const handleClear = () => {
    clearHandHistory();
    setRecords([]);
    setConfirmClear(false);
  };

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex flex-col justify-end"
      style={{ background: 'rgba(0,0,0,0.7)' }}
      onClick={e => { if (e.target === e.currentTarget) onClose(); }}
    >
      <div
        data-testid="history-panel"
        role="dialog"
        aria-modal="true"
        aria-label="Hand history"
        className="w-full max-w-xl mx-auto bg-gray-950 border-t border-x border-white/10 rounded-t-2xl flex flex-col overflow-hidden"
        style={{ maxHeight: '85vh', animation: 'slide-up 0.22s ease-out forwards' }}
        onClick={e => e.stopPropagation()}
      >
        {detailRecord && replaying ? (
          <HandReplayer record={detailRecord} onExit={() => setReplaying(false)} />
        ) : detailRecord ? (
          <DetailView record={detailRecord} onBack={handleBack} onReplay={() => setReplaying(true)} onReview={(setup) => { onClose(); sendToReview(setup); }} />
        ) : (
          <div className="flex flex-col" style={{ maxHeight: '85vh' }}>
            {/* List header */}
            <div className="flex items-center gap-2 px-4 py-3 border-b border-white/10 shrink-0 min-w-0">
              <span className="text-white font-bold flex-1 min-w-0 truncate">Hand History</span>

              {records?.length > 0 && !confirmClear && (
                <button
                  data-testid="history-clear-btn"
                  onClick={() => setConfirmClear(true)}
                  className="text-[11px] text-gray-600 hover:text-red-400 transition-colors shrink-0"
                >
                  Clear
                </button>
              )}
              {confirmClear && (
                <div className="flex items-center gap-2 shrink-0">
                  <span className="text-[11px] text-gray-400">Clear all?</span>
                  <button
                    data-testid="history-clear-confirm"
                    onClick={handleClear}
                    className="text-[11px] font-bold text-red-400 hover:text-red-300"
                  >
                    Yes
                  </button>
                  <button
                    onClick={() => setConfirmClear(false)}
                    className="text-[11px] text-gray-500"
                  >
                    Cancel
                  </button>
                </div>
              )}

              <button
                onClick={onClose}
                aria-label="Close hand history"
                className="w-11 h-11 -mr-2 flex items-center justify-center rounded-full text-gray-400 hover:text-white hover:bg-white/10 transition-colors text-base leading-none shrink-0"
              >
                ✕
              </button>
            </div>

            {/* Filters */}
            {records?.length > 0 && (
              <div data-testid="history-filters" className="flex items-center gap-2 px-4 py-2 border-b border-white/10 shrink-0">
                <span className="text-[10px] uppercase tracking-widest text-gray-600 mr-1">Show</span>
                <button
                  data-testid="history-mistakes-filter"
                  aria-pressed={mistakesOnly}
                  onClick={() => setMistakesOnly(m => !m)}
                  className="text-[11px] font-semibold px-2.5 rounded-full border transition-colors shrink-0"
                  style={{
                    minHeight: 30,
                    color: mistakesOnly ? '#fecaca' : '#9ca3af',
                    borderColor: mistakesOnly ? 'rgba(239,68,68,0.5)' : 'rgba(255,255,255,0.12)',
                    background: mistakesOnly ? 'rgba(239,68,68,0.12)' : 'transparent',
                  }}
                >
                  Mistakes only
                </button>
                <button
                  data-testid="history-big-filter"
                  aria-pressed={bigOnly}
                  title={`Hands where you won or lost ${BIG_HAND_BB} big blinds or more`}
                  onClick={() => setBigOnly(b => !b)}
                  className="text-[11px] font-semibold px-2.5 rounded-full border transition-colors shrink-0 tabular-nums"
                  style={{
                    minHeight: 30,
                    color: bigOnly ? '#fde68a' : '#9ca3af',
                    borderColor: bigOnly ? 'rgba(245,158,11,0.55)' : 'rgba(255,255,255,0.12)',
                    background: bigOnly ? 'rgba(245,158,11,0.14)' : 'transparent',
                  }}
                >
                  Big hands{bigCount > 0 ? ` ${bigCount}` : ''}
                </button>
              </div>
            )}

            {/* Body */}
            {records === null ? (
              <div className="flex items-center justify-center py-12 text-gray-600 text-sm">
                Loading…
              </div>
            ) : records.length === 0 ? (
              <div
                data-testid="history-empty"
                className="flex flex-col items-center justify-center gap-3 py-12 px-6 text-center"
              >
                <span className="text-4xl">🃏</span>
                <p className="text-gray-400 font-medium">No hands yet</p>
                <p className="text-gray-600 text-sm">Your hand history will appear here after each hand.</p>
              </div>
            ) : (
              <div ref={listRef} className="overflow-y-auto flex-1">
                {groupSessions(records).map((group, gi) => {
                  const rows = (mistakesOnly || bigOnly) ? group.records.filter(keepRow) : group.records;
                  if (rows.length === 0) return null;
                  const net = group.records.reduce((sum, r) => sum + (r?.result?.playerNet ?? 0), 0);
                  return (
                    <section key={gi} aria-label="Session">
                      <div
                        data-testid="history-session"
                        className="sticky top-0 z-10 flex items-center justify-between px-4 py-1.5 text-[10px] uppercase tracking-widest"
                        style={{ background: '#0b0b0e', color: '#9ca3af' }}
                      >
                        <span>{group.label} · {group.records.length} hand{group.records.length === 1 ? '' : 's'}</span>
                        <span className="tabular-nums font-bold" style={{ color: net > 0 ? '#10b981' : net < 0 ? '#ef4444' : '#9ca3af' }}>
                          {net > 0 ? '+' : ''}{fmt(net)}
                        </span>
                      </div>
                      {rows.map((rec, i) => {
                        try {
                          if (typeof rec !== 'object' || rec === null || !rec.handNum) throw new Error('invalid');
                          return (
                            <HandRow key={`${gi}-${rec.handNum}-${i}`} record={rec} onClick={() => handleRowClick(rec)} />
                          );
                        } catch {
                          return <HandRow key={`${gi}-${i}`} isError />;
                        }
                      })}
                    </section>
                  );
                })}
                {(mistakesOnly || bigOnly) && !records.some(keepRow) && (
                  <p data-testid="history-filter-empty" className="px-4 py-8 text-center text-sm text-gray-500">
                    {bigOnly && mistakesOnly
                      ? 'No big hands with a mistake saved.'
                      : bigOnly
                        ? `No big hands yet. A big hand is a win or loss of ${BIG_HAND_BB} big blinds or more.`
                        : 'No mistakes saved. Nice.'}
                  </p>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
