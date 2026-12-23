// Unit: the Trainer's daily goal, streak and set summary (src/engine/dailyPractice.js).
import { DAILY_GOAL, dayKey, addPracticeSpot, practiceStatus, setSummary, normalizeDays } from '../../src/engine/dailyPractice.js';
import { SITUATIONS } from '../../src/engine/situations.js';

let pass = 0, fail = 0;
const ok = (cond, name) => { if (cond) { pass++; console.log(`  ok   ${name}`); } else { fail++; console.log(`  FAIL ${name}`); } };

const day = (y, m, d, h = 12) => new Date(y, m - 1, d, h).getTime();
const now = day(2026, 12, 23);

let days = {};
for (let i = 0; i < 4; i++) days = addPracticeSpot(days, now);
let st = practiceStatus(days, now);
ok(st.today === 4 && st.left === DAILY_GOAL - 4 && !st.met, '4 spots today, 6 to go');
ok(st.streak === 0, 'no streak yet');

days = { [dayKey(day(2026, 12, 21))]: 12, [dayKey(day(2026, 12, 22))]: 10, [dayKey(now)]: 3 };
st = practiceStatus(days, now);
ok(st.streak === 2, 'yesterday and the day before count while today is still going');
days = { ...days, [dayKey(now)]: 10 };
st = practiceStatus(days, now);
ok(st.met && st.streak === 3, 'reaching today\u2019s goal makes it three days');
st = practiceStatus({ [dayKey(day(2026, 12, 20))]: 10, [dayKey(now)]: 10 }, now);
ok(st.streak === 1, 'a missed day breaks the streak');
ok(practiceStatus({ [dayKey(now)]: 13 }, now).inSet === 3, 'three spots into the second set');
ok(Object.keys(normalizeDays({ bad: 3, '2026-12-01': -1, '2026-12-02': 2 })).length === 1, 'junk days are dropped');

// Set summary.
const a = SITUATIONS[0], b = SITUATIONS[1];
const g = (s, vi, correct) => ({ id: s.id, vi, correct });
const set = [g(a, 0, true), g(b, 0, false), g(a, 1, true), g(b, 1, false), g(a, 0, false), g(a, 0, true), g(b, 0, true), g(a, 1, true), g(a, 0, true), g(a, 1, true)];
const sum = setSummary([g(b, 0, false), ...set]);
ok(sum.played === 10 && sum.right === 7, 'score from the last ten only');
ok(sum.fix && sum.fix.title === b.title, 'the spot missed most is the one to fix');
ok(sum.fix.spots[0].id === b.id && sum.fix.spots.length === b.variants.length, 'drill deals every variant of it');
ok([0, 1].includes(sum.fix.spots[0].vi) && [0, 1].includes(sum.fix.spots[1].vi), 'the missed variants come first');
ok(setSummary(set.map(x => ({ ...x, correct: true }))).fix === null, 'a perfect set has nothing to fix');

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
