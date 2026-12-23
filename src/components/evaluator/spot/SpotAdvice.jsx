// The answer for one of your decisions in a hand you set up: the best move,
// how your own move compares, the odds at that moment (your equity, the price
// of a call and whether calling pays), every option's score, the reasons, a
// chart of the move with every starting hand (before the flop) and, if you add
// them, how you did against the cards the others really held.
import { useMemo, useState } from 'react';
import { BOARD_COUNT } from '../../../engine/spotBuilder.js';
import { equityVsHands } from '../../../engine/spotAdvisor.js';
import { oddsHandoff } from '../../../engine/handReview.js';
import { potOdds, ratioText } from '../../../engine/oddsCalculator.js';
import { PickSlot } from './SpotTable';
import { moveText, gradeText, say } from './words';

const TIER_STYLE = {
  best: 'border-emerald-500/60 bg-emerald-500/10 text-emerald-300',
  close: 'border-yellow-500/60 bg-yellow-500/10 text-yellow-300',
  mistake: 'border-red-500/60 bg-red-500/10 text-red-300',
};
const pct = x => `${Math.round(x * 100)}%`;

// spot: the hand at this decision; move: what you did (for the grade's words).
// chart: show the starting-hand chart open (the current decision) or behind a button.
export default function SpotAdvice({ advice, grade, move, setup, spot, slot, onSlot, money, onOpenOdds, testId = 'spot-advice', chartOpen = true }) {
  const [showChart, setShowChart] = useState(chartOpen);
  const signed = v => (v >= 0 ? `+${money.fmt(v)}` : `−${money.fmt(-v)}`);
  const bestLabel = moveText(advice.best, spot, money);
  return (
    <section data-testid={testId} className="rounded-xl border border-white/10 bg-white/5 p-3 space-y-3">
      <div>
        <p className="text-[10px] uppercase tracking-widest text-gray-400 font-semibold">The right move</p>
        <p data-testid="spot-best" className="text-xl font-extrabold text-white leading-tight">{bestLabel}</p>
      </div>

      {grade && (
        <div data-testid="spot-grade" data-tier={grade.tier} className={`rounded-lg border px-3 py-2 ${TIER_STYLE[grade.tier]}`}>
          <p className="text-sm font-bold">{grade.title}</p>
          <p className="text-xs text-gray-200 leading-snug">{move ? gradeText(grade, advice, move, spot, money) : grade.text}</p>
        </div>
      )}

      <DecisionOdds advice={advice} setup={setup} spot={spot} money={money} onOpenOdds={onOpenOdds} />

      <div className="space-y-1" data-testid="spot-options">
        {advice.options.map((o, i) => (
          <div key={o.key || o.act + i} data-testid={`spot-option-${i}`}
            className={`flex items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-sm ${o.best ? 'bg-emerald-500/15 border border-emerald-500/50' : 'bg-black/20 border border-transparent'}`}>
            <span className={`font-semibold ${o.best ? 'text-emerald-200' : 'text-gray-200'}`}>{moveText(o, spot, money)}</span>
            <span className="text-[11px] tabular-nums text-right">
              {o.value != null && <span className="text-gray-300">{money.chips ? signed(o.value) : `${signed(o.value)} BB`}</span>}
              {o.best ? <span className="ml-1.5 font-bold text-emerald-300">Best</span>
                : o.close ? <span className="ml-1.5 text-yellow-300">Close</span>
                : o.loss != null ? <span className="ml-1.5 text-red-300">{`−${money.fmt(o.loss)}`}</span>
                : <span className="ml-1.5 text-gray-500">Not here</span>}
            </span>
          </div>
        ))}
        {advice.options.some(o => o.value != null) && (
          <p className="text-[10px] text-gray-500 leading-snug">Scores are the {money.chips ? 'chips' : 'big blinds'} each move is expected to win from here, counting your share of the pot.</p>
        )}
      </div>

      <div>
        <p className="text-[10px] uppercase tracking-widest text-gray-400 font-semibold mb-1">Why</p>
        <ul className="space-y-1" data-testid="spot-reasons">
          {advice.reasons.map((r, i) => (
            <li key={i} className="text-xs text-gray-300 leading-snug pl-3 relative">
              <span className="absolute left-0 text-gray-500">•</span>{say(r, money)}
            </li>
          ))}
        </ul>
      </div>

      {advice.chart && (showChart ? <RangeChart chart={advice.chart} hero={advice.hand.cls} /> : (
        <button type="button" data-testid="spot-chart-show" onClick={() => setShowChart(true)}
          className="text-[11px] font-semibold text-sky-300">Show the move with every starting hand</button>
      ))}

      {onSlot && <TheirCards advice={advice} setup={setup} slot={slot} onSlot={onSlot} />}

      <p className="text-[10px] text-gray-500 leading-snug">{advice.method}</p>
    </section>
  );
}

