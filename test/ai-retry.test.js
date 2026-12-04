/* Gemini 呼び出しの再試行（500/503・通信の例外・空や途中で切れた応答・50秒の上限）と、食事の見積もりの空結果をキャッシュしないこと。node test/ai-retry.test.js */
var vm = require('vm'), fs = require('fs'), path = require('path'), assert = require('assert');
var src = fs.readFileSync(path.join(__dirname, '..', 'gas', 'AiTrainer.gs'), 'utf8');
function env() {
  var props = { GEMINI_API_KEY: 'k' }, sleeps = [], fetches = [], script = [], clock = { t: 0 };
  var models = ['models/gemini-3.6-flash', 'models/gemini-3.5-flash', 'models/gemini-3.6-flash-lite'];
  var FakeDate = function () { return new Date(clock.t); }; FakeDate.now = function () { return clock.t; };
  var sb = {
    console: console, JSON: JSON, Math: Math, Date: FakeDate, Object: Object, Array: Array, String: String, Number: Number, isNaN: isNaN,
    PropertiesService: { getScriptProperties: function () { return { getProperty: function (k) { return props[k] === undefined ? null : props[k]; }, setProperty: function (k, v) { props[k] = String(v); }, deleteProperty: function (k) { delete props[k]; } }; } },
    Utilities: { sleep: function (ms) { sleeps.push(ms / 1000); clock.t += ms; }, formatDate: function () { return sb._pday; } }, _pday: '2026-12-03',
    UrlFetchApp: { fetch: function (url, opt) {
      fetches.push(url);
      if (/\/models\?pageSize/.test(url)) return resp(200, { models: models.map(function (n) { return { name: n, supportedGenerationMethods: ['generateContent'] }; }) });
      return script.shift()(url, opt);
    } }
  };
  function resp(code, obj) { return { getResponseCode: function () { return code; }, getContentText: function () { return typeof obj === 'string' ? obj : JSON.stringify(obj); } }; }
  vm.createContext(sb); vm.runInContext(src, sb);
  var e = {
    sb: sb, sleeps: sleeps, clock: clock, props: props, resp: resp,
    ok: function () { return function () { return resp(200, { candidates: [{ content: { parts: [{ text: '{"a":1}' }] } }] }); }; },
    code: function (c) { return function () { return resp(c, { error: { message: 'overloaded' } }); }; },
    empty: function () { return function () { return resp(200, { candidates: [{ content: { parts: [] }, finishReason: 'MAX_TOKENS' }] }); }; },
    cut: function () { return function () { return resp(200, { candidates: [{ content: { parts: [{ text: '{"items":[{"name":"ご' }] } }] }); }; },
    boom: function (ms) { return function () { clock.t += ms || 0; throw new Error('Timeout: https://generativelanguage.googleapis.com'); }; },
    e429: function (daily) { return function () { return resp(429, { error: { message: 'q', details: [{ '@type': 'type.googleapis.com/google.rpc.QuotaFailure', violations: [{ quotaId: daily ? 'PerDayX' : 'PerMinuteX' }] }] } }); }; },
    queue: function () { Array.prototype.slice.call(arguments).forEach(function (f) { script.push(f); }); },
    gen: function () { return fetches.filter(function (u) { return /:generateContent/.test(u); }).map(function (u) { return u.match(/models\/([^:]+):/)[1]; }); }
  };
  return e;
}
var n = 0; function t(name, fn) { fn(); n++; console.log('ok  ' + name); }

// 既存の振る舞い（ai-guard.test.js と同じ）
t('429毎分：5→10秒で再試行', function () { var e = env(); e.queue(e.e429(), e.e429(), e.ok()); assert.strictEqual(e.sb.gemini_('s', 'u').a, 1); assert.deepStrictEqual(e.sleeps, [5, 10]); });
t('429日次：待たずに軽量へ', function () { var e = env(); e.queue(e.e429(true), e.ok()); e.sb.gemini_('s', 'u'); assert.deepStrictEqual(e.gen(), ['gemini-3.6-flash', 'gemini-3.6-flash-lite']); assert.deepStrictEqual(e.sleeps, []); });
t('429日次が両方：1日の上限メッセージ・2回', function () { var e = env(); e.queue(e.e429(true), e.e429(true)); assert.throws(function () { e.sb.gemini_('s', 'u'); }, /1日/); assert.strictEqual(e.gen().length, 2); });
t('429毎分が続く：5回で終わる', function () { var e = env(); e.queue(e.e429(), e.e429(), e.e429(), e.e429(), e.e429()); assert.throws(function () { e.sb.gemini_('s', 'u'); }, /待って/); assert.strictEqual(e.gen().length, 5); });
t('403はやり直さない', function () { var e = env(); e.queue(e.code(403)); assert.throws(function () { e.sb.gemini_('s', 'u'); }, /API キーが無効/); assert.strictEqual(e.gen().length, 1); });

