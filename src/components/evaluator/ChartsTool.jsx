// Review → Charts: preflop charts from the same advisor the app grades with
// (engine/charts.js), and a quiz. Browse: pick first in or vs an open, your
// seat, the opener and the stack; tap any hand for its move (works on phones).
// Push/fold: the same at 10, 7 and 5 big blinds, where the move is all in or
// fold. Quiz: a seat, a stack and a hand; answer Fold, Call, Raise or Jam and
// see the chart at once. Misses go into the Trainer's review queue.
import { useEffect, useMemo, useState } from 'react';
import Card from '../shared/Card';
import { Segmented } from '../shared/Sheet';
import {
  CHART_MODES, CHART_DEPTHS, PUSH_FOLD_DEPTHS, FIRST_IN_SEATS, VS_OPEN_SEATS, openersFor, SEAT_NAMES,
  normalizeParams, buildChart, chartAnswer, chartTitle, GRID, quizQuestion, handWords,
} from '../../engine/charts';
import { chartKey } from '../../engine/reviewQueue';
import { recordReviewResult, noteQuizRun } from '../../platform/storage';
import { nowMs } from '../../ui/clock';

export const CHART_EVENT = 'poker-open-chart';

const CELL = {
  raise: { bg: 'rgba(224,49,43,0.85)', fg: '#fff', word: 'Raise' },
  jam: { bg: '#f2c14e', fg: '#1a1205', word: 'Jam (all in)' },
  call: { bg: 'rgba(60,207,110,0.75)', fg: '#06240f', word: 'Call' },
  fold: { bg: '#26262b', fg: '#7a7a82', word: 'Fold' },
};
const pct = x => `${Math.round(x * 100)}%`;

// Two cards that make a hand class: AKs -> A♠ K♠, AKo -> A♠ K♥, 77 -> 7♠ 7♥.
export function cardsOf(cls) {
  const [a, b] = [cls[0], cls[1]];
  const suited = cls[2] === 's';
  return [{ rank: a, suit: 's' }, { rank: b, suit: suited ? 's' : 'h' }];
}

export function ChartGrid({ chart, selected, onSelect, highlight = null, testId = 'chart-grid' }) {
  if (!chart) return null;
  return (
    <div data-testid={testId} role="grid" aria-label="Starting hands chart" className="grid gap-[2px]" style={{ gridTemplateColumns: 'repeat(13, minmax(0, 1fr))' }}>
      {GRID.map(cls => {
        const a = chartAnswer(chart, cls);
        const st = CELL[a];
        const on = selected === cls || highlight === cls;
        return (
          <button key={cls} type="button" role="gridcell" data-hand={cls} data-move={a}
            aria-label={`${handWords(cls)}: ${st.word}`} aria-selected={on}
            onClick={() => onSelect?.(cls)}
            className="aspect-square rounded-[3px] flex items-center justify-center font-bold leading-none"
            style={{ background: st.bg, color: st.fg, fontSize: 'clamp(7px, 2vw, 11px)', outline: on ? '2px solid #fff' : 'none', outlineOffset: -1, zIndex: on ? 1 : 0, position: 'relative' }}>
            {cls.length === 3 ? cls.slice(0, 2) : cls}
          </button>
        );
      })}
    </div>
  );
}

function Legend({ chart }) {
  const jams = Object.keys(chart.jams || {}).length;
  const parts = [['raise', chart.counts.raise], ['call', chart.counts.call], ['fold', chart.counts.fold]].filter(([, v]) => v > 0.004);
  return (
    <div className="flex flex-wrap gap-x-3 gap-y-1 text-[11px]" style={{ color: 'var(--lobby-muted)' }}>
      {parts.map(([a, v]) => (
        <span key={a} className="flex items-center gap-1">
          <span className="inline-block w-3 h-3 rounded-sm" style={{ background: (a === 'raise' && jams ? CELL.jam : CELL[a]).bg }} />
          {a === 'raise' && jams ? 'Jam or raise' : CELL[a].word} {pct(v)}
        </span>
      ))}
      <span>Suited above the diagonal, offsuit below.</span>
    </div>
  );
}

