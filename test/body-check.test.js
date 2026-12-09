/* 体組成の保存前チェック（ウエストの跳び・タイミング空欄・既定タグ）。node test/body-check.test.js */
var assert = require('assert'), B = require('../body-lib.js'), n = 0;
function t(name, fn) { fn(); n++; console.log('ok  ' + name); }
var entries = [
  { id: 'a', date: '2026/12/02', time: '09:11', waist: 85.5, tags: ['起床後'] },
  { id: 'b', date: '2026/12/04', time: '07:44', waist: 85, tags: [] },
  { id: 'c', date: '2026/12/07', time: '08:32', waist: 85, tags: ['起床後'] },
  { id: 'x', date: '2026/12/08', time: '10:11', waist: 70, exclude: true, tags: ['起床後'] }
];
t('前回から2cm以上動いたら測り直しを促す（12/09 81.5cm の実例）', function () {
  var w = B.checkEntry({ date: '2026/12/09', waist: 81.5, tags: ['起床後'] }, entries);
  assert.strictEqual(w.length, 1);
  assert.strictEqual(w[0].code, 'waistJump');
  assert.strictEqual(w[0].diff, -3.5);
  assert.strictEqual(w[0].prev.id, 'c'); // 集計除外の記録は比べない
});
t('2cm未満は何も言わない', function () {
  assert.deepStrictEqual(B.checkEntry({ date: '2026/12/09', waist: 83.1, tags: ['起床後'] }, entries), []);
});
t('ちょうど2cmは促す', function () {
  assert.strictEqual(B.checkEntry({ date: '2026/12/09', waist: 87, tags: ['起床後'] }, entries)[0].code, 'waistJump');
});
t('同じ記録の編集では自分自身と比べない・未来の日付とも比べない', function () {
  var w = B.checkEntry({ id: 'c', date: '2026/12/07', waist: 85.3, tags: ['起床後'] }, entries);
  assert.deepStrictEqual(w, []);
  var w2 = B.checkEntry({ date: '2026/12/03', waist: 88, tags: ['起床後'] }, entries);
  assert.strictEqual(w2[0].prev.id, 'a');
});
t('ウエストなし・前回なしは跳びの判定をしない', function () {
  assert.deepStrictEqual(B.checkEntry({ date: '2026/12/09', weight: 64, tags: ['起床後'] }, entries), []);
  assert.deepStrictEqual(B.checkEntry({ date: '2026/12/09', waist: 90, tags: ['起床後'] }, []), []);
});
t('タイミングが空欄なら知らせる', function () {
  var w = B.checkEntry({ date: '2026/12/09', weight: 64, tags: [] }, entries);
  assert.strictEqual(w.length, 1); assert.strictEqual(w[0].code, 'noTags');
});
t('既定タグ：今日の4〜11時台は起床後、それ以外・過去日は空', function () {
  assert.deepStrictEqual(B.defaultTags('09:01', true), ['起床後']);
  assert.deepStrictEqual(B.defaultTags('11:59', true), ['起床後']);
  assert.deepStrictEqual(B.defaultTags('12:00', true), []);
  assert.deepStrictEqual(B.defaultTags('03:30', true), []);
  assert.deepStrictEqual(B.defaultTags('09:00', false), []);
});
console.log(n + ' tests passed');
