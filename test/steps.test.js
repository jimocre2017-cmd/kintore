/* 歩数：7日平均の集計。node test/steps.test.js */
var assert = require('assert'), CL = require('../cardio-lib.js');
var s = CL.stepsSummary([
  { date: '2026/12/06', steps: 99999 }, // 今日は数えない
  { date: '2026/12/05', steps: 8000 }, { date: '2026/11/29', steps: 6000 },
  { date: '2026/11/28', steps: 5000 }, { date: '2026/11/22', steps: 7000 }, { date: '2026/11/21', steps: 1 }
], [{ date: '2026/12/01', km: 3 }, { date: '2026/12/01', km: 2 }], '2026/12/06');
assert.deepStrictEqual([s.avg, s.days, s.prevAvg, s.prevDays, s.cardioDays], [7000, 2, 6000, 2, 1]);
assert.strictEqual(CL.stepsSummary(undefined, [], '2026/12/06').avg, null);
console.log('steps: ok');
