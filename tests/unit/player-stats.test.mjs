// Unit: lifetime profile stats (src/engine/playerStats.js): one hand from each
// table turns into the right counts, totals add up per mode and for All, and
// the profile's percentages and play style come out of them.
import {
  summarizeHand, addHand, emptyPlayerStats, modeTotals, statLines, playStyle,
  normalizePlayerStats, botsHandSummary, friendsHandSummary, STYLE_MIN_HANDS,
} from '../../src/engine/playerStats.js';
import { initHandRecord, recordAction, finalizeHandRecord } from '../../src/engine/handHistory.js';
import * as ft from '../../src/engine/friendTable.js';

let pass = 0, fail = 0;
const ok = (cond, name) => { if (cond) { pass++; console.log(`  ok   ${name}`); } else { fail++; console.log(`  FAIL ${name}`); } };

// ── summarizeHand ──
const raiseWin = summarizeHand({
  history: [
    { street: 'preflop', id: 'player', action: 'post', total: 500 },
    { street: 'preflop', id: 'opp', action: 'post', total: 1000 },
    { street: 'preflop', id: 'player', action: 'raise', total: 3000 },
    { street: 'preflop', id: 'opp', action: 'call', total: 3000 },
    { street: 'flop', id: 'opp', action: 'check', total: 0 },
    { street: 'flop', id: 'player', action: 'bet', total: 2000 },
    { street: 'flop', id: 'opp', action: 'fold', total: 0 },
  ],
  me: 'player', net: 3000, bigBlind: 1000, boardCards: 3,
});
ok(raiseWin.won && raiseWin.netBB === 3, 'a won hand: won, +3 BB');
ok(raiseWin.preflopChoice && raiseWin.vpip && raiseWin.pfr, 'raising preflop counts as VPIP and PFR');
ok(raiseWin.raises === 1 && raiseWin.bets === 1 && raiseWin.calls === 0, 'one raise and one bet');
ok(raiseWin.sawFlop && !raiseWin.showdown, 'saw the flop, no showdown');

const blindFold = summarizeHand({
  history: [
    { street: 'preflop', id: 'opp', action: 'post', total: 500 },
    { street: 'preflop', id: 'player', action: 'post', total: 1000 },
    { street: 'preflop', id: 'opp', action: 'raise', total: 3000 },
    { street: 'preflop', id: 'player', action: 'fold', total: 1000 },
  ],
  me: 'player', net: -1000, bigBlind: 1000, boardCards: 5,
});
ok(!blindFold.won && blindFold.preflopChoice && !blindFold.vpip, 'a blind post then fold is not VPIP');
ok(!blindFold.sawFlop, 'folding preflop never sees the flop, even if the board ran out');

const allInCall = summarizeHand({
  history: [
    { street: 'preflop', id: 'a', action: 'post', total: 500 },
    { street: 'preflop', id: 'b', action: 'post', total: 1000 },
    { street: 'preflop', id: 'a', action: 'all-in', total: 50000 },
    { street: 'preflop', id: 'b', action: 'all-in', total: 40000 },
  ],
  me: 'b', net: -40000, bigBlind: 1000, boardCards: 5, showdown: true, wonShowdown: false,
});
ok(allInCall.calls === 1 && allInCall.raises === 0, 'an all-in for less than the bet is a call');
ok(allInCall.sawFlop && allInCall.showdown && !allInCall.wonShowdown, 'all-in run-out: saw the flop, lost the showdown');

const scripted = summarizeHand({
  history: [
    { street: 'preflop', id: 'player', action: 'post', total: 500 },
    { street: 'preflop', id: 'opp', action: 'post', total: 1000 },
    { street: 'preflop', id: 'player', action: 'raise', total: 2500 },
    { street: 'preflop', id: 'opp', action: 'call', total: 2500 },
    { street: 'flop', id: 'opp', action: 'bet', total: 2000 },
    { street: 'flop', id: 'player', action: 'call', total: 2000 },
  ],
  me: 'player', net: -4500, bigBlind: 1000, boardCards: 3, countFrom: 4,
});
ok(!scripted.preflopChoice && !scripted.vpip && scripted.raises === 0, 'a Trainer spot\'s set-up raise doesn\'t count as yours');
ok(scripted.calls === 1, 'your own call after the set-up counts');

// ── totals ──
let st = emptyPlayerStats();
st = addHand(st, 'trainer', raiseWin, { decisions: 2, good: 1 });
st = addHand(st, 'bots', blindFold);
st = addHand(st, 'bots', allInCall);
st = addHand(st, 'nope', raiseWin);
const all = modeTotals(st, 'all');
ok(all.hands === 3 && modeTotals(st, 'bots').hands === 2 && modeTotals(st, 'friends').hands === 0, 'hands per mode and in All; unknown modes ignored');
ok(all.handsWon === 1 && all.biggestWin === 3000, 'hands won and biggest win');
ok(all.netBB === 3 - 1 - 40, 'net in big blinds adds up');
const l = statLines(all);
ok(l.winRate === 33 && l.vpip === 67 && l.pfr === 33, 'win rate, VPIP (raise and all-in call) and PFR');
ok(l.aggression === 67, 'aggression: 2 bets/raises out of 3 with the call');
ok(l.showdownWin === 0 && l.accuracy === 50, 'showdowns won and Trainer grade');
ok(statLines(modeTotals(st, 'friends')).winRate === null, 'no hands: percentages are empty, not 0');
ok(addHand(emptyPlayerStats(), 'bots', raiseWin) !== null && emptyPlayerStats().modes.bots.hands === 0, 'adding returns a new object');

