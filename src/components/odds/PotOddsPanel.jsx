// Pot odds on the Odds tab: the pot and the call go in, the equity a call
// needs comes out, and (once your equity is known) whether calling pays.
import { potOdds, callEV, ratioText, pctText } from '../../engine/oddsCalculator';

// "1,250" or "12.5" -> number; anything else -> NaN.
export const parseAmount = s => (String(s).trim() === '' ? NaN : Number(String(s).replace(/[,\s$]/g, '')));
const fmtAmount = n => (Math.round(n * 10) / 10).toLocaleString(undefined, { maximumFractionDigits: 1 });

function AmountField({ id, label, hint, value, onChange, onFocus }) {
  return (
    <label className="flex-1 min-w-0 block">
      <span className="block text-[10px] uppercase tracking-[0.18em] text-gray-400 mb-1">{label}</span>
      <input
        data-testid={id}
        type="text"
        inputMode="decimal"
        autoComplete="off"
        placeholder={hint}
        value={value}
        onChange={e => onChange(e.target.value)}
        onFocus={onFocus}
        className="w-full rounded-lg px-3 text-white tabular-nums outline-none focus:ring-2 focus:ring-yellow-400/60"
        style={{ background: 'rgba(0,0,0,0.35)', border: '1px solid rgba(255,255,255,0.12)', minHeight: 44, fontSize: 16 }}
      />
    </label>
  );
}

// equity: your equity (0..1) once it's worked out; cardsReady: your cards are in.
// onFocus: a box was tapped (the Odds tab puts the card picker away, which on a
// phone sat over these boxes and the answer below them).
export default function PotOddsPanel({ pot, toCall, onPot, onToCall, equity, cardsReady, onFocus }) {
  const potN = parseAmount(pot);
  const callN = parseAmount(toCall);
  const odds = potOdds(potN, callN);
  const typed = pot !== '' || toCall !== '';

  let verdict = null;
  if (odds && equity != null) {
    const ev = callEV(equity, potN, callN);
    const margin = equity - odds.need;
    const tone = margin > 0.005 ? 'call' : margin < -0.005 ? 'fold' : 'close';
    verdict = {
      tone,
      head: tone === 'call' ? 'Calling pays' : tone === 'fold' ? 'Calling loses' : 'About even',
      text: tone === 'call'
        ? `Your ${pctText(equity)} is more than the ${pctText(odds.need)} you need, so a call wins about ${fmtAmount(ev)} on average.`
        : tone === 'fold'
          ? `Your ${pctText(equity)} is less than the ${pctText(odds.need)} you need, so a call loses about ${fmtAmount(-ev)} on average.`
          : `Your ${pctText(equity)} is right at the ${pctText(odds.need)} you need, so a call about breaks even.`,
    };
  }
  const toneColor = { call: '#34d399', fold: '#f87171', close: '#f5c518' };

  return (
    <section data-testid="odds-pot-panel" className="rounded-2xl p-3 space-y-3" style={{ background: '#141416', border: '1px solid #222228' }}>
      <h2 className="text-[11px] uppercase tracking-[0.25em] font-semibold" style={{ color: '#e03030' }}>Pot odds</h2>
      <div className="flex gap-2">
        <AmountField id="odds-pot" label="Pot, with their bet" hint="e.g. 150" value={pot} onChange={onPot} onFocus={onFocus} />
        <AmountField id="odds-call" label="Your call" hint="e.g. 50" value={toCall} onChange={onToCall} onFocus={onFocus} />
      </div>

      {odds ? (
        <p data-testid="odds-need" className="text-sm text-gray-200 leading-snug">
          You call {fmtAmount(callN)} to win a pot of {fmtAmount(odds.winTotal)}, so you need{' '}
          <span className="font-bold text-white">{pctText(odds.need)}</span> equity (pot odds {ratioText(odds.ratio)}).
        </p>
      ) : (
        <p className="text-xs text-gray-500 leading-snug">
          {typed ? 'Enter a pot and a call above zero.' : 'Enter the pot (including the bet you face) and what calling costs you.'}
        </p>
      )}

      {verdict && (
        <div data-testid="odds-verdict" data-tone={verdict.tone} className="rounded-xl p-2.5"
          style={{ background: 'rgba(0,0,0,0.3)', borderLeft: `3px solid ${toneColor[verdict.tone]}` }}>
          <p className="text-sm font-bold" style={{ color: toneColor[verdict.tone] }}>{verdict.head}</p>
          <p className="text-xs text-gray-300 leading-snug mt-0.5">{verdict.text}</p>
          <p className="text-[10px] text-gray-500 mt-1">This counts this call only, not bets later in the hand.</p>
        </div>
      )}
      {odds && !cardsReady && (
        <p className="text-xs text-gray-500">Pick your cards above to compare your equity with the price.</p>
      )}
    </section>
  );
}
