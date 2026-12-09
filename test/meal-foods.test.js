/* 覚えた品目を【名前】×N で「食べたもの」に足していく書き方。node test/meal-foods.test.js */
var vm = require('vm'), fs = require('fs'), path = require('path'), assert = require('assert');
var M = require('../meal-lib.js'), n = 0;
function t(name, fn) { fn(); n++; console.log('ok  ' + name); }
var F = [
  { id: 'f1', name: 'ドンキのレンチンご飯', kcal: 300, protein: 5, fat: 1, carbs: 68 },
  { id: 'f2', name: '簡易プロテインシェイク', kcal: 120, protein: 24, fat: 1.5, carbs: 3 },
  { id: 'f3', name: '野沢菜爆弾', kcal: 40, protein: 2, fat: 1, carbs: 6 }
];

t('ボタンを押した順に足し、同じ品目を続けて押すと ×2、×3', function () {
  var s = '';
  s = M.appendFood(s, 'ドンキのレンチンご飯'); assert.strictEqual(s, '【ドンキのレンチンご飯】');
  s = M.appendFood(s, '簡易プロテインシェイク'); s = M.appendFood(s, '簡易プロテインシェイク'); assert.strictEqual(s, '【ドンキのレンチンご飯】、【簡易プロテインシェイク】×2');
  s = M.appendFood(s, '簡易プロテインシェイク'); assert.strictEqual(s, '【ドンキのレンチンご飯】、【簡易プロテインシェイク】×3');
  s = M.appendFood(s, '野沢菜爆弾'); assert.strictEqual(s, '【ドンキのレンチンご飯】、【簡易プロテインシェイク】×3、【野沢菜爆弾】');
});
t('手で書いた文章の後ろ・「ラベル：」の後ろにも自然につながる', function () {
  assert.strictEqual(M.appendFood('全卵1個', '野沢菜爆弾'), '全卵1個、【野沢菜爆弾】');
  assert.strictEqual(M.appendFood('野菜スープ：', '野沢菜爆弾'), '野菜スープ：【野沢菜爆弾】');
  assert.strictEqual(M.appendFood('【野沢菜爆弾】ｘ２', '野沢菜爆弾'), '【野沢菜爆弾】×3');
});
t('全部が覚えた品目なら、登録値の合計（AIなし）', function () {
  var p = M.parseFoods('【ドンキのレンチンご飯】、【簡易プロテインシェイク】×2', F);
  assert.ok(p.allKnown); assert.deepStrictEqual(p.free, []);
  assert.deepStrictEqual(p.total, { kcal: 540, protein: 53, fat: 4, carbs: 74 });
});
t('例：野菜スープ：【野沢菜爆弾】ｘ２、全卵１個 → 品目は登録値、全卵だけAIへ', function () {
  var p = M.parseFoods('野菜スープ：【野沢菜爆弾】ｘ２、全卵１個', F);
  assert.strictEqual(p.known.length, 1); assert.strictEqual(p.known[0].mul, 2); assert.strictEqual(p.known[0].label, '野菜スープ');
  assert.deepStrictEqual(p.free, ['全卵１個']); assert.ok(!p.allKnown);
  assert.strictEqual(p.total.kcal, 80);
});
t('倍率の書き方：×・x・ｘ・*・全角数字・小数', function () {
  ['×1.5', 'x1.5', 'ｘ１．５', '*1.5', ' × 1.5'].forEach(function (m) { assert.strictEqual(M.parseFoods('【野沢菜爆弾】' + m, F).known[0].mul, 1.5, m); });
});
t('改行・＋・カンマでも区切れる。【】の無い文章は今までどおり全部AIへ', function () {
  assert.strictEqual(M.parseFoods('【野沢菜爆弾】\n【ドンキのレンチンご飯】＋【簡易プロテインシェイク】', F).known.length, 3);
  var p = M.parseFoods('トースト2枚、目玉焼き', F);
  assert.strictEqual(p.known.length, 0); assert.deepStrictEqual(p.free, ['トースト2枚', '目玉焼き']);
});
t('登録の無い【名前】はふつうの文章としてAIへ。「と」のつなぎは消すが語頭は消さない', function () {
  assert.deepStrictEqual(M.parseFoods('【謎のパン】', F).free, ['謎のパン']);
  assert.deepStrictEqual(M.parseFoods('とんかつと【野沢菜爆弾】', F).free, ['とんかつ']);
});
t('mergeKnown：AIの結果に登録品目の分を足す。内訳の行も作る', function () {
  var p = M.parseFoods('【野沢菜爆弾】×2、全卵1個', F);
  var ai = { items: [{ name: '全卵', amount: '1個', kcal: 76, protein: 6.2, fat: 5.2, carbs: 0.2, line: '全卵（1個） 76kcal' }], total: { kcal: 76, protein: 6.2, fat: 5.2, carbs: 0.2 }, confidence: '中', note: '' };
  var r = M.mergeKnown(p, ai);
  assert.strictEqual(r.items.length, 2); assert.strictEqual(r.items[0].name, '野沢菜爆弾'); assert.ok(/【野沢菜爆弾】（×2） 80kcal/.test(r.items[0].line));
  assert.deepStrictEqual(r.total, { kcal: 156, protein: 10.2, fat: 7.2, carbs: 12.2 });
  assert.strictEqual(r.confidence, '中');
  var only = M.mergeKnown(M.parseFoods('【野沢菜爆弾】', F), null);
  assert.strictEqual(only.confidence, '高'); assert.strictEqual(only.total.kcal, 40);
});

