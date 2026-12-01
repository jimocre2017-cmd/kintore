/**
 * ほかの人に渡すためのコピーを作る（持ち主がエディタかメニューから実行する）
 * - 元のスプレッドシートは変更しない。新しいコピーを作り、コピー側だけから個人の記録を消す
 * - 残すシート：設定・部位マスタ・種目マスタ・タグ設定。ほか（記録・体組成・食事・写真・有酸素・地点・AIの履歴など）はすべて消す
 * - スクリプトのプロパティ（APIキー・合言葉・計画・カルテ）とトリガーは、コピーには引き継がれない
 */
var HANDOVER_KEEP = ['設定', '部位マスタ', '種目マスタ', 'タグ設定'];

function makeCleanCopy() {
  var src = ss_();
  var copy = src.copy('筋トレトラッカー（配布用）');
  // 先に残すシートがそろっているか確かめる（名前が違うときに全部消さないため）
  var kept = copy.getSheets().filter(function (s) { return HANDOVER_KEEP.indexOf(s.getName()) >= 0; });
  if (!kept.length) throw new Error('残すシートが見つからないため中止しました。作られたコピーは共有せず削除してください：' + copy.getUrl());
  copy.getSheets().forEach(function (s) { if (HANDOVER_KEEP.indexOf(s.getName()) < 0) copy.deleteSheet(s); });

  var st = copy.getSheetByName('設定');
  if (st) handoverRows_(st, function (r) {
    var k = String(r[0]).trim();
    if (k === 'YK_フェーズ' || k.indexOf('kcal_') === 0) return false; // 初回の読み込みで既定値が入り直す
    return true;
  });
  var prog = copy.getSheetByName('タグ設定');
  if (prog) handoverRows_(prog, function (r) { var t = String(r[0]).replace(/^#/, ''); return t.indexOf('AI') !== 0 && t.indexOf('YK') !== 0; });
  var ex = copy.getSheetByName('種目マスタ');
  if (ex && ex.getLastRow() > 1) {
    var head = ex.getRange(1, 1, 1, ex.getLastColumn()).getValues()[0];
    var n = exDataRows_(ex);
    head.forEach(function (h, i) {
      var name = String(h);
      if (n > 0 && name.indexOf('有効') === 0) ex.getRange(2, i + 1, n, 1).setValues(Array.apply(null, Array(n)).map(function () { return [true]; }));
      if (n > 0 && /タグ|備考|メモ/.test(name)) ex.getRange(2, i + 1, n, 1).clearContent();
    });
    ex.getRange(1, 1, ex.getMaxRows(), ex.getMaxColumns()).clearNote();
  }
  Logger.log('配布用のコピーを作りました。中身を確認してから共有してください：' + copy.getUrl());
  return copy.getUrl();
}

/** keep(行) が true の行だけ残して詰め直す */
function handoverRows_(sh, keep) {
  var last = sh.getLastRow(), cols = sh.getLastColumn();
  if (last < 2) return;
  var rng = sh.getRange(2, 1, last - 1, cols), rows = rng.getValues().filter(keep);
  rng.clearContent();
  if (rows.length) sh.getRange(2, 1, rows.length, cols).setValues(rows);
}

function menuMakeCleanCopy() {
  var url = makeCleanCopy();
  SpreadsheetApp.getUi().alert('配布用のコピーを作りました。中身を確認してから共有してください：\n' + url);
}
