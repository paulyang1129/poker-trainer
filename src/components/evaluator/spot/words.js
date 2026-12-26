// Words for a hand you set up, in its own units (big blinds, or chips when the
// hand is counted in chips: see moneyOf in engine/spotBuilder.js).

// "Call 2.5 BB" / "Call 5", "Raise to 7.5 BB" / "Raise to 15", "All in (40)".
export function moveText(m, spot, money) {
  if (m.act === 'fold') return 'Fold';
  if (m.act === 'check') return 'Check';
  const o = spot.options || {};
  if (m.act === 'call') return o.callAllIn ? `Call all in (${money.text(o.toCall)})` : `Call ${money.text(o.toCall)}`;
  if (m.allIn || (o.maxTo != null && m.to >= o.maxTo - 1e-9)) return `All in (${money.text(m.to)})`;
  return `${spot.tableBet === 0 ? 'Bet' : 'Raise to'} ${money.text(m.to)}`;
}

// What you did, as a past-tense phrase: "called 2.5 BB", "raised to 15", "folded".
export function didText(m, spot, money) {
  const o = spot.options || {};
  if (m.act === 'fold') return o.canCheck ? 'checked' : 'folded';
  if (m.act === 'check') return 'checked';
  if (m.act === 'call') return o.canCheck ? 'checked' : o.callAllIn ? `called all in (${money.text(o.toCall)})` : `called ${money.text(o.toCall)}`;
  if (m.to >= (o.maxTo ?? Infinity) - 1e-9) return `went all in (${money.text(m.to)})`;
  return spot.tableBet === 0 ? `bet ${money.text(m.to)}` : `raised to ${money.text(m.to)}`;
}

// The spot you faced: "facing 2.5 BB", "checked to you", "first in".
export function facingText(spot, money) {
  const o = spot.options || {};
  if (o.toCall > 0) return `facing ${money.text(o.toCall)} to call`;
  if (spot.street === 'preflop') return 'your option';
  return spot.log.some(m => m.street === spot.street) ? 'checked to you' : 'first to act';
}

// Engine sentences count in big blinds ("about 2.1 BB"); in chips they read
// "about 4.2". Signed scores (+3 BB, −1.5 BB) keep their sign.
export function say(text, money) {
  if (!money?.chips || !text) return text;
  return text.replace(/([+−-]?)(\d+(?:\.\d+)?) BB/g, (_, sign, n) => `${sign}${money.fmt(Number(n))}`);
}

const lower = t => t.charAt(0).toLowerCase() + t.slice(1);

// The grade's sentence, written with this hand's move words.
export function gradeText(grade, advice, move, spot, money) {
  if (!grade) return '';
  if (!money?.chips) return grade.text;
  const best = moveText(advice.best, spot, money);
  const mine = moveText(move, spot, money);
  if (grade.oversized) return say(grade.text, money);
  if (grade.beyond) return `${mine} risks far more than it needs to: even ${lower(moveText({ act: 'raise', to: grade.beyond.to }, spot, money))}, the biggest size scored here, is about ${money.text(grade.loss)} behind ${lower(best)}.`;
  if (grade.tier === 'best') return `${best} is what a solid player does here.${grade.note ? ` ${say(grade.note, money)}` : ''}`;
  if (grade.tier === 'close') return `${mine} is close to the best move (${lower(best)})${grade.loss != null ? `, about ${money.text(grade.loss)} behind it` : ', since hands just like yours play it'}.`;
  return `${mine} loses${grade.loss != null ? ` about ${money.text(grade.loss)}` : ''} next to ${lower(best)}.`;
}