function SpotPicker({ params, onChange, pushFold }) {
  const p = normalizeParams(params);
  const seats = p.mode === 'first' ? FIRST_IN_SEATS : VS_OPEN_SEATS;
  const depths = pushFold ? PUSH_FOLD_DEPTHS : CHART_DEPTHS;
  const sel = (label, value, options, onPick, testId) => (
    <label className="block text-xs" style={{ color: 'var(--lobby-muted)' }}>
      {label}
      <select data-testid={testId} value={value} onChange={e => onPick(e.target.value)}
        className="block w-full mt-1 rounded-lg px-2 py-2 text-sm text-white" style={{ background: '#111113', border: '1px solid var(--lobby-line)' }}>
        {options.map(o => <option key={o.id} value={o.id}>{o.label}</option>)}
      </select>
    </label>
  );
  return (
    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
      {!pushFold && sel('Spot', p.mode, CHART_MODES, v => onChange({ ...p, mode: v }), 'chart-mode')}
      {sel('Your seat', p.seat, seats.map(s => ({ id: s, label: SEAT_NAMES[s] })), v => onChange({ ...p, seat: v }), 'chart-seat')}
      {p.mode === 'vsOpen' && sel('Who opened', p.opener, openersFor(p.seat).map(s => ({ id: s, label: SEAT_NAMES[s] })), v => onChange({ ...p, opener: v }), 'chart-opener')}
      {sel('Stacks', String(p.depth), depths.map(d => ({ id: String(d), label: `${d} BB` })), v => onChange({ ...p, depth: Number(v) }), 'chart-depth')}
    </div>
  );
}

function Browse({ pushFold, start }) {
  const [params, setParams] = useState(() => normalizeParams(start || (pushFold ? { mode: 'first', seat: 'BTN', depth: 10 } : { mode: 'first', seat: 'BTN', depth: 100 })));
  const [cell, setCell] = useState(start?.hand || null);
  const chart = useMemo(() => buildChart(params), [params]);
  return (
    <div className="space-y-3" data-testid={pushFold ? 'pushfold-browse' : 'chart-browse'}>
      <SpotPicker params={params} pushFold={pushFold} onChange={(p) => { setParams(normalizeParams(p)); }} />
      <h3 data-testid="chart-title" className="text-base font-bold text-white">{chartTitle(params)}</h3>
      {chart && <ChartGrid chart={chart} selected={cell} onSelect={setCell} />}
      {chart && <Legend chart={chart} />}
      {chart && cell && (
        <p data-testid="chart-cell-detail" className="text-sm text-gray-200" aria-live="polite">
          <strong className="text-white">{handWords(cell)}</strong> ({cell}): {CELL[chartAnswer(chart, cell)].word}
        </p>
      )}
      <p className="text-[11px]" style={{ color: 'var(--lobby-muted)' }}>
        Six-handed. {params.mode === 'vsOpen' ? `The opener raised to ${params.depth <= 20 ? '2.2' : '2.5'} BB and everyone else folded. ` : 'Everyone before you folded. '}
        Worked out by the same solid regular that grades your Trainer spots and reviews.
      </p>
    </div>
  );
}

