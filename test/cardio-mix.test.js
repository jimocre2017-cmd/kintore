/* ウォーク＆ジョグ（歩き＋ジョグの組み合わせ）の消費カロリー。サーバーと端末の一致も確認。node test/cardio-mix.test.js */
var vm = require('vm'), fs = require('fs'), path = require('path'), assert = require('assert');
var CL = require('../cardio-lib.js');
var root = path.join(__dirname, '..');
var ctx = vm.createContext({ console: console, JSON: JSON, Math: Math, Date: Date, Object: Object, Array: Array, String: String, Number: Number, isNaN: isNaN,
  SpreadsheetApp: { getActiveSpreadsheet: function () { return { getSheetByName: function () { return null; } }; } }, Utilities: { formatDate: function () { return '2026/12/09'; } } });
vm.runInContext(fs.readFileSync(path.join(root, 'gas', 'Code.gs'), 'utf8'), ctx);
vm.runInContext(fs.readFileSync(path.join(root, 'gas', 'Cardio.gs'), 'utf8'), ctx);
var n = 0;
function t(name, fn) { fn(); n++; console.log('ok  ' + name); }
function near(a, b, eps) { assert.ok(Math.abs(a - b) <= (eps || 1e-6), a + ' vs ' + b); }
var MIX = 'ウォーク＆ジョグ';

t('種類の一覧にウォーク＆ジョグがある', function () { assert.ok(ctx.CTYPES.indexOf(MIX) >= 0); assert.strictEqual(CL.MIX, MIX); });

t('ジョグ時間なし：平均時速から割合を逆算（12/02の実例 6.5km/64分 → 6.1km/h）', function () {
  var sp = CL.mixSplit({ type: MIX, km: 6.5, mins: 64 }, {});
  var avg = 6.5 / (64 / 60), f = (avg - 5) / (8 - 5);
  assert.ok(sp.estimated);
  near(sp.jogMin, 64 * f); near(sp.walkMin + sp.jogMin, 64);
  near(sp.walkKm + sp.jogKm, 6.5, 1e-9);
  // 歩きの部分は5km/h、ジョグは8km/h
  near(sp.walkKm / (sp.walkMin / 60), 5); near(sp.jogKm / (sp.jogMin / 60), 8);
});

t('ジョグ時間ありなら入力どおりに分ける（ジョグ15分＝2km、残り4.5kmを49分で歩き）', function () {
  var sp = CL.mixSplit({ type: MIX, km: 6.5, mins: 64, jogMin: 15 }, {});
  assert.ok(!sp.estimated);
  near(sp.jogKm, 2); near(sp.walkKm, 4.5); near(sp.walkMin, 49);
});

t('入力どおりだと歩きが速すぎ／遅すぎになる時は推定に切り替える', function () {
  var sp = CL.mixSplit({ type: MIX, km: 6.5, mins: 64, jogMin: 1 }, {}); // 歩き 6.37km/63分 → 6.07km/h は範囲内
  assert.ok(!sp.estimated);
  var sp2 = CL.mixSplit({ type: MIX, km: 9, mins: 64, jogMin: 2 }, {}); // 歩き 8.7km/62分 → 8.4km/h はあり得ない
  assert.ok(sp2.estimated);
});

t('平均が歩きの時速以下なら全部歩き、ジョグの時速以上なら全部ジョグ', function () {
  var a = CL.mixSplit({ type: MIX, km: 4, mins: 60 }, {}); assert.strictEqual(a.jogMin, 0);
  var b = CL.mixSplit({ type: MIX, km: 9, mins: 60 }, {}); assert.strictEqual(b.walkMin, 0);
});

t('消費kcal：歩きだけで計算した時より多く、全部ジョグより少ない', function () {
  var w = 64.5, l = { type: MIX, km: 6.5, mins: 64 };
  var mix = CL.kcalOf(l, w, {}), walk = CL.kcalOf({ type: 'ウォーキング', km: 6.5, mins: 64 }, w, {}), run = Math.round(CL.metOf('ランニング', 8) * w * 64 / 60);
  assert.ok(mix > walk && mix < run, [walk, mix, run].join(' < '));
});

t('平均6.4km/h未満の「ランニング」はウォーク＆ジョグとして計算（6.0METの頭打ちで多く出すのを防ぐ）', function () {
  var w = 64.5, r = { type: 'ランニング', km: 6.5, mins: 64 };
  assert.ok(CL.isMix(r));
  assert.strictEqual(CL.kcalOf(r, w, {}), CL.kcalOf({ type: MIX, km: 6.5, mins: 64 }, w, {}));
  assert.ok(!CL.isMix({ type: 'ランニング', km: 5, mins: 30 })); // 10km/h はそのまま
  assert.ok(!CL.isMix({ type: 'ウォーキング', km: 6.5, mins: 64 }));
});

t('距離か時間が欠けたら歩きの時速で補う。両方無ければ0', function () {
  assert.strictEqual(CL.kcalOf({ type: MIX, km: 0, mins: 0 }, 65, {}), 0);
  assert.ok(CL.kcalOf({ type: MIX, km: 0, mins: 30 }, 65, {}) > 0);
  assert.ok(CL.kcalOf({ type: MIX, km: 2.5, mins: 0 }, 65, {}) > 0);
});

t('設定の時速を変えると割合が変わる', function () {
  var a = CL.mixSplit({ type: MIX, km: 6.5, mins: 64 }, { 'kcal_ウォーク＆ジョグ歩き時速': 5.5 });
  var b = CL.mixSplit({ type: MIX, km: 6.5, mins: 64 }, {});
  assert.ok(a.jogMin < b.jogMin); // 歩きが速い前提なら、同じ平均時速に必要なジョグは短い
});

t('サーバー（Cardio.gs）と端末（cardio-lib.js）の結果が全パターンで一致', function () {
  var types = [MIX, 'ランニング', 'ウォーキング'], kms = [0, 1, 2.6, 5.34, 6.5, 9, 12], mins = [0, 10, 30, 52, 64, 90], jogs = [null, 0, 5, 15, 40, 200], sts = [{}, { 'kcal_ウォーク＆ジョグ歩き時速': 5.5, 'kcal_ランニング既定時速': 9 }];
  types.forEach(function (ty) { kms.forEach(function (km) { mins.forEach(function (m) { jogs.forEach(function (j) { sts.forEach(function (st) { [55, 64.5, 80].forEach(function (w) {
    var l = { type: ty, km: km, mins: m, jogMin: j };
    assert.strictEqual(ctx.cardioKcalOf_(l, st, w), CL.kcalOf(l, w, st), JSON.stringify([l, st, w]));
    assert.strictEqual(ctx.cardioIsMix_(l), CL.isMix(l));
  }); }); }); }); }); });
});

t('集計：ウォーク＆ジョグは別に数える', function () {
  var a = CL.aggregate([{ date: '2026/12/02', type: MIX, km: 6.5, mins: 64 }, { date: '2026/12/05', type: 'ウォーキング', km: 4.8, mins: 67 }], '2026/12/01', '2026/12/07');
  assert.strictEqual(a.mix.count, 1); assert.strictEqual(a.walk.count, 1); assert.strictEqual(a.run.count, 0);
  assert.strictEqual(a.mix.km, 6.5);
});
console.log(n + ' tests passed');
