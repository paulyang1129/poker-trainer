// Unit: Bots table difficulty levels (src/engine/botLevels.js) — blinds and
// buy-ins rise with the level, levels open with the bank, and each level's
// bots get that level's traits.
import {
  BOT_LEVELS, levelById, minBuyIn, maxBuyIn, levelUnlocked, playableLevelId, shiftTrait, BOT_STACK_BB,
} from '../../src/engine/botLevels.js';
import { createBrain, seededRng } from '../../src/engine/botBrain/index.js';
import { makeBot } from '../../src/engine/botTable.js';
import { suggestBetSize } from '../../src/engine/betSizing.js';
import { simulate, styleStats } from '../../src/engine/botBrain/simTable.js';

let pass = 0, fail = 0;
const ok = (cond, name) => { if (cond) { pass++; console.log(`  ok   ${name}`); } else { fail++; console.log(`  FAIL ${name}`); } };

// ── Stakes ──
ok(BOT_LEVELS.length === 5, 'five levels');
ok(BOT_LEVELS.every((L, i) => i === 0 || L.bb > BOT_LEVELS[i - 1].bb), 'big blinds rise level by level');
ok(BOT_LEVELS.every(L => L.sb * 2 === L.bb), 'small blind is half the big blind');
ok(BOT_LEVELS.every(L => minBuyIn(L) === 100 * L.bb), 'minimum buy-in is 100 big blinds');
ok(BOT_LEVELS[0].sb === 500 && BOT_LEVELS[0].bb === 1000, 'Beginner keeps the old 500/1,000 blinds');
ok(levelById('nope').id === 'beginner', 'unknown level falls back to Beginner');
ok(BOT_LEVELS.map(L => minBuyIn(L)).join() === '100000,500000,2000000,10000000,50000000', 'buy-ins 100K, 500K, 2M, 10M, 50M');
ok(BOT_LEVELS.every((L, i) => i === 0 || minBuyIn(L) >= 4 * minBuyIn(BOT_LEVELS[i - 1])), 'each buy-in is at least 4 times the one below');
ok(BOT_LEVELS.every(L => L.chip && L.chip.rim && L.chip.ins), 'every level has chip colors');
ok(BOT_LEVELS.every(L => maxBuyIn(L) === 250 * L.bb), 'maximum buy-in is 250 big blinds');
ok(BOT_LEVELS.every((L, i) => i === 0 || maxBuyIn(BOT_LEVELS[i - 1]) < minBuyIn(L)), 'a level\'s maximum stays below the next level\'s minimum');

// ── Opening levels with the bank ──
const open1M = BOT_LEVELS.filter(L => levelUnlocked(L, 1_000_000)).map(L => L.id);
ok(open1M.join() === 'beginner,casual', 'a 1,000,000 bank opens Beginner and Casual');
ok(!levelUnlocked(levelById('pros'), 49_999_999) && levelUnlocked(levelById('pros'), 50_000_000), 'Pros opens at 50,000,000');
ok(playableLevelId('pros', 1_000_000) === 'casual', 'a locked level steps down to the highest open one');
ok(playableLevelId('pros', 12_000_000) === 'sharks', 'a 12,000,000 bank reaches Sharks');
ok(playableLevelId('casual', 1_000_000) === 'casual', 'an open level is kept');
ok(playableLevelId('sharks', 50_000) === 'beginner', 'with too few chips for any level, Beginner is shown');

// ── Trait shifts ──
ok(shiftTrait(0.5, 0.1) === 0.6, 'a number adds');
ok(Math.abs(shiftTrait(0.5, { scale: 0.5 }) - 0.25) < 1e-9, 'scale multiplies');
ok(Math.abs(shiftTrait(0.5, { toward: 1, by: 0.5 }) - 0.75) < 1e-9, 'toward pulls part of the way');
ok(shiftTrait(0.4, undefined) === 0.4, 'no rule leaves the trait alone');

const avgTrait = (levelId, k, n = 300) => {
  const rng = seededRng(42);
  let t = 0;
  for (let i = 0; i < n; i++) t += createBrain(undefined, rng, levelId).traits[k];
  return t / n;
};
ok(avgTrait('beginner', 'noise') > avgTrait('pros', 'noise') + 0.05, 'Beginner bots make more careless choices than Pros');
ok(avgTrait('beginner', 'adapt') < 0.2 && avgTrait('pros', 'adapt') > 0.85, 'Pros adjust to you; Beginners hardly notice');
ok(avgTrait('beginner', 'sticky') > avgTrait('pros', 'sticky') + 0.15, 'Beginners call far more than Pros');
ok(avgTrait('pros', 'discipline') > 0.85 && avgTrait('beginner', 'discipline') < 0.6, 'Pros keep their cool; Beginners tilt');
ok(avgTrait('beginner', 'sizeTell') > 0.4 && avgTrait('pros', 'sizeTell') < 0.02, 'only weaker bots give their hand away with bet size');
{
  const b = createBrain(undefined, seededRng(3), 'sharks');
  ok(b.levelId === 'sharks' && b.equityScale > 1, 'a bot remembers its level and how carefully it reads equity');
  const plain = createBrain(undefined, seededRng(3));
  ok(plain.levelId === undefined && plain.equityScale === 1, 'a bot with no level plays as before');
  const pinned = createBrain('nit', seededRng(3), null);
  ok(pinned.styleId === 'nit', 'a pinned test style ignores levels');
}

// ── Table seats and advice at a level ──
ok(makeBot(0, 'sharks').chips === BOT_STACK_BB * 100_000, 'Sharks bots sit with 1,000 of the level\'s big blinds');
ok(makeBot(0, 'beginner').chips === 1_000_000, 'Beginner bots sit with 1,000,000 as before');
ok(makeBot(0, 'pros').brain.levelId === 'pros', 'table bots are drawn for the table\'s level');
ok(suggestBetSize({ street: 'preflop', tableBet: 100_000, bigBlind: 100_000 }).to === 300_000, 'open-size advice uses the table\'s big blind');
ok(suggestBetSize({ street: 'preflop', tableBet: 1000 }).to === 3000, 'open-size advice defaults to 1,000 big blinds');

// ── Tougher is tougher: Pros beat Beginners at a mixed table ──
{
  const net = { beginner: 0, pros: 0 };
  for (const seed of [11, 12]) {
    const players = ['beginner', 'pros', 'beginner', 'pros', 'beginner', 'pros'].map((level, k) => ({ level, id: `${level}${k}` }));
    for (const row of styleStats(simulate({ players, hands: 1200, seed }))) net[row.level] += row.bbPer100;
  }
  ok(net.pros > net.beginner, `Pros out-win Beginners (${(net.pros / 6).toFixed(0)} vs ${(net.beginner / 6).toFixed(0)} bb/100)`);
}

console.log(`${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
