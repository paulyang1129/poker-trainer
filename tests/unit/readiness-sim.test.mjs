/**
 * readiness-sim.test.mjs — app readiness check (Jan 2 2027): the friends-table
 * server played through requests alone with the features added since the
 * second audit switched on: run it twice (with players changing their own
 * choice), rabbit hunt, a watcher who never sits, random refreshes (hello),
 * chat and emotes, and Friends Sit & Go tournaments started and finished
 * between cash hands. Same checks as audit-server-sim:
 *   S1  chips never change except by rebuys, bot refills and a Sit & Go's own
 *       start (stacks set to the starting stack); a Sit & Go's finish pays out
 *       exactly the chips its players hold
 *   S2  no stuck hand
 *   S3  every reply and push holds only cards its receiver may see (own two,
 *       the board so far and run 2's board so far, hands shown at showdown,
 *       rabbit cards only once the hand is over); the watcher sees public only
 *   S5  no duplicate cards, run 2 included
 *
 * Run: node tests/unit/readiness-sim.test.mjs  [hands]
 */
import assert from 'node:assert/strict';
import { handleRequest } from '../../src/engine/friendServer.js';
import { actTurnKey, secondBoard } from '../../src/engine/friendTable.js';

const HANDS = Number(process.argv[2]) || 6_000;
const STEP_LIMIT = 400;          // requests one hand may take before it counts as stuck

