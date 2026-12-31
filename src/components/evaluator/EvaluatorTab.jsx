// The Review tab: the hand review, the odds and hand strength in one place.
//   • Review a hand (SpotBuilder): type in a hand you played, anywhere, and
//     see the odds and the right move at each of your decisions.
//   • Odds (OddsCalculator): your equity against other hands, and pot odds.
//     Any decision in a review opens here with its cards and its price, so
//     you can try other hands against yours.
//   • Hand strength: the seven-card hand ranking.
// The last choice is remembered. Review and Odds stay mounted once opened, so
// switching between them keeps what's in each.
import { useEffect, useState } from 'react';
import { REVIEW_EVENT } from '../../ui/reviewHandoff';
import SpotBuilder from './spot/SpotBuilder';
import OddsCalculator from '../odds/OddsCalculator';
import ChartsTool, { CHART_EVENT } from './ChartsTool';
import DrillsTool from './DrillsTool';
import { loadPref, savePref, loadResume, saveResume } from '../../platform/storage';
import { resumeOn } from '../../ui/automation';

export const MODES = [
  { id: 'spot', label: 'Review a hand' },
  { id: 'odds', label: 'Odds' },
  { id: 'charts', label: 'Charts' },
  { id: 'drills', label: 'Drills' },
  { id: 'strength', label: 'Hand strength' },
];
export const MODE_PREF = 'poker-trainer-evaluator-mode';
const known = id => MODES.some(m => m.id === id);

export default function EvaluatorTab({ strength }) {
  const [mode, setMode] = useState(() => { const m = loadPref(MODE_PREF, 'spot'); return known(m) ? m : 'spot'; });
  const [seen, setSeen] = useState(() => ({ [mode]: true }));
  // A decision handed over from the review: { players, board, pot, toCall, nonce }.
  // Kept for a reload so Odds still offers the way back to the review (marked
  // restored: Odds keeps the cards as you left them, not as they were handed over).
  const [incoming, setIncoming] = useState(() => {
    const r = resumeOn() ? loadResume('odds-from-review') : null;
    return r && Array.isArray(r.players) && Array.isArray(r.board) ? { ...r, restored: true } : null;
  });
  useEffect(() => { saveResume('odds-from-review', incoming); }, [incoming]);
  const pick = (id) => { setMode(id); setSeen(s => ({ ...s, [id]: true })); savePref(MODE_PREF, id); };
  // A hand sent from a table opens in Review a hand.
  useEffect(() => {
    const on = () => pick('spot');
    window.addEventListener(REVIEW_EVENT, on);
    return () => window.removeEventListener(REVIEW_EVENT, on);
  }, []);
  // A chart hand from the Trainer's review queue opens Charts on that hand.
  const [chartRequest, setChartRequest] = useState(null);
  useEffect(() => {
    const on = (e) => { setChartRequest({ chart: e.detail?.chart, nonce: Date.now() }); pick('charts'); };
    window.addEventListener(CHART_EVENT, on);
    return () => window.removeEventListener(CHART_EVENT, on);
  }, []);
  const openOdds = (h) => {
    setIncoming({ ...h, nonce: Date.now() });
    pick('odds');
    if (typeof window !== 'undefined') window.scrollTo({ top: 0 });
  };
  return (
    <div className="space-y-3">
      <div role="tablist" aria-label="Review tools" className="review-tools flex overflow-x-auto" style={{ borderBottom: '1px solid var(--lobby-line)' }}>
        {MODES.map(m => (
          <button key={m.id} type="button" role="tab" aria-selected={mode === m.id}
            data-testid={`evaluator-mode-${m.id}`} onClick={() => pick(m.id)}
            className="flex-1 shrink-0 py-3 px-3 text-[14px] font-medium leading-tight whitespace-nowrap transition-colors hover:bg-white/5"
            style={{
              background: mode === m.id ? 'var(--lobby-red-deep)' : 'transparent',
              color: mode === m.id ? '#fff' : 'var(--lobby-muted)',
              borderBottom: `3px solid ${mode === m.id ? 'var(--lobby-red)' : 'transparent'}`,
              marginBottom: -1,
            }}>
            {m.label}
          </button>
        ))}
      </div>
      {seen.spot && <div data-tool="spot" hidden={mode !== 'spot'}><SpotBuilder onOpenOdds={openOdds} /></div>}
      {seen.odds && (
        <div data-tool="odds" data-mode="odds" hidden={mode !== 'odds'}>
          <OddsCalculator incoming={incoming} onBack={incoming ? () => pick('spot') : null} />
        </div>
      )}
      {mode === 'charts' && <div data-tool="charts"><ChartsTool request={chartRequest} /></div>}
      {mode === 'drills' && <div data-tool="drills"><DrillsTool /></div>}
      {mode === 'strength' && <div data-tool="strength">{strength}</div>}
    </div>
  );
}
