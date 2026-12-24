// Unit: the "How the hand got here" log for mid-hand Trainer situations matches
// the table it was dealt to (pot, stacks, board, every scripted action).
// Run: node tests/unit/spot-history.test.mjs
import { SITUATIONS, dealSituation } from '../../src/engine/situations.js';
import { spotActionLog, STREET_ORDER } from '../../src/engine/spotHistory.js';
import { seededRng } from '../../src/engine/botBrain/rng.js';
import { BIG_BLIND } from '../../src/engine/gtoLogic.js';

let pass = 0, fail = 0;
const failures = [];
const ok = (cond, name) => { if (cond) pass++; else { fail++; if (failures.length < 30) failures.push(name); } };
const bb = chips => Math.round((chips / BIG_BLIND) * 10) / 10;
const near = (a, b) => Math.abs(a - b) < 0.051;
const CARDS_BY_STREET = { flop: [0, 3], turn: [3, 4], river: [4, 5] };

for (const tpl of SITUATIONS.filter(s => !s.multiway && !s.generated)) {
  tpl.variants.forEach((v, vi) => {
    for (const seed of [1, 7]) {
      const d = dealSituation(tpl, { variantIndex: vi, rng: seededRng(seed + vi) });
      const sit = d.situation;
      const where = `${sit.id}@${sit.stackBB}#${vi}`;
      const log = spotActionLog(d);

      // Mid-hand exactly when something happened after the blinds; every
      // postflop spot is mid-hand.
      ok(log.midHand === sit.script.length > 0, `${where}: midHand`);
      if (sit.street !== 'preflop') ok(log.midHand, `${where}: postflop spots show their history`);

      // Streets from preflop up to the spot's street, in order.
      const want = STREET_ORDER.slice(0, STREET_ORDER.indexOf(sit.street) + 1);
      ok(JSON.stringify(log.streets.map(s => s.street)) === JSON.stringify(want), `${where}: streets ${log.streets.map(s => s.street)}`);

      // The board as it came: three cards on the flop, one on the turn and river,
      // the same cards that are on the table.
      for (const s of log.streets) {
        if (s.street === 'preflop') { ok(s.cards.length === 0, `${where}: no preflop cards`); continue; }
        const [a, b] = CARDS_BY_STREET[s.street];
        const same = s.cards.length === b - a && s.cards.every((c, i) => c.rank === d.board[a + i].rank && c.suit === d.board[a + i].suit);
        ok(same, `${where}: ${s.street} cards match the board`);
      }

      // Every scripted action shows, in order, after the two blinds.
      const acts = log.streets.flatMap(s => s.actions.map(a => ({ ...a, street: s.street })));
      ok(acts.length === sit.script.length + 2 && acts[0].kind === 'post' && acts[1].kind === 'post', `${where}: blinds + script`);
      sit.script.forEach(([st, who, act], i) => {
        const a = acts[i + 2];
        ok(a && a.street === st && a.who === who && a.act === act, `${where}: action ${i} is ${st} ${who} ${act}`);
        ok(a && a.text.startsWith(who === 'hero' ? 'You ' : `${log.oppName} `), `${where}: action ${i} names who acted`);
        if (a && act !== 'check') ok(/\d BB/.test(a.text), `${where}: action ${i} gives a size in big blinds`);
      });
      ok(log.oppName === (sit.heroPos === 'BTN' ? 'Big blind' : 'Button'), `${where}: opponent named by position`);

      // Each street's pot is the previous pot plus what went in on the street before.
      for (let i = 1; i < log.streets.length; i++) {
        const prev = log.streets[i - 1];
        const put = prev.actions.reduce((n, a) => n + a.addBB, 0);
        ok(near(log.streets[i].potBB, prev.potBB + put), `${where}: ${log.streets[i].street} pot`);
      }

      // It ends on the table as dealt: pot, both stacks and the amount to call.
      ok(near(log.now.potBB, bb(d.pot)), `${where}: pot ${log.now.potBB} vs ${bb(d.pot)}`);
      ok(near(log.now.heroBehindBB, bb(d.playerChips)), `${where}: your stack`);
      ok(near(log.now.oppBehindBB, bb(d.oppChips)), `${where}: their stack`);
      ok(near(log.now.toCallBB, bb(d.oppStreetBet - d.playerStreetBet)), `${where}: to call`);
      ok(log.now.text.includes(`pot ${bb(d.pot)} BB`), `${where}: now line`);

      // The story's "to N" sizes are ones the log shows.
      for (const m of sit.story.matchAll(/\bto (\d+(?:\.\d+)?)\b/g)) {
        ok(acts.some(a => near(a.toBB, Number(m[1]))), `${where}: story size ${m[1]} is in the log`);
      }
    }
  });
}

// Wording for the common spots.
const byId = id => SITUATIONS.find(s => s.id === id);
{
  const d = dealSituation(byId('pf-face-3bet'), { variantIndex: 0, rng: seededRng(1) });
  const t = spotActionLog(d).streets[0].actions.map(a => a.text);
  ok(t[2] === 'You open to 2.5 BB' && t[3] === 'Big blind 3-bets to 9 BB', `3-bet wording: ${t}`);
  ok(spotActionLog(d).now.text === 'Your decision: pot 11.5 BB, 6.5 BB to call', `3-bet now: ${spotActionLog(d).now.text}`);
}
{
  const d = dealSituation(byId('fl-face-xr'), { variantIndex: 0, rng: seededRng(1) });
  const flop = spotActionLog(d).streets[1];
  ok(flop.potBB === 5 && flop.actions.map(a => a.text).join(' | ') === 'Big blind checks | You bet 1.7 BB (⅓ pot) | Big blind check-raises to 6 BB',
    `check-raise wording: ${flop.actions.map(a => a.text)}`);
}
{
  const d = dealSituation(byId('pf-call-shove'), { variantIndex: 0, rng: seededRng(1) });
  const a = spotActionLog(d).streets[0].actions[2];
  ok(a.kind === 'all-in' && a.allIn && a.text === 'Button goes all in for 10 BB', `shove wording: ${a.text}`);
}
{
  const d = dealSituation(byId('rv-bluff-catch'), { variantIndex: 0, rng: seededRng(1) });
  const log = spotActionLog(d);
  ok(log.streets.map(s => s.potBB).join(',') === '0,5,8.4,19.6', `river pots by street: ${log.streets.map(s => s.potBB)}`);
  ok(log.streets[1].actions[2].text === 'You call 1.7 BB' && log.streets[0].actions[3].text === 'You call 2.5 BB (1.5 more)', 'call wording');
  ok(log.streets[3].actions[1].text === 'Button bets 14.7 BB (¾ pot)', `river bet wording: ${log.streets[3].actions[1].text}`);
}
{
  const d = dealSituation(byId('pf-btn-open'), { variantIndex: 0, rng: seededRng(1) });
  ok(!spotActionLog(d).midHand, 'an unopened spot is not mid-hand (no history box)');
}

if (failures.length) { console.log('Failures:'); failures.forEach(f => console.log('  FAIL ' + f)); }
console.log(`${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