/* サーバー（Meal.gs の mealEstimate）：【】の品目はAIに渡さず、残りだけ見積もる */
var calls = [];
var sb = { console: console, Math: Math, Date: Date, JSON: JSON, Object: Object, Array: Array, Number: Number, String: String, isNaN: isNaN, MealLib: M,
  MEAL_TYPES: ['朝食', '昼食', '夕食', '間食', 'その他'],
  mealFoods_: function () { return F; },
  aiCached_: function (kind, key, force, fn) { return fn(); },
  gemini_: function (sys, user) { calls.push(user); return { items: [{ name: '全卵', amount: '1個', kcal: 76, protein: 6.2, fat: 5.2, carbs: 0.2 }], confidence: '中', note: '' }; }
};
vm.createContext(sb);
var src = fs.readFileSync(path.join(__dirname, '..', 'gas', 'Meal.gs'), 'utf8');
vm.runInContext(src.slice(src.indexOf('function mealEstimateSystem_()'), src.indexOf('/* ============================================================\n * 食事の相談')), sb);
t('サーバー：全部が品目ならAIを呼ばない', function () {
  calls = [];
  var r = sb.mealEstimate({ text: '【ドンキのレンチンご飯】、【簡易プロテインシェイク】×2', type: '昼食' });
  assert.strictEqual(calls.length, 0); assert.strictEqual(r.total.kcal, 540); assert.strictEqual(r.items.length, 2);
});
t('サーバー：混ざっていれば【】以外だけAIへ渡し、合計する', function () {
  calls = [];
  var r = sb.mealEstimate({ text: '野菜スープ：【野沢菜爆弾】ｘ２、全卵１個', type: '夕食' });
  assert.strictEqual(calls.length, 1);
  assert.ok(/食事の内容：\n全卵１個\n/.test(calls[0]), calls[0]); assert.ok(!/【野沢菜爆弾】/.test(calls[0].split('登録済みの品目')[0]));
  assert.strictEqual(r.total.kcal, 156); assert.strictEqual(r.items[0].name, '野沢菜爆弾');
});
t('サーバー：【】が無ければ今までどおり（文章そのまま）', function () {
  calls = [];
  var r = sb.mealEstimate({ text: '全卵1個', type: '朝食' });
  assert.ok(/食事の内容：\n全卵1個/.test(calls[0])); assert.strictEqual(r.total.kcal, 76);
});
console.log(n + ' tests passed');