// ── The odds at this decision ───────────────────────────────────────────────
// Your equity against their likely hands next to the price of a call, so the
// grade and the maths sit together; one tap opens the same spot in Odds to try
// other hands against yours.
function DecisionOdds({ advice, setup, spot, money, onOpenOdds }) {
  const odds = advice.toCall > 0 ? potOdds(advice.pot, advice.toCall) : null;
  const eq = advice.equity;
  let verdict = null;
  if (odds && eq != null) {
    const margin = eq - odds.need;
    const tone = margin > 0.01 ? 'call' : margin < -0.01 ? 'fold' : 'close';
    verdict = {
      tone,
      head: tone === 'call' ? 'The price is right for a call' : tone === 'fold' ? 'Too expensive to call on equity alone' : 'The call is about break-even',
      text: `Your ${pct(eq)} against their likely hands ${tone === 'call' ? 'is more than' : tone === 'fold' ? 'is less than' : 'is about'} the ${pct(odds.need)} a call needs.`,
    };
  }
  const tones = { call: 'border-emerald-400 text-emerald-300', fold: 'border-red-400 text-red-300', close: 'border-yellow-400 text-yellow-300' };
  return (
    <div data-testid="spot-odds" className="rounded-lg bg-black/20 p-2.5 space-y-2">
      <p className="text-[10px] uppercase tracking-widest text-gray-400 font-semibold">The odds here</p>
      <div className="grid grid-cols-3 gap-1.5 text-center">
        <Stat label="Your equity" value={eq != null ? pct(eq) : '—'} testId="spot-equity" />
        <Stat label={odds ? 'Needed to call' : 'Pot'} value={odds ? pct(odds.need) : money.text(advice.pot)} testId="spot-need" />
        <Stat label={advice.spr != null ? 'Stack to pot' : 'Effective stack'} value={advice.spr != null ? (Math.round(advice.spr * 10) / 10).toString() : money.text(advice.effective)} />
      </div>
      {odds && (
        <p data-testid="spot-price" className="text-xs text-gray-300 leading-snug">
          Calling {money.text(advice.toCall)} to win a pot of {money.text(odds.winTotal)}: pot odds <span className="whitespace-nowrap">{ratioText(odds.ratio)}</span>.
        </p>
      )}
      {verdict && (
        <div data-testid="spot-call-verdict" data-tone={verdict.tone} className={`border-l-2 pl-2 ${tones[verdict.tone]}`}>
          <p className="text-xs font-bold">{verdict.head}</p>
          <p className="text-[11px] text-gray-300 leading-snug">{verdict.text} The right move above also counts what can happen later in the hand.</p>
        </div>
      )}
      {onOpenOdds && (
        <button type="button" data-testid="spot-open-odds"
          onClick={() => onOpenOdds(oddsHandoff(setup, spot, advice.liveOpponents))}
          className="w-full rounded-lg border border-white/15 py-2 text-[11px] font-semibold text-sky-200 hover:text-white">
          Try other hands against yours in Odds
        </button>
      )}
    </div>
  );
}

function Stat({ label, value, testId }) {
  return (
    <div className="rounded-lg bg-black/25 px-1 py-1.5">
      <p data-testid={testId} className="text-base font-extrabold text-white tabular-nums leading-tight">{value}</p>
      <p className="text-[10px] text-gray-400 leading-tight">{label}</p>
    </div>
  );
}

// ── The move with every starting hand ───────────────────────────────────────