// 新しい振る舞い
t('503：待たずにすぐもう一方のモデルへ切り替えて成功', function () { var e = env(); e.queue(e.code(503), e.ok()); assert.strictEqual(e.sb.gemini_('s', 'u').a, 1); assert.deepStrictEqual(e.sleeps, []); assert.deepStrictEqual(e.gen(), ['gemini-3.6-flash', 'gemini-3.6-flash-lite']); });
t('503が両方のモデルで出る：切替後のモデルを2秒→4秒で再試行', function () { var e = env(); e.queue(e.code(503), e.code(503), e.code(503), e.ok()); assert.strictEqual(e.sb.gemini_('s', 'u').a, 1); assert.deepStrictEqual(e.sleeps, [2, 4]); assert.deepStrictEqual(e.gen(), ['gemini-3.6-flash', 'gemini-3.6-flash-lite', 'gemini-3.6-flash-lite', 'gemini-3.6-flash-lite']); });
t('軽量モデルが503：メインへすぐ切り替える', function () { var e = env(); e.queue(e.code(503), e.ok()); e.sb.gemini_('s', 'u', null, null, { lite: true }); assert.deepStrictEqual(e.gen(), ['gemini-3.6-flash-lite', 'gemini-3.6-flash']); assert.deepStrictEqual(e.sleeps, []); });
t('503が全部：混雑のメッセージ', function () { var e = env(); for (var i = 0; i < 8; i++) e.queue(e.code(503)); assert.throws(function () { e.sb.gemini_('s', 'u'); }, /混雑/); assert.ok(e.gen().length <= 6); });
t('空の応答（MAX_TOKENS）：同じモデルでやり直して成功', function () { var e = env(); e.queue(e.empty(), e.ok()); assert.strictEqual(e.sb.gemini_('s', 'u').a, 1); assert.strictEqual(e.gen().length, 2); });
t('途中で切れたJSONが続く：もう一方のモデルで成功', function () { var e = env(); e.queue(e.cut(), e.cut(), e.ok()); e.sb.gemini_('s', 'u'); assert.deepStrictEqual(e.gen(), ['gemini-3.6-flash', 'gemini-3.6-flash', 'gemini-3.6-flash-lite']); });
t('読めない応答が全部：読み取れないメッセージで3回まで', function () { var e = env(); e.queue(e.cut(), e.cut(), e.cut(), e.cut()); assert.throws(function () { e.sb.gemini_('s', 'u'); }, /読み取れません/); assert.strictEqual(e.gen().length, 3); });
t('通信の例外（タイムアウト）：受け止めて再試行して成功', function () { var e = env(); e.queue(e.boom(5000), e.ok()); assert.strictEqual(e.sb.gemini_('s', 'u').a, 1); });
t('通信の例外が続く：接続できないメッセージ（生の例外にしない）', function () { var e = env(); e.queue(e.boom(), e.boom(), e.boom(), e.boom()); assert.throws(function () { e.sb.gemini_('s', 'u'); }, /接続できませんでした/); });
t('50秒を過ぎたらやり直さない（アプリ側の待ち時間を超えない）', function () { var e = env(); e.queue(e.boom(55000), e.ok()); assert.throws(function () { e.sb.gemini_('s', 'u'); }, /接続できませんでした/); assert.strictEqual(e.gen().length, 1); });
t('fast：thinking非対応の400は従来どおり切替', function () {
  var e = env(), seen = [];
  function r(c) { return function (u, o) { seen.push(JSON.parse(o.payload).generationConfig.thinkingConfig || null); return c === 200 ? e.ok()() : e.resp(400, { error: { message: 'Unknown name "thinking_level"' } }); }; }
  e.queue(r(400), r(400), r(200)); e.sb.gemini_('s', 'u', null, null, { fast: true });
  assert.deepStrictEqual(seen, [{ thinkingLevel: 'low' }, { thinkingBudget: 512 }, null]);
});