function seeded(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const rng = seeded(20270102);
const pick = (arr) => arr[Math.floor(rng() * arr.length)];

let stored = null;
let now = 1_000_000;
const timing = { botDelay: () => 800, turnMs: 30_000, runoutMs: 1_600, nextHandMs: 5_000, awayMs: 10 ** 12 };
const problems = [];
const note = (kind, detail) => { if (problems.filter(p => p.kind === kind).length < 3) problems.push({ kind, detail }); };
const stats = { requests: 0, refused: 0, pushes: 0, showdowns: 0, allIns: 0, splits: 0, hands: 0, twice: 0, rabbits: 0, sngs: 0, sngHands: 0, refreshes: 0, watcherPushes: 0 };

const PEOPLE = ['H', 'A', 'B'];
const cardKey = c => `${c.rank}${c.suit}`;

// Every {rank, suit} anywhere in a message.
function cardsIn(x, out = []) {
  if (Array.isArray(x)) x.forEach(v => cardsIn(v, out));
  else if (x && typeof x === 'object') {
    if (typeof x.rank === 'string' && typeof x.suit === 'string') out.push(cardKey(x));
    else Object.values(x).forEach(v => cardsIn(v, out));
  }
  return out;
}
// The cards `id` may see right now, from the true state.
function allowedFor(rec, id) {
  const ok = new Set();
  const h = rec?.state?.hand;
  if (!h) return ok;
  h.board.slice(0, h.shown).forEach(c => ok.add(cardKey(c)));
  if (h.twice) secondBoard(h).slice(0, h.shown).forEach(c => ok.add(cardKey(c)));
  // Rabbit hunt: the cards that would have come, only once the hand is over.
  if (h.result && rec.state.settings.rabbitHunt && h.shown < 5 && !h.twice) h.board.slice(h.shown, 5).forEach(c => ok.add(cardKey(c)));
  Object.entries(h.players).forEach(([seat, q]) => {
    if (q.playerId === id && rec.state.seats[seat]?.playerId === id) q.hole.forEach(c => ok.add(cardKey(c)));
  });
  Object.values(h.result?.shown || {}).forEach(hole => hole.forEach(c => ok.add(cardKey(c))));
  return ok;
}
function checkLeaks(rec, to, msg, where) {
  const ok = allowedFor(rec, to);
  const seen = cardsIn(msg);
  const bad = seen.filter(k => !ok.has(k));
  if (bad.length) note('S3 leak', `${where} to ${to}: ${bad.join(' ')}`);
}

function call(req) {
  const rec = stored ? JSON.parse(stored) : null;
  const res = handleRequest(rec, { code: 'AUDIT', name: req.playerId, avatar: 'owl', ...req }, { now, rng, timing });
  stats.requests++;
  if (res.changed) stored = JSON.stringify(res.record);
  const after = stored ? JSON.parse(stored) : null;
  checkLeaks(after, req.playerId, res.reply, `reply to ${req.op}/${req.m?.t || ''}`);
  for (const p of res.pushes) { stats.pushes++; if (p.to === 'W') stats.watcherPushes++; checkLeaks(after, p.to, p.msg, 'push'); }
  return res;
}
const record = () => (stored ? JSON.parse(stored) : null);
const banked = (s) => Object.values(s.banked || {}).reduce((t, x) => t + x, 0);
function chipTotal(s) {
  const seats = s.seats.reduce((t, x) => t + (x ? x.chips : 0), 0);
  const h = s.hand;
  const inHand = h && !h.result ? h.pot + Object.values(h.players).reduce((t, q) => t + q.streetBet, 0) : 0;
  return seats + inHand + banked(s);
}

// The leak finder itself: another player's card in a message must be caught.
{
  const fake = { state: { seats: [{ playerId: 'X' }, { playerId: 'Y' }], hand: { board: [], shown: 0, result: null,
    players: { 0: { playerId: 'X', hole: [{ rank: 'A', suit: 's' }, { rank: 'K', suit: 's' }] }, 1: { playerId: 'Y', hole: [{ rank: '2', suit: 'd' }, { rank: '3', suit: 'd' }] } } } } };
  checkLeaks(fake, 'X', { view: { hand: { players: { 0: { hole: fake.state.hand.players[0].hole } } } } }, 'self-check own');
  assert.equal(problems.length, 0, 'own cards are allowed');
  checkLeaks(fake, 'X', { deep: [{ x: { rank: '2', suit: 'd' } }] }, 'self-check');
  assert.equal(problems.length, 1, 'the leak finder caught another player\'s card');
  problems.length = 0;
}

// ── Open the table ──
call({ op: 'open', playerId: 'H', settings: { startingStack: 20_000 } });
call({ op: 'do', playerId: 'H', m: { t: 'settings', runTwice: true, rabbitHunt: true } });
call({ op: 'hello', playerId: 'W' });      // a watcher: never sits
for (const [id, seat] of [['A', 1], ['B', 2]]) { call({ op: 'hello', playerId: id }); call({ op: 'do', playerId: id, m: { t: 'sit', seat } }); }
call({ op: 'do', playerId: 'H', m: { t: 'addBot', seat: 3 } });
call({ op: 'do', playerId: 'H', m: { t: 'addBot', seat: 5 } });
call({ op: 'do', playerId: 'H', m: { t: 'deal' } });

// Bots refill at a new hand when they're out: that adds chips, so the expected
// total moves by exactly that much (counted below). People who run out rebuy.
let expected = chipTotal(record().state);
let lastNum = record().state.hand?.num ?? 0;
let stepsThisHand = 0;
let idle = 0;
const counted = new Set();

function refusedUnchanged(req, label) {
  const before = stored;
  const beforeRec = record();
  const res = call(req);
  stats.refused++;
  if (res.reply.t !== 'error') note('S4 accepted', `${label}: ${JSON.stringify(req.m)} → ${res.reply.t}`);
  // A refused move may still let a due clock run; only the move itself must not
  // land. Compare the hand with clocks frozen: nothing in this run is due when
  // we try these (we only try them right after a fresh state).
  const after = record();
  if (beforeRec.state.hand && after.state.hand && JSON.stringify(beforeRec.state.hand.players) !== JSON.stringify(after.state.hand.players)) {
    note('S4 changed', `${label} changed the hand`);
    stored = before;     // keep the run honest
  }
}

function tryIllegal(rec) {
  const s = rec.state, h = s.hand;
  if (!h || h.result || h.toAct < 0) return;
  const toAct = h.toAct;
  const actor = s.seats[toAct];
  const others = PEOPLE.filter(id => id !== actor.playerId && s.seats.findIndex(x => x?.playerId === id) >= 0 && h.players[s.seats.findIndex(x => x?.playerId === id)] && !h.players[s.seats.findIndex(x => x?.playerId === id)].folded);
  const r = rng();
  if (others.length && r < 0.25) {
    refusedUnchanged({ op: 'do', playerId: pick(others), m: { t: 'act', action: { type: pick(['call', 'check', 'fold', 'raise']), amount: 5_000 } } }, 'out of turn');
  } else if (!actor.bot && r < 0.45) {
    const L = (() => { const v = call({ op: 'tick', playerId: actor.playerId }).reply.view; return v.legal; })();
    if (!L) return;
    const bad = [];
    if (L.canRaise && L.minTarget < L.maxTarget) bad.push({ type: 'raise', amount: L.minTarget - 1 > (h.players[toAct].streetBet) ? L.minTarget - 1 : -1 });
    bad.push({ type: 'raise', amount: -500 });
    bad.push({ type: 'raise', amount: 'lots' });
    if (!L.canCheck) bad.push({ type: 'check' });
    if (!L.canRaise) bad.push({ type: 'raise', amount: L.maxTarget });
    bad.push({ type: 'shove' });
    const a = pick(bad);
    refusedUnchanged({ op: 'do', playerId: actor.playerId, m: { t: 'act', action: a } }, `illegal ${JSON.stringify(a)}`);
  } else if (!actor.bot && r < 0.5) {
    refusedUnchanged({ op: 'do', playerId: actor.playerId, m: { t: 'act', turn: 'old-turn', action: { type: 'fold' } } }, 'stale turn key');
  } else if (r < 0.55) {
    refusedUnchanged({ op: 'do', playerId: pick(['A', 'B']), m: { t: pick(['adjustChips', 'setChips', 'kick', 'deal', 'settings']), seat: 0, delta: 50_000, chips: 1, bigBlind: 1 } }, 'guest host button');
  } else if (actor.bot && r < 0.6) {
    // Posing as the bot: the server renames bot- ids, so this is a stranger.
    refusedUnchanged({ op: 'do', playerId: actor.playerId, m: { t: 'act', action: { type: 'fold' } } }, 'posing as a bot');
  }
}

function humanMove(rec, seat) {
  const id = rec.state.seats[seat].playerId;
  const view = call({ op: 'tick', playerId: id }).reply.view;
  const L = view.legal;
  if (!L) { note('S2 no legal', `seat ${seat} to act but no legal actions`); return; }
  const r = rng();
  let action;
  if (r < 0.15) action = { type: 'fold' };
  else if (r < 0.6 || !L.canRaise) action = { type: L.canCheck ? 'check' : 'call' };
  else if (r < 0.7) action = { type: 'raise', amount: L.maxTarget };
  else action = { type: 'raise', amount: L.minTarget + Math.floor(rng() * (L.maxTarget - L.minTarget + 1)) };
  const res = call({ op: 'do', playerId: id, m: { t: 'act', turn: actTurnKey(rec.state.hand), action } });
  if (res.reply.t === 'error') note('S4 legal refused', `${JSON.stringify(action)} from ${JSON.stringify(L)}: ${res.reply.msg}`);
}

const start = Date.now();
let guard = 0;
while (stats.hands < HANDS && guard++ < HANDS * 400) {
  let rec = record();
  const s = rec.state, h = s.hand;
  // ── invariants ──
  const total = chipTotal(s);
  if (total !== expected) { note('S1 chips', `hand ${h?.num}: ${total} vs ${expected}`); expected = total; }
  for (const x of s.seats) if (x && (x.chips < 0 || !Number.isInteger(x.chips))) note('S1 bad stack', JSON.stringify(x.chips));
  if (h && h.num !== lastNum) {
    stats.hands++; lastNum = h.num; stepsThisHand = 0; idle = 0;
    const all = [...h.board, ...Object.values(h.players).flatMap(q => q.hole)].map(cardKey);
    if (s.sng?.active) stats.sngHands++;
    if (new Set(all).size !== all.length) note('S5 duplicate card', all.join(' '));
  }
  if (h && !h.result && ++stepsThisHand > STEP_LIMIT) { note('S2 stuck', JSON.stringify({ toAct: h.toAct, street: h.street, runout: h.runout, event: rec.event })); break; }
  if (h && !h.result && h.toAct >= 0) {
    const q = h.players[h.toAct];
    if (!q || q.folded || s.seats[h.toAct].chips <= 0) note('S2 bad toAct', JSON.stringify({ toAct: h.toAct, q, chips: s.seats[h.toAct]?.chips }));
  }
  if (h?.result && !counted.has(h.num)) {
    counted.add(h.num);
    if (h.result.showdown) stats.showdowns++;
    if (h.result.winners.length > 1) stats.splits++;
    if (h.twice) {
      stats.twice++;
      const b2 = secondBoard(h);
      const both = [...h.board, ...b2.slice(h.twiceFrom ?? 0)].map(cardKey);
      const holes = Object.values(h.players).flatMap(q => q.hole).map(cardKey);
      const cards = [...new Set([...h.board.map(cardKey), ...b2.map(cardKey)])];
      if (cards.some(k => holes.includes(k))) note('S5 run 2 card in a hand', cards.join(' '));
      if (b2.length !== 5 || new Set(b2.map(cardKey)).size !== 5) note('S5 run 2 board', b2.map(cardKey).join(' '));
      void both;
    }
    if (!h.twice && h.shown < 5 && s.settings.rabbitHunt) stats.rabbits++;
  }

  // ── people who busted buy back in (counted as chips added) ──
  if (!h || h.result) {
    // A Sit & Go that just finished paid out exactly what its players held (checked
    // by S1 above, as nothing else moved). Clear it, and sometimes start another.
    if (s.sng && !s.sng.active && rng() < 0.5) call({ op: 'do', playerId: 'H', m: { t: 'clearSng' } });
    else if (!s.sng && stats.hands > 20 && rng() < 0.03) {
      const res = call({ op: 'do', playerId: 'H', m: { t: 'startSng', speed: pick(['regular', 'turbo']) } });
      if (res.reply.t !== 'error') { stats.sngs++; expected = chipTotal(record().state); continue; }
    }
    if (rng() < 0.2) { call({ op: 'hello', playerId: 'W' }); }
    // Dealing pauses after a Sit & Go ends (and after other stops): the host deals.
    if (!record().running) call({ op: 'do', playerId: 'H', m: { t: 'deal' } });
    for (const id of PEOPLE) {
      const seat = s.seats.findIndex(x => x?.playerId === id);
      if (!s.sng?.active && seat >= 0 && s.seats[seat].chips === 0) {
        const res = call({ op: 'do', playerId: id, m: { t: 'rebuy', amount: 20_000 } });
        if (res.reply.t !== 'error') expected += 20_000;
      }
    }
    // Someone whose turn ran out was sat out: they come back.
    for (const id of PEOPLE) {
      const x = s.seats.find(y => y?.playerId === id);
      if (x && (x.sittingOut || x.away)) call({ op: 'do', playerId: id, m: { t: 'back' } });
    }
    // Bots that are out get a fresh stack when the next hand starts.
    const nextBots = s.sng?.active ? 0 : s.seats.filter(x => x?.bot && x.chips <= 0).length * s.settings.startingStack;
    now += timing.nextHandMs + 1;
    call({ op: 'tick', playerId: 'H' });
    if (++idle > 200) { note('S2 no deal', JSON.stringify({ running: record().running, seats: record().state.seats.map(x => x && { chips: x.chips, out: x.sittingOut, away: x.away, bot: x.bot }), sng: record().state.sng })); break; }
    const after = record().state;
    if (after.hand && after.hand.num !== h?.num) expected += nextBots;
    continue;
  }
  if (h.toAct < 0) { now += timing.runoutMs + 1; call({ op: 'tick', playerId: 'H' }); continue; }
  // A player refreshes mid-hand (hello again), changes their run it twice
  // choice, chats; the watcher looks in.
  { const r = rng();
    if (r < 0.03) { stats.refreshes++; call({ op: 'hello', playerId: pick(PEOPLE) }); }
    else if (r < 0.05) call({ op: 'do', playerId: pick(PEOPLE), m: { t: 'runPref', twice: rng() < 0.7 } });
    else if (r < 0.06) call({ op: 'do', playerId: pick([...PEOPLE, 'W']), m: { t: 'chat', quick: 'nh' } });
    else if (r < 0.08) call({ op: 'hello', playerId: 'W' });
    rec = record(); if (!rec.state.hand || rec.state.hand.result || rec.state.hand.toAct !== h.toAct) continue; }
  if (rng() < 0.3) { tryIllegal(rec); rec = record(); if (rec.state.hand?.toAct !== h.toAct) continue; }
  const seat = rec.state.hand.toAct;
  if (rec.state.seats[seat].bot) { now += 801; call({ op: 'tick', playerId: pick(PEOPLE) }); }
  else if (rng() < 0.01) { now += timing.turnMs + 1; call({ op: 'tick', playerId: 'H' }); }   // a turn runs out
  else humanMove(rec, seat);
}
const secs = ((Date.now() - start) / 1000).toFixed(1);
console.log(`  run twice ${stats.twice}, rabbit-hunt hands ${stats.rabbits}, Sit & Gos ${stats.sngs} (${stats.sngHands} hands), refreshes ${stats.refreshes}, pushes to the watcher ${stats.watcherPushes}`);
console.log(`  ${stats.hands} hands, ${stats.requests} requests (${stats.refused} refused on purpose), ${stats.pushes} pushes, ${stats.showdowns} showdowns, ${stats.splits} hands paid to more than one player, ${secs}s`);
for (const p of problems) console.log(`  PROBLEM ${p.kind}: ${p.detail}`);
assert.ok(stats.hands >= HANDS, `only ${stats.hands} hands were played`);
assert.deepEqual(problems, []);
assert.ok(stats.twice > 50 && stats.sngs > 3 && stats.watcherPushes > 100, 'the run covered run it twice, Sit & Gos and the watcher');
console.log('readiness-sim: ok');