// ── saved data ──
const saved = JSON.parse(JSON.stringify(st));
saved.modes.bots.hands = 'junk';
delete saved.modes.friends;
const back = normalizePlayerStats(saved);
ok(back.modes.bots.hands === 0 && back.modes.trainer.hands === 1 && back.modes.friends.hands === 0, 'bad or missing saved values fall back');
ok(normalizePlayerStats(null).modes.trainer.hands === 0, 'nothing saved is empty stats');

// ── play style ──
let tag = emptyPlayerStats();
for (let i = 0; i < STYLE_MIN_HANDS - 1; i++) tag = addHand(tag, 'bots', raiseWin);
ok(playStyle(modeTotals(tag, 'all')) === null, 'no play style before enough hands');
tag = addHand(tag, 'bots', raiseWin);
ok(playStyle(modeTotals(tag, 'all')) === 'Loose-aggressive', 'raising every hand is loose-aggressive');

// ── Bots table hand record ──
const rec = initHandRecord({
  handNum: 1, timestamp: 0, playerPosition: 'BTN', blinds: { sb: 500, bb: 1000 },
  startingStacks: { player: 100000, bots: [{ id: 1, name: 'A', chips: 100000 }, { id: 2, name: 'B', chips: 100000 }] },
  playerHoleCards: [],
});
recordAction(rec, { actor: '1', action: 'blind', amount: 500, street: 'preflop' });
recordAction(rec, { actor: '2', action: 'blind', amount: 1000, street: 'preflop' });
recordAction(rec, { actor: 'player', action: 'raise', amount: 3000, street: 'preflop' });
recordAction(rec, { actor: '1', action: 'fold', amount: 0, street: 'preflop' });
recordAction(rec, { actor: '2', action: 'call', amount: 2000, street: 'preflop' });
recordAction(rec, { actor: '2', action: 'check', amount: 0, street: 'flop' });
recordAction(rec, { actor: 'player', action: 'check', amount: 0, street: 'flop' });
recordAction(rec, { actor: '2', action: 'check', amount: 0, street: 'turn' });
recordAction(rec, { actor: 'player', action: 'bet', amount: 4000, street: 'turn' });
recordAction(rec, { actor: '2', action: 'call', amount: 4000, street: 'turn' });
recordAction(rec, { actor: '2', action: 'check', amount: 0, street: 'river' });
recordAction(rec, { actor: 'player', action: 'check', amount: 0, street: 'river' });
finalizeHandRecord(rec, {
  pot: 14500, won: true, message: '', playerNet: 7500, board: ['As', 'Kd', '7c', '2h', '9s'],
  endStacks: { player: 107500, bots: [{ id: 1, chips: 99500 }, { id: 2, chips: 93000 }] },
});
const b = botsHandSummary(rec);
ok(b.won && b.netBB === 7.5 && b.vpip && b.pfr, 'Bots hand: won 7.5 BB with a preflop raise');
ok(b.showdown && b.wonShowdown && b.sawFlop, 'Bots hand: showdown won');
ok(b.bets === 1 && b.checks === 2 && b.raises === 1, 'Bots hand: actions counted');
ok(botsHandSummary(null) === null, 'no record, no summary');

// ── Friends table view ──
let s = ft.createFriendTable({ bigBlind: 1000, startingStack: 100000 });
s = ft.sitDown(s, 0, { playerId: 'p1', name: 'One' });
s = ft.sitDown(s, 1, { playerId: 'p2', name: 'Two' });
s = ft.startHand(s, () => 0.5);
// Whoever is to act folds: the other player wins the blinds.
const folder = s.seats[s.hand.toAct].playerId;
s = ft.act(s, folder, { type: 'fold' });
for (const pid of ['p1', 'p2']) {
  const v = ft.viewFor(s, pid);
  const sum = friendsHandSummary(v.hand, v.mySeat, v.settings.bigBlind);
  const net = s.seats[v.mySeat].chips - 100000;
  ok(Array.isArray(v.hand.log) && v.hand.log.length >= 3, `Friends view carries the hand's action log (${pid})`);
  ok(sum && sum.net === net && sum.won === (net > 0) && !sum.showdown, `Friends hand from ${pid}'s seat: net ${net}`);
  ok(sum.preflopChoice === (pid === folder) && !sum.vpip, `Friends hand: only the folder made a preflop choice (${pid})`);
}
ok(friendsHandSummary({ players: {}, result: null }, 0, 1000) === null, 'unfinished Friends hand: no summary');

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