const R = 'AKQJT98765432';
const CELL = {
  raise: { bg: 'rgba(16,185,129,0.75)', fg: '#ecfdf5', word: 'Raise' },
  call: { bg: 'rgba(59,130,246,0.7)', fg: '#eff6ff', word: 'Call' },
  check: { bg: 'rgba(148,163,184,0.35)', fg: '#e5e7eb', word: 'Check' },
  fold: { bg: 'rgba(31,41,55,0.75)', fg: '#6b7280', word: 'Fold' },
};

function RangeChart({ chart, hero }) {
  const order = ['raise', 'call', 'check', 'fold'].filter(a => chart.counts[a] > 0);
  return (
    <div data-testid="spot-chart">
      <p className="text-[10px] uppercase tracking-widest text-gray-400 font-semibold mb-1">Every hand in your seat</p>
      <div className="grid gap-[2px]" style={{ gridTemplateColumns: 'repeat(13, minmax(0, 1fr))' }}>
        {[...R].flatMap((a, i) => [...R].map((b, j) => {
          const cls = i === j ? a + b : i < j ? a + b + 's' : b + a + 'o';
          const act = chart.cells[cls] || 'fold';
          const st = CELL[act];
          const isHero = cls === hero;
          return (
            <div key={cls} title={`${cls}: ${st.word}`} data-hand={cls} data-move={act}
              className="aspect-square rounded-[3px] flex items-center justify-center font-bold leading-none"
              style={{ background: st.bg, color: st.fg, fontSize: 'clamp(6px, 1.9vw, 10px)', outline: isHero ? '2px solid #fde047' : 'none', outlineOffset: -1, zIndex: isHero ? 1 : 0 }}>
              {cls.length === 3 ? cls.slice(0, 2) : cls}
            </div>
          );
        }))}
      </div>
      <div className="flex flex-wrap gap-x-3 gap-y-1 mt-1.5 text-[10px] text-gray-400">
        {order.map(a => (
          <span key={a} className="flex items-center gap-1">
            <span className="inline-block w-2.5 h-2.5 rounded-sm" style={{ background: CELL[a].bg }} />
            {CELL[a].word} {pct(chart.counts[a])}
          </span>
        ))}
        <span>Suited above the diagonal, offsuit below. Yours is outlined.</span>
      </div>
    </div>
  );
}

// ── Against the cards they really held (optional) ───────────────────────────

function TheirCards({ advice, setup, slot, onSlot }) {
  const live = advice.liveOpponents || [];
  const board = setup.board.slice(0, BOARD_COUNT[advice.street]);
  const hands = live.map(pos => setup.oppCards?.[pos] || [null, null]);
  const complete = live.length > 0 && hands.every(h => h[0] && h[1]);
  const eq = useMemo(
    () => (complete ? equityVsHands(setup.heroCards, board, hands, { iterations: 12000 }) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [complete, JSON.stringify(hands), JSON.stringify(board), JSON.stringify(setup.heroCards)],
  );
  if (!live.length) return null;
  return (
    <div data-testid="spot-their-cards" className="rounded-lg bg-black/20 p-2.5 space-y-2">
      <p className="text-[10px] uppercase tracking-widest text-gray-400 font-semibold">What they really had (optional)</p>
      <div className="flex flex-wrap gap-3">
        {live.map((pos, k) => (
          <div key={pos} className="flex items-center gap-1.5">
            <span className="text-xs font-bold text-gray-300 w-10">{pos}</span>
            {[0, 1].map(i => (
              <PickSlot key={i} size="sm" card={hands[k][i]} label={`${pos} card ${i + 1}`} testId={`spot-opp-${pos}-${i}`}
                active={slot && slot.kind === 'opp' && slot.pos === pos && slot.i === i}
                onClick={() => onSlot({ kind: 'opp', pos, i })} />
            ))}
          </div>
        ))}
      </div>
      <p data-testid="spot-real-equity" className="text-xs text-gray-300 leading-snug">
        {eq == null
          ? 'Add their cards to see how you did against what they held. The right move above is judged on what you could know: their likely hands, not their real ones.'
          : `Against the cards they held you had ${pct(eq)} equity. The right move is still judged on their likely hands, since you couldn't see these.`}
      </p>
    </div>
  );
}
