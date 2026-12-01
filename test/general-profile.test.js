/* 一般向け（目的：記録だけ・体作り・減量）の切り替え。node test/general-profile.test.js */
var assert = require('assert'), path = require('path');
var RL = require(path.join(__dirname, '..', 'roadmap-lib.js'));
if (!RL || !RL.sync) { var vm = require('vm'), fs = require('fs'), sb = {}; vm.createContext(sb); vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'roadmap-lib.js'), 'utf8') + ';this.RL=RoadmapLib;', sb); RL = sb.RL; }
var body = { date: '2026/12/01', weightKg: 55, fatPct: 28, bmr: 1200 };
function goals() { return RL.autoMealGoals(body); }

// 持ち主（既定）：個人プランのまま
RL.sync(null);
assert.ok(!RL.ROADMAP.general, '既定は持ち主のプラン');
assert.strictEqual(RL.ROADMAP.phases[0].targets.fatPct, 15);
var owner = goals();

// 記録だけ：目標・助言・点検を出さない
RL.sync({ preset: 'general', purpose: 'record' });
assert.ok(RL.ROADMAP.general);
assert.strictEqual(goals(), null);
assert.deepStrictEqual(RL.advice({ date: '2026/12/01', fat7: { avg: 10, days: 7 } }), []);
assert.strictEqual(RL.approach({ fat7: { avg: 20, days: 7 } }), null);
assert.strictEqual(RL.brief('2026/12/01', {}, null, {}), null);
assert.strictEqual(RL.phaseSets('', 'cut'), null, '持ち主の胸・脚のセット数を当てはめない');

// 減量：消費（基礎代謝×1.35＝1620）の80〜90%、下限は基礎代謝
RL.sync({ preset: 'general', purpose: 'cut' });
var c = goals();
assert.strictEqual(c.goals.kcalMin, 1300);
assert.strictEqual(c.goals.kcalMax, 1460);
assert.ok(c.goals.kcalMin >= 1200, '基礎代謝を割らない');
assert.ok(!/マスタープラン/.test(c.summary), '一般向けの説明にマスタープランと書かない');
assert.notStrictEqual(c.goals.proteinMin, owner.goals.proteinMin, '持ち主のたんぱく質係数を使わない');
assert.strictEqual(RL.adjustCfg('', 'cut', null, body, RL.energy(body)).mode, 'cut');

// 体作り：消費の100〜110%
RL.sync({ preset: 'general', purpose: 'build' });
var b = goals();
assert.strictEqual(b.goals.kcalMin, 1620);
assert.strictEqual(b.goals.kcalMax, 1780);
assert.strictEqual(RL.adjustCfg('', 'cut', null, body, RL.energy(body)).mode, 'bulk');

// 目標の体脂肪率の下限
assert.strictEqual(RL.goalFatFloor('F'), 18);
assert.strictEqual(RL.goalFatFloor('M'), 10);
assert.strictEqual(RL.goalFatFloor(''), 18, '未入力は高めの値');

// 戻すと持ち主のプランに戻る
RL.sync(null);
assert.deepStrictEqual(goals().goals, owner.goals);
console.log('general-profile: OK');