// 食事の見積もり（Meal.gs の mealEstimate）：内訳が空の結果は作り直し、保存しない
(function () {
  var msrc = fs.readFileSync(path.join(__dirname, '..', 'gas', 'Meal.gs'), 'utf8');
  var i = msrc.indexOf('function mealEstimateSystem_()'), j = msrc.indexOf('/* ============================================================\n * 食事の相談');
  var optsSeen = [];
  function mk(replies) {
    var store = {}, calls = 0; optsSeen.length = 0;
    var sb = { Math: Math, JSON: JSON, String: String, Number: Number, isNaN: isNaN, Object: Object,
      MEAL_TYPES: ['朝食', '昼食', '夕食', '間食', '飲酒', 'その他'], mealFoods_: function () { return []; },
      gemini_: function (a, b, c, d, o) { calls++; optsSeen.push(o || {}); return JSON.parse(JSON.stringify(replies.shift())); },
      aiCached_: function (k, key, force, fn) { var kk = JSON.stringify(key); if (!force && store[kk]) { var h = JSON.parse(store[kk]); h.cached = true; return h; } var o = fn(); store[kk] = JSON.stringify(o); return o; } };
    vm.createContext(sb); vm.runInContext(msrc.slice(i, j), sb);
    return { sb: sb, store: store, calls: function () { return calls; } };
  }
  var good = { items: [{ name: 'おにぎり', amount: '1個', kcal: 180, protein: 3, fat: 1, carbs: 40, alcohol: 0 }], confidence: '高', note: '' };
  var empty = { items: [], confidence: '低', note: '' };
  t('食事見積もり：1回目が空でも作り直して成功し、成功した結果だけ保存', function () {
    var m = mk([empty, good]); var r = m.sb.mealEstimate({ text: 'おにぎり1個', type: '昼食' });
    assert.strictEqual(r.items.length, 1); assert.strictEqual(m.calls(), 2); assert.strictEqual(Object.keys(m.store).length, 1);
    assert.ok(optsSeen[0].lite && optsSeen[0].fast, '1回目は軽量モデル（速い）'); assert.ok(!optsSeen[1].lite && optsSeen[1].fast, '空のときはメインで作り直す');
  });
  t('食事見積もり：2回とも空ならエラーで、空の結果は保存しない（次に押すと作り直す）', function () {
    var m = mk([empty, empty, good]);
    assert.throws(function () { m.sb.mealEstimate({ text: 'おにぎり1個', type: '昼食' }); }, /見積もれません/);
    assert.strictEqual(Object.keys(m.store).length, 0);
    assert.strictEqual(m.sb.mealEstimate({ text: 'おにぎり1個', type: '昼食' }).items.length, 1);
  });
  t('食事見積もり：空の結果の作り直しが上限エラーでも、上限ではなく「見積もれなかった」理由を返す', function () {
    var m = mk([{ items: [], confidence: '低', note: '食事の内容ではありません' }]);
    m.sb.gemini_ = (function (orig) { var k = 0; return function () { if (++k === 2) throw new Error('Gemini の利用上限（1日の無料枠）に達しました'); return orig.apply(null, arguments); }; })(m.sb.gemini_);
    assert.throws(function () { m.sb.mealEstimate({ text: 'あいうえお', type: '昼食' }); }, /食事の内容ではありません/);
  });
  t('食事見積もり：修正前に保存された空の結果は使わずに作り直す', function () {
    var m = mk([good]); m.store[JSON.stringify({ u: '区分：昼食\n食事の内容：\nおにぎり1個' })] = JSON.stringify(empty);
    assert.strictEqual(m.sb.mealEstimate({ text: 'おにぎり1個', type: '昼食' }).items.length, 1); assert.strictEqual(m.calls(), 1);
  });
})();

t('1日の上限：使い切ったモデルを覚え、次の呼び出しは最初からもう一方のモデルを使う', function () {
  var e = env(); e.queue(e.e429(true), e.ok(), e.ok());
  e.sb.gemini_('s', 'u'); assert.strictEqual(e.props['GEMINI_DAYOUT_gemini-3.6-flash'], '2026-12-03');
  e.sb.gemini_('s', 'u');
  assert.deepStrictEqual(e.gen(), ['gemini-3.6-flash', 'gemini-3.6-flash-lite', 'gemini-3.6-flash-lite']);
});
t('1日の上限：日付（太平洋時間）が変われば、またメインを使う', function () {
  var e = env(); e.props['GEMINI_DAYOUT_gemini-3.6-flash'] = '2026-12-02'; e.queue(e.ok());
  e.sb.gemini_('s', 'u'); assert.deepStrictEqual(e.gen(), ['gemini-3.6-flash']);
});
t('1日の上限：両方使い切っていれば、メインで試して上限の案内（呼び出しは最小）', function () {
  var e = env(); e.props['GEMINI_DAYOUT_gemini-3.6-flash'] = '2026-12-03'; e.props['GEMINI_DAYOUT_gemini-3.6-flash-lite'] = '2026-12-03';
  e.queue(e.e429(true), e.e429(true));
  assert.throws(function () { e.sb.gemini_('s', 'u'); }, /1日/);
  assert.ok(e.gen().length <= 2);
});
console.log(n + ' passed');