function Quiz({ pushFold }) {
  const [q, setQ] = useState(() => quizQuestion(Math.random, { pushFold }));
  const [picked, setPicked] = useState(null);
  const [score, setScore] = useState({ right: 0, played: 0, streak: 0, best: 0 });
  useEffect(() => { setQ(quizQuestion(Math.random, { pushFold })); setPicked(null); }, [pushFold]);
  const chart = useMemo(() => buildChart(q.params), [q]);
  const answer = chartAnswer(chart, q.hand);
  const jamOn = !!Object.keys(chart?.jams || {}).length || pushFold;
  const choices = [
    { id: 'fold', label: 'Fold' },
    ...(q.params.mode === 'vsOpen' ? [{ id: 'call', label: 'Call' }] : []),
    { id: 'raise', label: 'Raise' },
    ...(jamOn ? [{ id: 'jam', label: 'Jam' }] : []),
  ];
  const choose = (id) => {
    if (picked) return;
    setPicked(id);
    const right = id === answer;
    setScore(s => {
      const streak = right ? s.streak + 1 : 0;
      return { right: s.right + (right ? 1 : 0), played: s.played + 1, streak, best: Math.max(s.best, streak) };
    });
    const item = { key: chartKey({ ...q.params, hand: q.hand }), kind: 'chart', id: 'chart', chart: { ...q.params, hand: q.hand }, label: `Chart: ${handWords(q.hand)}, ${chartTitle(q.params)}` };
    try { recordReviewResult(item, right, nowMs()); } catch {}
    try { noteQuizRun(right ? score.streak + 1 : 0); } catch {}
  };
  const next = () => { setQ(quizQuestion(Math.random, { pushFold })); setPicked(null); };
  const right = picked && picked === answer;
  return (
    <div className="space-y-3" data-testid={pushFold ? 'pushfold-quiz' : 'chart-quiz'}>
      <div className="flex items-center justify-between text-xs" style={{ color: 'var(--lobby-muted)' }}>
        <span data-testid="quiz-score">{score.right} of {score.played} right</span>
        <span data-testid="quiz-streak" style={{ color: 'var(--lobby-gold)' }}>Streak {score.streak}{score.best > score.streak ? ` · best ${score.best}` : ''}</span>
      </div>
      <div className="lobby-panel p-4 space-y-3 text-center">
        <p data-testid="quiz-spot" className="text-sm font-bold text-white">{chartTitle(q.params)}</p>
        <div className="flex justify-center gap-2" data-testid="quiz-hand" data-hand={q.hand}>
          {cardsOf(q.hand).map((c, i) => <Card key={i} card={c} size="lg" />)}
        </div>
        <p className="text-xs" style={{ color: 'var(--lobby-muted)' }}>{handWords(q.hand)}</p>
        <div className="flex gap-2 justify-center flex-wrap">
          {choices.map(c => (
            <button key={c.id} type="button" data-testid={`quiz-${c.id}`} disabled={!!picked} onClick={() => choose(c.id)}
              className={picked === c.id ? 'lobby-btn px-5 text-sm' : 'lobby-btn-outline px-5 text-sm'}
              style={{ minHeight: 42, opacity: picked && picked !== c.id && c.id !== answer ? 0.5 : 1, outline: picked && c.id === answer ? '2px solid var(--lobby-green)' : 'none' }}>
              {c.label}
            </button>
          ))}
        </div>
        {picked && (
          <p data-testid="quiz-result" data-right={right ? 'true' : 'false'} role="status" className="text-sm font-bold" style={{ color: right ? 'var(--lobby-green)' : '#ff6b62' }}>
            {right ? 'Right.' : `Not quite: the chart says ${CELL[answer].word.toLowerCase()}.`}{!right && ' It goes into your review queue.'}
          </p>
        )}
      </div>
      {picked && (
        <>
          <ChartGrid chart={chart} highlight={q.hand} testId="quiz-chart" />
          <button type="button" data-testid="quiz-next" onClick={next} className="lobby-btn w-full text-sm" style={{ minHeight: 42 }} data-autofocus="">Next hand</button>
        </>
      )}
    </div>
  );
}

export default function ChartsTool({ request = null }) {
  const [view, setView] = useState('browse');
  const [start, setStart] = useState(null);
  // A chart hand from the review queue: open its chart on that hand.
  useEffect(() => {
    if (!request?.chart) return;
    const pf = PUSH_FOLD_DEPTHS.includes(Number(request.chart.depth));
    setStart({ ...request.chart, nonce: request.nonce });
    setView(pf ? 'pushfold' : 'browse');
  }, [request?.nonce]); // eslint-disable-line react-hooks/exhaustive-deps
  const pushFold = view === 'pushfold' || view === 'pfquiz';
  return (
    <div className="space-y-3" data-testid="charts-tool">
      <Segmented label="Charts" testId="charts-view" value={view} onChange={setView}
        options={[{ id: 'browse', label: 'Charts' }, { id: 'quiz', label: 'Quiz' }, { id: 'pushfold', label: 'Push/fold' }, { id: 'pfquiz', label: 'Push/fold quiz' }]} />
      {view === 'browse' && <Browse key={`b${start?.nonce ?? ''}`} pushFold={false} start={start && !PUSH_FOLD_DEPTHS.includes(start.depth) ? start : null} />}
      {view === 'pushfold' && <Browse key={`p${start?.nonce ?? ''}`} pushFold start={start && PUSH_FOLD_DEPTHS.includes(start.depth) ? start : null} />}
      {(view === 'quiz' || view === 'pfquiz') && <Quiz pushFold={pushFold} />}
    </div>
  );
}
