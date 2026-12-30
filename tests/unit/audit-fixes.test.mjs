/**
 * audit-fixes.test.mjs — regression tests for the bugs the Dec 30 full audit fixed.
 * Each check is named after its row in AUDIT.md's bug log.
 *
 * Run: node tests/unit/audit-fixes.test.mjs
 */
import assert from 'node:assert/strict';
import { handleRequest } from '../../src/engine/friendServer.js';

let passed = 0, failed = 0;
const t = (name, fn) => {
  try { fn(); passed++; console.log(`  ok   ${name}`); }
  catch (e) { failed++; console.log(`  FAIL ${name}\n       ${e.stack.split('\n').slice(0, 3).join('\n       ')}`); }
};
function seeded(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6D2B79F5) >>> 0; let x = a; x = Math.imul(x ^ (x >>> 15), x | 1); x ^= x + Math.imul(x ^ (x >>> 7), x | 61); return ((x ^ (x >>> 14)) >>> 0) / 4294967296; };
}
function server() {
  let stored = null, now = 1_000_000;
  const rng = seeded(3);
  const timing = { botDelay: () => 500, turnMs: 30_000, runoutMs: 1_000, nextHandMs: 2_000, awayMs: 10 ** 12 };
  const call = (req) => {
    const res = handleRequest(stored ? JSON.parse(stored) : null, { code: 'FIXES', name: req.playerId, avatar: 'owl', ...req }, { now, rng, timing });
    if (res.changed) stored = JSON.stringify(res.record);
    return res;
  };
  return { call, record: () => JSON.parse(stored), later: (ms) => { now += ms; } };
}

t('B1 bots the host removes don\u2019t stay in the table\u2019s record', () => {
  const s = server();
  s.call({ op: 'open', playerId: 'H', settings: { startingStack: 5_000 } });
  s.call({ op: 'hello', playerId: 'A' });
  s.call({ op: 'do', playerId: 'A', m: { t: 'sit', seat: 1 } });
  s.call({ op: 'do', playerId: 'H', m: { t: 'deal' } });
  // The host adds a bot, it plays a hand or two, the host takes it away again: 40 times.
  for (let round = 0; round < 40; round++) {
    s.call({ op: 'do', playerId: 'H', m: { t: 'addBot', seat: 2 } });
    for (let i = 0; i < 60; i++) {
      s.later(600);
      const v = s.call({ op: 'tick', playerId: 'H' }).reply.view;
      const mine = v.hand && !v.hand.result && v.hand.toAct === v.mySeat;
      const a = s.call({ op: 'tick', playerId: 'A' }).reply.view;
      const theirs = a.hand && !a.hand.result && a.hand.toAct === a.mySeat;
      if (mine) s.call({ op: 'do', playerId: 'H', m: { t: 'act', action: { type: v.legal.canCheck ? 'check' : 'call' } } });
      if (theirs) s.call({ op: 'do', playerId: 'A', m: { t: 'act', action: { type: a.legal.canCheck ? 'check' : 'call' } } });
    }
    s.call({ op: 'do', playerId: 'H', m: { t: 'removeBot', seat: 2 } });
    for (let i = 0; i < 10; i++) { s.later(3_000); s.call({ op: 'tick', playerId: 'H' }); }
  }
  const rec = s.record();
  assert.ok(rec.state.handNum >= 15, `${rec.state.handNum} hands were dealt`);
  const seatedBots = rec.state.seats.filter(x => x?.bot).map(x => x.playerId);
  assert.ok(Object.keys(rec.brains).every(id => seatedBots.includes(id)), `brains kept for ${Object.keys(rec.brains).length} bots, ${seatedBots.length} seated`);
  assert.ok(Object.keys(rec.reads.players).length <= 4, `reads kept for ${Object.keys(rec.reads.players).length} players`);
  assert.ok(JSON.stringify(rec).length < 20_000, `record is ${JSON.stringify(rec).length} characters`);
});

console.log(`\naudit-fixes: ${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
